// 核心食材、料理資料與純函式邏輯（完整保留自原始 index.html）

export const STAPLES = '鹽、油、醬油、糖、胡椒、蒜';
export const DEFAULT_DAYS = 2;
export const LS_KEY = 'fridge-custom-v1';
export const DEL_KEY = 'fridge-deleted-v1';

export const CATS = ['蛋奶豆', '肉海鮮', '蔬菜', '水果', '主食', '其他'] as const;
export type IngredientCategory = (typeof CATS)[number];

export interface Recipe {
  n: string;
  e: string;
  min: number;
  req: string[];
  opt: string[];
  keep: number;
  step: string;
  custom?: boolean;
  from?: string;
}

export interface Ingredient {
  id?: string;
  n: string;
  e: string;
  c: IngredientCategory;
  f: number;
  z: number | null;
  custom?: boolean;
  note?: string;
  src?: string[];
  recipes?: Recipe[];
}

export interface CustomIngredientDoc {
  id: string;
  n: string;
  e: string;
  c: IngredientCategory;
  f: number;
  z: number | null;
  note: string;
  src: string[];
  recipes: Recipe[];
}

export const BASE_INGREDIENTS: Ingredient[] = [
  { n: '雞蛋', e: '🥚', c: '蛋奶豆', f: 21, z: null },
  { n: '豆腐', e: '🧈', c: '蛋奶豆', f: 3, z: 60 },
  { n: '牛奶', e: '🥛', c: '蛋奶豆', f: 5, z: null },
  { n: '起司片', e: '🧀', c: '蛋奶豆', f: 14, z: 60 },
  { n: '豆芽菜', e: '🌱', c: '蛋奶豆', f: 2, z: null },
  { n: '雞胸肉', e: '🍗', c: '肉海鮮', f: 2, z: 90 },
  { n: '豬絞肉', e: '🥩', c: '肉海鮮', f: 2, z: 90 },
  { n: '培根', e: '🥓', c: '肉海鮮', f: 7, z: 30 },
  { n: '火腿', e: '🍖', c: '肉海鮮', f: 5, z: 30 },
  { n: '鮭魚', e: '🐟', c: '肉海鮮', f: 2, z: 90 },
  { n: '蝦', e: '🦐', c: '肉海鮮', f: 2, z: 90 },
  { n: '鮪魚罐頭', e: '🥫', c: '肉海鮮', f: 3, z: null },
  { n: '高麗菜', e: '🥬', c: '蔬菜', f: 7, z: null },
  { n: '青菜', e: '🥗', c: '蔬菜', f: 3, z: 30 },
  { n: '番茄', e: '🍅', c: '蔬菜', f: 7, z: 60 },
  { n: '洋蔥', e: '🧅', c: '蔬菜', f: 14, z: null },
  { n: '紅蘿蔔', e: '🥕', c: '蔬菜', f: 14, z: 60 },
  { n: '青蔥', e: '🌿', c: '蔬菜', f: 7, z: 60 },
  { n: '青椒', e: '🫑', c: '蔬菜', f: 7, z: null },
  { n: '小黃瓜', e: '🥒', c: '蔬菜', f: 5, z: null },
  { n: '香菇', e: '🍄', c: '蔬菜', f: 5, z: 30 },
  { n: '白飯', e: '🍚', c: '主食', f: 3, z: 30 },
  { n: '吐司', e: '🍞', c: '主食', f: 7, z: 90 },
];

export const BASE_RECIPES: Recipe[] = [
  { n: '蛋炒飯', e: '🍳', min: 10, req: ['白飯', '雞蛋'], opt: ['青蔥', '火腿', '洋蔥', '紅蘿蔔'], keep: 1, step: '熱鍋下油炒散蛋，加入冷飯與配料炒鬆，用鹽、胡椒調味。' },
  { n: '番茄炒蛋', e: '🍅', min: 10, req: ['番茄', '雞蛋'], opt: ['青蔥'], keep: 2, step: '先炒蛋盛起，番茄炒軟出汁後把蛋倒回，加鹽、糖調味。' },
  { n: '蔥花煎蛋', e: '🍳', min: 5, req: ['雞蛋', '青蔥'], opt: ['火腿'], keep: 1, step: '蛋加蔥花與鹽打散，小火煎到兩面金黃。' },
  { n: '起司火腿吐司', e: '🥪', min: 8, req: ['吐司', '起司片'], opt: ['火腿', '雞蛋'], keep: 1, step: '吐司夾起司與火腿，平底鍋或烤箱烤到起司融化。' },
  { n: '法式吐司', e: '🍞', min: 10, req: ['吐司', '雞蛋', '牛奶'], opt: [], keep: 1, step: '蛋加牛奶與少許糖拌勻，吐司浸泡後下鍋煎到金黃。' },
  { n: '高麗菜炒培根', e: '🥬', min: 10, req: ['高麗菜', '培根'], opt: ['洋蔥', '紅蘿蔔'], keep: 3, step: '培根先煸出油，下蒜與配料，加入高麗菜炒軟，加鹽、胡椒。' },
  { n: '家常豆腐', e: '🥘', min: 15, req: ['豆腐', '豬絞肉'], opt: ['青蔥', '香菇', '紅蘿蔔'], keep: 3, step: '絞肉炒香，加醬油與水，放入豆腐塊燜煮 5 分鐘，撒蔥花。' },
  { n: '香菇炒青菜', e: '🍄', min: 8, req: ['香菇', '青菜'], opt: ['紅蘿蔔'], keep: 1, step: '香菇先炒香，下蒜與青菜大火快炒，加鹽調味。' },
  { n: '雞胸肉炒時蔬', e: '🍗', min: 15, req: ['雞胸肉'], opt: ['青椒', '紅蘿蔔', '洋蔥', '香菇'], keep: 3, step: '雞胸肉切片用醬油、少許糖醃 10 分鐘，與蔬菜一起大火快炒。' },
  { n: '鮪魚蛋沙拉三明治', e: '🥪', min: 10, req: ['鮪魚罐頭', '吐司'], opt: ['雞蛋', '小黃瓜', '洋蔥'], keep: 1, step: '鮪魚瀝油，拌入切碎的配料與胡椒，夾入吐司。' },
  { n: '微波起司燉飯', e: '🍲', min: 8, req: ['白飯', '起司片', '牛奶'], opt: ['香菇', '火腿'], keep: 1, step: '飯、牛奶與配料微波 3 分鐘，放入起司片拌勻再微波 1 分鐘。' },
  { n: '豆芽炒蛋', e: '🍳', min: 8, req: ['豆芽菜', '雞蛋'], opt: ['青蔥', '紅蘿蔔'], keep: 1, step: '豆芽快炒 2 分鐘，倒入蛋液炒到凝固，加鹽調味。' },
  { n: '香煎鮭魚', e: '🐟', min: 12, req: ['鮭魚'], opt: ['青蔥', '洋蔥'], keep: 2, step: '鮭魚抹鹽、胡椒，皮面朝下中小火煎 4 分鐘後翻面再煎 3 分鐘。' },
  { n: '蝦仁炒蛋', e: '🦐', min: 10, req: ['蝦', '雞蛋'], opt: ['青蔥'], keep: 1, step: '蝦仁炒到變紅盛起，炒蛋後把蝦倒回拌勻，加鹽調味。' },
  { n: '高麗菜煎餅', e: '🥞', min: 15, req: ['高麗菜', '雞蛋'], opt: ['青蔥', '火腿'], keep: 1, step: '高麗菜絲加蛋、麵粉與水拌成糊，平底鍋煎成兩面金黃的餅。' },
];

export const isHttps = (u: unknown): u is string =>
  typeof u === 'string' && u.length >= 9 && u.length <= 500 && /^https:\/\/[^\s"'<>]+$/.test(u);

export const isInt = (v: unknown, a: number, b: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= a && v <= b;

export const delIdForName = (n: string): string =>
  'd' + Array.from(n).map((c) => c.codePointAt(0)!.toString(16)).join('_');

export const itemIdForName = (n: string): string =>
  'c' + Array.from(n).map((c) => c.codePointAt(0)!.toString(16)).join('_');

export function parseDays(raw: string | null | undefined, def: number): { ok: true; value: number } | { ok: false; error: string } {
  const s = String(raw == null ? '' : raw).trim();
  if (s === '') return { ok: true, value: def };
  if (!/^-?\d+$/.test(s)) return { ok: false, error: '請輸入整數天數（例如 2）' };
  const v = Number(s);
  if (v < -30 || v > 365) return { ok: false, error: '天數需介於 -30 到 365' };
  return { ok: true, value: v };
}

export function classify(d: number): { level: 'expired' | 'urgent' | 'soon' | 'ok'; label: string } {
  if (d < 0) return { level: 'expired', label: '已過期 ' + (-d) + ' 天' };
  if (d === 0) return { level: 'urgent', label: '今天到期' };
  if (d === 1) return { level: 'urgent', label: '明天到期' };
  if (d <= 3) return { level: 'soon', label: '剩 ' + d + ' 天' };
  return { level: 'ok', label: '剩 ' + d + ' 天' };
}

export function weight(d: number): number {
  return d <= 1 ? 4 : d <= 3 ? 3 : d <= 5 ? 2 : 1;
}

export function precheck(t: string, list: Ingredient[]): string | null {
  if (!t || t.length > 10 || !/[\p{L}\p{N}]/u.test(t)) return '請輸入 1–10 字的食材名稱';
  if (list.some((i) => i.n === t)) return '「' + t + '」已經在清單裡了';
  return null;
}

export function cleanRecipe(r: unknown, names: Set<string>, self: string, emoji: string): Recipe | null {
  if (!r || typeof r !== 'object') return null;
  const obj = r as Record<string, unknown>;
  const n = String(obj.n || '').trim();
  const step = String(obj.step || '').trim();
  const req = Array.isArray(obj.req) ? obj.req.map((x) => String(x).trim()).filter(Boolean) : [];
  const opt = Array.isArray(obj.opt) ? obj.opt.map((x) => String(x).trim()).filter(Boolean) : [];
  if (!n || n.length > 12 || step.length < 5 || step.length > 100) return null;
  if (!isInt(obj.min, 3, 60) || !isInt(obj.keep, 1, 7)) return null;
  if (req.length < 1 || req.length > 4 || opt.length > 4) return null;
  if (!req.concat(opt).every((x) => names.has(x) || x === self)) return null;
  if (!req.includes(self) && !opt.includes(self)) return null;
  const e = emoji && emoji.length <= 8 ? emoji : '🍽️';
  return { n, e, min: obj.min, req, opt, keep: obj.keep, step, custom: true, from: self };
}

export function validateLookup(
  raw: unknown,
  list: Ingredient[],
  typed: string
): { ok: true; item: Ingredient & { id: string; note: string; src: string[]; recipes: Recipe[] } } | { ok: false; error: string } {
  const t = String(typed || '').trim();
  const pre = precheck(t, list);
  if (pre) return { ok: false, error: pre };
  if (!raw || typeof raw !== 'object' || (raw as Record<string, unknown>).isFood !== true) {
    return { ok: false, error: '查不到「' + t + '」是可用的食材，請確認名稱是否正確' };
  }
  const obj = raw as Record<string, unknown>;
  const n = String(obj.name || t).trim();
  if (!n || n.length > 10) return { ok: false, error: '查詢結果的名稱不正確，請換個說法再試' };
  if (list.some((i) => i.n === n)) return { ok: false, error: '「' + n + '」已經在清單裡了' };
  if (!CATS.includes(obj.category as IngredientCategory)) {
    return { ok: false, error: '查詢結果的分類不正確，請稍後再試' };
  }
  if (!isInt(obj.fridgeDays, 1, 180)) {
    return { ok: false, error: '查詢到的冷藏天數不合理，請稍後再試' };
  }
  const z = obj.freezeDays == null ? null : obj.freezeDays;
  if (z !== null && !isInt(z, obj.fridgeDays, 730)) {
    return { ok: false, error: '查詢到的冷凍天數不合理，請稍後再試' };
  }
  const names = new Set(list.map((i) => i.n));
  const rawEmoji = typeof obj.emoji === 'string' ? obj.emoji.trim() : '';
  const e = rawEmoji && rawEmoji.length <= 8 ? rawEmoji : '🍽️';
  const recipes = (Array.isArray(obj.recipes) ? obj.recipes : [])
    .slice(0, 3)
    .map((r) => cleanRecipe(r, names, n, e))
    .filter((x): x is Recipe => x !== null);
  const src = (Array.isArray(obj.sources) ? obj.sources : []).filter(isHttps).slice(0, 3);
  const note = String(obj.note || '').slice(0, 80);
  return {
    ok: true,
    item: {
      id: itemIdForName(n),
      n,
      e,
      c: obj.category as IngredientCategory,
      f: obj.fridgeDays,
      z,
      custom: true,
      note,
      src,
      recipes,
    },
  };
}

export function filterIng(list: Ingredient[], q: string): Ingredient[] {
  const s = String(q || '').trim().toLowerCase();
  if (!s) return list;
  return list.filter((i) => i.n.toLowerCase().includes(s) || i.c.includes(s) || i.e.includes(s));
}

export interface RecipeMatch {
  r: Recipe;
  used: string[];
  missing: string[];
  score: number;
}

export function matchRecipes(sel: Array<{ name: string; days: number }>, recipes: Recipe[]): RecipeMatch[] {
  const usable = new Map(sel.filter((s) => s.days >= 0).map((s) => [s.name, s.days]));
  const out: RecipeMatch[] = [];
  for (const r of recipes) {
    const have = r.req.filter((x) => usable.has(x));
    const missing = r.req.filter((x) => !usable.has(x));
    if (have.length === 0 || missing.length > 1) continue;
    const used = have.concat(r.opt.filter((x) => usable.has(x)));
    const score = used.reduce((a, x) => a + weight(usable.get(x)!), 0) - 2 * missing.length;
    out.push({ r, used, missing, score });
  }
  return out.sort((a, b) => b.score - a.score || a.r.min - b.r.min);
}

export function toDoc(i: Ingredient): CustomIngredientDoc {
  return {
    id: i.id || itemIdForName(i.n),
    n: i.n,
    e: i.e,
    c: i.c,
    f: i.f,
    z: i.z,
    note: (i.note || '').slice(0, 80),
    src: (i.src || []).filter(isHttps).slice(0, 3),
    recipes: (i.recipes || []).slice(0, 3).map((r) => ({
      n: r.n.slice(0, 12),
      e: (r.e || i.e).slice(0, 8),
      min: r.min,
      req: r.req.slice(0, 4),
      opt: r.opt.slice(0, 4),
      keep: r.keep,
      step: r.step.slice(0, 100),
      custom: true,
      from: (r.from || i.n).slice(0, 10),
    })),
  };
}

export function loadLocalCustom(): CustomIngredientDoc[] {
  try {
    const v = JSON.parse(localStorage.getItem(LS_KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function saveLocalCustom(items: Ingredient[]): void {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(items.filter((i) => i.custom).map(toDoc)));
  } catch {
    // ignore storage quota errors
  }
}

export function loadLocalDeleted(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(DEL_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => BASE_INGREDIENTS.some((b) => b.n === x)) : [];
  } catch {
    return [];
  }
}

export function saveLocalDeleted(names: string[]): void {
  try {
    localStorage.setItem(DEL_KEY, JSON.stringify(names));
  } catch {
    // ignore storage quota errors
  }
}
