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

async function runLookupInteraction(prompt: string, model: string) {
  return withTimeout(
    ai.interactions.create({
      model,
      input: prompt,
      system_instruction:
        '你是台灣家庭食材保存與料理助手。保存天數取保守參考值，非食物或不明確請回傳 {"isFood":false}。只輸出合法 JSON。',
      response_format: {
        type: 'text',
        mime_type: 'application/json',
      },
      generation_config: { thinking_level: 'minimal' },
      store: false,
    }),
    DIRECT_TIMEOUT_MS
  );
}

async function lookupWithFallback(prompt: string) {
  try {
    return await runLookupInteraction(prompt, 'gemini-3-flash-preview');
  } catch (err) {
    if (isAuthKeyError(err)) throw err;
    console.warn('[/api/lookup] gemini-3-flash-preview failed, retrying with gemini-helium:', err instanceof Error ? err.message : err);
    return await runLookupInteraction(prompt, 'gemini-helium');
  }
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
        `查詢食材「${name}」，只輸出一個 JSON 物件（不要 Markdown 或說明）：`,
        '欄位：isFood(布林)、name(台灣中文名<=10字)、category(蛋奶豆/肉海鮮/蔬菜/水果/主食/其他)、emoji(單一emoji)、fridgeDays(冷藏整數1-180)、freezeDays(冷凍整數>=fridgeDays且<=730，不適合冷凍填null)、note(保存提醒<=30字)、recipes(最多2道)。',
        `每道 recipe：{n(料理名<=12字),min(整數3-60),keep(整數1-7),step(做法5-80字),req(1-4個),opt(0-4個)}。req 與 opt 若包含本食材請與 name 完全一致，其餘只能用：${existing.join('、') || '無'}。不含鹽油醬油糖胡椒蒜。`,
      ].join('\n');

      const interaction = await lookupWithFallback(prompt);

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
