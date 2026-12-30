// 하단 큰 재료·조리 버튼: 3D 조리대를 직접 누르기 어려워도 끝까지 요리할 수 있게 한다
import * as Game from './game.js';
import { FRY_VARIANTS, FRY_VARIANT_KEYS, TUNE, TTEQ_ING, TTEQ_ING_NAMES } from './config.js';

const svg = (body) => `<svg viewBox="0 0 48 48" aria-hidden="true">${body}</svg>`;
const ICON = {
  rice: svg('<g fill="#fffdf6" stroke="#c9bfa8" stroke-width="1.5"><rect x="6" y="10" width="30" height="9" rx="4.5" transform="rotate(-14 21 14)"/><rect x="12" y="20" width="30" height="9" rx="4.5" transform="rotate(8 27 24)"/><rect x="7" y="30" width="30" height="9" rx="4.5" transform="rotate(-6 22 34)"/></g>'),
  fish: svg('<g fill="#e8b866" stroke="#a9762c" stroke-width="1.5"><path d="M6 12h22l-6 18H6z"/><path d="M20 22h22v18H14z"/></g>'),
  onion: svg('<g fill="none" stroke="#57b23a" stroke-width="5"><circle cx="15" cy="16" r="7"/><circle cx="32" cy="22" r="7"/><circle cx="20" cy="34" r="7"/></g>'),
  gimmari: svg('<g fill="#2f3a22" stroke="#d99a34" stroke-width="3"><rect x="6" y="11" width="36" height="11" rx="5.5"/><rect x="6" y="27" width="36" height="11" rx="5.5"/></g>'),
  ojingeo: svg('<g fill="none" stroke="#f3b9a4" stroke-width="7"><ellipse cx="18" cy="18" rx="10" ry="8"/><ellipse cx="30" cy="31" rx="10" ry="8"/></g>'),
  mandu: svg('<path d="M4 32C8 10 40 10 44 32c-12 8-28 8-40 0z" fill="#f6dca6" stroke="#b98a45" stroke-width="2"/><path d="M11 24l4 5M20 19l2 7M29 19l-1 7M37 24l-4 5" stroke="#b98a45" stroke-width="2"/>'),
};
const act = (id, label, extra = {}) => ({ id, label, ...extra });

export function actionsFor(G) {
  const k = G.focus, st = G.stations[k];
  if (st.anim) return [act('wait', '하는 중…', { off: true })];
  if (st.step === 'plated') {
    const slot = [0, 1, 2].find((i) => Game.platedMatches(G, i) === k);
    const out = slot == null ? [act('wait', '주문한 손님이 없어요', { off: true })] : [act('serve', '손님에게 내기', { slot, go: true })];
    out.push(act('trash', '버리기', { sub: true }));
    return out;
  }
  if (k === 'tteok') {
    if (st.step === 'ingredients') return TTEQ_ING.map((i) => act('tap:tteok:tray:' + i, TTEQ_ING_NAMES[i], { icon: ICON[i], done: st.added[i], off: st.added[i] }));
    if (st.step === 'sauce') return [act('tap:tteok:sauce', '고추장 소스 붓기', { go: true })];
    if (st.step === 'stir') return [act('stir', '꾹 눌러서 휘젓기', { go: true, hold: true })];
    return [act('tap:tteok:plate', '접시에 퍼 담기', { go: true })];
  }
  if (k === 'fish') {
    if (st.step === 'empty') return [act('tap:fish:tray', '어묵 꼬치 담그기', { icon: ICON.fish, go: true })];
    if (st.step === 'cooking') return [act('tap:fish:pot', cookLabel(st), { go: st.doneness >= TUNE.perfectLo, off: st.doneness < TUNE.liftMin, hot: st.doneness > TUNE.perfectHi })];
    if (st.step === 'lifted') return [act('tap:fish:cup', '종이컵에 담기', { go: true })];
    return [act('broth', '육수 붓기', { go: true })];
  }
  if (st.step === 'empty') {
    const wanted = new Set(G.orders.filter((o) => o.state === 'active' && o.menu === 'fry').map((o) => o.variant));
    return FRY_VARIANT_KEYS.map((v) => act('tap:fry:tray:' + v, FRY_VARIANTS[v].name, { icon: ICON[v], want: wanted.has(v) }));
  }
  if (st.step === 'coated') return [act('tap:fry:fryer', '기름에 넣기', { go: true })];
  if (st.step === 'frying') return [act('tap:fry:fryer', cookLabel(st), { go: st.doneness >= TUNE.perfectLo, off: st.doneness < TUNE.liftMin, hot: st.doneness > TUNE.perfectHi })];
  if (st.step === 'shaking') return [act('tap:fry:fryer', `기름 털기 ${st.shakes}/${TUNE.shakesNeeded}`, { go: true })];
  return [act('tap:fry:plate', '접시에 담기', { go: true })];
}
function cookLabel(st) {
  if (st.doneness < TUNE.liftMin) return '익는 중…';
  if (st.doneness < TUNE.perfectLo) return '조금 더 익히면 좋아요';
  if (st.doneness <= TUNE.perfectHi) return '지금 건지기!';
  return '빨리 건지기!';
}

export function createActions(root, G, ctl) {
  let sig = '', list = [], holding = false;
  function run(a) {
    if (!a || a.off) return;
    if (a.id.startsWith('tap:')) Game.tap(G, a.id.slice(4));
    else if (a.id === 'serve') Game.serveTo(G, G.focus, a.slot);
    else if (a.id === 'broth') Game.doBroth(G);
    else if (a.id === 'trash') G.stations[G.focus] = Game.newStation(G.focus);
  }
  function release() { if (holding) { holding = false; ctl.mode = null; } }
  root.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const a = list[+b.dataset.i];
    if (a && a.hold) { e.preventDefault(); holding = true; ctl.mode = 'stir'; }
  });
  root.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { const a = list[+b.dataset.i]; if (a && !a.hold) run(a); } });
  for (const ev of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(ev, release);
  root.addEventListener('contextmenu', (e) => e.preventDefault());

  return function update(dt) {
    const playing = G.mode === 'day' || G.mode === 'practice';
    if (holding && playing && G.focus === 'tteok' && G.stations.tteok.step === 'stir') {
      ctl.mode = 'stir'; ctl.stirAngle += dt * 4.5; Game.stirMove(G, dt * 4.5);
    } else release();
    list = playing ? actionsFor(G) : [];
    const next = JSON.stringify(list);
    if (next === sig) return;
    sig = next;
    root.innerHTML = list.map((a, i) => `<button type="button" data-i="${i}" data-act="${a.id}" class="act${a.go ? ' go' : ''}${a.hot ? ' hot' : ''}${a.done ? ' done' : ''}${a.want ? ' want' : ''}${a.sub ? ' sub' : ''}"${a.off ? ' disabled' : ''}>${a.icon || ''}<span>${a.done ? '✓ ' : ''}${a.label}</span>${a.want ? '<em>주문</em>' : ''}</button>`).join('');
  };
}
