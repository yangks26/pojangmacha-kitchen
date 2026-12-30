// 손 메쉬: 뼈대를 따라 둥근 원뿔들을 부드럽게 합쳐(SDF) 하나의 이어진 피부로 만든다
import * as THREE from '../vendor/three.module.min.js';

const CELL = 0.0028;
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

// 오른손 뼈대 (엄지가 -X). curl 0=편 손, 1=꽉 쥔 손
export function skeleton(curl) {
  const caps = [], nails = [], joints = [];
  const add = (a, b, ra, rb, k = 0.006) => caps.push({ a, b, ra, rb, k });
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  add(V(0, -0.001, 0.028), V(0, -0.002, -0.028), 0.027, 0.029, 0.012); // 손목
  const defs = [
    { x: -0.029, z: -0.098, lens: [0.035, 0.025, 0.020], r: 0.0108, splay: -0.10 },
    { x: -0.009, z: -0.104, lens: [0.039, 0.028, 0.022], r: 0.0112, splay: -0.02 },
    { x: 0.012, z: -0.101, lens: [0.036, 0.026, 0.021], r: 0.0106, splay: 0.05 },
    { x: 0.031, z: -0.092, lens: [0.029, 0.021, 0.018], r: 0.0095, splay: 0.14 },
  ];
  function chain(base, q, angles, lens, r, taper) {
    let p = base.clone(); const rot = q.clone();
    let rad = r;
    lens.forEach((L, i) => {
      rot.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(angles[i], 0, 0)));
      const next = p.clone().add(V(0, 0, -L).applyQuaternion(rot));
      const r2 = rad * taper;
      add(p, next, rad, r2, 0.0045);
      joints.push({ p: p.clone(), r: rad });
      if (i === lens.length - 1) nails.push({ pos: p.clone().lerp(next, 0.68).add(V(0, r2 * 0.86, 0).applyQuaternion(rot)), q: rot.clone(), w: r2 * 0.72, l: L * 0.34 });
      p = next; rad = r2;
    });
  }
  for (const d of defs) {
    const base = V(d.x, -0.003, d.z);
    add(V(d.x * 0.45, -0.004, -0.018), base, 0.0165, d.r * 1.12, 0.011); // 손등뼈·손바닥
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, d.splay * (1 - 0.45 * curl), 0));
    chain(base, q, [-0.10 - 1.02 * curl, -1.08 * curl, -0.70 * curl], d.lens, d.r, 0.9);
  }
  const tb = V(-0.033, -0.010, -0.040);
  add(V(-0.012, -0.008, -0.004), tb, 0.022, 0.0140, 0.012); // 엄지두덩
  add(tb, V(-0.030, -0.006, -0.085), 0.012, 0.010, 0.012); // 엄지-검지 사이 살
  const tq = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.78 - 0.25 * curl, -0.25));
  chain(tb, tq, [-0.12 - 0.55 * curl, -0.85 * curl], [0.034, 0.028], 0.0138, 0.86);
  return { caps, nails, joints };
}

function sdf(p, caps) {
  let d = 1;
  for (const c of caps) {
    const bx = c.b.x - c.a.x, by = c.b.y - c.a.y, bz = c.b.z - c.a.z;
    const px = p.x - c.a.x, py = p.y - c.a.y, pz = p.z - c.a.z;
    let t = (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz || 1);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dist = Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (c.ra + (c.rb - c.ra) * t);
    d = smin(d, dist, c.k);
  }
  return d;
}

// surface nets
export function handGeometry(curl) {
  const { caps, nails, joints } = skeleton(curl);
  const box = new THREE.Box3();
  for (const c of caps) { box.expandByPoint(c.a); box.expandByPoint(c.b); }
  box.expandByScalar(0.034);
  const o = box.min, n = [0, 1, 2].map((i) => Math.ceil((box.max.getComponent(i) - o.getComponent(i)) / CELL) + 1);
  const [nx, ny, nz] = n, id = (x, y, z) => x + nx * (y + ny * z);
  const val = new Float32Array(nx * ny * nz), p = new THREE.Vector3();
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) val[id(x, y, z)] = sdf(p.set(o.x + x * CELL, o.y + y * CELL, o.z + z * CELL), caps);
  const vert = new Int32Array(nx * ny * nz).fill(-1), pos = [], nor = [], col = [], idx = [];
  const skin = new THREE.Color(0xd89a70), rosy = new THREE.Color(0xc8745a), crease = new THREE.Color(0xa8654a), c = new THREE.Color();
  const e = 0.0012, q = new THREE.Vector3(), g = new THREE.Vector3();
  for (let z = 0; z < nz - 1; z++) for (let y = 0; y < ny - 1; y++) for (let x = 0; x < nx - 1; x++) {
    let sx = 0, sy = 0, sz = 0, m = 0;
    for (let a = 0; a < 3; a++) for (let u = 0; u < 2; u++) for (let v = 0; v < 2; v++) {
      const s = [x, y, z], b = (a + 1) % 3, d = (a + 2) % 3; s[b] += u; s[d] += v;
      const t = s.slice(); t[a] += 1;
      const f0 = val[id(...s)], f1 = val[id(...t)];
      if ((f0 < 0) === (f1 < 0)) continue;
      const k = f0 / (f0 - f1); const h = s.slice(); h[a] += k;
      sx += h[0]; sy += h[1]; sz += h[2]; m++;
    }
    if (!m) continue;
    p.set(o.x + (sx / m) * CELL, o.y + (sy / m) * CELL, o.z + (sz / m) * CELL);
    g.set(sdf(q.copy(p).setX(p.x + e), caps) - sdf(q.copy(p).setX(p.x - e), caps),
      sdf(q.copy(p).setY(p.y + e), caps) - sdf(q.copy(p).setY(p.y - e), caps),
      sdf(q.copy(p).setZ(p.z + e), caps) - sdf(q.copy(p).setZ(p.z - e), caps)).normalize();
    vert[id(x, y, z)] = pos.length / 3;
    pos.push(p.x, p.y, p.z); nor.push(g.x, g.y, g.z);
    // 피부색: 마디·손끝은 붉게, 마디 주름은 어둡게, 잔잔한 얼룩
    c.copy(skin);
    for (const j of joints) {
      const dd = p.distanceTo(j.p);
      if (dd < j.r * 1.9) c.lerp(rosy, (1 - dd / (j.r * 1.9)) * 0.85);
      const ring = Math.abs(dd - j.r * 1.02);
      if (ring < 0.0016 && Math.abs(p.z - j.p.z) < 0.0022) c.lerp(crease, 0.55);
    }
    for (const nl of nails) { const dd = p.distanceTo(nl.pos); if (dd < 0.016) c.lerp(rosy, (1 - dd / 0.016) * 0.5); }
    const noise = (Math.sin(p.x * 911 + p.z * 577) * Math.sin(p.y * 733 - p.z * 397)) * 0.035;
    col.push(c.r + noise, c.g + noise * 0.8, c.b + noise * 0.6);
  }
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3, d = (a + 2) % 3;
    for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
      const s = [x, y, z], t = s.slice(); t[a] += 1;
      if (t[a] >= n[a]) continue;
      const in0 = val[id(...s)] < 0;
      if (in0 === (val[id(...t)] < 0)) continue;
      const cell = (du, dv) => { const h = s.slice(); h[b] -= du; h[d] -= dv; return vert[id(...h)]; };
      const q0 = cell(1, 1), q1 = cell(0, 1), q2 = cell(0, 0), q3 = cell(1, 0);
      if (q0 < 0 || q1 < 0 || q2 < 0 || q3 < 0) continue;
      if (in0) idx.push(q0, q1, q2, q0, q2, q3); else idx.push(q0, q2, q1, q0, q3, q2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  return { geo, nails };
}

export const CURLS = [0.08, 0.34, 0.6, 0.86];
let cache = null;
function build() {
  const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52 });
  const nailMat = new THREE.MeshStandardMaterial({ color: 0xe8a294, roughness: 0.18 });
  const nailGeo = new THREE.SphereGeometry(1, 14, 10);
  return CURLS.map((curl) => {
    const { geo, nails } = handGeometry(curl);
    const g = new THREE.Group();
    g.add(new THREE.Mesh(geo, skin));
    for (const n of nails) { const m = new THREE.Mesh(nailGeo, nailMat); m.position.copy(n.pos); m.quaternion.copy(n.q); m.scale.set(n.w, 0.0022, n.l); g.add(m); }
    return g;
  });
}
/** 자세별 손 4종. 왼손은 거울상 */
export function makeHandPoses(mirror) {
  if (!cache) cache = build();
  return cache.map((src) => { const g = src.clone(); if (mirror) g.scale.x = -1; g.visible = false; return g; });
}
