// 🍢 포장마차 주방 시뮬레이터 — Three.js 1인칭 3D 포차 주방 씬 + 양손·도구·이펙트
import * as THREE from '../vendor/three.module.min.js';
import { platedMatches } from './game.js';
import { createHands } from './hands.js';
import { TUNE, FRY_VARIANTS, TTEQ_ING } from './config.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const easeOut = (t) => { t = clamp(t, 0, 1); return 1 - (1 - t) * (1 - t); };

const LAYOUTS = {
  landscape: {
    cam: [0, 1.52, 0.72], look: [0, 0.93, -0.85], fov: 54,
    st: { tteok: [-0.72, -0.82], fish: [0, -0.86], fry: [0.72, -0.82] },
    scale: 1.0, custX: [-0.72, 0, 0.72], custZ: -1.58, custScale: 1.0, handScale: 1.18,
  },
  portrait: {
    cam: [0, 2.02, 0.52], look: [0, 0.93, -0.90], fov: 64,
    st: { tteok: [-0.23, -0.68], fish: [0, -1.06], fry: [0.23, -0.68] },
    scale: 0.60, custX: [-0.30, 0, 0.30], custZ: -1.50, custScale: 0.86, handScale: 1.14,
  },
};

const POSES = {
  idle: { rx: 0.35, ry: 0.40, rz: 0.10, grip: 0.35 },
  hover: { rx: 0.42, ry: 0.30, rz: 0.04, grip: 0.42 },
  hold: { rx: 0.45, ry: 0.26, rz: 0.06, grip: 0.74 },
  pinch: { rx: 0.45, ry: 0.26, rz: 0.08, grip: 0.88 },
  stir: { rx: -0.12, ry: 1.05, rz: 0.30, grip: 0.84 },
  pour: { rx: -0.12, ry: 1.05, rz: 0.60, grip: 0.84 },
  scoop: { rx: -0.12, ry: 1.05, rz: 0.26, grip: 0.84 },
  holdSkewer: { rx: 0.55, ry: 0.25, rz: 0.0, grip: 0.92 },
  ladleBroth: { rx: -0.12, ry: 1.05, rz: 0.24, grip: 0.84 },
  pourBroth: { rx: -0.12, ry: 1.05, rz: 0.55, grip: 0.84 },
  basket: { rx: 0.52, ry: 0.30, rz: 0.0, grip: 0.94 },
  drop: { rx: 0.45, ry: 0.24, rz: 0.06, grip: 0.55 },
  carryR: { rx: 0.32, ry: 0.20, rz: 2.75, grip: 0.5 },
  carryL: { rx: 0.32, ry: -0.20, rz: -2.75, grip: 0.5 },
};

// ---------------- 재질 / 메쉬 헬퍼 ----------------
function std(color, o = {}) {
  return new THREE.MeshStandardMaterial({
    color, roughness: o.rough ?? 0.65, metalness: o.metal ?? 0,
    emissive: o.emissive ?? 0x000000, emissiveIntensity: o.ei ?? 1,
    transparent: !!o.transparent, opacity: o.opacity ?? 1,
    side: o.side ?? THREE.FrontSide, depthWrite: o.dw ?? true,
  });
}
function basic(color, o = {}) {
  return new THREE.MeshBasicMaterial({
    color, transparent: !!o.transparent, opacity: o.opacity ?? 1,
    side: o.side ?? THREE.FrontSide, depthWrite: o.dw ?? true,
    blending: o.blend ?? THREE.NormalBlending,
  });
}
function M(geo, mat, x = 0, y = 0, z = 0) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; }
function makeCanvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

const GAUGE_VS = `varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const GAUGE_FS = `
varying vec2 vP;
uniform float uProgress, uLo, uHi, uWarn, uAlpha, uTime;
void main(){
  float a = atan(vP.x, vP.y);
  if (a < 0.0) a += 6.2831853;
  float p = a / 6.2831853;
  bool inZone = (p >= uLo && p <= uHi);
  vec3 col; float al;
  if (p <= uProgress) {
    if (uProgress > uWarn) col = vec3(1.0, 0.27, 0.20);
    else if (inZone) col = vec3(0.32, 0.92, 0.48);
    else col = vec3(1.0, 0.82, 0.36);
    al = 0.97;
  } else if (inZone) {
    col = vec3(0.26, 0.82, 0.42); al = 0.52 + 0.2 * sin(uTime * 6.0);
  } else {
    col = vec3(0.07, 0.09, 0.14); al = 0.62;
  }
  gl_FragColor = vec4(col, al * uAlpha);
}`;

export function createWorld(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
  const ctxInfo = { lost: 0, restored: 0 };
  canvas.addEventListener('webglcontextlost', () => { ctxInfo.lost++; });
  canvas.addEventListener('webglcontextrestored', () => { ctxInfo.restored++; });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.98;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(52, 1, 0.05, 80);
  scene.add(camera);
  camera.position.set(0, 1.52, 0.72); camera.lookAt(0, 0.93, -0.85);

  // ---- 배경 / 환경 ----
  const bgTex = makeCanvasTex(8, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#070b1c'); gr.addColorStop(0.45, '#111b36'); gr.addColorStop(0.72, '#2a2144'); gr.addColorStop(1, '#1a1424');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  scene.background = bgTex;
  scene.fog = new THREE.Fog(0x0b1226, 12, 40);

  const envTex = makeCanvasTex(128, 64, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#0b1330'); gr.addColorStop(0.42, '#232a52'); gr.addColorStop(0.54, '#ffb060'); gr.addColorStop(0.64, '#5a3320'); gr.addColorStop(1, '#0a0a10');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  envTex.mapping = THREE.EquirectangularReflectionMapping;
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromEquirectangular(envTex);
    scene.environment = envRT.texture;
    pmrem.dispose();
  } catch (e) { /* env 실패해도 진행 */ }

  // ---- 텍스처 ----
  const glowTex = makeCanvasTex(64, 64, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  const blobTex = makeCanvasTex(64, 64, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.28)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  function blob(parent, x, z, rx, rz, y = 0.004, op = 0.85) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(rx * 2, rz * 2), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, opacity: op, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.renderOrder = 1; parent.add(m); return m;
  }

  // ---- 조명 ----
  scene.add(new THREE.HemisphereLight(0x35497e, 0x3a2416, 0.5));
  scene.add(new THREE.AmbientLight(0x2c3350, 0.42));
  const moon = new THREE.DirectionalLight(0x8fa8ff, 0.7); moon.position.set(-3, 6, 5); scene.add(moon);
  const warm = new THREE.PointLight(0xffb266, 3.6, 8.5, 1.55); warm.position.set(0, 2.08, -0.5); scene.add(warm);
  const warm2 = new THREE.PointLight(0xff9a4a, 2.6, 6.5, 1.7); warm2.position.set(0, 1.8, -1.55); scene.add(warm2);
  const frontFill = new THREE.PointLight(0xffd0a0, 0.8, 5.5, 1.8); frontFill.position.set(0, 1.4, 0.5); scene.add(frontFill);

  // 머리 위 작업등 (그림자)
  const key = new THREE.DirectionalLight(0xffe2bd, 1.5); key.position.set(-0.7, 3.0, 0.1); key.target.position.set(0, 0.9, -0.8);
  key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0015;
  Object.assign(key.shadow.camera, { left: -1.6, right: 1.6, top: 1.2, bottom: -1.2, near: 0.5, far: 4.5 });
  scene.add(key); scene.add(key.target);

  // ---- 별 / 먼 도시 ----
  {
    const pos = [];
    for (let i = 0; i < 180; i++) {
      const a = ((i * 137.5) % 360) * Math.PI / 180, r = 34;
      pos.push(Math.cos(a) * r, 6 + (i % 15) * 1.6, -Math.abs(Math.sin(a)) * r * 0.7 - 6);
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xdfe8ff, size: 0.42, map: glowTex, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending })));
    for (let i = 0; i < 7; i++) {
      const bw = 1.0 + ((i * 37) % 10) / 8, bh = 2.2 + ((i * 53) % 17) / 4.5;
      const bx = -7.5 + i * 2.5 + ((i * 13) % 5) * 0.2;
      const b = M(new THREE.BoxGeometry(bw, bh, 0.6), basic(0x10182c), bx, bh / 2 - 0.2, -9.5 - (i % 3) * 1.6); scene.add(b);
      for (let ww = 0; ww < 5; ww++) {
        const lit = (i * 7 + ww * 3) % 5;
        if (lit < 2) continue;
        const win = M(new THREE.PlaneGeometry(0.09, 0.12), basic(0xffcf8a), bx - bw * 0.3 + (ww % 3) * bw * 0.3, 0.6 + Math.floor(ww / 3) * 0.5 + ((i + ww) % 3) * 0.2, -9.15 - (i % 3) * 1.6);
        scene.add(win);
      }
    }
    // 가로등 글로우
    for (const sx of [-4.2, 4.4]) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffc070, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }));
      sp.position.set(sx, 2.9, -6.5); sp.scale.set(2.6, 2.6, 1); scene.add(sp);
    }
  }

  // ---- 바닥 / 조리대 / 천막 ----
  {
    const floor = M(new THREE.PlaneGeometry(40, 40), std(0x151a26, { rough: 0.95 }), 0, -0.02, -6);
    floor.rotation.x = -Math.PI / 2; scene.add(floor);

    const counter = new THREE.Group(); scene.add(counter);
    counter.add(M(new THREE.BoxGeometry(3.9, 0.07, 1.36), new THREE.MeshStandardMaterial({ metalness: 0.55, roughness: 0.48, map: makeCanvasTex(1024, 512, (g, w, h) => {
      g.fillStyle = '#868c92'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 5200; i++) { const v = 100 + Math.random() * 90 | 0; g.strokeStyle = `rgba(${v},${v},${v + 6},0.28)`; const x = Math.random() * w, y = Math.random() * h; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 20 + Math.random() * 90, y + Math.random() - 0.5); g.stroke(); }
      for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(90,45,20,${Math.random() * 0.12})`; g.beginPath(); g.arc(Math.random() * w, Math.random() * h, 1 + Math.random() * 9, 0, 7); g.fill(); }
    }) }), 0, 0.885, -0.68));
    counter.add(M(new THREE.BoxGeometry(3.86, 0.86, 1.32), std(0x3a2618, { rough: 0.88 }), 0, 0.43, -0.68));
    counter.add(M(new THREE.BoxGeometry(3.9, 0.055, 0.08), std(0x7a5330, { rough: 0.7 }), 0, 0.94, 0.0));
    counter.add(M(new THREE.BoxGeometry(3.9, 0.05, 0.17), std(0x7a5632, { rough: 0.72 }), 0, 0.945, -1.33));
    // 조리대 앞면 패널 장식
    counter.add(M(new THREE.BoxGeometry(3.6, 0.5, 0.02), std(0x4a3120, { rough: 0.85 }), 0, 0.42, -0.015));

    // 천막 기둥
    const woodM = std(0x4d3320, { rough: 0.85 });
    for (const [px, pz] of [[-2.35, 0.45], [2.35, 0.45], [-2.35, -2.65], [2.35, -2.65]]) {
      counter.add(M(new THREE.CylinderGeometry(0.045, 0.055, 2.5, 10), woodM, px, 1.25, pz));
    }
    // 지붕 천막
    const awnTex = makeCanvasTex(256, 64, (g, w, h) => {
      for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#e07a26' : '#f0d6a8'; g.fillRect(i * w / 8, 0, w / 8 + 1, h); }
      g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(0, h * 0.72, w, h * 0.28);
    });
    const roof = M(new THREE.PlaneGeometry(6.0, 3.4), new THREE.MeshStandardMaterial({ map: awnTex, roughness: 0.9, side: THREE.DoubleSide }), 0, 2.36, -1.1);
    roof.rotation.x = -Math.PI / 2 + 0.14; counter.add(roof);
    const valance = M(new THREE.PlaneGeometry(6.0, 0.55), new THREE.MeshStandardMaterial({ map: awnTex, roughness: 0.9, side: THREE.DoubleSide }), 0, 2.27, -2.62); counter.add(valance);
    // 뒤쪽 붉은 포차 천
    const tarpTex = makeCanvasTex(512, 64, (g, w, h) => {
      for (let i = 0; i < 14; i++) { g.fillStyle = i % 2 ? '#7c1c17' : '#5b120e'; g.fillRect(i * w / 14, 0, w / 14 + 1, h); }
      const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(0,0,0,0.35)'); gr.addColorStop(0.25, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.25)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    });
    const back = M(new THREE.PlaneGeometry(6.0, 2.3), new THREE.MeshStandardMaterial({ map: tarpTex, roughness: 0.95, side: THREE.DoubleSide }), 0, 1.55, -2.72); counter.add(back);
    // 옆 천
    const sideL = M(new THREE.PlaneGeometry(3.2, 2.3), new THREE.MeshStandardMaterial({ map: tarpTex, roughness: 0.95, side: THREE.DoubleSide }), -2.4, 1.55, -1.1);
    sideL.rotation.y = Math.PI / 2; counter.add(sideL);
    const sideR = sideL.clone(); sideR.position.x = 2.4; counter.add(sideR);

    // 알전구 스트링 2줄
    const bulbM = basic(0xffe0a0);
    const glowMat = new THREE.SpriteMaterial({ map: glowTex, color: 0xffb060, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending });
    function stringLight(x0, x1, y0, y1, sag, z, n) {
      for (let i = 0; i <= n; i++) {
        const t = i / n, x = lerp(x0, x1, t);
        const y = lerp(y0, y1, t) - Math.sin(t * Math.PI) * sag;
        const b = M(new THREE.SphereGeometry(0.036, 10, 8), bulbM, x, y, z); counter.add(b);
        const sp = new THREE.Sprite(glowMat); sp.position.set(x, y, z + 0.02); sp.scale.set(0.42, 0.42, 1); counter.add(sp);
      }
    }
    stringLight(-2.3, 2.3, 2.08, 2.08, 0.2, -2.5, 13);
    stringLight(-2.3, 2.3, 2.22, 2.22, 0.22, -1.25, 11);
  }

  // ---------------- 스테이션 ----------------
  const hitProxies = [];
  function proxy(group, key, x, y, z, r, ry) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ visible: false }));
    m.position.set(x, y, z); m.scale.set(r, ry || r, r); m.userData.key = key;
    group.add(m); hitProxies.push(m); return m;
  }

  // 분식집 초록 멜라민 접시 (타원, 흰 점무늬)
  function melamine() {
    const tex = makeCanvasTex(256, 256, (c, cw, ch) => {
      c.fillStyle = '#5fa877'; c.fillRect(0, 0, cw, ch);
      for (let i = 0; i < 520; i++) { c.fillStyle = i % 3 ? 'rgba(240,250,238,.75)' : 'rgba(38,92,60,.6)'; c.beginPath(); c.arc(Math.random() * cw, Math.random() * ch, 0.6 + Math.random() * 1.5, 0, 7); c.fill(); }
    });
    const prof = [[0.001, 0], [0.085, 0.002], [0.1, 0.006], [0.128, 0.026], [0.133, 0.031], [0.126, 0.032], [0.098, 0.013], [0.001, 0.011]].map(([r, y]) => new THREE.Vector2(r, y));
    const p = M(new THREE.LatheGeometry(prof, 44), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.3, side: THREE.DoubleSide }), 0, 0, 0);
    p.scale.x = 1.22; return p;
  }

  // ---- 떡볶이 철판 ----
  function buildTteok() {
    const g = new THREE.Group(); scene.add(g);
    const A = {};
    const anchor = (name, x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); g.add(o); A['tteok.' + name] = o; return o; };
    const fire = new THREE.PointLight(0xff6a2a, 1.6, 1.8, 1.8); fire.position.set(0, 0.12, 0); g.add(fire);
    g.add(M(new THREE.CylinderGeometry(0.33, 0.35, 0.035, 28), std(0x23252c, { metal: 0.5, rough: 0.5 }), 0, 0.017, 0));
    const glowRing = M(new THREE.TorusGeometry(0.26, 0.012, 8, 36), basic(0xff7a2a, { transparent: true, opacity: 0.8 }), 0, 0.037, 0); glowRing.rotation.x = Math.PI / 2; g.add(glowRing);
    blob(g, 0, 0, 0.4, 0.4, 0.004, 0.75);
    g.add(M(new THREE.CylinderGeometry(0.31, 0.272, 0.10, 40, 1, true), std(0x2b2e35, { metal: 0.55, rough: 0.5, side: THREE.DoubleSide }), 0, 0.085, 0));
    g.add(M(new THREE.CylinderGeometry(0.272, 0.272, 0.012, 40), std(0x24262c, { metal: 0.5, rough: 0.6 }), 0, 0.046, 0));
    const rim = M(new THREE.TorusGeometry(0.31, 0.015, 10, 48), std(0x3b3e46, { metal: 0.65, rough: 0.4 }), 0, 0.136, 0); rim.rotation.x = Math.PI / 2; g.add(rim);
    // 소스 표면
    const sauceMat = new THREE.MeshStandardMaterial({ color: 0x7a3c22, roughness: 0.55, metalness: 0.05 });
    const sauce = M(new THREE.CircleGeometry(0.292, 40), sauceMat, 0, 0.121, 0); sauce.rotation.x = -Math.PI / 2; g.add(sauce);
    const swirlMat = basic(0xff9a72, { transparent: true, opacity: 0, dw: false });
    const swirl = M(new THREE.TorusGeometry(0.155, 0.011, 8, 30), swirlMat, 0, 0.127, 0); swirl.rotation.x = Math.PI / 2; g.add(swirl);
    const swirl2 = M(new THREE.TorusGeometry(0.075, 0.009, 8, 24), swirlMat, 0, 0.127, 0); swirl2.rotation.x = Math.PI / 2; g.add(swirl2);
    // 재료 그룹 (철판 안)
    const whiteMat = std(0xf5eedc, { rough: 0.42 });
    const fishMat = std(0xe4b76e, { rough: 0.55 });
    const onionMat = std(0x5ab53e, { rough: 0.5 });
    const riceG = new THREE.Group(); g.add(riceG);
    for (let i = 0; i < 20; i++) {
      const a = i * 2.4, r = 0.045 + Math.sqrt(i / 20) * 0.19;
      const m = M(new THREE.CapsuleGeometry(0.019, 0.07, 4, 10), whiteMat, Math.cos(a) * r, 0.134 + (i % 3) * 0.006, Math.sin(a) * r);
      m.rotation.set(Math.PI / 2 + (i % 2 ? 0.25 : -0.15), 0, i * 1.3); riceG.add(m);
    }
    const fishG = new THREE.Group(); g.add(fishG);
    for (let i = 0; i < 9; i++) {
      const a = i * 1.7 + 0.6, r = 0.07 + (i % 3) * 0.065;
      const m = M(new THREE.CylinderGeometry(0.045, 0.045, 0.012, 3), fishMat, Math.cos(a) * r, 0.133, Math.sin(a) * r);
      m.rotation.set(0.12 * (i % 3), i * 1.1, 0.1); fishG.add(m);
    }
    const onionG = new THREE.Group(); g.add(onionG);
    for (let i = 0; i < 22; i++) {
      const a = i * 2.1, r = 0.04 + (i % 5) * 0.048;
      const m = M(new THREE.CylinderGeometry(0.006, 0.006, 0.045, 6), onionMat, Math.cos(a) * r, 0.137, Math.sin(a) * r);
      m.rotation.set(Math.PI / 2 + 0.2 * i, i * 0.9, i * 0.5); onionG.add(m);
    }
    riceG.visible = false; fishG.visible = false; onionG.visible = false;
    // 재료 통 3개
    const bowl = new THREE.Group(); g.add(bowl);
    // 접시 + 떡볶이 더미
    const plate = new THREE.Group(); plate.position.set(0, 0, 0.46); g.add(plate);
    plate.add(melamine());
    const pile = new THREE.Group(); pile.position.set(0, 0.012, 0); plate.add(pile); pile.visible = false;
    pile.add(M(new THREE.CylinderGeometry(0.085, 0.095, 0.012, 22), std(0xc8281a, { rough: 0.22 }), 0, 0.006, 0));
    const pTteokMat = std(0xd8402a, { rough: 0.32 });
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9, r = 0.02 + (i % 3) * 0.028;
      const m = M(new THREE.CylinderGeometry(0.02, 0.02, 0.085, 10), pTteokMat, Math.cos(a) * r, 0.028 + (i % 2) * 0.014, Math.sin(a) * r);
      m.rotation.set(Math.PI / 2 - 0.2 + (i % 3) * 0.2, i * 1.4, 0.3 * i); pile.add(m);
    }
    for (let i = 0; i < 3; i++) { const m = M(new THREE.CylinderGeometry(0.034, 0.034, 0.01, 3), std(0xd8692f, { rough: 0.4 }), Math.cos(i * 2.1) * 0.04, 0.045 + i * 0.008, Math.sin(i * 2.1) * 0.04); m.rotation.set(0.2 * i, i * 1.0, 0.15); pile.add(m); }
    for (let i = 0; i < 5; i++) { const m = M(new THREE.CylinderGeometry(0.005, 0.005, 0.05, 6), onionMat, Math.cos(i * 1.3) * 0.05, 0.05, Math.sin(i * 1.3) * 0.05); m.rotation.set(Math.PI / 2 + 0.3 * i, i, 0.4 * i); pile.add(m); }
    plate.add(anchor('plate', 0, 0.05, 0));
    proxy(plate, 'tteok:plate', 0, 0.04, 0, 0.16, 0.085);
    // 철판 터치 영역
    anchor('pan', 0, 0.12, 0);
    proxy(g, 'tteok:pan', 0, 0.09, 0, 0.285, 0.11);
    // 소스 물줄기
    const stream = M(new THREE.CylinderGeometry(0.011, 0.013, 1, 8), basic(0xc8281a), 0, 0.2, 0); stream.visible = false; g.add(stream);
    return { g, A, fire, glowRing, sauce, sauceMat, swirl, swirl2, swirlMat, riceG, fishG, onionG, whiteMat, fishMat, onionMat, plate, pile, bowl, stream };
  }

  // ---- 어묵탕 솥 ----
  function buildFish() {
    const g = new THREE.Group(); scene.add(g);
    const A = {};
    const anchor = (name, x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); g.add(o); A['fish.' + name] = o; return o; };
    const fire = new THREE.PointLight(0xff9a40, 1.5, 1.8, 1.8); fire.position.set(0, 0.12, 0); g.add(fire);
    g.add(M(new THREE.CylinderGeometry(0.28, 0.30, 0.035, 28), std(0x23252c, { metal: 0.5, rough: 0.5 }), 0, 0.017, 0));
    const glowRing = M(new THREE.TorusGeometry(0.22, 0.011, 8, 36), basic(0xff8a3a, { transparent: true, opacity: 0.8 }), 0, 0.037, 0); glowRing.rotation.x = Math.PI / 2; g.add(glowRing);
    blob(g, 0, 0, 0.36, 0.36, 0.004, 0.7);
    const steel = std(0xc3cad3, { metal: 0.85, rough: 0.28, side: THREE.DoubleSide });
    g.add(M(new THREE.CylinderGeometry(0.255, 0.225, 0.17, 40, 1, true), steel, 0, 0.115, 0));
    g.add(M(new THREE.CylinderGeometry(0.225, 0.225, 0.012, 40), std(0x9aa2ab, { metal: 0.8, rough: 0.35 }), 0, 0.036, 0));
    const rim = M(new THREE.TorusGeometry(0.256, 0.012, 10, 48), std(0xd2d8df, { metal: 0.9, rough: 0.24 }), 0, 0.2, 0); rim.rotation.x = Math.PI / 2; g.add(rim);
    const brothMat = new THREE.MeshStandardMaterial({ color: 0xd8912e, roughness: 0.12, metalness: 0.08, transparent: true, opacity: 0.94 });
    const broth = M(new THREE.CircleGeometry(0.238, 40), brothMat, 0, 0.142, 0); broth.rotation.x = -Math.PI / 2; g.add(broth);
    // 거품
    const bubbles = new THREE.Group(); g.add(bubbles);
    const bubMat = basic(0xffe2a8, { transparent: true, opacity: 0.75 });
    const bubs = [];
    for (let i = 0; i < 9; i++) { const b = M(new THREE.SphereGeometry(0.013, 8, 6), bubMat, Math.cos(i * 2.2) * (0.06 + (i % 4) * 0.05), 0.146, Math.sin(i * 2.2) * (0.06 + (i % 4) * 0.05)); bubbles.add(b); bubs.push(b); }
    // 꼬치 만들기
    function makeSkewer(cakeColor) {
      const sg = new THREE.Group();
      const stick = M(new THREE.CylinderGeometry(0.005, 0.005, 0.36, 8), std(0xc89a5e, { rough: 0.6 }), 0, 0.10, 0); sg.add(stick);
      const cm = std(cakeColor || 0xe6bd6c, { rough: 0.52 });
      const cakeG = new THREE.Group(); sg.add(cakeG);
      const ribbon = new THREE.PlaneGeometry(0.066, 0.185, 4, 36);
      const rp = ribbon.attributes.position;
      for (let v = 0; v < rp.count; v++) rp.setZ(v, Math.sin((rp.getY(v) / 0.185 + 0.5) * Math.PI * 7) * 0.02);
      ribbon.computeVertexNormals();
      cm.side = THREE.DoubleSide;
      cakeG.add(M(ribbon, cm, 0, 0.115, 0));
      const tip = M(new THREE.ConeGeometry(0.006, 0.02, 6), std(0xd2ab72, { rough: 0.6 }), 0, -0.09, 0); sg.add(tip);
      sg.userData.cakeMat = cm;
      return sg;
    }
    // 종이컵
    const cup = new THREE.Group(); cup.position.set(0.27, 0, 0.30); g.add(cup);
    cup.add(M(new THREE.CylinderGeometry(0.05, 0.037, 0.11, 28, 1, true), std(0xf3e7d0, { rough: 0.75, side: THREE.DoubleSide }), 0, 0.055, 0));
    cup.add(M(new THREE.CylinderGeometry(0.037, 0.037, 0.004, 22), std(0xe6d8bd, { rough: 0.8 }), 0, 0.004, 0));
    cup.add(M(new THREE.CylinderGeometry(0.052, 0.047, 0.032, 22, 1, true), std(0xc8462e, { rough: 0.7, side: THREE.DoubleSide }), 0, 0.052, 0));
    const cupRim = M(new THREE.TorusGeometry(0.05, 0.004, 6, 24), std(0xe8dcc4, { rough: 0.7 }), 0, 0.11, 0); cupRim.rotation.x = Math.PI / 2; cup.add(cupRim);
    const cupBroth = M(new THREE.CylinderGeometry(0.044, 0.039, 0.05, 20), std(0xd8912e, { rough: 0.15 }), 0, 0.035, 0); cup.add(cupBroth); cupBroth.visible = false;
    cup.add(anchor('cup', 0, 0.09, 0));
    proxy(cup, 'fish:cup', 0, 0.07, 0, 0.085, 0.085);
    // 솥 터치 영역
    anchor('pot', 0, 0.15, 0);
    proxy(g, 'fish:pot', 0, 0.11, 0, 0.255, 0.13);
    // 꼬치 담그기 통 · 솥에 꽂힌 꼬치(장식 2개)
    for (const [sx, rz] of [[-0.09, 0.25], [0.10, -0.3]]) {
      const deco = makeSkewer(); deco.position.set(sx, 0.10, -0.04 + sx * 0.5); deco.rotation.set(0.15, 0, rz); g.add(deco);
    }
    // 조리 중 꼬치 (움직이는 것)
    const skewer = makeSkewer(0xedd49c); skewer.visible = false; g.add(skewer);
    // 국자 (솥에 걸쳐둔 정적 국자)
    const restLadle = new THREE.Group(); restLadle.position.set(0.13, 0.205, 0.1); restLadle.rotation.set(0.0, 0.5, 1.15); g.add(restLadle);
    restLadle.add(M(new THREE.CylinderGeometry(0.007, 0.008, 0.26, 8), std(0x8a6a44, { rough: 0.55 }), 0, 0.13, 0));
    restLadle.add(M(new THREE.SphereGeometry(0.04, 14, 8, 0, TAU, Math.PI / 2, Math.PI / 2), std(0xcfd6de, { rough: 0.3, metal: 0.85 }), 0, 0.0, 0));
    const stream = M(new THREE.CylinderGeometry(0.010, 0.012, 1, 8), basic(0xe8a23a, { transparent: true, opacity: 0.62 }), 0, 0.2, 0); stream.visible = false; g.add(stream);
    return { g, A, fire, glowRing, broth, brothMat, bubbles, bubs, cup, cupBroth, skewer, stream, restLadle };
  }

  // ---- 튀김솥 ----
  function buildFry() {
    const g = new THREE.Group(); scene.add(g);
    const A = {};
    const anchor = (name, x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); g.add(o); A['fry.' + name] = o; return o; };
    const fire = new THREE.PointLight(0xff7422, 2.6, 2.1, 1.8); fire.position.set(0, 0.12, 0); g.add(fire);
    g.add(M(new THREE.CylinderGeometry(0.31, 0.33, 0.035, 28), std(0x1e2026, { metal: 0.5, rough: 0.55 }), 0, 0.017, 0));
    const glowRing = M(new THREE.TorusGeometry(0.25, 0.013, 8, 36), basic(0xff6a22, { transparent: true, opacity: 0.9 }), 0, 0.037, 0); glowRing.rotation.x = Math.PI / 2; g.add(glowRing);
    blob(g, 0, 0, 0.38, 0.38, 0.004, 0.75);
    g.add(M(new THREE.CylinderGeometry(0.285, 0.252, 0.155, 40, 1, true), std(0x2a2c32, { metal: 0.55, rough: 0.45, side: THREE.DoubleSide }), 0, 0.108, 0));
    g.add(M(new THREE.CylinderGeometry(0.252, 0.252, 0.012, 40), std(0x1f2126, { metal: 0.5, rough: 0.55 }), 0, 0.036, 0));
    const rim = M(new THREE.TorusGeometry(0.286, 0.014, 10, 48), std(0x3a3d45, { metal: 0.65, rough: 0.38 }), 0, 0.186, 0); rim.rotation.x = Math.PI / 2; g.add(rim);
    const oilMat = new THREE.MeshStandardMaterial({ color: 0xd0951f, roughness: 0.1, metalness: 0.35, emissive: 0x3a2200, emissiveIntensity: 0.6 });
    const oil = M(new THREE.CircleGeometry(0.265, 40), oilMat, 0, 0.152, 0); oil.rotation.x = -Math.PI / 2; g.add(oil);
    // 기름 거품
    const bubbles = new THREE.Group(); g.add(bubbles);
    const bubMat = basic(0xffe9b0, { transparent: true, opacity: 0.8 });
    const bubs = [];
    for (let i = 0; i < 12; i++) { const b = M(new THREE.SphereGeometry(0.014, 8, 6), bubMat, Math.cos(i * 1.9) * (0.05 + (i % 4) * 0.055), 0.156, Math.sin(i * 1.9) * (0.05 + (i % 4) * 0.055)); bubbles.add(b); bubs.push(b); }
    // 튀김 채반 (손잡이가 +x)
    const basket = new THREE.Group(); basket.position.set(0, 0.168, 0); g.add(basket);
    const wire = std(0xb9c2cc, { metal: 0.88, rough: 0.3 });
    const bRim = M(new THREE.TorusGeometry(0.205, 0.008, 8, 36), wire, 0, 0.055, 0); bRim.rotation.x = Math.PI / 2; basket.add(bRim);
    const bBot = M(new THREE.TorusGeometry(0.17, 0.007, 8, 30), wire, 0, -0.02, 0); bBot.rotation.x = Math.PI / 2; basket.add(bBot);
    for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; basket.add(M(new THREE.CylinderGeometry(0.0035, 0.0035, 0.08, 5), wire, Math.cos(a) * 0.19, 0.018, Math.sin(a) * 0.19)); }
    basket.add(M(new THREE.BoxGeometry(0.05, 0.02, 0.02), wire, 0.205, 0.07, 0));
    const h1 = M(new THREE.CylinderGeometry(0.009, 0.009, 0.16, 8), wire, 0.235, 0.13, 0.0); h1.rotation.z = -0.5; basket.add(h1);
    basket.add(M(new THREE.CylinderGeometry(0.012, 0.012, 0.11, 8), std(0x3a2a1c, { rough: 0.8 }), 0.285, 0.20, 0));
    const basketHandleLocal = new THREE.Vector3(0.285, 0.20, 0);
    // 재료 통 3개 (오른쪽)
    // 반죽 그릇 (왼쪽 앞)
    const batter = new THREE.Group(); batter.position.set(-0.31, 0, 0.04); g.add(batter);
    batter.add(M(new THREE.CylinderGeometry(0.105, 0.07, 0.075, 24), std(0xf0ece2, { rough: 0.5 }), 0, 0.038, 0));
    const batterTop = M(new THREE.CircleGeometry(0.092, 24), std(0xf3e8c8, { rough: 0.18 }), 0, 0.076, 0); batterTop.rotation.x = -Math.PI / 2; batter.add(batterTop);
    anchor('batter', -0.31, 0.08, 0.04);
    proxy(g, 'fry:batter', -0.31, 0.06, 0.04, 0.11, 0.08);
    // 접시
    const plate = new THREE.Group(); plate.position.set(0.0, 0, 0.46); g.add(plate);
    plate.add(melamine());
    const liner = M(new THREE.CylinderGeometry(0.104, 0.098, 0.004, 9), std(0xfbf3e0, { rough: 0.85 }), 0, 0.016, 0); liner.scale.x = 1.2; plate.add(liner);
    plate.add(anchor('plate', 0, 0.05, 0));
    proxy(plate, 'fry:plate', 0, 0.04, 0, 0.16, 0.085);
    // 튀김솥 터치 영역
    anchor('fryer', 0, 0.16, 0);
    proxy(g, 'fry:fryer', 0, 0.11, 0, 0.285, 0.14);
    // 튀김 조각 (변형 3종)
    const piece = new THREE.Group(); piece.visible = false; g.add(piece);
    const pieceVariants = {};
    {
      const g1 = new THREE.Group(); // 김말이: 김초밥 롤
      const gm = std(0x1d2b20, { rough: 0.55 });
      for (let i = 0; i < 3; i++) { const c = M(new THREE.CylinderGeometry(0.018, 0.018, 0.105, 10), gm, 0, 0, (i - 1) * 0.036); c.rotation.x = Math.PI / 2; c.rotation.z = 1.57; c.position.set(0, 0.0 + (i === 1 ? 0.012 : 0), (i - 1) * 0.036); g1.add(c); }
      g1.userData.mat = gm; pieceVariants.gimmari = g1;
    }
    {
      const g2 = new THREE.Group(); // 오징어: 길쭉한 튀김
      const om = std(0xf0e2cf, { rough: 0.5 });
      for (let i = 0; i < 3; i++) { const b = M(new THREE.CapsuleGeometry(0.015, 0.085, 3, 8), om, (i - 1) * 0.028, 0, 0); b.rotation.z = Math.PI / 2; b.rotation.y = 0.25 * (i - 1); g2.add(b); }
      g2.userData.mat = om; pieceVariants.ojingeo = g2;
    }
    {
      const g3 = new THREE.Group(); // 만두
      const dm = std(0xf2e8d4, { rough: 0.5 });
      for (let i = 0; i < 2; i++) { const d = M(new THREE.SphereGeometry(0.038, 12, 8), dm, i === 0 ? -0.025 : 0.03, 0, i === 0 ? 0.01 : -0.01); d.scale.set(1.25, 0.8, 0.95); g3.add(d); }
      g3.userData.mat = dm; pieceVariants.mandu = g3;
    }
    const crumb = makeCanvasTex(128, 128, (g, w, h) => {
      g.fillStyle = '#777'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 700; i++) { const v = Math.random() * 255 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.beginPath(); g.arc(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 0, 7); g.fill(); }
    }, [2, 2]);
    for (const k in pieceVariants) { pieceVariants[k].visible = false; piece.add(pieceVariants[k]); const fm = pieceVariants[k].userData.mat; fm.bumpMap = crumb; fm.bumpScale = 4; }
    const platePiece = new THREE.Group(); platePiece.visible = false; plate.add(platePiece); platePiece.position.set(0, 0.044, 0); platePiece.scale.setScalar(1.25); // 접시 위 완성품
    for (const k in pieceVariants) { const c = pieceVariants[k].clone(true); c.name = k; platePiece.add(c); }
    // 흔들림 기름방울 풀
    const drops = [];
    const dropGeo = new THREE.SphereGeometry(0.009, 6, 5);
    const dropMat = basic(0xf2c64a);
    for (let i = 0; i < 24; i++) { const d = M(dropGeo, dropMat, 0, -5, 0); d.visible = false; g.add(d); drops.push({ m: d, vx: 0, vy: 0, vz: 0, life: 0 }); }
    // 킥 스팀용 앵커
    return { g, A, fire, glowRing, oilMat, oil, bubbles, bubs, basket, basketHandleLocal, basketRest: new THREE.Vector3(0, 0.168, 0), batter, plate, piece, pieceVariants, platePiece, drops };
  }

  const st = { tteok: buildTteok(), fish: buildFish(), fry: buildFry() };
  const stations = { tteok: st.tteok.g, fish: st.fish.g, fry: st.fry.g };

  // ---- 가스불 (화구마다 파란 불꽃 고리) ----
  const flames = [];
  const flameGeo = new THREE.ConeGeometry(0.009, 0.034, 7); flameGeo.translate(0, 0.017, 0);
  for (const [k, r] of [['tteok', 0.325], ['fish', 0.272], ['fry', 0.305]]) {
    const inner = basic(0x1e55ff, { transparent: true, opacity: 0.8, dw: false, blend: THREE.AdditiveBlending });
    const tip = basic(0xff9a3a, { transparent: true, opacity: 0.3, dw: false, blend: THREE.AdditiveBlending });
    for (let i = 0; i < 26; i++) {
      const a = i / 26 * TAU;
      const f = M(flameGeo, inner, Math.cos(a) * r, 0.034, Math.sin(a) * r);
      const f2 = M(flameGeo, tip, 0, 0.026, 0); f2.scale.set(0.55, 0.7, 0.55); f.add(f2);
      f.rotation.set(Math.sin(a) * 0.45, 0, -Math.cos(a) * 0.45);
      st[k].g.add(f); flames.push({ f, k, i });
    }
  }

  // ---- 끓는 표면 (소스·육수·기름이 실제로 일렁임) ----
  function liquidTex(base, spots) {
    return makeCanvasTex(256, 256, (g, w, h) => {
      g.fillStyle = base; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 240; i++) {
        const x = Math.random() * w, y = Math.random() * h, r = 3 + Math.random() * 15;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, spots[i % spots.length]); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
      }
    });
  }
  function liquid(mesh, r, tex) {
    mesh.geometry.dispose(); mesh.geometry = new THREE.RingGeometry(0.0005, r, 48, 16);
    mesh.material.map = tex; mesh.material.needsUpdate = true;
    return mesh;
  }
  const liquids = {
    tteok: liquid(st.tteok.sauce, 0.292, liquidTex('#ffffff', ['rgba(120,30,10,0.35)', 'rgba(255,255,255,0.8)', 'rgba(160,60,20,0.3)'])),
    fish: liquid(st.fish.broth, 0.238, liquidTex('#fff4d8', ['rgba(190,120,30,0.28)', 'rgba(255,255,230,0.7)', 'rgba(90,140,50,0.25)'])),
    fry: liquid(st.fry.oil, 0.265, liquidTex('#fff0c0', ['rgba(180,110,10,0.3)', 'rgba(255,250,200,0.6)'])),
  };
  function ripple(mesh, t, amp) {
    const p = mesh.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i);
      p.setZ(i, amp * (Math.sin(x * 47 + t * 5.1) * Math.cos(y * 53 - t * 4.3) + 0.6 * Math.sin((x + y) * 88 + t * 8.7)));
    }
    p.needsUpdate = true; mesh.geometry.computeVertexNormals();
  }

  // ---- 주방 소품: 도마·칼·썬 파·양념병 ----
  {
    const props = new THREE.Group(); scene.add(props);
    const add = (geo, mat, x, y, z, ry) => { const m = M(geo, mat, x, y, z); if (ry) m.rotation.y = ry; props.add(m); return m; };
    add(new THREE.BoxGeometry(0.34, 0.03, 0.22), std(0xb07d46, { rough: 0.75 }), -1.22, 0.935, -0.42, 0.2);
    add(new THREE.BoxGeometry(0.15, 0.006, 0.042), std(0xd5dbe2, { metal: 0.9, rough: 0.2 }), -1.18, 0.955, -0.37, -0.5);
    add(new THREE.BoxGeometry(0.09, 0.018, 0.024), std(0x2b1a10, { rough: 0.7 }), -1.08, 0.958, -0.315, -0.5);
    const green = std(0x4f9c34, { rough: 0.6 });
    for (let i = 0; i < 26; i++) { const m = add(new THREE.TorusGeometry(0.008, 0.0035, 5, 9), green, -1.3 + (i % 6) * 0.018 + Math.random() * 0.01, 0.955, -0.48 + Math.floor(i / 6) * 0.017); m.rotation.set(Math.PI / 2 + Math.random() * 0.6, 0, 0); }
    [[0xa01d12, 1.14, -0.5], [0x3a1c0c, 1.24, -0.46], [0xd8a020, 1.2, -0.62]].forEach(([c, x, z]) => {
      add(new THREE.CylinderGeometry(0.035, 0.04, 0.15, 16), std(c, { rough: 0.2 }), x, 0.995, z);
      add(new THREE.CylinderGeometry(0.014, 0.022, 0.035, 12), std(0x22242a, { rough: 0.5 }), x, 1.088, z);
    });
  }

  // ---- 손님 3명 ----
  const customers = [];
  const custPalettes = [
    { coat: 0x39598a, skin: 0xf0c09a, hair: 0x1d1a1a, hat: 0xd8b25a, scarf: 0xe8d7a8 },
    { coat: 0x8a3b46, skin: 0xe9b78e, hair: 0x2a1d16, hat: null, scarf: 0xc9553a },
    { coat: 0x2f6b52, skin: 0xf2c6a2, hair: 0x14110f, hat: 0x9a3a30, scarf: 0xf0d8a8 },
  ];
  function buildCustomer(idx) {
    const p = custPalettes[idx];
    const g = new THREE.Group();
    const inner = new THREE.Group(); g.add(inner);
    const coat = std(p.coat, { rough: 0.85 });
    const body = M(new THREE.CylinderGeometry(0.13, 0.175, 0.62, 20), coat, 0, 0.98, 0); inner.add(body);
    const shoulders = M(new THREE.SphereGeometry(0.145, 18, 12), coat, 0, 1.275, 0); shoulders.scale.set(1.16, 0.62, 0.9); inner.add(shoulders);
    const scarf = M(new THREE.TorusGeometry(0.085, 0.032, 8, 20), std(p.scarf, { rough: 0.9 }), 0, 1.325, 0.01); scarf.rotation.x = Math.PI / 2; inner.add(scarf);
    const skinM = std(p.skin, { rough: 0.55 });
    const neck = M(new THREE.CylinderGeometry(0.04, 0.045, 0.07, 10), skinM, 0, 1.36, 0); inner.add(neck);
    const head = new THREE.Group(); head.position.set(0, 1.43, 0.0); inner.add(head);
    head.add(M(new THREE.SphereGeometry(0.112, 22, 16), skinM, 0, 0, 0));
    const hairM = std(p.hair, { rough: 0.7 });
    const hair = M(new THREE.SphereGeometry(0.118, 20, 14), hairM, 0, 0.022, -0.018); hair.scale.set(1.02, 0.88, 1.0); head.add(hair);
    if (p.hat) { const hm = std(p.hat, { rough: 0.9 }); const hat = M(new THREE.SphereGeometry(0.115, 18, 12), hm, 0, 0.06, -0.005); hat.scale.set(1.03, 0.72, 1.02); head.add(hat); const brim = M(new THREE.TorusGeometry(0.108, 0.02, 8, 22), hm, 0, 0.03, -0.005); brim.rotation.x = Math.PI / 2; head.add(brim); }
    const eyeM = basic(0x1a1410);
    head.add(M(new THREE.SphereGeometry(0.0135, 8, 6), eyeM, -0.04, 0.012, 0.102));
    head.add(M(new THREE.SphereGeometry(0.0135, 8, 6), eyeM, 0.04, 0.012, 0.102));
    const cheekM = basic(0xff9e8a, { transparent: true, opacity: 0.35 });
    const chL = M(new THREE.SphereGeometry(0.02, 8, 6), cheekM, -0.058, -0.02, 0.09); chL.scale.set(1, 0.6, 0.4); head.add(chL);
    const chR = M(new THREE.SphereGeometry(0.02, 8, 6), cheekM, 0.058, -0.02, 0.09); chR.scale.set(1, 0.6, 0.4); head.add(chR);
    const smile = M(new THREE.TorusGeometry(0.024, 0.0065, 6, 14, Math.PI), std(0x7a3a30, { rough: 0.6 }), 0, -0.03, 0.105); smile.rotation.z = Math.PI; head.add(smile);
    const armM = coat;
    const armL = M(new THREE.CylinderGeometry(0.036, 0.042, 0.34, 10), armM, -0.155, 1.14, 0.10); armL.rotation.x = -0.55; inner.add(armL);
    const armR = M(new THREE.CylinderGeometry(0.036, 0.042, 0.34, 10), armM, 0.155, 1.14, 0.10); armR.rotation.x = -0.55; inner.add(armR);
    const handL = M(new THREE.SphereGeometry(0.04, 10, 8), skinM, -0.15, 1.01, 0.235); inner.add(handL);
    const handR = M(new THREE.SphereGeometry(0.04, 10, 8), skinM, 0.15, 1.01, 0.235); inner.add(handR);
    const bubble = new THREE.Object3D(); bubble.position.set(0, 1.50, 0.0); g.add(bubble);
    const chest = new THREE.Object3D(); chest.position.set(0, 1.22, 0.04); g.add(chest);
    scene.add(g);
    g.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
    return { g, inner, head, bubble, chest, fx: null };
  }
  for (let i = 0; i < 3; i++) customers.push(buildCustomer(i));

  // ---- 링 게이지 (얇은 링 + 완벽 구간 상시 표시) ----
  function makeRing() {
    const R = 0.108, TH = 0.016;
    const geo = new THREE.RingGeometry(R - TH / 2, R + TH / 2, 80, 1);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uProgress: { value: 0 }, uLo: { value: 0.70 }, uHi: { value: 0.90 }, uWarn: { value: 0.90 }, uAlpha: { value: 1 }, uTime: { value: 0 } },
      vertexShader: GAUGE_VS, fragmentShader: GAUGE_FS,
    });
    const m = new THREE.Mesh(geo, mat); m.renderOrder = 60; m.visible = false; scene.add(m);
    return m;
  }
  const rings = { tteok: makeRing(), fish: makeRing(), fry: makeRing() };

  // ---- 스팀 파티클 ----
  const steamPool = [];
  const steamSpriteMat = () => new THREE.SpriteMaterial({ map: glowTex, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false });
  for (let i = 0; i < 44; i++) {
    const sp = new THREE.Sprite(steamSpriteMat());
    sp.visible = false; sp.renderOrder = 20; scene.add(sp);
    steamPool.push({ sp, life: 0, max: 1, vx: 0, vy: 0, vz: 0, s0: 0.05, s1: 0.16, op: 0.4 });
  }
  let steamCursor = 0;
  function spawnSteam(pos, o) {
    o = o || {};
    let d = null;
    for (let i = 0; i < steamPool.length; i++) { const q = steamPool[(steamCursor + i) % steamPool.length]; if (q.life <= 0) { d = q; steamCursor = (steamCursor + i + 1) % steamPool.length; break; } }
    if (!d) { d = steamPool[steamCursor]; steamCursor = (steamCursor + 1) % steamPool.length; }
    d.life = d.max = o.life || (0.9 + Math.random() * 0.7);
    d.sp.position.set(pos.x + (Math.random() - 0.5) * (o.spread || 0.06), pos.y, pos.z + (Math.random() - 0.5) * (o.spread || 0.06));
    d.vx = (Math.random() - 0.5) * 0.05; d.vy = o.rise || (0.16 + Math.random() * 0.1); d.vz = (Math.random() - 0.5) * 0.04;
    d.s0 = o.s0 || 0.045; d.s1 = o.s1 || (0.15 + Math.random() * 0.08); d.op = o.op || 0.36;
    d.sp.material.color.setHex(o.color ?? 0xfff4e2);
    d.sp.material.rotation = Math.random() * TAU;
    d.sp.visible = true;
  }
  function updateSteam(dt) {
    for (const d of steamPool) {
      if (d.life <= 0) continue;
      d.life -= dt;
      if (d.life <= 0) { d.sp.visible = false; d.sp.material.opacity = 0; continue; }
      const t = 1 - d.life / d.max;
      d.sp.position.x += d.vx * dt; d.sp.position.y += d.vy * dt; d.sp.position.z += d.vz * dt;
      const s = lerp(d.s0, d.s1, easeOut(t)) ;
      d.sp.scale.set(s * 2.2, s * 2.2, 1);
      d.sp.material.opacity = d.op * Math.sin(Math.min(1, t * 1.25) * Math.PI) ;
    }
  }
  const steamAcc = { tteok: 0, fish: 0, cup: 0, fry: 0, pTteok: 0, pFry: 0, smokeF: 0, smokeR: 0 };

  // ---- 양손 ----
  const hands = createHands(scene);
  const handLog = [];
  let lastHandPose = '';
  const bowlLocal = { tteokLadle: hands.right.bowlLocal.tteokLadle, brothLadle: hands.right.bowlLocal.brothLadle };
  const gripLocal = hands.right.grip.position.clone();

  // ---- 레이아웃 ----
  let layoutName = 'landscape';
  let size = { w: 1, h: 1 };
  const anchors = {};
  for (const k of ['tteok', 'fish', 'fry']) Object.assign(anchors, st[k].A);

  // ---- 조리대 앞 재료통 (지금 만드는 메뉴의 통만 크게 꺼내 놓는다) ----
  const tubs = [];
  function nameTag(text, hot) {
    const tex = makeCanvasTex(256, 96, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      c.fillStyle = hot ? '#ffd05a' : '#fff4de'; c.strokeStyle = '#5a3416'; c.lineWidth = 6;
      c.beginPath(); c.roundRect(4, 4, w - 8, h - 8, 26); c.fill(); c.stroke();
      c.fillStyle = '#3a1d08'; c.font = `900 ${text.length > 6 ? 35 : text.length > 4 ? 42 : 52}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, w / 2, h / 2 + 3);
    });
    return new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, toneMapped: false });
  }
  const rnd = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
  function heap(kind) {
    const h = new THREE.Group();
    const put = (geo, mat, x, y, z, rx, ry, rz) => { const m = M(geo, mat, x, y, z); m.rotation.set(rx || 0, ry || 0, rz || 0); h.add(m); return m; };
    const spread = (i, n) => { const a = i * 2.39996, r = 0.066 * Math.sqrt((i + 0.5) / n); return [Math.cos(a) * r, Math.sin(a) * r]; };
    if (kind === 'rice') {
      const g1 = new THREE.CapsuleGeometry(0.0125, 0.052, 5, 12), m1 = std(0xfaf5e8, { rough: 0.28 });
      for (let i = 0; i < 18; i++) { const [x, z] = spread(i % 11, 11); put(g1, m1, x * 0.85, 0.028 + Math.floor(i / 11) * 0.022, z * 0.85, Math.PI / 2, rnd(i, 1) * 3, rnd(i, 2) * 3); }
    } else if (kind === 'fishcake') {
      const g1 = new THREE.BoxGeometry(0.062, 0.007, 0.045), m1 = std(0xe0a85a, { rough: 0.45 }), m2 = std(0xc98c42, { rough: 0.45 });
      for (let i = 0; i < 16; i++) { const [x, z] = spread(i % 9, 9); put(g1, i % 3 ? m1 : m2, x * 0.8, 0.022 + i * 0.0036, z * 0.8, rnd(i, 3) * 0.4 - 0.2, rnd(i, 1) * 3, rnd(i, 2) * 0.4 - 0.2); }
    } else if (kind === 'onion') {
      const g1 = new THREE.CylinderGeometry(0.0085, 0.0085, 0.032, 9, 1, true), m1 = std(0x4ea832, { rough: 0.45, side: THREE.DoubleSide }), m2 = std(0xd9efb4, { rough: 0.45, side: THREE.DoubleSide });
      for (let i = 0; i < 46; i++) { const [x, z] = spread(i % 24, 24); put(g1, i % 5 ? m1 : m2, x, 0.024 + Math.floor(i / 24) * 0.016 + rnd(i, 4) * 0.008, z, rnd(i, 1) * 3, rnd(i, 2) * 3, rnd(i, 3) * 3); }
    } else if (kind === 'sauce') {
      const paste = std(0xb51f12, { rough: 0.22 });
      const top = M(new THREE.SphereGeometry(0.084, 28, 12, 0, TAU, 0, Math.PI / 2), paste, 0, 0.018, 0); top.scale.y = 0.34; h.add(top);
      for (let i = 0; i < 5; i++) put(new THREE.TorusGeometry(0.014 + i * 0.011, 0.005, 6, 26, 4.6), paste, 0, 0.047 - i * 0.0042, 0, Math.PI / 2, 0, i * 1.7);
      put(new THREE.BoxGeometry(0.016, 0.008, 0.15), std(0x9a6a38, { rough: 0.6 }), 0.035, 0.07, 0.035, -0.45, 0.7, 0);
    } else if (kind === 'skewer') {
      for (let i = 0; i < 7; i++) {
        const sg = new THREE.Group(); sg.position.set((i - 3) * 0.022, 0.032 + (i % 2) * 0.012, 0); sg.rotation.set(0, (i - 3) * 0.05, 0); h.add(sg);
        const stick = M(new THREE.CylinderGeometry(0.0035, 0.0035, 0.21, 8), std(0xc89a5e, { rough: 0.6 }), 0, 0, 0.012); stick.rotation.x = Math.PI / 2; sg.add(stick);
        const rib = new THREE.PlaneGeometry(0.028, 0.11, 2, 28); const rp = rib.attributes.position;
        for (let v = 0; v < rp.count; v++) rp.setZ(v, Math.sin((rp.getY(v) / 0.11 + 0.5) * Math.PI * 6) * 0.011);
        rib.computeVertexNormals();
        const cake = M(rib, std(0xe6b866, { rough: 0.45, side: THREE.DoubleSide }), 0, 0, -0.025); cake.rotation.x = -Math.PI / 2; sg.add(cake);
      }
    } else if (kind === 'gimmari') {
      const g1 = new THREE.CylinderGeometry(0.017, 0.017, 0.085, 16), seaweed = std(0x1e2e1c, { rough: 0.55 }), end = std(0xe6d9b0, { rough: 0.6 });
      for (let i = 0; i < 9; i++) { const roll = put(g1, [seaweed, end, end], (i % 5 - (i < 5 ? 2 : 1.5)) * 0.033, i < 5 ? 0.033 : 0.062, rnd(i, 1) * 0.02 - 0.01, Math.PI / 2, 0, rnd(i, 2) * 0.3 - 0.15); roll.castShadow = true; }
    } else if (kind === 'ojingeo') {
      const g1 = new THREE.TorusGeometry(0.027, 0.0085, 10, 22), m1 = std(0xf6ddd0, { rough: 0.3 }), m2 = std(0xdda593, { rough: 0.35 });
      for (let i = 0; i < 12; i++) { const [x, z] = spread(i % 7, 7); put(g1, i % 4 ? m1 : m2, x * 0.8, 0.026 + i * 0.0042, z * 0.8, Math.PI / 2 + rnd(i, 1) * 0.7 - 0.35, rnd(i, 2) * 0.7 - 0.35, 0); }
    } else if (kind === 'mandu') {
      const g1 = new THREE.SphereGeometry(0.031, 18, 12), dough = std(0xf5e6c4, { rough: 0.5 }), fold = new THREE.TorusGeometry(0.023, 0.005, 8, 16, Math.PI);
      for (let i = 0; i < 7; i++) {
        const [x, z] = spread(i % 5, 5), d = new THREE.Group(); d.position.set(x * 0.9, i < 5 ? 0.033 : 0.062, z * 0.9); d.rotation.y = rnd(i, 1) * 3; h.add(d);
        const body = M(g1, dough, 0, 0, 0); body.scale.set(1.15, 0.62, 0.78); d.add(body);
        d.add(M(fold, dough, 0, 0.008, 0));
      }
    }
    return h;
  }
  function makeTub(station, key, hit, label, kind) {
    const g = new THREE.Group(); scene.add(g);
    if (kind === 'trash') {
      g.add(M(new THREE.CylinderGeometry(0.085, 0.068, 0.11, 24, 1, true), std(0x3d4a52, { metal: 0.5, rough: 0.4, side: THREE.DoubleSide }), 0, 0.055, 0));
      const rim = M(new THREE.TorusGeometry(0.086, 0.007, 8, 30), std(0x8b98a2, { metal: 0.8, rough: 0.3 }), 0, 0.11, 0); rim.rotation.x = Math.PI / 2; g.add(rim);
    } else {
      const steel = std(0xc8cfd6, { metal: 0.82, rough: 0.3, side: THREE.DoubleSide });
      g.add(M(new THREE.CylinderGeometry(0.102, 0.084, 0.05, 36, 1, true), steel, 0, 0.026, 0));
      g.add(M(new THREE.CylinderGeometry(0.084, 0.084, 0.006, 36), steel, 0, 0.005, 0));
      const rim = M(new THREE.TorusGeometry(0.103, 0.0065, 8, 40), std(0xe4e9ee, { metal: 0.9, rough: 0.2 }), 0, 0.052, 0); rim.rotation.x = Math.PI / 2; g.add(rim);
    }
    const food = heap(kind); g.add(food);
    const mats = [nameTag(label, false), nameTag(label + ' 주문!', true)];
    const tag = new THREE.Sprite(mats[0]); tag.scale.set(0.16, 0.06, 1); tag.position.set(0, 0.02, 0.125); tag.renderOrder = 20; g.add(tag);
    const a = new THREE.Object3D(); a.position.set(0, 0.05, 0); g.add(a);
    if (key) anchors[key] = a;
    proxy(g, hit, 0, 0.045, 0, 0.11, 0.08);
    const tub = { g, station, kind, food, tag, mats, hit };
    tubs.push(tub); return tub;
  }
  makeTub('tteok', 'tteok.tray.rice', 'tteok:tray:rice', '떡', 'rice');
  makeTub('tteok', 'tteok.tray.fish', 'tteok:tray:fish', '어묵', 'fishcake');
  makeTub('tteok', 'tteok.tray.onion', 'tteok:tray:onion', '대파', 'onion');
  makeTub('tteok', 'tteok.sauce', 'tteok:sauce', '고추장', 'sauce');
  makeTub('fish', 'fish.tray', 'fish:tray', '어묵 꼬치', 'skewer');
  makeTub('fry', 'fry.tray.gimmari', 'fry:tray:gimmari', '김말이', 'gimmari');
  makeTub('fry', 'fry.tray.ojingeo', 'fry:tray:ojingeo', '오징어', 'ojingeo');
  makeTub('fry', 'fry.tray.mandu', 'fry:tray:mandu', '만두', 'mandu');
  for (const k of ['tteok', 'fish', 'fry']) makeTub(k, 'trash.' + k, 'trash:' + k, '버리기', 'trash');

  // ---- 담는 그릇: 담을 차례가 되면 앞쪽 가운데로 나온다 ----
  const dishes = {};
  const scoopLoad = st.tteok.pile.clone(true); scoopLoad.children[0].visible = false; scoopLoad.scale.setScalar(0.5); scoopLoad.visible = false; scene.add(scoopLoad);
  let dishMoving = false;
  const liftPos = new THREE.Vector3(), basketFrom = new THREE.Vector3(0.04, 0.36, 0.08);
  for (const [k, obj, size, name, tagZ] of [['tteok', st.tteok.plate, 1.08, '떡볶이 접시', 0.145], ['fish', st.fish.cup, 1.35, '어묵 종이컵', 0.085], ['fry', st.fry.plate, 1.08, '튀김 접시', 0.145]]) {
    const mats = [nameTag(name, false), nameTag('손님께 드리기', true)];
    const tag = new THREE.Sprite(mats[0]); tag.position.set(0, 0.01, tagZ); tag.renderOrder = 20; obj.add(tag);
    dishes[k] = { obj, size, tag, mats, w: new THREE.Vector3(), sc: 1, shown: false };
  }
  function dishPhase(G, k) {
    const s = G.stations[k], an = s.anim && s.anim.kind;
    if (s.step === 'plated') return 'ready';
    if (k === 'tteok') return s.step === 'plate' || an === 'scoop' ? 'fill' : null;
    if (k === 'fish') return s.step === 'lifted' || s.step === 'in_cup' || an === 'lift' || an === 'cup' || an === 'broth' ? 'fill' : null;
    return ['lifting', 'shaking', 'drained'].includes(s.step) || an === 'lift' || an === 'plate' ? 'fill' : null;
  }
  const _dg = new THREE.Vector3();
  function updateDishes(dt, G, ctl) {
    const wide = layoutName === 'landscape', L = LAYOUTS[layoutName];
    const playing = G.mode === 'day' || G.mode === 'practice';
    dishMoving = false;
    for (const k in dishes) {
      const d = dishes[k], ph = playing ? dishPhase(G, k) : null, front = G.focus === k;
      d.obj.visible = !!ph;
      if (front) _dg.set(wide ? L.st[k][0] * 0.45 : 0, 0.92, wide ? -0.17 : -0.26);
      else _dg.set(wide ? L.st[k][0] : { tteok: -0.25, fish: 0, fry: 0.25 }[k], 0.92, wide ? -0.36 : -0.45);
      const sc = d.size * (front ? 1 : 0.6);
      if (!ph || !d.shown) { d.w.copy(_dg); d.sc = sc; }
      d.shown = !!ph;
      const carrying = ctl.mode === 'carry' && ctl.carry === k;
      if (!carrying) { const a = 1 - Math.exp(-12 * dt); d.w.lerp(_dg, a); d.sc += (sc - d.sc) * a; if (d.w.distanceTo(_dg) > 0.002) dishMoving = true; }
      d.obj.parent.updateWorldMatrix(true, false);
      d.obj.position.copy(d.obj.parent.worldToLocal(_v2.copy(d.w))); d.obj.rotation.set(0, 0, 0);
      d.obj.scale.setScalar(d.sc / L.scale);
      d.tag.visible = !carrying && front;
      d.tag.material = d.mats[ph === 'ready' ? 1 : 0];
      d.tag.scale.set(0.17 / d.size, 0.064 / d.size, 1);
      d.obj.updateWorldMatrix(false, true);
    }
  }
  // 어디서 어디로 끌지 보여주는 흐르는 점
  const dots = [];
  {
    const tex = makeCanvasTex(64, 64, (c) => { c.clearRect(0, 0, 64, 64); c.fillStyle = '#ffd84a'; c.strokeStyle = '#5a2a08'; c.lineWidth = 7; c.beginPath(); c.arc(32, 32, 23, 0, 7); c.fill(); c.stroke(); });
    for (let i = 0; i < 7; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, toneMapped: false })); s.renderOrder = 19; s.visible = false; scene.add(s); dots.push(s); }
  }
  const _ga = new THREE.Vector3(), _gb = new THREE.Vector3();
  function guideRoute(G) {
    const k = G.focus, s = G.stations[k];
    if (s.anim) return null;
    if (s.step === 'plated') { const i = [0, 1, 2].find((n) => platedMatches(G, n) === k); return i == null ? ['self', 'trash.' + k] : [k === 'fish' ? 'fish.cup' : k + '.plate', i]; }
    if (k === 'tteok') {
      if (s.step === 'ingredients') { const it = TTEQ_ING.find((n) => !s.added[n]); return it && ['tteok.tray.' + it, 'tteok.pan']; }
      return { sauce: ['tteok.sauce', 'tteok.pan'], plate: ['tteok.pan', 'tteok.plate'] }[s.step];
    }
    if (k === 'fish') return { empty: ['fish.tray', 'fish.pot'], lifted: ['fish.pot', 'fish.cup'], in_cup: ['fish.pot', 'fish.cup'] }[s.step];
    if (s.step === 'empty') { const o = G.orders.find((n) => n.state === 'active' && n.menu === 'fry' && n.variant); return ['fry.tray.' + (o ? o.variant : 'gimmari'), 'fry.batter']; }
    return { coated: ['fry.batter', 'fry.fryer'], drained: ['fry.fryer', 'fry.plate'] }[s.step];
  }
  function updateGuide(G, ctl, t) {
    const playing = G.mode === 'day' || G.mode === 'practice';
    const r = playing && !ctl.down ? guideRoute(G) : null;
    if (r) {
      awCopy(r[0] === 'self' ? (G.focus === 'fish' ? 'fish.cup' : G.focus + '.plate') : r[0], _ga);
      if (typeof r[1] === 'number') customers[r[1]].chest.getWorldPosition(_gb); else awCopy(r[1], _gb);
    }
    dots.forEach((s, i) => {
      s.visible = !!r; if (!r) return;
      const p = (i / dots.length + t * 0.45) % 1;
      s.position.lerpVectors(_ga, _gb, p); s.position.y += 0.04 + Math.sin(p * Math.PI) * 0.07;
      s.scale.setScalar(0.026 + 0.022 * p); s.material.opacity = Math.min(1, Math.sin(p * Math.PI) * 2.2);
    });
  }
  /** 화면의 손가락이 그릇·솥 근처인지 (넉넉하게) */
  function near(key, px, py, r) {
    const c = screenOf(key), e = project(awCopy(key, new THREE.Vector3()).add(new THREE.Vector3(r || 0.2, 0, 0)));
    return Math.hypot(px - c.x, py - c.y) <= Math.max(56, Math.abs(e.x - c.x));
  }

  function layoutTubs(L, name) {
    const wide = name === 'landscape';
    for (const k of ['tteok', 'fish', 'fry']) {
      const row = tubs.filter((u) => u.station === k && u.kind !== 'trash');
      const scale = wide ? 1 : 0.86, gap = (wide ? 0.235 : 0.178);
      const cx = wide ? L.st[k][0] * 0.45 : 0;
      row.forEach((u, i) => { u.g.position.set(cx + (i - (row.length - 1) / 2) * gap, 0.92, wide ? -0.13 : -0.17); u.g.scale.setScalar(scale); });
      const trash = tubs.find((u) => u.station === k && u.kind === 'trash');
      trash.g.position.set(cx + (wide ? 0.32 : 0.26), 0.92, wide ? -0.13 : -0.17); trash.g.scale.setScalar(scale);
    }
  }
  function updateTubs(G, ctl) {
    const playing = G.mode === 'day' || G.mode === 'practice';
    const wanted = new Set(G.orders.filter((o) => o.state === 'active' && o.menu === 'fry').map((o) => o.variant));
    const step = G.stations[G.focus].step;
    const orphan = step === 'plated' && ![0, 1, 2].some((i) => platedMatches(G, i) === G.focus);
    for (const u of tubs) {
      u.g.visible = playing && u.station === G.focus && (u.kind === 'trash' ? orphan : !dishPhase(G, G.focus));
      u.tag.material = u.mats[wanted.has(u.kind) ? 1 : 0];
      u.tag.scale.x = wanted.has(u.kind) ? 0.2 : 0.16;
      u.food.visible = !(ctl.mode === 'pick' && ctl.pick === u.hit && u.kind === 'sauce');
    }
  }

  // 손에 쥔 재료 (통에서 집은 것)
  const held = {};
  for (const [hit, kind] of [['tteok:tray:rice', 'rice'], ['tteok:tray:fish', 'fishcake'], ['tteok:tray:onion', 'onion'], ['tteok:sauce', 'sauce'], ['fish:tray', 'skewer'], ['fry:tray:gimmari', 'gimmari'], ['fry:tray:ojingeo', 'ojingeo'], ['fry:tray:mandu', 'mandu']]) {
    const h = heap(kind); h.visible = false; scene.add(h); held[hit] = h;
    if (kind !== 'skewer' && kind !== 'sauce') h.children.forEach((c, i) => { c.visible = i < (kind === 'onion' ? 16 : 5); c.position.multiplyScalar(0.55); });
    else if (kind === 'skewer') h.children.forEach((c, i) => { c.visible = i === 3; });
    else h.scale.setScalar(0.62);
  }
  let dropFrom = null;
  const DROP_TARGETS = { tteok: ['tteok.pan'], fish: ['fish.pot'], fry: ['fry.batter', 'fry.fryer'] };
  /** 손에 든 재료를 놓은 자리가 냄비(반죽 그릇) 위인지 */
  function dropOK(hit, px, py) {
    const k = hit.split(':')[0];
    return DROP_TARGETS[k].some((key) => {
      const c = screenOf(key), edge = project(anchors[key].getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0.3 * LAYOUTS[layoutName].scale, 0, 0)));
      return Math.hypot(px - c.x, py - c.y) <= Math.max(48, Math.abs(edge.x - c.x));
    });
  }
  function markDrop(v) { dropFrom = v ? v.clone() : null; }
  function applyLayout(name) {
    layoutName = name;
    const L = LAYOUTS[name];
    camera.fov = L.fov; camera.position.set(L.cam[0], L.cam[1], L.cam[2]); camera.lookAt(L.look[0], L.look[1], L.look[2]);
    camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    for (const k of ['tteok', 'fish', 'fry']) {
      const s = st[k];
      s.g.position.set(L.st[k][0], 0.92, L.st[k][1]);
      s.g.scale.setScalar(L.scale);
      s.basePos = new THREE.Vector3(L.st[k][0], 0.92, L.st[k][1]);
    }
    for (let i = 0; i < 3; i++) {
      const c = customers[i];
      c.g.position.set(L.custX[i], 0, L.custZ);
      c.g.scale.setScalar(L.custScale);
    }
    hands.right.root.scale.setScalar(L.handScale); hands.left.root.scale.setScalar(L.handScale);
    // 손님 말풍선 앵커(월드) 캐시
    scene.updateMatrixWorld(true);
  }

  function resize(w, h) {
    size = { w, h };
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const name = (w / h) < 0.82 ? 'portrait' : 'landscape';
    camLayout = '';
    applyLayout(name);
    layoutTubs(LAYOUTS[name], name);
  }

  // ---- 위치 조회 ----
  const _v = new THREE.Vector3();
  function aw(key) {
    if (key.startsWith('cust.')) {
      const i = +key.slice(5); customers[i].g.getWorldPosition(_v);
      return _v;
    }
    const o = anchors[key];
    o.getWorldPosition(_v);
    return _v;
  }
  function awCopy(key, out) { if (key.startsWith('cust.')) { return customers[+key.slice(5)].g.getWorldPosition(out); } return anchors[key].getWorldPosition(out); }
  function project(v) {
    _v.copy(v).project(camera);
    return { x: (_v.x * 0.5 + 0.5) * size.w, y: (-_v.y * 0.5 + 0.5) * size.h, nx: _v.x, ny: _v.y, nz: _v.z };
  }
  function screenOf(key) {
    const tmp = new THREE.Vector3();
    if (key.startsWith('cust.')) {
      const i = +key.slice(5); customers[i].bubble.getWorldPosition(tmp); return project(tmp);
    }
    const o = anchors[key]; if (!o) return null; o.getWorldPosition(tmp); return project(tmp);
  }
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const _pkP = new THREE.Vector3(), _pkR = new THREE.Vector3(), _pkRt = new THREE.Vector3(), _pkUp = new THREE.Vector3(), _pkFw = new THREE.Vector3();
  /** 화면상에서 포인터에 가장 가까운(반지름으로 정규화) 조작 대상을 고른다 */
  function pick(px, py) {
    let best = null, bestScore = 1e9;
    camera.matrixWorld.extractBasis(_pkRt, _pkUp, _pkFw);
    for (const m of hitProxies) {
      if (m.parent && !m.parent.visible) continue;
      m.getWorldPosition(_pkP);
      _pkR.setFromMatrixScale(m.matrixWorld);
      const rw = _pkR.x;
      const c = project(_pkP);
      _pkR.copy(_pkP).addScaledVector(_pkRt, rw);
      const e = project(_pkR);
      const rpx = Math.max(8, Math.hypot(e.x - c.x, e.y - c.y));
      const d = Math.hypot(px - c.x, py - c.y);
      if (d <= rpx * 1.1) { const sc = d / rpx; if (sc < bestScore) { bestScore = sc; best = m.userData.key; } }
    }
    return best;
  }
  function pickNdc(nx, ny) { return pick((nx * 0.5 + 0.5) * size.w, (-ny * 0.5 + 0.5) * size.h); }
  function rayPlaneNdc(nx, ny, planeY, out) {
    ndc.set(nx, ny); raycaster.setFromCamera(ndc, camera);
    const r = raycaster.ray;
    if (Math.abs(r.direction.y) < 1e-5) return null;
    const t = (planeY - r.origin.y) / r.direction.y;
    if (t <= 0) return null;
    return (out || new THREE.Vector3()).copy(r.direction).multiplyScalar(t).add(r.origin);
  }
  function rayPlane(px, py, planeY, out) { return rayPlaneNdc((px / size.w) * 2 - 1, -(py / size.h) * 2 + 1, planeY, out); }
  function slotAt(px, py) {
    let best = -1, bestD = 1e9;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), p1 = new THREE.Vector3(), p2 = new THREE.Vector3();
    for (let i = 0; i < 3; i++) {
      const c = customers[i];
      c.chest.getWorldPosition(a); c.bubble.getWorldPosition(b);
      const s1 = project(a), s2 = project(b);
      const cx = (s1.x + s2.x) / 2, cy = (s1.y + s2.y) / 2;
      const dy = Math.abs(s2.y - s1.y);
      p1.copy(a); p2.copy(a); p2.x += 0.30 * LAYOUTS[layoutName].custScale;
      const sw = Math.abs(project(p2).x - s1.x);
      const r = Math.max(44, Math.min(90, Math.max(dy * 1.1, sw * 1.05)));
      const d = Math.hypot(px - cx, py - cy);
      if (d <= r && d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  // ---- 손님 FX ----
  function custFx(slot, kind) { const c = customers[slot]; if (!c) return; c.fx = { kind, t: 0, dur: kind === 'happy' ? 0.9 : kind === 'arrive' ? 0.55 : 0.8 }; }
  function updateCustomers(dt, t) {
    for (let i = 0; i < 3; i++) {
      const c = customers[i];
      const ph = i * 1.7;
      let y = 0, rot = 0, sy = 1, arm = 0;
      // 기본 숨쉬기
      c.inner.position.y = Math.sin(t * 1.6 + ph) * 0.006;
      c.head.rotation.z = Math.sin(t * 0.9 + ph) * 0.045;
      c.head.rotation.x = Math.sin(t * 0.7 + ph * 1.3) * 0.03;
      if (c.fx) {
        c.fx.t += dt; const p = clamp(c.fx.t / c.fx.dur, 0, 1);
        if (c.fx.kind === 'arrive') { const s = 0.82 + 0.18 * easeOut(Math.min(1, p * 2.2)); c.g.scale.setScalar(LAYOUTS[layoutName].custScale * s + (p < 0.25 ? 0.02 * Math.sin(p * 24) : 0)); c.inner.position.y = Math.sin(p * Math.PI) * 0.05; }
        else if (c.fx.kind === 'happy') { y = Math.abs(Math.sin(p * Math.PI * 2)) * 0.08 * (1 - p); rot = Math.sin(p * Math.PI * 3) * 0.08; arm = Math.sin(p * Math.PI) * 0.9; }
        else if (c.fx.kind === 'leave') { rot = -p * 0.5; y = -p * 0.05; if (p > 0.6) c.inner.position.y -= (p - 0.6) * 1.2; }
        if (p >= 1) { c.fx = null; c.g.scale.setScalar(LAYOUTS[layoutName].custScale); }
      }
      c.g.position.y = y;
      c.g.rotation.y = rot;
      // 팔 흔들기(서빙 만족)
      c.g.children[0].rotation.x = -arm * 0.3;
    }
  }

  // ---- updater: 게임 상태 → 3D ----
  let lastTteokStep = '', lastFishStep = '', lastFryStep = '';
  let stirSpin = 0, lastStir = null;
  const toss = { rice: -1, fish: -1, onion: -1 };
  let shakeT = -10;
  let prevMode = '';
  const idleR = new THREE.Vector3(), idleL = new THREE.Vector3();
  const rt = { pos: new THREE.Vector3(), euler: [0, 0, 0], grip: 0.34, tool: null, pose: 'idle' };
  const lt = { pos: new THREE.Vector3(), euler: [0, 0, 0], grip: 0.34, tool: null, pose: 'idle' };
  const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _cq = new THREE.Quaternion(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();

  const _t = { a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), d: new THREE.Vector3(), e: new THREE.Vector3(), f: new THREE.Vector3(), g: new THREE.Vector3(), h: new THREE.Vector3(), off: new THREE.Vector3() };

  function camQFromEuler(euler) { _e.set(euler[0], euler[1], euler[2], 'XYZ'); return _q.setFromEuler(_e).premultiply(camera.quaternion); }
  function placeBowl(target, bowlWorld, poseName, tool, rzAdd) {
    const P = POSES[poseName];
    const e = [P.rx, P.ry, P.rz + (rzAdd || 0)];
    target.euler = e; target.tool = tool; target.grip = P.grip; target.pose = poseName;
    camQFromEuler(e);
    _t.off.copy(bowlLocal[tool]).multiplyScalar(hands.right.root.scale.x).applyQuaternion(_q);
    target.pos.copy(bowlWorld).sub(_t.off);
  }
  function setHand(target, pos, poseName, extra) {
    const P = POSES[poseName];
    let ry = P.ry + ((extra && extra.ry) || 0), rz = P.rz + ((extra && extra.rz) || 0);
    if (target === lt && poseName !== 'carryL') { ry = -ry; rz = -rz; }
    target.euler = [P.rx + ((extra && extra.rx) || 0), ry, rz];
    target.grip = (extra && extra.grip != null) ? extra.grip : P.grip;
    target.tool = (extra && extra.tool) || null;
    target.pose = poseName;
    target.pos.copy(pos);
  }
  function gripWorld(out) { return out.copy(gripLocal).applyMatrix4(hands.right.root.matrixWorld); }
  function handleWorld(out) { return out.copy(st.fry.basketHandleLocal).applyMatrix4(st.fry.basket.matrixWorld); }

  function computeHands(G, ctl, t) {
    const T = G.stations.tteok, F = G.stations.fish, R = G.stations.fry;
    const S = LAYOUTS[layoutName].scale;
    const aT = T.anim, aF = F.anim, aR = R.anim;
    const ir = rayPlaneNdc(0.95, layoutName === 'portrait' ? -0.34 : -0.72, 1.0, idleR), il = rayPlaneNdc(-0.95, layoutName === 'portrait' ? -0.34 : -0.72, 1.0, idleL);
    if (!ir) idleR.set(0.36, 1.0, -0.2);
    if (!il) idleL.set(-0.36, 1.0, -0.2);
    setHand(rt, idleR, 'idle'); rt.tool = null;
    setHand(lt, idleL, 'idle'); lt.tool = null;

    const panC = awCopy('tteok.pan', _t.a);
    const potC = awCopy('fish.pot', _t.b);
    const fryC = awCopy('fry.fryer', _t.c);
    const panTopY = 0.92 + 0.125 * S;
    const potTopY = 0.92 + 0.145 * S;
    const oilY = 0.92 + 0.155 * S;
    const ptr = ctl.ptrWorld;

    const hoverAt = (yAdd) => { if (ctl.inside && ptr) { _t.d.copy(ptr); _t.d.y = Math.max(1.0, ptr.y) + (yAdd || 0.06); setHand(rt, _t.d, 'hover'); rt.tool = null; } };
    const supportLeft = (station) => {
      if (layoutName === 'portrait') return; // 좁은 화면에서는 왼팔이 냄비를 가리지 않게 쉬게 둔다
      if (station === 'tteok') { _t.g.set(panC.x - 0.33 * S, panTopY + 0.08, panC.z + 0.06); setHand(lt, _t.g, 'hold', { grip: 0.78, rz: 0.2 }); }
      else if (station === 'fish') { _t.g.set(potC.x - 0.28 * S, potTopY - 0.02, potC.z + 0.04); setHand(lt, _t.g, 'hold'); }
      else if (station === 'fry') { _t.g.set(fryC.x - 0.29 * S, oilY + 0.02, fryC.z + 0.03); setHand(lt, _t.g, 'hold'); }
    };

    // ---- 양손으로 접시/컵 들고 서빙 ----
    if (ctl.mode === 'carry' && ctl.carryPos) {
      const c = ctl.carryPos;
      const hw = ctl.carry === 'fish' ? 0.08 : 0.15;
      _t.d.set(c.x + hw, c.y - 0.035, c.z - 0.02); setHand(rt, _t.d, 'carryR'); rt.tool = null;
      _t.e.set(c.x - hw, c.y - 0.035, c.z - 0.02); setHand(lt, _t.e, 'carryL'); lt.tool = null;
      return;
    }

    if (ctl.mode === 'pick' && ctl.pick && ptr) {
      const at = _t.d.set(ptr.x + 0.045, 1.13, ptr.z + 0.13);
      setHand(rt, at, 'pinch', { grip: 0.6 }); rt.tool = null;
      return;
    }

    // ---- 떡볶이 ----
    if (ctl.mode === 'stir') {
      const ang = ctl.stirAngle;
      const rr = 0.125 * S + 0.02;
      _t.d.set(panC.x + Math.cos(ang) * rr, panTopY + 0.012 + Math.sin(ang * 2) * 0.006, panC.z + Math.sin(ang) * rr);
      placeBowl(rt, _t.d, 'stir', 'tteokLadle', 0.12 + Math.sin(ang * 2) * 0.1);
      supportLeft('tteok');
      return;
    }
    if (aT && aT.kind === 'sauce') {
      const p = clamp(aT.t / aT.dur, 0, 1);
      const bowlTop = awCopy('tteok.sauce', _t.d); bowlTop.y += 0.09 * S;
      const panAbove = _t.e.set(panC.x + 0.05 * S, panTopY + 0.26 + 0.1 * S, panC.z + 0.02);
      let bp, rzAdd = 0;
      if (p < 0.28) bp = bowlTop;
      else if (p < 0.45) { const k = ease((p - 0.28) / 0.17); bp = new THREE.Vector3().lerpVectors(bowlTop, panAbove, k); bp.y += Math.sin(k * Math.PI) * 0.08; }
      else if (p < 0.78) { bp = panAbove; rzAdd = Math.sin(clamp((p - 0.45) / 0.33, 0, 1) * Math.PI) * 0.78; }
      else { const k = ease((p - 0.78) / 0.22); bp = new THREE.Vector3().lerpVectors(panAbove, bowlTop, k); }
      placeBowl(rt, bp, 'pour', 'tteokLadle', rzAdd);
      supportLeft('tteok');
      return;
    }
    if (aT && aT.kind === 'scoop') {
      const p = clamp(aT.t / aT.dur, 0, 1);
      const pl = awCopy('tteok.plate', _t.f); pl.y += 0.07;
      const panIn = _t.d.set(panC.x, panTopY + 0.03, panC.z);
      let bp, rzAdd = 0;
      if (p < 0.3) { bp = _t.e.copy(panIn); }
      else if (p < 0.68) { const k = ease((p - 0.3) / 0.38); bp = new THREE.Vector3().lerpVectors(panIn, pl, k); bp.y += Math.sin(k * Math.PI) * 0.14; }
      else { bp = new THREE.Vector3().copy(pl); rzAdd = Math.sin(clamp((p - 0.68) / 0.32, 0, 1) * Math.PI) * 0.8; }
      placeBowl(rt, bp, 'scoop', 'tteokLadle', rzAdd);
      _t.g.set(pl.x - 0.14 * S, pl.y - 0.04, pl.z + 0.02); if (layoutName !== 'portrait') setHand(lt, _t.g, 'hold', { grip: 0.55 });
      return;
    }
    if (ctl.mode === 'scoopDrag') {
      if (ptr) { _t.d.set(ptr.x, 1.1, ptr.z); placeBowl(rt, _t.d, 'scoop', 'tteokLadle', 0.1); scoopLoad.visible = true; scoopLoad.position.set(ptr.x, 1.1, ptr.z); }
      const pl = awCopy('tteok.plate', _t.f);
      _t.g.set(pl.x - 0.14 * S, pl.y - 0.02, pl.z + 0.02); if (layoutName !== 'portrait') setHand(lt, _t.g, 'hold', { grip: 0.55 });
      return;
    }
    if (T.step === 'plate') {
      const ang = t * 1.4;
      _t.d.set(panC.x + Math.cos(ang) * 0.07 * S, panTopY + 0.012, panC.z + Math.sin(ang) * 0.07 * S + 0.02);
      placeBowl(rt, _t.d, 'scoop', 'tteokLadle', 0.1);
      const pl = awCopy('tteok.plate', _t.f);
      _t.g.set(pl.x - 0.14 * S, pl.y - 0.02, pl.z + 0.02); if (layoutName !== 'portrait') setHand(lt, _t.g, 'hold', { grip: 0.55 });
      return;
    }
    if (T.step === 'sauce') {
      const sb = awCopy('tteok.sauce', _t.d); sb.y += 0.09 * S + Math.sin(t * 3) * 0.006;
      placeBowl(rt, sb, 'pour', 'tteokLadle', 0.05);
      supportLeft('tteok');
      return;
    }

    // ---- 어묵 ----
    if (aF && aF.kind === 'dip') {
      const p = ease(clamp(aF.t / aF.dur, 0, 1));
      const tr = dropFrom ? _t.d.copy(dropFrom) : awCopy('fish.tray', _t.d); tr.y += 0.07;
      const to = _t.e.set(potC.x, potTopY + 0.05, potC.z);
      const pos = new THREE.Vector3().lerpVectors(tr.clone(), to.clone(), p); pos.y += Math.sin(p * Math.PI) * 0.08;
      setHand(rt, pos, 'pinch', { grip: 0.9 });
      supportLeft('fish');
      return;
    }
    if (aF && aF.kind === 'lift') {
      const p = ease(clamp(aF.t / aF.dur, 0, 1));
      const from = _t.d.set(potC.x, potTopY + 0.05, potC.z);
      const to = _t.e.set(potC.x + 0.06 * S, potTopY + 0.34 + Math.sin(t * 2.2) * 0.006, potC.z + 0.05);
      const pos = new THREE.Vector3().lerpVectors(from.clone(), to.clone(), p);
      setHand(rt, pos, 'holdSkewer');
      supportLeft('fish');
      return;
    }
    if (F.step === 'lifted') {
      if (ctl.mode === 'place' && ptr) _t.d.set(ptr.x, 1.2, ptr.z);
      else _t.d.set(potC.x + 0.06 * S, potTopY + 0.34 + Math.sin(t * 2.2) * 0.006, potC.z + 0.05);
      liftPos.copy(_t.d);
      setHand(rt, _t.d, 'holdSkewer');
      const cup = awCopy('fish.cup', _t.f);
      _t.g.set(cup.x - 0.02, cup.y + 0.02 + Math.sin(t * 2) * 0.004, cup.z + 0.09); if (layoutName !== 'portrait') setHand(lt, _t.g, 'hold', { grip: 0.62 });
      return;
    }
    if (aF && aF.kind === 'cup') {
      const p = ease(clamp(aF.t / aF.dur, 0, 1));
      const from = liftPos.clone();
      const cup = awCopy('fish.cup', _t.f); const to = new THREE.Vector3(cup.x, cup.y + 0.20, cup.z);
      const pos = new THREE.Vector3().lerpVectors(from, to, p); pos.y += Math.sin(p * Math.PI) * 0.06;
      setHand(rt, pos, 'holdSkewer');
      _t.g.set(cup.x - 0.02, cup.y + 0.02, cup.z + 0.09); if (layoutName !== 'portrait') setHand(lt, _t.g, 'hold', { grip: 0.62 });
      return;
    }
    if (F.step === 'in_cup') {
      const cup = awCopy('fish.cup', _t.f);
      _t.g.set(cup.x - 0.02, cup.y + 0.02 + Math.sin(t * 2) * 0.004, cup.z + 0.09); if (layoutName !== 'portrait') setHand(lt, _t.g, 'hold', { grip: 0.62 });
      if (ctl.mode === 'brothDrag') {
        if (ptr) { _t.d.set(ptr.x, 1.14, ptr.z); placeBowl(rt, _t.d, 'ladleBroth', 'brothLadle', 0.08); }
      } else {
        const ang = t * 0.9;
        _t.d.set(potC.x + Math.cos(ang) * 0.10 * S, potTopY + 0.012, potC.z + Math.sin(ang) * 0.10 * S);
        placeBowl(rt, _t.d, 'ladleBroth', 'brothLadle', 0.08);
      }
      return;
    }
    if (aF && aF.kind === 'broth') {
      const p = clamp(aF.t / aF.dur, 0, 1);
      const cup = awCopy('fish.cup', _t.f);
      const potAbove = new THREE.Vector3(potC.x + 0.02, potTopY + 0.24, potC.z + 0.02);
      const cupAbove = new THREE.Vector3(cup.x - 0.02, cup.y + 0.20, cup.z + 0.02);
      let bp, rzAdd = 0;
      if (p < 0.25) bp = potAbove;
      else if (p < 0.5) { const k = ease((p - 0.25) / 0.25); bp = new THREE.Vector3().lerpVectors(potAbove, cupAbove, k); bp.y += Math.sin(k * Math.PI) * 0.07; }
      else if (p < 0.82) { bp = new THREE.Vector3().copy(cupAbove); bp.y += Math.sin(clamp((p - 0.5) / 0.32, 0, 1) * Math.PI) * 0.03; rzAdd = Math.sin(clamp((p - 0.5) / 0.32, 0, 1) * Math.PI) * 0.85; }
      else { const k = ease((p - 0.82) / 0.18); bp = new THREE.Vector3().lerpVectors(cupAbove, potAbove, k); }
      placeBowl(rt, bp, 'pourBroth', 'brothLadle', rzAdd);
      _t.g.set(cup.x - 0.02, cup.y + 0.02, cup.z + 0.09); if (layoutName !== 'portrait') setHand(lt, _t.g, 'hold', { grip: 0.62 });
      return;
    }

    // ---- 튀김 ----
    if (aR && aR.kind === 'dip') {
      const p = clamp(aR.t / aR.dur, 0, 1);
      const variant = R.variant || 'gimmari';
      const tr = dropFrom ? _t.d.copy(dropFrom) : awCopy('fry.tray.' + variant, _t.d); tr.y += 0.08;
      const bat = awCopy('fry.batter', _t.e); const batTop = new THREE.Vector3(bat.x, bat.y + 0.02, bat.z);
      const above = new THREE.Vector3(bat.x, bat.y + 0.20, bat.z + 0.02);
      const pos = new THREE.Vector3();
      if (p < 0.3) { pos.copy(tr).lerp(batTop, ease(p / 0.3)); pos.y += Math.sin((p / 0.3) * Math.PI) * 0.05; }
      else if (p < 0.68) { pos.copy(batTop); pos.y += Math.sin(((p - 0.3) / 0.38) * Math.PI) * 0.03; }
      else { const k = ease((p - 0.68) / 0.32); pos.lerpVectors(batTop, above, k); }
      setHand(rt, pos, p < 0.3 ? 'pinch' : 'drop', { grip: 0.86 });
      _t.g.set(bat.x - 0.13 * S, bat.y + 0.02, bat.z + 0.03); setHand(lt, _t.g, 'hold');
      return;
    }
    if (R.step === 'coated') {
      const bat = awCopy('fry.batter', _t.e);
      if (ctl.inside && ptr) hoverAt(0.07); else { _t.d.set(bat.x, bat.y + 0.2 + Math.sin(t * 2) * 0.005, bat.z); setHand(rt, _t.d, 'pinch', { grip: 0.86 }); }
      _t.g.set(bat.x - 0.13 * S, bat.y + 0.02, bat.z + 0.03); setHand(lt, _t.g, 'hold');
      return;
    }
    if (aR && aR.kind === 'drop') {
      const p = ease(clamp(aR.t / aR.dur, 0, 1));
      const from = (ctl.inside && ptr) ? new THREE.Vector3(ptr.x, Math.max(1.0, ptr.y) + 0.07, ptr.z) : new THREE.Vector3(fryC.x, oilY + 0.26, fryC.z);
      const to = new THREE.Vector3(fryC.x, oilY + 0.13, fryC.z);
      const pos = new THREE.Vector3().lerpVectors(from, to, p);
      setHand(rt, pos, 'drop', { grip: 0.5 });
      supportLeft('fry');
      return;
    }
    if ((aR && (aR.kind === 'lift' || aR.kind === 'plate')) || R.step === 'lifting' || R.step === 'shaking' || R.step === 'drained') {
      // 채반 잡는 손은 update() 에서 채반 손잡이 월드 위치로 설정
      return;
    }

    // ---- 기본: 포인터 추적 ----
    hoverAt(0.06);
    let stKey = null;
    if (ctl.mode === 'liftDrag' || ctl.mode === 'brothDrag') stKey = (ctl.downHit || '').split(':')[0];
    else if (ctl.hoverKey) stKey = ctl.hoverKey.split(':')[0];
    else if (G.mode === 'day' || G.mode === 'practice') {
      if (F.step === 'cooking') stKey = 'fish'; else if (R.step === 'frying') stKey = 'fry'; else if (T.step === 'stir') stKey = 'tteok';
    }
    if (stKey) supportLeft(stKey);
  }

  // 손이 잡고 있는 물체(꼬치·튀김)를 손 위치에 맞춰 배치
  function updateHeldProps(G, ctl, t) {
    const S = LAYOUTS[layoutName].scale;
    const F = G.stations.fish;
    const sg = st.fish.g;
    const w2l = (v) => sg.worldToLocal(v.clone());
    const potC = awCopy('fish.pot', new THREE.Vector3());
    const gw = gripWorld(new THREE.Vector3());
    const cupW = new THREE.Vector3(); st.fish.cup.getWorldPosition(cupW);
    const cupLift = 0.11 * dishes.fish.sc - 0.06 * S; // 어묵이 컵 위로 올라와 보이게
    const sk = st.fish.skewer;
    const fase = F.anim;
    if (F.step === 'empty') { sk.visible = false; return; }
    sk.visible = true;
    const cakeMat = sk.userData.cakeMat;
    const kD = clamp(F.doneness || 0, 0, 1.1);
    cakeMat.color.setRGB(lerp(0.93, 0.80, kD), lerp(0.83, 0.50, kD), lerp(0.62, 0.20, kD));
    let wp;
    if (fase && fase.kind === 'dip') {
      const p = ease(clamp(fase.t / fase.dur, 0, 1));
      const tr = dropFrom ? dropFrom.clone() : awCopy('fish.tray', new THREE.Vector3()); tr.y += 0.06;
      const to = potC.clone(); to.y += 0.04;
      wp = new THREE.Vector3().lerpVectors(tr, to, p); wp.y += Math.sin(p * Math.PI) * 0.1;
      sk.position.copy(w2l(wp)); sk.rotation.set(0.1, 0, 0.25 - 0.25 * p);
    } else if (fase && fase.kind === 'lift') {
      const p = ease(clamp(fase.t / fase.dur, 0, 1));
      const from = potC.clone(); from.y += 0.04;
      const to = new THREE.Vector3(potC.x + 0.06 * S, potC.y + 0.34, potC.z + 0.05);
      wp = new THREE.Vector3().lerpVectors(from, to, p);
      sk.position.copy(w2l(wp)); sk.rotation.set(0.1, 0, 0.3 - 0.2 * p);
    } else if (F.step === 'cooking') {
      wp = potC.clone(); wp.y += 0.04 + Math.sin(t * 2.4) * 0.004;
      sk.position.copy(w2l(wp)); sk.rotation.set(0.08, 0, 0.22 + Math.sin(t * 1.1) * 0.03);
    } else if (F.step === 'lifted') {
      sk.position.copy(w2l(gw)); sk.rotation.set(0.15, 0.1, -0.15);
    } else if (fase && fase.kind === 'cup') {
      const p = ease(clamp(fase.t / fase.dur, 0, 1));
      const from = gw.clone();
      const to = new THREE.Vector3(cupW.x, cupW.y + cupLift, cupW.z);
      sk.position.copy(w2l(new THREE.Vector3().lerpVectors(from, to, p))); sk.rotation.set(0.18, 0, 0.22);
    } else {
      sk.position.copy(w2l(new THREE.Vector3(cupW.x, cupW.y + cupLift, cupW.z)));
      sk.rotation.set(0.16, 0.05, 0.24);
    }
  }

  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), goalPos = new THREE.Vector3(), goalLook = new THREE.Vector3(), spot = new THREE.Vector3();
  let camLayout = '', camMoving = false;
  function leanIn(dt, G, ctl) {
    const L = LAYOUTS[layoutName];
    goalPos.fromArray(L.cam); goalLook.fromArray(L.look);
    const k = G.focus, s = G.stations[k];
    const busy = s && (G.mode === 'day' || G.mode === 'practice') && ctl.mode !== 'carry' && s.step !== 'plated' && s.step !== 'empty'
      && !(s.step === 'ingredients' && !Object.values(s.added).some(Boolean));
    if (busy) {
      const wide = layoutName === 'landscape';
      spot.set(L.st[k][0] * (wide ? 1 : 0.3), 1.02, L.st[k][1] + 0.06);
      goalLook.lerp(spot, wide ? 0.5 : 0.3);
      spot.y += wide ? 0.68 : 0.95; spot.z += wide ? 0.88 : 1.0;
      goalPos.lerp(spot, wide ? 0.34 : 0.18);
    }
    if (camLayout !== layoutName) { camLayout = layoutName; camPos.fromArray(L.cam); camLook.fromArray(L.look); }
    if (!ctl.down) { const a = 1 - Math.exp(-7 * dt); camPos.lerp(goalPos, a); camLook.lerp(goalLook, a); }
    camMoving = camPos.distanceTo(goalPos) + camLook.distanceTo(goalLook) > 0.004;
    camera.position.copy(camPos); camera.lookAt(camLook); camera.updateMatrixWorld(true);
  }

  function update(dt, G, ctl, t) {
    nowT = t;
    updateTubs(G, ctl);
    scoopLoad.visible = false;
    updateDishes(dt, G, ctl);
    updateGuide(G, ctl, t);
    for (const k in held) held[k].visible = false;
    leanIn(dt, G, ctl);
    for (const { f, k, i } of flames) {
      const on = G.stations[k].step === 'frying' || G.stations[k].step === 'cooking' || G.stations[k].step === 'stir';
      f.scale.y = (on ? 1.15 : 0.6) * (0.85 + 0.25 * Math.sin(t * 17 + i * 2.3));
    }
    ripple(liquids.tteok, t, G.stations.tteok.sauce > 0 ? 0.0022 : 0.0005);
    ripple(liquids.fish, t, G.stations.fish.step === 'cooking' ? 0.0026 : 0.0009);
    ripple(liquids.fry, t, G.stations.fry.step === 'frying' ? 0.0032 : 0.0005);
    // 모드/리셋 감지
    if (G.mode !== prevMode) {
      prevMode = G.mode;
      lastTteokStep = lastFishStep = lastFryStep = '';
      for (const k in toss) toss[k] = -1;
    }
    const S = LAYOUTS[layoutName].scale;
    const T = G.stations.tteok, F = G.stations.fish, R = G.stations.fry;
    const active = G.mode === 'day' || G.mode === 'practice';

    // ---------- 떡볶이 ----------
    {
      const s = st.tteok;
      for (const item of TTEQ_ING) {
        const grp = item === 'rice' ? s.riceG : item === 'fish' ? s.fishG : s.onionG;
        const added = T.added[item];
        grp.visible = added;
        const from = s.g.worldToLocal(dropFrom && toss[item] >= 0 ? _v3.copy(dropFrom) : anchors['tteok.tray.' + item].getWorldPosition(_v3));
        const tx = from.x, tz = from.z;
        const n = grp.children.length;
        for (let c = 0; c < n; c++) {
          const m = grp.children[c];
          if (!m.userData.home) { m.userData.home = m.position.clone(); m.userData.rot = m.rotation.clone(); }
          const h = m.userData.home, r0 = m.userData.rot;
          const p = added && toss[item] >= 0 ? clamp((toss[item] - (c / n) * 0.3) / 0.34, 0, 1) : 1;
          const k = ease(p), fall = Math.sin(p * Math.PI);
          m.visible = p > 0;
          m.position.set(lerp(tx, h.x, k), h.y + fall * (0.19 + (c % 3) * 0.02), lerp(tz, h.z, k));
          m.rotation.set(r0.x + (1 - k) * 4, r0.y, r0.z + (1 - k) * 3);
          if (p >= 1 && T.sauce > 0) m.position.y += Math.sin(t * 7 + c * 1.9) * 0.0025;
        }
        if (toss[item] >= 0) { toss[item] += dt; if (toss[item] > 0.66) toss[item] = -1; }
      }
      // 국자를 돌리는 방향으로 재료가 함께 돈다
      if (ctl.mode === 'stir') {
        if (lastStir != null) { let d = ctl.stirAngle - lastStir; d = Math.atan2(Math.sin(d), Math.cos(d)); stirSpin += d * 0.55; }
        lastStir = ctl.stirAngle;
      } else lastStir = null;
      if (T.step === 'ingredients') stirSpin = 0;
      s.riceG.rotation.y = s.fishG.rotation.y = s.onionG.rotation.y = -stirSpin;
      // 소스 색/광택
      const pouring = T.anim && T.anim.kind === 'sauce' ? clamp((T.anim.t / T.anim.dur - 0.36) / 0.4, 0, 1) : 0;
      const sauceAmt = T.step === 'sauce' ? pouring : clamp(T.sauce, 0, 1);
      const coat = clamp(sauceAmt * 0.3 + T.stir * 0.85, 0, 1);
      s.sauceMat.color.setRGB(lerp(0.56, 0.80, coat), lerp(0.30, 0.14, coat), lerp(0.17, 0.10, coat));
      s.sauceMat.roughness = lerp(0.55, 0.12, clamp(T.stir * 1.2, 0, 1));
      s.sauceMat.emissive = new THREE.Color(0x3a0804); s.sauceMat.emissiveIntensity = clamp(T.stir * 0.5, 0, 1) * 0.5;
      s.swirlMat.opacity = clamp(T.stir * 0.5, 0, 0.45) * (0.6 + 0.4 * Math.sin(t * 5));
      s.swirl.rotation.z = t * (0.6 + T.stir * 3.0); s.swirl2.rotation.z = -t * (0.8 + T.stir * 3.5);
      const coatC = new THREE.Color(0.96, 0.92, 0.84).lerp(new THREE.Color(0.86, 0.26, 0.16), coat);
      s.whiteMat.color.copy(coatC);
      const coatF = new THREE.Color(0.89, 0.72, 0.43).lerp(new THREE.Color(0.88, 0.36, 0.16), coat);
      s.fishMat.color.copy(coatF);
      // 소스 물줄기
      const stm = s.stream;
      if (T.anim && T.anim.kind === 'sauce') {
        const p = T.anim.t / T.anim.dur;
        if (p > 0.42 && p < 0.82) {
          stm.visible = true;
          stm.position.set(0.03, 0.235, 0.02);
          stm.scale.set(1 + Math.sin(t * 30) * 0.15, 0.21 + Math.sin(t * 41) * 0.015, 1 + Math.sin(t * 27) * 0.15);
        } else stm.visible = false;
      } else stm.visible = false;
      // 접시 더미
      s.pile.visible = T.step === 'plated' || !!(T.anim && T.anim.kind === 'scoop' && T.anim.t / T.anim.dur > 0.62);
      if (T.anim && T.anim.kind === 'scoop') { const p = clamp((T.anim.t / T.anim.dur - 0.62) / 0.3, 0, 1); s.pile.scale.setScalar(0.5 + 0.5 * easeOut(p)); }
      else s.pile.scale.setScalar(1);
      // 접시 들고 서빙
      if (ctl.mode === 'carry' && ctl.carry === 'tteok' && ctl.carryPos) {
        const loc = s.g.worldToLocal(_v2.copy(ctl.carryPos));
        s.plate.position.set(loc.x, loc.y - 0.05, loc.z); s.plate.rotation.z = -0.05; s.plate.rotation.y = 0.2;
      }
      s.glowRing.material.opacity = 0.55 + 0.25 * Math.sin(t * 6.2);
      s.fire.intensity = 1.4 + 0.35 * Math.sin(t * 9.1);
    }

    // ---------- 어묵 ----------
    {
      const s = st.fish;
      const a = F.anim;
      // 꼬치/컵/브로스
      const cupBrothAmt = a && a.kind === 'broth' ? ease(clamp((a.t / a.dur - 0.45) / 0.35, 0, 1)) : clamp(F.broth || 0, 0, 1);
      s.cupBroth.visible = F.step === 'in_cup' || F.step === 'plated' || (a && a.kind === 'broth') || F.step === 'poured';
      if (F.step === 'in_cup' && !(a && a.kind === 'broth')) s.cupBroth.visible = false;
      if (s.cupBroth.visible) {
        const h = 0.012 + 0.074 * cupBrothAmt;
        s.cupBroth.scale.y = h / 0.05; s.cupBroth.position.y = 0.018 + h / 2;
      }
      // 컵 들고 서빙
      if (ctl.mode === 'carry' && ctl.carry === 'fish' && ctl.carryPos) {
        const loc = s.g.worldToLocal(_v2.copy(ctl.carryPos));
        s.cup.position.set(loc.x, loc.y - 0.16, loc.z);
      }
      // 거품
      const boil = F.step === 'cooking' ? 1 : F.step === 'empty' ? 0.25 : 0.55;
      for (let i = 0; i < s.bubs.length; i++) {
        const b = s.bubs[i];
        const ph = i * 1.3;
        const sc = boil * (0.6 + 0.5 * Math.abs(Math.sin(t * (2.2 + (i % 3) * 0.7) + ph)));
        b.scale.setScalar(Math.max(0.001, sc)); b.position.y = 0.146 + Math.sin(t * 3 + ph) * 0.004;
      }
      // 육수 물줄기
      const stm = s.stream;
      if (a && a.kind === 'broth') {
        const p = a.t / a.dur;
        if (p > 0.42 && p < 0.85) {
          stm.visible = true;
          stm.position.set(s.cup.position.x - 0.02, s.cup.position.y + 0.25, s.cup.position.z + 0.02);
          stm.scale.set(1 + Math.sin(t * 26) * 0.12, 0.20 + Math.sin(t * 37) * 0.012, 1 + Math.sin(t * 22) * 0.12);
        } else stm.visible = false;
      } else stm.visible = false;
      s.glowRing.material.opacity = 0.5 + 0.25 * Math.sin(t * 5.4 + 1);
      s.fire.intensity = 1.3 + 0.3 * Math.sin(t * 8.3 + 1);
      s.restLadle.visible = !(F.step === 'in_cup' && !a);
      if (F.step === 'in_cup' && !a) s.restLadle.visible = true;
    }

    // ---------- 튀김 ----------
    {
      const s = st.fry;
      const a = R.anim;
      // 채반 위치
      const rest = s.basketRest;
      const hold = new THREE.Vector3(0.04, 0.36, 0.08);
      const toPlate = s.plate.position.clone(); toPlate.y += 0.3;
      let bp = rest.clone(), tilt = 0;
      if (a && a.kind === 'lift') { const p = ease(clamp(a.t / a.dur, 0, 1)); bp.lerpVectors(rest, hold, p); }
      else if (R.step === 'shaking' || R.step === 'drained' || R.step === 'lifting') {
        bp.copy(hold);
        if (R.step === 'drained' && ctl.mode === 'place' && ctl.ptrWorld) { const q = s.g.worldToLocal(ctl.ptrWorld.clone()); bp.set(q.x, 0.36, q.z); }
        basketFrom.copy(bp);
        if (R.step === 'shaking') { const sd = t - shakeT; if (sd >= 0 && sd < 0.6) { bp.x += Math.sin(sd * 26) * 0.055 * Math.exp(-sd * 3.5); bp.y += Math.abs(Math.cos(sd * 26)) * 0.02 * Math.exp(-sd * 3.5); tilt = Math.sin(sd * 26) * 0.25 * Math.exp(-sd * 3.5); } }
      } else if (a && a.kind === 'plate') { const p = ease(clamp(a.t / a.dur, 0, 1)); bp.lerpVectors(basketFrom, toPlate, Math.min(1, p * 1.4)); tilt = Math.min(1, p * 1.4) * 0.85; }
      s.basket.position.copy(bp); s.basket.rotation.z = tilt;
      s.basket.visible = true;

      // 튀김 조각
      const pc = s.piece, pv = s.pieceVariants;
      const variant = R.variant || 'gimmari';
      for (const k in pv) pv[k].visible = (k === variant);
      s.platePiece.visible = R.step === 'plated';
      for (const c of s.platePiece.children) c.visible = c.name === variant;
      if (ctl.mode === 'carry' && ctl.carry === 'fry' && ctl.carryPos) { const loc = s.g.worldToLocal(_v2.copy(ctl.carryPos)); s.plate.position.set(loc.x, loc.y - 0.05, loc.z); }
      // 재질 색 (반죽 → 황금 → 탄색)
      const dv = R.doneness || 0;
      const dk = clamp(dv, 0, 1.15);
      const cm = pv[variant].userData.mat;
      let cr, cg, cb;
      if (variant === 'gimmari') { cr = lerp(0.16, 0.30, dk); cg = lerp(0.22, 0.19, dk); cb = lerp(0.16, 0.10, dk); }
      else { cr = lerp(0.95, 0.84, dk); cg = lerp(0.90, 0.58, dk); cb = lerp(0.76, 0.22, dk); }
      if (dv > 1.05) { const b = clamp((dv - 1.05) / 0.25, 0, 1); cr *= (1 - 0.6 * b); cg *= (1 - 0.65 * b); cb *= (1 - 0.65 * b); }
      cm.color.setRGB(cr, cg, cb);
      const gw = gripWorld(new THREE.Vector3());
      const toLocal = pv[variant].parent === pc ? null : null;
      const fryCw = awCopy('fry.fryer', new THREE.Vector3());
      if (a && a.kind === 'dip') {
        const p = ease(clamp(a.t / a.dur, 0, 1));
        pc.visible = true;
        const loc = s.g.worldToLocal(gw.clone());
        pc.position.copy(loc); pc.rotation.set(0, t * 0.4, 0.2);
        const batterAmt = clamp((p - 0.45) / 0.3, 0, 1);
        pc.scale.setScalar((variant === 'ojingeo' ? 0.7 : 0.85) + batterAmt * 0.3);
      } else if (R.step === 'coated') {
        pc.visible = true;
        const loc = ctl.inside && ctl.ptrWorld ? s.g.worldToLocal(ctl.ptrWorld.clone()) : s.g.worldToLocal(gw.clone());
        loc.y += 0.03; pc.position.copy(loc); pc.scale.setScalar(1.12); pc.rotation.set(0.1, t * 0.3, 0.1);
      } else if (a && a.kind === 'drop') {
        const p = ease(clamp(a.t / a.dur, 0, 1));
        pc.visible = true;
        const from = (ctl.inside && ctl.ptrWorld) ? s.g.worldToLocal(ctl.ptrWorld.clone()) : new THREE.Vector3(0, 0.3, 0);
        const to = s.g.worldToLocal(fryCw.clone()); to.y = 0.165;
        pc.position.lerpVectors(from, to, p); pc.position.y += Math.sin(p * Math.PI) * 0.05; pc.scale.setScalar(1.12); pc.rotation.set(0.1 + p * 0.2, t * 0.3, 0.1);
      } else if (R.step === 'frying' || R.step === 'lifting' || R.step === 'shaking' || R.step === 'drained') {
        pc.visible = true;
        if (R.step === 'frying') {
          const loc = s.g.worldToLocal(fryCw.clone()); loc.y = 0.168 + Math.sin(t * 5) * 0.006 + Math.sin(t * 11) * 0.003; loc.x += Math.sin(t * 3.1) * 0.02; loc.z += Math.cos(t * 2.6) * 0.02;
          pc.position.copy(loc); pc.rotation.set(Math.sin(t * 4) * 0.25, t * 0.5, Math.cos(t * 3) * 0.2); pc.scale.setScalar(1.12);
        } else {
          // 채반 안에 담김
          pc.position.copy(s.basket.position); pc.position.y += 0.015;
          pc.rotation.set(0.15, 0.4, 0.1); pc.scale.setScalar(1.35);
        }
      } else if (a && a.kind === 'plate') {
        const p = ease(clamp(a.t / a.dur, 0, 1));
        pc.visible = p < 0.85;
        const from = s.basket.position.clone(); const to = s.plate.position.clone(); to.y += 0.08;
        pc.position.lerpVectors(from, to, p); pc.rotation.set(0.05, 0.3, 0.1); pc.scale.setScalar(1.05);
      } else pc.visible = false;

      // 기름 색 / 거품 / 기름방울
      const fryAct = R.step === 'frying' ? 1 : (a && a.kind === 'drop' ? 0.8 : 0.22);
      for (let i = 0; i < s.bubs.length; i++) {
        const b = s.bubs[i]; const ph = i * 1.1;
        b.scale.setScalar(Math.max(0.001, fryAct * (0.6 + 0.6 * Math.abs(Math.sin(t * (3 + (i % 4)) + ph)))));
        b.position.y = 0.156 + Math.sin(t * 4 + ph) * 0.004;
      }
      const burn = clamp((dv - TUNE.warnAt) / 0.2, 0, 1);
      s.oilMat.color.setRGB(lerp(0.82, 0.45, burn), lerp(0.58, 0.28, burn), lerp(0.12, 0.06, burn));
      s.oilMat.emissiveIntensity = lerp(0.6, 0.25, burn);
      for (const d of s.drops) {
        if (d.life <= 0) continue;
        d.life -= dt;
        if (d.life <= 0) { d.m.visible = false; continue; }
        d.vy -= 2.6 * dt; d.m.position.x += d.vx * dt; d.m.position.y += d.vy * dt; d.m.position.z += d.vz * dt;
        if (d.m.position.y < 0.16) { d.life = 0; d.m.visible = false; }
      }
      s.glowRing.material.opacity = 0.7 + 0.25 * Math.sin(t * 9.5);
      s.fire.intensity = 2.4 + 0.5 * Math.sin(t * 11.3);
    }

    // ---------- 손님 ----------
    updateCustomers(dt, t);

    // ---------- 손 ----------
    computeHands(G, ctl, t);
    // 채반 들기/흔들기/담기 구간의 오른손 (채반 손잡이를 잡음)
    if ((R.anim && R.anim.kind === 'lift') || R.step === 'lifting' || R.step === 'shaking' || R.step === 'drained' || (R.anim && R.anim.kind === 'plate')) {
      st.fry.basket.updateMatrixWorld(true);
      const hw = handleWorld(new THREE.Vector3());
      const P = POSES.basket;
      rt.euler = [P.rx, P.ry, P.rz - (R.anim && R.anim.kind === 'plate' ? clamp(R.anim.t / R.anim.dur, 0, 1) * 0.6 : 0)];
      rt.grip = P.grip; rt.tool = null; rt.pose = 'basket';
      _e.set(rt.euler[0], rt.euler[1], rt.euler[2], 'XYZ'); _cq.setFromEuler(_e).premultiply(camera.quaternion);
      _v2.copy(gripLocal).multiplyScalar(hands.right.root.scale.x).applyQuaternion(_cq);
      rt.pos.copy(hw).sub(_v2);
      // 왼손은 솥/접시 옆으로
      const fc = awCopy('fry.fryer', _v4);
      if (layoutName !== 'portrait') setHand(lt, _v4.set(fc.x - 0.29 * S, 0.92 + 0.155 * S, fc.z + 0.03), 'hold');
    }

    hands.update(dt, camera, rt, lt);
    // 집은 재료는 손가락 끝에 붙어 다닌다
    if (ctl.mode === 'pick' && held[ctl.pick]) {
      const h = held[ctl.pick]; h.visible = true;
      gripWorld(h.position); h.position.y -= 0.005; h.position.z -= ctl.pick === 'fish:tray' ? 0.02 : 0.085;
    }
    scene.updateMatrixWorld(true);

    // 손 잡은 물체 배치 (손 행렬 갱신 후)
    updateHeldProps(G, ctl, t);

    // 손 상태 로그
    const hs = hands.state();
    const sig = hs.right.pose + '|' + hs.right.tool + '|' + hs.left.pose;
    if (sig !== lastHandPose) {
      lastHandPose = sig;
      handLog.push({ t: Math.round(t * 1000) / 1000, right: hs.right.pose, tool: hs.right.tool, left: hs.left.pose });
      if (handLog.length > 200) handLog.shift();
    }

    // ---------- 링 게이지 ----------
    const rq = camera.quaternion;
    {
      const ring = rings.tteok;
      const on = (T.step === 'stir' || T.step === 'plate') && !T.anim;
      ring.visible = on;
      if (on) {
        const p = awCopy('tteok.pan', _v2);
        const panTopRingY = 0.92 + (0.125 + 0.14) * S;
        ring.position.set(p.x, panTopRingY, p.z);
        ring.quaternion.copy(rq);
        ring.material.uniforms.uProgress.value = T.step === 'plate' ? 1 : T.stir;
        ring.material.uniforms.uLo.value = TUNE.stirLo; ring.material.uniforms.uHi.value = 1.0; ring.material.uniforms.uWarn.value = 1.01;
        ring.material.uniforms.uTime.value = t;
      }
    }
    {
      const ring = rings.fish;
      const on = F.step === 'cooking' && !(F.anim && F.anim.kind === 'dip');
      ring.visible = on;
      if (on) {
        const p = awCopy('fish.pot', _v2);
        ring.position.set(p.x, 0.92 + (0.145 + 0.16) * S, p.z);
        ring.quaternion.copy(rq);
        ring.material.uniforms.uProgress.value = clamp(F.doneness, 0, 1);
        ring.material.uniforms.uLo.value = TUNE.perfectLo; ring.material.uniforms.uHi.value = TUNE.perfectHi; ring.material.uniforms.uWarn.value = TUNE.warnAt;
        ring.material.uniforms.uTime.value = t;
      }
    }
    {
      const ring = rings.fry;
      const on = R.step === 'frying' && !R.anim;
      ring.visible = on;
      if (on) {
        const p = awCopy('fry.fryer', _v2);
        ring.position.set(p.x, 0.92 + (0.155 + 0.16) * S, p.z);
        ring.quaternion.copy(rq);
        ring.material.uniforms.uProgress.value = clamp(R.doneness, 0, 1);
        ring.material.uniforms.uLo.value = TUNE.perfectLo; ring.material.uniforms.uHi.value = TUNE.perfectHi; ring.material.uniforms.uWarn.value = TUNE.warnAt;
        ring.material.uniforms.uTime.value = t;
      }
    }

    // ---------- 스팀 ----------
    if (active) {
      const heatT = clamp(T.sauce * 0.3 + T.stir * 0.8 + (T.step === 'plated' ? 0.5 : 0), 0, 1.2);
      const rateT = 1.2 + heatT * 7;
      steamAcc.tteok += rateT * dt;
      while (steamAcc.tteok >= 1) { steamAcc.tteok -= 1; const p = awCopy('tteok.pan', _v2); spawnSteam({ x: p.x, y: p.y + 0.02, z: p.z }, { spread: 0.26 * S, op: 0.22 + heatT * 0.2 }); }
      const rateF = F.step === 'cooking' ? 8 : (F.step === 'empty' ? 2.4 : 4.5);
      steamAcc.fish += rateF * dt;
      while (steamAcc.fish >= 1) { steamAcc.fish -= 1; const p = awCopy('fish.pot', _v2); spawnSteam({ x: p.x, y: p.y + 0.06, z: p.z }, { spread: 0.24 * S, op: 0.3 }); }
      const cupSteam = (F.step === 'plated' || (F.anim && F.anim.kind === 'broth')) ? 3.5 : 0;
      if (cupSteam) { steamAcc.cup += cupSteam * dt; while (steamAcc.cup >= 1) { steamAcc.cup -= 1; const p = awCopy('fish.cup', _v2); const loc = st.fish.g.worldToLocal(new THREE.Vector3(p.x, p.y + 0.14, p.z)); spawnSteam({ x: p.x, y: p.y + 0.14, z: p.z }, { spread: 0.05, op: 0.3, s0: 0.03, s1: 0.1 }); } }
      const rateR = R.step === 'frying' ? 6 : (R.step === 'frying' && R.doneness > 0.5 ? 9 : 1.5);
      steamAcc.fry += rateR * dt;
      while (steamAcc.fry >= 1) { steamAcc.fry -= 1; const p = awCopy('fry.fryer', _v2); spawnSteam({ x: p.x, y: p.y + 0.02, z: p.z }, { spread: 0.26 * S, op: 0.28 }); }
      // 탄 연기
      if (R.step === 'frying' && R.doneness > TUNE.warnAt) { steamAcc.smokeR += 7 * dt; while (steamAcc.smokeR >= 1) { steamAcc.smokeR -= 1; const p = awCopy('fry.fryer', _v2); spawnSteam({ x: p.x, y: p.y + 0.03, z: p.z }, { spread: 0.2 * S, op: 0.5, color: 0x1c1c22, rise: 0.3, s0: 0.05, s1: 0.22 }); } }
      if (F.step === 'cooking' && F.doneness > TUNE.warnAt) { steamAcc.smokeF += 6 * dt; while (steamAcc.smokeF >= 1) { steamAcc.smokeF -= 1; const p = awCopy('fish.pot', _v2); spawnSteam({ x: p.x, y: p.y + 0.08, z: p.z }, { spread: 0.2 * S, op: 0.4, color: 0x2a2a30, rise: 0.28 }); } }
      // 담긴 접시 김
      if (T.step === 'plated') { steamAcc.pTteok += 4 * dt; while (steamAcc.pTteok >= 1) { steamAcc.pTteok -= 1; const p = awCopy('tteok.plate', _v2); spawnSteam({ x: p.x, y: p.y + 0.05, z: p.z }, { spread: 0.1, op: 0.28, s0: 0.03, s1: 0.13 }); } }
      if (R.step === 'plated') { steamAcc.pFry += 3.2 * dt; while (steamAcc.pFry >= 1) { steamAcc.pFry -= 1; const p = awCopy('fry.plate', _v2); spawnSteam({ x: p.x, y: p.y + 0.05, z: p.z }, { spread: 0.08, op: 0.24, s0: 0.03, s1: 0.12 }); } }
    }
    updateSteam(dt);

    // 빛 미세 깜빡임
    warm.intensity = 3.6 + Math.sin(t * 7.3) * 0.12 + Math.sin(t * 13.1) * 0.07;
  }

  // ---- 게임 이벤트 → 연출 ----
  function onEvent(ev) {
    if (!ev) return;
    if (ev.t !== 'fx') return;
    const k = ev.kind;
    if (k === 'toss' && TTEQ_ING.includes(ev.item)) toss[ev.item] = 0;
    else if (k === 'shake') {
      shakeT = nowT;
      const s = st.fry;
      const gw = gripWorld(new THREE.Vector3());
      for (const d of s.drops) {
        if (d.life > 0) continue;
        const loc = s.g.worldToLocal(gw.clone()); loc.y -= 0.08;
        d.m.position.copy(loc); d.m.visible = true; d.life = 0.75;
        d.vx = (Math.random() - 0.5) * 0.55; d.vy = 0.25 + Math.random() * 0.4; d.vz = (Math.random() - 0.5) * 0.35;
        if (Math.random() < 0.35) break;
      }
    } else if (k === 'arrive') custFx(ev.slot, 'arrive');
    else if (k === 'serve') { custFx(ev.slot, 'happy'); st.tteok.pile.visible = false; st.fry.platePiece.visible = false; }
    else if (k === 'leave') custFx(ev.slot, 'leave');
  }

  // ---- 렌더 ----
  let nowT = 0;
  function render() { renderer.render(scene, camera); }

  function anchorDebug() {
    const out = [];
    for (const k of Object.keys(anchors)) { const p = screenOf(k); out.push({ key: k, x: +p.x.toFixed(1), y: +p.y.toFixed(1) }); }
    for (let i = 0; i < 3; i++) { const p = screenOf('cust.' + i); out.push({ key: 'cust.' + i, x: +p.x.toFixed(1), y: +p.y.toFixed(1) }); }
    return out;
  }

  applyLayout('landscape');
  layoutTubs(LAYOUTS.landscape, 'landscape');
  scene.traverse((o) => {
    if (!o.isMesh || !o.material || !o.material.isMeshStandardMaterial) return;
    o.receiveShadow = true;
    o.castShadow = !o.material.transparent && o.material.side !== THREE.DoubleSide;
  });

  return {
    renderer, scene, camera, hands, handLog, rings, stations: st, customers,
    resize, render, update, onEvent, applyLayout,
    get layoutName() { return layoutName; },
    get size() { return size; },
    pick, pickNdc, dropOK, near, markDrop, rayPlane, rayPlaneNdc, screenOf, project, slotAt, anchorDebug,
    anchorWorld(key) { return awCopy(key, new THREE.Vector3()).clone(); },
    handsState() { return hands.state(); },
    get camMoving() { return camMoving || dishMoving; },
    isContextLost() { try { return renderer.getContext().isContextLost(); } catch (e) { return false; } },
    ctxInfo,
    setNow(t) { nowT = t; },
  };
}
