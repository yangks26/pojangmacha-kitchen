// 🍢 포장마차 주방 시뮬레이터 — 진입점: 입력 컨트롤러 + rAF 루프 + 이벤트 배선 + 테스트 훅
import { BUILD, STATION_KEYS } from './config.js';
import * as Game from './game.js';
import { createWorld } from './world.js';
import { createAudio } from './audio.js';
import { createUI } from './ui.js';

const canvas = document.getElementById('gl');
const G = Game.newGame();
let leaveUntil = 0;
const world = createWorld(canvas);
const audio = createAudio();
const ui = createUI({
  onStart: () => startMode('day'),
  onPractice: () => startMode('practice'),
  onRetry: () => startMode('day'),
  onNextDay: () => { audio.unlock(); audio.play('click'); Game.startDay(G, Math.min(5, G.day + 1)); resetCtl(); ui.showSettle(false); },
  onHome: () => {
    // 영업 중에는 실수로 나가지 않게 한 번 더 누르게 한다
    if (G.mode === 'day' && performance.now() > leaveUntil) { leaveUntil = performance.now() + 5000; ui.flashHint('한 번 더 누르면 영업을 그만두고 나가요', 5000); return; }
    goHome();
  },
  onMute: () => { audio.unlock(); audio.setMute(!audio.isMuted()); ui.setMuteIcon(audio.isMuted()); if (!audio.isMuted()) audio.play('click'); },
});

const ctl = {
  inside: false, ptr: { x: 0, y: 0 }, ndc: { x: 0, y: 0 }, ptrWorld: null,
  down: false, downPtr: { x: 0, y: 0 }, downHit: null, downSt: null, moveDist: 0,
  hoverKey: null,
  pick: null,
  place: null, // 끌어다 놓을 목적지
  mode: null, // pick | stir | scoopDrag | brothDrag | liftDrag | shake | carry
  carry: null, carryPos: null,
  stirLast: 0, stirAngle: 0,
  shakeAcc: 0, shakeSign: 0,
  liftHandled: false, hoverSlot: -1,
};
let lastPtr = { x: 0, y: 0 };
let readyFlag = false;

function activeMode() { return G.mode === 'day' || G.mode === 'practice'; }
function resetCtl() { ctl.mode = null; ctl.pick = null; ctl.down = false; ctl.carry = null; ctl.carryPos = null; ctl.hoverKey = null; ctl.hoverSlot = -1; ctl.downHit = null; ctl.downSt = null; }

function startMode(mode) {
  audio.unlock(); audio.play('click');
  resetCtl();
  if (mode === 'day') Game.startDay(G, G.day); else Game.startPractice(G);
  ui.showLobby(false); ui.showSettle(false); ui.showHUD(true);
  drainEvents();
}
function goHome() {
  audio.play('click');
  Game.goLobby(G); resetCtl();
  ui.showSettle(false); ui.showHUD(false); ui.setBest(G.records); ui.showLobby(true);
}

// 아래 카드를 누르면 그 화구의 재료통을 꺼낸다
for (const c of document.querySelectorAll('#dock .card')) c.addEventListener('click', () => { if (activeMode()) { G.focus = c.dataset.st; audio.unlock(); audio.play('click'); } });

// ---------------- 포인터 입력 ----------------
function setPtr(e) {
  const r = canvas.getBoundingClientRect();
  const x = e.clientX - r.left, y = e.clientY - r.top;
  ctl.ptr.x = x; ctl.ptr.y = y;
  ctl.ndc.x = (x / r.width) * 2 - 1; ctl.ndc.y = -(y / r.height) * 2 + 1;
  const v = world.rayPlane(x, y, 1.02);
  if (v) ctl.ptrWorld = v;
}
function clampCarry() {
  if (!ctl.carryPos) return;
  ctl.carryPos.x = Math.max(-1.2, Math.min(1.2, ctl.carryPos.x));
  ctl.carryPos.z = Math.max(-1.5, Math.min(0.02, ctl.carryPos.z));
  ctl.carryPos.y = 1.12;
}

function onDown(e) {
  if (e.target !== canvas) return;
  audio.unlock();
  if (!activeMode()) return;
  e.preventDefault();
  try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  setPtr(e);
  ctl.inside = true; lastPtr = { x: ctl.ptr.x, y: ctl.ptr.y };
  ctl.down = true; ctl.downPtr = { x: ctl.ptr.x, y: ctl.ptr.y }; ctl.moveDist = 0; ctl.liftHandled = false;
  const hit = world.pick(ctl.ptr.x, ctl.ptr.y);
  ctl.downHit = hit;
  ctl.downSt = hit ? hit.split(':')[0] : null;
  ctl.mode = null; ctl.carry = null; ctl.hoverSlot = -1;
  const T = G.stations.tteok, F = G.stations.fish, R = G.stations.fry;
  if (hit && G.stations[ctl.downSt]) G.focus = ctl.downSt;
  // 손에 든 꼬치·반죽 재료·채반은 어디를 잡아도 목적지까지 끌 수 있다
  const fk = G.focus;
  if (!hit || ctl.downSt === fk) {
    ctl.place = fk === 'fish' && F.step === 'lifted' && !F.anim ? 'fish.cup' : fk === 'fry' && R.step === 'coated' && !R.anim ? 'fry.fryer' : fk === 'fry' && R.step === 'drained' && !R.anim ? 'fry.plate' : null;
    if (ctl.place) { ctl.mode = 'place'; audio.play('pick'); return; }
  }
  if (!hit) return;
  const stKey = ctl.downSt;
  const sub = hit.slice(hit.indexOf(':') + 1);
  const fromTub = (stKey === 'tteok' && ((sub.startsWith('tray:') && T.step === 'ingredients' && !T.added[sub.slice(5)]) || (sub === 'sauce' && T.step === 'sauce')) && !T.anim)
    || (stKey === 'fish' && sub === 'tray' && F.step === 'empty' && !F.anim)
    || (stKey === 'fry' && sub.startsWith('tray:') && R.step === 'empty' && !R.anim);
  if (fromTub) { ctl.mode = 'pick'; ctl.pick = hit; G.focus = stKey; audio.play('pick'); }
  else if (stKey === 'tteok' && sub === 'plate' && T.step === 'plated') { ctl.mode = 'carry'; ctl.carry = 'tteok'; }
  else if (stKey === 'fish' && sub === 'cup' && F.step === 'plated') { ctl.mode = 'carry'; ctl.carry = 'fish'; }
  else if (stKey === 'fry' && sub === 'plate' && R.step === 'plated') { ctl.mode = 'carry'; ctl.carry = 'fry'; }
  else if (stKey === 'tteok' && sub === 'pan' && T.step === 'stir' && !T.anim) {
    ctl.mode = 'stir';
    const c = world.screenOf('tteok.pan');
    ctl.stirLast = Math.atan2(ctl.ptr.y - c.y, ctl.ptr.x - c.x); ctl.stirAngle = ctl.stirLast;
  } else if (stKey === 'tteok' && sub === 'pan' && T.step === 'plate' && !T.anim) ctl.mode = 'scoopDrag';
  else if (stKey === 'fish' && sub === 'pot' && F.step === 'in_cup' && !F.anim) ctl.mode = 'brothDrag';
  else if (stKey === 'fish' && sub === 'pot' && F.step === 'cooking' && !F.anim) ctl.mode = 'liftDrag';
  else if (stKey === 'fry' && sub === 'fryer' && R.step === 'frying' && !R.anim) ctl.mode = 'liftDrag';
  else if (stKey === 'fry' && sub === 'fryer' && R.step === 'shaking' && !R.anim) { ctl.mode = 'shake'; ctl.shakeAcc = 0; ctl.shakeSign = 0; }
  if (ctl.mode === 'carry') { ctl.carryPos = world.rayPlane(ctl.ptr.x, ctl.ptr.y, 1.12); clampCarry(); }
}

function onMove(e) {
  if (e.target !== canvas && !ctl.down) { ctl.inside = false; return; }
  setPtr(e); ctl.inside = true;
  if (!ctl.down) {
    ctl.hoverKey = activeMode() ? world.pick(ctl.ptr.x, ctl.ptr.y) : null;
    return;
  }
  const dx = ctl.ptr.x - lastPtr.x, dy = ctl.ptr.y - lastPtr.y;
  lastPtr = { x: ctl.ptr.x, y: ctl.ptr.y };
  ctl.moveDist += Math.hypot(dx, dy);
  if (!ctl.mode) return;
  if (ctl.mode === 'stir') {
    const c = world.screenOf('tteok.pan');
    const ang = Math.atan2(ctl.ptr.y - c.y, ctl.ptr.x - c.x);
    let d = ang - ctl.stirLast;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    ctl.stirLast = ang; ctl.stirAngle = ang;
    if (G.stations.tteok.step === 'stir') Game.stirMove(G, Math.abs(d));
    if (G.stations.tteok.step !== 'stir') ctl.mode = null;
  } else if (ctl.mode === 'liftDrag') {
    if (ctl.downPtr.y - ctl.ptr.y > 26 && !ctl.liftHandled) {
      ctl.liftHandled = true;
      if (ctl.downSt === 'fish') Game.liftFish(G); else if (ctl.downSt === 'fry') Game.liftFry(G);
      ctl.mode = null;
    }
  } else if (ctl.mode === 'shake') {
    ctl.shakeAcc += Math.abs(dx);
    const sign = dx > 0 ? 1 : dx < 0 ? -1 : 0;
    if (sign !== 0 && ctl.shakeSign === 0) ctl.shakeSign = sign;
    else if (sign !== 0 && sign !== ctl.shakeSign) {
      if (ctl.shakeAcc >= 14) {
        if (G.stations.fry.step === 'shaking') Game.shake(G);
        ctl.shakeAcc = 0;
        if (G.stations.fry.step !== 'shaking') ctl.mode = null;
      }
      ctl.shakeSign = sign;
    }
  } else if (ctl.mode === 'carry') {
    const v = world.rayPlane(ctl.ptr.x, ctl.ptr.y, 1.12);
    if (v) ctl.carryPos = v;
    clampCarry();
    ctl.hoverSlot = world.slotAt(ctl.ptr.x, ctl.ptr.y);
  }
}

function onUp(e) {
  if (!ctl.down) return;
  if (e.target === canvas) setPtr(e);
  const mode = ctl.mode;
  const hitNow = world.pick(ctl.ptr.x, ctl.ptr.y);
  const tap = ctl.moveDist < 14;
  if (mode === 'pick') {
    ctl.mode = null;
    if (tap) ui.popup(ctl.pick.startsWith('fish') ? 'fish.tray' : ctl.pick.replace(/:/g, '.'), '잡은 채로 냄비까지 끌어다 넣어요', 'info');
    else if (world.dropOK(ctl.pick, ctl.ptr.x, ctl.ptr.y)) { world.markDrop(ctl.ptrWorld); Game.tap(G, ctl.pick); }
    ctl.pick = null;
  } else if (mode === 'carry') {
    const slot = world.slotAt(ctl.ptr.x, ctl.ptr.y);
    const bin = world.screenOf('trash.' + ctl.carry);
    if (world.pick(ctl.ptr.x, ctl.ptr.y) === 'trash:' + ctl.carry || (slot < 0 && bin && [0, 1, 2].every((i) => Game.platedMatches(G, i) !== ctl.carry) && Math.hypot(ctl.ptr.x - bin.x, ctl.ptr.y - bin.y) < 60)) { G.stations[ctl.carry] = Game.newStation(ctl.carry); audio.play('drop'); }
    else Game.serveTo(G, ctl.carry, slot);
    ctl.carry = null; ctl.carryPos = null; ctl.mode = null; ctl.hoverSlot = -1;
  } else if (mode === 'place') {
    ctl.mode = null;
    if (world.near(ctl.place, ctl.ptr.x, ctl.ptr.y)) Game.tap(G, ctl.place.replace('.', ':'));
    else if (tap && ctl.downHit) Game.tap(G, ctl.downHit);
    ctl.place = null;
  } else if (mode === 'scoopDrag') {
    ctl.mode = null;
    if (world.near('tteok.plate', ctl.ptr.x, ctl.ptr.y) || (tap && ctl.downHit === 'tteok:pan')) Game.doScoop(G);
  } else if (mode === 'brothDrag') {
    ctl.mode = null;
    if (world.near('fish.cup', ctl.ptr.x, ctl.ptr.y)) Game.doBroth(G);
    else if (tap) Game.tap(G, ctl.downHit);
  } else if (mode === 'shake') {
    ctl.mode = null;
    if (tap && G.stations.fry.step === 'shaking') Game.shake(G);
  } else if (mode === 'liftDrag') {
    ctl.mode = null;
    if (tap && !ctl.liftHandled) { if (ctl.downSt === 'fish') Game.liftFish(G); else if (ctl.downSt === 'fry') Game.liftFry(G); }
  } else if (mode === 'stir') {
    ctl.mode = null;
  } else if (tap) {
    const target = hitNow || ctl.downHit;
    if (target) { const k = target.split(':')[0]; if (G.stations[k]) G.focus = k; Game.tap(G, target); }
  }
  ctl.down = false; ctl.downHit = null; ctl.downSt = null;
  if (e.pointerType === 'touch') { ctl.inside = false; ctl.hoverKey = null; } // 손가락을 떼면 손도 물러난다
}
function onCancel() { ctl.down = false; ctl.mode = null; ctl.pick = null; ctl.carry = null; ctl.carryPos = null; ctl.downHit = null; ctl.downSt = null; }

canvas.addEventListener('pointerdown', onDown);
canvas.addEventListener('pointermove', onMove);
canvas.addEventListener('pointerup', onUp);
canvas.addEventListener('pointercancel', onCancel);
canvas.addEventListener('pointerleave', () => { if (!ctl.down) ctl.inside = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('blur', onCancel);

// ---------------- 이벤트 드레인 ----------------
function drainEvents() {
  while (G.events.length) {
    const ev = G.events.shift();
    if (ev.t === 'sfx') audio.play(ev.name);
    else if (ev.t === 'popup') ui.popup(ev.key, ev.text, ev.kind);
    else if (ev.t === 'fx') world.onEvent(ev);
    else if (ev.t === 'settle') { ui.showSettleResult(G.lastResult); ui.showHUD(false); ui.setBest(G.records); }
    else if (ev.t === 'dayStart' || ev.t === 'practiceStart') { ui.showLobby(false); ui.showSettle(false); ui.showHUD(true); }
  }
}

// ---------------- 오디오 루프 ----------------
function updateAudioLoops() {
  if (!audio.readyState()) return;
  if (!activeMode()) { audio.setLoop('boil', 0.08); audio.setLoop('fry', 0); audio.setLoop('stir', 0); return; }
  const F = G.stations.fish, R = G.stations.fry, T = G.stations.tteok;
  audio.setLoop('boil', 0.3 + (F.step === 'cooking' ? 0.55 : 0) + (R.step === 'frying' ? 0.25 : 0) + (T.step === 'stir' ? 0.15 : 0));
  audio.setLoop('fry', (R.step === 'frying' || (R.anim && R.anim.kind === 'drop')) ? 0.85 : (R.step === 'shaking' ? 0.25 : 0));
  audio.setLoop('stir', ctl.mode === 'stir' ? 0.85 : 0);
}

// ---------------- 크기 ----------------
function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  world.resize(w, h);
}
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', () => setTimeout(onResize, 80));
onResize();

// ---------------- rAF 루프 ----------------
let lastT = 0;
function frame(ts) {
  requestAnimationFrame(frame);
  const t = (typeof ts === 'number' ? ts : performance.now()) / 1000;
  if (!lastT) lastT = t;
  let dt = t - lastT; lastT = t;
  if (dt < 0) dt = 0; if (dt > 0.25) dt = 0.25;

  Game.update(G, dt);
  // 프레임 내 이벤트(주로 입력 결과)와 게임 진행 결과를 반영
  drainEvents();
  if (world.layoutDirty) { /* reserved */ }
  world.update(dt, G, ctl, t);
  ui.update(G, world, ctl);
  updateAudioLoops();
  world.render();
  if (!readyFlag) { readyFlag = true; document.body.classList.add('pk-ready'); }
}

ui.setBest(G.records);
ui.setMuteIcon(false);
ui.showLobby(true); ui.showHUD(false); ui.showSettle(false);
requestAnimationFrame(frame);

// ---------------- 테스트 훅 ----------------
window.__pk = {
  build: BUILD, G, world, ui, audio, ctl,
  start: startMode, home: goHome,
  get handPose() { return world.handsState(); },
  get handLog() { return world.handLog; },
  get sfxLog() { return audio.log; },
  debug: {
    ready: () => readyFlag,
    anchor: (key) => world.screenOf(key),
    anchors: () => world.anchorDebug(),
    layout: () => world.layoutName,
    slotAt: (x, y) => world.slotAt(x, y),
    pick: (x, y) => world.pick(x, y),
    hitAt: (key) => { const p = world.screenOf(key); return p ? world.pick(p.x, p.y) : null; },
  },
};
