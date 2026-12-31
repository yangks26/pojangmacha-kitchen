// 🍢 포장마차 주방 시뮬레이터 — DOM HUD · 말풍선 · 독 · 로비 · 정산
import { MENUS, FRY_VARIANTS, STATION_KEYS, STATION_NAMES } from './config.js';
import { stepInfo, platedMatches } from './game.js';

export const ICONS = {
  tteok: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 11.5h19a9.5 9.5 0 0 1-19 0z" fill="#c8281a"/><rect x="6.6" y="6.6" width="8.4" height="2.6" rx="1.3" fill="#fff2dc" transform="rotate(-16 10.8 7.9)"/><rect x="9.6" y="8.2" width="8" height="2.6" rx="1.3" fill="#ffe0bc" transform="rotate(11 13.6 9.5)"/><path d="M2.5 11.5h19" stroke="#ffe9d0" stroke-width="1.7" stroke-linecap="round"/></svg>',
  fish: '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="12" y1="22" x2="12" y2="3.5" stroke="#c89a5e" stroke-width="1.9" stroke-linecap="round"/><path d="M5.5 8.5c4-3 8.5 3 13 0v4.6c-4.5 3-9-3-13 0z" fill="#e6bd6c"/><rect x="10.4" y="8" width="3.2" height="4" rx="1.2" fill="#fff2dc"/></svg>',
  fry: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.6 14c2-6.4 6.2-9.6 9.2-9.6s7 3.2 8 9.6c-3 4.2-14.2 4.2-17.2 0z" fill="#e0a23a"/><path d="M7 11.2c1.8-2.2 3.8-4 5.8-4.2" stroke="#ffe0a0" stroke-width="1.7" fill="none" stroke-linecap="round"/><ellipse cx="12" cy="19.2" rx="9" ry="2.3" fill="#f4f0e6"/></svg>',
};

function $(id) { return document.getElementById(id); }

export function createUI(h) {
  const el = {
    app: $('app'), hud: $('hud'), lobby: $('lobby'), settle: $('settle'),
    dayLabel: $('dayLabel'), countLabel: $('countLabel'),
    btnMute: $('btnMute'), btnHome: $('btnHome'),
    bubbles: $('bubbles'), popups: $('popups'),
    hintBar: $('hintBar'), hintText: $('hintText'), dock: $('dock'),
    btnStart: $('btnStart'), btnPractice: $('btnPractice'), lobbyBest: $('lobbyBest'),
    settleTitle: $('settleTitle'), settleRows: $('settleRows'), settleStamp: $('settleStamp'),
    btnRetry: $('btnRetry'), btnNextDay: $('btnNextDay'), btnSettleLobby: $('btnSettleLobby'),
  };
  const bubbles = [];
  for (let i = 0; i < 3; i++) {
    const b = document.createElement('div');
    b.className = 'bubble'; b.dataset.slot = String(i);
    b.innerHTML = '<div class="b-ico"></div><div class="b-name"></div><div class="b-wait"><i></i></div>';
    el.bubbles.appendChild(b);
    bubbles.push({ el: b, ico: b.querySelector('.b-ico'), nameEl: b.querySelector('.b-name'), wait: b.querySelector('.b-wait'), bar: b.querySelector('.b-wait i'), cache: '', name: '' });
  }
  const cards = {};
  for (const k of STATION_KEYS) {
    const c = el.dock.querySelector(`[data-st="${k}"]`);
    cards[k] = { el: c, ico: c.querySelector('.cardIco'), step: c.querySelector('.cardStep'), detail: c.querySelector('.cardDetail'), bar: c.querySelector('.bar i'), cache: '' };
    cards[k].ico.innerHTML = ICONS[k];
  }

  const handlers = h || {};
  el.btnStart.addEventListener('click', () => handlers.onStart && handlers.onStart());
  el.btnPractice.addEventListener('click', () => handlers.onPractice && handlers.onPractice());
  el.btnRetry.addEventListener('click', () => handlers.onRetry && handlers.onRetry());
  el.btnNextDay.addEventListener('click', () => handlers.onNextDay && handlers.onNextDay());
  el.btnSettleLobby.addEventListener('click', () => handlers.onHome && handlers.onHome());
  el.btnHome.addEventListener('click', () => handlers.onHome && handlers.onHome());
  el.btnMute.addEventListener('click', () => handlers.onMute && handlers.onMute());

  let flashUntil = 0, flashText = '';
  let curHint = '';
  let worldRef = null;

  function showLobby(v) { el.lobby.hidden = !v; }
  function showHUD(v) { el.hud.hidden = !v; }
  function showSettle(v) { el.settle.hidden = !v; }
  function setMuteIcon(muted) {
    el.btnMute.classList.toggle('muted', !!muted);
    el.btnMute.setAttribute('aria-label', muted ? '소리 켜기' : '소리 끄기');
    el.btnMute.dataset.muted = muted ? '1' : '0';
  }
  function setBest(rec) {
    if (!rec) return;
    const parts = [];
    if (rec.bestSales > 0) parts.push(`최고 매출 ${rec.bestSales.toLocaleString()}원`);
    if (rec.bestPerfectRate > 0) parts.push(`최고 완벽률 ${rec.bestPerfectRate}%`);
    if (rec.plays > 0) parts.push(`영업 ${rec.plays}번`);
    if (rec.practiceServed > 0) parts.push(`연습 조리 ${rec.practiceServed}접시`);
    el.lobbyBest.textContent = parts.length ? parts.join(' · ') : '아직 기록이 없어요 — 첫 영업을 시작해 보세요!';
  }

  function popup(key, text, kind) {
    if (!worldRef) return;
    const p = worldRef.screenOf(key); if (!p) return;
    const d = document.createElement('div');
    d.className = 'popup ' + (kind || 'info');
    d.textContent = text;
    d.style.left = Math.round(p.x) + 'px';
    d.style.top = Math.round(p.y) + 'px';
    el.popups.appendChild(d);
    while (el.popups.children.length > 7) el.popups.removeChild(el.popups.firstChild);
    setTimeout(() => { if (d.parentNode) d.parentNode.removeChild(d); }, 1150);
  }
  function flashHint(text, ms) { flashText = text || ''; flashUntil = performance.now() + (ms || 1800); curHint = ''; }

  function showSettleResult(res) {
    if (!res) return;
    el.settleTitle.textContent = `${res.day}일차 영업 정산`;
    const won = (v) => v.toLocaleString('ko-KR') + '원';
    const rows = [
      ['판매한 접시', `${res.served} / ${res.ordered}접시${res.missed ? ` (놓친 손님 ${res.missed})` : ''}`],
      ['기본 매출', won(res.base)],
      ['팁', won(res.tips)],
      ['오늘 매출', won(res.sales)],
      ['완벽한 접시', `${res.perfect}접시 · 좋아요 ${res.good}접시`],
      ['완벽률', res.served ? Math.round(res.perfectRate * 100) + '%' : '—'],
    ];
    el.settleRows.innerHTML = rows.map(([k, v]) => `<div class="srow"><span>${k}</span><b>${v}</b></div>`).join('');
    const stamps = [];
    if (res.newBestSales) stamps.push('최고 매출 기록!');
    if (res.newBestRate) stamps.push('최고 완벽률 기록!');
    el.settleStamp.textContent = stamps.join(' · ');
    el.settleStamp.hidden = !stamps.length;
    showSettle(true);
  }

  function update(G, world, ctl) {
    worldRef = world;
    const inGame = G.mode === 'day' || G.mode === 'practice';
    if (!inGame) { el.hud.hidden = true; return; }
    el.hud.hidden = false;

    // 상단 라벨
    if (G.mode === 'day') {
      const done = G.stats.served + G.stats.missed;
      const a = `${G.day}일차`, b = `주문 ${done}/${G.stats.ordered}`;
      if (el.dayLabel.textContent !== a) el.dayLabel.textContent = a;
      if (el.countLabel.textContent !== b) el.countLabel.textContent = b;
      el.dayLabel.dataset.day = String(G.day);
    } else {
      if (el.dayLabel.textContent !== '자유 연습') el.dayLabel.textContent = '자유 연습';
      const b = `완성 ${G.stats.served}접시 · ${G.stats.sales.toLocaleString()}원`;
      if (el.countLabel.textContent !== b) el.countLabel.textContent = b;
    }

    // 말풍선
    for (let i = 0; i < 3; i++) {
      const bb = bubbles[i];
      const order = G.orders.find((o) => o.state === 'active' && o.slot === i);
      if (!order) { if (bb.el.style.display !== 'none') bb.el.style.display = 'none'; continue; }
      if (bb.el.style.display === 'none') bb.el.style.display = '';
      const p = world.screenOf('cust.' + i);
      bb.el.style.left = Math.round(p.x) + 'px';
      bb.el.style.top = Math.round(p.y - 2) + 'px';
      let name = MENUS[order.menu].name;
      if (order.menu === 'fry' && order.variant) name = FRY_VARIANTS[order.variant].name;
      const sig = order.menu + '|' + name + '|' + (order.practice ? 'p' : 'd');
      if (bb.cache !== sig) {
        bb.cache = sig;
        bb.ico.innerHTML = ICONS[order.menu];
        bb.nameEl.textContent = name;
        bb.wait.style.display = order.practice ? 'none' : '';
        bb.el.classList.toggle('practice', !!order.practice);
        bb.el.dataset.menu = order.menu;
      }
      const ready = platedMatches(G, i);
      bb.el.classList.toggle('ready', !!ready);
      if (!order.practice) {
        const pr = Math.max(0, Math.min(1, order.timeLeft / order.patience));
        bb.bar.style.width = Math.round(pr * 100) + '%';
        bb.el.classList.toggle('urgent', pr < 0.25);
      } else bb.el.classList.remove('urgent');
    }

    // 하단 독
    for (const k of STATION_KEYS) {
      const c = cards[k];
      const info = stepInfo(G, k);
      const sig = info.step + '|' + info.detail;
      if (c.cache !== sig) { c.cache = sig; c.step.textContent = info.step; c.detail.textContent = info.detail; }
      c.bar.style.width = Math.round(Math.max(0, Math.min(1, info.pct)) * 100) + '%';
      c.el.classList.toggle('active', G.focus === k);
      c.el.classList.toggle('ready', !!info.ready);
      const s = G.stations[k];
      c.el.classList.toggle('alarm', (s.step === 'cooking' || s.step === 'frying') && s.doneness >= 0.7);
    }

    // 힌트 한 줄
    let txt = stepInfo(G, G.focus).hint;
    if (G.stations[G.focus].step === 'plated' && ![0, 1, 2].some((i) => platedMatches(G, i) === G.focus)) txt = '시킨 손님이 없어요. 기다리거나 버리기 통으로 끌어요';
    if (flashText && performance.now() < flashUntil) txt = flashText;
    if (txt !== curHint) { curHint = txt; el.hintText.textContent = txt; }
  }

  return { el, bubbles, cards, showLobby, showHUD, showSettle, showSettleResult, popup, flashHint, setMuteIcon, setBest, update };
}
