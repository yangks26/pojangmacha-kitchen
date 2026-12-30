// 🍢 포장마차 주방 — Web Audio API 절차적 효과음 (외부 오디오 파일 없음)
export function createAudio() {
  let ctx = null, master = null, noiseBuf = null;
  let muted = false, ready = false;
  const log = [];
  const loops = {};

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.8;
      master.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      let b = 0;
      for (let i = 0; i < d.length; i++) {
        const w = Math.random() * 2 - 1;
        b = (b + 0.02 * w) / 1.02;
        d[i] = Math.max(-1, Math.min(1, b * 3.2 + w * 0.45));
      }
      makeLoop('boil', 'bandpass', 240, 1.1, 0.34);
      makeLoop('fry', 'highpass', 2600, 0.6, 0.26);
      makeLoop('stir', 'bandpass', 900, 1.5, 0.3);
      makeLoop('amb', 'lowpass', 260, 0.5, 0.16);
      ready = true;
      setLoop('amb', 1);
      return true;
    } catch (e) { ctx = null; return false; }
  }

  function makeLoop(name, type, freq, q, gainScale) {
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(master); src.start();
    loops[name] = { g, f, scale: gainScale, cur: 0 };
  }

  function setLoop(name, level, freqHz) {
    const l = loops[name]; if (!l || !ctx) return;
    const v = Math.max(0, Math.min(1.5, level));
    if (Math.abs(v - l.cur) < 0.01) return;
    l.cur = v;
    l.g.gain.setTargetAtTime(l.scale * v, ctx.currentTime, 0.1);
    if (freqHz) l.f.frequency.setTargetAtTime(freqHz, ctx.currentTime, 0.1);
  }

  function tone(freq, dur, o) {
    if (!ctx || muted) return;
    o = o || {};
    const t0 = ctx.currentTime + (o.delay || 0);
    const osc = ctx.createOscillator(); osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (o.slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.slideTo), t0 + dur);
    const g = ctx.createGain(); const gain = o.gain || 0.12;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(master);
    osc.start(t0); osc.stop(t0 + dur + 0.03);
  }

  function noise(dur, o) {
    if (!ctx || muted) return;
    o = o || {};
    const t0 = ctx.currentTime + (o.delay || 0);
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = o.type || 'bandpass';
    f.frequency.setValueAtTime(o.freq || 1200, t0);
    if (o.slideTo) f.frequency.exponentialRampToValueAtTime(o.slideTo, t0 + dur);
    f.Q.value = o.q || 1;
    const g = ctx.createGain(); const gain = o.gain || 0.12;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t0); src.stop(t0 + dur + 0.06);
  }

  const SFX = {
    click: () => tone(560, 0.045, { gain: 0.06 }),
    tap: () => tone(700, 0.05, { type: 'triangle', gain: 0.07 }),
    pick: () => { tone(430, 0.09, { slideTo: 280, gain: 0.11 }); noise(0.07, { freq: 900, gain: 0.04 }); },
    ready: () => { tone(660, 0.1, { type: 'triangle', gain: 0.1 }); tone(880, 0.12, { type: 'triangle', gain: 0.1, delay: 0.09 }); },
    pour: () => noise(0.95, { freq: 950, slideTo: 280, q: 1.2, gain: 0.15 }),
    scoop: () => { noise(0.34, { freq: 1500, slideTo: 700, gain: 0.11 }); tone(1150, 0.08, { type: 'triangle', gain: 0.05, delay: 0.24 }); },
    clink: () => { tone(1400, 0.12, { type: 'triangle', gain: 0.07 }); tone(2100, 0.08, { gain: 0.035, delay: 0.02 }); },
    plate: () => { tone(900, 0.09, { type: 'triangle', gain: 0.07 }); noise(0.12, { freq: 2400, gain: 0.045 }); },
    lift: () => noise(0.28, { freq: 500, slideTo: 1400, q: 0.8, gain: 0.09 }),
    drop: () => { noise(0.24, { freq: 1800, q: 0.7, gain: 0.18 }); tone(180, 0.12, { slideTo: 110, gain: 0.1 }); },
    sizzle: () => noise(0.55, { freq: 3200, q: 0.8, gain: 0.13, type: 'highpass' }),
    shake: () => { noise(0.12, { freq: 2200, q: 1.2, gain: 0.1 }); tone(1500, 0.05, { type: 'triangle', gain: 0.04 }); },
    serve: () => { tone(523, 0.12, { type: 'triangle', gain: 0.11 }); tone(784, 0.18, { type: 'triangle', gain: 0.11, delay: 0.1 }); },
    good: () => { tone(660, 0.12, { type: 'triangle', gain: 0.12 }); tone(880, 0.16, { type: 'triangle', gain: 0.12, delay: 0.1 }); },
    perfect: () => { tone(660, 0.1, { type: 'triangle', gain: 0.13 }); tone(880, 0.1, { type: 'triangle', gain: 0.12, delay: 0.09 }); tone(1320, 0.22, { type: 'triangle', gain: 0.12, delay: 0.18 }); },
    arrive: () => { tone(880, 0.12, { gain: 0.1 }); tone(1175, 0.16, { gain: 0.09, delay: 0.1 }); },
    leave: () => tone(330, 0.24, { slideTo: 170, type: 'triangle', gain: 0.11 }),
    nope: () => tone(200, 0.12, { type: 'square', gain: 0.05 }),
    warn: () => { tone(760, 0.08, { type: 'square', gain: 0.045 }); tone(760, 0.08, { type: 'square', gain: 0.045, delay: 0.12 }); },
    burn: () => noise(0.5, { freq: 420, q: 0.7, gain: 0.13, type: 'lowpass' }),
    done: () => { tone(1046, 0.14, { type: 'triangle', gain: 0.11 }); tone(1318, 0.22, { type: 'triangle', gain: 0.11, delay: 0.1 }); },
  };

  function play(name) {
    log.push({ name, at: Math.round(performance.now()) });
    if (log.length > 400) log.shift();
    if (!ctx || muted) return;
    const fn = SFX[name];
    if (fn) { try { fn(); } catch (e) { /* ignore */ } }
  }

  function unlock() {
    if (!ensure()) return;
    if (ctx.state === 'suspended') { ctx.resume().catch(() => {}); }
  }
  function setMute(m) {
    muted = !!m;
    if (ctx && master) master.gain.setTargetAtTime(muted ? 0 : 0.8, ctx.currentTime, 0.03);
  }
  function isMuted() { return muted; }
  function readyState() { return ready && !!ctx; }

  return { unlock, play, setLoop, setMute, isMuted, readyState, log, get ctx() { return ctx; } };
}
