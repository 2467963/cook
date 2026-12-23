import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

// Server-side shared Gemini client (uses GEMINI_API_KEY injected by AI Studio)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const LOOKUP_SCHEMA = {
  type: 'object',
  properties: {
    isFood: {
      type: 'boolean',
      description: '是否為一般家庭可烹調或食用的食材；不是食物或查不到請填 false。',
    },
    name: {
      type: 'string',
      description: '標準中文名稱（10 字內，台灣常用說法）。',
    },
    category: {
      type: 'string',
      enum: ['蛋奶豆', '肉海鮮', '蔬菜', '水果', '主食', '其他'],
      description: '食材分類。',
    },
    emoji: {
      type: 'string',
      description: '最貼近此食材的單一 emoji。',
    },
    fridgeDays: {
      type: 'integer',
      description: '一般家庭冰箱冷藏保存天數（整數 1–180，取保守值）。',
    },
    freezeDays: {
      type: 'integer',
      description: '冷凍保存天數（整數，需 >= fridgeDays；不適合冷凍請省略此欄位）。',
    },
    note: {
      type: 'string',
      description: '一句話保存提醒（40 字內）。',
    },
    sources: {
      type: 'array',
      items: { type: 'string' },
      description: '參考的網頁網址（https，最多 3 個）。',
    },
    recipes: {
      type: 'array',
      description: '最多 2 道用到此食材的懶人料理。',
      items: {
        type: 'object',
        properties: {
          n: { type: 'string', description: '料理名（12 字內）。' },
          min: { type: 'integer', description: '烹調分鐘數（3–60）。' },
          keep: { type: 'integer', description: '成品冷藏天數（1–7）。' },
          step: { type: 'string', description: '一句話做法（5–100 字）。' },
          req: {
            type: 'array',
            items: { type: 'string' },
            description: '必要食材（1–4 個，只能用此食材或現有清單內的食材）。',
          },
          opt: {
            type: 'array',
            items: { type: 'string' },
            description: '加分食材（最多 4 個，只能用此食材或現有清單內的食材）。',
          },
        },
        required: ['n', 'min', 'keep', 'step', 'req', 'opt'],
      },
    },
  },
  required: ['isFood'],
};

function isHttpsUrl(url: unknown): url is string {
  return typeof url === 'string' && /^https:\/\/[^\s"'<>]+$/.test(url);
}

const lookupCache = new Map<string, { expiresAt: number; data: Record<string, unknown> }>();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX_SIZE = 200;

function isQuotaError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  const status = (error as { status?: number })?.status;
  return status === 429 || /\b429\b|RESOURCE_EXHAUSTED|quota/i.test(msg);
}

function isAuthKeyError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  const status = (error as { status?: number })?.status;
  return status === 403 || /\b403\b|PERMISSION_DENIED|API_KEY_INVALID/i.test(msg);
}

async function runLookupInteraction(
  prompt: string,
  model: string,
  useSearch: boolean,
  thinkingLevel?: 'low' | 'minimal'
) {
  return ai.interactions.create({
    model,
    input: prompt,
    system_instruction:
      '你是台灣的家庭食材保存與懶人料理查詢助手。所有保存天數請取保守且符合食品安全的參考值，不確定或非食物一律回傳 isFood: false。',
    ...(useSearch ? { tools: [{ type: 'google_search' as const }] } : {}),
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: LOOKUP_SCHEMA,
    },
    ...(thinkingLevel ? { generation_config: { thinking_level: thinkingLevel } } : {}),
    store: false,
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true });
  });

  app.post('/api/lookup', async (req, res) => {
    try {
      const name = String(req.body?.name ?? '').trim();
      if (!name || name.length > 10 || !/[\p{L}\p{N}]/u.test(name)) {
        res.status(400).json({ error: '請輸入 1–10 字的食材名稱' });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({ error: '查詢服務尚未設定 GEMINI_API_KEY，請於 Settings > Secrets 確認。' });
        return;
      }

      const existing: string[] = (Array.isArray(req.body?.existing) ? req.body.existing : [])
        .slice(0, 80)
        .map((x: unknown) => String(x ?? '').trim().slice(0, 10))
        .filter(Boolean);

      const cacheKey = `${name.toLowerCase()}::${existing.join(',')}`;
      const cached = lookupCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        res.json(cached.data);
        return;
      }

      const prompt = [
        `請查詢食材「${name}」，並嚴格依 JSON schema 輸出一個 JSON 物件（不要 Markdown 或額外說明）。`,
        '欄位說明：',
        '- isFood：是否為一般家庭可烹調或食用的食材（不是食物或查不到就填 false，其餘欄位可省略）',
        '- name：標準中文名稱（10 字內，台灣常用說法）',
        '- category：只能是 蛋奶豆／肉海鮮／蔬菜／水果／主食／其他 其中之一',
        '- emoji：最貼近的單一 emoji',
        '- fridgeDays：一般家庭冰箱冷藏保存天數（整數 1–180，取保守值）',
        '- freezeDays：冷凍保存天數（整數，必須大於或等於 fridgeDays，不超過 730；不適合冷凍請省略此欄位）',
        '- note：一句話保存提醒（40 字內）',
        '- sources：若使用搜尋工具請附上參考的 https 網頁網址（最多 3 個），否則回傳空陣列',
        `- recipes：最多 2 道用到此食材的懶人料理，每道包含 n（料理名，12 字內）、min（烹調分鐘 3–60）、keep（成品冷藏天數 1–7）、step（一句話做法 10–90 字）、req（必要食材 1–4 個，至少包含此食材或放於 opt）、opt（加分食材 0–4 個）。req 與 opt 只能使用此食材本身（需與 name 完全一致）或以下現有食材：${existing.join('、') || '（無）'}。調味料（鹽、油、醬油、糖、胡椒、蒜）不用列。`,
      ].join('\n');

      let interaction;
      let searchFallback = false;
      try {
        interaction = await runLookupInteraction(prompt, 'gemini-3-flash-preview', true, 'low');
      } catch (primaryError) {
        if (!isQuotaError(primaryError)) {
          throw primaryError;
        }
        // Retry gemini-3-flash-preview without google_search tool if search grounding quota is exhausted
        console.warn('[/api/lookup] google_search hit 429 on gemini-3-flash-preview; retrying model directly');
        interaction = await runLookupInteraction(prompt, 'gemini-3-flash-preview', false, 'low');
        searchFallback = true;
      }

      const rawText = interaction.output_text?.trim() || '';
      const start = rawText.indexOf('{');
      const end = rawText.lastIndexOf('}');
      if (start < 0 || end < start) {
        res.json({ isFood: false });
        return;
      }

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawText.slice(start, end + 1));
      } catch {
        res.json({ isFood: false });
        return;
      }

      // Extract grounded citation URLs from Gemini search annotations as fallback/supplement
      const groundedUrls: string[] = [];
      for (const step of interaction.steps ?? []) {
        if (step.type === 'model_output') {
          for (const block of step.content ?? []) {
            if (block.type === 'text') {
              for (const ann of block.annotations ?? []) {
                if (ann.type === 'url_citation' && isHttpsUrl(ann.url)) {
                  groundedUrls.push(ann.url);
                }
              }
            }
          }
        }
      }

      const modelSources = !searchFallback && Array.isArray(parsed.sources) ? parsed.sources.filter(isHttpsUrl) : [];
      const mergedSources = searchFallback ? [] : Array.from(new Set([...groundedUrls, ...modelSources])).slice(0, 3);
      parsed.sources = mergedSources;
      if (searchFallback) {
        parsed.searchFallback = true;
      }
      if (parsed.freezeDays === undefined || parsed.freezeDays === 0) {
        parsed.freezeDays = null;
      }

      if (lookupCache.size >= CACHE_MAX_SIZE) {
        const oldestKey = lookupCache.keys().next().value;
        if (oldestKey) lookupCache.delete(oldestKey);
      }
      lookupCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, data: parsed });

      res.json(parsed);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error('[/api/lookup] error:', msg);
      if (isQuotaError(error)) {
        res.status(429).json({
          error:
            '目前 gemini-3-flash-preview 的 API 額度已達上限（429），請稍後再試，或在 Google AI Studio 的 Settings > Secrets 改用已啟用計費的 API 金鑰。',
        });
        return;
      }
      if (isAuthKeyError(error)) {
        res.status(403).json({
          error: 'API 金鑰權限不足或無效，請前往 Settings > Secrets 檢查你的 GEMINI_API_KEY 設定。',
        });
        return;
      }
      res.status(502).json({ error: `查詢服務暫時無法使用：${msg}` });
    }
  });

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
