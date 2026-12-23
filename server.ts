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

const lookupCache = new Map<string, { expiresAt: number; data: Record<string, unknown> }>();
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX_SIZE = 200;
const DIRECT_TIMEOUT_MS = 15000;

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

function isTimeoutError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return (error as { name?: string })?.name === 'TimeoutError' || /timeout|timed out|aborted/i.test(msg);
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const err = new Error(`request timed out after ${ms}ms`);
          err.name = 'TimeoutError';
          reject(err);
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function runLookupInteraction(prompt: string) {
  return withTimeout(
    ai.interactions.create({
      model: 'gemini-3-flash-preview',
      input: prompt,
      system_instruction:
        '你是台灣家庭食材保存與料理助手。保存天數取保守參考值，非食物或不明確請回傳 isFood: false。輸出精簡 JSON。',
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: LOOKUP_SCHEMA,
      },
      generation_config: { thinking_level: 'low' },
      store: false,
    }),
    DIRECT_TIMEOUT_MS
  );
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

      const sortedExisting = [...existing].sort();
      const cacheKey = `${name.toLowerCase()}::${sortedExisting.join(',')}`;
      const cached = lookupCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        res.json(cached.data);
        return;
      }

      const prompt = [
        `查詢食材「${name}」，僅輸出 JSON（不要說明）：`,
        'isFood(布林，非食材填false)、name(台灣中文名<=10字)、category(蛋奶豆/肉海鮮/蔬菜/水果/主食/其他)、emoji(單一emoji)、fridgeDays(冷藏整數1-180)、freezeDays(冷凍整數>=fridgeDays且<=730，不適合冷凍省略)、note(保存提醒<=30字)、sources(空陣列)。',
        `recipes：最多2道懶人料理{n(<=12字),min(3-60),keep(1-7),step(精簡做法<=60字),req(1-4個),opt(0-4個)}。req與opt只能用此食材(${name})或：${existing.join('、') || '無'}。不含鹽油醬油糖胡椒蒜。`,
      ].join('\n');

      const interaction = await runLookupInteraction(prompt);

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

      parsed.sources = [];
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
      if (isTimeoutError(error)) {
        res.status(504).json({
          error: '查詢逾時，請再試一次。',
        });
        return;
      }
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
