/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './firebase';
import {
  BASE_INGREDIENTS,
  BASE_RECIPES,
  DEFAULT_DAYS,
  STAPLES,
  classify,
  delIdForName,
  filterIng,
  itemIdForName,
  loadLocalCustom,
  loadLocalDeleted,
  matchRecipes,
  parseDays,
  precheck,
  saveLocalCustom,
  saveLocalDeleted,
  toDoc,
  validateLookup,
  type CustomIngredientDoc,
  type Ingredient,
  type Recipe,
} from './fridgeLogic';

function sanitizeCustomList(docs: CustomIngredientDoc[], deletedSet: Set<string>): Ingredient[] {
  const ingList: Ingredient[] = BASE_INGREDIENTS.filter((b) => !deletedSet.has(b.n));
  const customs: Ingredient[] = [];
  for (const rawDoc of docs) {
    if (!rawDoc || typeof rawDoc !== 'object') continue;
    const r = validateLookup(
      {
        isFood: true,
        name: rawDoc.n,
        category: rawDoc.c,
        emoji: rawDoc.e,
        fridgeDays: rawDoc.f,
        freezeDays: rawDoc.z,
        note: rawDoc.note,
        sources: rawDoc.src,
        recipes: rawDoc.recipes,
      },
      ingList,
      rawDoc.n
    );
    if (!r.ok) continue;
    const item = { ...r.item, id: rawDoc.id || itemIdForName(r.item.n) };
    ingList.push(item);
    customs.push(item);
  }
  return customs;
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const [customItems, setCustomItems] = useState<Ingredient[]>(() => {
    const delSet = new Set(loadLocalDeleted());
    return sanitizeCustomList(loadLocalCustom(), delSet);
  });
  const [deletedBase, setDeletedBase] = useState<string[]>(() => loadLocalDeleted());
  const [chosen, setChosen] = useState<Record<string, string>>({});

  const [cName, setCName] = useState('');
  const [cMsg, setCMsg] = useState<{ text: string; bad: boolean }>({ text: '', bad: false });
  const [lookingUp, setLookingUp] = useState(false);
  const [tq, setTq] = useState('');

  const cNameRef = useRef<HTMLInputElement | null>(null);
  const mergedForUidRef = useRef<string | null>(null);
  const customLoadedRef = useRef(false);
  const deletedLoadedRef = useRef(false);
  const latestCloudCustomRef = useRef<CustomIngredientDoc[]>([]);
  const latestCloudDeletedRef = useRef<string[]>([]);

  // 監聽登入狀態
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      setSyncError(null);
      if (!nextUser) {
        mergedForUidRef.current = null;
        customLoadedRef.current = false;
        deletedLoadedRef.current = false;
        const localDel = loadLocalDeleted();
        const delSet = new Set(localDel);
        setDeletedBase(localDel);
        setCustomItems(sanitizeCustomList(loadLocalCustom(), delSet));
        setSyncing(false);
      }
    });
    return unsub;
  }, []);

  // 登入後訂閱 Firestore（僅在 authReady 且 user 存在時建立監聽）
  useEffect(() => {
    if (!authReady || !user) return;
    const uid = user.uid;
    customLoadedRef.current = false;
    deletedLoadedRef.current = false;
    setSyncing(true);

    const customPath = `users/${uid}/customIngredients`;
    const delPath = `users/${uid}/deletedBase`;

    const tryMergeGuestData = async () => {
      if (mergedForUidRef.current === uid) return;
      if (!customLoadedRef.current || !deletedLoadedRef.current) return;
      mergedForUidRef.current = uid;
      setSyncing(false);

      const localDel = loadLocalDeleted();
      const localCustom = loadLocalCustom();
      const cloudDelSet = new Set(latestCloudDeletedRef.current);
      const cloudCustomNames = new Set(latestCloudCustomRef.current.map((x) => x.n));

      const toAddDel = localDel.filter((n) => !cloudDelSet.has(n));
      const baseAndCloud = [...BASE_INGREDIENTS.filter((b) => !cloudDelSet.has(b.n) && !toAddDel.includes(b.n))];
      const mergedDelSet = new Set([...cloudDelSet, ...toAddDel]);
      const validGuestCustoms = sanitizeCustomList(
        localCustom.filter((x) => !cloudCustomNames.has(x.n)),
        mergedDelSet
      ).filter((item) => !baseAndCloud.some((b) => b.n === item.n));

      if (!toAddDel.length && !validGuestCustoms.length) return;

      try {
        const batch = writeBatch(db);
        for (const name of toAddDel) {
          batch.set(doc(db, delPath, delIdForName(name)), {
            ownerId: uid,
            name,
            createdAt: serverTimestamp(),
          });
        }
        for (const item of validGuestCustoms) {
          const payload = toDoc(item);
          batch.set(doc(db, customPath, payload.id), {
            ...payload,
            ownerId: uid,
            createdAt: serverTimestamp(),
          });
        }
        await batch.commit();
        // 匯入完成後清除本機訪客暫存，避免下次登出/登入重複寫入
        saveLocalCustom([]);
        saveLocalDeleted([]);
        setCMsg({ text: '已將訪客模式期間的自訂食材與刪除記錄匯入你的雲端帳號。', bad: false });
      } catch (err) {
        setSyncError('匯入本機資料至雲端時發生錯誤，請稍後再試。');
        handleFirestoreError(err, OperationType.WRITE, customPath);
      }
    };

    const rebuildFromCloud = () => {
      const delSet = new Set(latestCloudDeletedRef.current);
      setDeletedBase([...delSet]);
      setCustomItems(sanitizeCustomList(latestCloudCustomRef.current, delSet));
    };

    const unsubCustom = onSnapshot(
      query(collection(db, customPath), where('ownerId', '==', uid), limit(100)),
      (snapshot) => {
        latestCloudCustomRef.current = snapshot.docs.map((d) => {
          const data = d.data() as CustomIngredientDoc;
          return { ...data, id: d.id };
        });
        customLoadedRef.current = true;
        rebuildFromCloud();
        void tryMergeGuestData();
      },
      (error) => {
        setSyncing(false);
        setSyncError('無法同步雲端自訂食材，請確認網路與登入狀態。');
        handleFirestoreError(error, OperationType.LIST, customPath);
      }
    );

    const unsubDel = onSnapshot(
      query(collection(db, delPath), where('ownerId', '==', uid), limit(100)),
      (snapshot) => {
        latestCloudDeletedRef.current = snapshot.docs
          .map((d) => String(d.data()?.name ?? ''))
          .filter((name) => BASE_INGREDIENTS.some((b) => b.n === name));
        deletedLoadedRef.current = true;
        rebuildFromCloud();
        void tryMergeGuestData();
      },
      (error) => {
        setSyncing(false);
        setSyncError('無法同步雲端刪除記錄，請確認網路與登入狀態。');
        handleFirestoreError(error, OperationType.LIST, delPath);
      }
    );

    return () => {
      unsubCustom();
      unsubDel();
    };
  }, [authReady, user]);

  const deletedSet = useMemo(() => new Set(deletedBase), [deletedBase]);

  const ingredients = useMemo<Ingredient[]>(() => {
    const activeBase = BASE_INGREDIENTS.filter((b) => !deletedSet.has(b.n));
    return [...activeBase, ...customItems];
  }, [deletedSet, customItems]);

  const activeRecipes = useMemo<Recipe[]>(() => {
    const customRecipes = customItems.flatMap((i) => i.recipes || []);
    return [...BASE_RECIPES, ...customRecipes].filter((r) => !r.req.some((x) => deletedSet.has(x)));
  }, [customItems, deletedSet]);

  const categories = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const i of ingredients) {
      if (!seen.has(i.c)) {
        seen.add(i.c);
        out.push(i.c);
      }
    }
    return out;
  }, [ingredients]);

  const filteredTable = useMemo(() => filterIng(ingredients, tq), [ingredients, tq]);

  const selectedEntries = useMemo(
    () => Object.entries(chosen).filter(([n]) => ingredients.some((i) => i.n === n)),
    [chosen, ingredients]
  );

  const matchResult = useMemo(() => {
    const sel: Array<{ name: string; days: number }> = [];
    const expired: string[] = [];
    for (const [n, raw] of selectedEntries) {
      const p = parseDays(raw, DEFAULT_DAYS);
      if (!p.ok) continue;
      sel.push({ name: n, days: p.value });
      if (p.value < 0) expired.push(n);
    }
    return {
      expired,
      list: matchRecipes(sel, activeRecipes),
    };
  }, [selectedEntries, activeRecipes]);

  const handleLogin = async () => {
    setAuthBusy(true);
    setSyncError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error: unknown) {
      const code = (error as { code?: string })?.code;
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setSyncError('登入失敗，請稍後再試（若瀏覽器封鎖彈出視窗，請允許後重試）。');
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    setAuthBusy(true);
    setSyncError(null);
    try {
      await signOut(auth);
    } finally {
      setAuthBusy(false);
    }
  };

  const toggleIngredient = (name: string, checked: boolean) => {
    setChosen((prev) => {
      const next = { ...prev };
      if (checked) {
        if (!(name in next)) next[name] = '';
      } else {
        delete next[name];
      }
      return next;
    });
  };

  const updateDays = (name: string, value: string) => {
    setChosen((prev) => ({ ...prev, [name]: value }));
  };

  const lookupAndAdd = async (overrideName?: string) => {
    const name = (overrideName !== undefined ? overrideName : cName).trim();
    const err = precheck(name, ingredients);
    if (err) {
      setCMsg({ text: err, bad: true });
      return;
    }

    setLookingUp(true);
    setCMsg({ text: `🔎 正在查詢「${name}」…`, bad: false });
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 30000);
    try {
      const res = await fetch('/api/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          name,
          existing: ingredients.map((i) => i.n).slice(0, 80),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || `查詢服務回應錯誤（${res.status}）`);
      }

      const r = validateLookup(data, ingredients, name);
      if (!r.ok) {
        setCMsg({ text: r.error, bad: true });
        return;
      }

      const item = r.item;
      if (user) {
        const customPath = `users/${user.uid}/customIngredients`;
        const payload = toDoc(item);
        try {
          await setDoc(doc(db, customPath, payload.id), {
            ...payload,
            ownerId: user.uid,
            createdAt: serverTimestamp(),
          });
        } catch (dbErr) {
          handleFirestoreError(dbErr, OperationType.CREATE, customPath);
        }
      } else {
        const nextCustom = [...customItems, item];
        setCustomItems(nextCustom);
        saveLocalCustom(nextCustom);
      }

      setChosen((prev) => ({ ...prev, [item.n]: '' }));
      setCName('');
      setCMsg({
        text:
          `已新增「${item.n}」${item.e}（${item.c}）：冷藏約 ${item.f} 天` +
          (item.z ? `、冷凍約 ${item.z} 天` : '、不建議冷凍') +
          (item.recipes.length ? `；加入 ${item.recipes.length} 道可做的料理` : '；目前沒有配到新料理'),
        bad: false,
      });
    } catch (e: unknown) {
      const isAbort = (e as { name?: string })?.name === 'AbortError';
      const msg = isAbort ? '查詢逾時（超過 30 秒），請稍後再試' : e instanceof Error ? e.message : '請稍後再試';
      setCMsg({ text: `查詢失敗：${msg}`, bad: true });
    } finally {
      window.clearTimeout(timer);
      setLookingUp(false);
    }
  };

  const deleteIng = async (name: string) => {
    const it = ingredients.find((i) => i.n === name);
    if (!it) return;

    setChosen((prev) => {
      if (!(name in prev)) return prev;
      const next = { ...prev };
      delete next[name];
      return next;
    });

    if (it.custom) {
      const id = it.id || itemIdForName(name);
      if (user) {
        const customPath = `users/${user.uid}/customIngredients`;
        try {
          await deleteDoc(doc(db, customPath, id));
        } catch (dbErr) {
          handleFirestoreError(dbErr, OperationType.DELETE, customPath);
        }
      } else {
        const nextCustom = customItems.filter((x) => x.n !== name);
        setCustomItems(nextCustom);
        saveLocalCustom(nextCustom);
      }
    } else {
      if (user) {
        const delPath = `users/${user.uid}/deletedBase`;
        try {
          await setDoc(doc(db, delPath, delIdForName(name)), {
            ownerId: user.uid,
            name,
            createdAt: serverTimestamp(),
          });
        } catch (dbErr) {
          handleFirestoreError(dbErr, OperationType.CREATE, delPath);
        }
      } else {
        const nextDel = Array.from(new Set([...deletedBase, name]));
        setDeletedBase(nextDel);
        saveLocalDeleted(nextDel);
      }
    }
  };

  const resetBase = async () => {
    if (!deletedBase.length) return;
    if (user) {
      const delPath = `users/${user.uid}/deletedBase`;
      try {
        const batch = writeBatch(db);
        for (const name of deletedBase) {
          batch.delete(doc(db, delPath, delIdForName(name)));
        }
        await batch.commit();
      } catch (dbErr) {
        handleFirestoreError(dbErr, OperationType.DELETE, delPath);
      }
    } else {
      setDeletedBase([]);
      saveLocalDeleted([]);
    }
  };

  const handleQuickAddFromTable = () => {
    const trimmed = tq.trim().slice(0, 10);
    setCName(trimmed);
    cNameRef.current?.scrollIntoView({ block: 'center' });
    void lookupAndAdd(trimmed);
  };

  return (
    <main>
      <header>
        <h1>🥬 冰箱剩餘食材拯救器</h1>
        <p>勾選快過期的食材，幫你配對能做的懶人料理，並告訴你還能放幾天。</p>
      </header>

      <div className="card mut mode-bar" role="status">
        <div className="mode-text">
          {!authReady ? (
            <>⏳ 正在確認登入狀態…</>
          ) : user ? (
            <>
              ☁️ <b>雲端同步中</b>（{user.displayName || user.email}）：自訂食材與刪除記錄會同步保存在你的專屬資料庫，跨裝置皆可存取。
              {syncing ? '（載入中…）' : ''}
            </>
          ) : (
            <>
              💾 <b>訪客模式</b>：自訂食材與刪除記錄僅保存在這台裝置的瀏覽器；使用 Google 登入後即可跨裝置雲端同步。
            </>
          )}
          {syncError ? <div className="err">{syncError}</div> : null}
        </div>
        {authReady ? (
          <div className="mode-actions">
            {user ? (
              <button type="button" className="ghost" onClick={handleLogout} disabled={authBusy}>
                登出
              </button>
            ) : (
              <button type="button" onClick={handleLogin} disabled={authBusy}>
                使用 Google 登入
              </button>
            )}
          </div>
        ) : null}
      </div>

      <details>
        <summary>使用說明（點開查看）</summary>
        <ol className="mut">
          <li>在「步驟 1」勾選冰箱裡快過期的食材。</li>
          <li>在「步驟 2」輸入每項食材還剩幾天（預設 2 天；0 = 今天到期；負數 = 已過期）。</li>
          <li>「步驟 3」會依緊急程度排出料理，已過期的食材不會被推薦，請直接丟棄。</li>
          <li>找不到的食材，輸入名稱即可：系統會透過 Gemini 上網查出分類、圖示、冷藏／冷凍天數與可做的料理，查不到或資料不合理就不會新增；登入後會保存在你專屬的雲端資料庫，訪客模式則保存在這台裝置的瀏覽器。</li>
          <li>保存天數為一般參考值，實際請以外觀與氣味為準，有疑慮就不要吃。</li>
        </ol>
      </details>

      <section>
        <h2>步驟 1　勾選快過期的食材</h2>
        <div>
          {categories.map((cat) => (
            <div key={cat}>
              <div className="grp">{cat}</div>
              <div className="chips">
                {ingredients
                  .filter((i) => i.c === cat)
                  .map((i) => (
                    <label key={i.n} className="chip">
                      <input
                        type="checkbox"
                        checked={i.n in chosen}
                        onChange={(e) => toggleIngredient(i.n, e.target.checked)}
                      />
                      {i.e} {i.n}
                    </label>
                  ))}
              </div>
            </div>
          ))}
        </div>
        <div className="row">
          <span className="nm">找不到食材？輸入名稱，系統自動上網查詢</span>
          <input
            ref={cNameRef}
            type="text"
            className="wide"
            value={cName}
            onChange={(e) => setCName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !lookingUp) void lookupAndAdd();
            }}
            placeholder="例如：白菜"
            maxLength={10}
            aria-label="新食材名稱"
          />
          <button type="button" className="ghost" disabled={lookingUp} onClick={() => void lookupAndAdd()}>
            {lookingUp ? '查詢中…' : '查詢並新增'}
          </button>
          <span className={cMsg.bad ? 'err' : 'tip'} role="status">
            {cMsg.text}
          </span>
        </div>
      </section>

      <section>
        <h2>步驟 2　設定剩餘天數</h2>
        <div>
          {!selectedEntries.length ? (
            <p className="mut">尚未勾選任何食材。</p>
          ) : (
            selectedEntries.map(([n, raw]) => {
              const it = ingredients.find((i) => i.n === n);
              if (!it) return null;
              const p = parseDays(raw, DEFAULT_DAYS);
              let tip = '';
              let badge = null;
              if (p.ok) {
                const c = classify(p.value);
                badge = <span className={`tag ${c.level}`}>{c.label}</span>;
                if (c.level === 'expired') tip = '⚠️ 已過期，請丟棄，不會用於配對。';
                else if (it.z && p.value <= 3) tip = `💡 來不及吃可以冷凍，最多約 ${it.z} 天。`;
                else if (!it.z && p.value <= 1) tip = '此食材不建議冷凍，請盡快食用。';
              }
              return (
                <div key={n} className="row">
                  <span className="nm">
                    {it.e} {n}
                  </span>
                  <label className="mut">
                    還剩{' '}
                    <input
                      type="text"
                      inputMode="numeric"
                      value={raw}
                      placeholder={String(DEFAULT_DAYS)}
                      onChange={(e) => updateDays(n, e.target.value)}
                    />{' '}
                    天
                  </label>
                  {badge}
                  <span className="mut">冷藏約 {it.f} 天</span>
                  {p.ok ? (
                    tip ? (
                      <span className="tip">{tip}</span>
                    ) : null
                  ) : (
                    <span className="err">{p.error}</span>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      <section>
        <h2>步驟 3　可以做的懶人料理</h2>
        <div>
          {!selectedEntries.length ? (
            <p className="mut">請先勾選食材。</p>
          ) : (
            <>
              {matchResult.expired.length > 0 ? (
                <div className="warn">
                  ⚠️ {matchResult.expired.join('、')} 已過期，請丟棄，不納入配對。
                </div>
              ) : null}
              {!matchResult.list.length ? (
                <p className="mut">目前配不出料理，試著多勾幾項食材，或確認天數輸入正確。</p>
              ) : (
                matchResult.list.map((m) => {
                  const ready = m.missing.length === 0;
                  return (
                    <div key={`${m.r.n}-${m.r.from || 'base'}`} className="card">
                      <h3>
                        {m.r.e} {m.r.n}{' '}
                        <span className={`tag ${ready ? 'ok' : 'soon'}`}>
                          {ready ? '食材齊全' : `還缺 ${m.missing[0]}`}
                        </span>
                        {m.r.custom ? (
                          <>
                            {' '}
                            <span className="tag ok">🔎 查詢新增</span>
                          </>
                        ) : null}
                      </h3>
                      <div className="mut">
                        約 {m.r.min} 分鐘｜優先分數 {m.score}｜會用掉：{m.used.join('、')}
                      </div>
                      <div>{m.r.step}</div>
                      <div className="mut">成品冷藏約 {m.r.keep} 天內吃完。</div>
                    </div>
                  );
                })
              )}
            </>
          )}
        </div>
        <p className="mut">
          料理預設家裡有：<span>{STAPLES}</span>
        </p>
      </section>

      <section>
        <h2>食材保存天數表</h2>
        <div className="row row-top">
          <input
            type="text"
            className="wide"
            value={tq}
            onChange={(e) => setTq(e.target.value)}
            placeholder="搜尋食材或分類"
            aria-label="搜尋食材"
          />
          <button type="button" onClick={() => setTq((v) => v)}>
            搜尋
          </button>
          <button type="button" className="ghost" onClick={() => setTq('')}>
            清除
          </button>
          <button type="button" className="ghost" onClick={() => void resetBase()} disabled={!deletedBase.length}>
            恢復預設食材
          </button>
          <span className="mut">
            {tq.trim() ? '找到 ' : '共 '}
            {filteredTable.length} 筆
          </span>
        </div>
        <div className="wrap">
          <table>
            <thead>
              <tr>
                <th>食材</th>
                <th>分類</th>
                <th>冷藏</th>
                <th>冷凍</th>
                <th aria-label="操作" />
              </tr>
            </thead>
            <tbody>
              {!filteredTable.length ? (
                <tr>
                  <td colSpan={5}>
                    找不到「{tq.trim()}」。{' '}
                    <button type="button" className="ghost" onClick={handleQuickAddFromTable} disabled={lookingUp}>
                      查詢並新增這個食材
                    </button>
                  </td>
                </tr>
              ) : (
                filteredTable.map((i) => (
                  <tr key={i.n}>
                    <td>
                      {i.e} {i.n}
                      {i.custom ? (
                        <>
                          {' '}
                          <span className="tag ok">自訂</span>
                          {i.note ? <div className="mut">{i.note}</div> : null}
                          {i.src && i.src.length > 0 ? (
                            <div className="src-links">
                              {i.src.map((url, idx) => (
                                <a key={url} href={url} target="_blank" rel="noopener noreferrer">
                                  來源 {idx + 1}
                                </a>
                              ))}
                            </div>
                          ) : null}
                        </>
                      ) : null}
                    </td>
                    <td>{i.c}</td>
                    <td>{i.f} 天</td>
                    <td>{i.z ? `${i.z} 天` : '不建議'}</td>
                    <td>
                      <button type="button" className="ghost" onClick={() => void deleteIng(i.n)}>
                        刪除
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
