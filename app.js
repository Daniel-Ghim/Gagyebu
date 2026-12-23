'use strict';
const APP_VERSION = '2026.12.23-5';
/* =========================================================
   정산 가계부 — 오프라인 PWA (IndexedDB + Google Drive 동기화)
   ========================================================= */

/* ---------- 기본 유틸 ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const h = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const won = (n) => (n < 0 ? '-' : '') + Math.abs(Math.round(n || 0)).toLocaleString('ko-KR') + '원';
const num = (v) => { const s = String(v ?? '').replace(/[^\d.-]/g, ''); const n = parseFloat(s); return isNaN(n) ? 0 : n; };
const fmtInt = (n) => (n ? Math.round(n).toLocaleString('ko-KR') : '');
const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const ym = (d) => (d || '').slice(0, 7);
const thisMonth = () => ym(today());
const addMonth = (m, k) => { let [y, mo] = m.split('-').map(Number); mo += k; while (mo < 1) { mo += 12; y--; } while (mo > 12) { mo -= 12; y++; } return `${y}-${String(mo).padStart(2, '0')}`; };
const prevMonth = (m) => addMonth(m, -1);
const monthLabel = (m) => { const [y, mo] = m.split('-'); return `${y}년 ${Number(mo)}월`; };
/* 기본 공휴일(2026~2027). 실제로는 설정 → 공휴일 목록을 써요 (매년 추가 가능) */
const DEFAULT_HOL = [['2026-01-01', '신정'], ['2026-02-16', '설날 연휴'], ['2026-02-17', '설날'], ['2026-02-18', '설날 연휴'], ['2026-03-01', '삼일절'], ['2026-03-02', '대체공휴일'], ['2026-05-05', '어린이날'], ['2026-05-24', '부처님오신날'], ['2026-05-25', '대체공휴일'], ['2026-06-03', '지방선거'], ['2026-06-06', '현충일'], ['2026-08-15', '광복절'], ['2026-08-17', '대체공휴일'], ['2026-09-24', '추석 연휴'], ['2026-09-25', '추석'], ['2026-09-26', '추석 연휴'], ['2026-10-03', '개천절'], ['2026-10-05', '대체공휴일'], ['2026-10-09', '한글날'], ['2026-12-25', '성탄절'],
  ['2027-01-01', '신정'], ['2027-02-06', '설날 연휴'], ['2027-02-07', '설날'], ['2027-02-08', '설날 연휴'], ['2027-02-09', '대체공휴일'], ['2027-03-01', '삼일절'], ['2027-05-05', '어린이날'], ['2027-05-13', '부처님오신날'], ['2027-06-06', '현충일'], ['2027-08-15', '광복절'], ['2027-08-16', '대체공휴일'], ['2027-09-14', '추석 연휴'], ['2027-09-15', '추석'], ['2027-09-16', '추석 연휴'], ['2027-10-03', '개천절'], ['2027-10-04', '대체공휴일'], ['2027-10-09', '한글날'], ['2027-10-11', '대체공휴일'], ['2027-12-25', '성탄절'], ['2027-12-27', '대체공휴일']].map(([date, name]) => ({ date, name }));
const FIXED_HOL = ['01-01', '03-01', '05-05', '06-06', '08-15', '10-03', '10-09', '12-25'];
let _holSet = null, _holKey = '';
function holSet() { const hs = settings()?.holidays; if (_holSet === null || _holKey !== S.items.ver) { _holSet = new Set((hs || DEFAULT_HOL).map(x => x.date)); _holKey = S.items.ver; } return _holSet; }
const dstr = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
const isBizDay = (d) => { const w = new Date(d + 'T00:00:00').getDay(); return w !== 0 && w !== 6 && !holSet().has(d) && !FIXED_HOL.includes(d.slice(5)); };
const addDays = (d, n) => { const dt = new Date(d + 'T00:00:00'); dt.setDate(dt.getDate() + n); return dstr(dt); };
const monthDiff = (a, b) => { const [ay, am] = a.split('-').map(Number), [by, bm] = b.split('-').map(Number); return (by - ay) * 12 + (bm - am); };
/* 다음·이전 영업일 (주말·공휴일 건너뜀) */
function stepBizDay(d, dir) { const dt = new Date((d || today()) + 'T00:00:00'); for (let i = 0; i < 30; i++) { dt.setDate(dt.getDate() + dir); const s = dstr(dt); if (isBizDay(s)) return s; } return d; }
const nextBizDay = (d) => stepBizDay(d, 1), prevBizDay = (d) => stepBizDay(d, -1);
const fmtDate = (d) => d ? d.slice(2).replace(/-/g, '.') : '';

const DEFAULT_METHODS = ['일반', '네이버페이', '카카오페이', '토스페이', '카드사페이', '페이코'];
const MAIN_METHODS = ['네이버페이'];   // 바로 보이는 단추, 나머지는 [기타]. '일반'은 단추 없이 '아무것도 안 고름'으로 표시
/* 카드 결제방식 목록 (설정에서 바꾸거나 입력 중 [＋]로 추가) */
const methods = () => { const m = (typeof settings === 'function' && settings()?.methods) || DEFAULT_METHODS; return m.includes('일반') ? m : ['일반', ...m]; };
const FIXED_PAY = [{ id: 'cash', name: '현금' }, { id: 'transfer', name: '계좌이체' }];
const OVERSEAS = ['해외 오프라인', '해외 온라인'];
const GIFT_INDUSTRY = '상품권';

/* ---------- 저장소 (IndexedDB) ---------- */
let idb;
/* 저장된 항목 모음: 바뀔 때마다 번호(ver)가 올라가서, 종류별 목록은 바뀐 뒤 처음 한 번만 다시 모음 */
class ItemMap extends Map {
  constructor(it) { super(it); this.ver = 0; this.byType = null; this.at = -1; }
  set(k, v) { this.ver++; return super.set(k, v); }
  delete(k) { this.ver++; return super.delete(k); }
  clear() { this.ver++; return super.clear(); }
}
const S = { items: new ItemMap(), view: 'input', sel: new Set(), f: {}, billId: null, entryMode: (() => { const m = localStorage.getItem('gg_draft_mode'); return m && localStorage.getItem('gg_draft_' + m) ? m : 'expense'; })(),   // 쓰다 만 내용이 있으면 그 화면(지출·청구·수입)으로 시작
  cardMonth: thisMonth(), sumMonth: thisMonth(), stMonth: thisMonth(), billFilter: 'open' };

function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('jeongsan-gagyebu', 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('items', { keyPath: 'id' }); d.createObjectStore('blobs'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
function tx(store, mode, fn) {
  return new Promise((res, rej) => { const t = idb.transaction(store, mode); const st = t.objectStore(store); const out = fn(st); t.oncomplete = () => res(out instanceof IDBRequest ? out.result : out); t.onerror = () => rej(t.error); });
}
/* 설정은 기록 하나에 여러 항목(계좌·주제·업종·공휴일…)이 들어 있어서, 항목마다 고친 시각(_t)을 따로 적어 두고 동기화 때 항목별로 합침 */
let _stSnap = {}; const ST_META = ['id', 'type', 'updatedAt', 'createdAt', '_t', '_t0'];
const stSnap = (st) => { _stSnap = {}; Object.keys(st || {}).forEach(k => { if (!ST_META.includes(k)) _stSnap[k] = JSON.stringify(st[k]); }); };
const stTime = (st, k) => st._t?.[k] ?? st._t0 ?? st.updatedAt ?? 0;
function stampSettings(st, t) {   // 저장 직전, updatedAt을 바꾸기 전에 호출. t가 없으면(자동 변환) 원래 시각 + 1
  if (!st._t) { st._t = {}; st._t0 = st.updatedAt || 0; }
  new Set([...Object.keys(st), ...Object.keys(_stSnap)]).forEach(k => { if (!ST_META.includes(k) && JSON.stringify(st[k]) !== _stSnap[k]) st._t[k] = t || stTime(st, k) + 1; });
  stSnap(st);
}
function mergeSettings(l, r) {   // l에 r을 합침. 바뀐 게 있으면 true
  let ch = false; const t = {};
  new Set([...Object.keys(l), ...Object.keys(r)]).forEach(k => {
    if (ST_META.includes(k)) return; const a = stTime(l, k), b = stTime(r, k), ja = JSON.stringify(l[k]) || '', jb = JSON.stringify(r[k]) || '';
    t[k] = Math.max(a, b); if (ja !== jb && (b > a || (b === a && jb > ja))) { if (r[k] === undefined) delete l[k]; else l[k] = r[k]; ch = true; }
  });
  l._t = t; l._t0 = 0; l.updatedAt = Math.max(l.updatedAt || 0, r.updatedAt || 0); stSnap(l); return ch;
}
async function loadAll() { const all = await tx('items', 'readonly', st => st.getAll()); S.items = new ItemMap(all.map(i => [i.id, i])); stSnap(settings()); }
async function save(item, keepTime) { if (item.id === 'settings') stampSettings(item, Date.now()); if (!keepTime) item.updatedAt = Date.now(); if (!item.createdAt) item.createdAt = Date.now(); S.items.set(item.id, item); await tx('items', 'readwrite', st => st.put(item)); markDirty(); return item; }
async function saveMany(items) { const now = Date.now(); await tx('items', 'readwrite', st => { items.forEach(i => { if (i.id === 'settings') stampSettings(i, now); i.updatedAt = now; if (!i.createdAt) i.createdAt = now; S.items.set(i.id, i); st.put(i); }); }); markDirty(); }
async function remove(id) { const it = S.items.get(id); if (!it) return; it.deleted = true; await save(it); }
async function putBlob(id, blob) { await tx('blobs', 'readwrite', st => st.put(blob, id)); }
async function getBlob(id) { return tx('blobs', 'readonly', st => st.get(id)); }
async function delBlob(id) { await tx('blobs', 'readwrite', st => st.delete(id)); }
let _dirtyTimer = null;
function markDirty() { localStorage.setItem('gg_dirty', '1'); updateSyncLabel(); clearTimeout(_dirtyTimer); _dirtyTimer = setTimeout(() => autoSync('save'), 5000); }

function list(type) {
  const m = S.items;
  if (m.at !== m.ver || !m.byType) { m.byType = new Map(); for (const i of m.values()) { if (i.deleted) continue; let a = m.byType.get(i.type); if (!a) m.byType.set(i.type, a = []); a.push(i); } m.at = m.ver; }
  return [...(m.byType.get(type) || [])];   // 복사본을 돌려줘서 정렬해도 원본은 그대로
}
const get = (id) => { const i = S.items.get(id); return i && !i.deleted ? i : null; };
const settings = () => S.items.get('settings');

/* ---------- 초기 데이터 ---------- */
async function seed() {
  if (S.items.get('settings')) return migrate();
  const st = {
    id: 'settings', type: 'settings', ownerName: '', ownerPhone: '', bank: '', account: '', holder: '', billNote: '확인 후 아래 계좌로 입금 부탁드립니다. 감사합니다.',
    industries: ['일반', '마트/식료품', '온라인쇼핑', '생활용품', '사무용품', '편의점', '카페', '빵집', '음식점', '배달', '주유', '교통', '통신', '의료/약국', '상품권', '해외 오프라인', '해외 온라인', '기타']
  };
  // 기본 항목은 고정 ID + 아주 오래된 수정시각: 여러 기기에서 처음 켜도 중복되지 않고, 사용자가 고친 값이 항상 이김
  const cats = [['cat_sangtech', '상테크', 'sangtech', ''], ['cat_life', '내 생활', 'life', ''], ['cat_mom', '청구_엄마', 'bill', '어머니'], ['cat_dad', '청구_아빠', 'bill', '아버지'], ['cat_kim', '청구_김윤정', 'bill', '김윤정 전도사님'], ['cat_church', '청구_교회', 'bill', '교회']]
    .map(([id, name, kind, recipient], i) => ({ id, type: 'category', name, kind, recipient, order: i }));
  const ms = [['G마켓', '온라인쇼핑'], ['쿠팡', '온라인쇼핑'], ['네이버쇼핑', '온라인쇼핑'], ['이마트', '마트/식료품'], ['홈플러스', '마트/식료품'], ['다이소', '생활용품'], ['스타벅스', '카페'], ['파리바게뜨', '빵집'], ['GS25', '편의점'], ['CU', '편의점'], ['배달의민족', '배달'], ['쿠팡이츠', '배달']]
    .map(([name, industry], i) => ({ id: 'mer_seed_' + i, type: 'merchant', name, industry }));
  const all = [st, ...cats, ...ms]; all.forEach(i => { i.updatedAt = 1; i.createdAt = 1; });
  await tx('items', 'readwrite', s => all.forEach(i => { S.items.set(i.id, i); s.put(i); })); stSnap(st);
  localStorage.removeItem('gg_dirty');
  await migrate();
}
/* 앱이 스스로 바꾸는 값(새 버전 변환)은 수정시각을 아주 조금만 올림: '지금'으로 찍으면, 새 기기의 빈 설정이
   동기화 때 더 최신으로 취급돼 다른 기기에서 직접 넣은 계좌·이름·받는 분을 덮어써 버림 */
async function saveMig(items) { items.forEach(i => { if (i.id === 'settings') stampSettings(i); i.updatedAt = (i.updatedAt || 0) + 1; if (!i.createdAt) i.createdAt = Date.now(); }); await tx('items', 'readwrite', st => items.forEach(i => { S.items.set(i.id, i); st.put(i); })); markDirty(); }
/* 새 버전에서 추가된 기본 항목 (이미 있거나 사용자가 지운 적이 있으면 건드리지 않음) */
async function migrate() {
  const add = [
    { id: 'cat_kream', type: 'category', name: '크림테크', kind: 'kream', recipient: '', order: 0.5 },
    { id: 'cat_etctech', type: 'category', name: '기타테크', kind: 'etctech', recipient: '', order: 2.5 },
    { id: 'mer_kream', type: 'merchant', name: 'KREAM', industry: '온라인쇼핑' }
  ].filter(i => !S.items.has(i.id));
  if (add.length) { add.forEach(i => { i.updatedAt = 1; i.createdAt = 1; }); await tx('items', 'readwrite', st => add.forEach(i => { S.items.set(i.id, i); st.put(i); })); }
  const st = settings();
  if (st && !st.catV2) {
    const plan = { cat_life: ['내 생활', 0], cat_sangtech: ['상테크', 1], cat_kream: ['크림테크', 2], cat_etctech: ['기타테크', 2.5], cat_mom: ['엄마청구', 3, '청구_엄마'], cat_dad: ['아빠청구', 4, '청구_아빠'], cat_church: ['교회청구', 5, '청구_교회'], cat_kim: ['김윤정 청구', 6, '청구_김윤정'] };
    const ch = [];
    list('category').forEach(c => { const pl = plan[c.id]; if (pl) { c.order = pl[1]; if (pl[2] && c.name === pl[2]) c.name = pl[0]; } else c.order = 10 + (c.order || 0); ch.push(c); });
    st.catV2 = true; if (!st.topics) st.topics = [...DEFAULT_TOPICS]; ch.push(st);
    await saveMig(ch);
  }
  if (st && !st.topics) { st.topics = [...DEFAULT_TOPICS]; await saveMig([st]); }
  { const kim = get('cat_kim'); const lotte = list('card').find(c => /올마이/.test(c.name + c.issuer)); if (kim && !kim.defaultPayId && !kim.kimPaySet && lotte) { kim.defaultPayId = lotte.id; kim.defaultMethod = '일반'; kim.kimPaySet = true; await saveMig([kim]); } }
  if (st && !st.dmV2) {   // 카드 전체: 기본 결제 방법은 '선택 안 함'(일반). 네이버페이 등은 해당될 때만 직접 고름
    const ch = [st]; list('card').forEach(c => { if (c.defaultMethod && c.defaultMethod !== '일반') { c.defaultMethod = ''; ch.push(c); } });
    const kim = get('cat_kim'), lotte = list('card').find(c => /올마이/.test((c.issuer || '') + (c.name || '')));
    if (kim && lotte) { kim.defaultPayId = lotte.id; kim.defaultMethod = '일반'; kim.kimPaySet = true; ch.push(kim); }
    st.dmV1 = true; st.dmV2 = true; await saveMig(ch);
  }
  if (st && !st.clsV2) {   // 교회 청구 범주: 예산 과목(관) 기준 목록으로. 예전 기본 범주로 입력한 건은 새 이름으로
    const OLD = ['사무용품', '비품', '방송용품', '소모품'], map = { '사무용품': '사무행정', '방송용품': '방송·미디어' };
    const ch = [st]; if (!st.clsList || st.clsList.join('|') === OLD.join('|')) delete st.clsList;
    list('expense').forEach(e => { if (e.cls && map[e.cls] && !(st.clsList || []).includes(e.cls)) { e.cls = map[e.cls]; ch.push(e); } });
    st.clsV2 = true; await saveMig(ch);
  }
  if (st && !st.dmV3) {   // 와우리는 항상 네이버페이가 기본 (해당 안 될 땐 그 건만 눌러서 해제)
    const ch = [st]; list('card').forEach(c => { if (/와우리/.test(c.name || '') && c.defaultMethod !== '네이버페이') { c.defaultMethod = '네이버페이'; ch.push(c); } });
    st.dmV3 = true; await saveMig(ch);
  }
  if (st && !st.dmV1) { const ch = [st]; list('card').forEach(c => { if (!c.defaultMethod && /와우리/.test(c.name)) { c.defaultMethod = '네이버페이'; ch.push(c); } }); st.dmV1 = true; await saveMig(ch); }
  if (st && !st.indV2) { const main = ['일반', '마트/식료품', '편의점', '온라인쇼핑', '음식점', '배달', '카페', '주유', '통신']; st.industries = [...main.filter(i => st.industries.includes(i)), ...st.industries.filter(i => !main.includes(i))]; st.indV2 = true; await saveMig([st]); }
  if (st && !st.mV2) { if (st.methods && !st.methods.includes('토스페이')) st.methods.splice(Math.min(3, st.methods.length), 0, '토스페이'); st.mV2 = true; await saveMig([st]); }
  if (st && !st.holidays) { st.holidays = DEFAULT_HOL.map(x => ({ ...x })); await tx('items', 'readwrite', s => s.put(st)); }   // 수정시각은 그대로
  // 입금 기록·이벤트 지급 기록을 따로 떨어진 기록으로 (두 기기에서 동시에 기록해도 둘 다 남도록)
  const out = [];
  list('bill').forEach(b => {
    if ((b.payments || []).length) { b.payments.forEach(pm => { if (!S.items.has(pm.id)) out.push({ id: pm.id, type: 'payment', billId: b.id, date: pm.date, amount: num(pm.amount), memo: pm.memo || '' }); }); b.payments = []; out.push(b); }
    if (!b.snap) { b.snap = {}; b.expenseIds.forEach(id => { const e = get(id); if (e) b.snap[id] = e.amount; }); if (!out.includes(b)) out.push(b); }
  });
  list('event').forEach(ev => { if ((ev.received || []).length) { ev.received.forEach(r => { if (!S.items.has(r.id)) out.push({ id: r.id, type: 'evrecv', eventId: ev.id, date: r.date, amount: num(r.amount) }); }); ev.received = []; out.push(ev); } });
  if (out.length) await saveMig(out);
}

/* ---------- 조회 도우미 ---------- */
const merchants = () => byRecent(list('merchant').sort((a, b) => a.name.localeCompare(b.name, 'ko')), recentRank('merchantId'), m => m.id);
const cats = () => list('category').sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
const catName = (id) => get(id)?.name || '(삭제된 분류)';
const isBillCat = (id) => get(id)?.kind === 'bill';
/* 카드 표시 이름: "카드사 카드명" (예: 우리 디어쇼퍼). 카드사 끝의 "카드"는 빼고, 카드명이 이미 카드사로 시작하면 그대로 */
function cardLabel(c) { if (!c) return ''; const is = String(c.issuer || '').trim().replace(/카드$/, ''); const nm = String(c.name || '').trim(); return !is || nm.startsWith(is) ? nm : `${is} ${nm}`; }
const cards = () => list('card').sort((a, b) => cardLabel(a).localeCompare(cardLabel(b), 'ko'));
const otherPays = () => [...FIXED_PAY, ...list('paymethod').sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))];
const payName = (id) => { const f = FIXED_PAY.find(p => p.id === id); if (f) return f.name; const it = get(id); return it ? (it.type === 'card' ? cardLabel(it) : it.name) : '-'; };
/* 최근에 입력한 순서: 입력(저장)한 시각 기준으로 매번 새로 계산 */
function recentRank(field) { const m = new Map(); list('expense').sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).forEach(e => { const v = e[field]; if (v && !m.has(v)) m.set(v, m.size); }); return m; }
function byRecent(arr, rank, key = (x) => x) { return arr.map((x, i) => [x, i]).sort((a, b) => (rank.has(key(a[0])) ? rank.get(key(a[0])) : 1e6 + a[1]) - (rank.has(key(b[0])) ? rank.get(key(b[0])) : 1e6 + b[1])).map(x => x[0]); }
const merchName = (e) => get(e.merchantId)?.name || e.merchantName || e.topic || '-';
const industryOf = (e) => e.industry || get(e.merchantId)?.industry || (typeof TOPIC_IND !== 'undefined' && TOPIC_IND[e.topic]) || '기타';
const isGift = (e) => get(e.categoryId)?.kind === 'sangtech' || industryOf(e) === GIFT_INDUSTRY;
const TECH_KINDS = ['sangtech', 'kream', 'etctech'];
const TECH_NAME = { sangtech: '상테크', kream: '크림', etctech: '기타테크' };
const isTechCat = (id) => TECH_KINDS.includes(get(id)?.kind);
const expenses = () => list('expense').sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt - a.createdAt));
const bills = () => list('bill').sort((a, b) => (b.issued || '').localeCompare(a.issued || '') || b.createdAt - a.createdAt);
function billMap() { const m = new Map(); bills().forEach(b => b.expenseIds.forEach(id => m.set(id, b))); return m; }
function receiptMap() { const m = new Map(); list('receipt').forEach(r => r.expenseIds.forEach(id => { if (!m.has(id)) m.set(id, []); m.get(id).push(r); })); return m; }
const billAmt = (b, id) => (b.snap && b.snap[id] !== undefined) ? b.snap[id] : (get(id)?.amount || 0);
const billTotal = (b) => b.expenseIds.reduce((s, id) => s + billAmt(b, id), 0);
const billPayments = (b) => list('payment').filter(p => p.billId === b.id).sort((x, y) => x.date.localeCompare(y.date));
const billDiffs = (b) => b.expenseIds.map(id => ({ e: get(id), snap: billAmt(b, id) })).filter(x => x.e && x.e.amount !== x.snap);
const billPaid = (b) => billPayments(b).reduce((s, p) => s + num(p.amount), 0);
function billStatus(b) { const t = billTotal(b), p = billPaid(b); if (p <= 0) return ['미수', 'bad']; if (p < t) return ['일부 받음', 'warn']; return ['완료', 'good']; }

/* ---------- 할부 ---------- */
function instSchedule(e) {
  const n = num(e.inst) || 1, amt = e.amount;
  if (n <= 1 || amt <= 0) return [{ k: 0, principal: amt, interest: 0 }];
  const r = e.instFree === false ? (parseFloat(e.instRate) || 0) / 100 / 12 : 0;
  const base = Math.floor(amt / n); let rem = amt; const out = [];
  for (let k = 0; k < n; k++) { const p = k === 0 ? amt - base * (n - 1) : base; out.push({ k, principal: p, interest: Math.round(rem * r) }); rem -= p; }
  return out;
}
const instInterest = (e) => instSchedule(e).reduce((a, x) => a + x.interest, 0);
const isInst = (e) => (num(e.inst) || 1) > 1;
/* ---------- 취소(환불) ---------- */
function refundMap() { const m = new Map(); list('expense').forEach(x => { if (x.refOf && x.amount < 0) m.set(x.refOf, (m.get(x.refOf) || 0) + x.amount); }); return m; }
const netAmount = (e, rm) => e.amount + ((rm || refundMap()).get(e.id) || 0);

/* =========================================================
   카드 혜택 엔진
   ========================================================= */
function cardExpenses(cardId, month) { return list('expense').filter(e => e.payId === cardId && ym(e.date) === month).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt); }
/* 실적에 잡히는 금액: 할부를 "매달 나눠서"로 설정한 카드는 할부 원금을 달마다 나눠 넣음 */
function perfContribs(card, month) {
  const out = [];
  list('expense').forEach(e => {
    if (e.payId !== card.id) return;
    if (isInst(e) && card.instPerf === 'split') { const k = monthDiff(ym(e.date), month); const sch = instSchedule(e); if (k >= 0 && k < sch.length) out.push({ e, amt: sch[k].principal }); }
    else if (ym(e.date) === month) out.push({ e, amt: e.amount });
  });
  return out;
}
function perf(card, month, scope) {
  let s = 0;
  perfContribs(card, month).forEach(({ e, amt }) => {
    if (isGift(e) && !card.giftPerf) return;
    const ov = OVERSEAS.includes(industryOf(e));
    if (scope === 'overseas' && !ov) return; if (scope === 'domestic' && ov) return;
    s += amt;
  });
  list('adjust').filter(a => a.cardId === card.id && a.month === month).forEach(a => {
    if (scope === 'all' || a.scope === scope) s += num(a.amount);
  });
  return s;
}
const condMet = (card, cond, month) => perf(card, prevMonth(month), cond.scope) >= num(cond.amount);
function ruleMatch(card, rule, ctx) {
  if (ctx.gift && !card.giftReward) return false;
  if (ctx.inst && card.instReward === false) return false;
  if (num(rule.minPerTx) && ctx.amount < num(rule.minPerTx)) return false;
  const v = rule.targetValues || [];
  switch (rule.targetKind) {
    case 'method': return v.includes(ctx.method);
    case 'industry': return v.includes(ctx.industry);
    case 'merchant': return v.includes(ctx.merchantId);
    default: return true;
  }
}
const rawBenefit = (rule, amount) => rule.benefitType === 'fixed' ? num(rule.value) : Math.floor(amount * num(rule.value) / 100);
function eligibleRules(card, month) {
  return (card.rules || []).filter(r => { if (!r.requireCond) return true; const c = (card.conds || []).find(c => c.id === r.requireCond); return !c || condMet(card, c, month); });
}
/* 한 건의 혜택을 계산 (state의 한도 사용량을 반영해 갱신) */
function applyTx(card, rules, state, ctx, commit) {
  const capLeft = (r) => num(r.cap) ? Math.max(0, num(r.cap) - (state.used[r.id] || 0)) : Infinity;
  const app = rules.filter(r => ruleMatch(card, r, ctx)).map(r => ({ r, b: Math.min(rawBenefit(r, ctx.amount), capLeft(r)) }));
  const stack = app.filter(a => a.r.stack !== false);
  const solo = app.filter(a => a.r.stack === false).sort((x, y) => y.b - x.b)[0];
  let parts = [...stack]; if (solo) parts.push(solo);
  let total = parts.reduce((s, a) => s + a.b, 0);
  if (num(card.totalCap)) { const left = Math.max(0, num(card.totalCap) - state.total); if (total > left) { const k = total ? left / total : 0; parts = parts.map(a => ({ ...a, b: Math.floor(a.b * k) })); total = parts.reduce((s, a) => s + a.b, 0); } }
  if (commit) { parts.forEach(a => state.used[a.r.id] = (state.used[a.r.id] || 0) + a.b); state.total += total; }
  return { total, parts };
}
function cardMonthCalc(card, month) {
  const rules = eligibleRules(card, month);
  const state = { used: {}, total: 0 }; const per = new Map(); const refunds = [];
  cardExpenses(card.id, month).forEach(e => {
    if (e.amount < 0 && e.refOf) { refunds.push(e); return; }
    if (e.amount <= 0) return;
    if (e.ptRate !== undefined && e.ptRate !== '' && e.ptRate !== null) { const t = Math.floor(num(e.ptBase || e.amount) * num(e.ptRate) / 100); state.total += t; per.set(e.id, t); return; }
    const r = applyTx(card, rules, state, { amount: e.amount, method: e.method || '일반', industry: industryOf(e), merchantId: e.merchantId, gift: isGift(e), inst: isInst(e) }, true);
    per.set(e.id, r.total);
  });
  // 취소 건: 원래 결제의 혜택을 취소 비율만큼 차감
  refunds.forEach(x => {
    const o = get(x.refOf); if (!o || o.amount <= 0) return;
    const ob = ym(o.date) === month ? (per.get(o.id) || 0) : (ym(o.date) < month ? benefitOf(o) : 0);
    const minus = -Math.round(ob * Math.min(1, -x.amount / o.amount)); per.set(x.id, minus); state.total += minus;
  });
  return { rules, state, per };
}
let _benefitCache = null;
function benefitOf(e) {
  if (!_benefitCache || _benefitCache.ver !== S.items.ver) { _benefitCache = new Map(); _benefitCache.ver = S.items.ver; }   // 기록이 바뀌면 새로 계산
  const card = get(e.payId); if (!card || card.type !== 'card') return 0;
  const key = card.id + '|' + ym(e.date);
  if (!_benefitCache.has(key)) _benefitCache.set(key, cardMonthCalc(card, ym(e.date)).per);
  return _benefitCache.get(key).get(e.id) || 0;
}
/* ---------- 카드값(결제 예정) ---------- */
function cardBill(card, usageMonth) {
  let total = 0, inst = 0, intr = 0;
  list('expense').forEach(e => {
    if (e.payId !== card.id) return;
    if (isInst(e)) { const k = monthDiff(ym(e.date), usageMonth); const sch = instSchedule(e); if (k >= 0 && k < sch.length) { const v = sch[k].principal + sch[k].interest; total += v; inst += v; intr += sch[k].interest; } }
    else if (ym(e.date) === usageMonth) total += e.amount;
  });
  return { total, inst, intr };
}
function payDateOf(card, usageMonth) {
  const pm = addMonth(usageMonth, 1); const [y, m] = pm.split('-').map(Number); const last = new Date(y, m, 0).getDate();
  const d = `${pm}-${String(Math.min(num(card.payDay) || 14, last)).padStart(2, '0')}`;
  return isBizDay(d) ? d : nextBizDay(d);
}
function cashFlow(days = 45) {
  const t = today(); const end = dstr(new Date(Date.now() + days * 864e5)); const items = [];
  cards().forEach(c => [addMonth(thisMonth(), -1), thisMonth()].forEach(um => { const pd = payDateOf(c, um); if (pd >= t && pd <= end) { const b = cardBill(c, um); if (b.total) items.push({ date: pd, label: `💳 ${cardLabel(c)} 카드값 (${Number(um.slice(5))}월 이용${b.inst ? `, 할부 ${won(b.inst)} 포함` : ''})`, out: b.total }); } }));
  const st = {};
  list('expense').forEach(e => { if (!e.cashout || !isTechCat(e.categoryId)) return; const sd = settleDateOf(e); if (sd < t || sd > end) return; const k = sd + (TECH_NAME[get(e.categoryId)?.kind] || '테크'); st[k] = st[k] || { date: sd, kind: k.slice(10), n: 0, v: 0 }; st[k].n++; st[k].v += e.cashout; });
  Object.values(st).forEach(x => items.push({ date: x.date, label: `🔁 ${x.kind} 정산 ${x.n}건`, in: x.v }));
  recurs().forEach(r => { if (r.active === false) return; const inc = rKind(r) === 'income'; if (!inc && get(r.payId)?.type === 'card') return;   // 카드 정기 지출은 카드값에 포함
    [thisMonth(), addMonth(thisMonth(), 1)].forEach(m => { if (m < (r.from || '0000-00')) return; const s = recurStatus(r, m); if ((s.st === 'upcoming' || s.st === 'due') && s.date >= t && s.date <= end) items.push(inc ? { date: s.date, label: `💰 ${r.name} (정기 수입)`, in: recurAmount(r) } : { date: s.date, label: `🔁 ${r.name} (정기 지출 · ${payName(r.payId)})`, out: recurAmount(r) }); }); });
  events().forEach(ev => { const c = evCalc(ev); if (c.status === '지급 대기' && ev.payoutDate && ev.payoutDate <= end) items.push({ date: ev.payoutDate, label: `🎁 ${ev.name}${ev.rewardType ? ` (${ev.rewardType})` : ''}`, in: c.expected, pt: ev.rewardType !== '캐시백' }); });
  return items.sort((a, b) => a.date.localeCompare(b.date));
}
function remainText(rule, used) {
  if (!num(rule.cap)) return '한도 없음';
  const left = Math.max(0, num(rule.cap) - used);
  if (left <= 0) return '<span class="bad">이번 달 한도 소진</span>';
  if (rule.benefitType === 'fixed') return `혜택 ${won(left)} 남음`;
  const pay = Math.ceil(left / (num(rule.value) / 100));
  return `<b>${won(pay)}</b> 더 결제하면 한도 소진 <span class="muted">(혜택 ${won(left)} 남음)</span>`;
}
function ruleDesc(card, r) {
  const t = { all: '전체', method: '결제방식', industry: '업종', merchant: '구매처' }[r.targetKind || 'all'];
  const vals = r.targetKind === 'merchant' ? (r.targetValues || []).map(id => get(id)?.name || '?') : (r.targetValues || []);
  const b = r.benefitType === 'fixed' ? `${won(r.value)} 할인` : `${r.value}% ${r.benefitType === 'discountPct' ? '할인' : '적립'}`;
  const cond = r.requireCond ? (card.conds || []).find(c => c.id === r.requireCond) : null;
  return `${t}${vals.length ? ': ' + vals.join(', ') : ''} · ${b}${num(r.minPerTx) ? ` · 건당 ${won(r.minPerTx)} 이상` : ''}${cond ? ` · 조건: ${cond.name || won(cond.amount)}` : ''}${r.stack === false ? ' · 중복불가' : ''}`;
}

/* =========================================================
   UI 공통
   ========================================================= */
function toast(msg) { const t = $('.toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('show'), 2200); }
const modalStack = [];
function openModal(html, { wide = false, mount, onClose } = {}) {
  const back = document.createElement('div'); back.className = 'back';
  back.innerHTML = `<div class="box ${wide ? 'wide' : ''}">${html}</div>`;
  $('#modal-root').appendChild(back);
  modalStack.push({ back, onClose });
  back.addEventListener('mousedown', (e) => { if (e.target === back) closeModal(); });
  const box = $('.box', back);
  if (mount) mount(box);
  koInputs(box);
  return box;
}
/* 글자 입력 칸에 한국어 힌트 (일부 키보드가 영어로 바뀌는 문제 완화) */
function koInputs(root) { $$('input:not([type]), input[type=text], input[type=search], textarea', root).forEach(i => { if (!i.getAttribute('inputmode') || i.getAttribute('inputmode') === 'text') { i.lang = 'ko'; i.setAttribute('autocapitalize', 'off'); i.setAttribute('autocorrect', 'off'); } }); }
/* 브라우저 기본 입력창(prompt) 대신 앱 안의 입력창 */
function askText(title, placeholder = '', value = '') {
  return new Promise(res => {
    openModal(mhd(h(title)) + `<input name="ask" lang="ko" style="width:100%" value="${h(value)}" placeholder="${h(placeholder)}"><div class="mft"><button class="btn" data-close>취소</button><button class="btn pri" data-ok>확인</button></div>`, {
      onClose: () => res(null),
      mount: (box) => { const inp = $('[name=ask]', box); const ok = () => { const v = inp.value.trim(); if (!v) return toast('내용을 입력하세요'); res(v); closeModal(); }; $('[data-ok]', box).onclick = ok; inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ok(); } }); setTimeout(() => inp.focus(), 30); }
    });
  });
}
function closeModal() { const l = modalStack.pop(); if (!l) return; l.back.remove(); if (l.onClose) l.onClose(); if (!modalStack.length && S.needRender) setTimeout(softRender, 50); }
/* 다른 기기 변경을 받았을 때: 입력 중이면 끝날 때까지 화면 갱신을 미룸 */
/* 수정·삭제 뒤 화면 갱신: 입력 화면이면 아래 목록만 다시 그려서 고른 분류와 쓰던 내용을 그대로 둠 */
function refreshView() { if (S.view === 'input' && S.entryMode !== 'income' && S.refreshRecent && $('#entry')) S.refreshRecent(); else render(); }
/* ===== 작성 중 임시 저장 =====
   입력 화면(지출·청구·수입)에 쓰던 내용을 칠 때마다 이 기기에 저장해 두고,
   다른 창·앱에 다녀오거나 앱이 다시 시작돼도 그대로 되살림. 저장하면 지워짐 */
const DRAFT_TEXT = ['merchantText', 'item', 'amount', 'memo', 'source', 'cashout', 'extraCost', 'ptRate', 'ptBase', 'acqAmount', 'instRate'];
const draftKey = (mode) => 'gg_draft_' + mode;
function draftHasText(form) { return !!form && DRAFT_TEXT.some(n => ($(`[name=${n}]`, form)?.value || '').trim() && !($(`[name=${n}]`, form).closest('[data-merrow]')?.style.display === 'none')); }
function draftSave(form, mode) {
  if (!form || !form.isConnected) return;   // 저장 직후 사라진 폼의 내용이 다시 임시 저장되지 않게
  if (!draftHasText(form)) { localStorage.removeItem(draftKey(mode)); return; }
  const f = {}; $$('[name]', form).forEach(el => { if (el.type !== 'checkbox' && el.type !== 'file') f[el.name] = el.value; });
  localStorage.setItem('gg_draft_mode', mode);
  localStorage.setItem(draftKey(mode), JSON.stringify({ at: Date.now(), f, indManual: form.dataset.indManual || '', instFree: $('[data-instfree]', form)?.classList.contains('on') ?? null }));
}
function draftLoad(mode) { try { const d = JSON.parse(localStorage.getItem(draftKey(mode)) || 'null'); return d && Date.now() - d.at < 14 * 864e5 ? d : null; } catch (e) { return null; } }
function draftClear(mode) { localStorage.removeItem(draftKey(mode)); }
/* 화면을 그린 뒤 임시 저장된 내용을 칸에 다시 채움 */
function draftRestore(form, d) {
  const set = (n, v) => { const el = $(`[name=${n}]`, form); if (!el || v == null || el.value === v) return; el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
  const pk = form._pick;
  if (pk) {
    if (d.f.payId && d.f.payId !== pk.pay.f.value && (get(d.f.payId) || FIXED_PAY.find(p => p.id === d.f.payId))) pk.setPay(d.f.payId);
    if (d.f.method && d.f.method !== pk.mth.f.value) { pk.mth.set(d.f.method); pk.mth.f.dispatchEvent(new Event('change')); }
    if (d.indManual && d.f.industry) { form.dataset.indManual = '1'; pk.ind.set(d.f.industry); pk.ind.f.dispatchEvent(new Event('change')); }
    if (d.instFree != null) $('[data-instfree]', form)?.classList.toggle('on', d.instFree);
  }
  ['date', 'inst', 'refOf', 'soldDate', 'settleDate', ...DRAFT_TEXT].forEach(n => set(n, d.f[n]));
  if (d.f.cls && $('[name=cls]', form)) { $('[name=cls]', form).value = d.f.cls; const b = $('[data-clschips]', form); if (b) b.innerHTML = clsChips(d.f.cls); }
  if (pk && d.f.merchantId && !d.f.merchantText) set('merchantId', d.f.merchantId);
  if (!d.indManual && form._autoInd) form._autoInd();
}
const draftFlush = () => { const d = S.draftForm; if (d && d.form.isConnected) draftSave(d.form, d.mode); };
addEventListener('pagehide', draftFlush);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') draftFlush(); });
function softRender() {
  const ae = document.activeElement;
  if (modalStack.length || (ae && $('main')?.contains(ae) && /INPUT|SELECT|TEXTAREA/.test(ae.tagName) && (ae.value || '').length)) { S.needRender = true; return; }
  if (S.view === 'input' && draftHasText($('#entry'))) { S.needRender = false; if (S.refreshRecent) S.refreshRecent(); updateSyncLabel(); return; }   // 쓰던 입력은 그대로 두고 아래 목록만
  render();
}
document.addEventListener('focusout', () => setTimeout(() => { if (S.needRender) softRender(); }, 400));
const mhd = (t) => `<div class="mhd"><h2>${t}</h2><button class="btn link" data-close>닫기 ✕</button></div>`;
/* 금액 칸 계산식: 830000+5000, 900000-20000, (10000+5000)*2 … 칸을 벗어나거나 Enter를 누르면 계산돼요 */
function evalExpr(str, keepDecimal) {
  const s = String(str ?? '').replace(/[,\s원]/g, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/=+$/, ''); let i = 0;   // 끝에 = 를 붙여도 계산
  const numTok = () => { const m = s.slice(i).match(/^\d+(\.\d+)?/); if (!m) throw 0; i += m[0].length; return parseFloat(m[0]); };
  const factor = () => { if (s[i] === '-') { i++; return -factor(); } if (s[i] === '+') { i++; return factor(); } if (s[i] === '(') { i++; const v = expr(); if (s[i] !== ')') throw 0; i++; return v; } return numTok(); };
  const term = () => { let v = factor(); while (s[i] === '*' || s[i] === '/') { const o = s[i++]; const r = factor(); v = o === '*' ? v * r : v / r; } return v; };
  const expr = () => { let v = term(); while (s[i] === '+' || s[i] === '-') { const o = s[i++]; const r = term(); v = o === '+' ? v + r : v - r; } return v; };
  try { if (!s) return null; const v = expr(); return i === s.length && isFinite(v) ? (keepDecimal ? Math.round(v * 1000) / 1000 : Math.round(v)) : null; } catch { return null; }
}
const isExpr = (v) => { const s = String(v ?? '').replace(/[,\s]/g, ''); return /[+*/()×÷]/.test(s) || /\d-/.test(s); };
const numx = (v) => isExpr(v) ? (evalExpr(v) ?? 0) : num(v);
const NUM_SEL = 'input.amt, input[inputmode="numeric"], input[inputmode="decimal"]';
function bindAmount(root) {
  $$(NUM_SEL, root).forEach(inp => {
    if (inp._amt) return; inp._amt = 1; const isAmt = inp.classList.contains('amt');
    inp.addEventListener('input', () => {
      const ex = isExpr(inp.value); inp.classList.toggle('expr', ex);
      if (!isAmt) return;
      // 금액 칸: 계산식 안의 숫자마다 천 단위 쉼표 (830,000+5,000), 커서 위치는 그대로
      const caret = inp.selectionStart ?? inp.value.length; const before = inp.value.slice(0, caret).replace(/,/g, '').length;
      let nv;
      if (ex) nv = inp.value.replace(/[^\d.,+\-*/()×÷\s]/g, '').replace(/[\d,]+(\.\d*)?/g, (m) => { const [i, d] = m.split('.'); const dg = i.replace(/,/g, ''); return (dg ? Number(dg).toLocaleString('ko-KR') : '') + (d !== undefined ? '.' + d : ''); });
      else { const neg = inp.value.trim().startsWith('-'); const v = inp.value.replace(/[^\d]/g, ''); nv = v ? (neg ? '-' : '') + Number(v).toLocaleString('ko-KR') : (neg ? '-' : ''); }
      if (nv === inp.value) return;
      inp.value = nv;
      let k = 0, pos = 0; while (pos < nv.length && k < before) { if (nv[pos] !== ',') k++; pos++; }
      try { inp.setSelectionRange(pos, pos); } catch (_) { }
    });
    inp._calc = () => {
      if (!isExpr(inp.value)) return; const v = evalExpr(inp.value, !isAmt); if (v === null) return toast('계산식을 확인해 주세요');
      inp.value = isAmt ? (v < 0 ? '-' : '') + Math.abs(v).toLocaleString('ko-KR') : String(v); inp.classList.remove('expr'); inp.dispatchEvent(new Event('input', { bubbles: true }));
    };
    inp.addEventListener('blur', inp._calc); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp._calc(); });
  });
}
/* 폰: 숫자 칸에 들어가면 키보드 위에 [+ − × ÷ ( ) =] 줄을 띄움 (숫자 키패드엔 기호가 없어서) */
function setupOpBar() {
  if (!matchMedia('(pointer:coarse)').matches) return;
  const bar = document.createElement('div'); bar.id = 'opbar';
  bar.innerHTML = ['+', '−', '×', '÷', '(', ')', '='].map(k => `<button type="button" data-op="${k}">${k}</button>`).join('');
  document.body.appendChild(bar); let target = null;
  const place = () => { const vv = window.visualViewport; if (!vv) return; bar.style.top = (vv.offsetTop + vv.height - bar.offsetHeight) + 'px'; };
  document.addEventListener('focusin', (e) => { if (e.target.matches && e.target.matches(NUM_SEL)) { target = e.target; bar.classList.add('show'); place(); } });
  document.addEventListener('focusout', () => setTimeout(() => { if (!document.activeElement || !document.activeElement.matches(NUM_SEL)) { bar.classList.remove('show'); target = null; } }, 150));
  window.visualViewport && ['resize', 'scroll'].forEach(ev => visualViewport.addEventListener(ev, place));
  bar.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-op]'); if (!b || !target) return; e.preventDefault();
    const k = b.dataset.op;
    if (k === '=') { target._calc && target._calc(); return; }
    const ch = k === '−' ? '-' : k; const st = target.selectionStart ?? target.value.length, en = target.selectionEnd ?? st;
    target.setRangeText(ch, st, en, 'end'); target.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
function confirmBox(msg) { return window.confirm(msg); }

const NAV = [['input', '✏️', '입력'], ['list', '📋', '내역'], ['bills', '🧾', '청구'], ['cards', '💳', '카드'], ['tech', '🎫', '테크'], ['events', '🎁', '이벤트'], ['summary', '📊', '요약'], ['settings', '⚙️', '설정']];
function renderNav() {
  $('nav.side').innerHTML = `<div class="brand">정산 가계부<div style="font-size:11px;font-weight:400;color:#98a2b3">버전 ${APP_VERSION}</div></div>` + NAV.map(([k, ic, t]) => `<button data-nav="${k}" class="${S.view === k ? 'on' : ''}"><span>${ic}</span><span>${t}</span></button>`).join('') + `<div class="spacer"></div><div class="sync" id="synclabel"></div>`;
  updateSyncLabel();
}
function updateSyncLabel() {
  const el = $('#synclabel'); if (!el) return;
  const last = localStorage.getItem('gg_lastsync');
  const err = localStorage.getItem('gg_syncerr');
  el.innerHTML = (S.needAuth ? '<span style="color:#fbbf24">● 로그인 확인 필요</span><br>' : err ? `<span style="color:#f87171">● 동기화 실패</span><br>` : localStorage.getItem('gg_dirty') ? '● 동기화 대기 중<br>' : '') + (last ? '마지막 동기화<br>' + new Date(+last).toLocaleString('ko-KR') : '아직 동기화 안 함');
}
/* 화면 어디서나 쓰는 단추: 닫기 · 메뉴 이동 · 동기화 로그인 */
document.addEventListener('click', e => {
  if (e.target.closest('[data-close]')) return closeModal();
  const nav = e.target.closest('[data-nav]'); if (nav) return go(nav.dataset.nav);
  if (e.target.closest('[data-authsync]')) runSync({ interactive: true });
});
function go(view) { S.view = view; S.sel.clear(); if (view !== 'bills') S.billId = null; render(); window.scrollTo(0, 0); }
function render() {
  _benefitCache = null;
  renderNav();
  const v = VIEWS[S.view]; const main = $('main');
  S.needRender = false;
  main.innerHTML = (S.needAuth ? `<div class="hint" style="border-color:var(--accent);background:var(--accent-soft)">🔄 구글 동기화를 이어가려면 로그인 확인이 필요해요. <button class="btn sm pri" data-authsync>눌러서 동기화</button></div>` : '') + v.html();
  bindAmount(main);
  v.mount && v.mount(main);
  koInputs(main);
}

/* =========================================================
   지출 폼 (입력 화면·수정 모달 공용)
   ========================================================= */
/* 내 생활 주제 (설정에서 바꿀 수 있어요) — 30대 직장인 남성의 일반적인 소비 기준 */
const DEFAULT_TOPICS = ['식비·장보기', '외식·배달', '카페·간식', '주거·관리비', '공과금·세금', '통신·구독', '교통', '차량·주유', '생활용품', '의류·미용', '건강·의료', '운동·취미', '여행·문화', '자기계발', '경조사·선물', '모임·데이트', '헌금·후원', '보험·금융', '기타'];
/* 구매처를 안 넣었을 때 카드 혜택 계산에 쓸 업종 */
const TOPIC_IND = { '식비·장보기': '마트/식료품', '외식·배달': '음식점', '카페·간식': '카페', '통신·구독': '통신', '교통': '교통', '차량·주유': '주유', '생활용품': '생활용품', '건강·의료': '의료/약국' };
const topics = () => settings()?.topics || DEFAULT_TOPICS;
/* 교회 청구 범주: 무엇을 샀는지 종류 (사무용품·비품·방송용품·소모품 …). 설정·입력 화면에서 고칠 수 있음 */
const DEFAULT_CLS = ['예배', '방송·미디어', '교육', '선교', '봉사·구제', '친교·행사', '목회활동', '관리운영', '사무행정', '기타'];   // 교회 예산 과목(관) 기준 — 조사 문서 참고
const clsList = () => settings()?.clsList || DEFAULT_CLS;
const usesCls = (catId) => catId === 'cat_church' || !!get(catId)?.useCls;   // 범주를 쓰는 청구 대상
/* 결제수단 단추: [계좌이체] + 자주 쓰는 카드(입력 건수 순) PAY_MAIN장 + [그 외](나머지 카드·현금·기타 결제수단, 가나다순) */
const PAY_MAIN = 5;
/* 단추 묶음 공통 모양: 자주 쓰는 단추 + [기타 ▾] (누르면 나머지가 펼쳐짐) */
const BREAK = '<span style="flex-basis:100%;height:0"></span>';
function moreChips(attr, { main, etc, sel, open, word = '기타', id = (x) => x, name = (x) => x, show, tail = '' }) {
  show = show || ((x) => h(name(x)));
  const chip = (x) => `<button type="button" class="chip ${id(x) === sel ? 'on' : ''}" data-${attr}="${h(id(x))}">${show(x)}</button>`;
  const hit = etc.find(x => id(x) === sel);
  return main.map(chip).join('') + `<button type="button" class="chip ${hit ? 'on' : ''}" data-${attr}="__more">${hit && !open ? word + ': ' + h(name(hit)) : word} ${open ? '▴' : '▾'}</button>`
    + (open ? BREAK + etc.map(chip).join('') + tail : '');
}
const editTail = (attr, what) => `<button type="button" class="chip" data-${attr}="__new" title="${what} 추가">＋ 추가</button><button type="button" class="chip" data-${attr}="__edit" title="${what} 편집">✎ 편집</button>`;
/* 결제수단: [계좌이체] + 자주 쓰는 카드(입력 건수 순) PAY_MAIN장 + [그 외](나머지 카드·현금·기타 결제수단, 가나다순) */
function payChips(sel, open) {
  const all = [...cards(), ...otherPays()]; const cnt = {}; list('expense').forEach(e => cnt[e.payId] = (cnt[e.payId] || 0) + 1);
  const label = (p) => p.type === 'card' ? '💳 ' + cardLabel(p) : p.name;
  const plain = (p) => p.type === 'card' ? cardLabel(p) : p.name;
  const topCards = cards().map((c, i) => [c, i]).sort((a, b) => (cnt[b[0].id] || 0) - (cnt[a[0].id] || 0) || a[1] - b[1]).map(x => x[0]).slice(0, PAY_MAIN);
  const main = [all.find(p => p.id === 'transfer'), ...topCards].filter(Boolean);
  const etc = all.filter(p => !main.includes(p)).sort((a, b) => plain(a).localeCompare(plain(b), 'ko'));
  const g = sel && !all.some(p => p.id === sel) ? S.items.get(sel) : null;   // 지워진 결제수단으로 입력된 건을 고칠 때
  return (g ? `<button type="button" class="chip on" data-pay="${h(sel)}">${h(plain(g))} (삭제됨)</button>` : '')
    + moreChips('pay', { main, etc, sel, open, word: '그 외', id: p => p.id, name: label, show: p => h(label(p)) + (cnt[p.id] ? ` <span class="muted small">${cnt[p.id]}</span>` : ''), tail: '<button type="button" class="chip" data-pay="__newpay">＋ 결제수단 추가</button>' });
}
/* 결제 방법: 기본은 아무것도 안 고름(일반 결제). [네이버페이] + [기타](최근 쓴 순) — 고른 걸 다시 누르면 해제 */
function methodChips(sel, open) { const all = methods().filter(m => m !== '일반'); return moreChips('mth', { main: all.filter(m => MAIN_METHODS.includes(m)), etc: byRecent(all.filter(m => !MAIN_METHODS.includes(m)), recentRank('method')), sel, open, tail: editTail('mth', '결제 방법') }); }
/* 업종: 자리 고정 — 설정의 업종 순서대로 위 MAIN_N개는 바로, 나머지는 [기타] */
function indChips(sel, open) { const all = settings().industries; return moreChips('ind', { main: all.slice(0, MAIN_N), etc: all.slice(MAIN_N), sel, open, tail: editTail('ind', '업종') }); }
function guessIndustry(root) {
  const v = (n) => $(`[name=${n}]`, root)?.value ?? '';
  const m = get(v('merchantId')); if (m?.industry) return m.industry;
  if (get(v('categoryId'))?.kind === 'kream') return get('mer_kream')?.industry || '온라인쇼핑';
  return TOPIC_IND[v('topic')] || '일반';
}
const TECH_SUB = { cat_sangtech: '상품권', cat_kream: '크림', cat_etctech: '기타' };
const techSubName = (c) => TECH_SUB[c.id] || c.name;
/* 분류 단추: 테크 분류(상품권·크림·기타)는 [테크 ▾] 하나로 묶고, 누르면 펼쳐짐 */
/* group: 'expense'(내 생활·테크) / 'bill'(청구 — 엄마·아빠·교회·김윤정처럼 짧게) / 없으면 전체 */
const billShort = (c) => c.name.replace(/\s*청구$/, '') || c.name;
function catChips(sel, open, group) {
  const cs = cats().filter(c => !group || (group === 'bill') === (c.kind === 'bill')); const tech = cs.filter(c => TECH_KINDS.includes(c.kind)); const selTech = tech.find(c => c.id === sel);
  let out = '', placed = false;
  cs.forEach(c => {
    if (TECH_KINDS.includes(c.kind)) { if (!placed) { placed = true; out += `<button type="button" class="chip catchip ${selTech ? 'on' : ''}" data-cat="__tech">${selTech && !open ? '테크: ' + h(techSubName(selTech)) : '테크'} ${open ? '▴' : '▾'}</button>`; } return; }
    out += `<button type="button" class="chip catchip ${c.id === sel ? 'on' : ''}" data-cat="${c.id}">${h(group === 'bill' ? billShort(c) : c.name)}</button>`;
  });
  out += `<button type="button" class="chip catchip" data-cat="__new" title="분류 추가">＋</button>`;
  if (open) out += BREAK + tech.map(c => `<button type="button" class="chip catchip ${c.id === sel ? 'on' : ''}" data-cat="${c.id}">${h(techSubName(c))}</button>`).join('');
  return out;
}
function clsChips(sel) { return clsList().map(t => `<button type="button" class="chip ${t === sel ? 'on' : ''}" data-cls="${h(t)}">${h(t)}</button>`).join('') + `<button type="button" class="chip" data-cls="__new" title="범주 추가">＋</button><button type="button" class="chip" data-cls="__edit" title="범주 편집">✎</button>`; }
function topicChips(sel) { return topics().map(t => `<button type="button" class="chip ${t === sel ? 'on' : ''}" data-topic="${h(t)}">${h(t)}</button>`).join('') + `<button type="button" class="chip" data-topic="__new" title="주제 추가">＋</button><button type="button" class="chip" data-topic="__edit" title="주제 편집">✎</button>`; }
function expenseFormHTML(e, { group, bill = false } = {}) {
  const kind = get(e.categoryId)?.kind; const tech = TECH_KINDS.includes(kind); const kr = kind === 'kream'; const life = kind === 'life';
  const isCard = get(e.payId)?.type === 'card';
  const amtWord = bill ? '이용액' : '금액';
  const catRow = `<div class="row"><div class="f grow"><span>${bill ? '누구에게 청구' : '분류'}</span><div class="chips" data-catchips>${catChips(e.categoryId, false, group)}</div><input type="hidden" name="categoryId" value="${h(e.categoryId || '')}"></div></div>`;
  const dateF = `<label class="f" style="max-width:170px"><span>${bill ? '결제일' : '날짜'}</span><input type="date" name="date" value="${e.date || today()}" required></label>`;
  const payF = `<div class="f grow"><span>결제수단</span><div class="chips" data-paychips>${payChips(e.payId)}</div><input type="hidden" name="payId" value="${h(e.payId || '')}"></div>`;
  const methodRow = `<div class="row" data-method style="margin-top:10px;${isCard ? '' : 'display:none'}"><div class="f grow"><span>결제 방법</span><div class="chips" data-methodchips>${methodChips(e.method || '일반')}</div><input type="hidden" name="method" value="${h(e.method || '일반')}"></div></div>`;
  const indRow = `<div class="row" data-indrow style="margin-top:10px;${isCard ? '' : 'display:none'}"><div class="f grow"><span>업종 <span class="muted small">(카드 혜택·실적 계산용)</span></span><div class="chips" data-indchips>${indChips(industryOf(e) === '기타' && !e.industry ? '일반' : industryOf(e))}</div><input type="hidden" name="industry" value="${h(e.industry || (industryOf(e) === '기타' ? '일반' : industryOf(e)))}"></div></div>`;
  const clsRow = `<div class="row" data-clsrow style="margin-top:10px;${usesCls(e.categoryId) ? '' : 'display:none'}"><div class="f grow"><span>범주 <span class="muted small">(교회 청구서에 나와요 · 다시 누르면 해제)</span></span><div class="chips" data-clschips>${clsChips(e.cls)}</div><input type="hidden" name="cls" value="${h(e.cls || '')}"></div></div>`;
  const topicRow = `<div class="row" data-topicrow style="margin-top:10px;${life ? '' : 'display:none'}"><div class="f grow"><span>주제 <span class="muted small">(통계에 쓰여요)</span></span><div class="chips" data-topicchips>${topicChips(e.topic)}</div><input type="hidden" name="topic" value="${h(e.topic || '')}"></div></div>`;
  const merF = `<label class="f grow" data-merrow style="${kr ? 'display:none;' : ''}"><span data-merlbl>${bill ? '이용내역' : '구매처'}</span><input name="merchantText" value="${h(kr ? 'KREAM' : (get(e.merchantId)?.name || e.merchantName || ''))}" placeholder="${bill ? '예: 쿠팡, 다이소' : '직접 입력 (예: 이마트)'}" list="dl-mer-${e.id || 'new'}" autocomplete="off"><datalist id="dl-mer-${e.id || 'new'}" data-merlist></datalist><input type="hidden" name="merchantId" value="${h(kr ? (e.merchantId || 'mer_kream') : (e.merchantId || ''))}"></label>`;
  const itemF = `<label class="f grow"><span data-itemlbl>세부사항</span><input name="item" value="${h(e.item || '')}" placeholder="${life ? '예: 점심 김치찌개' : ''}" list="dl-item-${e.id || 'new'}" autocomplete="off"><datalist id="dl-item-${e.id || 'new'}" data-itemlist></datalist></label>`;
  const amtF = `<label class="f" style="max-width:190px"><span data-amtlbl data-w="${amtWord}">${amtWord} <span class="muted small">${OVERSEAS.includes(industryOf(e)) ? '(결제 때 원화)' : '(취소는 -)'}</span></span><input class="amt" name="amount" inputmode="numeric" value="${(() => { const a = e.acqAmount ? (e.estAmount ?? e.amount) : e.amount; return a ? (a < 0 ? '-' : '') + fmtInt(Math.abs(a)) : ''; })()}" required></label>`;
  const head = bill
    ? catRow + `<div class="row" style="margin-top:10px">${payF}</div>` + methodRow + clsRow + `<div class="row" style="margin-top:10px">${dateF}${merF}${itemF}${amtF}</div>` + indRow + topicRow
    : catRow + `<div class="row" style="margin-top:10px;align-items:flex-start">${dateF}${payF}</div>` + methodRow + indRow + topicRow + clsRow + `<div class="row" style="margin-top:10px">${merF}${itemF}${amtF}</div>`;
  return head + `
  <div class="row" data-inst style="margin-top:10px;${isCard ? '' : 'display:none'}">
    <label class="f" style="max-width:150px"><span>할부</span><select name="inst">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 18, 24].map(n => `<option value="${n}" ${n === (num(e.inst) || 1) ? 'selected' : ''}>${n === 1 ? '일시불' : n + '개월'}</option>`).join('')}</select></label>
    <label class="chip ${e.instFree !== false ? 'on' : ''}" data-instfree style="${(num(e.inst) || 1) > 1 ? '' : 'display:none'}">무이자</label>
    <label class="f" data-instrate style="max-width:150px;${(num(e.inst) || 1) > 1 && e.instFree === false ? '' : 'display:none'}"><span>할부 이자율 (연 %)</span><input name="instRate" inputmode="decimal" value="${h(e.instRate ?? '')}" placeholder="예: 15.9"></label>
    <div class="grow small" data-instout style="padding-bottom:9px"></div>
  </div>
  <div class="row" data-acq style="margin-top:10px;${OVERSEAS.includes(industryOf(e)) && get(e.payId)?.type === 'card' ? '' : 'display:none'}">
    <label class="f" style="max-width:220px"><span>🌏 카드사 실제 매입 금액 <span class="muted small">(약 10일 뒤)</span></span><input class="amt" name="acqAmount" inputmode="numeric" value="${fmtInt(e.acqAmount)}" placeholder="확정되면 입력"></label>
    <div class="grow small" data-acqout style="padding-bottom:9px"></div>
  </div>
  <div class="row" data-ref style="margin-top:10px;${e.amount < 0 ? '' : 'display:none'}">
    <label class="f grow"><span>취소된 원래 결제 <span class="muted small">(연결하면 이벤트·포인트에서 빠져요)</span></span><select name="refOf"><option value="">연결 안 함</option>${refOptions(e.payId, e.refOf)}</select></label>
  </div>
  <div class="row" style="margin-top:10px">
    <label class="f grow"><span>메모</span><input name="memo" value="${h(e.memo || '')}" placeholder="예: 성탄절 행사용"></label>
  </div>
  <div data-sang style="${tech ? '' : 'display:none'}">
  <div class="row" style="margin-top:10px">
    <label class="f" data-sold style="max-width:170px;${kr ? '' : 'display:none'}"><span>판매일 <span class="muted small">(비우면 구매일)</span></span><input type="date" name="soldDate" value="${e.soldDate || ''}"></label>
    <label class="f grow"><span data-l1>${kr ? '정산 (예정) 금액' : kind === 'etctech' ? '받은(받을) 금액' : '현금화 수령액'}</span><input class="amt" name="cashout" inputmode="numeric" value="${fmtInt(e.cashout)}" placeholder="예: 830000+5000"></label>
    <label class="f" data-sdate style="max-width:180px;${kr ? '' : 'display:none'}"><span>정산 예정일 <span class="muted small">(비우면 익영업일)</span></span><input type="date" name="settleDate" value="${e.settleDate || ''}"></label>
    <label class="f" style="max-width:160px"><span>기타 비용 <span class="muted small">(있을 때만)</span></span><input class="amt" name="extraCost" inputmode="numeric" value="${fmtInt(e.extraCost)}"></label>
  </div>
  <div class="row" data-pt style="margin-top:10px">
    <label class="f" style="max-width:150px"><span>카드 포인트 % <span class="muted small">(카드별 기억)</span></span><input name="ptRate" inputmode="decimal" value="${h(e.ptRate ?? '')}" placeholder="자동"></label>
    <label class="f" style="max-width:180px"><span>포인트 대상 금액</span><input class="amt" name="ptBase" inputmode="numeric" value="${fmtInt(e.ptBase)}" placeholder="결제액"></label>
    <div class="grow small" data-ptout style="padding-bottom:9px"></div>
  </div></div>`;
}
function refOptions(payId, sel) {
  const from = addMonth(thisMonth(), -6) + '-01';
  return list('expense').filter(x => x.payId === payId && x.amount > 0 && x.date >= from).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 80)
    .map(x => `<option value="${x.id}" ${x.id === sel ? 'selected' : ''}>${fmtDate(x.date)} ${h(merchName(x))} ${won(x.amount)}${x.item ? ' · ' + h(x.item) : ''}</option>`).join('');
}
function formExtras(root) {
  const v = (n) => $(`[name=${n}]`, root)?.value ?? '';
  const isCard = get(v('payId'))?.type === 'card'; const amount = numx(v('amount'));
  $('[data-inst]', root).style.display = isCard ? '' : 'none';
  const n = num(v('inst')) || 1; const free = $('[data-instfree]', root).classList.contains('on');
  $('[data-instfree]', root).style.display = n > 1 ? '' : 'none';
  $('[data-instrate]', root).style.display = n > 1 && !free ? '' : 'none';
  if (n > 1 && amount > 0) { const sch = instSchedule({ amount, inst: n, instFree: free, instRate: v('instRate') }); const intr = sch.reduce((a, x) => a + x.interest, 0); $('[data-instout]', root).innerHTML = `월 약 <b>${won(sch[0].principal + sch[0].interest)}</b> × ${n}개월${intr ? ` · 총 이자 <b class="bad">${won(intr)}</b>` : ' · 무이자'}`; }
  else $('[data-instout]', root).innerHTML = '';
  const ov = isCard && OVERSEAS.includes(v('industry'));
  $('[data-acq]', root).style.display = ov ? '' : 'none';
  const aw = $('[data-amtlbl]', root).dataset.w || '금액'; $('[data-amtlbl]', root).innerHTML = aw + (ov ? ' <span class="muted small">(결제 때 원화)</span>' : ' <span class="muted small">(취소는 -)</span>');
  const acq = numx(v('acqAmount'));
  $('[data-acqout]', root).innerHTML = ov ? (acq ? `결제 때 ${won(amount)} → 매입 ${won(acq)} <b class="${acq - amount > 0 ? 'bad' : 'good'}">(${acq - amount > 0 ? '+' : ''}${won(acq - amount)})</b> · 카드 실적·혜택·카드값은 <b>매입 금액</b>으로 계산돼요` : `결제일 ${fmtDate(addDays(v('date') || today(), 10))}쯤 카드사 앱에서 확정 금액을 확인해 넣어 주세요. 그 전까지는 결제 때 금액으로 계산돼요.`) : '';
  const ref = $('[data-ref]', root); ref.style.display = amount < 0 ? '' : 'none';
  if (amount < 0 && ref.dataset.pay !== v('payId')) { const sel = v('refOf'); $('[name=refOf]', root).innerHTML = '<option value="">연결 안 함</option>' + refOptions(v('payId'), sel); ref.dataset.pay = v('payId'); }
}
/* 분류가 바뀌면 칸 구성을 바꿈: 크림테크 → 구매처 자동 KREAM / 내 생활 → 주제·세부사항 */
function applyCatLayout(root) {
  const k = get($('[name=categoryId]', root).value)?.kind, kr = k === 'kream', life = k === 'life';
  $('[data-sang]', root).style.display = TECH_KINDS.includes(k) ? '' : 'none';
  $('[data-sold]', root).style.display = kr ? '' : 'none'; $('[data-sdate]', root).style.display = kr ? '' : 'none';
  $('[data-l1]', root).textContent = kr ? '정산 (예정) 금액' : k === 'etctech' ? '받은(받을) 금액' : '현금화 수령액';
  $('[data-topicrow]', root).style.display = life ? '' : 'none';
  const cr = $('[data-clsrow]', root); if (cr) cr.style.display = usesCls($('[name=categoryId]', root).value) ? '' : 'none';
  // 모든 분류 공통: 구매처 → 세부사항 → 금액 (크림테크는 구매처가 KREAM으로 자동이라 숨김)
  const mr = $('[data-merrow]', root); mr.style.display = kr ? 'none' : '';
  $('[name=item]', root).placeholder = life ? '예: 점심 김치찌개' : kr ? '예: 나이키 운동화' : '예: A4용지 2묶음';
  const fMer = $('[name=merchantId]', root), fMt = $('[name=merchantText]', root);
  if (kr) { fMer.value = get('mer_kream') ? 'mer_kream' : ''; fMt.value = 'KREAM'; }
  else if (fMer.dataset.auto) { fMer.value = ''; fMt.value = ''; }
  fMer.dataset.auto = kr ? '1' : '';
}
/* 테크 카드 포인트 %: 카드·테크 종류별로 마지막에 쓴 %를 기억해 새 입력에 자동으로 채움 (고치면 고친 값이 다음 기본값) */
function fillTechRate(root) {
  if (root.dataset.editId) return;
  const k = get($('[name=categoryId]', root).value)?.kind; const card = get($('[name=payId]', root).value); const f = $('[name=ptRate]', root);
  if (!f || !TECH_KINDS.includes(k) || card?.type !== 'card') return;
  const r = (card.techRates || {})[k]; f.value = r !== undefined && r !== null ? r : ''; f.dataset.stored = f.value;
}
async function rememberTechRate(e) {
  const k = get(e.categoryId)?.kind; const card = get(e.payId); if (!TECH_KINDS.includes(k) || card?.type !== 'card') return;
  const cur = (card.techRates || {})[k] ?? ''; const nv = e.ptRate ?? '';
  if (String(cur) === String(nv)) return;
  card.techRates = { ...(card.techRates || {}), [k]: nv === '' ? undefined : nv }; await save(card);
}
/* 구매처 이름 → 등록된 구매처 찾기 (대소문자·앞뒤 공백 무시) */
const findMerchant = (name) => { const k = String(name || '').trim().toLowerCase(); return k ? list('merchant').find(m => m.name.trim().toLowerCase() === k) : null; };
/* 새 구매처면 저장할 때 자동으로 등록 (업종은 지금 고른 업종) */
async function ensureMerchant(e) {
  if (e.merchantId || !e.merchantName) return e;
  let m = findMerchant(e.merchantName);
  if (!m) { m = { id: uid(), type: 'merchant', name: e.merchantName, industry: e.industry || '일반' }; await save(m); }
  e.merchantId = m.id; e.merchantName = m.name; return e;
}
/* 품목·세부사항 자동완성: 같은 분류에서 최근에 쓴 것부터 (같은 구매처면 더 앞) */
/* 자동완성 공통: 최근에 입력한 순서로 10개까지만. 글자를 치면 전체에서 그 글자가 든 것 중 최근 순 10개 */
const SUGGEST_N = 10;
function liveSuggest(input, dl, all) {
  if (!input || !dl) return;
  dl._all = all;
  const draw = () => { const q = input.value.trim().toLowerCase(); const xs = (dl._all || []).filter(t => !q || (t.toLowerCase().includes(q) && t.toLowerCase() !== q)).slice(0, SUGGEST_N); dl.innerHTML = xs.map(t => `<option value="${h(t)}">`).join(''); };
  if (!input._live) { input._live = 1; input.addEventListener('input', draw); input.addEventListener('focus', draw); }
  draw();
}
/* 세부사항 자동완성: 이 분류에서 최근에 쓴 세부사항 순 */
function fillItemList(root) {
  const dl = $('[data-itemlist]', root); if (!dl) return;
  const cid = $('[name=categoryId]', root).value;
  const seen = new Set(); const out = [];
  list('expense').filter(i => i.item && i.categoryId === cid).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).forEach(e => { if (!seen.has(e.item)) { seen.add(e.item); out.push(e.item); } });
  liveSuggest($('[name=item]', root), dl, out);
}
/* 단추 묶음 연결: 묶음 상자에 한 번만 연결해서, 다시 그려도 단추를 새로 연결할 필요가 없음
   [기타 ▾]·[테크 ▾]는 펼치기/접기, 나머지 단추는 pick(값, 묶음)으로 */
function chipPicker(root, boxSel, attr, field, draw, pick) {
  const box = $(boxSel, root), f = $(`[name=${field}]`, root);
  const g = { open: false, f, draw: (v = f.value) => { box.innerHTML = draw(v, g.open); } };
  g.set = (v) => { g.open = false; f.value = v; g.draw(v); };
  box.addEventListener('click', async (ev) => {
    const b = ev.target.closest(`[data-${attr}]`); if (!b || !box.contains(b)) return;
    const k = b.dataset[attr];
    if (k === '__more' || k === '__tech') { g.open = !g.open; return g.draw(); }
    await pick(k, g);
  });
  return g;
}
function bindExpenseForm(root) {
  $('[data-instfree]', root).onclick = (ev) => { ev.preventDefault(); ev.currentTarget.classList.toggle('on'); formExtras(root); techPreview(root); };
  const fCat = $('[name=categoryId]', root), fPay = $('[name=payId]', root), fMer = $('[name=merchantId]', root);
  fMer.dataset.prev = fMer.value;
  const changed = (f) => f.dispatchEvent(new Event('change'));
  /* 분류 — 테크는 [테크 ▾]로 묶여 있음 */
  const grp = root.dataset.catgroup || undefined;
  const cat = chipPicker(root, '[data-catchips]', 'cat', 'categoryId', (v, o) => catChips(v, o, grp), async (id) => {
    if (id === '__new') { const c = await newCategory(grp); if (!c) return; id = c.id; }
    cat.set(id); root._applyCatPay(); applyCatLayout(root); root._autoInd(); fillItemList(root); fillTechRate(root); changed(fCat);
  });
  /* 주제 (내 생활) — 같은 걸 다시 누르면 해제 */
  chipPicker(root, '[data-topicchips]', 'topic', 'topic', topicChips, async (t, g) => {
    if (t === '__edit') { const rn = await editListDialog('topic'); if (rn && rn[g.f.value]) g.f.value = rn[g.f.value]; if (rn && !topics().includes(g.f.value)) g.f.value = ''; return g.draw(); }
    if (t === '__new') { const n = await askText('새 주제 이름', '예: 반려동물'); if (!n) return; t = n; const st = settings(); st.topics = [...topics()]; if (!st.topics.includes(t)) st.topics.splice(Math.max(0, st.topics.length - 1), 0, t); await save(st); }
    else if (g.f.value === t) t = '';
    g.set(t); root._autoInd();
  });
  /* 범주 (교회 청구) — 같은 걸 다시 누르면 해제 */
  if ($('[data-clschips]', root)) chipPicker(root, '[data-clschips]', 'cls', 'cls', clsChips, async (t, g) => {
    if (t === '__edit') { const rn = await editListDialog('cls'); if (rn && rn[g.f.value]) g.f.value = rn[g.f.value]; if (rn && !clsList().includes(g.f.value)) g.f.value = ''; return g.draw(); }
    if (t === '__new') { const n = await askText('새 범주 이름', '예: 예배용품, 교육용품'); if (!n) return; t = n; const st = settings(); st.clsList = [...clsList()]; if (!st.clsList.includes(t)) st.clsList.push(t); await save(st); }
    else if (g.f.value === t) t = '';
    g.set(t);
  });
  /* 결제 방법 */
  const mth = chipPicker(root, '[data-methodchips]', 'mth', 'method', methodChips, async (m, g) => {
    if (m === '__edit') { const rn = await editListDialog('method'); if (rn && rn[g.f.value]) g.f.value = rn[g.f.value]; if (!methods().includes(g.f.value)) g.f.value = '일반'; return g.draw(); }
    if (m === '__new') { const n = await askText('새 결제 방법 이름', '예: 삼성페이, 애플페이'); if (!n) return; m = n; const st = settings(); st.methods = [...methods()]; if (!st.methods.includes(m)) st.methods.push(m); await save(st); }
    if (g.f.value === m) m = '일반';   // 다시 누르면 해제 → 일반 결제
    g.set(m); changed(g.f);
  });
  /* 업종 — 새로 입력할 땐 구매처·주제·분류로 자동 추천, 직접 고르거나 수정 중이면 그대로 */
  root.dataset.indManual = root.dataset.editId ? '1' : '';
  const ind = chipPicker(root, '[data-indchips]', 'ind', 'industry', indChips, async (i, g) => {
    if (i === '__edit') { const rn = await editListDialog('industry'); if (rn && rn[g.f.value]) g.f.value = rn[g.f.value]; if (!settings().industries.includes(g.f.value)) g.f.value = '일반'; return g.draw(); }
    if (i === '__new') { const n = await askText('새 업종 이름', '예: 약국, 영화관'); if (!n) return; i = n; const st = settings(); if (!st.industries.includes(i)) { st.industries.push(i); await save(st); } }
    root.dataset.indManual = '1'; g.set(i); changed(g.f);
  });
  root._autoInd = () => { if (!root.dataset.indManual) { ind.set(guessIndustry(root)); changed(ind.f); } };
  if (!fCat.value || !get(fCat.value)) { const first = cats().find(c => !grp || (grp === 'bill') === (c.kind === 'bill')); if (first) cat.set(first.id); }
  applyCatLayout(root); root._autoInd(); fillItemList(root); fillTechRate(root);
  /* 결제수단 — 직접 고른 결제수단은 다음 입력 때 기본값 */
  const pay = chipPicker(root, '[data-paychips]', 'pay', 'payId', payChips, async (id) => {
    if (id === '__newpay') { const p = await newPayDialog(); if (!p) return; id = p.id; }
    delete root.dataset.catPay; if (!root.dataset.editId) localStorage.setItem('gg_ownpay', id);
    pay.set(id); changed(fPay);
  });
  if (!fPay.value) { const first = $('[data-pay]:not([data-pay="__more"])', root); if (first) pay.set(first.dataset.pay); }
  fPay.addEventListener('change', () => {
    const isCard = get(fPay.value)?.type === 'card';
    $('[data-method]', root).style.display = isCard ? '' : 'none';
    $('[data-indrow]', root).style.display = isCard ? '' : 'none';
    const dm = get(fPay.value)?.defaultMethod || '일반'; if (mth.f.value !== dm) mth.set(dm);   // 카드마다 기본 결제 방법
    fillTechRate(root); formExtras(root); techPreview(root);
  });
  /* 분류별 기본 결제수단 (예: 김윤정 청구 → 롯데 올마이쇼핑 · 일반). 다른 분류로 바꾸면 원래 결제수단으로 돌아감 */
  const setPay = (pid, method) => { pay.set(pid); changed(fPay); if (method) { mth.set(method); changed(mth.f); } };
  root._pick = { cat, pay, mth, ind, setPay };
  root._applyCatPay = () => {
    if (root.dataset.editId) return;
    const c = get(fCat.value); const dp = c?.defaultPayId && (get(c.defaultPayId) || FIXED_PAY.find(p => p.id === c.defaultPayId)) ? c.defaultPayId : '';
    if (dp) { if (!root.dataset.catPay) root.dataset.payBefore = fPay.value; root.dataset.catPay = dp; setPay(dp, c.defaultMethod || '일반'); }
    else if (root.dataset.catPay) { const back = root.dataset.payBefore; delete root.dataset.catPay; if (fPay.value !== back && back && (get(back) || FIXED_PAY.find(p => p.id === back))) setPay(back); }
  };
  const upd = () => { formExtras(root); techPreview(root); };
  $$('input,select', root).forEach(el => { el.addEventListener('input', upd); el.addEventListener('change', upd); });
  upd();
  const fMt = $('[name=merchantText]', root);
  root._applyCatPay();
  liveSuggest(fMt, $('[data-merlist]', root), merchants().map(m => m.name));   // 구매처: 최근에 쓴 순 10개
  fMt.addEventListener('input', () => {
    const m = findMerchant(fMt.value); const prev = fMer.value; fMer.value = m ? m.id : ''; fMer.dataset.auto = '';
    if (fMer.value !== prev) { root._autoInd && root._autoInd(); fillItemList(root); }
  });
}
function readExpenseForm(root, base = {}) {
  const v = (n) => $(`[name=${n}]`, root)?.value ?? '';
  const typed = numx(v('amount'));
  const ovs = get(v('payId'))?.type === 'card' && OVERSEAS.includes(v('industry'));
  const acq = ovs ? numx(v('acqAmount')) : 0;
  const amount = acq || typed;   // 해외 결제는 매입 금액이 들어오면 그 금액이 실제 금액
  if (!v('date')) throw new Error('날짜를 입력하세요.');
  if (!get(v('categoryId'))) throw new Error('분류를 고르세요.');
  if (!amount) throw new Error('금액을 입력하세요.');
  const kind = get(v('categoryId'))?.kind;
  let m = get(v('merchantId')); if (kind === 'kream' && !m) m = get('mer_kream');
  const mtext = (v('merchantText') || '').trim();
  if (!m && mtext) { const f = findMerchant(mtext); if (f) m = f; }
  const keepGone = !m && base.merchantId && !get(base.merchantId) && mtext === (base.merchantName || '');   // 지워진 구매처는 이름을 그대로 유지
  return Object.assign(base, {
    type: 'expense', id: base.id || uid(), date: v('date'), categoryId: v('categoryId'), payId: v('payId'),
    method: get(v('payId'))?.type === 'card' ? v('method') : '', merchantId: m ? m.id : keepGone ? base.merchantId : '', merchantName: m ? m.name : keepGone ? base.merchantName : mtext ? mtext : (kind === 'kream' ? 'KREAM' : ''),
    topic: kind === 'life' ? v('topic') : '', industry: v('industry') || '', cls: usesCls(v('categoryId')) ? (v('cls') || '') : '',
    acqAmount: acq || 0, estAmount: acq ? typed : null,
    item: v('item').trim(), amount, memo: v('memo').trim(), cashout: numx(v('cashout')), extraCost: numx(v('extraCost')), soldDate: v('soldDate'), settleDate: v('settleDate'),
    ptRate: v('ptRate').trim(), ptBase: numx(v('ptBase')),
    inst: get(v('payId'))?.type === 'card' ? (num(v('inst')) || 1) : 1, instFree: !!$('[data-instfree]', root)?.classList.contains('on'), instRate: v('instRate').trim(),
    refOf: amount < 0 ? v('refOf') : ''
  });
}
/* 테크 입력 시: 카드 포인트 자동 계산 + 예상 손익 미리보기 */
function autoPoints(cardId, ctx, excludeId) {
  const card = get(cardId); if (!card || card.type !== 'card' || !(ctx.amount > 0)) return 0;
  const m = ym(ctx.date || today());
  if (excludeId) { const per = cardMonthCalc(card, m).per; if (per.has(excludeId) && !get(excludeId)?.ptRate) return per.get(excludeId); }
  const calc = cardMonthCalc(card, m);
  return applyTx(card, calc.rules, { used: { ...calc.state.used }, total: calc.state.total }, ctx, false).total;
}
function techPreview(root) {
  const out = $('[data-ptout]', root); if (!out) return;
  const v = (n) => $(`[name=${n}]`, root)?.value ?? '';
  const kind = get(v('categoryId'))?.kind; const card = get(v('payId'));
  $('[data-pt]', root).style.display = card?.type === 'card' ? '' : 'none';
  if (!TECH_KINDS.includes(kind)) return;
  const amount = numx(v('amount')); const mer = get(v('merchantId')); const industry = v('industry') || mer?.industry || '기타';   // 저장될 때와 같은 업종
  const editId = root.dataset.editId || '';
  const gift = kind === 'sangtech' || industry === GIFT_INDUSTRY;
  let rate, base = numx(v('ptBase')) || amount, pts, auto = v('ptRate').trim() === '';
  if (auto) { pts = autoPoints(v('payId'), { amount, method: v('method') || '일반', industry, merchantId: mer?.id || '', gift, inst: (num(v('inst')) || 1) > 1, date: v('date') }, editId); rate = amount ? pts / amount * 100 : 0; base = amount; }
  else { rate = parseFloat(v('ptRate')) || 0; pts = Math.floor(base * rate / 100); }
  const ev = editId ? (eventAllocByExpense().get(editId) || { received: 0, pending: 0 }) : null;
  const evAmt = ev ? ev.received + ev.pending : calcEventBonus(v('payId'), mer?.id || '', industry, amount).reduce((a, x) => a + x.amt, 0);
  const settle = numx(v('cashout')), cost = numx(v('extraCost'));
  const sd = kind === 'kream' && settle ? (v('settleDate') || nextBizDay(v('soldDate') || v('date'))) : '';
  const stored = $('[name=ptRate]', root)?.dataset.stored; const isStored = !auto && stored !== undefined && stored !== '' && v('ptRate').trim() === stored;
  out.innerHTML = (card?.type === 'card' ? `${auto ? '<span class="badge">자동</span> ' : isStored ? '<span class="badge acc">카드 저장값</span> ' : '<span class="badge warn">직접</span> '}<b>${+rate.toFixed(2)}%</b> × ${won(base)} = <b>${(pts||0).toLocaleString('ko-KR')}P</b>` : '')
    + (settle ? `<div style="margin-top:3px">예상 손익: 정산 ${won(settle)} − 결제 ${won(amount)}${cost ? ` − 비용 ${won(cost)}` : ''} + 포인트 ${won(pts)}${evAmt ? ` + 이벤트 ${won(evAmt)}` : ''} = <b class="${settle - amount - cost + pts + evAmt >= 0 ? 'good' : 'bad'}">${won(settle - amount - cost + pts + evAmt)}</b>${sd ? ` <span class="muted">· 정산 ${fmtDate(sd)}</span>` : ''}</div>` : '');
}
/* 입력 중 바로 결제수단 추가: 카드(실적·혜택은 나중에 카드 탭에서) 또는 기타 결제수단(지역화폐·상품권 등) */
function newPayDialog() {
  return new Promise(res => {
    let kind = 'card';
    openModal(mhd('결제수단 추가') + `
      <div class="seg" style="margin-bottom:12px"><button data-kind="card" class="on">💳 카드</button><button data-kind="other">기타 (지역화폐·페이머니 등)</button></div>
      <div class="row"><label class="f" data-cf style="max-width:150px"><span>카드사</span><input name="pissuer" placeholder="예: 우리"></label>
        <label class="f grow"><span data-nl>카드명</span><input name="pname" placeholder="예: 디어쇼퍼"></label>
        <label class="f" data-cf style="max-width:120px"><span>결제일 (매월)</span><input name="pday" inputmode="numeric" value="14"></label></div>
      <p class="small sub" data-cf>실적 조건·혜택 규칙은 나중에 <b>카드</b> 탭의 [편집]에서 넣으면 돼요. 지금은 이름만 있어도 저장돼요.</p>
      <div class="mft"><button class="btn" data-close>취소</button><button class="btn pri" data-ok>추가</button></div>`, {
      onClose: () => res(null),
      mount: (box) => {
        $$('[data-kind]', box).forEach(b => b.onclick = () => { kind = b.dataset.kind; $$('[data-kind]', box).forEach(x => x.classList.toggle('on', x === b)); $$('[data-cf]', box).forEach(x => x.style.display = kind === 'card' ? '' : 'none'); $('[name=pname]', box).placeholder = kind === 'card' ? '예: 디어쇼퍼' : '예: 서울사랑상품권'; $('[data-nl]', box).textContent = kind === 'card' ? '카드명' : '이름'; });
        const ok = async () => {
          const name = $('[name=pname]', box).value.trim(); if (!name) return toast('이름을 입력하세요');
          const it = kind === 'card'
            ? { id: uid(), type: 'card', name, issuer: $('[name=pissuer]', box).value.trim(), payDay: num($('[name=pday]', box).value) || 14, instPerf: 'full', instReward: true, limit: 0, giftPerf: false, giftReward: false, totalCap: 0, order: cards().length, conds: [], rules: [] }
            : { id: uid(), type: 'paymethod', name };
          await save(it); toast(`결제수단 "${payName(it.id)}" 추가됨`); await migrate(); res(it); closeModal();
        };
        $('[data-ok]', box).onclick = ok;
        $('[name=pname]', box).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
        setTimeout(() => $(kind === 'card' ? '[name=pissuer]' : '[name=pname]', box).focus(), 30);
      }
    });
  });
}
/* group: 입력 화면의 💸 지출('expense') / 🧾 청구('bill')에서 [+]를 누른 경우 — 그 쪽 분류로 바로 만듦 (묻지 않음) */
async function newCategory(group) {
  const name = await askText(group === 'bill' ? '누구에게 청구할까요? (새 청구 대상)' : '새 분류 이름', group === 'bill' ? '예: 청년부' : group === 'expense' ? '예: 여행' : '예: 청년부청구');
  if (!name || !name.trim()) return null;
  const n = name.trim(); const bill = group ? group === 'bill' : /청구/.test(n) || confirmBox(`"${n}"은(는) 다른 사람에게 받을 돈(청구 대상)인가요?\n확인 = 청구 대상 / 취소 = 일반 분류`);
  const c = { id: uid(), type: 'category', name: n, kind: bill ? 'bill' : 'other', recipient: bill ? n.replace(/_?청구_?/g, '').trim() : '', order: Math.max(0, ...cats().map(x => x.order || 0)) + 1 };
  await save(c); toast(`분류 "${n}" 추가됨`); return c;
}
function newMerchantDialog(prefill = '') {
  return new Promise(res => {
    const inds = settings().industries;
    openModal(mhd('새 구매처') + `
      <div class="row"><label class="f grow"><span>구매처 이름</span><input name="mname" value="${h(prefill)}" autofocus></label>
      <label class="f grow"><span>업종 <span class="muted small">(카드 혜택 계산에 쓰여요)</span></span><select name="mind">${inds.map(i => `<option>${h(i)}</option>`).join('')}</select></label></div>
      <div class="mft"><button class="btn" data-close>취소</button><button class="btn pri" data-ok>추가</button></div>`, {
      onClose: () => res(null),
      mount: (box) => {
        const done = (v) => { res(v); closeModal(); };
        const ok = async () => {
          const name = $('[name=mname]', box).value.trim(); if (!name) return toast('이름을 입력하세요');
          const dup = list('merchant').find(m => m.name === name); if (dup) return done(dup);
          const m = { id: uid(), type: 'merchant', name, industry: $('[name=mind]', box).value }; await save(m); done(m);
        };
        $('[data-ok]', box).onclick = ok;
        $('[name=mname]', box).addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
        setTimeout(() => $('[name=mname]', box).focus(), 30);
      }
    });
  });
}

/* =========================================================
   화면들
   ========================================================= */
const VIEWS = {};

/* ---------- 1. 입력 ---------- */
VIEWS.input = {
  html() {
    const last = JSON.parse(localStorage.getItem('gg_lastentry') || '{}');
    /* 입력 화면은 💸 지출(내 생활·테크) / 🧾 청구(엄마·아빠·교회·김윤정) / 💰 수입 — 지출·청구는 분류를 따로 기억 */
    const M = S.entryMode, inGrp = (id) => { const c = get(id); return !!c && c.type === 'category' && (M === 'bill') === (c.kind === 'bill'); };
    S.entryCatBy = S.entryCatBy || {};
    const catId = [S.entryCatBy[M], S.entryCat, last.categoryId, M === 'expense' ? 'cat_life' : ''].find(inGrp) || cats().find(c => inGrp(c.id))?.id;
    const draft = draftLoad(M);
    const base = { date: last.date && Date.now() - (last.at || 0) < 3 * 36e5 ? last.date : today(),   // 이어서 입력할 때만(3시간 안) 직전 날짜 유지
      categoryId: draft && inGrp(draft.f.categoryId) ? draft.f.categoryId : catId, payId: last.payId || cards()[0]?.id || 'cash', topic: draft?.f.topic || '' };
    base.method = get(base.payId)?.defaultMethod || '일반';
    const recent = M !== 'income' ? [] : list('income').sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
    const overdue = events().filter(ev => evCalc(ev).status === '확인 필요');
    const ny = String(+today().slice(0, 4) + 1); const needHol = today().slice(5, 7) === '12' && !(settings().holidays || []).some(x => x.date.startsWith(ny));
    const missN = list('expense').filter(e => missingOf(e).length).length;
    return `<h1>입력</h1>${missN ? `<div class="hint">🔧 정보가 비어 있는 예전 입력 건이 <b>${missN}건</b> 있어요 (결제 방법·업종·주제·정산 금액·해외 매입 금액). <button class="btn sm" data-gofix>보완하기</button></div>` : ''}${needHol ? `<div class="hint">📅 ${ny}년 공휴일이 아직 없어요. 크림 정산일·카드 결제일 계산에 쓰여요. <button class="btn sm" data-nav="settings">설정에서 추가</button></div>` : ''}${overdue.length ? `<div class="hint" style="border-color:var(--bad);background:var(--bad-soft)">🎁 지급 예정일이 지난 이벤트가 <b>${overdue.length}건</b> 있어요: ${overdue.map(ev => h(ev.name)).join(', ')} <button class="btn sm" data-nav="events">확인하기</button></div>` : ''}
    <div class="panel">
      <div class="toolbar"><div class="modesw"><button data-mode="expense" class="ex ${M === 'expense' ? 'on' : ''}">💸 지출</button><button data-mode="bill" class="bl ${M === 'bill' ? 'on' : ''}">🧾 청구</button><button data-mode="income" class="in ${M === 'income' ? 'on' : ''}">💰 수입</button></div>
      <span class="sub small">Enter로 저장 · 저장 후 날짜·분류·결제수단은 그대로 유지돼요</span></div>
      ${draft ? `<div class="hint" data-drafthint style="margin:0 0 10px">✏️ 작성 중이던 내용을 되살렸어요 <span class="muted small">(${fmtStamp(draft.at)})</span> <button type="button" class="btn sm" data-draftclear>비우기</button></div>` : ''}
      ${recurBarHTML()}
      <form id="entry" ${M !== 'income' ? `data-catgroup="${M}"` : ''}>${M !== 'income' ? expenseFormHTML(base, { group: M, bill: M === 'bill' }) : incomeFormHTML({ date: last.date || today() })}
        <div class="row" style="margin-top:14px;justify-content:flex-end"><button class="btn pri" type="submit" style="min-width:140px">저장</button></div>
      </form>
    </div>
    <div class="panel" data-recent>${M !== 'income' ? '' : '<h2>최근 입력</h2>' + incomeTable(recent)}</div>`;
  },
  mount(root) {
    $$('[data-mode]', root).forEach(b => b.onclick = () => { S.entryMode = b.dataset.mode; render(); });
    const gf = $('[data-gofix]', root); if (gf) gf.onclick = () => fixerDialog();
    bindRecur(root);
    const form = $('#entry', root);
    const mode = S.entryMode, draft = draftLoad(mode);
    if (S.entryMode !== 'income') {
      bindExpenseForm(form);
      // 고른 분류의 최근 입력만 보여 줌 ([전체]를 누르면 모든 분류)
      const drawRecent = () => {
        const cid = $('[name=categoryId]', form).value; const all = S.recentAll;
        if (S.entryMode === 'bill') {   // 청구: 결제일 순이 아니라 최근에 입력한 순서로 10건
          const rows = expenses().filter(e => all ? isBillCat(e.categoryId) : e.categoryId === cid).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 10);
          const box = $('[data-recent]', root), nm = all ? '청구 전체' : h(catName(cid));
          box.innerHTML = `<div class="toolbar"><h2 style="margin:0">최근 입력 10건 · ${nm}</h2><div class="seg" style="margin-left:auto"><button data-ra="0" class="${all ? '' : 'on'}">이 분류만</button><button data-ra="1" class="${all ? 'on' : ''}">청구 전체</button></div></div>`
            + (rows.length ? expenseTable(rows, { compact: true, bill: true }) + `<div class="small sub" style="margin-top:6px;text-align:right">최근 입력 순${all ? '' : ` · <a href="#" data-more>${nm} 전체 내역 보기 →</a>`} · <a href="#" data-allentry>입력 전체 보기 →</a></div>` : `<div class="empty">${nm} 입력 내역이 없어요</div>`);
          $$('[data-ra]', box).forEach(b => b.onclick = () => { S.recentAll = b.dataset.ra === '1'; drawRecent(); });
          const mo = $('[data-more]', box); if (mo) mo.onclick = (ev) => { ev.preventDefault(); S.f = { month: '', cat: cid, sort: 'entry' }; go('list'); };
          const ae = $('[data-allentry]', box); if (ae) ae.onclick = (ev) => { ev.preventDefault(); S.f = { month: '', sort: 'entry' }; go('list'); };
          return bindRowActions(box);
        }
        const from = prevMonth(thisMonth()) + '-01';   // 최근 2개월 = 지난달 1일부터 오늘까지(미래 날짜 포함)
        const isTech = !all && TECH_KINDS.includes(get(cid)?.kind);
        const rows = expenses().filter(e => (all || e.categoryId === cid) && e.date >= from && !(isTech && e.amount < 0 && e.refOf));
        const box = $('[data-recent]', root);
        box.innerHTML = `<div class="toolbar"><h2 style="margin:0">최근 2개월 · ${all ? '전체 분류' : h(catName(cid))} <span class="small sub" style="font-weight:400">${fmtDate(from)}~</span></h2><div class="seg" style="margin-left:auto"><button data-ra="0" class="${all ? '' : 'on'}">이 분류만</button><button data-ra="1" class="${all ? 'on' : ''}">전체</button></div></div>`
          + (rows.length ? `${isTech ? techMiniTable(rows) : expenseTable(rows, { compact: true }) + `<div class="small sub" style="margin-top:6px;text-align:right">${rows.length}건 · 합계 ${won(rows.reduce((a, e) => a + e.amount, 0))}</div>`}<div class="small sub" style="margin-top:2px;text-align:right">${all ? '' : ` · <a href="#" data-more>${h(catName(cid))} 전체 내역 보기 →</a>`} · <a href="#" data-allentry>입력 전체 보기 (최근 입력 순) →</a></div>` : `<div class="empty">최근 2개월 동안 ${all ? '' : h(catName(cid)) + ' '}내역이 없어요</div>`);
        $$('[data-ra]', box).forEach(b => b.onclick = () => { S.recentAll = b.dataset.ra === '1'; drawRecent(); });
        const mo = $('[data-more]', box); if (mo) mo.onclick = (ev) => { ev.preventDefault(); S.f = { month: '', cat: cid }; go('list'); };
        const ae = $('[data-allentry]', box); if (ae) ae.onclick = (ev) => { ev.preventDefault(); S.f = { month: '', sort: 'entry' }; go('list'); };
        bindRowActions(box);
      };
      $('[name=categoryId]', form).addEventListener('change', () => { S.entryCat = S.entryCatBy[S.entryMode] = $('[name=categoryId]', form).value; drawRecent(); });
      S.refreshRecent = drawRecent;
      drawRecent();
    }
    if (draft) draftRestore(form, draft);
    /* 칠 때마다(직접 입력·단추 누름) 임시 저장 */
    let dt; const keep = (ev) => { if (!ev.isTrusted) return; clearTimeout(dt); dt = setTimeout(() => draftSave(form, mode), ev.type === 'click' ? 0 : 300); };
    ['input', 'change', 'click'].forEach(t => form.addEventListener(t, keep));
    S.draftForm = { form, mode };   // 다른 창으로 갈 때 한 번 더 저장 (아래 한 곳에서 처리)
    const dc = $('[data-draftclear]', root); if (dc) dc.onclick = () => { draftClear(mode); render(); };
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        if (S.entryMode !== 'income') {
          const e = await ensureMerchant(readExpenseForm(form));
          const dup = list('expense').find(x => x.date === e.date && x.amount === e.amount && x.payId === e.payId && (x.merchantId || '') === (e.merchantId || ''));
          if (dup && !confirmBox(`같은 날짜·결제수단·구매처·금액의 지출이 이미 있어요.\n(${fmtDate(dup.date)} ${merchName(dup)} ${won(dup.amount)}${dup.item ? ' · ' + dup.item : ''})\n그래도 저장할까요?`)) return;
          await save(e); await rememberTechRate(e);
          const prevLast = JSON.parse(localStorage.getItem('gg_lastentry') || '{}'); localStorage.setItem('gg_lastentry', JSON.stringify({ at: Date.now(), date: e.date, categoryId: e.categoryId, payId: get(e.categoryId)?.defaultPayId ? (localStorage.getItem('gg_ownpay') || prevLast.payId || e.payId) : e.payId })); S.entryCat = S.entryCatBy[S.entryMode] = e.categoryId;   // 분류 기본 결제수단은 '마지막 결제수단'으로 기억하지 않음
          const hit = eventHitMessage(e); toast(hit || `저장: ${catName(e.categoryId)} · ${merchName(e) !== '-' ? merchName(e) : (e.item || payName(e.payId))} ${won(e.amount)}`);
        } else {
          const i = readIncomeForm(form); await save(i);
          localStorage.setItem('gg_lastentry', JSON.stringify({ ...JSON.parse(localStorage.getItem('gg_lastentry') || '{}'), at: Date.now(), date: i.date }));
          toast(`수입 저장: ${won(i.amount)}`);
        }
        draftClear(S.entryMode); render(); setTimeout(() => $('#entry [name=item], #entry [name=source]')?.focus(), 10);
      } catch (err) { toast(err.message); }
    });
    bindRowActions(root);
  }
};
function incomeFormHTML(i) {
  return `<div class="row">
    <label class="f" style="max-width:170px"><span>날짜</span><input type="date" name="date" value="${i.date || today()}"></label>
    <label class="f grow"><span>내용 (수입처)</span><input name="source" value="${h(i.source || '')}" placeholder="예: 월급, 강의료"></label>
    <label class="f" style="max-width:190px"><span>금액</span><input class="amt" name="amount" inputmode="numeric" value="${fmtInt(i.amount)}"></label>
  </div><div class="row" style="margin-top:10px"><label class="f grow"><span>메모</span><input name="memo" value="${h(i.memo || '')}"></label></div>`;
}
function readIncomeForm(root, base = {}) {
  const v = (n) => $(`[name=${n}]`, root).value;
  if (!num(v('amount'))) throw new Error('금액을 입력하세요.');
  return Object.assign(base, { type: 'income', id: base.id || uid(), date: v('date') || today(), source: v('source').trim(), amount: num(v('amount')), memo: v('memo').trim() });
}

/* ---------- 지출 표 ---------- */
/* bill: 청구 입력 화면에서는 제목을 결제일·이용내역·이용액으로 (입력 칸과 같은 말) */
function expenseTable(rows, { compact = false, selectable = false, bill = false } = {}) {
  if (!rows.length) return `<div class="empty">내역이 없어요</div>`;
  const bm = billMap(), rm = receiptMap();
  return `<div class="tablewrap"><table><thead><tr>${selectable ? `<th style="width:30px"><input type="checkbox" data-selall></th>` : ''}<th>${bill ? '결제일' : '날짜'}</th><th>분류</th><th class="hide-m">결제수단</th><th>${bill ? '이용내역' : '구매처'}</th><th class="hide-m">세부사항</th><th class="n">${bill ? '이용액' : '금액'}</th><th>영수증</th><th>청구</th><th></th></tr></thead><tbody>
  ${rows.map(e => {
    const b = bm.get(e.id), rc = rm.get(e.id) || [];
    const billCell = isBillCat(e.categoryId) ? (b ? `<span class="badge acc" title="${h(b.title)}">청구됨</span>` : `<span class="badge warn">미청구</span>`) : '<span class="muted">-</span>';
    return `<tr data-id="${e.id}" class="${S.sel.has(e.id) ? 'sel' : ''}">${selectable ? `<td><input type="checkbox" data-sel="${e.id}" ${S.sel.has(e.id) ? 'checked' : ''}></td>` : ''}
    <td>${fmtDate(e.date)}${recurMonthBadge(e)}${S.view === 'list' && S.f.sort === 'entry' ? `<div class="muted small" title="입력한 시각">✎ ${fmtStamp(e.createdAt)}</div>` : ''}</td><td>${h(catName(e.categoryId))}</td><td class="hide-m">${h(payName(e.payId))}${get(e.payId)?.type === 'card' && e.method ? ` <span class="muted small">${h(e.method)}</span>` : ''}</td>
    <td>${h(merchName(e))}${e.memo ? `<div class="muted small">${h(e.memo)}</div>` : ''}</td><td class="hide-m">${h(e.item)}</td><td class="n">${won(e.amount)}</td>
    <td>${rc.length ? `<button class="btn sm" data-rview="${rc[0].id}">📎 ${rc.length}</button>` : '<span class="muted small">없음</span>'}</td><td>${billCell}</td>
    <td style="white-space:nowrap"><button class="btn sm" data-edit="${e.id}">수정</button>${compact ? '' : ` <button class="btn sm danger" data-del="${e.id}">삭제</button>`}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}
function incomeTable(rows) {
  if (!rows.length) return `<div class="empty">수입 내역이 없어요</div>`;
  return `<div class="tablewrap"><table><thead><tr><th>날짜</th><th>내용</th><th>메모</th><th class="n">금액</th><th></th></tr></thead><tbody>${rows.map(i => `<tr><td>${fmtDate(i.date)}</td><td>${h(i.source)}${recurMonthBadge(i)}</td><td>${h(i.memo)}</td><td class="n">${won(i.amount)}</td><td style="white-space:nowrap"><button class="btn sm" data-iedit="${i.id}">수정</button> <button class="btn sm danger" data-del="${i.id}">삭제</button></td></tr>`).join('')}</tbody></table></div>`;
}
function bindRowActions(root) {
  $$('[data-edit]', root).forEach(b => b.onclick = () => editExpense(b.dataset.edit));
  $$('[data-iedit]', root).forEach(b => b.onclick = () => editIncome(b.dataset.iedit));
  $$('[data-del]', root).forEach(b => b.onclick = async () => {
    const it = get(b.dataset.del); if (!it) return;
    const bill = it.type === 'expense' ? billMap().get(it.id) : null;
    if (!confirmBox(bill ? `이 건은 청구서 "${bill.title}"에 들어 있어요. 삭제하면 청구서에서도 빠집니다. 삭제할까요?` : '삭제할까요?')) return;
    if (bill) { bill.expenseIds = bill.expenseIds.filter(x => x !== it.id); if (bill.snap) delete bill.snap[it.id]; await save(bill); }
    const rs = list('receipt').filter(r => r.expenseIds.includes(it.id)); const orphans = rs.filter(r => r.expenseIds.length === 1);
    const delFiles = orphans.length && confirmBox(`이 건에만 연결된 영수증 ${orphans.length}개가 있어요. 영수증 파일도 같이 삭제할까요?\n(취소를 누르면 파일은 남겨 둬요)`);
    for (const r of rs) { if (delFiles && orphans.includes(r)) { await remove(r.id); await delBlob(r.id); } else { r.expenseIds = r.expenseIds.filter(x => x !== it.id); await save(r); } }
    await remove(it.id); toast('삭제됨'); refreshView();
  });
  $$('[data-rview]', root).forEach(b => b.onclick = () => { const id = b.closest('tr').dataset.id; showReceiptsOf(id); });
}
function editExpense(id) {
  const e = get(id); if (!e) return;
  const rc = receiptMap().get(id) || [];
  openModal(mhd('지출 수정') + `<form id="eform">${expenseFormHTML(e)}</form>
    <div class="hint">영수증: ${rc.length ? rc.map(r => `<span class="badge">${h(r.name)} <button class="btn link sm" data-unlink="${r.id}">연결 해제</button></span>`).join(' ') : '없음'}</div>
    <div class="mft">${e.recurId ? `<span class="small sub" style="margin-right:auto">정기 지출 "${h(get(e.recurId)?.name || '')}" ${Number((e.recurMonth || '').slice(5))}월분</span>` : `<button class="btn" data-mkrecur style="margin-right:auto">🔁 매달 반복 (정기 지출로 등록)</button>`}<button class="btn" data-close>취소</button><button class="btn pri" data-ok>저장</button></div>`, {
    mount: (box) => {
      bindAmount(box); $('#eform', box).dataset.editId = id; bindExpenseForm($('#eform', box));
      const mk = $('[data-mkrecur]', box); if (mk) mk.onclick = async () => {
        const r = { id: uid(), type: 'recur', kind: 'expense', name: e.item || merchName(e), amount: e.amount, day: Number(e.date.slice(8)), holiday: 'none', from: addMonth(ym(e.date), 1), memo: '', active: true, categoryId: e.categoryId, payId: e.payId, method: e.method, industry: e.industry, topic: e.topic, cls: e.cls || '', merchantName: get(e.merchantId)?.name || e.merchantName || '', item: e.item };
        e.recurId = r.id; e.recurMonth = ym(e.date); await save(r); await save(e); closeModal(); toast(`정기 지출 "${r.name}" 등록 (매월 ${r.day}일)`); recurEditor(r);
      };
      $('[data-ok]', box).onclick = async () => {
        try {
          const bill = billMap().get(id); const before = e.amount;
          const draft = readExpenseForm($('#eform', box), { ...e });
          if (bill && draft.amount !== before && !confirmBox(`이 건은 청구서 "${bill.title}"에 들어 있어요.\n청구서에는 발행 당시 금액(${won(billAmt(bill, id))})이 그대로 유지되고, 청구서 화면에서 [현재 금액으로 갱신]을 눌러야 바뀌어요.\n수정할까요?`)) return;
          await ensureMerchant(draft); Object.assign(e, draft); await save(e); await rememberTechRate(e); closeModal(); toast('수정됨'); refreshView();
        } catch (err) { toast(err.message); }
      };
      $$('[data-unlink]', box).forEach(b => b.onclick = async () => { const r = get(b.dataset.unlink); r.expenseIds = r.expenseIds.filter(x => x !== id); await save(r); b.closest('.badge').remove(); toast('영수증 연결 해제'); refreshView(); });
    }
  });
}
function editIncome(id) {
  const i = get(id); if (!i) return;
  openModal(mhd('수입 수정') + `<form id="iform">${incomeFormHTML(i)}</form><div class="mft"><button class="btn" data-close>취소</button><button class="btn pri" data-ok>저장</button></div>`, {
    mount: (box) => { bindAmount(box); $('[data-ok]', box).onclick = async () => { try { readIncomeForm($('#iform', box), i); await save(i); closeModal(); render(); } catch (err) { toast(err.message); } }; }
  });
}

/* ---------- 2. 내역 ---------- */
function filteredExpenses() {
  const f = S.f; const bm = billMap(), rm = receiptMap(); const q = (f.q || '').trim();
  return expenses().filter(e => {
    if (f.month && ym(e.date) !== f.month) return false;
    if (f.cat && e.categoryId !== f.cat) return false;
    if (f.pay && e.payId !== f.pay) return false;
    if (f.topic && e.topic !== f.topic) return false;
    if (f.bill === 'no' && !(isBillCat(e.categoryId) && !bm.has(e.id))) return false;
    if (f.bill === 'yes' && !bm.has(e.id)) return false;
    if (f.rc === 'yes' && !rm.has(e.id)) return false;
    if (f.rc === 'no' && rm.has(e.id)) return false;
    if (f.amin !== undefined && f.amin !== '' && Math.abs(e.amount) < num(f.amin)) return false;
    if (f.amax !== undefined && f.amax !== '' && Math.abs(e.amount) > num(f.amax)) return false;
    if (q) { const qd = q.replace(/[,원\s]/g, ''); const hay = merchName(e) + ' ' + e.item + ' ' + e.memo + ' ' + (e.topic || '') + ' ' + (e.cls || '') + ' ' + catName(e.categoryId); if (!(hay.includes(q) || (/^\d+$/.test(qd) && String(Math.abs(e.amount)).includes(qd)))) return false; }
    return true;
  }).sort((a, b) => f.sort === 'entry' ? (b.createdAt || 0) - (a.createdAt || 0) : 0);
}
const fmtStamp = (t) => { if (!t) return ''; const d = new Date(t); return `${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
VIEWS.list = {
  html() {
    if (S.f.month === undefined) S.f.month = thisMonth();
    const f = S.f; const rows = filteredExpenses(); const tot = rows.reduce((s, e) => s + e.amount, 0);
    const selTot = [...S.sel].reduce((s, id) => s + (get(id)?.amount || 0), 0);
    const incs = list('income').filter(i => !f.month || ym(i.date) === f.month).sort((a, b) => b.date.localeCompare(a.date));
    return `<h1>내역</h1>
    <div class="panel">
      <div class="row">
        <label class="f"><span>월</span><input type="month" data-f="month" value="${f.month || ''}"></label>
        <label class="f"><span>분류</span><select data-f="cat"><option value="">전체</option>${cats().map(c => `<option value="${c.id}" ${f.cat === c.id ? 'selected' : ''}>${h(c.name)}</option>`).join('')}</select></label>
        <label class="f"><span>결제수단</span><select data-f="pay"><option value="">전체</option>${[...cards(), ...otherPays()].map(c => `<option value="${c.id}" ${f.pay === c.id ? 'selected' : ''}>${h(payName(c.id))}</option>`).join('')}</select></label>
        <label class="f"><span>주제 <span class="muted small">(내 생활)</span></span><select data-f="topic"><option value="">전체</option>${topics().map(t => `<option ${f.topic === t ? 'selected' : ''}>${h(t)}</option>`).join('')}</select></label>
        <label class="f"><span>청구</span><select data-f="bill"><option value="">전체</option><option value="no" ${f.bill === 'no' ? 'selected' : ''}>미청구만</option><option value="yes" ${f.bill === 'yes' ? 'selected' : ''}>청구됨만</option></select></label>
        <label class="f"><span>영수증</span><select data-f="rc"><option value="">전체</option><option value="yes" ${f.rc === 'yes' ? 'selected' : ''}>있음</option><option value="no" ${f.rc === 'no' ? 'selected' : ''}>없음</option></select></label>
        <label class="f grow"><span>검색 <span class="muted small">(글자·금액)</span></span><input data-f="q" value="${h(f.q || '')}" placeholder="구매처·세부사항·메모·금액"></label>
        <label class="f" style="max-width:130px"><span>금액 이상</span><input class="amt" inputmode="numeric" data-f="amin" value="${f.amin ? fmtInt(num(f.amin)) : ''}"></label>
        <label class="f" style="max-width:130px"><span>금액 이하</span><input class="amt" inputmode="numeric" data-f="amax" value="${f.amax ? fmtInt(num(f.amax)) : ''}"></label>
        <button class="btn" data-allmonths>${f.month ? '전체 기간 보기' : '이번 달'}</button>
        <div class="seg" title="정렬"><button data-sort="date" class="${f.sort === 'entry' ? '' : 'on'}">사용일 순</button><button data-sort="entry" class="${f.sort === 'entry' ? 'on' : ''}">입력 순</button></div>
        ${Object.keys(f).some(k => f[k] && !['month', 'sort'].includes(k)) ? '<button class="btn sm" data-fclear>조건 지우기</button>' : ''}
      </div>
    </div>
    <div class="panel">
      <div class="toolbar">
        <button class="btn pri" data-upload>📎 영수증 업로드</button><button class="btn" data-recon>📑 명세서 대조</button>${(() => { const n = list('expense').filter(e => missingOf(e).length).length; return `<button class="btn ${n ? 'danger' : ''}" data-fixer>🔧 정보 보완${n ? ` ${n}건` : ''}</button>`; })()}
        <button class="btn" data-mkbill ${S.sel.size ? '' : 'disabled'}>선택 건으로 청구서 만들기</button>
        <span class="sum">${S.sel.size ? `선택 ${S.sel.size}건 <b>${won(selTot)}</b> · ` : ''}${rows.length}건 합계 <b>${won(tot)}</b></span>
      </div>
      ${expenseTable(rows, { selectable: true })}
    </div>
    <div class="panel"><h2>💰 수입 ${f.month ? `(${monthLabel(f.month)})` : ''}</h2>${incomeTable(incs)}</div>`;
  },
  mount(root) {
    $$('[data-f]', root).forEach(el => el.addEventListener(el.tagName === 'INPUT' && el.type !== 'month' ? 'change' : 'change', () => { S.f[el.dataset.f] = el.value; render(); }));
    $('[data-allmonths]', root).onclick = () => { S.f.month = S.f.month ? '' : thisMonth(); render(); };
    $$('[data-sort]', root).forEach(b => b.onclick = () => { S.f.sort = b.dataset.sort; render(); });
    const fc = $('[data-fclear]', root); if (fc) fc.onclick = () => { S.f = { month: S.f.month, sort: S.f.sort }; render(); };
    $$('[data-sel]', root).forEach(c => c.onchange = () => { c.checked ? S.sel.add(c.dataset.sel) : S.sel.delete(c.dataset.sel); render(); });
    const all = $('[data-selall]', root); if (all) all.onchange = () => { const ids = filteredExpenses().map(e => e.id); all.checked ? ids.forEach(i => S.sel.add(i)) : ids.forEach(i => S.sel.delete(i)); render(); };
    $('[data-upload]', root).onclick = () => receiptUploadDialog([...S.sel]);
    $('[data-recon]', root).onclick = () => reconcileDialog();
    $('[data-fixer]', root).onclick = () => fixerDialog();
    $('[data-mkbill]', root).onclick = () => {
      const exps = [...S.sel].map(get).filter(Boolean);
      const catsSel = [...new Set(exps.map(e => e.categoryId))];
      if (catsSel.length !== 1 || !isBillCat(catsSel[0])) return toast('청구 분류 하나에 속한 건들만 골라 주세요');
      const bm = billMap(); if (exps.some(e => bm.has(e.id))) return toast('이미 청구된 건이 섞여 있어요');
      billDialog('topic', { categoryId: catsSel[0], preIds: exps.map(e => e.id) });
    };
    bindRowActions(root);
  }
};

/* ---------- 항목 편집: 이름 바꾸기·추가·삭제·순서 (바꾼 이름은 기존 기록에도 반영) ---------- */
const MAIN_N = 9;   // 업종 중 바로 보이는 개수 (목록 위에서부터)
const LIST_CFG = {
  cls: { title: '교회 청구 범주', get: () => [...clsList()], set: (st, a) => st.clsList = a, locked: [], note: '교회 청구서의 범주 칸에 쓰여요. 입력 화면 단추가 이 순서대로 나와요.',
    usage: (n) => list('expense').filter(e => e.cls === n).length,
    rename: (o, n, ch) => list('expense').forEach(e => { if (e.cls === o) { e.cls = n; ch.add(e); } }) },
  topic: { title: '내 생활 주제', get: () => [...topics()], set: (st, a) => st.topics = a, locked: [], note: '입력 화면의 주제 단추가 이 순서 그대로 고정돼요.',
    usage: (n) => list('expense').filter(e => e.topic === n).length,
    rename: (o, n, ch) => list('expense').forEach(e => { if (e.topic === o) { e.topic = n; ch.add(e); } }) },
  industry: { title: '업종', get: () => [...settings().industries], set: (st, a) => st.industries = a, locked: ['해외 오프라인', '해외 온라인', '상품권'], note: `위에서 ${MAIN_N}개는 입력 화면에 바로 보이고, 나머지는 [기타] 안에 있어요. 🔒 항목은 해외 실적·상테크 계산에 쓰여서 이름을 바꾸거나 지울 수 없어요.`,
    usage: (n) => list('expense').filter(e => e.industry === n).length + list('merchant').filter(m => m.industry === n).length,
    rename: (o, n, ch) => {
      list('expense').forEach(e => { if (e.industry === o) { e.industry = n; ch.add(e); } });
      list('merchant').forEach(m => { if (m.industry === o) { m.industry = n; ch.add(m); } });
      list('card').forEach(c => (c.rules || []).forEach(r => { if (r.targetKind === 'industry' && (r.targetValues || []).includes(o)) { r.targetValues = r.targetValues.map(x => x === o ? n : x); ch.add(c); } }));
      list('event').forEach(ev => { if ((ev.industries || []).includes(o)) { ev.industries = ev.industries.map(x => x === o ? n : x); ch.add(ev); } });
    } },
  method: { title: '카드 결제 방법', get: () => [...methods()], set: (st, a) => st.methods = a, locked: ['일반'], note: '일반·네이버페이는 입력 화면에 바로 보이고, 나머지는 [기타] 안에 있어요.',
    usage: (n) => list('expense').filter(e => e.method === n).length,
    rename: (o, n, ch) => {
      list('expense').forEach(e => { if (e.method === o) { e.method = n; ch.add(e); } });
      list('card').forEach(c => (c.rules || []).forEach(r => { if (r.targetKind === 'method' && (r.targetValues || []).includes(o)) { r.targetValues = r.targetValues.map(x => x === o ? n : x); ch.add(c); } }));
    } }
};
function editListDialog(kind, { addFocus = false } = {}) {
  const cfg = LIST_CFG[kind];
  return new Promise(res => {
    let rows = cfg.get().map(n => ({ orig: n, name: n, del: false }));
    const box = openModal(mhd('✎ ' + cfg.title + ' 편집') + `<div class="hint">${cfg.note} 이름을 바꾸면 이미 입력한 기록에도 바뀐 이름이 반영돼요.</div><ul class="listedit" data-rows></ul>
      <div class="row" style="margin-top:10px"><input name="newitem" lang="ko" class="grow" placeholder="새 항목 이름"><button class="btn" data-add>＋ 추가</button></div>
      <div class="mft"><button class="btn" data-close>취소</button><button class="btn pri" data-ok>저장</button></div>`, { onClose: () => res(null) });
    const draw = () => {
      let idx = 0;
      $('[data-rows]', box).innerHTML = rows.map((r, i) => { if (r.del) return ''; const lock = cfg.locked.includes(r.orig); const pos = idx++; const used = r.orig ? cfg.usage(r.orig) : 0;
        return `<li style="${kind === 'industry' && pos === MAIN_N ? 'border-top:2px dashed var(--accent);' : ''}"><span class="small muted" style="width:22px;text-align:right">${pos + 1}</span><button class="btn sm" data-up="${i}">↑</button><button class="btn sm" data-dn="${i}">↓</button>
          <input value="${h(r.name)}" data-nm="${i}" lang="ko" style="flex:1" ${lock ? 'disabled' : ''}>${lock ? '🔒' : ''}<span class="small sub" style="min-width:52px">${used ? used + '건' : ''}</span>${lock ? '' : `<button class="btn sm danger" data-rm="${i}">삭제</button>`}</li>`; }).join('');
      $$('[data-nm]', box).forEach(el => el.oninput = () => rows[+el.dataset.nm].name = el.value);
      const live = () => rows.map((r, i) => i).filter(i => !rows[i].del);
      $$('[data-up]', box).forEach(b => b.onclick = () => { const L = live(); const k = L.indexOf(+b.dataset.up); if (k > 0) { const a = L[k - 1], c = L[k]; [rows[a], rows[c]] = [rows[c], rows[a]]; draw(); } });
      $$('[data-dn]', box).forEach(b => b.onclick = () => { const L = live(); const k = L.indexOf(+b.dataset.dn); if (k < L.length - 1) { const a = L[k + 1], c = L[k]; [rows[a], rows[c]] = [rows[c], rows[a]]; draw(); } });
      $$('[data-rm]', box).forEach(b => b.onclick = () => { const r = rows[+b.dataset.rm]; const u = r.orig ? cfg.usage(r.orig) : 0; if (u && !confirmBox(`"${r.orig}"은(는) ${u}건에 쓰였어요. 지워도 그 기록엔 이름이 남아 있지만, 단추에서는 사라져요. 지울까요?`)) return; r.del = true; draw(); });
    };
    draw();
    const addIt = () => { const v = $('[name=newitem]', box).value.trim(); if (!v) return; if (rows.some(r => !r.del && r.name.trim() === v)) return toast('이미 있는 이름이에요'); rows.push({ orig: '', name: v, del: false }); $('[name=newitem]', box).value = ''; draw(); };
    $('[data-add]', box).onclick = addIt; $('[name=newitem]', box).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addIt(); } });
    if (addFocus) setTimeout(() => $('[name=newitem]', box).focus(), 50);
    $('[data-ok]', box).onclick = async () => {
      const keep = rows.filter(r => !r.del).map(r => ({ ...r, name: r.name.trim() }));
      if (keep.some(r => !r.name)) return toast('비어 있는 이름이 있어요');
      if (new Set(keep.map(r => r.name)).size !== keep.length) return toast('같은 이름이 두 번 있어요');
      const ch = new Set(); const renames = {};
      keep.forEach(r => { if (r.orig && r.orig !== r.name) { cfg.rename(r.orig, r.name, ch); renames[r.orig] = r.name; } });
      const st = settings(); cfg.set(st, keep.map(r => r.name)); ch.add(st);
      await saveMany([...ch]); toast(`${cfg.title} 저장됨`); res(renames); closeModal();
    };
  });
}

/* ---------- 정기 수입·지출 ----------
   수입(월급 등): 휴일이면 전 영업일(무조건 그 달 안) / 지출: 기본은 날짜 그대로(카드 자동결제는 휴일에도 승인), 선택 가능 */
const recurs = (kind) => list('recur').filter(r => !kind || (r.kind || 'income') === kind).sort((a, b) => ((a.kind || 'income') > (b.kind || 'income') ? 1 : -1) || (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name, 'ko'));
const rKind = (r) => r.kind || 'income';
const recurNominal = (r, m) => { const [y, mo] = m.split('-').map(Number); const last = new Date(y, mo, 0).getDate(); return `${m}-${String(r.day === 'last' ? last : Math.min(num(r.day) || last, last)).padStart(2, '0')}`; };
function recurDate(r, m) {
  const ds = recurNominal(r, m); const rule = r.holiday || (rKind(r) === 'income' ? 'prev' : 'none');
  if (rule === 'none' || isBizDay(ds)) return ds;
  if (rule === 'next') { const n = nextBizDay(ds); return ym(n) === m ? n : prevBizDay(ds); }
  const p = prevBizDay(ds); if (ym(p) === m) return p;   // 전 영업일이 지난달로 넘어가면 → 이달 첫 영업일
  return nextBizDay(ds);
}
const recurRecs = (r) => list(rKind(r) === 'income' ? 'income' : 'expense').filter(x => x.recurId === r.id);
const recurAmount = (r) => { const last = recurRecs(r).sort((a, b) => b.date.localeCompare(a.date))[0]; return last ? last.amount : num(r.amount); };
function recurStatus(r, m) {
  const inc = recurRecs(r).find(x => x.recurMonth === m); if (inc) return { st: 'done', inc, date: inc.date };
  if (list('recurskip').some(x => x.recurId === r.id && x.month === m)) return { st: 'skip', date: recurDate(r, m) };
  const d = recurDate(r, m); return { st: d <= today() ? 'due' : 'upcoming', date: d };
}
function dueRecurs() {
  const out = []; const cur = thisMonth(); const ms = [addMonth(cur, -2), addMonth(cur, -1), cur];
  recurs().forEach(r => { if (r.active === false) return; ms.forEach(m => { if (m < (r.from || '0000-00')) return; const s = recurStatus(r, m); if (s.st === 'due') out.push({ r, m, date: s.date }); }); });
  return out;
}
const recurDayLabel = (r) => r.day === 'last' ? '말일' : `${num(r.day)}일`;
const recurWord = (r) => rKind(r) === 'income' ? { got: '받음', q: '들어왔나요?', icon: '💰', dateWord: '입금' } : { got: '결제됨', q: '결제됐나요?', icon: '💸', dateWord: '결제' };
/* 정기 항목으로 실제 기록 만들기 */
async function recordRecur(r, m, { date, amount, memo = '' } = {}) {
  const s = recurStatus(r, m); const d = date || (s.date <= today() ? s.date : today()); const a = amount ?? recurAmount(r);
  const rid = `rec_${r.id}_${m}`;   // 항목+달로 정해진 id: 두 기기에서 같은 달을 각각 체크해도 한 건
  for (const k of list('recurskip').filter(x => x.recurId === r.id && x.month === m)) await remove(k.id);
  if (rKind(r) === 'income') await save({ id: rid, type: 'income', date: d, source: r.name, amount: a, memo, recurId: r.id, recurMonth: m });
  else {
    const e = { id: rid, type: 'expense', date: d, categoryId: r.categoryId, payId: r.payId, method: get(r.payId)?.type === 'card' ? (r.method || '일반') : '', industry: r.industry || '', topic: r.topic || '', cls: usesCls(r.categoryId) ? (r.cls || '') : '', merchantId: '', merchantName: r.merchantName || '', item: r.item || r.name, amount: a, memo, recurId: r.id, recurMonth: m };
    await ensureMerchant(e); await save(e);
  }
}
function recurConfirmDialog(r, m) {
  const s = recurStatus(r, m); const w = recurWord(r); const nd = recurNominal(r, m);
  return new Promise(res => openModal(mhd(`${w.icon} ${h(r.name)} · ${monthLabel(m)}분`) + `
    <div class="hint">예정일 <b>${fmtDate(s.date)}</b> (매월 ${recurDayLabel(r)}${nd !== s.date ? ` · ${fmtDate(nd)}이 휴일이라 ${nd > s.date ? '앞당김' : '미룸'}` : ''}) · 금액은 지난번 금액으로 채워져 있어요.${rKind(r) === 'expense' ? `<br>${h(catName(r.categoryId))} · ${h(payName(r.payId))}${r.method && get(r.payId)?.type === 'card' ? ' · ' + h(r.method) : ''}` : ''}</div>
    <div class="row"><label class="f"><span>${w.dateWord}일</span><input type="date" name="rd" value="${s.date}"></label><label class="f grow"><span>금액</span><input class="amt" inputmode="numeric" name="ra" value="${fmtInt(recurAmount(r))}"></label></div>
    <label class="f" style="margin-top:8px"><span>메모</span><input name="rm" placeholder="${rKind(r) === 'income' ? '예: 상여 포함' : '예: 요금 인상'}"></label>
    <div class="mft"><button class="btn" data-skip style="margin-right:auto">이번 달은 없음</button><button class="btn" data-close>취소</button><button class="btn pri" data-ok>${w.got}</button></div>`, {
    onClose: () => res(false),
    mount: (box) => {
      $('[data-ok]', box).onclick = async () => { const a = numx($('[name=ra]', box).value); if (!a) return toast('금액을 입력하세요'); await recordRecur(r, m, { date: $('[name=rd]', box).value || s.date, amount: a, memo: $('[name=rm]', box).value.trim() }); toast(`${r.name} ${won(a)} 기록했어요`); res(true); closeModal(); };
      $('[data-skip]', box).onclick = async () => { await save({ id: `skip_${r.id}_${m}`, type: 'recurskip', recurId: r.id, month: m }); toast(`${monthLabel(m)} ${r.name}: 없음으로 처리`); res(true); closeModal(); };
    }
  }));
}
function recurEditor(r, { kind, from: tmpl } = {}) {
  const k0 = r ? rKind(r) : (kind || 'income');
  const d = r ? { ...r } : { id: uid(), type: 'recur', kind: k0, name: '', amount: 0, day: 'last', from: thisMonth(), memo: '', active: true, order: recurs().length, categoryId: get('cat_life') ? 'cat_life' : cats()[0]?.id, payId: cards()[0]?.id || 'transfer', method: '일반', industry: '', topic: '', merchantName: '', item: '', ...(tmpl || {}) };
  if (!d.kind) d.kind = k0;
  const box = openModal(mhd(r ? '정기 항목 수정' : '정기 항목 추가') + `<div data-body></div><div class="mft">${r ? '<button class="btn danger" data-del style="margin-right:auto">삭제</button>' : ''}<button class="btn" data-close>취소</button><button class="btn pri" data-ok>저장</button></div>`, { wide: true });
  const body = () => {
    const ex = d.kind === 'expense'; const isCard = get(d.payId)?.type === 'card';
    return `<div class="modesw" style="margin-bottom:12px"><button type="button" data-k="income" class="in ${!ex ? 'on' : ''}">💰 정기 수입</button><button type="button" data-k="expense" class="ex ${ex ? 'on' : ''}">💸 정기 지출</button></div>
    <div class="row"><label class="f grow"><span>이름</span><input name="n" value="${h(d.name)}" placeholder="${ex ? '예: 휴대폰 요금, 엄마 보험료, 넷플릭스' : '예: 월급, 사례비, 강의료'}"></label>
      <label class="f" style="max-width:160px"><span>금액 (기본값)</span><input class="amt" inputmode="numeric" name="a" value="${fmtInt(d.amount)}"></label></div>
    <div class="row" style="margin-top:8px"><label class="f"><span>매월 ${ex ? '결제' : '입금'}일</span><select name="d"><option value="last" ${d.day === 'last' ? 'selected' : ''}>말일</option>${Array.from({ length: 31 }, (_, i) => i + 1).map(i => `<option value="${i}" ${String(d.day) === String(i) ? 'selected' : ''}>${i}일</option>`).join('')}</select></label>
      <label class="f"><span>휴일이면</span><select name="hol">${[['prev', '전 영업일 (그 달 안)'], ['next', '다음 영업일 (그 달 안)'], ['none', '날짜 그대로']].map(([v, t]) => `<option value="${v}" ${(d.holiday || (ex ? 'none' : 'prev')) === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="f"><span>시작 월</span><input type="month" name="f" value="${d.from || thisMonth()}"></label>
      <label class="chip ${d.active !== false ? 'on' : ''}" data-act>사용 중</label></div>
    ${ex ? `<div class="row" style="margin-top:8px">
      <label class="f"><span>분류</span><select name="cat">${cats().map(c => `<option value="${c.id}" ${c.id === d.categoryId ? 'selected' : ''}>${h(c.name)}</option>`).join('')}</select></label>
      <label class="f"><span>결제수단</span><select name="pay">${[...cards(), ...otherPays()].map(p => `<option value="${p.id}" ${p.id === d.payId ? 'selected' : ''}>${h(payName(p.id))}</option>`).join('')}</select></label>
      ${isCard ? `<label class="f"><span>결제 방법</span><select name="mth">${methods().map(m => `<option ${m === (d.method || '일반') ? 'selected' : ''}>${h(m)}</option>`).join('')}</select></label>
      <label class="f"><span>업종</span><select name="ind">${settings().industries.map(i => `<option ${i === (d.industry || '일반') ? 'selected' : ''}>${h(i)}</option>`).join('')}</select></label>` : ''}
      ${get(d.categoryId)?.kind === 'life' ? `<label class="f"><span>주제</span><select name="tp"><option value="">-</option>${topics().map(t => `<option ${t === d.topic ? 'selected' : ''}>${h(t)}</option>`).join('')}</select></label>` : ''}
      ${usesCls(d.categoryId) ? `<label class="f"><span>범주</span><select name="cls"><option value="">-</option>${clsList().map(t => `<option ${t === d.cls ? 'selected' : ''}>${h(t)}</option>`).join('')}</select></label>` : ''}</div>
      <div class="row" style="margin-top:8px"><label class="f grow"><span>구매처</span><input name="mer" value="${h(d.merchantName || '')}" placeholder="예: SKT"></label><label class="f grow"><span>세부사항</span><input name="it" value="${h(d.item || '')}" placeholder="비우면 이름으로"></label></div>` : ''}
    <label class="f" style="margin-top:8px"><span>메모</span><input name="m" value="${h(d.memo || '')}"></label>
    <div class="hint">${ex ? '결제일이 지나면 입력 화면의 [🔁 정기 항목] 줄에 "확인"으로 표시돼요. 펼쳐서 ☐ 결제됨을 체크하면 위 내용으로 지출이 기록돼요(카드 실적·청구에도 그대로 반영).' : '입금일이 지나면 입력 화면의 [🔁 정기 항목] 줄에 "확인"으로 표시돼요.'} 금액은 지난번 금액이 미리 채워지고, 달라졌으면 그때 고치면 돼요.</div>`;
  };
  const sync = () => {
    const v = (n) => $(`[name=${n}]`, box)?.value;
    d.name = (v('n') || '').trim(); d.amount = numx(v('a')); d.day = v('d') === 'last' ? 'last' : num(v('d')); d.holiday = v('hol'); d.from = v('f') || thisMonth(); d.memo = (v('m') || '').trim(); d.active = $('[data-act]', box).classList.contains('on');
    if (d.kind === 'expense') { d.categoryId = v('cat') || d.categoryId; d.payId = v('pay') || d.payId; if (v('mth') !== undefined) d.method = v('mth'); if (v('ind') !== undefined) d.industry = v('ind'); if (v('tp') !== undefined) d.topic = v('tp'); if (v('cls') !== undefined) d.cls = v('cls'); d.merchantName = (v('mer') || '').trim(); d.item = (v('it') || '').trim(); }
  };
  const draw = () => {
    $('[data-body]', box).innerHTML = body(); bindAmount(box); koInputs(box);
    $$('[data-k]', box).forEach(b => b.onclick = () => { sync(); d.kind = b.dataset.k; if (!r) d.holiday = d.kind === 'income' ? 'prev' : 'none'; draw(); });
    $('[data-act]', box).onclick = (e) => e.currentTarget.classList.toggle('on');
    ['cat', 'pay'].forEach(n => { const el = $(`[name=${n}]`, box); if (el) el.onchange = () => { sync(); if (n === 'pay') d.method = get(d.payId)?.defaultMethod || '일반'; draw(); }; });
  };
  draw();
  $('[data-ok]', box).onclick = async () => { sync(); if (!d.name) return toast('이름을 입력하세요'); await save(Object.assign(r || {}, d)); closeModal(); toast('정기 항목 저장됨'); render(); };
  const del = $('[data-del]', box); if (del) del.onclick = async () => { if (!confirmBox(`"${r.name}" 정기 항목을 삭제할까요? 이미 기록된 내역은 그대로 남아요.`)) return; await remove(r.id); closeModal(); render(); };
}
/* 정기 항목 한 줄: 평소엔 접혀 있고(이번 달 몇 건 기록됐는지·확인할 게 몇 건인지만), 누르면 펼쳐져서 체크로 확인
   지출(반복 청구 포함)·수입을 한곳에서. 지난달까지 확인 안 한 건도 펼친 표 안에 함께 나옴 */
function recurRowHTML(r, m) {
  const s = recurStatus(r, m), w = recurWord(r), ex = rKind(r) === 'expense', past = m !== thisMonth();
  const ml = m.slice(0, 4) === thisMonth().slice(0, 4) ? `${+m.slice(5)}월분` : monthLabel(m) + '분';
  const badge = s.st === 'skip' ? '<span class="badge">이번 달 없음</span>' : s.st === 'due' ? '<span class="badge warn">확인 필요</span>' : s.st === 'upcoming' ? '<span class="badge acc">예정</span>' : '';
  return `<tr class="${s.st === 'due' ? 'recdue' : ''}">
    <td style="width:1%"><label style="display:inline-flex;gap:6px;align-items:center;cursor:pointer;white-space:nowrap"><input type="checkbox" data-reccheck="${r.id}|${m}" ${s.st === 'done' ? 'checked' : ''} style="width:22px;height:22px"> <b class="${s.st === 'done' ? 'good' : ''}">${w.got}</b></label></td>
    <td><b>${h(r.name)}</b>${past ? ` <span class="badge warn">${ml}</span>` : ''} ${badge}
      <div class="small sub">${fmtDate(s.date)} · ${s.st === 'done' ? '<b>' + won(s.inc.amount) + '</b>' : won(recurAmount(r))} · 매월 ${recurDayLabel(r)}${ex ? ' · ' + h(catName(r.categoryId)) + ' · ' + h(payName(r.payId)) : ''}</div></td>
    <td class="recbtns">${s.st !== 'done' ? `<button class="btn sm" data-recok="${r.id}|${m}">금액 다르면</button>` : ''}<button class="btn sm" data-recedit="${r.id}">설정</button></td></tr>`;
}
function recurBarHTML() {
  const m = thisMonth(), due = dueRecurs(), open = S.recurOpen ?? localStorage.getItem('gg_recopen') === '1';
  const all = recurs().filter(r => r.active !== false);
  if (!all.length) return `<div class="recbar"><div class="rechd"><b>🔁 정기 항목</b><span class="sub small">통신비·월급처럼 매달 반복되는 걸 등록해 두면 체크만 하면 돼요</span><span style="margin-left:auto;display:flex;gap:6px"><button type="button" class="btn sm" data-recadd="expense">＋ 정기 지출</button><button type="button" class="btn sm" data-recadd="income">＋ 정기 수입</button></span></div></div>`;
  const sum = (kind, icon, word) => { const rs = recurs(kind).filter(r => r.active !== false); if (!rs.length) return ''; const done = rs.filter(r => recurStatus(r, m).st === 'done').length; const d = due.filter(x => rKind(x.r) === kind).length; return `<span class="recsum">${icon} ${word} <b>${done}/${rs.length}</b>${d ? ` <span class="badge warn">확인 ${d}</span>` : ''}</span>`; };
  const table = (kind, t) => { const rs = recurs(kind).filter(r => r.active !== false); if (!rs.length) return ''; const old = due.filter(x => rKind(x.r) === kind && x.m !== m);
    return `<h3 class="rech3">${t}</h3><div><table class="rectable"><tbody>${old.map(x => recurRowHTML(x.r, x.m)).join('')}${rs.map(r => recurRowHTML(r, m)).join('')}</tbody></table></div>`; };
  return `<div class="recbar ${open ? 'open' : ''}"><button type="button" class="rechd" data-rectoggle><b>🔁 정기 항목 · ${monthLabel(m)}</b>${sum('expense', '💸', '지출')}${sum('income', '💰', '수입')}<span class="recarrow">${open ? '접기 ▴' : '펼치기 ▾'}</span></button>
    ${open ? `<div class="recbody">${table('expense', '💸 정기 지출')}${table('income', '💰 정기 수입')}
      <div class="toolbar" style="margin:8px 0 0"><span class="small sub">체크하면 예정일·기본 금액으로 기록돼요. 금액이 다르면 [금액 다르면] · 체크를 풀면 그 달 기록이 지워져요.</span><span style="margin-left:auto;display:flex;gap:6px"><button type="button" class="btn sm" data-recadd="expense">＋ 정기 지출</button><button type="button" class="btn sm" data-recadd="income">＋ 정기 수입</button></span></div></div>` : ''}</div>`;
}
function bindRecur(root) {
  const tg = $('[data-rectoggle]', root); if (tg) tg.onclick = () => { S.recurOpen = !(S.recurOpen ?? localStorage.getItem('gg_recopen') === '1'); localStorage.setItem('gg_recopen', S.recurOpen ? '1' : ''); const bar = tg.closest('.recbar'); bar.outerHTML = recurBarHTML(); bindRecur(root); };
  $$('[data-recadd]', root).forEach(b => b.onclick = () => recurEditor(null, { kind: b.dataset.recadd || 'income' }));
  $$('[data-recedit]', root).forEach(b => b.onclick = () => recurEditor(get(b.dataset.recedit)));
  $$('[data-recok]', root).forEach(b => b.onclick = async () => { const [id, m] = b.dataset.recok.split('|'); if (await recurConfirmDialog(get(id), m)) render(); });
  $$('[data-reccheck]', root).forEach(c => c.onchange = async () => {
    const [id, m] = c.dataset.reccheck.split('|'); const r = get(id); const s = recurStatus(r, m);
    if (c.checked) { await recordRecur(r, m); toast(`${r.name} ${won(recurAmount(r))} ${recurWord(r).got}으로 기록`); }
    else if (s.inc) { if (!confirmBox(`${monthLabel(m)} ${r.name} ${won(s.inc.amount)} 기록을 지울까요?`)) { c.checked = true; return; } await remove(s.inc.id); toast('기록을 지웠어요'); }
    render();
  });
}
const recurMonthBadge = (x) => x.recurMonth ? ` <span class="badge acc" title="정기 항목">정기 · ${x.recurMonth.slice(0, 4) !== thisMonth().slice(0, 4) ? x.recurMonth.slice(2, 4) + '년 ' : ''}${Number(x.recurMonth.slice(5))}월분</span>` : '';

/* ---------- 정보 보완: 새로 생긴 항목이 비어 있는 예전 입력 건 ---------- */
const MISS_LABEL = { method: '결제 방법', industry: '업종', topic: '주제', cashout: '정산 금액', acq: '해외 매입 금액' };
function missingOf(e) {
  if (e.amount < 0) return [];   // 취소 건은 제외
  const out = []; const card = get(e.payId)?.type === 'card' || S.items.get(e.payId)?.type === 'card'; const k = get(e.categoryId)?.kind;
  if (card && !e.method) out.push('method');
  if (card && !e.industry) out.push('industry');
  if (k === 'life' && !e.topic) out.push('topic');
  if (TECH_KINDS.includes(k) && !e.cashout) out.push('cashout');
  if (card && OVERSEAS.includes(industryOf(e)) && !e.acqAmount && addDays(e.date, 10) <= today()) out.push('acq');
  return out;
}
function fixerDialog() {
  let only = '';
  const box = openModal(mhd('🔧 정보 보완') + `<div class="hint">비어 있는 항목(결제 방법·업종·주제·정산 금액, 10일 지난 해외 결제의 매입 금액)이 있는 입력 건이에요. 칸을 고르면 <b>바로 저장</b>되고, 다 채운 건은 목록에서 빠져요.</div><div data-body></div>`, { wide: true, onClose: () => render() });
  const sel = (e, key) => {
    if (key === 'method') return `<select data-fx="method" data-id="${e.id}"><option value="">결제 방법</option>${methods().map(m => `<option>${h(m)}</option>`).join('')}</select>`;
    if (key === 'industry') { const g = e.industry || get(e.merchantId)?.industry || TOPIC_IND[e.topic] || ''; return `<select data-fx="industry" data-id="${e.id}"><option value="">업종${g ? ` (추천: ${h(g)})` : ''}</option>${settings().industries.map(i => `<option>${h(i)}</option>`).join('')}</select>`; }
    if (key === 'topic') return `<select data-fx="topic" data-id="${e.id}"><option value="">주제</option>${topics().map(t => `<option>${h(t)}</option>`).join('')}</select>`;
    if (key === 'cashout') return `<input class="amt" inputmode="numeric" placeholder="정산 금액" style="width:130px" data-fx="cashout" data-id="${e.id}">`;
    if (key === 'acq') return `<input class="amt" inputmode="numeric" placeholder="매입 금액" title="결제 때 ${won(e.amount)}" style="width:130px" data-fx="acq" data-id="${e.id}">`;
  };
  const draw = () => {
    const all = expenses().map(e => ({ e, miss: missingOf(e) })).filter(x => x.miss.length);
    const cnt = {}; all.forEach(x => x.miss.forEach(k => cnt[k] = (cnt[k] || 0) + 1));
    const rows = all.filter(x => !only || x.miss.includes(only));
    $('[data-body]', box).innerHTML = !all.length ? '<div class="empty">🎉 비어 있는 정보가 없어요</div>' : `
      <div class="toolbar"><span class="chip ${only ? '' : 'on'}" data-only="">전체 ${all.length}건</span>${Object.keys(MISS_LABEL).filter(k => cnt[k]).map(k => `<span class="chip ${only === k ? 'on' : ''}" data-only="${k}">${MISS_LABEL[k]} 없음 ${cnt[k]}</span>`).join('')}
        <span class="sum"><button class="btn sm" data-autofill>결제 방법·업종 추천값으로 한 번에 채우기</button></span></div>
      <div class="tablewrap" style="max-height:58vh"><table><thead><tr><th>날짜</th><th>분류</th><th>결제수단</th><th>구매처·내용</th><th class="n">금액</th><th>채울 항목</th><th></th></tr></thead><tbody>
      ${rows.map(({ e, miss }) => `<tr><td>${fmtDate(e.date)}</td><td>${h(catName(e.categoryId))}</td><td>${h(payName(e.payId))}</td><td>${h(merchName(e))} <span class="muted small">${h(e.item)}</span></td><td class="n">${won(e.amount)}</td>
        <td><div style="display:flex;gap:6px;flex-wrap:wrap">${miss.map(k => sel(e, k)).join('')}</div></td><td><button class="btn sm" data-full="${e.id}">전체 수정</button></td></tr>`).join('')}
      </tbody></table></div>
      <p class="small sub">"한 번에 채우기"는 결제 방법을 <b>일반</b>으로, 업종을 구매처·주제로 추정한 값(없으면 <b>일반</b>)으로 채워요. 주제와 정산 금액은 직접 골라 주세요.</p>`;
    bindAmount(box);
    $$('[data-only]', box).forEach(c => c.onclick = () => { only = c.dataset.only; draw(); });
    $$('select[data-fx]', box).forEach(el => el.onchange = async () => { if (!el.value) return; const e = get(el.dataset.id); e[el.dataset.fx] = el.value; await save(e); toast(`${MISS_LABEL[el.dataset.fx]}: ${el.value}`); draw(); });
    $$('input[data-fx]', box).forEach(el => el.addEventListener('change', async () => {
      const v = numx(el.value); if (!v) return; const e = get(el.dataset.id);
      if (el.dataset.fx === 'acq') { e.estAmount = e.amount; e.acqAmount = v; e.amount = v; await save(e); toast(`매입 금액 ${won(v)} 저장 (결제 때 ${won(e.estAmount)})`); }
      else { e.cashout = v; await save(e); toast(`정산 금액 ${won(v)} 저장`); }
      draw();
    }));
    $$('[data-full]', box).forEach(b => b.onclick = () => { editExpense(b.dataset.full); const top = modalStack[modalStack.length - 1]; const oc = top.onClose; top.onClose = () => { oc && oc(); draw(); }; });
    const af = $('[data-autofill]', box); if (af) af.onclick = async () => {
      const ch = []; expenses().forEach(e => { const miss = missingOf(e); if (!miss.includes('method') && !miss.includes('industry')) return; if (miss.includes('method')) e.method = '일반'; if (miss.includes('industry')) e.industry = get(e.merchantId)?.industry || TOPIC_IND[e.topic] || (get(e.categoryId)?.kind === 'kream' ? '온라인쇼핑' : '일반'); ch.push(e); });
      if (!ch.length) return; if (!confirmBox(`${ch.length}건의 결제 방법·업종을 추천값으로 채울까요?`)) return; await saveMany(ch); toast(`${ch.length}건 채웠어요`); draw();
    };
  };
  draw();
}

/* ---------- 영수증 ---------- */
async function compressImage(file) {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
  try {
    const bmp = await createImageBitmap(file);
    const maxSide = 2400; const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    if (k === 1 && file.size < 1.5e6) return file;
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(b => r(b || file), 'image/jpeg', 0.85));
  } catch { return file; }
}
function receiptUploadDialog(preIds = []) {
  const chosen = new Set(preIds);
  let fm = preIds.length ? '' : thisMonth(), fc = '';
  const rowsHTML = () => {
    const rm = receiptMap();
    const rows = expenses().filter(e => (chosen.has(e.id)) || ((!fm || ym(e.date) === fm) && (!fc || e.categoryId === fc)));
    return rows.length ? `<div class="tablewrap" style="max-height:40vh"><table><thead><tr><th></th><th>날짜</th><th>분류</th><th>구매처</th><th class="n">금액</th><th>영수증</th></tr></thead><tbody>${rows.map(e => `<tr class="${chosen.has(e.id) ? 'sel' : ''}"><td><input type="checkbox" data-ch="${e.id}" ${chosen.has(e.id) ? 'checked' : ''}></td><td>${fmtDate(e.date)}</td><td>${h(catName(e.categoryId))}</td><td>${h(merchName(e))}${e.item ? ` <span class="muted small">${h(e.item)}</span>` : ''}</td><td class="n">${won(e.amount)}</td><td>${(rm.get(e.id) || []).length ? '📎' : ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">조건에 맞는 지출이 없어요</div>';
  };
  openModal(mhd('영수증 업로드') + `
    <label class="f"><span><b>1. 영수증 파일</b> (사진·PDF, 여러 개 가능)</span><input type="file" name="files" multiple accept="image/*,application/pdf"></label>
    <h3 style="margin-top:14px">2. 이 영수증에 해당하는 지출 건 선택 (여러 건 가능)</h3>
    <div class="row" style="margin-bottom:8px"><label class="f"><span>월</span><input type="month" name="fm" value="${fm}"></label>
    <label class="f"><span>분류</span><select name="fc"><option value="">전체</option>${cats().map(c => `<option value="${c.id}">${h(c.name)}</option>`).join('')}</select></label><div class="grow"></div><span class="sub" data-cnt></span></div>
    <div data-rows></div>
    <div class="mft"><button class="btn" data-close>취소</button><button class="btn pri" data-ok>첨부</button></div>`, {
    wide: true, mount: (box) => {
      const draw = () => { $('[data-rows]', box).innerHTML = rowsHTML(); $('[data-cnt]', box).textContent = `선택 ${chosen.size}건`; $$('[data-ch]', box).forEach(c => c.onchange = () => { c.checked ? chosen.add(c.dataset.ch) : chosen.delete(c.dataset.ch); draw(); }); };
      draw();
      $('[name=fm]', box).onchange = (e) => { fm = e.target.value; draw(); };
      $('[name=fc]', box).onchange = (e) => { fc = e.target.value; draw(); };
      $('[data-ok]', box).onclick = async () => {
        const files = [...$('[name=files]', box).files];
        if (!files.length) return toast('파일을 고르세요');
        if (!chosen.size) return toast('지출 건을 하나 이상 고르세요');
        const btn = $('[data-ok]', box); btn.disabled = true; btn.textContent = '저장 중…';
        for (const f of files) {
          const blob = await compressImage(f);
          const r = { id: uid(), type: 'receipt', name: f.name, mime: blob.type || f.type, size: blob.size, expenseIds: [...chosen] };
          await putBlob(r.id, blob); await save(r);
        }
        closeModal(); toast(`영수증 ${files.length}개를 ${chosen.size}건에 연결했어요`); S.sel.clear(); render();
      };
    }
  });
}
async function blobURL(rid) { const b = await getBlob(rid); return b ? URL.createObjectURL(b) : null; }
async function showReceiptsOf(expId) {
  const rs = receiptMap().get(expId) || []; if (!rs.length) return;
  const box = openModal(mhd('영수증') + `<div class="gallery" data-g></div>`, { wide: true });
  await fillGallery($('[data-g]', box), rs, null);
}
async function viewReceipt(r) {
  const url = await blobURL(r.id); if (!url) return toast('이 기기에 파일이 없어요. 동기화를 먼저 해 주세요.');
  if (r.mime === 'application/pdf') { window.open(url, '_blank'); return; }
  openModal(mhd(h(r.name)) + `<div style="text-align:center"><img src="${url}" style="max-width:100%"></div>`, { wide: true });
}
function receiptCaption(r, scopeIds) {
  const ids = scopeIds ? r.expenseIds.filter(id => scopeIds.includes(id)) : r.expenseIds;
  return ids.map(get).filter(Boolean).map(e => `${fmtDate(e.date)} ${merchName(e)} ${won(e.amount)}`).join(' / ');
}
async function fillGallery(el, rs, bill) {
  const ink = localStorage.getItem('gg_ink') !== '0';
  el.innerHTML = '';
  for (const r of rs) {
    const url = await blobURL(r.id);
    const d = document.createElement('div'); d.className = 'gitem';
    d.innerHTML = `<div class="thumb ${ink ? 'ink' : ''}">${!url ? '<span class="muted small">기기에 없음<br>(동기화 필요)</span>' : r.mime === 'application/pdf' ? '<span class="pdficon">PDF</span>' : `<img src="${url}">`}</div>
      <div class="cap">${h(receiptCaption(r, bill ? bill.expenseIds : null))}${bill ? `<div class="muted">${h(bill.title)}</div>` : ''}</div>
      <div class="act"><button class="btn sm" data-p>🖨 인쇄</button><button class="btn sm" data-sh>📤</button><button class="btn sm" data-v>크게 보기</button><button class="btn sm danger" data-d>삭제</button></div>`;
    $('.thumb', d).onclick = () => viewReceipt(r); $('[data-v]', d).onclick = () => viewReceipt(r);
    $('[data-p]', d).onclick = () => printReceipts([r], bill);
    $('[data-sh]', d).onclick = () => shareReceipts([r]);
    $('[data-d]', d).onclick = async () => { if (!confirmBox('이 영수증 파일을 삭제할까요? 연결된 모든 지출 건에서 빠집니다.')) return; await remove(r.id); await delBlob(r.id); d.remove(); toast('영수증 삭제됨'); };
    el.appendChild(d);
  }
}

/* ---------- 공유 (폰: 카톡 등으로 바로, PC: 파일 저장) ---------- */
const _scripts = {};
function loadScript(src) { return _scripts[src] || (_scripts[src] = new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = () => res(); s.onerror = () => { delete _scripts[src]; rej(new Error(src + '를 불러오지 못했어요')); }; document.head.appendChild(s); })); }
/* PC: 처음 한 번 고른 폴더(기본 위치: 문서)에 바로 저장. 폴더 권한은 이 기기 브라우저에만 저장돼요 */
const IS_PC = matchMedia('(pointer:fine)').matches && !('ontouchstart' in window);
const CAN_DIR = 'showDirectoryPicker' in window;
async function getSaveDir(forcePick) {
  let dir = forcePick ? null : await getBlob('__savedir').catch(() => null);
  if (dir) {
    let p = await dir.queryPermission({ mode: 'readwrite' });
    if (p !== 'granted') p = await dir.requestPermission({ mode: 'readwrite' }).catch(() => 'denied');
    if (p === 'granted') return dir;
  }
  dir = await window.showDirectoryPicker({ id: 'jeongsan-save', startIn: 'documents', mode: 'readwrite' });   // 사용자가 취소하면 오류
  await putBlob('__savedir', dir); return dir;
}
async function saveToFolder(files) {
  const dir = await getSaveDir();
  const names = [];
  for (const f of files) {
    const dot = f.name.lastIndexOf('.'); const base = dot > 0 ? f.name.slice(0, dot) : f.name, ext = dot > 0 ? f.name.slice(dot) : '';
    let name = f.name, n = 2;
    while (true) { try { await dir.getFileHandle(name); name = `${base} (${n++})${ext}`; } catch { break; } }   // 같은 이름이 있으면 (2), (3)…
    const fh = await dir.getFileHandle(name, { create: true }); const w = await fh.createWritable(); await w.write(f); await w.close(); names.push(name);
  }
  toast(`"${dir.name}" 폴더에 저장: ${names.join(', ')}`);
}
async function shareFiles(files, title) {
  if (IS_PC) {
    if (CAN_DIR) { try { await saveToFolder(files); return; } catch (e) { if (e.name === 'AbortError') return; toast('폴더에 저장하지 못해서 다운로드 폴더로 받았어요'); } }
    files.forEach(f => download(f.name, f)); if (!CAN_DIR) toast('다운로드 폴더에 저장했어요 (폴더 지정 저장은 크롬·엣지에서 돼요)'); return;
  }
  if (navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files, title }); return; }
    catch (e) {
      if (e.name === 'AbortError') return;
      if (e.name === 'NotAllowedError') { openModal(mhd('공유 준비 완료') + `<p>아래 버튼을 눌러 공유하세요.</p><div class="mft"><button class="btn pri" data-go>📤 공유하기</button></div>`, { mount: (box) => { $('[data-go]', box).onclick = async () => { closeModal(); try { await navigator.share({ files, title }); } catch (_) { } }; } }); return; }
    }
  }
  files.forEach(f => download(f.name, f)); toast('파일로 저장했어요');
}
const safeName = (t) => String(t).replace(/[^\p{L}\p{N} _.-]/gu, '').trim() || '청구서';
/* 청구서 이미지: A4 한 장(794×1123, 96dpi 기준) 크기로 페이지를 나눔. 길면 2장, 3장…
   행 중간에서 잘리지 않게 행 경계에서 나누고, 다음 장 위에는 표 제목줄을 다시 붙이고, 아래에 쪽 번호 */
async function billPageCanvases(b) {
  await loadScript('html2canvas.min.js');
  const PW = 794, PH = 1123, M = 45, K = 2;   // 여백 12mm
  const wrap = document.createElement('div'); wrap.style.cssText = `position:fixed;left:-10000px;top:0;width:${PW}px;background:#fff`;
  wrap.innerHTML = billPaperHTML(b, { doc: true }); document.body.appendChild(wrap);
  try {
    const paper = wrap.firstElementChild; paper.style.padding = `${M}px`;
    const full = await html2canvas(paper, { scale: K, backgroundColor: '#ffffff' });
    const top0 = paper.getBoundingClientRect().top, rel = (el) => { const r = el.getBoundingClientRect(); return { t: r.top - top0, b: r.bottom - top0 }; };
    const th = rel($('thead', paper)), thH = th.b - th.t, end = paper.getBoundingClientRect().height - M;
    const main = $('table', paper), rel_b = rel(main).b;   // 내역표는 줄 단위로, 그 아래(소계표·합계·계좌)는 덩어리째로 나눔
    const cuts = [...$$('tbody tr', main), ...[...paper.children].filter(el => el !== main && rel(el).t >= th.b)].map(el => rel(el).b).concat(end).sort((a, c) => a - c);
    const pages = []; let start = 0;
    while (start < end - 1) {
      const first = !pages.length, avail = first ? PH - M : PH - M - M - thH;   // 첫 장은 위 여백 포함해서 0부터
      const lim = start + avail; let cut = cuts.filter(c => c > start + 1 && c <= lim).pop();
      if (cut == null) cut = Math.min(lim, end);
      pages.push([start, cut]); start = cut;
    }
    return pages.map(([a, c], n) => {
      const cv = document.createElement('canvas'); cv.width = PW * K; cv.height = PH * K;
      const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
      let y = 0;
      if (n > 0) y = M;
      if (n > 0 && a < rel_b - 2) { g.drawImage(full, 0, th.t * K, PW * K, thH * K, 0, y * K, PW * K, thH * K); y += thH; }
      g.drawImage(full, 0, a * K, PW * K, (c - a) * K, 0, y * K, PW * K, (c - a) * K);
      if (pages.length > 1) { g.fillStyle = '#667085'; g.font = `${Math.round(13.33 * K)}px sans-serif`; g.textAlign = 'center'; g.fillText(`${n + 1} / ${pages.length}`, PW * K / 2, (PH - M / 2) * K); }
      return cv;
    });
  } finally { wrap.remove(); }
}
async function shareBill(b) {
  if (IS_PC && CAN_DIR) { try { await getSaveDir(); } catch (e) { if (e.name === 'AbortError') return; } }
  toast('이미지 만드는 중…');
  const cvs = await billPageCanvases(b);
  const files = [];
  for (let n = 0; n < cvs.length; n++) { const blob = await new Promise(r => cvs[n].toBlob(r, 'image/png')); files.push(new File([blob], `청구서_${safeName(b.title)}${cvs.length > 1 ? `_${n + 1}` : ''}.png`, { type: 'image/png' })); }
  await shareFiles(files, b.title);
}
async function shareReceipts(rs) {
  if (IS_PC && CAN_DIR) { try { await getSaveDir(); } catch (e) { if (e.name === 'AbortError') return; } }
  const files = []; for (const r of rs) { const b = await getBlob(r.id); if (b) files.push(new File([b], r.name || ('영수증_' + r.id.slice(0, 6)), { type: r.mime || b.type })); }
  if (!files.length) return toast('이 기기에 영수증 파일이 없어요. 동기화를 먼저 해 주세요.');
  await shareFiles(files, '영수증');
}

/* ---------- 인쇄 ---------- */
function doPrint(html) {
  const pa = $('#print-area'); pa.innerHTML = html;
  const imgs = $$('img', pa);
  Promise.all(imgs.map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; }))).then(() => {
    setTimeout(() => { window.print(); }, 50);
  });
}
window.addEventListener('afterprint', () => { const pa = $('#print-area'); if (pa) pa.innerHTML = ''; });
/* 잉크 절약: 흑백 + 배경 날리기 */
function inkCanvas(img, sx, sy, sw, sh, ink) {
  const maxW = 1400; const k = Math.min(1, maxW / sw);
  const c = document.createElement('canvas'); c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  if (ink) {
    const d = g.getImageData(0, 0, c.width, c.height); const p = d.data;
    for (let i = 0; i < p.length; i += 4) { let v = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]; v = (v - 70) * 255 / (190 - 70); v = v < 0 ? 0 : v > 255 ? 255 : v; p[i] = p[i + 1] = p[i + 2] = v; }
    g.putImageData(d, 0, 0);
  }
  return c.toDataURL(ink ? 'image/png' : 'image/jpeg', 0.9);
}
async function printReceipts(rs, bill) {
  const ink = localStorage.getItem('gg_ink') !== '0';
  const PAGE_H = 255; // mm, 캡션 여유 포함
  let html = ''; const pdfs = [];
  for (const r of rs) {
    if (r.mime === 'application/pdf') { pdfs.push(r); continue; }
    const b = await getBlob(r.id); if (!b) continue;
    const img = await createImageBitmap(b).catch(() => null); if (!img) continue;
    const ratio = img.height / img.width;
    let wmm = ratio >= 1.3 ? 76 : 180;       // 세로로 긴 종이 영수증은 실물 폭(약 76mm), 넓은 캡처는 180mm
    let hmm = wmm * ratio;
    const cap = `<div class="rcap">${h(receiptCaption(r, bill ? bill.expenseIds : null))}${bill ? ' · ' + h(bill.title) : ''}</div>`;
    if (hmm > PAGE_H && hmm * 0.9 <= PAGE_H) { const k = PAGE_H / hmm; wmm *= k; hmm = PAGE_H; }   // 90%까지만 축소
    if (hmm <= PAGE_H) {
      html += `<div class="rprint" style="width:${wmm}mm"><img src="${inkCanvas(img, 0, 0, img.width, img.height, ink)}" style="width:${wmm}mm">${cap}</div>`;
    } else {                                                                                       // 더 길면 페이지를 나눠 이어 붙이기
      const segPx = Math.floor(img.height * PAGE_H / hmm); let y = 0, n = 1; const total = Math.ceil(img.height / segPx);
      while (y < img.height) {
        const sh = Math.min(segPx, img.height - y);
        html += `<div class="rprint pb" style="width:${wmm}mm"><img src="${inkCanvas(img, 0, y, img.width, sh, ink)}" style="width:${wmm}mm"><div class="rcap">(${n}/${total}${n < total ? ', 이어짐' : ''}) ${y + sh >= img.height ? cap.replace(/<\/?div[^>]*>/g, '') : ''}</div></div>`;
        y += sh; n++;
      }
    }
  }
  if (pdfs.length) { for (const r of pdfs) { const u = await blobURL(r.id); if (u) window.open(u, '_blank'); } toast('PDF 영수증은 새 탭에서 열렸어요. 거기서 인쇄하세요.'); }
  if (html) doPrint(html);
}
function billPaperHTML(b, { doc = false } = {}) {
  const st = settings(); const c = get(b.categoryId); const rm = receiptMap();
  const useCls = usesCls(b.categoryId), CL = clsList();
  const ci = (e) => { const k = CL.indexOf(e.cls || ''); return k < 0 ? (e.cls ? CL.length : CL.length + 1) : k; };   // 목록 순서, 목록에 없는 범주, 미분류 순
  const rows = b.expenseIds.map(get).filter(Boolean).sort((x, y) => (useCls ? ci(x) - ci(y) || (x.cls || '').localeCompare(y.cls || '', 'ko') : 0) || x.date.localeCompare(y.date));
  const tot = billTotal(b), paid = billPaid(b);
  /* 교회 청구: 범주별 소계를 먼저, 최종 청구 금액을 마지막에 */
  const subs = []; if (useCls) rows.forEach(e => { const k = e.cls || '미분류'; let g = subs.find(x => x.k === k); if (!g) subs.push(g = { k, n: 0, v: 0 }); g.n++; g.v += billAmt(b, e.id); });
  return `<div class="paper${doc ? ' doc' : ''}"><h1>청 구 서</h1>
  <div class="meta"><div><b>받는 분</b> ${h(b.recipient || c?.recipient || c?.name || '')}</div><div><b>발행일</b> ${h(b.issued || '')}</div>
  <div><b>청구 건명</b> ${h(b.title)}</div><div><b>대상 기간</b> ${rows.length ? (() => { const ds = rows.map(e => e.date).sort(); return fmtDate(ds[0]) + ' ~ ' + fmtDate(ds.at(-1)); })() : '-'}</div>
  <div><b>청구인</b> ${h(st.ownerName)} ${h(st.ownerPhone)}</div></div>
  ${(() => {
    const cls = usesCls(b.categoryId);
    /* 구매처 칸: 가장 긴 이름에 맞춘 넓이(상한까지). 넘치면 띄어쓰기 자리에서 줄바꿈. 남는 자리는 구매내역 */
    const bn = (e) => get(e.merchantId)?.billName || (b.merText || {})[e.id] || merchName(e);   // 청구서에 쓸 이름 (직접 줄을 나눈 것 우선)
    const bnH = (e) => { const t = h(bn(e)).replace(/\n/g, '<br>'); return doc ? t : `<span class="brk" data-mertext="${e.id}" title="누르면 줄을 나눌 수 있어요">${t}</span>`; };
    const em = (t) => [...String(t || '')].reduce((a, c) => a + (/[\u3131-\uD79D\u4E00-\u9FFF]/.test(c) ? 1 : /[A-Z]/.test(c) ? 0.68 : 0.56), 0);
    const pct = (w) => (w * 13.33 + 16) / 704 * 100;   // 글자 폭(em) → 표 넓이 중 %
    const merW = Math.round(Math.min(cls ? 21 : 28, Math.max(9, pct(Math.max(3, ...rows.flatMap(e => bn(e).split('\n').map(em)))))));
    const amtW = Math.round(Math.max(9, pct(Math.max(2, ...rows.map(e => em(won(billAmt(b, e.id)))))) + 1));   // 금액 칸도 가장 긴 금액에 맞춤
    const fixed = cls ? 13 + 11 + amtW + 8 : 12 + amtW;
    const cols = cls
      ? [['범주', 13, e => h(e.cls || '')], ['날짜', 11, e => fmtDate(e.date)], ['구매처', merW, bnH], ['구매내역', 100 - fixed - merW, e => h(e.item)], ['금액', amtW, e => won(billAmt(b, e.id)), 'n'], ['영수증', 8, e => (rm.get(e.id) || []).length ? '첨부' : '']]
      : [['날짜', 12, e => fmtDate(e.date)], ['구매처', merW, bnH], ['구매내역', 100 - fixed - merW, e => h(e.item)], ['금액', amtW, e => won(billAmt(b, e.id)), 'n']];
    return `<table class="billtbl"><colgroup>${cols.map(c => `<col style="width:${c[1]}%">`).join('')}</colgroup><thead><tr>${cols.map(c => `<th${c[3] ? ' class="n"' : ''}>${c[0]}</th>`).join('')}</tr></thead><tbody>
  ${rows.map(e => `<tr>${cols.map(c => `<td${c[3] ? ' class="n"' : ''}>${c[2](e)}</td>`).join('')}</tr>`).join('')}
  </tbody></table>`; })()}
  ${useCls && subs.length ? (() => {   /* 범주별 소계: 위 표와 같은 넓이, 반으로 나눠 두 줄씩(왼쪽 위→아래, 이어서 오른쪽) · 최종 청구 금액은 맨 아래 한 줄 */
    const half = Math.ceil(subs.length / 2), cell = (g) => g ? `<td>${h(g.k)}</td><td class="n">${g.n}건</td><td class="n">${won(g.v)}</td>` : '<td></td><td></td><td></td>';
    const body = Array.from({ length: half }, (_, i) => `<tr>${cell(subs.at(i))}${cell(i + half < subs.length ? subs.at(i + half) : null)}</tr>`).join('');
    const hd = '<th>범주별 소계</th><th class="n">건수</th><th class="n">금액</th>';
    return `<table class="subtot"><colgroup><col style="width:22%"><col style="width:9%"><col style="width:19%"><col style="width:22%"><col style="width:9%"><col style="width:19%"></colgroup><thead><tr>${hd}${hd}</tr></thead><tbody>${body}</tbody><tfoot><tr><td colspan="4">최종 청구 금액</td><td class="n">${rows.length}건</td><td class="n">${won(tot)}</td></tr></tfoot></table>`;
  })() : `<div class="tot">합계 ${won(tot)}</div>`}
  ${paid > 0 ? `<div style="text-align:right">받은 금액 ${won(paid)} · <b>남은 금액 ${won(tot - paid)}</b></div>` : ''}
  ${b.memo ? `<p style="white-space:pre-line">${h(b.memo)}</p>` : ''}
  <div class="acct"><b>입금 계좌</b> ${h(st.bank)} ${h(st.account)} ${st.holder ? '(예금주 ' + h(st.holder) + ')' : ''}<div class="small sub" style="margin-top:4px">${h(st.billNote || '')}</div></div></div>`;
}

/* ---------- 3. 청구 ---------- */
VIEWS.bills = {
  html() {
    if (S.billId && get(S.billId)) return billDetailHTML(get(S.billId));
    const bs = bills().filter(b => S.billFilter === 'all' || (S.billFilter === 'open' ? billStatus(b)[0] !== '완료' : billStatus(b)[0] === '완료'));
    const bm = billMap();
    const unbilled = cats().filter(c => c.kind === 'bill').map(c => { const xs = list('expense').filter(e => e.categoryId === c.id && !bm.has(e.id)); return { c, n: xs.length, s: xs.reduce((a, e) => a + e.amount, 0) }; });
    const outstanding = bills().reduce((s, b) => s + Math.max(0, billTotal(b) - billPaid(b)), 0);
    return `<h1>청구</h1>
    <div class="kpis"><div class="kpi"><div class="l">받아야 할 돈 (청구서 기준)</div><div class="v bad">${won(outstanding)}</div></div>
    ${unbilled.map(u => `<div class="kpi"><div class="l">${h(u.c.name)} · 미청구 ${u.n}건</div><div class="v">${won(u.s)}</div></div>`).join('')}</div>
    <div class="panel"><div class="toolbar"><button class="btn pri" data-new="monthly">＋ 월별 청구서</button><button class="btn pri" data-new="topic">＋ 주제별 청구서</button>
    <div class="seg" style="margin-left:auto">${[['open', '진행 중'], ['done', '완료'], ['all', '전체']].map(([k, t]) => `<button data-bf="${k}" class="${S.billFilter === k ? 'on' : ''}">${t}</button>`).join('')}</div></div>
    ${bs.length ? `<div class="tablewrap"><table><thead><tr><th>발행일</th><th>건명</th><th>분류</th><th class="n">건수</th><th class="n">청구액</th><th class="n">받은 금액</th><th class="n">남은 금액</th><th>상태</th></tr></thead><tbody>
    ${bs.map(b => { const [st, cl] = billStatus(b); const t = billTotal(b), p = billPaid(b); return `<tr style="cursor:pointer" data-open="${b.id}"><td>${fmtDate(b.issued)}</td><td><b>${h(b.title)}</b> <span class="badge">${b.kind === 'topic' ? '주제별' : '월별'}</span></td><td>${h(catName(b.categoryId))}</td><td class="n">${b.expenseIds.length}</td><td class="n">${won(t)}</td><td class="n">${won(p)}</td><td class="n">${won(t - p)}</td><td><span class="badge ${cl}">${st}</span></td></tr>`; }).join('')}
    </tbody></table></div>` : '<div class="empty">청구서가 없어요</div>'}</div>`;
  },
  mount(root) {
    if (S.billId && get(S.billId)) return mountBillDetail(root, get(S.billId));
    $$('[data-new]', root).forEach(b => b.onclick = () => billDialog(b.dataset.new));
    $$('[data-bf]', root).forEach(b => b.onclick = () => { S.billFilter = b.dataset.bf; render(); });
    $$('[data-open]', root).forEach(tr => tr.onclick = () => { S.billId = tr.dataset.open; render(); });
  }
};
function billDialog(kind, { categoryId, preIds = [], bill } = {}) {
  const billCats = cats().filter(c => c.kind === 'bill');
  if (!billCats.length) return toast('청구 분류가 없어요. 설정에서 추가하세요.');
  let cat = bill?.categoryId || categoryId || billCats[0].id;
  let from = prevMonth(thisMonth()), to = prevMonth(thisMonth());
  const chosen = new Set(bill ? bill.expenseIds : preIds);
  const editing = !!bill;
  const candidates = () => {
    const bm = billMap();
    return expenses().filter(e => e.categoryId === cat && (!bm.has(e.id) || (bill && bm.get(e.id).id === bill.id)) && (kind === 'topic' || editing || (ym(e.date) >= from && ym(e.date) <= to)));
  };
  const autoTitle = () => { const c = get(cat); return kind === 'monthly' ? `${from === to ? monthLabel(from) : monthLabel(from) + '~' + monthLabel(to)} ${c?.recipient || c?.name} 청구` : ''; };
  openModal(mhd(editing ? '청구서 항목 편집' : kind === 'monthly' ? '월별 청구서 만들기' : '주제별 청구서 만들기') + `
    <div class="row">
      <label class="f"><span>분류</span><select name="cat" ${editing ? 'disabled' : ''}>${billCats.map(c => `<option value="${c.id}" ${c.id === cat ? 'selected' : ''}>${h(c.name)}</option>`).join('')}</select></label>
      ${kind === 'monthly' && !editing ? `<label class="f"><span>시작 월</span><input type="month" name="from" value="${from}"></label><label class="f"><span>끝 월</span><input type="month" name="to" value="${to}"></label>` : ''}
      <label class="f grow"><span>건명 ${kind === 'topic' ? '<span class="muted small">(예: 새생명전도축제, 교회 방송장비)</span>' : ''}</span><input name="title" value="${h(bill?.title || '')}" placeholder="${h(autoTitle())}"></label>
      ${editing ? '' : `<label class="f"><span>발행일</span><input type="date" name="issued" value="${today()}"></label>`}
    </div>
    <div class="hint">${kind === 'monthly' && !editing ? '기간 안의 <b>미청구</b> 건이 모두 담겨요. 빼고 싶은 건은 체크를 해제하세요.' : '청구서에 넣을 <b>미청구</b> 건을 골라 주세요.'}</div>
    <div data-rows></div><div class="toolbar" style="margin-top:8px"><span class="sum" data-tot></span></div>
    <div class="mft"><button class="btn" data-close>취소</button><button class="btn pri" data-ok>${editing ? '저장' : '청구서 만들기'}</button></div>`, {
    wide: true, mount: (box) => {
      const draw = (reset) => {
        const cs = candidates();
        if (reset && kind === 'monthly' && !editing) { chosen.clear(); cs.forEach(e => chosen.add(e.id)); }
        [...chosen].forEach(id => { if (!cs.find(e => e.id === id)) chosen.delete(id); });
        $('[data-rows]', box).innerHTML = cs.length ? `<div class="tablewrap" style="max-height:42vh"><table><thead><tr><th></th><th>날짜</th><th>구매처</th><th>세부사항</th><th>메모</th><th class="n">금액</th></tr></thead><tbody>${cs.map(e => `<tr class="${chosen.has(e.id) ? 'sel' : ''}"><td><input type="checkbox" data-ch="${e.id}" ${chosen.has(e.id) ? 'checked' : ''}></td><td>${fmtDate(e.date)}</td><td>${h(merchName(e))}</td><td>${h(e.item)}</td><td>${h(e.memo)}</td><td class="n">${won(e.amount)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">미청구 건이 없어요</div>';
        $('[data-tot]', box).innerHTML = `선택 ${chosen.size}건 · <b>${won([...chosen].reduce((s, id) => s + (get(id)?.amount || 0), 0))}</b>`;
        $$('[data-ch]', box).forEach(c => c.onchange = () => { c.checked ? chosen.add(c.dataset.ch) : chosen.delete(c.dataset.ch); draw(); });
        $('[name=title]', box).placeholder = autoTitle();
      };
      draw(true);
      $('[name=cat]', box).onchange = (e) => { cat = e.target.value; chosen.clear(); draw(true); };
      if ($('[name=from]', box)) { $('[name=from]', box).onchange = (e) => { from = e.target.value; if (to < from) { to = from; $('[name=to]', box).value = to; } draw(true); }; $('[name=to]', box).onchange = (e) => { to = e.target.value; draw(true); }; }
      $('[data-ok]', box).onclick = async () => {
        if (!chosen.size) return toast('지출 건을 하나 이상 고르세요');
        const title = $('[name=title]', box).value.trim() || autoTitle();
        if (!title) return toast('건명을 입력하세요');
        const snap = {}; [...chosen].forEach(id => { snap[id] = (bill && bill.snap && bill.snap[id] !== undefined) ? bill.snap[id] : (get(id)?.amount || 0); });
        if (editing) { bill.expenseIds = [...chosen]; bill.snap = snap; bill.title = title; await save(bill); closeModal(); render(); return; }
        const b = { id: uid(), type: 'bill', kind, title, categoryId: cat, recipient: get(cat)?.recipient || '', expenseIds: [...chosen], snap, issued: $('[name=issued]', box).value || today(), payments: [], memo: '' };
        await save(b); closeModal(); S.sel.clear(); S.view = 'bills'; S.billId = b.id; render(); toast('청구서를 만들었어요');
      };
    }
  });
}
function billDetailHTML(b) {
  const [st, cl] = billStatus(b); const t = billTotal(b), p = billPaid(b);
  const rcount = new Set(b.expenseIds.flatMap(id => (receiptMap().get(id) || []).map(r => r.id))).size;
  const diffs = billDiffs(b); const pays = billPayments(b);
  return `<div class="toolbar"><button class="btn" data-back>← 청구서 목록</button><h1 style="margin:0 0 0 6px">${h(b.title)}</h1><span class="badge ${cl}">${st}</span></div>
  ${diffs.length ? `<div class="hint" style="border-color:var(--warn);background:var(--warn-soft)">청구서를 만든 뒤 금액이 바뀐 건이 있어요. 청구서에는 <b>발행 당시 금액</b>이 유지되고 있어요.<br>${diffs.map(x => `${fmtDate(x.e.date)} ${h(merchName(x.e))}: 발행 당시 ${won(x.snap)} → 현재 ${won(x.e.amount)}`).join('<br>')}<div style="margin-top:6px"><button class="btn sm" data-resnap>현재 금액으로 청구서 갱신</button></div></div>` : ''}
  <div class="kpis"><div class="kpi"><div class="l">청구액</div><div class="v">${won(t)}</div></div><div class="kpi"><div class="l">받은 금액</div><div class="v good">${won(p)}</div></div><div class="kpi"><div class="l">남은 금액</div><div class="v ${t - p > 0 ? 'bad' : ''}">${won(t - p)}</div></div></div>
  <div class="panel"><div class="toolbar"><button class="btn pri" data-print>🖨 청구서 인쇄</button><button class="btn" data-sharebill>${IS_PC ? '💾 이미지로 저장' : '📤 이미지로 공유'}</button><button class="btn" data-gallery>📎 영수증 모아보기 (${rcount})</button><button class="btn" data-items>항목 추가/빼기</button><button class="btn" data-meta>받는 분·메모 수정</button><button class="btn danger" data-delbill>청구서 삭제</button></div>
  <div class="row" style="margin-bottom:12px">
    <label class="f"><span>입금일</span><input type="date" name="pdate" value="${today()}"></label><label class="f"><span>받은 금액</span><input class="amt" name="pamt" inputmode="numeric" value="${fmtInt(Math.max(0, t - p))}"></label>
    <label class="f grow"><span>메모</span><input name="pmemo" placeholder="예: 계좌이체, 현금"></label><button class="btn pri" data-pay>입금 기록</button></div>
  ${pays.length ? `<table style="margin-bottom:14px"><thead><tr><th>입금일</th><th class="n">금액</th><th>메모</th><th></th></tr></thead><tbody>${pays.map(pm => `<tr><td>${fmtDate(pm.date)}</td><td class="n">${won(pm.amount)}</td><td>${h(pm.memo)}</td><td><button class="btn sm danger" data-pdel="${pm.id}">삭제</button></td></tr>`).join('')}</tbody></table>` : '<p class="sub small">아직 입금 기록이 없어요.</p>'}
  </div>
  <div class="panel" style="overflow:auto">${billPaperHTML(b)}</div>`;
}
function mountBillDetail(root, b) {
  $('[data-back]', root).onclick = () => { S.billId = null; render(); };
  loadScript('html2canvas.min.js').catch(() => { });
  $('[data-print]', root).onclick = () => doPrint(billPaperHTML(b, { doc: true }));
  $('[data-items]', root).onclick = () => billDialog(b.kind, { bill: b });
  $$('[data-mertext]', root).forEach(x => x.onclick = () => {   // 청구서 구매처 이름: Enter로 직접 줄 나누기
    const e = get(x.dataset.mertext), m = get(e.merchantId); const cur = m?.billName || (b.merText || {})[e.id] || merchName(e);
    openModal(mhd('청구서에 쓸 구매처 이름') + `<div class="hint">줄을 나누고 싶은 곳에서 <b>Enter</b>를 치세요. 청구서에만 쓰이고 원래 이름은 그대로예요.${m ? ` 다음 청구서에서도 "${h(m.name)}"은(는) 이렇게 나와요.` : ''}</div><textarea name="bn" rows="3" style="width:100%">${h(cur)}</textarea><div class="mft"><button class="btn" data-reset style="margin-right:auto">원래 이름으로</button><button class="btn" data-close>취소</button><button class="btn pri" data-ok>저장</button></div>`, {
      mount: (box) => {
        const put = async (v) => { const t = v === merchName(e) ? '' : v; if (m) { m.billName = t; await save(m); } else { b.merText = { ...(b.merText || {}), [e.id]: t }; await save(b); } closeModal(); render(); };
        $('[data-ok]', box).onclick = () => put($('[name=bn]', box).value.split('\n').map(l => l.trim()).filter(Boolean).join('\n'));
        $('[data-reset]', box).onclick = () => put('');
      }
    });
  });
  $('[data-gallery]', root).onclick = async () => {
    const rs = [...new Map(b.expenseIds.flatMap(id => receiptMap().get(id) || []).map(r => [r.id, r])).values()];
    const ink = localStorage.getItem('gg_ink') !== '0';
    const box = openModal(mhd('영수증 모아보기 · ' + h(b.title)) + `<div class="toolbar"><label class="chip ${ink ? 'on' : ''}" data-ink>🖤 잉크 절약 (흑백·배경 지우기)</label><button class="btn" data-pall ${rs.length ? '' : 'disabled'}>전체 인쇄</button><button class="btn" data-shall ${rs.length ? '' : 'disabled'}>📤 전체 공유</button><span class="sum sub small">종이 영수증은 실물 폭(약 76mm), 넓은 캡처는 180mm로 인쇄돼요</span></div>${rs.length ? '<div class="gallery" data-g></div>' : '<div class="empty">연결된 영수증이 없어요</div>'}
      ${(() => { const rm = receiptMap(); const miss = b.expenseIds.map(get).filter(e => e && !(rm.get(e.id) || []).length); return miss.length ? `<div class="hint">영수증 없는 건 ${miss.length}개: ${miss.map(e => h(`${fmtDate(e.date)} ${merchName(e)} ${won(e.amount)}`)).join(', ')}</div>` : ''; })()}`, { wide: true });
    if (rs.length) await fillGallery($('[data-g]', box), rs, b);
    $('[data-ink]', box).onclick = async () => { const on = localStorage.getItem('gg_ink') === '0'; localStorage.setItem('gg_ink', on ? '1' : '0'); $('[data-ink]', box).classList.toggle('on', on); if (rs.length) await fillGallery($('[data-g]', box), rs, b); };
    const pall = $('[data-pall]', box); if (pall) pall.onclick = () => printReceipts(rs, b);
    const shall = $('[data-shall]', box); if (shall) shall.onclick = () => shareReceipts(rs);
  };
  $('[data-meta]', root).onclick = () => {
    openModal(mhd('받는 분·메모') + `<label class="f"><span>건명</span><input name="t" value="${h(b.title)}"></label><label class="f" style="margin-top:8px"><span>받는 분</span><input name="r" value="${h(b.recipient || '')}"></label><label class="f" style="margin-top:8px"><span>발행일</span><input type="date" name="i" value="${b.issued || ''}"></label><label class="f" style="margin-top:8px"><span>청구서 메모 (인쇄됨)</span><textarea name="m">${h(b.memo || '')}</textarea></label><div class="mft"><button class="btn" data-close>취소</button><button class="btn pri" data-ok>저장</button></div>`, {
      mount: (box) => { $('[data-ok]', box).onclick = async () => { b.title = $('[name=t]', box).value.trim() || b.title; b.recipient = $('[name=r]', box).value.trim(); b.issued = $('[name=i]', box).value; b.memo = $('[name=m]', box).value; await save(b); closeModal(); render(); }; }
    });
  };
  $('[data-delbill]', root).onclick = async () => { if (!confirmBox('청구서를 삭제할까요? 담긴 지출 건들은 다시 "미청구"가 됩니다.')) return; await remove(b.id); S.billId = null; render(); };
  $('[data-pay]', root).onclick = async () => { const a = num($('[name=pamt]', root).value); if (!a) return toast('금액을 입력하세요'); await save({ id: uid(), type: 'payment', billId: b.id, date: $('[name=pdate]', root).value || today(), amount: a, memo: $('[name=pmemo]', root).value.trim() }); toast('입금 기록됨'); render(); };
  $$('[data-pdel]', root).forEach(x => x.onclick = async () => { await remove(x.dataset.pdel); render(); });
  const rs = $('[data-resnap]', root); if (rs) rs.onclick = async () => { b.snap = {}; b.expenseIds.forEach(id => { const e = get(id); if (e) b.snap[id] = e.amount; }); await save(b); toast('청구서 금액을 갱신했어요'); render(); };
  $('[data-sharebill]', root).onclick = () => shareBill(b);
}

/* ---------- 4. 카드 ---------- */
VIEWS.cards = {
  html() {
    const m = S.cardMonth; const cs = cards();
    return `<h1>카드 실적·혜택</h1>
    <div class="panel"><div class="row"><label class="f"><span>기준 월</span><input type="month" data-cm value="${m}"></label><div class="grow"></div>
    <button class="btn" data-calc>🧮 어느 카드로 결제할까?</button><button class="btn pri" data-addcard>＋ 카드 추가</button>${cs.length ? '' : '<button class="btn" data-sample>예시 카드 2장 넣기</button>'}</div>
    <div class="hint">실적은 달력 기준(1일~말일)으로 계산해요. 이번 달 혜택은 <b>전월 실적</b>으로 정해지고, 이번 달 실적은 <b>다음 달 혜택</b>을 위한 거예요. 앱을 쓰기 전 달의 실적은 [실적 직접 입력]으로 넣어 주세요.</div></div>
    ${cs.length ? `<div class="cardgrid">${cs.map(c => cardBlock(c, m)).join('')}</div>${pointCheckHTML(m)}` : '<div class="panel empty">등록된 카드가 없어요. [＋ 카드 추가]로 시작하세요.</div>'}`;
  },
  mount(root) {
    $('[data-cm]', root).onchange = (e) => { S.cardMonth = e.target.value || thisMonth(); render(); };
    $('[data-addcard]', root).onclick = () => cardEditor();
    $('[data-calc]', root).onclick = () => calcDialog();
    const sm = $('[data-sample]', root); if (sm) sm.onclick = addSampleCards;
    $$('[data-cedit]', root).forEach(b => b.onclick = () => cardEditor(get(b.dataset.cedit)));
    $$('[data-adj]', root).forEach(b => b.onclick = () => adjustDialog(get(b.dataset.adj)));
    $$('[data-adjdel]', root).forEach(b => b.onclick = async () => { await remove(b.dataset.adjdel); render(); });
    $$('[data-actual]', root).forEach(inp => inp.onchange = async () => {
      const [cid, mo] = inp.dataset.actual.split('|'); const id = `actual_${cid}_${mo}`;
      const it = S.items.get(id) || { id, type: 'actual', cardId: cid, month: mo }; it.amount = num(inp.value); it.deleted = false; await save(it); render();
    });
  }
};
function cardBlock(c, m) {
  const calc = cardMonthCalc(c, m);
  const used = cardExpenses(c.id, m).reduce((s, e) => s + e.amount, 0);
  const condRows = (c.conds || []).map(cd => {
    const prev = perf(c, prevMonth(m), cd.scope), cur = perf(c, m, cd.scope), goal = num(cd.amount);
    const pct = goal ? Math.min(100, cur / goal * 100) : 100; const ok = cur >= goal;
    return `<div class="rule"><div style="display:flex;justify-content:space-between"><b>${h(cd.name || '실적 조건')}</b><span class="small">${{ all: '전체', domestic: '국내', overseas: '해외' }[cd.scope]} ${won(goal)}</span></div>
      <div class="small">이번 달 혜택(전월 ${won(prev)}): ${prev >= goal ? '<span class="badge good">충족</span>' : '<span class="badge bad">미충족 → 이번 달 혜택 없음</span>'}</div>
      <div class="bar ${ok ? 'done' : ''}"><i style="width:${pct}%"></i></div>
      <div class="small">다음 달 혜택용: ${won(cur)} / ${won(goal)} ${ok ? '<span class="good">✓ 달성</span>' : `→ <b class="warnc">${won(goal - cur)} 더</b>`}</div></div>`;
  }).join('');
  const ruleRows = (c.rules || []).map(r => {
    const elig = calc.rules.includes(r); const u = calc.state.used[r.id] || 0;
    return `<div class="rule"><div style="display:flex;justify-content:space-between;gap:8px"><b>${h(r.name || '혜택')}</b><span>${elig ? won(u) : '<span class="badge bad">조건 미충족</span>'}</span></div>
      <div class="small sub">${h(ruleDesc(c, r))}</div>${elig ? `<div class="small">${remainText(r, u)}</div>` : ''}</div>`;
  }).join('');
  const adjs = list('adjust').filter(a => a.cardId === c.id && (a.month === m || a.month === prevMonth(m))).sort((a, b) => a.month.localeCompare(b.month));
  const actual = S.items.get(`actual_${c.id}_${m}`);
  return `<div class="ccard"><div class="hd"><div><div class="nm">${h(cardLabel(c))}</div><div class="small sub">${num(c.limit) ? ` · 한도 ${won(c.limit)}` : ''}</div></div><button class="btn sm" data-cedit="${c.id}">편집</button></div>
    <div class="small">${monthLabel(m)} 사용 <b>${won(used)}</b>${num(c.limit) ? ` <span class="muted">(한도의 ${Math.round(used / num(c.limit) * 100)}%)</span>` : ''}</div>
    ${(() => { const by = {}; cardExpenses(c.id, m).forEach(e => { const k = e.method || '일반'; by[k] = (by[k] || 0) + e.amount; }); const ks = Object.keys(by).sort((a, b) => methods().indexOf(a) - methods().indexOf(b)); return ks.length ? `<div class="small" style="margin:4px 0">${ks.map(k => `<span class="badge ${k === '일반' ? '' : 'acc'}" style="margin:2px 4px 2px 0">${h(k)} ${won(by[k])}</span>`).join('')}</div>` : ''; })()}
    ${(() => { const b = cardBill(c, m); return `<div class="small">💸 <b>${fmtDate(payDateOf(c, m))}</b> 결제 예정 <b>${won(b.total)}</b>${b.inst ? ` <span class="muted">(할부 ${won(b.inst)} 포함${b.intr ? `, 이자 ${won(b.intr)}` : ''})</span>` : ''}</div>`; })()}
    ${condRows || '<div class="rule small muted">실적 조건 없음</div>'}
    ${ruleRows || '<div class="rule small muted">혜택 규칙 없음</div>'}
    <div class="rule" style="display:flex;justify-content:space-between;align-items:center;gap:8px"><span>예상 혜택 합계 <b>${won(calc.state.total)}</b>${num(c.totalCap) ? ` <span class="small muted">(통합한도 ${won(c.totalCap)})</span>` : ''}</span>
      <label class="small" style="display:flex;gap:4px;align-items:center">실제 적립 <input class="amt" style="width:100px;padding:4px 6px" data-actual="${c.id}|${m}" value="${fmtInt(actual && !actual.deleted ? actual.amount : 0)}"></label></div>
    <div class="rule small"><div style="display:flex;justify-content:space-between"><span class="sub">실적 직접 입력 (전월·이번 달)</span><button class="btn sm" data-adj="${c.id}">＋ 추가</button></div>
      ${adjs.map(a => `<div>${monthLabel(a.month)} · ${{ all: '전체', domestic: '국내', overseas: '해외' }[a.scope]} ${won(a.amount)} ${h(a.memo || '')} <button class="btn link sm" data-adjdel="${a.id}">삭제</button></div>`).join('')}</div>
  </div>`;
}
function pointCheckHTML(endM) {
  const months = Array.from({ length: 6 }, (_, i) => addMonth(endM, -i));
  const rows = [];
  months.forEach(m => cards().forEach(c => {
    const calc = cardMonthCalc(c, m); const exp = calc.state.total; const a = S.items.get(`actual_${c.id}_${m}`); const act = a && !a.deleted ? num(a.amount) : null;
    if (!exp && !act) return;
    const diff = act === null ? null : act - exp; const bad = diff !== null && Math.abs(diff) > Math.max(500, exp * 0.05);
    const parts = (c.rules || []).filter(r => calc.state.used[r.id]).map(r => `${h(r.name || '혜택')} ${won(calc.state.used[r.id])}`).join(' · ');
    rows.push(`<tr><td>${monthLabel(m).slice(2)}</td><td>${h(cardLabel(c))}</td><td class="n">${won(exp)}</td><td class="n">${act === null ? '<span class="muted">미입력</span>' : won(act)}</td><td class="n ${bad ? 'bad' : diff === null ? '' : 'good'}"><b>${diff === null ? '' : (diff > 0 ? '+' : '') + won(diff)}</b>${bad ? ' ⚠️' : ''}</td><td class="small sub">${parts || '-'}</td></tr>`);
  }));
  return `<div class="panel" style="margin-top:16px"><h2>포인트 점검 <span class="small sub">예상 vs 실제 (최근 6개월)</span></h2>
    <div class="hint">카드사 앱에서 확인한 실제 적립액을 위 카드 칸의 [실제 적립]에 넣으면, 예상과 다른 달을 ⚠️로 표시해요. 차이가 나면 오른쪽 규칙별 예상치를 보고 어느 혜택이 안 들어왔는지 짐작할 수 있어요.</div>
    ${rows.length ? `<div class="tablewrap"><table><thead><tr><th>월</th><th>카드</th><th class="n">예상</th><th class="n">실제</th><th class="n">차이</th><th>규칙별 예상</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>` : '<div class="empty">아직 데이터가 없어요</div>'}</div>`;
}
function adjustDialog(c) {
  openModal(mhd(`실적 직접 입력 · ${h(cardLabel(c))}`) + `<div class="hint">앱 사용 전 달의 실적이나, 앱에 입력하지 않은 사용액을 더해요. 여러 줄 입력할 수 있어요. 빼야 하면 음수(-)로 넣으세요.</div>
    <div class="row"><label class="f"><span>월</span><input type="month" name="m" value="${prevMonth(S.cardMonth)}"></label><label class="f"><span>범위</span><select name="s"><option value="all">전체</option><option value="domestic">국내</option><option value="overseas">해외</option></select></label>
    <label class="f"><span>금액</span><input class="amt" name="a" inputmode="numeric"></label><label class="f grow"><span>메모</span><input name="memo" placeholder="예: 11월 카드사 앱 실적"></label></div>
    <div class="mft"><button class="btn" data-close>취소</button><button class="btn pri" data-ok>추가</button></div>`, {
    mount: (box) => { bindAmount(box); $('[data-ok]', box).onclick = async () => { const a = num($('[name=a]', box).value); if (!a) return toast('금액을 입력하세요'); await save({ id: uid(), type: 'adjust', cardId: c.id, month: $('[name=m]', box).value, scope: $('[name=s]', box).value, amount: a, memo: $('[name=memo]', box).value }); closeModal(); render(); }; }
  });
}
function cardEditor(card) {
  const d = card ? JSON.parse(JSON.stringify(card)) : { id: uid(), type: 'card', name: '', issuer: '', limit: 0, giftPerf: false, giftReward: false, totalCap: 0, order: cards().length, conds: [], rules: [], payDay: 14, instPerf: 'full', instReward: true };
  if (d.instReward === undefined) d.instReward = true; if (!d.instPerf) d.instPerf = 'full';
  const inds = settings().industries;
  const body = () => `
    <div class="row"><label class="f" style="max-width:160px"><span>카드사</span><input data-k="issuer" value="${h(d.issuer)}" placeholder="예: 우리"></label><label class="f grow"><span>카드명</span><input data-k="name" value="${h(d.name)}" placeholder="예: 디어쇼퍼"></label><div class="small sub" style="padding-bottom:10px">표시: <b data-lbl>${h(cardLabel(d)) || '-'}</b></div>
    <label class="f"><span>한도</span><input class="amt" data-k="limit" data-num value="${fmtInt(d.limit)}"></label><label class="f"><span>월 통합 혜택 한도 <span class="muted small">(없으면 0)</span></span><input class="amt" data-k="totalCap" data-num value="${fmtInt(d.totalCap)}"></label></div>
    <div class="row" style="margin-top:8px"><label class="f" style="max-width:120px"><span>결제일 (매월)</span><input data-k="payDay" data-num inputmode="numeric" value="${num(d.payDay) || 14}"></label>
      <label class="f"><span>기본 결제 방법</span><select data-k="defaultMethod">${methods().map(m => `<option value="${h(m)}" ${m === (d.defaultMethod || '일반') ? 'selected' : ''}>${m === '일반' ? '선택 안 함 (일반 결제)' : h(m)}</option>`).join('')}</select></label>
      <label class="f"><span>할부 실적 인정</span><select data-k="instPerf"><option value="full" ${d.instPerf !== 'split' ? 'selected' : ''}>결제한 달에 전액</option><option value="split" ${d.instPerf === 'split' ? 'selected' : ''}>매달 나눠서</option></select></label>
      <label class="chip ${d.instReward ? 'on' : ''}" data-tog="instReward">할부 결제도 적립/할인</label><span class="small sub">이용 기간은 매월 1일~말일 기준</span></div>
    <div class="row" style="margin-top:8px"><label class="chip ${d.giftPerf ? 'on' : ''}" data-tog="giftPerf">상품권 결제도 실적 인정</label><label class="chip ${d.giftReward ? 'on' : ''}" data-tog="giftReward">상품권 결제도 적립/할인</label>
      <span class="small sub">상테크 분류나 업종 "상품권" 결제에 적용돼요</span></div>
    <h3 style="margin-top:16px">실적 조건 <button class="btn sm" data-addcond>＋ 조건 추가</button></h3>
    ${d.conds.map((c, i) => `<div class="row ruleedit"><label class="f grow"><span>조건 이름</span><input data-c="${i}" data-ck="name" value="${h(c.name)}" placeholder="예: 전월 30만"></label>
      <label class="f"><span>범위</span><select data-c="${i}" data-ck="scope">${[['all', '전체'], ['domestic', '국내'], ['overseas', '해외']].map(([k, t]) => `<option value="${k}" ${c.scope === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="f"><span>전월 실적 금액</span><input class="amt" data-c="${i}" data-ck="amount" value="${fmtInt(c.amount)}"></label><button class="btn sm danger" data-delcond="${i}">삭제</button></div>`).join('') || '<p class="small muted">없음</p>'}
    <h3 style="margin-top:16px">혜택 규칙 <button class="btn sm" data-addrule>＋ 규칙 추가</button></h3>
    ${d.rules.map((r, i) => {
      const opts = r.targetKind === 'method' ? methods().map(x => [x, x]) : r.targetKind === 'industry' ? inds.map(x => [x, x]) : r.targetKind === 'merchant' ? list('merchant').map(x => [x.id, x.name]) : [];
      return `<div class="ruleedit"><div class="row">
      <label class="f grow"><span>규칙 이름</span><input data-r="${i}" data-rk="name" value="${h(r.name)}" placeholder="예: 간편결제 추가적립"></label>
      <label class="f"><span>대상</span><select data-r="${i}" data-rk="targetKind">${[['all', '전체 결제'], ['method', '결제방식'], ['industry', '업종'], ['merchant', '특정 구매처']].map(([k, t]) => `<option value="${k}" ${r.targetKind === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="f"><span>혜택</span><select data-r="${i}" data-rk="benefitType">${[['pointPct', '% 적립'], ['discountPct', '% 할인'], ['fixed', '정액 할인(원)']].map(([k, t]) => `<option value="${k}" ${r.benefitType === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="f" style="max-width:110px"><span>${r.benefitType === 'fixed' ? '금액' : '%'}</span><input data-r="${i}" data-rk="value" value="${h(r.value)}" inputmode="decimal"></label></div>
      ${opts.length ? `<div class="chips" style="margin-top:8px">${opts.map(([v, t]) => `<span class="chip ${(r.targetValues || []).includes(v) ? 'on' : ''}" data-tv="${i}" data-v="${h(v)}">${h(t)}</span>`).join('')}</div>` : ''}
      <div class="row" style="margin-top:8px">
      <label class="f"><span>필요 실적 조건</span><select data-r="${i}" data-rk="requireCond"><option value="">없음</option>${d.conds.map(c => `<option value="${c.id}" ${r.requireCond === c.id ? 'selected' : ''}>${h(c.name || won(c.amount))}</option>`).join('')}</select></label>
      <label class="f"><span>건당 최소 결제액</span><input class="amt" data-r="${i}" data-rk="minPerTx" value="${fmtInt(r.minPerTx)}"></label>
      <label class="f"><span>월 혜택 한도(원) <span class="muted small">0=없음</span></span><input class="amt" data-r="${i}" data-rk="cap" value="${fmtInt(r.cap)}"></label>
      <label class="chip ${r.stack !== false ? 'on' : ''}" data-stack="${i}">다른 혜택과 중복 적용</label>
      <button class="btn sm danger" data-delrule="${i}">삭제</button></div></div>`;
    }).join('') || '<p class="small muted">없음</p>'}
    <div class="hint">예) 기본 0.8% 적립 → 대상 "전체", 0.8 · 간편결제 3% 추가 → 대상 "결제방식"에서 네이버페이·카카오페이·페이코 선택, 3, 중복 적용 켜기 → 합쳐서 3.8%로 계산돼요.</div>`;
  const box = openModal(mhd(card ? '카드 편집' : '카드 추가') + `<div data-body></div><div class="mft">${card ? '<button class="btn danger" data-delcard style="margin-right:auto">카드 삭제</button>' : ''}<button class="btn" data-close>취소</button><button class="btn pri" data-ok>저장</button></div>`, { wide: true });
  const sync = () => {
    $$('[data-k]', box).forEach(el => d[el.dataset.k] = el.dataset.num !== undefined ? num(el.value) : el.value);
    $$('[data-ck]', box).forEach(el => { const c = d.conds[+el.dataset.c]; c[el.dataset.ck] = el.dataset.ck === 'amount' ? num(el.value) : el.value; });
    $$('[data-rk]', box).forEach(el => { const r = d.rules[+el.dataset.r]; const k = el.dataset.rk; r[k] = ['minPerTx', 'cap'].includes(k) ? num(el.value) : k === 'value' ? (parseFloat(el.value) || 0) : el.value; });
  };
  const draw = () => {
    $('[data-body]', box).innerHTML = body(); bindAmount(box);
    $$('[data-tog]', box).forEach(el => el.onclick = () => { sync(); d[el.dataset.tog] = !d[el.dataset.tog]; draw(); });
    $('[data-addcond]', box).onclick = () => { sync(); d.conds.push({ id: uid(), name: '', scope: 'all', amount: 300000 }); draw(); };
    $('[data-addrule]', box).onclick = () => { sync(); d.rules.push({ id: uid(), name: '', targetKind: 'all', targetValues: [], benefitType: 'pointPct', value: 0, requireCond: d.conds[0]?.id || '', minPerTx: 0, cap: 0, stack: true }); draw(); };
    $$('[data-delcond]', box).forEach(b => b.onclick = () => { sync(); const c = d.conds.splice(+b.dataset.delcond, 1)[0]; d.rules.forEach(r => { if (r.requireCond === c.id) r.requireCond = ''; }); draw(); });
    $$('[data-delrule]', box).forEach(b => b.onclick = () => { sync(); d.rules.splice(+b.dataset.delrule, 1); draw(); });
    $$('[data-stack]', box).forEach(b => b.onclick = () => { sync(); const r = d.rules[+b.dataset.stack]; r.stack = r.stack === false; draw(); });
    $$('[data-tv]', box).forEach(b => b.onclick = () => { sync(); const r = d.rules[+b.dataset.tv]; const v = b.dataset.v; r.targetValues = (r.targetValues || []).includes(v) ? r.targetValues.filter(x => x !== v) : [...(r.targetValues || []), v]; draw(); });
    $$('[data-rk=targetKind]', box).forEach(s => s.onchange = () => { sync(); d.rules[+s.dataset.r].targetValues = []; draw(); });
    $$('[data-rk=benefitType]', box).forEach(s => s.onchange = () => { sync(); draw(); });
  };
  draw();
  box.addEventListener('input', (ev) => { if (ev.target.matches('[data-k=issuer],[data-k=name]')) { const l = $('[data-lbl]', box); if (l) l.textContent = cardLabel({ issuer: $('[data-k=issuer]', box).value, name: $('[data-k=name]', box).value }) || '-'; } });
  $('[data-ok]', box).onclick = async () => { sync(); if (!d.name.trim()) return toast('카드명을 입력하세요'); await save(Object.assign(card || {}, d)); await migrate(); closeModal(); render(); toast('카드 저장됨'); };
  const dc = $('[data-delcard]', box); if (dc) dc.onclick = async () => { if (!confirmBox('카드를 삭제할까요? 이 카드로 입력한 지출 내역은 남아요.')) return; await remove(card.id); closeModal(); render(); };
}
async function addSampleCards() {
  const c1 = uid(), c2 = uid();
  await saveMany([
    { id: uid(), type: 'card', name: '와우리', issuer: '우리', defaultMethod: '네이버페이', payDay: 14, instPerf: 'full', instReward: true, limit: 0, giftPerf: false, giftReward: false, totalCap: 0, order: 0, conds: [{ id: c1, name: '전월 30만', scope: 'all', amount: 300000 }],
      rules: [{ id: uid(), name: '기본 적립', targetKind: 'all', targetValues: [], benefitType: 'pointPct', value: 0.8, requireCond: c1, minPerTx: 0, cap: 0, stack: true },
        { id: uid(), name: '간편결제 추가 적립', targetKind: 'method', targetValues: ['네이버페이', '카카오페이', '페이코'], benefitType: 'pointPct', value: 3, requireCond: c1, minPerTx: 0, cap: 0, stack: true }] },
    { id: uid(), type: 'card', name: '디어트레블러', issuer: '우리', payDay: 14, instPerf: 'full', instReward: true, limit: 0, giftPerf: false, giftReward: false, totalCap: 0, order: 1, conds: [{ id: c2, name: '전월 해외 30만', scope: 'overseas', amount: 300000 }],
      rules: [{ id: uid(), name: '100만 이상 단일결제 5%', targetKind: 'all', targetValues: [], benefitType: 'pointPct', value: 5, requireCond: c2, minPerTx: 1000000, cap: 100000, stack: true }] }
  ]);
  toast('예시 카드 2장을 넣었어요. 실제 조건에 맞게 [편집]으로 고쳐 주세요.'); render();
}
function calcDialog() {
  const inds = settings().industries;
  openModal(mhd('🧮 어느 카드로 결제할까?') + `
    <div class="row"><label class="f grow"><span>구매처 <span class="muted small">(고르면 업종 자동)</span></span><select name="mer"><option value="">선택 안 함</option>${merchants().map(m => `<option value="${m.id}">${h(m.name)}</option>`).join('')}</select></label>
    <label class="f grow"><span>업종</span><select name="ind">${inds.map(i => `<option>${h(i)}</option>`).join('')}</select></label>
    <label class="f"><span>결제 금액</span><input class="amt" name="amt" inputmode="numeric" value="100,000"></label>
    <label class="f"><span>정산 예정 금액 <span class="muted small">(크림·상테크면)</span></span><input class="amt" name="settle" inputmode="numeric" placeholder="입력하면 손익 계산"></label></div>
    <div class="row" style="margin-top:8px"><span class="small sub">쓸 수 있는 결제방식:</span>${methods().map(m => `<label class="chip on" data-m="${h(m)}">${h(m)}</label>`).join('')}<label class="chip" data-gift>상품권 구매</label></div>
    <div data-out style="margin-top:14px"></div>`, {
    wide: true, mount: (box) => {
      bindAmount(box);
      const mset = new Set(methods()); let gift = false;
      const run = () => {
        const amount = num($('[name=amt]', box).value); const settle = num($('[name=settle]', box).value); const merchantId = $('[name=mer]', box).value; const industry = $('[name=ind]', box).value;
        const m = thisMonth(); const res = [];
        cards().forEach(c => {
          const calc = cardMonthCalc(c, m);
          [...mset].forEach(method => {
            const st = { used: { ...calc.state.used }, total: calc.state.total };
            const r = applyTx(c, calc.rules, st, { amount, method, industry, merchantId, gift }, false);
            const notes = [];
            (c.conds || []).forEach(cd => {
              if (!condMet(c, cd, m)) notes.push(`<span class="bad">${h(cd.name || '조건')} 전월 미충족 → 이번 달 혜택 없음</span>`);
              const counts = !(gift && !c.giftPerf) && (cd.scope === 'all' || (cd.scope === 'overseas') === OVERSEAS.includes(industry));
              const cur = perf(c, m, cd.scope), goal = num(cd.amount);
              if (cur < goal && counts) notes.push(amount >= goal - cur ? `<span class="good">이 결제로 "${h(cd.name || '실적')}" 달성 → 다음 달 혜택 확보</span>` : `다음 달 실적까지 ${won(goal - cur - amount)} 남음`);
            });
            r.parts.forEach(p => { if (num(p.r.cap)) { const left = num(p.r.cap) - (calc.state.used[p.r.id] || 0); if (rawBenefit(p.r, amount) > left) notes.push(`<span class="warnc">${h(p.r.name || '혜택')} 한도 부족 (남은 ${won(left)})</span>`); } });
            if (gift && !c.giftReward) notes.push('상품권은 적립 제외');
            const evb = calcEventBonus(c.id, merchantId, industry, amount);
            evb.forEach(x => notes.unshift(`<span class="good">🎁 ${h(x.ev.name)} +${won(x.amt)}${x.ev.payoutDate ? ` (${fmtDate(x.ev.payoutDate)} 예정)` : ''}</span>`));
            res.push({ c, method, b: r.total + evb.reduce((a, x) => a + x.amt, 0), parts: r.parts, notes });
          });
        });
        // 카드마다 가장 좋은 결제방식만 남기고, 같은 혜택인 방식은 묶어서 표시
        const best = [];
        cards().forEach(c => {
          const mine = res.filter(x => x.c === c).sort((a, b) => b.b - a.b); if (!mine.length) return;
          const top = mine[0]; top.methodLabel = mine.filter(x => x.b === top.b).map(x => x.method).join(' · '); best.push(top);
        });
        best.sort((a, b) => b.b - a.b);
        $('[data-out]', box).innerHTML = best.length ? `<div class="tablewrap" style="max-height:50vh"><table><thead><tr><th>순위</th><th>카드</th><th>결제방식</th><th class="n">예상 혜택<br><span class="muted">(이벤트 포함)</span></th><th class="n">혜택률</th>${settle ? '<th class="n">예상 손익</th>' : ''}<th>참고</th></tr></thead><tbody>${best.map((x, i) => `<tr class="${i === 0 && x.b > 0 ? 'sel' : ''}"><td>${i + 1}</td><td><b>${h(cardLabel(x.c))}</b></td><td>${x.methodLabel}</td><td class="n">${won(x.b)}</td><td class="n">${amount ? (x.b / amount * 100).toFixed(2) : 0}%</td>${settle ? `<td class="n"><b class="${settle - amount + x.b >= 0 ? 'good' : 'bad'}">${won(settle - amount + x.b)}</b></td>` : ''}<td class="small">${x.parts.filter(p => p.b > 0).map(p => h(p.r.name || '혜택') + ' ' + won(p.b)).join(' + ')}${x.notes.length ? '<br>' + x.notes.join('<br>') : ''}</td></tr>`).join('')}</tbody></table></div><p class="small sub">이번 달(${monthLabel(m)}) 입력된 내역과 남은 한도를 기준으로 한 추정치예요.</p>` : '<div class="empty">등록된 카드가 없어요</div>';
      };
      $('[name=mer]', box).onchange = (e) => { const mm = get(e.target.value); if (mm) $('[name=ind]', box).value = mm.industry; run(); };
      $('[name=ind]', box).onchange = run; $('[name=amt]', box).addEventListener('input', run); $('[name=settle]', box).addEventListener('input', run);
      $$('[data-m]', box).forEach(ch => ch.onclick = () => { const m = ch.dataset.m; mset.has(m) ? mset.delete(m) : mset.add(m); ch.classList.toggle('on'); run(); });
      $('[data-gift]', box).onclick = (e) => { gift = !gift; e.target.classList.toggle('on'); run(); };
      run();
    }
  });
}

/* ---------- 이벤트 엔진 ---------- */
const REWARD_TYPES = ['카드 포인트', '네이버페이 포인트', 'KREAM 포인트', '캐시백', '기타'];
const events = () => list('event').sort((a, b) => (b.from || '').localeCompare(a.from || '') || b.createdAt - a.createdAt);
function evMatches(ev, e) {
  if (e.amount <= 0) return false;
  if (ev.from && e.date < ev.from) return false;
  if (ev.to && e.date > ev.to) return false;
  if ((ev.payIds || []).length && !ev.payIds.includes(e.payId)) return false;
  if ((ev.merchantIds || []).length && !ev.merchantIds.includes(e.merchantId)) return false;
  if ((ev.industries || []).length && !ev.industries.includes(industryOf(e))) return false;
  return true;
}
const evCandidates = (ev) => list('expense').filter(e => evMatches(ev, e)).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);
const evExpenses = (ev) => { const ex = new Set(ev.excludeIds || []); return evCandidates(ev).filter(e => !ex.has(e.id)); };
const evReceipts = (ev) => list('evrecv').filter(r => r.eventId === ev.id).sort((a, b) => a.date.localeCompare(b.date));
function evCalc(ev) {
  const xs = evExpenses(ev); const th = num(ev.threshold), rw = num(ev.reward), maxT = num(ev.maxTimes); const rm = refundMap();
  let units = [], progress = 0;
  if (ev.mode === 'cumulative') { progress = xs.reduce((s, e) => s + netAmount(e, rm), 0); if (th && progress >= th) units = [{ expenseId: null, date: ev.to || today(), amount: rw }]; }
  else { const q = xs.filter(e => netAmount(e, rm) >= th); progress = q.length; units = (maxT ? q.slice(0, maxT) : q).map(e => ({ expenseId: e.id, date: e.date, amount: rw })); }
  const expected = units.reduce((s, u) => s + u.amount, 0);
  const recs = evReceipts(ev);
  const received = recs.reduce((s, r) => s + num(r.amount), 0);
  const lastRecv = recs.map(r => r.date).sort().pop() || '';
  const t = today(); let status, cls;
  if (received > 0) { const full = received >= expected; status = full ? '지급 완료' : '일부 지급'; cls = full ? 'good' : 'warn'; }
  else if (ev.missed) { status = '미지급 처리'; cls = ''; }
  else if (units.length) { if (ev.payoutDate && t > ev.payoutDate) { status = '확인 필요'; cls = 'bad'; } else { status = '지급 대기'; cls = 'acc'; } }
  else if (!ev.to || t <= ev.to) { status = '진행 중'; cls = 'warn'; }
  else { status = '미달성'; cls = ''; }
  // 손익 배분: 받은 돈이 있으면 받은 금액을 달성 건에 나눠 붙이고, 없으면 예정 금액으로
  let alloc = units.map(u => ({ ...u, state: 'pending' }));
  if (received > 0) alloc = alloc.length ? alloc.map(u => ({ ...u, amount: u.amount * received / expected, state: 'received' })) : [{ expenseId: xs[0]?.id || null, date: ev.to || lastRecv, amount: received, state: 'received' }];
  else if (ev.missed) alloc = [];
  return { xs, units, expected, received, lastRecv, status, cls, progress, alloc, achieved: units.length > 0, missed: !!ev.missed };
}
function eventHitMessage(e) {
  const hits = [];
  events().forEach(ev => {
    if (!evMatches(ev, e) || (ev.excludeIds || []).includes(e.id)) return;
    const c = evCalc(ev);
    const hit = ev.mode === 'cumulative' ? (c.achieved && c.progress - e.amount < num(ev.threshold)) : c.units.some(u => u.expenseId === e.id);
    if (hit) hits.push(`${ev.name} +${won(ev.reward)}${ev.payoutDate ? ` (${fmtDate(ev.payoutDate)} 예정)` : ''}`);
  });
  return hits.length ? '🎁 이벤트 달성: ' + hits.join(', ') : '';
}
/* 계산기용: 지금 이 결제를 하면 받게 되는 이벤트 보상 */
function calcEventBonus(payId, merchantId, industry, amount) {
  const t = today(); const out = [];
  events().forEach(ev => {
    if (ev.missed || amount <= 0) return;
    if ((ev.from && t < ev.from) || (ev.to && t > ev.to)) return;
    if ((ev.payIds || []).length && !ev.payIds.includes(payId)) return;
    if ((ev.merchantIds || []).length && !ev.merchantIds.includes(merchantId)) return;
    if ((ev.industries || []).length && !ev.industries.includes(industry)) return;
    const c = evCalc(ev);
    if (ev.mode === 'cumulative') { if (!c.achieved && c.progress + amount >= num(ev.threshold)) out.push({ ev, amt: num(ev.reward) }); }
    else if (amount >= num(ev.threshold) && (!num(ev.maxTimes) || c.units.length < num(ev.maxTimes))) out.push({ ev, amt: num(ev.reward) });
  });
  return out;
}
/* 이벤트 보상을 지출 건별로 (테크 손익용) */
function eventAllocByExpense() {
  const m = new Map();
  events().forEach(ev => evCalc(ev).alloc.forEach(a => { if (!a.expenseId) return; const cur = m.get(a.expenseId) || { received: 0, pending: 0 }; cur[a.state === 'received' ? 'received' : 'pending'] += a.amount; m.set(a.expenseId, cur); }));
  return m;
}

/* 입력 화면: 테크 분류를 고르면 최근 목록에 건별 손익을 바로 보여 줌 */
function techRowInfo(e, rfm, alloc) {
  const pt = benefitOf(e) + list('expense').filter(x => x.refOf === e.id && x.amount < 0).reduce((a, x) => a + benefitOf(x), 0);
  const ea = alloc.get(e.id) || { received: 0, pending: 0 }; const ev = ea.received + ea.pending;
  const paid = Math.max(0, netAmount(e, rfm)); const canceled = paid <= 0; const intr = instInterest(e);
  const net = (e.cashout || canceled) ? (e.cashout || 0) - paid - (e.extraCost || 0) - intr + pt + ev : null;
  const sd = e.cashout ? settleDateOf(e) : '';
  return { pt, ea, ev, paid, canceled, net, sd, waiting: e.cashout && sd > today() };
}
function techMiniTable(rows) {
  const rfm = refundMap(); const alloc = eventAllocByExpense(); let sumNet = 0, sumPay = 0, miss = 0;
  const trs = rows.map(e => {
    const x = techRowInfo(e, rfm, alloc); sumPay += x.paid; if (x.net !== null) sumNet += x.net; else miss++;
    return `<tr data-id="${e.id}" style="${x.canceled ? 'opacity:.55' : ''}"><td>${fmtDate(e.date)}</td><td>${h(merchName(e))} <span class="muted small">${h(e.item)}</span></td><td class="hide-m">${h(payName(e.payId))}${e.method ? ` <span class="muted small">${h(e.method)}</span>` : ''}</td>
      <td class="n">${won(e.amount)}</td><td class="n">${x.canceled && !e.cashout ? '<span class="badge">취소됨</span>' : e.cashout ? won(e.cashout) + (x.waiting ? `<div class="small warnc">${fmtDate(x.sd)} 입금</div>` : '') : '<span class="badge warn">미입력</span>'}</td>
      <td class="n">${won(x.pt)}</td><td class="n hide-m">${x.ea.received ? `<span class="good">${won(x.ea.received)}</span>` : x.ea.pending ? `<span class="muted">${won(x.ea.pending)}</span>` : ''}</td>
      <td class="n ${x.net === null ? '' : x.net >= 0 ? 'good' : 'bad'}"><b>${x.net === null ? '-' : won(x.net)}</b></td>
      <td style="white-space:nowrap"><button class="btn sm" data-edit="${e.id}">수정</button> <button class="btn sm danger" data-del="${e.id}">삭제</button></td></tr>`;
  }).join('');
  return `<div class="tablewrap"><table><thead><tr><th>날짜</th><th>세부사항</th><th class="hide-m">카드</th><th class="n">결제</th><th class="n">정산</th><th class="n">포인트</th><th class="n hide-m">이벤트</th><th class="n">손익</th><th></th></tr></thead><tbody>${trs}</tbody></table></div>
    <div style="margin-top:6px;text-align:right">${rows.length}건 · 결제 ${won(sumPay)} · <b>손익 <span class="${sumNet >= 0 ? 'good' : 'bad'}">${won(sumNet)}</span></b>${miss ? ` <span class="small warnc">(정산 미입력 ${miss}건 제외)</span>` : ''}</div>`;
}

/* ---------- 테크 손익 (요약 탭용, 테크 탭과 같은 계산) ----------
   확정 = 정산이 입력된 건의 매매 손익 + 받은 이벤트 보상 / 예정 = 카드 예상 포인트 + 아직 안 받은 이벤트 보상 */
function techPnl(m) {
  const basis = S.techBasis || 'pay';
  const techIds = cats().filter(c => TECH_KINDS.includes(c.kind)).map(c => c.id); const rfm = refundMap();
  let trade = 0, pt = 0, evR = 0, evP = 0;
  list('expense').filter(e => techIds.includes(e.categoryId) && !(e.amount < 0 && e.refOf) && (!m || ym(e.date) === m)).forEach(e => {
    pt += benefitOf(e) + list('expense').filter(x => x.refOf === e.id && x.amount < 0).reduce((a, x) => a + benefitOf(x), 0);
    const paid = Math.max(0, netAmount(e, rfm));
    if (e.cashout || paid <= 0) trade += (e.cashout || 0) - paid - (e.extraCost || 0) - instInterest(e);
  });
  events().forEach(ev => {
    const c = evCalc(ev); if (!c.xs.some(e => techIds.includes(e.categoryId))) return;
    c.alloc.forEach(a => { const when = basis === 'pay' ? a.date : (a.state === 'received' ? c.lastRecv : (ev.payoutDate || a.date)); if (m && ym(when) !== m) return; if (a.state === 'received') evR += a.amount; else evP += a.amount; });
  });
  return { trade, pt, evR, evP, confirmed: trade + evR, pending: pt + evP };
}

/* ---------- 5. 테크 (상테크·크림테크) ---------- */
/* 손익 = 정산(받을 돈) − 결제 − 기타 비용 + 카드 포인트 + 이벤트 보상 */
const settleDateOf = (e) => e.settleDate || (get(e.categoryId)?.kind === 'kream' && e.cashout ? nextBizDay(e.soldDate || e.date) : (e.soldDate || e.date));
VIEWS.tech = {
  html() {
    const m = S.stMonth; const kindF = S.techKind || 'all'; const basis = S.techBasis || 'pay';
    const techIds = cats().filter(c => TECH_KINDS.includes(c.kind) && (kindF === 'all' || c.kind === kindF)).map(c => c.id);
    const all = list('expense').filter(e => techIds.includes(e.categoryId) && !(e.amount < 0 && e.refOf)).sort((a, b) => a.date.localeCompare(b.date));
    const rfm = refundMap(); const refundsOf = (id) => list('expense').filter(x => x.refOf === id && x.amount < 0);
    const rows = all.filter(e => !m || ym(e.date) === m);
    const alloc = eventAllocByExpense(); const t = today();
    // 이벤트 보상 합계 (기준: 결제한 달 / 받은 달)
    let evR = 0, evP = 0; const evLines = [];
    events().forEach(ev => {
      const c = evCalc(ev); if (!c.xs.some(e => techIds.includes(e.categoryId))) return;
      c.alloc.forEach(a => {
        const when = basis === 'pay' ? a.date : (a.state === 'received' ? c.lastRecv : (ev.payoutDate || a.date));
        if (m && ym(when) !== m) return;
        if (a.state === 'received') evR += a.amount; else evP += a.amount;
      });
      if (c.achieved || c.received) evLines.push({ ev, c });
    });
    const T = { pay: 0, settle: 0, waiting: 0, cost: 0, pt: 0, trade: 0 }; const byCard = {}; const missing = [];
    const trs = rows.map(e => {
      const kr = get(e.categoryId)?.kind === 'kream';
      const pt = benefitOf(e) + refundsOf(e.id).reduce((a, x) => a + benefitOf(x), 0);
      const ea = alloc.get(e.id) || { received: 0, pending: 0 }; const evAmt = ea.received + ea.pending;
      const paid = Math.max(0, netAmount(e, rfm)); const canceled = paid <= 0; const intr = instInterest(e);
      const card = get(e.payId); const perfOk = card?.type === 'card' && (!isGift(e) || card.giftPerf);
      const k = payName(e.payId); byCard[k] = byCard[k] || { pay: 0, perf: 0, pt: 0 }; byCard[k].pay += paid; byCard[k].pt += pt; if (perfOk) byCard[k].perf += paid;
      T.pay += paid; T.pt += pt; T.intr = (T.intr || 0) + intr;
      if (!e.cashout && !canceled) missing.push(e);
      const sd = e.cashout ? settleDateOf(e) : ''; const waiting = e.cashout && sd > t;
      if (e.cashout) { T.settle += e.cashout; T.cost += e.extraCost || 0; if (waiting) T.waiting += e.cashout; }
      if (e.cashout || canceled) T.trade += (e.cashout || 0) - paid - (e.extraCost || 0) - intr;
      const net = (e.cashout || canceled) ? (e.cashout || 0) - paid - (e.extraCost || 0) - intr + pt + evAmt : null;
      const rateTxt = e.amount ? `${+(pt / e.amount * 100).toFixed(2)}%` : '';
      return `<tr style="${canceled ? 'opacity:.55' : ''}"><td>${fmtDate(e.date)}</td><td><span class="badge ${kr ? 'acc' : ''}">${TECH_NAME[get(e.categoryId)?.kind] || '테크'}</span></td><td>${h(payName(e.payId))}</td><td>${h(merchName(e))} <span class="muted small">${h(e.item)}</span></td>
        <td class="n">${won(e.amount)}${paid !== e.amount ? `<div class="small bad">취소 ${won(paid - e.amount)}${canceled ? ' (전액)' : ''}</div>` : ''}${isInst(e) ? `<div class="small muted">${e.inst}개월${intr ? ` · 이자 ${won(intr)}` : ' 무이자'}</div>` : ''}</td>
        <td class="n">${canceled && !e.cashout ? '<span class="badge">취소됨</span>' : e.cashout ? won(e.cashout) + `<div class="small ${waiting ? 'warnc' : 'muted'}">${waiting ? fmtDate(sd) + ' 입금 예정' : (kr ? '입금됨' : '')}</div>` : '<span class="badge warn">미입력</span>'}</td>
        <td class="n">${won(pt)}<div class="small muted">${e.ptRate !== undefined && e.ptRate !== '' ? `직접 ${e.ptRate}% × ${won(e.ptBase || e.amount)}` : `자동 ${rateTxt}`}</div></td>
        <td class="n">${ea.received ? `<span class="good">${won(ea.received)}</span>` : ea.pending ? `<span class="muted">${won(ea.pending)} 예정</span>` : ''}</td>
        <td class="n ${net === null ? '' : net >= 0 ? 'good' : 'bad'}"><b>${net === null ? '-' : won(net)}</b></td><td><button class="btn sm" data-edit="${e.id}">수정</button></td></tr>`;
    }).join('');
    const total = T.trade + T.pt + evR + evP;
    return `<h1>테크 손익</h1>
    <div class="panel"><div class="row">
      <div class="seg">${[['all', '전체'], ['sangtech', '상테크'], ['kream', '크림테크'], ['etctech', '기타테크']].map(([k, t]) => `<button data-tk="${k}" class="${kindF === k ? 'on' : ''}">${t}</button>`).join('')}</div>
      <label class="f"><span>월</span><input type="month" data-sm value="${m}"></label><button class="btn" data-stall>${m ? '전체 기간' : '이번 달'}</button>
      <label class="f"><span>이벤트 보상 기준</span><select data-basis><option value="pay" ${basis === 'pay' ? 'selected' : ''}>결제한 달</option><option value="recv" ${basis === 'recv' ? 'selected' : ''}>받은(받을) 달</option></select></label></div>
    <div class="hint"><b>손익 = 정산 − 결제 (− 기타 비용 − 할부 이자) + 카드 포인트 + 이벤트</b> · 취소 건은 원래 결제에서 빼서 계산해요. · 크림 정산금은 정산 예정일(판매일 다음 영업일)에 들어오는 것으로 봐요. 카드 포인트는 카드 혜택 규칙으로 자동 계산되고, 건마다 %·대상 금액을 직접 넣으면 그 값을 써요.</div></div>
    <div class="kpis">
      <div class="kpi"><div class="l">결제</div><div class="v">${won(T.pay)}</div></div>
      <div class="kpi"><div class="l">정산</div><div class="v">${won(T.settle)}</div><div class="small sub">${T.waiting ? `이 중 <b class="warnc">${won(T.waiting)}</b> 입금 대기` : '모두 입금됨'}</div></div>
      <div class="kpi"><div class="l">카드 포인트 (예상)</div><div class="v">${won(T.pt)}</div><div class="small sub">결제액의 ${T.pay ? +(T.pt / T.pay * 100).toFixed(2) : 0}%</div></div>
      <div class="kpi"><div class="l">이벤트</div><div class="v">${won(evR + evP)}</div><div class="small sub">받음 ${won(evR)} · 예정 ${won(evP)}</div></div>
      <div class="kpi"><div class="l">손익</div><div class="v ${total >= 0 ? 'good' : 'bad'}">${won(total)}</div><div class="small sub">매매 ${won(T.trade)} + 포인트·이벤트 ${won(T.pt + evR + evP)}</div></div></div>
    ${missing.length ? `<div class="hint" style="border-color:var(--warn);background:var(--warn-soft)">정산 금액이 비어 있는 건 ${missing.length}개는 손익에서 빠졌어요: ${missing.map(e => `${fmtDate(e.date)} ${h(e.item || merchName(e))} ${won(e.amount)}`).join(', ')}</div>` : ''}
    <div class="panel"><h2>건별</h2>${rows.length ? `<div class="tablewrap"><table><thead><tr><th>날짜</th><th>종류</th><th>카드</th><th>구매처</th><th class="n">결제</th><th class="n">정산</th><th class="n">카드 포인트</th><th class="n">이벤트</th><th class="n">손익</th><th></th></tr></thead><tbody>${trs}</tbody></table></div>` : '<div class="empty">내역이 없어요</div>'}</div>
    <div class="panel"><h2>카드별</h2>${Object.keys(byCard).length ? `<table><thead><tr><th>결제수단</th><th class="n">결제</th><th class="n">실적 인정</th><th class="n">카드 포인트</th></tr></thead><tbody>${Object.entries(byCard).map(([k, v]) => `<tr><td>${h(k)}</td><td class="n">${won(v.pay)}</td><td class="n">${won(v.perf)}</td><td class="n">${won(v.pt)}</td></tr>`).join('')}</tbody></table>` : '<div class="empty">없음</div>'}</div>
    ${evLines.length ? `<div class="panel"><h2>관련 이벤트</h2><table><thead><tr><th>이벤트</th><th class="n">보상</th><th>지급</th><th>상태</th></tr></thead><tbody>${evLines.map(({ ev, c }) => `<tr><td>${h(ev.name)}</td><td class="n">${won(c.received || c.expected)}</td><td>${c.received ? fmtDate(c.lastRecv) + ' 받음' : ev.payoutDate ? fmtDate(ev.payoutDate) + ' 예정' : ''}</td><td><span class="badge ${c.cls}">${c.status}</span></td></tr>`).join('')}</tbody></table></div>` : ''}`;
  },
  mount(root) {
    $('[data-sm]', root).onchange = (e) => { S.stMonth = e.target.value; render(); };
    $('[data-stall]', root).onclick = () => { S.stMonth = S.stMonth ? '' : thisMonth(); render(); };
    $('[data-basis]', root).onchange = (e) => { S.techBasis = e.target.value; render(); };
    $$('[data-tk]', root).forEach(b => b.onclick = () => { S.techKind = b.dataset.tk; render(); });
    bindRowActions(root);
  }
};

/* ---------- 이벤트 화면 ---------- */
function evFilterDesc(ev) {
  const parts = [];
  if ((ev.payIds || []).length) parts.push(ev.payIds.map(payName).join('·'));
  if ((ev.merchantIds || []).length) parts.push(ev.merchantIds.map(id => get(id)?.name || '?').join('·'));
  if ((ev.industries || []).length) parts.push(ev.industries.join('·'));
  return parts.join(' / ') || '모든 결제';
}
function evCard(ev) {
  const c = evCalc(ev); const th = num(ev.threshold);
  const prog = ev.mode === 'cumulative'
    ? `<div class="bar ${c.achieved ? 'done' : ''}"><i style="width:${th ? Math.min(100, c.progress / th * 100) : 0}%"></i></div><div class="small">${won(c.progress)} / ${won(th)} ${c.achieved ? '<span class="good">✓ 달성</span>' : `→ <b class="warnc">${won(th - c.progress)} 더</b>`}</div>`
    : `<div class="small">조건 충족 결제 <b>${c.progress}건</b>${num(ev.maxTimes) ? ` (최대 ${ev.maxTimes}회)` : ''}</div>`;
  return `<div class="ccard"><div class="hd"><div><div class="nm">${h(ev.name)}</div><div class="small sub">${fmtDate(ev.from)} ~ ${fmtDate(ev.to)} · ${h(evFilterDesc(ev))}</div></div><span class="badge ${c.cls}">${c.status}</span></div>
    <div class="small">${ev.mode === 'cumulative' ? '기간 누적' : '한 번에'} <b>${won(th)}</b> 이상 → <b>${won(ev.reward)}</b> ${h(ev.rewardType || '')}</div>
    ${prog}
    <div class="small" style="margin-top:6px">${c.received ? `받음 <b class="good">${won(c.received)}</b> (${fmtDate(c.lastRecv)})` : c.achieved ? `받을 금액 <b>${won(c.expected)}</b>${ev.payoutDate ? ` · <b>${fmtDate(ev.payoutDate)}</b> 지급 예정` : ''}` : ev.payoutDate ? `지급 예정 ${fmtDate(ev.payoutDate)}` : ''}</div>
    ${ev.memo ? `<div class="small muted">${h(ev.memo)}</div>` : ''}
    <div class="toolbar" style="margin:10px 0 0"><button class="btn sm pri" data-evd="${ev.id}">지급 확인·상세</button><button class="btn sm" data-eve="${ev.id}">편집</button></div></div>`;
}
VIEWS.events = {
  html() {
    const all = events().map(ev => ({ ev, c: evCalc(ev) }));
    const by = (st) => all.filter(x => st.includes(x.c.status));
    const wait = by(['지급 대기']).sort((a, b) => (a.ev.payoutDate || '9').localeCompare(b.ev.payoutDate || '9'));
    const pend = all.filter(x => ['지급 대기', '확인 필요'].includes(x.c.status)).reduce((s, x) => s + x.c.expected, 0);
    const recvM = list('evrecv').filter(r => ym(r.date) === thisMonth()).reduce((a, r) => a + num(r.amount), 0);
    const sec = (t, xs, note = '') => xs.length ? `<h2 style="margin-top:6px">${t} <span class="sub small">${xs.length}건 ${note}</span></h2><div class="cardgrid" style="margin-bottom:18px">${xs.map(x => evCard(x.ev)).join('')}</div>` : '';
    const past = by(['지급 완료', '일부 지급', '미지급 처리', '미달성']);
    return `<h1>이벤트</h1>
    <div class="kpis"><div class="kpi"><div class="l">받을 예정 보상</div><div class="v" style="color:var(--accent)">${won(pend)}</div></div>
    <div class="kpi"><div class="l">확인 필요 (예정일 지남)</div><div class="v ${by(['확인 필요']).length ? 'bad' : ''}">${by(['확인 필요']).length}건</div></div>
    <div class="kpi"><div class="l">이번 달 받은 보상</div><div class="v good">${won(recvM)}</div></div></div>
    <div class="panel"><div class="toolbar" style="margin:0"><button class="btn pri" data-evnew>＋ 이벤트 등록</button><span class="sub small">크림·카드사·간편결제 이벤트, 카드 신규 발급 혜택 등. 기간·카드·구매처에 맞는 결제가 자동으로 연결돼요.</span></div></div>
    ${sec('⚠️ 확인 필요', by(['확인 필요']), '· 지급됐는지 확인하고 [지급 확인]을 눌러 주세요')}
    ${sec('진행 중', by(['진행 중']))}
    ${sec('지급 대기', wait, '· 예정일 순')}
    ${past.length ? `<details><summary class="sub" style="cursor:pointer;margin-bottom:10px">지난 이벤트 ${past.length}건</summary><div class="cardgrid">${past.map(x => evCard(x.ev)).join('')}</div></details>` : ''}
    ${all.length ? '' : '<div class="panel empty">등록된 이벤트가 없어요</div>'}`;
  },
  mount(root) {
    $('[data-evnew]', root).onclick = () => eventEditor();
    $$('[data-eve]', root).forEach(b => b.onclick = () => eventEditor(get(b.dataset.eve)));
    $$('[data-evd]', root).forEach(b => b.onclick = () => eventDetail(get(b.dataset.evd)));
  }
};
function eventEditor(ev) {
  const lastDay = (m) => { const [y, mo] = m.split('-').map(Number); return `${m}-${String(new Date(y, mo, 0).getDate()).padStart(2, '0')}`; };
  const d = ev ? JSON.parse(JSON.stringify(ev)) : { id: uid(), type: 'event', name: '', from: today(), to: lastDay(thisMonth()), mode: 'single', threshold: 0, reward: 0, rewardType: '카드 포인트', maxTimes: 1, payoutDate: '', payIds: [], merchantIds: [], industries: [], excludeIds: [], received: [], memo: '' };
  const chips = (key, opts) => `<div class="chips">${opts.map(([v, t]) => `<span class="chip ${(d[key] || []).includes(v) ? 'on' : ''}" data-chip="${key}" data-v="${h(v)}">${h(t)}</span>`).join('')}</div>`;
  const body = () => `
    <div class="row"><label class="f grow"><span>이벤트 이름</span><input data-k="name" value="${h(d.name)}" placeholder="예: 12월 KREAM × 우리카드 80만↑ 2만P"></label>
      <label class="f"><span>시작일</span><input type="date" data-k="from" value="${d.from || ''}"></label><label class="f"><span>종료일</span><input type="date" data-k="to" value="${d.to || ''}"></label></div>
    <div class="row" style="margin-top:8px">
      <label class="f"><span>조건 방식</span><select data-k="mode"><option value="single" ${d.mode !== 'cumulative' ? 'selected' : ''}>한 번에 결제 (건당)</option><option value="cumulative" ${d.mode === 'cumulative' ? 'selected' : ''}>기간 누적</option></select></label>
      <label class="f"><span>기준 금액 (이상)</span><input class="amt" data-k="threshold" data-num value="${fmtInt(d.threshold)}"></label>
      ${d.mode !== 'cumulative' ? `<label class="f" style="max-width:130px"><span>최대 횟수 <span class="muted small">0=무제한</span></span><input data-k="maxTimes" data-num inputmode="numeric" value="${d.maxTimes ?? 1}"></label>` : ''}
      <label class="f"><span>보상</span><input class="amt" data-k="reward" data-num value="${fmtInt(d.reward)}"></label>
      <label class="f"><span>보상 형태</span><select data-k="rewardType">${REWARD_TYPES.map(t => `<option ${t === d.rewardType ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
    <div class="row" style="margin-top:8px"><label class="f"><span>지급 예정일</span><input type="date" data-k="payoutDate" value="${d.payoutDate || ''}"></label>
      <span class="small sub">종료일 기준 빠른 입력:</span><button class="btn sm" data-pq="1">다음 달 말</button><button class="btn sm" data-pq="2">익익월 말</button><button class="btn sm" data-pq="1-15">다음 달 15일</button><button class="btn sm" data-pq="2-15">익익월 15일</button></div>
    <h3 style="margin-top:16px">대상 결제 <span class="muted small">(아무것도 안 고르면 전체)</span></h3>
    <div class="small sub" style="margin:6px 0 4px">결제수단</div>${chips('payIds', [...cards().map(c => [c.id, cardLabel(c)]), ...otherPays().map(p => [p.id, p.name])])}
    <div class="small sub" style="margin:10px 0 4px">구매처</div>${chips('merchantIds', merchants().map(m => [m.id, m.name]))}
    <div class="small sub" style="margin:10px 0 4px">업종 <span class="muted">(해외결제 이벤트면 해외 오프라인·온라인)</span></div>${chips('industries', settings().industries.map(i => [i, i]))}
    <label class="f" style="margin-top:12px"><span>메모</span><input data-k="memo" value="${h(d.memo || '')}" placeholder="예: 응모 필요, 이벤트 페이지 링크"></label>`;
  const box = openModal(mhd(ev ? '이벤트 편집' : '이벤트 등록') + `<div data-body></div><div class="mft">${ev ? '<button class="btn danger" data-del style="margin-right:auto">삭제</button>' : ''}<button class="btn" data-close>취소</button><button class="btn pri" data-ok>저장</button></div>`, { wide: true });
  const sync = () => $$('[data-k]', box).forEach(el => d[el.dataset.k] = el.dataset.num !== undefined ? num(el.value) : el.value);
  const draw = () => {
    $('[data-body]', box).innerHTML = body(); bindAmount(box);
    $$('[data-chip]', box).forEach(c => c.onclick = () => { sync(); const k = c.dataset.chip, v = c.dataset.v; d[k] = (d[k] || []).includes(v) ? d[k].filter(x => x !== v) : [...(d[k] || []), v]; draw(); });
    $('[data-k=mode]', box).onchange = () => { sync(); draw(); };
    $$('[data-pq]', box).forEach(b => b.onclick = () => { sync(); const [k, day] = b.dataset.pq.split('-'); const base = ym(d.to || today()); const mm = addMonth(base, +k); d.payoutDate = day ? `${mm}-${day}` : lastDay(mm); draw(); });
  };
  draw();
  $('[data-ok]', box).onclick = async () => { sync(); if (!d.name.trim()) return toast('이벤트 이름을 입력하세요'); if (!num(d.threshold) || !num(d.reward)) return toast('기준 금액과 보상을 입력하세요'); await save(Object.assign(ev || {}, d)); closeModal(); render(); toast('이벤트 저장됨'); };
  const del = $('[data-del]', box); if (del) del.onclick = async () => { if (!confirmBox('이벤트를 삭제할까요? 지출 내역은 그대로 남아요.')) return; await remove(ev.id); closeModal(); render(); };
}
function eventDetail(ev) {
  const box = openModal(mhd('🎁 ' + h(ev.name)) + `<div data-body></div>`, { wide: true });
  const draw = () => {
    const c = evCalc(ev); const ex = new Set(ev.excludeIds || []); const qual = new Set(c.units.map(u => u.expenseId));
    const cand = evCandidates(ev);
    $('[data-body]', box).innerHTML = `
      <div class="kpis"><div class="kpi"><div class="l">상태</div><div class="v"><span class="badge ${c.cls}" style="font-size:15px">${c.status}</span></div></div><div class="kpi"><div class="l">받을 금액</div><div class="v">${won(c.expected)}</div></div><div class="kpi"><div class="l">받은 금액</div><div class="v good">${won(c.received)}</div></div><div class="kpi"><div class="l">지급 예정일</div><div class="v" style="font-size:16px">${ev.payoutDate ? ev.payoutDate : '-'}</div></div></div>
      <h3>지급 확인</h3>
      <div class="row"><label class="f"><span>받은 날</span><input type="date" name="rd" value="${today()}"></label><label class="f"><span>받은 금액</span><input class="amt" name="ra" inputmode="numeric" value="${fmtInt(Math.max(0, c.expected - c.received))}"></label>
        <button class="btn pri" data-recv>지급 확인</button><button class="btn" data-miss>${ev.missed ? '미지급 처리 취소' : '안 들어옴 (미지급 처리)'}</button></div>
      ${evReceipts(ev).length ? `<table style="margin-top:8px"><tbody>${evReceipts(ev).map(r => `<tr><td>${fmtDate(r.date)}</td><td class="n">${won(r.amount)}</td><td><button class="btn sm danger" data-rdel="${r.id}">삭제</button></td></tr>`).join('')}</tbody></table>` : ''}
      <h3 style="margin-top:16px">연결된 결제 <span class="muted small">(조건에 맞는 결제가 자동으로 들어와요. 빼고 싶은 건은 [제외])</span></h3>
      ${cand.length ? `<div class="tablewrap" style="max-height:36vh"><table><thead><tr><th>날짜</th><th>결제수단</th><th>구매처</th><th class="n">금액</th><th>보상</th><th></th></tr></thead><tbody>${cand.map(e => `<tr class="${ex.has(e.id) ? '' : qual.has(e.id) ? 'sel' : ''}" style="${ex.has(e.id) ? 'opacity:.45' : ''}"><td>${fmtDate(e.date)}</td><td>${h(payName(e.payId))}</td><td>${h(merchName(e))} <span class="muted small">${h(e.item)}</span></td><td class="n">${won(e.amount)}</td><td>${ex.has(e.id) ? '제외됨' : qual.has(e.id) ? '<span class="good">✓ 대상</span>' : ev.mode === 'cumulative' ? '누적 포함' : '<span class="muted">기준 미달</span>'}</td><td><button class="btn sm" data-tg="${e.id}">${ex.has(e.id) ? '포함' : '제외'}</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">기간·조건에 맞는 결제가 아직 없어요</div>'}
      <div class="mft"><button class="btn" data-edit2>이벤트 편집</button><button class="btn pri" data-close>닫기</button></div>`;
    bindAmount(box);
    $('[data-recv]', box).onclick = async () => { const a = num($('[name=ra]', box).value); if (!a) return toast('받은 금액을 입력하세요'); await save({ id: uid(), type: 'evrecv', eventId: ev.id, date: $('[name=rd]', box).value || today(), amount: a }); if (ev.missed) { ev.missed = false; await save(ev); } toast('지급 확인됨'); draw(); render(); };
    $('[data-miss]', box).onclick = async () => { ev.missed = !ev.missed; await save(ev); draw(); render(); };
    $$('[data-rdel]', box).forEach(b => b.onclick = async () => { await remove(b.dataset.rdel); draw(); render(); });
    $$('[data-tg]', box).forEach(b => b.onclick = async () => { const id = b.dataset.tg; ev.excludeIds = ex.has(id) ? ev.excludeIds.filter(x => x !== id) : [...(ev.excludeIds || []), id]; await save(ev); draw(); render(); });
    $('[data-edit2]', box).onclick = () => { closeModal(); eventEditor(ev); };
  };
  draw();
}

/* ---------- 6. 요약 ---------- */
VIEWS.summary = {
  html() {
    const m = S.sumMonth; const ex = list('expense').filter(e => ym(e.date) === m);
    const life = cats().find(c => c.kind === 'life');
    const lifeOut = ex.filter(e => life && e.categoryId === life.id).reduce((s, e) => s + e.amount, 0);
    const inc = list('income').filter(i => ym(i.date) === m).reduce((s, i) => s + i.amount, 0);
    const byCat = cats().map(c => ({ c, s: ex.filter(e => e.categoryId === c.id).reduce((a, e) => a + e.amount, 0) })).filter(x => x.s);
    const max = Math.max(1, ...byCat.map(x => x.s));
    const outstanding = bills().reduce((s, b) => s + Math.max(0, billTotal(b) - billPaid(b)), 0);
    const bm = billMap(); const unb = list('expense').filter(e => isBillCat(e.categoryId) && !bm.has(e.id)).reduce((s, e) => s + e.amount, 0);
    const cardRows = cards().map(c => { const used = cardExpenses(c.id, m).reduce((s, e) => s + e.amount, 0); const est = cardMonthCalc(c, m).state.total; const act = S.items.get(`actual_${c.id}_${m}`); return `<tr><td>${h(cardLabel(c))}</td><td class="n">${won(used)}</td><td class="n">${won(est)}</td><td class="n">${act && !act.deleted && act.amount ? won(act.amount) : '<span class="muted">-</span>'}</td></tr>`; }).join('');
    // 12개월 추이
    const months = Array.from({ length: 6 }, (_, i) => addMonth(m, i - 5));
    const trend = months.map(mm => ({ mm, inc: list('income').filter(i => ym(i.date) === mm).reduce((s, i) => s + i.amount, 0) + techPnl(mm).confirmed, out: list('expense').filter(e => life && e.categoryId === life.id && ym(e.date) === mm).reduce((s, e) => s + e.amount, 0) }));
    const tmax = Math.max(1, ...trend.flatMap(t => [t.inc, t.out]));
    return `<h1>요약</h1>
    <div class="panel"><label class="f" style="max-width:200px"><span>월</span><input type="month" data-sum value="${m}"></label></div>
    <div class="kpis"><div class="kpi"><div class="l">내 생활 수입</div><div class="v good">${won(inc)}</div>${(() => { const pend = recurs('income').filter(r => r.active !== false && m >= (r.from || '0000-00')).map(r => [r, recurStatus(r, m)]).filter(([r, s]) => s.st === 'upcoming' || s.st === 'due'); return pend.length ? `<div class="small sub">아직 안 들어온 정기 수입 ${won(pend.reduce((a, [r]) => a + recurAmount(r), 0))} (${pend.map(([r, s]) => h(r.name) + ' ' + fmtDate(s.date)).join(', ')})</div>` : ''; })()}</div><div class="kpi"><div class="l">내 생활 지출</div><div class="v">${won(lifeOut)}</div></div>
    ${(() => { const tp = techPnl(m); const net = inc + tp.confirmed - lifeOut; return `<div class="kpi"><div class="l">테크 손익 <span class="small">(확정)</span></div><div class="v ${tp.confirmed >= 0 ? 'good' : 'bad'}">${won(tp.confirmed)}</div><div class="small sub">예정 ${tp.pending >= 0 ? '+' : ''}${won(tp.pending)} (카드 포인트·이벤트)</div></div>
    <div class="kpi"><div class="l">차액 <span class="small">(수입 + 테크 확정 − 지출)</span></div><div class="v ${net >= 0 ? 'good' : 'bad'}">${won(net)}</div><div class="small sub">예정분까지 넣으면 ${won(net + tp.pending)}</div></div>`; })()}
    <div class="kpi"><div class="l">받아야 할 돈 (청구서)</div><div class="v bad">${won(outstanding)}</div></div><div class="kpi"><div class="l">아직 청구 안 한 돈</div><div class="v warnc">${won(unb)}</div></div>
    <div class="kpi"><div class="l">받을 예정 이벤트 보상</div><div class="v acc" style="color:var(--accent)">${won(events().map(evCalc).filter(c => c.received <= 0 && c.achieved && !c.missed).reduce((a, c) => a + c.expected, 0))}</div></div></div>
    ${(() => { const cf = cashFlow(45); const o = cf.reduce((a, x) => a + (x.out || 0), 0), i = cf.filter(x => !x.pt).reduce((a, x) => a + (x.in || 0), 0); return `<div class="panel"><h2>돈 흐름 <span class="small sub">오늘부터 45일</span></h2>${cf.length ? `<div class="tablewrap"><table><thead><tr><th>날짜</th><th>내용</th><th class="n">나갈 돈</th><th class="n">들어올 돈</th></tr></thead><tbody>${cf.map(x => `<tr><td>${fmtDate(x.date)}</td><td>${h(x.label)}</td><td class="n bad">${x.out ? won(x.out) : ''}</td><td class="n good">${x.in ? won(x.in) + (x.pt ? ' <span class="muted small">P</span>' : '') : ''}</td></tr>`).join('')}<tr><td></td><td><b>합계</b> <span class="small muted">(포인트 제외)</span></td><td class="n bad"><b>${won(o)}</b></td><td class="n good"><b>${won(i)}</b></td></tr></tbody></table></div>` : '<div class="empty">예정된 출금·입금이 없어요</div>'}<p class="small sub">받을 청구금(${won(bills().reduce((s, b) => s + Math.max(0, billTotal(b) - billPaid(b)), 0))})은 날짜가 없어서 여기엔 빠져 있어요.</p></div>`; })()}
    ${(() => { if (!life) return ''; const xs = ex.filter(e => e.categoryId === life.id); const by = {}; xs.forEach(e => { const k = e.topic || '(주제 없음)'; by[k] = (by[k] || 0) + e.amount; }); const arr = Object.entries(by).sort((a, b) => b[1] - a[1]); const mx = Math.max(1, ...arr.map(x => x[1])); const prev = {}; list('expense').filter(e => e.categoryId === life.id && ym(e.date) === prevMonth(m)).forEach(e => { const k = e.topic || '(주제 없음)'; prev[k] = (prev[k] || 0) + e.amount; });
      return `<div class="panel"><h2>${monthLabel(m)} 내 생활 · 주제별</h2>${arr.length ? arr.map(([k, v]) => { const d = v - (prev[k] || 0); return `<div style="display:grid;grid-template-columns:120px 1fr 110px 90px;gap:10px;align-items:center;margin:6px 0"><span>${h(k)}</span><div class="bar" style="height:12px"><i style="width:${v / mx * 100}%;background:var(--good)"></i></div><span style="text-align:right">${won(v)}</span><span class="small ${d > 0 ? 'bad' : 'good'}" style="text-align:right">${prev[k] !== undefined || d ? (d > 0 ? '▲' : '▼') + won(Math.abs(d)) : ''}</span></div>`; }).join('') + '<p class="small sub">오른쪽은 지난달 대비</p>' : '<div class="empty">내 생활 지출 없음</div>'}</div>`; })()}
    <div class="panel"><h2>${monthLabel(m)} 분류별 지출</h2>${byCat.length ? byCat.map(x => `<div style="display:grid;grid-template-columns:120px 1fr 110px;gap:10px;align-items:center;margin:6px 0"><span>${h(x.c.name)}</span><div class="bar" style="height:12px"><i style="width:${x.s / max * 100}%"></i></div><span class="n" style="text-align:right">${won(x.s)}</span></div>`).join('') : '<div class="empty">지출 없음</div>'}</div>
    <div class="panel"><h2>내 생활 최근 6개월</h2>${trend.map(t => `<div style="display:grid;grid-template-columns:80px 1fr 110px;gap:10px;align-items:center;margin:4px 0"><span class="small">${monthLabel(t.mm).slice(2)}</span><div><div class="bar" style="height:7px"><i style="width:${t.inc / tmax * 100}%;background:var(--good)"></i></div><div class="bar" style="height:7px"><i style="width:${t.out / tmax * 100}%;background:#98a2b3"></i></div></div><span class="small" style="text-align:right">+${won(t.inc)}<br>−${won(t.out)}</span></div>`).join('')}<p class="small sub">초록: 수입 + 테크 확정 손익 · 회색: 내 생활 지출</p></div>
    <div class="panel"><h2>${monthLabel(m)} 카드별</h2>${cardRows ? `<table><thead><tr><th>카드</th><th class="n">사용액</th><th class="n">예상 혜택</th><th class="n">실제 적립</th></tr></thead><tbody>${cardRows}</tbody></table>` : '<div class="empty">카드 없음</div>'}</div>`;
  },
  mount(root) { $('[data-sum]', root).onchange = (e) => { S.sumMonth = e.target.value || thisMonth(); render(); }; }
};

/* ---------- 7. 설정 ---------- */
VIEWS.settings = {
  html() {
    const st = settings();
    return `<h1>설정 <span class="small sub" style="font-weight:400">· 앱 버전 ${APP_VERSION}</span></h1>
    <div class="panel"><h2>기본 정보 <span class="small sub">(청구서에 인쇄돼요)</span></h2>
      <div class="row"><label class="f grow"><span>내 이름</span><input data-s="ownerName" value="${h(st.ownerName)}"></label><label class="f grow"><span>연락처</span><input data-s="ownerPhone" value="${h(st.ownerPhone)}"></label></div>
      <div class="row" style="margin-top:8px"><label class="f"><span>은행</span><input data-s="bank" value="${h(st.bank)}"></label><label class="f grow"><span>계좌번호</span><input data-s="account" value="${h(st.account)}"></label><label class="f"><span>예금주</span><input data-s="holder" value="${h(st.holder)}"></label></div>
      <label class="f" style="margin-top:8px"><span>청구서 하단 문구</span><input data-s="billNote" value="${h(st.billNote)}"></label>
      <div style="margin-top:10px;text-align:right"><button class="btn pri" data-savebasic>저장</button></div></div>
    <div class="panel"><h2>분류 <button class="btn sm" data-addcat>＋ 추가</button></h2><ul class="listedit">${cats().map((c, i, a) => `<li>
      <button class="btn sm" data-up="${c.id}" ${i ? '' : 'disabled'}>↑</button><button class="btn sm" data-down="${c.id}" ${i < a.length - 1 ? '' : 'disabled'}>↓</button>
      <input value="${h(c.name)}" data-cname="${c.id}" style="flex:1">
      <select data-ckind="${c.id}">${[['bill', '청구 대상'], ['life', '내 생활'], ['sangtech', '상테크(상품권)'], ['kream', '크림테크(되팔기)'], ['etctech', '기타테크'], ['other', '기타']].map(([k, t]) => `<option value="${k}" ${c.kind === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
      ${c.kind === 'bill' ? `<input value="${h(c.recipient || '')}" data-crec="${c.id}" placeholder="받는 분 (청구서용)" style="width:150px">` : ''}
      <select data-cpay="${c.id}" title="이 분류를 고르면 자동으로 선택될 결제수단"><option value="">기본 결제수단 없음</option>${[...cards(), ...otherPays()].map(p => `<option value="${p.id}" ${c.defaultPayId === p.id ? 'selected' : ''}>${h(payName(p.id))}</option>`).join('')}</select>
      ${get(c.defaultPayId)?.type === 'card' ? `<select data-cmth="${c.id}">${methods().map(m => `<option ${m === (c.defaultMethod || '일반') ? 'selected' : ''}>${h(m)}</option>`).join('')}</select>` : ''}
      <button class="btn sm danger" data-cdel="${c.id}">삭제</button></li>`).join('')}</ul>
      <p class="small sub">기본 결제수단을 정해 두면, 입력할 때 그 분류를 누르는 순간 결제수단·결제 방법이 자동으로 바뀌어요. 다른 분류로 바꾸면 원래 결제수단으로 돌아가요.</p></div>
    <div class="panel"><h2>구매처 <button class="btn sm" data-addmer>＋ 추가</button></h2><div class="tablewrap" style="max-height:40vh"><table><thead><tr><th>이름</th><th>업종</th><th></th></tr></thead><tbody>
      ${list('merchant').sort((a, b) => a.name.localeCompare(b.name, 'ko')).map(m => `<tr><td><input value="${h(m.name)}" data-mname="${m.id}"></td><td><select data-mind="${m.id}">${st.industries.map(i => `<option ${i === m.industry ? 'selected' : ''}>${h(i)}</option>`).join('')}</select></td><td><button class="btn sm danger" data-mdel="${m.id}">삭제</button></td></tr>`).join('')}
    </tbody></table></div></div>
    ${[['topic', '내 생활 주제', topics()], ['industry', '업종', st.industries], ['method', '카드 결제 방법', methods()], ['cls', '교회 청구 범주', clsList()]].map(([k, t, arr]) => `<div class="panel"><h2>${t} <button class="btn sm pri" data-editlist="${k}">✎ 편집 (이름·추가·삭제·순서)</button></h2><div class="chips">${arr.map((x, i) => `<span class="chip" style="${k === 'industry' && i >= MAIN_N ? 'opacity:.6' : ''}">${h(x)}</span>`).join('')}</div>${k === 'industry' ? `<p class="small sub">흐린 항목은 입력 화면의 [기타] 안에 있어요.</p>` : ''}${k === 'topic' ? `<div style="text-align:right;margin-top:6px"><button class="btn sm" data-topicreset>추천 목록으로 되돌리기</button></div>` : ''}</div>`).join('')}
    <div class="panel"><h2>정기 수입·지출 <button class="btn sm pri" data-recadd="income">＋ 정기 수입</button> <button class="btn sm pri" data-recadd="expense">＋ 정기 지출</button></h2>
      ${recurs().length ? `<table><thead><tr><th>종류</th><th>이름</th><th>날짜</th><th class="n">기본 금액</th><th>내용</th><th>상태</th><th></th></tr></thead><tbody>${recurs().map(r => `<tr><td>${rKind(r) === 'income' ? '💰 수입' : '🔁 지출'}</td><td>${h(r.name)}</td><td>매월 ${recurDayLabel(r)}</td><td class="n">${won(r.amount)}</td><td class="small">${rKind(r) === 'expense' ? h(catName(r.categoryId)) + ' · ' + h(payName(r.payId)) : ''}</td><td>${r.active === false ? '<span class="badge">멈춤</span>' : '<span class="badge good">사용 중</span>'}</td><td><button class="btn sm" data-recedit="${r.id}">수정</button></td></tr>`).join('')}</tbody></table>` : '<p class="small sub">등록된 정기 항목이 없어요.</p>'}
      <p class="small sub">날짜가 지나면 입력 화면의 [🔁 정기 항목] 줄에 확인할 건수로 표시돼요. 기록된 건은 내역에 "정기 · 12월분"처럼 어느 달 몫인지 표시돼요.</p></div>
    <div class="panel"><h2>기타 결제수단 <span class="small sub">(카드는 카드 탭에서 관리)</span></h2>
      ${list('paymethod').length ? `<ul class="listedit">${list('paymethod').map(pm => `<li><input value="${h(pm.name)}" data-pmname="${pm.id}" style="flex:1"><button class="btn sm danger" data-pmdel="${pm.id}">삭제</button></li>`).join('')}</ul>` : '<p class="small sub">현금·계좌이체 말고 추가한 결제수단이 없어요. 입력 화면의 결제수단 목록 맨 아래 [＋ 결제수단 추가]로 넣을 수 있어요.</p>'}</div>

    <div class="panel"><h2>공휴일 <span class="small sub">크림 정산일·카드 결제일 계산용</span></h2>
      <p class="small sub">한 줄에 하나씩 <b>날짜 이름</b> 형식으로 적어요. 예: <code>2028-01-26 설날</code> · 신정·삼일절 등 날짜가 고정된 공휴일은 따로 안 적어도 돼요(대체공휴일은 적어야 해요).</p>
      <textarea data-hol style="width:100%;min-height:140px;font-family:monospace">${h((st.holidays || []).slice().sort((a, b) => a.date.localeCompare(b.date)).map(x => `${x.date} ${x.name || ''}`.trim()).join('\n'))}</textarea>
      <div style="margin-top:8px;text-align:right"><button class="btn pri" data-savehol>공휴일 저장</button></div></div>
    <div class="panel"><h2>구글 드라이브 동기화</h2>
      <label class="f"><span>구글 OAuth 클라이언트 ID <span class="muted small">(설치 안내서 3단계에서 발급)</span></span><input data-cid value="${h(localStorage.getItem('gg_clientid') || '')}" placeholder="xxxxxxxx.apps.googleusercontent.com"></label>
      <div class="row" style="margin-top:10px"><button class="btn pri" data-sync>🔄 지금 동기화</button><span class="sub small" id="syncmsg"></span></div>
      <p class="small sub">켤 때·앱으로 돌아올 때·저장 5초 뒤·인터넷이 다시 연결될 때 <b>자동으로 동기화</b>돼요. 매번 드라이브 내용을 받아 합친 뒤 올리고, 같은 기록을 양쪽에서 고쳤다면 더 나중에 고친 쪽이 남아요. 구글 로그인은 1시간마다 확인이 필요해서, 가끔 화면 위에 [눌러서 동기화] 버튼이 떠요.</p>${localStorage.getItem('gg_syncerr') ? `<p class="small bad">마지막 오류: ${h(localStorage.getItem('gg_syncerr'))}</p>` : ''}</div>
    ${IS_PC ? `<div class="panel"><h2>PC 저장 폴더 <span class="small sub">(청구서·영수증 이미지)</span></h2>${CAN_DIR ? `<div class="row"><span>현재 폴더: <b data-savedir>확인 중…</b></span><button class="btn sm" data-pickdir>폴더 고르기·바꾸기</button></div><p class="small sub">처음 한 번 폴더를 고르면(창이 <b>문서</b> 폴더에서 열려요) 그다음부터는 [이미지로 저장]을 누를 때 그 폴더에 바로 저장돼요. 브라우저를 새로 켠 뒤 처음 저장할 때 "편집 허용" 확인이 한 번 뜰 수 있어요.</p>` : '<p class="small sub">이 브라우저는 폴더 지정 저장을 지원하지 않아 다운로드 폴더에 저장돼요. 크롬이나 엣지에서 쓰면 원하는 폴더(문서 등)에 바로 저장할 수 있어요.</p>'}</div>` : ''}
    <div class="panel"><h2>내보내기·백업</h2><div class="toolbar"><button class="btn" data-csv="expense">지출 CSV (엑셀)</button><button class="btn" data-csv="income">수입 CSV</button><button class="btn" data-csv="bill">청구서 CSV</button><button class="btn" data-csv="event">이벤트 CSV</button>
      <button class="btn" data-backup>전체 백업 파일 저장 (영수증 포함)</button><label class="btn">백업 불러오기<input type="file" accept=".json" data-restore hidden></label></div>
      <p class="small sub">CSV는 엑셀에서 바로 열려요. 백업 불러오기는 현재 데이터와 합쳐져요(같은 항목은 더 최근 것으로).</p></div>`;
  },
  mount(root) {
    const st = settings();
    $('[data-savebasic]', root).onclick = async () => { $$('[data-s]', root).forEach(i => st[i.dataset.s] = i.value.trim()); await save(st); toast('저장됨'); };
    $('[data-addcat]', root).onclick = async () => { if (await newCategory()) render(); };
    const reorder = async (id, d) => { const a = cats(); const i = a.findIndex(c => c.id === id); const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; a.forEach((c, k) => c.order = k); await saveMany(a); render(); };
    $$('[data-up]', root).forEach(b => b.onclick = () => reorder(b.dataset.up, -1));
    $$('[data-down]', root).forEach(b => b.onclick = () => reorder(b.dataset.down, 1));
    $$('[data-cname]', root).forEach(i => i.onchange = async () => { const c = get(i.dataset.cname); c.name = i.value.trim() || c.name; await save(c); toast('분류 이름 변경'); });
    $$('[data-ckind]', root).forEach(i => i.onchange = async () => { const c = get(i.dataset.ckind); c.kind = i.value; await save(c); render(); });
    $$('[data-crec]', root).forEach(i => i.onchange = async () => { const c = get(i.dataset.crec); c.recipient = i.value.trim(); await save(c); toast('받는 분 저장'); });
    $$('[data-cpay]', root).forEach(i => i.onchange = async () => { const c = get(i.dataset.cpay); c.defaultPayId = i.value; if (!i.value) c.defaultMethod = ''; await save(c); toast('기본 결제수단 저장'); render(); });
    $$('[data-cmth]', root).forEach(i => i.onchange = async () => { const c = get(i.dataset.cmth); c.defaultMethod = i.value; await save(c); toast('기본 결제 방법 저장'); });
    $$('[data-cdel]', root).forEach(b => b.onclick = async () => { const n = list('expense').filter(e => e.categoryId === b.dataset.cdel).length; if (n) return toast(`이 분류로 입력된 지출이 ${n}건 있어 삭제할 수 없어요. 이름을 바꾸거나 지출 분류를 먼저 바꾸세요.`); if (!confirmBox('분류를 삭제할까요?')) return; await remove(b.dataset.cdel); render(); });
    $('[data-addmer]', root).onclick = async () => { if (await newMerchantDialog()) render(); };
    $$('[data-mname]', root).forEach(i => i.onchange = async () => { const m = get(i.dataset.mname); m.name = i.value.trim() || m.name; m.billName = ''; await save(m); toast('구매처 저장'); });
    $$('[data-mind]', root).forEach(i => i.onchange = async () => { const m = get(i.dataset.mind); m.industry = i.value; await save(m); toast('업종 변경'); });
    $$('[data-mdel]', root).forEach(b => b.onclick = async () => { if (!confirmBox('구매처를 삭제할까요? 이미 입력한 내역에는 이름이 그대로 남아요.')) return; await remove(b.dataset.mdel); render(); });
    $$('[data-editlist]', root).forEach(b => b.onclick = async () => { const r = await editListDialog(b.dataset.editlist); if (r) render(); });
    $('[data-topicreset]', root).onclick = async () => { if (!confirmBox('주제 목록을 추천 목록으로 되돌릴까요? (이미 입력한 기록의 주제는 그대로 남아요)')) return; st.topics = [...DEFAULT_TOPICS]; await save(st); render(); };
    bindRecur(root);
    $$('[data-pmname]', root).forEach(i => i.onchange = async () => { const pm = get(i.dataset.pmname); pm.name = i.value.trim() || pm.name; await save(pm); toast('결제수단 이름 변경'); });
    $$('[data-pmdel]', root).forEach(b => b.onclick = async () => { if (!confirmBox('결제수단을 삭제할까요? 이미 입력한 내역은 남아요.')) return; await remove(b.dataset.pmdel); render(); });
    $('[data-savehol]', root).onclick = async () => {
      const lines = $('[data-hol]', root).value.split('\n').map(l => l.trim()).filter(Boolean); const out = []; const bad = [];
      lines.forEach(l => { const m = l.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})\s*(.*)$/); if (!m) return bad.push(l); out.push({ date: `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`, name: m[4] || '' }); });
      if (bad.length) return toast('형식이 틀린 줄: ' + bad.slice(0, 3).join(', '));
      st.holidays = out.sort((a, b) => a.date.localeCompare(b.date)); await save(st); toast(`공휴일 ${out.length}개 저장`); render();
    };
    $('[data-cid]', root).onchange = (e) => localStorage.setItem('gg_clientid', e.target.value.trim());
    if (navigator.onLine && localStorage.getItem('gg_clientid')) loadGIS().catch(() => { });   // 로그인 창이 막히지 않도록 미리 불러오기
    $('[data-sync]', root).onclick = () => { localStorage.setItem('gg_clientid', $('[data-cid]', root).value.trim()); runSync({ interactive: true }); };
    $$('[data-csv]', root).forEach(b => b.onclick = () => exportCSV(b.dataset.csv));
    $('[data-backup]', root).onclick = exportBackup;
    const sd = $('[data-savedir]', root); if (sd) getBlob('__savedir').then(d => sd.textContent = d ? d.name : '아직 안 고름').catch(() => sd.textContent = '아직 안 고름');
    const pd = $('[data-pickdir]', root); if (pd) pd.onclick = async () => { try { const d = await getSaveDir(true); toast(`저장 폴더: ${d.name}`); render(); } catch (e) { if (e.name !== 'AbortError') toast('폴더를 고르지 못했어요: ' + e.message); } };
    $('[data-restore]', root).onchange = (e) => importBackup(e.target.files[0]);
  }
};

/* ---------- 내보내기 ---------- */
function download(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
function csv(rows) { return '﻿' + rows.map(r => r.map(v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n'); }
function exportCSV(kind) {
  const d = today(); let rows;
  if (kind === 'expense') { const bm = billMap(), rm = receiptMap(); rows = [['날짜', '분류', '범주', '주제', '결제수단', '결제방식', '구매처', '업종', '세부사항', '금액', '메모', '영수증', '청구서', '테크 받은 돈', '테크 수수료·비용', '판매일', '예상 카드 혜택']]; _benefitCache = null; expenses().slice().reverse().forEach(e => rows.push([e.date, catName(e.categoryId), e.cls || '', e.topic || '', payName(e.payId), e.method, merchName(e), industryOf(e), e.item, e.amount, e.memo, (rm.get(e.id) || []).length ? '있음' : '없음', bm.get(e.id)?.title || '', e.cashout || '', e.extraCost || '', e.soldDate || '', benefitOf(e) || ''])); }
  if (kind === 'income') { rows = [['날짜', '내용', '금액', '메모']]; list('income').sort((a, b) => a.date.localeCompare(b.date)).forEach(i => rows.push([i.date, i.source, i.amount, i.memo])); }
  if (kind === 'bill') { rows = [['발행일', '건명', '종류', '분류', '받는 분', '건수', '청구액', '받은 금액', '남은 금액', '상태']]; bills().forEach(b => rows.push([b.issued, b.title, b.kind === 'topic' ? '주제별' : '월별', catName(b.categoryId), b.recipient, b.expenseIds.length, billTotal(b), billPaid(b), billTotal(b) - billPaid(b), billStatus(b)[0]])); }
  if (kind === 'event') { rows = [['이벤트', '시작', '끝', '방식', '기준 금액', '보상', '보상 형태', '지급 예정일', '예상 보상', '받은 금액', '상태']]; events().forEach(ev => { const c = evCalc(ev); rows.push([ev.name, ev.from, ev.to, ev.mode === 'cumulative' ? '누적' : '건당', ev.threshold, ev.reward, ev.rewardType, ev.payoutDate, c.expected, c.received, c.status]); }); }
  download(`정산가계부_${{ expense: '지출', income: '수입', bill: '청구서', event: '이벤트' }[kind]}_${d}.csv`, new Blob([csv(rows)], { type: 'text/csv;charset=utf-8' }));
}
const blobToB64 = (b) => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
async function exportBackup() {
  toast('백업 파일 만드는 중…');
  const blobs = {}; for (const r of list('receipt')) { const b = await getBlob(r.id); if (b) blobs[r.id] = await blobToB64(b); }
  download(`정산가계부_백업_${today()}.json`, new Blob([JSON.stringify({ app: 'jeongsan-gagyebu', v: 1, at: Date.now(), items: [...S.items.values()], blobs })], { type: 'application/json' }));
}
async function importBackup(file) {
  if (!file) return;
  try {
    const j = JSON.parse(await file.text()); if (j.app !== 'jeongsan-gagyebu') throw new Error('이 앱의 백업 파일이 아니에요');
    const n = await mergeItems(j.items || []); await migrate(); markDirty();
    for (const [id, d] of Object.entries(j.blobs || {})) { if (!(await getBlob(id))) await putBlob(id, await (await fetch(d)).blob()); }
    toast(`불러오기 완료 (${n}개 항목 반영)`); render();
  } catch (e) { toast('불러오기 실패: ' + e.message); }
}
async function mergeItems(remote) {
  const rs = remote.find(r => r.id === 'settings'), ls = settings(); let stCh = 0;
  if (rs && ls) { stCh = mergeSettings(ls, rs) ? 1 : 0; await tx('items', 'readwrite', st => { S.items.set(ls.id, ls); st.put(ls); }); remote = remote.filter(r => r !== rs); }
  const upd = remote.filter(r => { const l = S.items.get(r.id); return !l || (r.updatedAt || 0) > (l.updatedAt || 0); });
  if (upd.length) await tx('items', 'readwrite', st => upd.forEach(i => { const l = S.items.get(i.id); if (l) { Object.keys(l).forEach(k => delete l[k]); Object.assign(l, i); } S.items.set(i.id, l || i); st.put(i); }));   // 같은 객체를 고쳐서, 열려 있던 화면이 옛 내용을 도로 저장하지 않게
  return upd.length + stCh;
}

/* =========================================================
   구글 드라이브 동기화 (appDataFolder)
   - 켤 때 · 앱으로 돌아올 때 · 저장 5초 뒤 · 인터넷 다시 연결될 때 자동 실행
   - 매번 "내려받아 합치기 → 올리기" (기록마다 더 나중에 고친 쪽이 남음)
   - 올리기 직전에 드라이브 파일이 그새 바뀌었는지 확인하고, 바뀌었으면 다시 합침
   ========================================================= */
const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const API = 'https://www.googleapis.com/drive/v3/files';
const UP = 'https://www.googleapis.com/upload/drive/v3/files';
let syncing = false, syncAgain = false;
class NeedAuth extends Error { }
function loadGIS() {
  return new Promise((res, rej) => {
    if (window.google?.accounts?.oauth2) return res();
    const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => res(); s.onerror = () => rej(new Error('구글 로그인을 불러오지 못했어요. 인터넷 연결을 확인하세요.')); document.head.appendChild(s);
  });
}
function storedToken() { const t = localStorage.getItem('gg_tok'), exp = +localStorage.getItem('gg_tokexp') || 0; return t && Date.now() < exp - 60000 ? t : null; }
async function getToken(interactive) {
  const t = storedToken(); if (t) return t;
  const cid = localStorage.getItem('gg_clientid'); if (!cid) throw new Error('설정에서 구글 클라이언트 ID를 먼저 입력하세요.');
  if (!interactive) throw new NeedAuth('로그인 필요');
  await loadGIS();
  return new Promise((res, rej) => {
    const tc = google.accounts.oauth2.initTokenClient({
      client_id: cid, scope: SCOPE,
      callback: (r) => { if (r.error) return rej(new Error('구글 인증 실패: ' + r.error)); localStorage.setItem('gg_tok', r.access_token); localStorage.setItem('gg_tokexp', Date.now() + (r.expires_in || 3600) * 1000); localStorage.setItem('gg_consented', '1'); res(r.access_token); },
      error_callback: (e) => rej(new Error('구글 로그인 창이 닫혔거나 차단됐어요 (' + (e?.type || '') + ')'))
    });
    tc.requestAccessToken({ prompt: localStorage.getItem('gg_consented') ? '' : 'consent' });
  });
}
let _interactive = false;
async function gfetch(url, opts = {}) {
  const t = await getToken(_interactive);
  const r = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + t } });
  if (r.status === 401) { localStorage.removeItem('gg_tok'); throw new NeedAuth('인증 만료'); }
  if (!r.ok) throw new Error(`구글 드라이브 오류 ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r;
}
async function listRemote() {
  let files = [], pageToken = '';
  do {
    const u = new URL(API); u.searchParams.set('spaces', 'appDataFolder'); u.searchParams.set('fields', 'nextPageToken,files(id,name,version)'); u.searchParams.set('pageSize', '1000'); if (pageToken) u.searchParams.set('pageToken', pageToken);
    const j = await (await gfetch(u)).json(); files = files.concat(j.files || []); pageToken = j.nextPageToken;
  } while (pageToken);
  return files;
}
async function uploadNew(name, blob) {
  const fd = new FormData(); fd.append('metadata', new Blob([JSON.stringify({ name, parents: ['appDataFolder'] })], { type: 'application/json' })); fd.append('file', blob);
  return (await (await gfetch(UP + '?uploadType=multipart&fields=id', { method: 'POST', body: fd })).json()).id;
}
function autoSync(reason) {
  if (!localStorage.getItem('gg_clientid') || !navigator.onLine) return;
  if (reason === 'visible' && Date.now() - (+localStorage.getItem('gg_lastsync') || 0) < 60000) return;
  runSync({ interactive: false });
}
async function runSync({ interactive = true } = {}) {
  if (syncing) { syncAgain = true; return; }
  syncing = true; _interactive = interactive;
  const msg = (t) => { const el = $('#syncmsg'); if (el) el.textContent = t; const sl = $('#synclabel'); if (sl && t) sl.innerHTML = t; };
  let pulledTotal = 0;
  try {
    msg('동기화 중…');
    let files, byName, dataFile, sent = false, sentVer = 0;
    for (let attempt = 0; attempt < 3; attempt++) {
      files = await listRemote(); byName = new Map(files.map(f => [f.name, f])); const dfs = files.filter(f => f.name === 'data.json').sort((a, b) => a.id < b.id ? -1 : 1); dataFile = dfs[0];
      for (const x of dfs.slice(1)) pulledTotal += await mergeItems((await (await gfetch(`${API}/${x.id}?alt=media`)).json()).items || []);   // 두 기기가 동시에 처음 올려 파일이 둘이면 모두 합침
      if (dataFile) { const remote = await (await gfetch(`${API}/${dataFile.id}?alt=media`)).json(); pulledTotal += await mergeItems(remote.items || []); await migrate(); }
      if (dataFile) { const meta = await (await gfetch(`${API}/${dataFile.id}?fields=version`)).json(); if (meta.version !== dataFile.version) continue; }   // 그새 다른 기기가 올림 → 다시 합치기
      sentVer = S.items.ver;
      const body = new Blob([JSON.stringify({ app: 'jeongsan-gagyebu', at: Date.now(), items: [...S.items.values()] })], { type: 'application/json' });
      if (dataFile) await gfetch(`${UP}/${dataFile.id}?uploadType=media`, { method: 'PATCH', body, headers: { 'Content-Type': 'application/json' } });
      else await uploadNew('data.json', body);
      for (const x of dfs.slice(1)) await gfetch(`${API}/${x.id}`, { method: 'DELETE' });
      sent = true; break;
    }
    if (!sent) throw new Error('다른 기기가 동시에 동기화 중이에요. 잠시 뒤 다시 시도해 주세요.');
    let up = 0, down = 0;
    for (const r of [...S.items.values()].filter(i => i.type === 'receipt')) {
      const rf = byName.get('r_' + r.id);
      if (r.deleted) { if (rf) await gfetch(`${API}/${rf.id}`, { method: 'DELETE' }).catch(() => { }); await delBlob(r.id); continue; }
      const local = await getBlob(r.id);
      if (local && !rf) { await uploadNew('r_' + r.id, local); up++; }
      else if (!local && rf) { const b = await (await gfetch(`${API}/${rf.id}?alt=media`)).blob(); await putBlob(r.id, b); down++; }
    }
    localStorage.setItem('gg_lastsync', Date.now()); if (S.items.ver === sentVer) localStorage.removeItem('gg_dirty'); localStorage.removeItem('gg_syncerr');
    S.needAuth = false;
    if (interactive) toast(`동기화 완료 · 받은 변경 ${pulledTotal}개${up || down ? ` · 영수증 ↑${up} ↓${down}` : ''}`);
    else if (pulledTotal || down) toast(`다른 기기 변경 ${pulledTotal}개를 받아왔어요`);
    if (pulledTotal || down || interactive) softRender(); else updateSyncLabel();
  } catch (e) {
    if (e instanceof NeedAuth) { const was = S.needAuth; S.needAuth = true; if (!was) softRender(); }
    else { localStorage.setItem('gg_syncerr', e.message); if (interactive) toast(e.message); }
    updateSyncLabel(); const el = $('#syncmsg'); if (el) el.textContent = e instanceof NeedAuth ? '로그인 확인 필요' : e.message;
  } finally {
    syncing = false; _interactive = false;
    if (syncAgain) { syncAgain = false; setTimeout(() => autoSync('again'), 500); }
  }
}

/* =========================================================
   명세서 대조 (뱅크샐러드 등 엑셀·CSV)
   ========================================================= */
function parseAnyDate(v) {
  if (v instanceof Date) return dstr(new Date(v.getTime() + 60000));
  if (typeof v === 'number' && window.XLSX) { const d = XLSX.SSF.parse_date_code(v); if (d) return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`; }
  const s = String(v || '').trim(); let m = s.match(/(\d{4})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/); if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{4})(\d{2})(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return '';
}
const dayDiff = (a, b) => Math.round((new Date(a + 'T00:00:00') - new Date(b + 'T00:00:00')) / 864e5);
function guessCols(hd) {
  const f = (re, not) => hd.findIndex(x => re.test(String(x)) && !(not && not.test(String(x))));
  return { date: f(/날짜|일자|이용일|거래일/), type: f(/타입|구분|유형/), content: f(/내용|가맹점|이용처|사용처|적요|상호/), amount: (() => { const i = hd.findIndex(x => /^\s*(금액|이용금액|결제금액)\s*$/.test(String(x))); return i >= 0 ? i : f(/금액/, /잔액|포인트|할인|수수료|원금/); })(), pay: f(/결제\s*수단|카드명|자산|카드/) };
}
function reconcileDialog() {
  const st = settings(); st.payAlias = st.payAlias || {}; st.merAlias = st.merAlias || {}; st.importMap = st.importMap || {};
  let aoa = null, hdIdx = 0, hd = [], cols = {}, typeVals = [], typeOn = new Set(), payMap = {}, rows = [], hidden = new Set();
  const box = openModal(mhd('📑 명세서 대조') + `
    <div class="hint">뱅크샐러드(설정 → 데이터 내보내기)나 카드사에서 받은 <b>엑셀·CSV</b>를 넣으면, 앱에 <b>입력 안 된 결제</b>를 찾아 줘요. 날짜 ±2일·금액·카드가 같으면 같은 건으로 봐요.<br>비밀번호가 걸린 파일은 엑셀에서 한 번 열어 <b>비밀번호 없이 다시 저장</b>한 뒤 넣어 주세요.</div>
    <input type="file" accept=".xlsx,.xls,.csv" data-file>
    <div data-step></div>`, { wide: true });
  const step = $('[data-step]', box);
  const saveSt = async () => { await save(st); };
  $('[data-file]', box).onchange = async (ev) => {
    const file = ev.target.files[0]; if (!file) return;
    step.innerHTML = '<p class="sub">읽는 중…</p>';
    try {
      await loadScript('xlsx.full.min.js');
      const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true });
      const sn = wb.SheetNames.find(n => /가계부|내역/.test(n)) || wb.SheetNames.find(n => (XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1 }) || []).length > 1) || wb.SheetNames[0];
      aoa = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: true, defval: '' });
      hdIdx = Math.max(0, aoa.slice(0, 20).findIndex(r => r.some(c => /날짜|일자|이용일|거래일/.test(String(c)))));
      hd = aoa[hdIdx].map(x => String(x).trim());
      const sig = hd.join('|'); cols = st.importMap[sig] || guessCols(hd);
      drawMap();
    } catch (e) { step.innerHTML = `<div class="hint" style="border-color:var(--bad)">파일을 읽지 못했어요: ${h(/password|encrypt/i.test(e.message) ? '비밀번호가 걸린 파일이에요. 엑셀에서 열어 비밀번호 없이 다시 저장해 주세요.' : e.message)}</div>`; }
  };
  const colSel = (k, label) => `<label class="f"><span>${label}</span><select data-col="${k}"><option value="-1">(없음)</option>${hd.map((x, i) => `<option value="${i}" ${cols[k] === i ? 'selected' : ''}>${h(x || ('열 ' + (i + 1)))}</option>`).join('')}</select></label>`;
  function buildRows() {
    const body = aoa.slice(hdIdx + 1);
    if (cols.type >= 0) { const vs = [...new Set(body.map(r => String(r[cols.type]).trim()).filter(Boolean))]; if (vs.join() !== typeVals.join()) { typeVals = vs; typeOn = new Set(vs.filter(v => /지출|출금|승인|결제/.test(v))); if (!typeOn.size) typeOn = new Set(vs); } }
    else { typeVals = []; typeOn = new Set(); }
    rows = body.map((r, i) => ({ key: 'r' + i, date: parseAnyDate(r[cols.date]), content: String(r[cols.content] ?? '').trim(), amount: Math.abs(num(r[cols.amount])), pay: cols.pay >= 0 ? String(r[cols.pay] ?? '').trim() : '(결제수단 없음)', type: cols.type >= 0 ? String(r[cols.type]).trim() : '' }))
      .filter(r => r.date && r.amount && (!typeVals.length || typeOn.has(r.type)));
  }
  function drawMap() {
    buildRows();
    const pays = [...new Set(rows.map(r => r.pay))];
    pays.forEach(p => { if (payMap[p] === undefined) { const al = st.payAlias[p]; const guess = cards().find(c => p.replace(/\s/g, '').includes(String(c.name).replace(/\s/g, '')) || p.includes(cardLabel(c))); payMap[p] = al !== undefined ? al : guess ? guess.id : (/현금/.test(p) ? 'cash' : 'skip'); } });
    const payOpts = (sel) => `<option value="skip" ${sel === 'skip' ? 'selected' : ''}>— 대조 안 함</option>` + [...cards().map(c => [c.id, '💳 ' + cardLabel(c)]), ...otherPays().map(p => [p.id, p.name])].map(([v, t]) => `<option value="${v}" ${sel === v ? 'selected' : ''}>${h(t)}</option>`).join('');
    step.innerHTML = `<h3 style="margin-top:14px">1. 열 맞추기 <span class="muted small">(한 번 맞추면 같은 형식 파일은 다음부터 자동)</span></h3>
      <div class="row">${colSel('date', '날짜')}${colSel('content', '내용(가맹점)')}${colSel('amount', '금액')}${colSel('pay', '결제수단')}${colSel('type', '구분(수입/지출)')}</div>
      ${typeVals.length ? `<div class="row" style="margin-top:8px"><span class="small sub">대조할 구분:</span>${typeVals.map(v => `<label class="chip ${typeOn.has(v) ? 'on' : ''}" data-tv="${h(v)}">${h(v)}</label>`).join('')}</div>` : ''}
      <h3 style="margin-top:14px">2. 결제수단 연결 <span class="muted small">(명세서 이름 → 앱 카드)</span></h3>
      <table><tbody>${pays.map(p => `<tr><td>${h(p)} <span class="muted small">${rows.filter(r => r.pay === p).length}건</span></td><td><select data-pm="${h(p)}">${payOpts(payMap[p])}</select></td></tr>`).join('')}</tbody></table>
      <div class="mft"><button class="btn pri" data-run>대조하기</button></div><div data-res></div>`;
    $$('[data-col]', step).forEach(sel => sel.onchange = () => { cols[sel.dataset.col] = +sel.value; drawMap(); });
    $$('[data-tv]', step).forEach(ch => ch.onclick = () => { const v = ch.dataset.tv; typeOn.has(v) ? typeOn.delete(v) : typeOn.add(v); drawMap(); });
    $$('[data-pm]', step).forEach(sel => sel.onchange = () => { payMap[sel.dataset.pm] = sel.value; });
    $('[data-run]', step).onclick = async () => { st.importMap[hd.join('|')] = { ...cols }; Object.entries(payMap).forEach(([k, v]) => st.payAlias[k] = v); await saveSt(); drawResult(); };
  }
  function match() {
    const use = rows.filter(r => payMap[r.pay] && payMap[r.pay] !== 'skip' && !hidden.has(r.key)).map(r => ({ ...r, payId: payMap[r.pay] }));
    if (!use.length) return null;
    const min = use.reduce((a, r) => r.date < a ? r.date : a, '9999'), max = use.reduce((a, r) => r.date > a ? r.date : a, '0000');
    const pids = new Set(use.map(r => r.payId));
    const app = list('expense').filter(e => pids.has(e.payId) && e.date >= min && e.date <= max);
    const used = new Set(); const missing = [], mism = [];
    use.sort((a, b) => a.date.localeCompare(b.date)).forEach(r => {
      const c = app.filter(e => !used.has(e.id) && e.payId === r.payId && Math.abs(e.amount) === r.amount && Math.abs(dayDiff(e.date, r.date)) <= 2).sort((a, b) => Math.abs(dayDiff(a.date, r.date)) - Math.abs(dayDiff(b.date, r.date)))[0];
      if (c) used.add(c.id); else missing.push(r);
    });
    const still = [];
    missing.forEach(r => {
      const mid = st.merAlias[r.content];
      const c = mid && app.find(e => !used.has(e.id) && e.payId === r.payId && e.merchantId === mid && Math.abs(dayDiff(e.date, r.date)) <= 2);
      if (c) { used.add(c.id); mism.push({ r, e: c }); } else still.push(r);
    });
    return { min, max, total: use.length, matched: use.length - still.length - mism.length, missing: still, appOnly: app.filter(e => !used.has(e.id)), mism };
  }
  function drawResult() {
    const res = match(); const el = $('[data-res]', step);
    if (!res) { el.innerHTML = '<div class="empty">대조할 결제가 없어요. 결제수단을 앱 카드에 연결해 주세요.</div>'; return; }
    el.innerHTML = `<div class="kpis" style="margin-top:14px"><div class="kpi"><div class="l">기간</div><div class="v" style="font-size:15px">${fmtDate(res.min)} ~ ${fmtDate(res.max)}</div></div><div class="kpi"><div class="l">일치</div><div class="v good">${res.matched} / ${res.total}건</div></div><div class="kpi"><div class="l">① 앱에 없음</div><div class="v ${res.missing.length ? 'bad' : ''}">${res.missing.length}건</div></div><div class="kpi"><div class="l">③ 금액 다름</div><div class="v ${res.mism.length ? 'warnc' : ''}">${res.mism.length}건</div></div><div class="kpi"><div class="l">② 앱에만 있음</div><div class="v">${res.appOnly.length}건</div></div></div>
      <h3>① 앱에 없는 결제 <span class="muted small">[추가]를 누르면 채워진 입력 창이 떠요</span></h3>
      ${res.missing.length ? `<div class="tablewrap" style="max-height:34vh"><table><tbody>${res.missing.map(r => `<tr><td>${fmtDate(r.date)}</td><td>${h(payName(r.payId))}</td><td>${h(r.content)}</td><td class="n">${won(r.amount)}</td><td style="white-space:nowrap"><button class="btn sm pri" data-add="${r.key}">추가</button> <button class="btn sm" data-hide="${r.key}">무시</button></td></tr>`).join('')}</tbody></table></div>` : '<p class="small good">없어요 👍</p>'}
      <h3 style="margin-top:14px">③ 금액이 다른 결제</h3>
      ${res.mism.length ? `<table><tbody>${res.mism.map(({ r, e }) => `<tr><td>${fmtDate(r.date)}</td><td>${h(r.content)}</td><td class="n">명세서 ${won(r.amount)}</td><td class="n">앱 ${won(e.amount)}</td><td><button class="btn sm" data-fix="${e.id}">앱 기록 수정</button></td></tr>`).join('')}</tbody></table>` : '<p class="small sub">없어요</p>'}
      <h3 style="margin-top:14px">② 앱에만 있는 결제 <span class="muted small">(잘못 입력했거나, 취소됐거나, 명세서에 아직 안 올라온 건)</span></h3>
      ${res.appOnly.length ? `<table><tbody>${res.appOnly.map(e => `<tr><td>${fmtDate(e.date)}</td><td>${h(payName(e.payId))}</td><td>${h(merchName(e))} <span class="muted small">${h(e.item)}</span></td><td class="n">${won(e.amount)}</td><td><button class="btn sm" data-fix="${e.id}">수정</button></td></tr>`).join('')}</tbody></table>` : '<p class="small sub">없어요</p>'}`;
    $$('[data-hide]', el).forEach(b => b.onclick = () => { hidden.add(b.dataset.hide); drawResult(); });
    $$('[data-fix]', el).forEach(b => b.onclick = () => editExpense(b.dataset.fix));
    $$('[data-add]', el).forEach(b => b.onclick = () => { const r = res.missing.find(x => x.key === b.dataset.add); addFromStatement(r, () => drawResult()); });
  }
  function addFromStatement(r, done) {
    const last = JSON.parse(localStorage.getItem('gg_lastentry') || '{}');
    const base = { date: r.date, payId: r.payId, amount: r.amount, item: '', memo: r.content, merchantId: st.merAlias[r.content] || '', categoryId: get(last.categoryId) ? last.categoryId : cats()[0]?.id, method: '일반' };
    openModal(mhd('명세서 결제 추가') + `<div class="hint">명세서 내용: <b>${h(r.content)}</b> · 구매처를 고르면 다음부터 이 이름은 자동으로 연결돼요.</div><form id="sform">${expenseFormHTML(base)}</form><div class="mft"><button class="btn" data-close>취소</button><button class="btn pri" data-ok>추가</button></div>`, {
      mount: (bx) => {
        bindAmount(bx); bindExpenseForm($('#sform', bx));
        $('[data-ok]', bx).onclick = async () => {
          try { const e = await ensureMerchant(readExpenseForm($('#sform', bx))); await save(e); if (e.merchantId) { st.merAlias[r.content] = e.merchantId; await saveSt(); } closeModal(); toast('추가했어요'); done(); }
          catch (err) { toast(err.message); }
        };
      }
    });
  }
}

/* =========================================================
   시작
   ========================================================= */
(async function start() {
  document.body.insertAdjacentHTML('beforeend', '<div class="toast"></div>');
  try { idb = await openDB(); } catch (e) { document.body.innerHTML = '<p style="padding:20px">저장소를 열 수 없어요. 브라우저의 시크릿 모드가 아닌지 확인하세요.</p>'; return; }
  await loadAll(); await seed();
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => { });
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => { });
  render(); setupOpBar();
  // 자동 동기화: 켤 때 · 앱으로 돌아올 때 · 인터넷이 다시 연결될 때
  setTimeout(() => autoSync('start'), 800);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') autoSync('visible'); });
  window.addEventListener('online', () => autoSync('online'));
})();

/* ===== 날짜·월 칸: 앱 글씨로 직접 표시하고, 누르면 앱 달력이 열림 =====
   - 달력에서 날짜 숫자를 누르거나, 위 칸에 숫자로 바로 입력(1222 · 12.22 · 22 · 20261222)
   - 일요일·공휴일은 빨간색, 토요일은 파란색, 오늘은 테두리 */
(() => {
  const WD = '일월화수목금토';
  const VD = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  const raw = (inp) => VD.get.call(inp);
  const pad = (n) => String(n).padStart(2, '0');
  const label = (inp) => {
    const v = raw(inp);
    if (!v) return `<span class="muted">${inp.type === 'month' ? '전체 기간' : '날짜 선택'}</span>`;
    if (inp.type === 'month') { const [y, m] = v.split('-'); return `${y}년 ${+m}월`; }
    const d = new Date(v + 'T00:00:00'); return `${v.replace(/-/g, '.')} <span class="sub">(${WD[d.getDay()]})</span>`;
  };
  /* 숫자로 입력한 날짜 풀기 */
  function parse(txt, isMonth) {
    const t = String(txt || '').trim(); if (!t) return null;
    const now = new Date(), Y = now.getFullYear();
    const nums = t.split(/[^0-9]+/).filter(Boolean);
    let y, m, d;
    if (nums.length === 1) {
      const n = nums[0];
      if (isMonth) { if (n.length === 6) { y = +n.slice(0, 4); m = +n.slice(4); } else if (n.length <= 2) { y = Y; m = +n; } else return null; }
      else if (n.length === 8) { y = +n.slice(0, 4); m = +n.slice(4, 6); d = +n.slice(6); }
      else if (n.length === 6) { y = 2000 + +n.slice(0, 2); m = +n.slice(2, 4); d = +n.slice(4); }
      else if (n.length === 3 || n.length === 4) { y = Y; m = +n.slice(0, n.length - 2); d = +n.slice(-2); }
      else if (n.length <= 2) { y = Y; m = now.getMonth() + 1; d = +n; }
      else return null;
    } else if (nums.length === 2) { if (isMonth) { y = +nums[0] < 100 ? 2000 + +nums[0] : +nums[0]; m = +nums[1]; if (nums[0].length <= 2 && +nums[0] <= 12) { y = Y; m = +nums[0]; } } else { y = Y; m = +nums[0]; d = +nums[1]; } }
    else { y = +nums[0]; if (y < 100) y += 2000; m = +nums[1]; d = +nums[2]; }
    if (!(m >= 1 && m <= 12)) return null;
    if (isMonth) return `${y}-${pad(m)}`;
    const dt = new Date(y, m - 1, d); if (dt.getMonth() !== m - 1 || !(d >= 1)) return null;
    return `${y}-${pad(m)}-${pad(d)}`;
  }
  function commit(inp, v) { inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); }

  /* 달력 창 */
  let pop = null, cur = null;
  function close() { if (pop) { pop.remove(); pop = null; } if (cur) { cur.closest('.dwrap')?.classList.remove('open'); cur = null; } }
  function open(inp) {
    if (cur === inp) return close();
    close(); cur = inp; const isMonth = inp.type === 'month';
    const v = raw(inp) || (isMonth ? thisMonth() : today());
    let vy = +v.slice(0, 4), vm = +v.slice(5, 7);   // 보고 있는 연·월
    pop = document.createElement('div'); pop.className = 'calpop'; pop.setAttribute('role', 'dialog');
    document.body.appendChild(pop); inp.closest('.dwrap').classList.add('open');
    const draw = () => {
      const sel = raw(inp), td = today();
      let body;
      if (isMonth) {
        body = `<div class="cal-grid months">${Array.from({ length: 12 }, (_, k) => { const mv = `${vy}-${pad(k + 1)}`; return `<button type="button" data-v="${mv}" class="${mv === sel ? 'sel' : ''} ${mv === thisMonth() ? 'today' : ''}">${k + 1}월</button>`; }).join('')}</div>`;
      } else {
        const first = new Date(vy, vm - 1, 1), last = new Date(vy, vm, 0).getDate();
        let cells = '<div class="cal-grid days">' + [...WD].map((w, k) => `<span class="wd ${k === 0 ? 'sun' : k === 6 ? 'sat' : ''}">${w}</span>`).join('');
        for (let k = 0; k < first.getDay(); k++) cells += '<span></span>';
        for (let dd = 1; dd <= last; dd++) {
          const dv = `${vy}-${pad(vm)}-${pad(dd)}`, dow = new Date(vy, vm - 1, dd).getDay();
          const red = dow === 0 || (dow !== 6 && !isBizDay(dv));
          cells += `<button type="button" data-v="${dv}" class="${red ? 'sun' : dow === 6 ? 'sat' : ''} ${dv === sel ? 'sel' : ''} ${dv === td ? 'today' : ''}">${dd}</button>`;
        }
        body = cells + '</div>';
      }
      pop.innerHTML = `<div class="cal-hd"><button type="button" data-mv="-1" aria-label="이전">‹</button><b>${isMonth ? vy + '년' : `${vy}년 ${vm}월`}</b><button type="button" data-mv="1" aria-label="다음">›</button></div>
        <input class="cal-type" inputmode="numeric" placeholder="${isMonth ? '숫자로 입력 (예: 12, 202612)' : '숫자로 입력 (예: 1222, 12.22, 22)'}" lang="ko">
        ${body}
        <div class="cal-ft">${isMonth ? '<button type="button" data-v="@this">이번 달</button>' : '<button type="button" data-v="@today">오늘</button><button type="button" data-v="@yday">어제</button>'}${inp.required ? '' : `<button type="button" data-v="">${isMonth ? '전체 기간' : '지우기'}</button>`}<button type="button" data-x style="margin-left:auto">닫기</button></div>`;
      place();
      const ti = pop.querySelector('.cal-type');
      ti.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); const r = parse(ti.value, isMonth); if (r) { commit(inp, r); close(); } else { ti.classList.add('bad'); } }
        if (e.key === 'Escape') close();
      });
      ti.addEventListener('input', () => ti.classList.remove('bad'));
      if (matchMedia('(pointer:fine)').matches) ti.focus();
    };
    pop.addEventListener('pointerdown', (e) => e.stopPropagation());
    pop.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return; e.preventDefault();
      if (b.dataset.mv) { const k = +b.dataset.mv; if (isMonth) vy += k; else { vm += k; if (vm < 1) { vm = 12; vy--; } if (vm > 12) { vm = 1; vy++; } } return draw(); }
      if ('x' in b.dataset) return close();
      if ('v' in b.dataset) {
        let val = b.dataset.v;
        if (val === '@today') val = today(); else if (val === '@yday') { const d = new Date(); d.setDate(d.getDate() - 1); val = dstr(d); } else if (val === '@this') val = thisMonth();
        commit(inp, val); close();
      }
    });
    draw();
  }
  function place() {
    if (!pop || !cur) return;
    const r = cur.closest('.dwrap').getBoundingClientRect(), W = pop.offsetWidth, H = pop.offsetHeight, vw = innerWidth, vh = innerHeight;
    let left = Math.min(Math.max(8, r.left), vw - W - 8), top = r.bottom + 4;
    if (top + H > vh - 8 && r.top - H - 4 > 8) top = r.top - H - 4;
    if (top + H > vh - 8) top = Math.max(8, vh - H - 8);
    pop.style.left = left + 'px'; pop.style.top = top + 'px';
  }
  document.addEventListener('pointerdown', (e) => { if (pop && !e.target.closest('.dwrap.open')) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pop) close(); });
  addEventListener('resize', place); addEventListener('scroll', place, true);

  function dress(inp) {
    if (inp._dressed) return; inp._dressed = 1;
    const w = document.createElement('span'); w.className = 'dwrap' + (inp.closest('td') ? ' intd' : '');
    const t = document.createElement('span'); t.className = 'dtext'; t.tabIndex = 0; t.setAttribute('role', 'button');
    inp.parentNode.insertBefore(w, inp); w.append(t, inp); inp.tabIndex = -1;
    const upd = () => { t.innerHTML = label(inp) + '<span class="dico">📅</span>'; };
    Object.defineProperty(inp, 'value', { configurable: true, get() { return VD.get.call(this); }, set(x) { VD.set.call(this, x); upd(); } });
    inp.addEventListener('input', upd); inp.addEventListener('change', upd);
    t.addEventListener('click', (e) => { e.preventDefault(); open(inp); });
    t.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); open(inp); } });
    upd();
  }
  const scan = (n) => { if (n.nodeType !== 1) return; if (n.matches('input[type=date],input[type=month]')) dress(n); n.querySelectorAll('input[type=date],input[type=month]').forEach(dress); };
  new MutationObserver(ms => ms.forEach(m => { m.addedNodes.forEach(scan); if (cur && !cur.isConnected) close(); })).observe(document.documentElement, { childList: true, subtree: true });
  scan(document.documentElement);
})();

/* ===== 업데이트 때 모양 파일(style.css)도 새 버전으로 다시 불러옴 (예전 모양이 남지 않게) ===== */
(() => { try { const l = document.querySelector('link[rel=stylesheet][href^="style.css"]'); if (l && !l.href.includes('v=' + encodeURIComponent(APP_VERSION))) l.href = 'style.css?v=' + encodeURIComponent(APP_VERSION); } catch (e) { } })();
