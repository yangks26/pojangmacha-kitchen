// 🍢 포장마차 주방 — 1인칭 양손 3D 리그 (팔뚝·손목·손바닥·손가락 마디 + 국자 도구)
import * as THREE from '../vendor/three.module.min.js';
import { makeHandPoses, CURLS } from './handmesh.js';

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
  // 팔뚝: 길이가 고정된 모양 (손목은 가늘고 팔꿈치 쪽 근육은 도톰하게)
  const fore = new THREE.Mesh(new THREE.LatheGeometry([[0.0275, -0.5], [0.0268, -0.36], [0.031, -0.18], [0.038, 0.05], [0.044, 0.26], [0.041, 0.42], [0.038, 0.5]].map(([r, y]) => new THREE.Vector2(r, y)), 24), skin);
  fore.frustumCulled = false; limb.add(fore);
  const upper = seg(0.043, 0.047, sleeve);
  const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.042, 16, 12), sleeve); limb.add(elbow);
  const cf = new THREE.Mesh(new THREE.TorusGeometry(0.039, 0.009, 8, 20), cuff); limb.add(cf);

  // 손: 자세별로 이어진 피부 메쉬를 만들어 두고 쥐는 정도에 맞춰 바꿔 보여준다
  const poses = makeHandPoses(s < 0);
  for (const p of poses) root.add(p);
  poses[1].visible = true;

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

  return { side, root, limb, fore, upper, elbow, cf, s, poses, tools, anchors, bowlLocal, grip, gripCur: 0.35, tool: null, pose: 'idle' };
}

function applyCurl(h, c) {
  let best = 0;
  CURLS.forEach((v, i) => { if (Math.abs(v - c) < Math.abs(CURLS[best] - c)) best = i; });
  h.poses.forEach((p, i) => { p.visible = i === best; });
}

const FOREARM = 0.3, UPPER = 0.75, ELBOW_MIN_Y = 1.01;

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
    // 뼈 길이는 늘 같다. 손이 멀리 가면 어깨(화면 밖)가 따라 나온다
    const lf = FOREARM * k;
    dir.set(h.s * 0.28, -0.06, 0).applyQuaternion(cam.quaternion);
    el.lerpVectors(wrist, sh, 0.5).add(dir).sub(wrist).normalize();
    const low = (ELBOW_MIN_Y - wrist.y) / lf; // 팔꿈치가 조리대 아래로 파묻히지 않게
    if (el.y < low) { const y = Math.min(low, 0.9), flat = Math.sqrt((1 - y * y) / (el.x * el.x + el.z * el.z || 1)); el.set(el.x * flat, y, el.z * flat); }
    el.multiplyScalar(lf).add(wrist);
    stretch(h.fore, wrist, el); h.fore.scale.x = h.fore.scale.z = k;
    h.elbow.position.copy(el); h.elbow.scale.setScalar(k);
    h.cf.position.copy(el); h.cf.scale.setScalar(k);
    h.cf.quaternion.setFromUnitVectors(Z, dir.subVectors(el, wrist).normalize());
    sh.set(h.s * 0.95, 0, 0.75).setLength(UPPER * k).add(el); // 위팔은 몸 옆으로 빠진다 (조리대는 뚫지 않게 수평)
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
