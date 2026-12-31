// 🍢 포장마차 주방 시뮬레이터 — 순수 게임 로직 (Three.js / DOM 비의존)
import { MENUS, FRY_VARIANTS, FRY_VARIANT_KEYS, TUNE, TTEQ_ING, STORE_KEY, STATION_KEYS } from './config.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function newStation(key) {
  if (key === 'tteok') return { step: 'ingredients', added: { rice: false, fish: false, onion: false }, sauce: 0, stir: 0, anim: null, quality: 0 };
  if (key === 'fish') return { step: 'empty', doneness: 0, broth: 0, warned: false, burned: false, anim: null, quality: 0 };
  return { step: 'empty', variant: null, doneness: 0, shakes: 0, drain: 0, warned: false, burned: false, anim: null, quality: 0 };
}
export function newStations() { return { tteok: newStation('tteok'), fish: newStation('fish'), fry: newStation('fry') }; }

function emptyStats() { return { ordered: 0, served: 0, perfect: 0, good: 0, missed: 0, base: 0, tips: 0, sales: 0 }; }

export function loadRecords() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) { const r = JSON.parse(raw); return { bestSales: 0, bestPerfectRate: 0, bestDay: 0, plays: 0, practiceServed: 0, practicePerfect: 0, ...r }; }
  } catch (e) { /* storage 없는 환경 허용 */ }
  return { bestSales: 0, bestPerfectRate: 0, bestDay: 0, plays: 0, practiceServed: 0, practicePerfect: 0 };
}
export function saveRecords(rec) { try { localStorage.setItem(STORE_KEY, JSON.stringify(rec)); } catch (e) { /* ignore */ } }

export function newGame() {
  return {
    mode: 'lobby', // lobby | day | practice | settle
    day: 1, time: 0, practice: false,
    orders: [], pending: [], nextOrderId: 1,
    arriveTimer: 0, settleTimer: null, activeMax: 2, patience: 85,
    stats: emptyStats(),
    stations: newStations(),
    focus: 'tteok',
    events: [], log: [],
    lastResult: null, lastServe: null,
    records: loadRecords(),
    timeScale: 1,
  };
}

function emit(G, ev) { G.events.push(ev); }
function popup(G, key, text, kind = 'info') { emit(G, { t: 'popup', key, text, kind }); }
function sfx(G, name) { emit(G, { t: 'sfx', name }); }
function fx(G, kind, extra) { emit(G, { t: 'fx', kind, ...(extra || {}) }); }

function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// ---------------- 시작 ----------------
export function startDay(G, day) {
  G.mode = 'day'; G.practice = false; G.day = Math.max(1, day | 0);
  G.time = 0; G.orders = []; G.pending = []; G.settleTimer = null; G.lastServe = null;
  G.stats = emptyStats();
  G.stations = newStations();
  G.focus = 'tteok';
  const idx = Math.min(G.day - 1, 4);
  G.activeMax = TUNE.maxActive[idx];
  G.patience = TUNE.patience[idx];
  const n = TUNE.ordersPerDay[idx];
  G.stats.ordered = n;
  // 핵심 3종이 골고루 나오도록 기본 6개(2·2·2) + 나머지 랜덤
  const menus = ['tteok', 'tteok', 'fish', 'fish', 'fry', 'fry'];
  while (menus.length < n) menus.push(['tteok', 'fish', 'fry'][Math.floor(Math.random() * 3)]);
  shuffle(menus);
  if (menus[0] === menus[1]) { const k = menus.findIndex((m, i) => i > 1 && m !== menus[0]); if (k > 0) [menus[1], menus[k]] = [menus[k], menus[1]]; }
  G.pending = menus.map((m) => ({ menu: m, variant: m === 'fry' ? FRY_VARIANT_KEYS[Math.floor(Math.random() * FRY_VARIANT_KEYS.length)] : null }));
  G.arriveTimer = TUNE.firstDelay;
  emit(G, { t: 'dayStart', day: G.day });
  sfx(G, 'click');
  return G;
}

export function startPractice(G) {
  G.mode = 'practice'; G.practice = true; G.time = 0; G.pending = []; G.settleTimer = null; G.lastServe = null;
  G.stats = emptyStats();
  G.stations = newStations();
  G.focus = 'tteok';
  G.orders = [
    { id: 1, menu: 'tteok', variant: null, slot: 0, state: 'active', practice: true, patience: Infinity, timeLeft: Infinity, bornAt: 0 },
    { id: 2, menu: 'fish', variant: null, slot: 1, state: 'active', practice: true, patience: Infinity, timeLeft: Infinity, bornAt: 0 },
    { id: 3, menu: 'fry', variant: null, slot: 2, state: 'active', practice: true, patience: Infinity, timeLeft: Infinity, bornAt: 0 },
  ];
  emit(G, { t: 'practiceStart' });
  sfx(G, 'click');
  return G;
}

export function goLobby(G) {
  G.mode = 'lobby'; G.pending = []; G.orders = []; G.settleTimer = null; G.stations = newStations();
  G.stats = emptyStats();
}

// ---------------- 주문 ----------------
function spawnOrder(G) {
  if (!G.pending.length) return null;
  const activeSlots = new Set(G.orders.filter((o) => o.state === 'active').map((o) => o.slot));
  const free = [0, 1, 2].filter((s) => !activeSlots.has(s));
  if (!free.length) return null;
  const slot = free[Math.floor(Math.random() * free.length)];
  const def = G.pending.shift();
  const o = { id: G.nextOrderId++, menu: def.menu, variant: def.variant || null, slot, state: 'active', patience: G.patience, timeLeft: G.patience, bornAt: G.time };
  G.orders.push(o);
  fx(G, 'arrive', { slot });
  sfx(G, 'arrive');
  return o;
}

// ---------------- 진행 ----------------
export function update(G, dt) {
  if (G.mode !== 'day' && G.mode !== 'practice') return;
  dt *= (G.timeScale || 1);
  G.time += dt;

  // 조리 애니메이션 진행
  for (const k of STATION_KEYS) {
    const st = G.stations[k];
    if (st.anim) {
      st.anim.t += dt;
      if (st.anim.t >= st.anim.dur) {
        const kind = st.anim.kind;
        st.anim = null;
        completeAnim(G, k, kind);
      }
    }
  }
  // 익힘 진행
  const f = G.stations.fish;
  if (f.step === 'cooking' && !f.anim) {
    f.doneness += dt / TUNE.cookFish;
    if (!f.warned && f.doneness >= TUNE.warnAt) { f.warned = true; popup(G, 'fish.pot', '곧 퍼져요! 건져내요', 'warn'); sfx(G, 'warn'); }
    if (f.burned !== true && f.doneness >= TUNE.burnAt) { f.burned = true; popup(G, 'fish.pot', '너무 오래 익혔어요…', 'warn'); sfx(G, 'burn'); }
  }
  const fr = G.stations.fry;
  if (fr.step === 'frying' && !fr.anim) {
    fr.doneness += dt / TUNE.cookFry;
    if (!fr.warned && fr.doneness >= TUNE.warnAt) { fr.warned = true; popup(G, 'fry.fryer', '곧 타요! 건져내요', 'warn'); sfx(G, 'warn'); }
    if (fr.burned !== true && fr.doneness >= TUNE.burnAt) { fr.burned = true; popup(G, 'fry.fryer', '탄 냄새가 나요…', 'warn'); sfx(G, 'burn'); }
  }

  if (G.mode === 'day') {
    for (const o of G.orders) {
      if (o.state !== 'active') continue;
      o.timeLeft -= dt;
      if (o.timeLeft <= 0) {
        o.state = 'left';
        G.stats.missed++;
        G.log.push({ t: G.time, type: 'miss', orderId: o.id, menu: o.menu, slot: o.slot });
        fx(G, 'leave', { slot: o.slot });
        sfx(G, 'leave');
        popup(G, 'cust.' + o.slot, '손님이 가버렸어요…', 'bad');
      }
    }
    const active = G.orders.filter((o) => o.state === 'active').length;
    if (G.pending.length && active < G.activeMax) {
      G.arriveTimer -= dt;
      if (G.arriveTimer <= 0) {
        if (spawnOrder(G)) G.arriveTimer = TUNE.nextDelay; else G.arriveTimer = 0.5;
      }
    }
    const anyActive = G.orders.some((o) => o.state === 'active');
    if (!G.pending.length && !anyActive) {
      if (G.settleTimer == null) G.settleTimer = TUNE.settleDelay;
      else {
        G.settleTimer -= dt;
        if (G.settleTimer <= 0) finishDay(G);
      }
    }
  }
}

function finishDay(G) {
  G.mode = 'settle';
  const s = G.stats;
  const perfectRate = s.served > 0 ? s.perfect / s.served : 0;
  const prev = { ...G.records };
  const rec = { ...prev, plays: (prev.plays || 0) + 1 };
  const newBestSales = s.sales > (prev.bestSales || 0);
  const newBestRate = s.served > 0 && perfectRate > (prev.bestPerfectRate || 0) / 100;
  if (newBestSales) rec.bestSales = s.sales;
  if (newBestRate) rec.bestPerfectRate = Math.round(perfectRate * 100);
  rec.bestDay = Math.max(prev.bestDay || 0, G.day);
  G.records = rec; saveRecords(rec);
  G.lastResult = {
    day: G.day, ordered: s.ordered, served: s.served, perfect: s.perfect, good: s.good, missed: s.missed,
    base: s.base, tips: s.tips, sales: s.sales, perfectRate,
    newBestSales, newBestRate, prevBest: prev, records: rec,
  };
  G.log.push({ t: G.time, type: 'settle', ...G.lastResult, records: undefined });
  emit(G, { t: 'settle' });
}

// ---------------- 애니메이션 완료 ----------------
function completeAnim(G, key, kind) {
  if (key === 'tteok') {
    const st = G.stations.tteok;
    if (kind === 'sauce') { st.sauce = 1; st.step = 'stir'; sfx(G, 'done'); popup(G, 'tteok.pan', '이제 휘저어요!', 'info'); }
    else if (kind === 'scoop') { st.step = 'plated'; st.quality = tteokQ(st); fx(G, 'plated', { station: 'tteok' }); sfx(G, 'plate'); }
  } else if (key === 'fish') {
    const st = G.stations.fish;
    if (kind === 'cup') { st.step = 'in_cup'; popup(G, 'fish.cup', '솥에서 컵으로 드래그!', 'info'); }
    else if (kind === 'broth') { st.step = 'plated'; st.quality = fishQ(st); fx(G, 'plated', { station: 'fish' }); sfx(G, 'plate'); }
  } else if (key === 'fry') {
    const st = G.stations.fry;
    if (kind === 'dip') { st.step = 'coated'; popup(G, 'fry.fryer', '튀김솥으로 끌어 넣어요', 'info'); }
    else if (kind === 'drop') { st.step = 'frying'; sfx(G, 'sizzle'); }
    else if (kind === 'lift') { st.step = 'shaking'; st.shakes = 0; st.drain = 0; popup(G, 'fry.fryer', '좌우로 흔들어 기름을 털어요', 'info'); }
    else if (kind === 'plate') { st.step = 'plated'; st.quality = fryQ(st); fx(G, 'plated', { station: 'fry' }); sfx(G, 'plate'); }
  }
}

// ---------------- 품질 ----------------
export function countAdded(st) { return TTEQ_ING.filter((k) => st.added[k]).length; }

export function donenessQ(d) {
  const lo = TUNE.perfectLo, hi = TUNE.perfectHi, burn = TUNE.burnAt;
  if (d < lo) return clamp(0.35 + 0.65 * (d / lo), 0, 1);
  if (d <= hi) return 1;
  if (d <= burn) return 1 - 0.5 * ((d - hi) / (burn - hi));
  return Math.max(0.15, 0.5 - 0.35 * ((d - burn) / 0.25));
}
function tteokQ(st) {
  const ing = countAdded(st) / 3;
  const stirQ = st.stir >= TUNE.stirLo ? 1 : clamp(0.6 + 0.4 * (st.stir / TUNE.stirLo), 0, 1);
  return clamp(0.3 * ing + 0.2 * clamp(st.sauce, 0, 1) + 0.5 * stirQ, 0, 1);
}
function fishQ(st) { return clamp(0.75 * donenessQ(st.doneness) + 0.25 * clamp(st.broth, 0, 1), 0, 1); }
function fryQ(st) { return clamp(0.55 * donenessQ(st.doneness) + 0.2 * clamp(st.drain, 0, 1) + 0.25, 0, 1); }
export function gradeOf(q) { return q >= TUNE.gradePerfect ? 'perfect' : q >= TUNE.gradeGood ? 'good' : 'ok'; }

// ---------------- 단계 안내 (HUD 독·힌트) ----------------
export function stepInfo(G, key) {
  const st = G.stations[key];
  const a = st.anim;
  if (key === 'tteok') {
    switch (st.step) {
      case 'ingredients': { const n = countAdded(st); return { step: '① 재료 넣기', detail: `${n}/3`, pct: n / 3, hint: `재료통에서 떡·어묵·대파를 잡아 철판으로 끌어 넣어요 (${n}/3)` }; }
      case 'sauce': return { step: '② 소스 붓기', detail: a ? '붓는 중…' : '대기', pct: a ? a.t / a.dur : 0, hint: '고추장 통을 잡아 철판 위로 끌어가요' };
      case 'stir': return { step: '③ 휘젓기', detail: `${Math.round(st.stir * 100)}%`, pct: st.stir, hint: '철판 위를 드래그해서 빙글빙글 휘저어요' };
      case 'plate': return { step: '④ 접시에 담기', detail: '다 됐어요', pct: 1, hint: '철판을 잡고 앞의 초록 접시로 끌면 떡볶이가 담겨요' };
      case 'plated': return { step: '⑤ 서빙', detail: '완성', pct: 1, ready: true, hint: '떡볶이 접시를 잡아 손님에게 끌어요' };
    }
  }
  if (key === 'fish') {
    if (a && a.kind === 'dip') return { step: '① 꼬치 담그기', detail: '…', pct: a.t / a.dur, hint: '어묵 꼬치를 육수에 담그는 중…' };
    if (a && a.kind === 'lift') return { step: '꼬치 건지기', detail: '…', pct: a.t / a.dur, hint: '꼬치를 들어올리는 중…' };
    if (a && a.kind === 'cup') return { step: '③ 종이컵에 담기', detail: '…', pct: a.t / a.dur, hint: '꼬치를 컵에 담는 중…' };
    if (a && a.kind === 'broth') return { step: '④ 육수 붓기', detail: '…', pct: a.t / a.dur, hint: '국자로 육수를 붓는 중…' };
    switch (st.step) {
      case 'empty': return { step: '① 꼬치 꺼내기', detail: '대기', pct: 0, hint: '꼬치를 잡아 솥으로 끌어 담가요' };
      case 'cooking': return { step: '② 익히기', detail: `${Math.round(clamp(st.doneness, 0, 1.3) * 100)}%`, pct: clamp(st.doneness, 0, 1), hint: '초록 구간에서 솥을 탭(또는 위로 드래그)해 건져요' };
      case 'lifted': return { step: '③ 종이컵에 담기', detail: '건졌어요', pct: 1, hint: '꼬치를 잡아 앞의 종이컵으로 끌어요' };
      case 'in_cup': return { step: '④ 육수 붓기', detail: '대기', pct: 1, hint: '어묵 솥을 잡고 종이컵으로 끌면 육수가 담겨요' };
      case 'plated': return { step: '⑤ 서빙', detail: '완성', pct: 1, ready: true, hint: '어묵 종이컵을 잡아 손님에게 끌어요' };
    }
  }
  if (key === 'fry') {
    if (a && a.kind === 'dip') return { step: '① 반죽 입히기', detail: '…', pct: a.t / a.dur, hint: '반죽 옷을 입히는 중…' };
    if (a && a.kind === 'drop') return { step: '② 기름에 넣기', detail: '…', pct: a.t / a.dur, hint: '기름에 넣는 중…' };
    if (a && a.kind === 'lift') return { step: '꼬치 건지기', detail: '…', pct: a.t / a.dur, hint: '채반으로 건져올리는 중…' };
    if (a && a.kind === 'plate') return { step: '⑤ 접시에 담기', detail: '…', pct: a.t / a.dur, hint: '접시에 담는 중…' };
    switch (st.step) {
      case 'empty': return { step: '① 재료 고르기', detail: '대기', pct: 0, hint: '주문한 재료를 잡아 반죽 그릇으로 끌어요' };
      case 'coated': return { step: '② 기름에 넣기', detail: '반죽 완료', pct: 1, hint: '반죽 묻은 재료를 튀김솥으로 끌어 넣어요' };
      case 'frying': return { step: '③ 튀기기', detail: `${Math.round(clamp(st.doneness, 0, 1.3) * 100)}%`, pct: clamp(st.doneness, 0, 1), hint: '초록 구간에서 솥을 탭(또는 위로 드래그)해 건져요' };
      case 'shaking': return { step: '④ 기름 털기', detail: `${st.shakes}/${TUNE.shakesNeeded}`, pct: st.shakes / TUNE.shakesNeeded, hint: '솥을 좌우로 드래그하거나 탭해서 채반을 흔들어요' };
      case 'drained': return { step: '⑤ 접시에 담기', detail: '다 됐어요', pct: 1, hint: '채반을 잡아 앞의 초록 접시로 끌어요' };
      case 'plated': return { step: '⑥ 서빙', detail: '완성', pct: 1, ready: true, hint: '튀김 접시를 잡아 손님에게 끌어요' };
    }
  }
  return { step: '', detail: '', pct: 0, hint: '' };
}

// ---------------- 탭 조작 ----------------
export function tap(G, key) {
  if (G.mode !== 'day' && G.mode !== 'practice') return false;
  if (!key) return false;
  const [stKey, ...rest] = key.split(':');
  const sub = rest.join(':');
  if (stKey === 'tteok') return tapTteok(G, sub);
  if (stKey === 'fish') return tapFish(G, sub);
  if (stKey === 'fry') return tapFry(G, sub);
  return false;
}

function nudge(G, station, text) {
  const k = station === 'tteok' ? 'tteok.pan' : station === 'fish' ? 'fish.pot' : 'fry.fryer';
  popup(G, k, text, 'warn'); sfx(G, 'nope');
}
function hintNow(G, station) { nudge(G, station, stepInfo(G, station).hint); }

function tapTteok(G, sub) {
  const st = G.stations.tteok;
  if (st.anim) return false;
  if (sub.startsWith('tray:')) {
    const item = sub.slice(5);
    G.focus = 'tteok';
    if (st.step !== 'ingredients') { nudge(G, 'tteok', st.step === 'plated' ? '접시를 손님에게 드래그!' : '재료는 다 넣었어요'); return false; }
    if (st.added[item]) { nudge(G, 'tteok', '이미 넣었어요'); return false; }
    st.added[item] = true;
    sfx(G, 'pick'); fx(G, 'toss', { station: 'tteok', item });
    G.log.push({ t: G.time, type: 'add', item });
    if (countAdded(st) === 3) { st.step = 'sauce'; sfx(G, 'ready'); popup(G, 'tteok.sauce', '재료 완성! 소스를 부어요', 'info'); }
    return true;
  }
  if (sub === 'sauce') {
    G.focus = 'tteok';
    if (st.step !== 'sauce') { hintNow(G, 'tteok'); return false; }
    st.anim = { kind: 'sauce', t: 0, dur: TUNE.pourSauceDur };
    sfx(G, 'pour'); fx(G, 'saucePour');
    G.log.push({ t: G.time, type: 'sauce' });
    return true;
  }
  if (sub === 'pan') {
    if (st.step === 'plate') return doScoop(G);
    if (st.step === 'stir') { popup(G, 'tteok.pan', '철판 위를 드래그해서 휘저어요', 'info'); return false; }
    hintNow(G, 'tteok'); return false;
  }
  if (sub === 'plate') {
    if (st.step === 'plate') return doScoop(G);
    if (st.step === 'plated') { nudge(G, 'tteok', '손님에게 드래그해서 서빙해요'); return false; }
    hintNow(G, 'tteok'); return false;
  }
  return false;
}

export function doScoop(G) {
  const st = G.stations.tteok;
  if (st.step !== 'plate' || st.anim) return false;
  st.anim = { kind: 'scoop', t: 0, dur: TUNE.scoopDur };
  sfx(G, 'scoop'); fx(G, 'scoop');
  G.focus = 'tteok';
  G.log.push({ t: G.time, type: 'scoop' });
  return true;
}

/** 떡볶이 휘젓기 — 드래그로 쓸린 각도(라디안)를 전달한다 */
export function stirMove(G, dAng) {
  const st = G.stations.tteok;
  if (G.mode !== 'day' && G.mode !== 'practice') return;
  if (st.step !== 'stir' || st.anim) return;
  if (!(dAng > 0)) return;
  st.stir = clamp(st.stir + dAng / (Math.PI * 2 * TUNE.stirTurnsFull), 0, 1);
  G.focus = 'tteok';
  if (st.stir >= TUNE.stirNeeded) {
    st.step = 'plate';
    sfx(G, 'done'); fx(G, 'stirDone');
    popup(G, 'tteok.plate', '다 됐어요! 접시로 퍼 담아요', 'good');
    G.log.push({ t: G.time, type: 'stirDone', stir: +st.stir.toFixed(3) });
  }
}

function tapFish(G, sub) {
  const st = G.stations.fish;
  if (st.anim) return false;
  G.focus = 'fish';
  if (sub === 'tray') {
    if (st.step !== 'empty') { hintNow(G, 'fish'); return false; }
    st.step = 'cooking'; st.doneness = 0; st.warned = false; st.burned = false;
    st.anim = { kind: 'dip', t: 0, dur: TUNE.dipSkewerDur };
    sfx(G, 'pick'); fx(G, 'skewerDip');
    G.log.push({ t: G.time, type: 'skewerIn' });
    return true;
  }
  if (sub === 'pot') {
    if (st.step === 'cooking') return liftFish(G);
    if (st.step === 'in_cup') { popup(G, 'fish.cup', '솥에서 컵으로 드래그해 육수를 부어요', 'info'); return false; }
    if (st.step === 'plated') { nudge(G, 'fish', '손님에게 드래그해서 서빙해요'); return false; }
    hintNow(G, 'fish'); return false;
  }
  if (sub === 'cup') {
    if (st.step === 'lifted') { st.anim = { kind: 'cup', t: 0, dur: TUNE.cupDur }; sfx(G, 'clink'); fx(G, 'cupIn'); G.log.push({ t: G.time, type: 'cupIn' }); return true; }
    if (st.step === 'in_cup') { popup(G, 'fish.cup', '솥에서 컵으로 드래그해 육수를 부어요', 'info'); return false; }
    if (st.step === 'plated') { nudge(G, 'fish', '손님에게 드래그해서 서빙해요'); return false; }
    hintNow(G, 'fish'); return false;
  }
  return false;
}

export function liftFish(G) {
  const st = G.stations.fish;
  if (G.mode !== 'day' && G.mode !== 'practice') return false;
  if (st.step !== 'cooking' || st.anim) return false;
  if (st.doneness < TUNE.liftMin) { popup(G, 'fish.pot', '아직 덜 익었어요! 조금만 더', 'warn'); sfx(G, 'nope'); return false; }
  st.step = 'lifted';
  st.anim = { kind: 'lift', t: 0, dur: TUNE.liftDur };
  sfx(G, 'lift'); fx(G, 'liftSkewer');
  G.log.push({ t: G.time, type: 'liftFish', doneness: +st.doneness.toFixed(3) });
  return true;
}

export function doBroth(G) {
  const st = G.stations.fish;
  if (G.mode !== 'day' && G.mode !== 'practice') return false;
  if (st.step !== 'in_cup' || st.anim) return false;
  st.broth = 1;
  st.anim = { kind: 'broth', t: 0, dur: TUNE.brothDur };
  sfx(G, 'pour'); fx(G, 'brothPour');
  G.log.push({ t: G.time, type: 'brothPour' });
  return true;
}

function tapFry(G, sub) {
  const st = G.stations.fry;
  if (st.anim) return false;
  G.focus = 'fry';
  if (sub.startsWith('tray:')) {
    const v = sub.slice(5);
    if (st.step !== 'empty') { hintNow(G, 'fry'); return false; }
    if (!FRY_VARIANTS[v]) return false;
    st.variant = v;
    st.anim = { kind: 'dip', t: 0, dur: TUNE.dipFryDur };
    sfx(G, 'pick'); fx(G, 'dipFry', { variant: v });
    G.log.push({ t: G.time, type: 'pickFry', variant: v });
    return true;
  }
  if (sub === 'fryer') {
    if (st.step === 'coated') { st.anim = { kind: 'drop', t: 0, dur: TUNE.dropDur }; sfx(G, 'drop'); fx(G, 'dropFry'); G.log.push({ t: G.time, type: 'dropFry' }); return true; }
    if (st.step === 'frying') return liftFry(G);
    if (st.step === 'shaking') return shake(G);
    if (st.step === 'drained') { popup(G, 'fry.plate', '채반을 접시로 끌어요', 'info'); return false; }
    hintNow(G, 'fry'); return false;
  }
  if (sub === 'plate') {
    if (st.step === 'drained') { plateFry(G); return true; }
    if (st.step === 'shaking') { popup(G, 'fry.fryer', '먼저 흔들어 기름을 털어요', 'info'); sfx(G, 'nope'); return false; }
    if (st.step === 'plated') { nudge(G, 'fry', '손님에게 드래그해서 서빙해요'); return false; }
    hintNow(G, 'fry'); return false;
  }
  return false;
}

export function liftFry(G) {
  const st = G.stations.fry;
  if (G.mode !== 'day' && G.mode !== 'practice') return false;
  if (st.step !== 'frying' || st.anim) return false;
  if (st.doneness < TUNE.liftMin) { popup(G, 'fry.fryer', '아직 덜 익었어요! 조금만 더', 'warn'); sfx(G, 'nope'); return false; }
  st.step = 'lifting';
  st.anim = { kind: 'lift', t: 0, dur: TUNE.liftBasketDur };
  sfx(G, 'lift'); fx(G, 'liftBasket');
  G.log.push({ t: G.time, type: 'liftFry', doneness: +st.doneness.toFixed(3) });
  return true;
}

export function shake(G) {
  const st = G.stations.fry;
  if (G.mode !== 'day' && G.mode !== 'practice') return false;
  if (st.step !== 'shaking' || st.anim) return false;
  st.shakes++;
  st.drain = Math.min(1, st.shakes / TUNE.shakesNeeded);
  sfx(G, 'shake'); fx(G, 'shake', { n: st.shakes });
  G.log.push({ t: G.time, type: 'shake', n: st.shakes });
  if (st.shakes >= TUNE.shakesNeeded) {
    st.step = 'drained';
    sfx(G, 'done'); popup(G, 'fry.plate', '기름 다 뺐어요! 접시에 담아요', 'good');
  }
  return true;
}

export function plateFry(G) {
  const st = G.stations.fry;
  if (st.step !== 'drained' || st.anim) return false;
  st.anim = { kind: 'plate', t: 0, dur: TUNE.plateFryDur };
  sfx(G, 'plate'); fx(G, 'plateFry');
  return true;
}

// ---------------- 서빙 ----------------
export function serveTo(G, station, slot) {
  if (G.mode !== 'day' && G.mode !== 'practice') return { ok: false, reason: 'mode' };
  const st = G.stations[station];
  if (!st || st.step !== 'plated') return { ok: false, reason: 'not-plated' };
  if (slot == null || slot < 0) return { ok: false, reason: 'no-target' };
  const order = G.orders.find((o) => o.state === 'active' && o.slot === slot);
  if (!order) { popup(G, 'cust.' + slot, '이 손님은 주문이 없어요', 'warn'); sfx(G, 'nope'); return { ok: false, reason: 'no-order' }; }
  const variantOk = station !== 'fry' || !order.variant || order.variant === st.variant;
  if (order.menu !== station || !variantOk) {
    let want = MENUS[order.menu].name;
    if (order.menu === 'fry' && order.variant) want = FRY_VARIANTS[order.variant].name;
    popup(G, 'cust.' + slot, `다른 주문이에요! (${want})`, 'warn'); sfx(G, 'nope');
    return { ok: false, reason: 'mismatch' };
  }
  const q = st.quality;
  const grade = gradeOf(q);
  let price = MENUS[station].price;
  if (station === 'fry' && st.variant) price = FRY_VARIANTS[st.variant].price;
  const tip = grade === 'perfect' ? TUNE.tipPerfect : grade === 'good' ? TUNE.tipGood : 0;
  const total = price + tip;
  G.stats.served++; G.stats.base += price; G.stats.tips += tip; G.stats.sales += total;
  if (grade === 'perfect') G.stats.perfect++; else if (grade === 'good') G.stats.good++;
  G.log.push({ t: G.time, type: 'serve', station, slot, q: +q.toFixed(3), grade, price, tip, variant: st.variant || null, orderId: order.id, practice: G.practice });
  if (!G.practice) { order.state = 'served'; order.servedAt = G.time; }
  sfx(G, grade === 'perfect' ? 'perfect' : grade === 'good' ? 'good' : 'serve');
  fx(G, 'serve', { station, slot, grade });
  const label = grade === 'perfect' ? `완벽! +${total.toLocaleString()}원` : grade === 'good' ? `좋아요! +${total.toLocaleString()}원` : `아쉬워요… +${total.toLocaleString()}원`;
  popup(G, 'cust.' + slot, label, grade === 'perfect' ? 'perfect' : grade === 'good' ? 'good' : 'ok');
  if (G.practice) {
    const rec = G.records;
    rec.practiceServed = (rec.practiceServed || 0) + 1;
    if (grade === 'perfect') rec.practicePerfect = (rec.practicePerfect || 0) + 1;
    saveRecords(rec);
  }
  G.stations[station] = newStation(station);
  G.lastServe = { station, grade, q, total, tip, price, at: G.time };
  return { ok: true, grade, q, price, tip, total };
}

/** 지금 만든 요리가 이 손님 주문과 맞는지 (말풍선 강조용) */
export function platedMatches(G, slot) {
  const order = G.orders.find((o) => o.state === 'active' && o.slot === slot);
  if (!order) return null;
  for (const k of STATION_KEYS) {
    const st = G.stations[k];
    if (st.step === 'plated' && order.menu === k && (k !== 'fry' || !order.variant || order.variant === st.variant)) return k;
  }
  return null;
}
