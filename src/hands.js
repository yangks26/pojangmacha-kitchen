// 🍢 포장마차 주방 — 1인칭 양손 3D 리그 (팔뚝·손목·손바닥·손가락 마디 + 국자 도구)
import * as THREE from '../vendor/three.module.min.js';

const SKIN = 0xd9976c;
const SLEEVE = 0x27324e;
const CUFF = 0xc2452f;
const STEEL = 0xc9d2dc;

function std(color, o = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.6, metalness: o.metal ?? 0.0 });
}

const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();

function makeFinger(r, lens, mat) {
  const base = new THREE.Group();
  const joints = [];
  let parent = base;
  for (const L of lens) {
    const j = new THREE.Group();
    parent.add(j);
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, L, 3, 8), mat);
    m.rotation.x = Math.PI / 2;
    m.position.z = -L / 2;
    j.add(m);
    const next = new THREE.Group();
    next.position.z = -L;
    j.add(next);
    joints.push(j);
    parent = next;
  }
  base.userData.joints = joints;
  return base;
}

function buildHand(side) {
  const s = side === 'R' ? 1 : -1;
  const root = new THREE.Group();
  const skin = std(SKIN, { rough: 0.55 });
  const skinD = std(0xc4825c, { rough: 0.6 });
  const sleeve = std(SLEEVE, { rough: 0.92, metal: 0.0 });
  const cuff = std(CUFF, { rough: 0.86 });

  // 팔: 어깨(화면 밖) → 팔꿈치 → 손목. 손 자세와 따로 움직인다
  const limb = new THREE.Group();
  const seg = (rTop, rBot, mat) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, 1, 18, 1, true), mat); m.frustumCulled = false; limb.add(m); return m; };
  const fore = seg(0.023, 0.036, skin);
  const upper = seg(0.043, 0.056, sleeve);
  const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.042, 16, 12), sleeve); limb.add(elbow);
  const cf = new THREE.Mesh(new THREE.TorusGeometry(0.039, 0.009, 8, 20), cuff); limb.add(cf);

  // 손목
  const wrist = new THREE.Mesh(new THREE.SphereGeometry(0.038, 14, 10), skin);
  wrist.scale.set(1.0, 0.86, 1.1); root.add(wrist);
  // 손바닥 (납작한 타원체)
  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), skin);
  palm.scale.set(0.90, 0.36, 1.02); palm.position.set(0, -0.002, -0.062); root.add(palm);
  // 손등 볼록
  const back = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 8), skinD);
  back.scale.set(1.0, 0.34, 1.05); back.position.set(0, 0.012, -0.05); root.add(back);

  // 손가락 4개: 오른손은 엄지가 -X 쪽
  const defs = [
    { x: -s * 0.029, lens: [0.034, 0.025, 0.021], r: 0.0086, splay: s * -0.10, z: -0.102 },
    { x: -s * 0.010, lens: [0.038, 0.028, 0.023], r: 0.0090, splay: s * -0.02, z: -0.106 },
    { x: s * 0.010, lens: [0.035, 0.026, 0.021], r: 0.0085, splay: s * 0.05, z: -0.103 },
    { x: s * 0.028, lens: [0.028, 0.021, 0.018], r: 0.0076, splay: s * 0.13, z: -0.097 },
  ];
  const fingers = [];
  for (const d of defs) {
    const f = makeFinger(d.r, d.lens, skin);
    f.position.set(d.x, -0.004, d.z);
    f.userData.splay = d.splay;
    root.add(f);
    // 손가락 뿌리 마디 뼛조각
    const kn = new THREE.Mesh(new THREE.SphereGeometry(d.r * 1.25, 8, 6), skinD);
    kn.position.copy(f.position); kn.position.y += 0.003; root.add(kn);
    fingers.push(f);
  }
  // 엄지 (두 마디)
  const thumb = makeFinger(0.0098, [0.030, 0.024], skin);
  thumb.position.set(-s * 0.040, -0.008, -0.030);
  thumb.rotation.y = -s * 0.92;
  thumb.rotation.z = s * 0.25;
  root.add(thumb);

  // 도구 장착 그룹 (오른손에만 실제 사용)
  const tools = {};
  const anchors = {};
  function makeLadle(name, len, bowlR, tint) {
    const g = new THREE.Group(); g.visible = false;
    const metal = std(tint || STEEL, { rough: 0.3, metal: 0.85 });
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0115, len, 10), std(0x8a6a44, { rough: 0.55 }));
    handle.rotation.x = Math.PI / 2; handle.position.set(0, 0, -len / 2); g.add(handle);
    const bowl = new THREE.Mesh(new THREE.SphereGeometry(bowlR, 16, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), metal);
    bowl.position.set(0, 0.004, -len - bowlR * 0.30); g.add(bowl);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.008, bowlR * 0.9, 8), metal);
    neck.rotation.x = Math.PI / 2; neck.position.set(0, 0.006, -len - 0.01); g.add(neck);
    const a = new THREE.Object3D(); a.position.set(0, -bowlR * 0.25, -len - bowlR * 0.30); g.add(a);
    g.position.set(0, -0.026, -0.085);
    root.add(g);
    tools[name] = g; anchors[name] = a;
  }
  makeLadle('tteokLadle', 0.255, 0.055, 0xcfd6de);
  makeLadle('brothLadle', 0.285, 0.048, 0xd8dee6);

  // 잡는 지점 (손바닥 안쪽)
  const grip = new THREE.Object3D(); grip.position.set(0, -0.038, -0.088); root.add(grip);
  const bowlLocal = {};
  for (const k in anchors) bowlLocal[k] = anchors[k].position.clone().add(tools[k].position);

  return { side, root, limb, fore, upper, elbow, cf, s, fingers, thumb, tools, anchors, bowlLocal, grip, gripCur: 0.35, tool: null, pose: 'idle' };
}

function applyCurl(h, c) {
  for (const f of h.fingers) {
    const j = f.userData.joints;
    j[0].rotation.x = -0.10 - 1.02 * c;
    j[1].rotation.x = -1.08 * c;
    j[2].rotation.x = -0.70 * c;
    f.rotation.y = (f.userData.splay || 0) * (1 - 0.45 * c);
  }
  const tj = h.thumb.userData.joints;
  tj[0].rotation.x = -0.18 - 0.62 * c;
  tj[1].rotation.x = -0.95 * c;
}

export function createHands(scene) {
  const right = buildHand('R');
  const left = buildHand('L');
  scene.add(right.root); scene.add(left.root);
  scene.add(right.limb); scene.add(left.limb);
  const UP = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
  const sh = new THREE.Vector3(), el = new THREE.Vector3(), dir = new THREE.Vector3();
  function stretch(m, from, to) {
    dir.subVectors(to, from); const len = dir.length();
    m.position.copy(from).addScaledVector(dir, 0.5); m.scale.set(1, len, 1);
    m.quaternion.setFromUnitVectors(UP, dir.normalize());
  }
  function poseArm(h, cam) {
    const k = h.root.scale.x;
    cam.updateMatrixWorld();
    sh.set(h.s * 0.46, -0.78, -0.5).applyMatrix4(cam.matrixWorld);
    const wrist = h.root.position;
    el.lerpVectors(wrist, sh, 0.5); el.y = Math.max(el.y - 0.04, 1.03); // 조리대(0.92) 아래로 파묻히지 않게
    dir.set(h.s * 0.15, -0.04, 0).applyQuaternion(cam.quaternion); el.add(dir);
    for (const m of [h.fore, h.upper]) m.userData.k = k;
    stretch(h.fore, wrist, el); h.fore.scale.x = h.fore.scale.z = k;
    h.elbow.position.copy(el); h.elbow.scale.setScalar(k);
    h.cf.position.copy(el); h.cf.scale.setScalar(k);
    h.cf.quaternion.setFromUnitVectors(Z, dir.subVectors(el, wrist).normalize());
    stretch(h.upper, el, sh); h.upper.scale.x = h.upper.scale.z = k;
  }
  // 왼손에는 국자 없음 (쟁반/컵 보조)
  const damp = (cur, tgt, k) => cur + (tgt - cur) * k;

  function apply(h, dt, cam, tgt) {
    const kp = 1 - Math.exp(-18 * dt);
    h.root.position.x = damp(h.root.position.x, tgt.pos.x, kp);
    h.root.position.y = damp(h.root.position.y, tgt.pos.y, kp);
    h.root.position.z = damp(h.root.position.z, tgt.pos.z, kp);
    _e.set(tgt.euler[0], tgt.euler[1], tgt.euler[2], 'XYZ');
    _q.setFromEuler(_e);
    _q2.copy(cam.quaternion).multiply(_q);
    h.root.quaternion.slerp(_q2, 1 - Math.exp(-15 * dt));
    h.gripCur = damp(h.gripCur, tgt.grip, 1 - Math.exp(-18 * dt));
    applyCurl(h, h.gripCur);
    const tool = tgt.tool || null;
    if (tool !== h.tool) {
      h.tool = tool;
      for (const k in h.tools) h.tools[k].visible = (k === tool);
    }
    if (tgt.pose) h.pose = tgt.pose;
  }

  function update(dt, camera, rt, lt) {
    apply(right, dt, camera, rt);
    apply(left, dt, camera, lt);
    poseArm(right, camera); poseArm(left, camera);
  }

  function state() {
    return {
      right: { pose: right.pose, tool: right.tool, grip: +right.gripCur.toFixed(2), x: +right.root.position.x.toFixed(3), y: +right.root.position.y.toFixed(3), z: +right.root.position.z.toFixed(3) },
      left: { pose: left.pose, tool: left.tool, grip: +left.gripCur.toFixed(2), x: +left.root.position.x.toFixed(3), y: +left.root.position.y.toFixed(3), z: +left.root.position.z.toFixed(3) },
    };
  }

  return { right, left, update, state };
}
