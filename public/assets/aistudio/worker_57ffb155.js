// Cloudflare Worker：食材查詢後端（API 金鑰只存在這裡）
// 需要設定：Secret ANTHROPIC_API_KEY；變數 ALLOWED_ORIGIN（你的 GitHub Pages 網址，例如 https://帳號.github.io）
// 選用變數 MODEL（預設 claude-haiku-5-5）

const json = (obj, status, cors) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...cors } });

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);
    const okOrigin = allowed.includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': okOrigin ? origin : 'null',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Vary': 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405, cors);
    if (!okOrigin) return json({ error: 'forbidden origin' }, 403, cors);   // 只允許你的網站呼叫

    let body;
    try { body = await request.json(); } catch { return json({ error: 'bad json' }, 400, cors); }
    const name = String(body.name || '').trim();
    if (!name || name.length > 10) return json({ error: 'bad name' }, 400, cors);
    const existing = (Array.isArray(body.existing) ? body.existing : []).slice(0, 80).map(x => String(x).slice(0, 10));

    // 提示詞放在後端，前端無法改動
    const prompt =
      '請上網查詢食材「' + name + '」，只輸出一個 JSON 物件（不要 Markdown、不要說明）。欄位：\n' +
      'isFood：它是否為一般家庭可烹調或食用的食材（布林；不是食物或查不到就填 false，其餘欄位可省略）\n' +
      'name：標準中文名稱（10 字內，台灣常用說法）\n' +
      'category：只能是 蛋奶豆／肉海鮮／蔬菜／水果／主食／其他 其中之一\n' +
      'emoji：最貼近的單一 emoji\n' +
      'fridgeDays：一般家庭冰箱冷藏保存天數（整數 1–180，取保守值）\n' +
      'freezeDays：冷凍保存天數（整數；不適合冷凍填 null）\n' +
      'note：一句話保存提醒（40 字內）\n' +
      'sources：你參考的網頁網址（https，最多 3 個）\n' +
      'recipes：最多 2 道用到此食材的懶人料理，每道 {n,min,keep,step,req,opt}：n 料理名、min 分鐘（3–60）、keep 成品冷藏天數（1–7）、step 一句話做法、req 必要食材（1–4 個且必須包含此食材）、opt 加分食材（最多 4 個）。req 與 opt 只能用此食材或下列現有食材：' +
      existing.join('、') + '。調味料（鹽、油、醬油、糖、胡椒、蒜）不用列。';

    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: env.MODEL || 'claude-haiku-5-5',
        max_tokens: 1500,
        tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }],
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!r.ok) return json({ error: 'upstream ' + r.status }, 502, cors);
    const data = await r.json();
    const text = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    const a = text.indexOf('{'), z = text.lastIndexOf('}');
    if (a < 0 || z < a) return json({ isFood: false }, 200, cors);
    try { return json(JSON.parse(text.slice(a, z + 1)), 200, cors); }
    catch { return json({ isFood: false }, 200, cors); }
  },
};
