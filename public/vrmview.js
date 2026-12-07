// 3D avatar for the assistant: head-and-shoulders framing, blinking, breathing, small head moves,
// and mouth shapes driven by the voice. Loaded only when the bot's look is "3D character".
// Works with two kinds of file:
//  - .vrm characters (VRoid Studio): VRM expressions aa / ee / ih / oh / ou, blink
//  - realistic .glb avatars (Avaturn and similar): Oculus visemes (viseme_aa ...) or ARKit shapes (jawOpen ...)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';

const clamp = (v) => Math.max(0, Math.min(1, v));
// Mouth shapes ease toward their target each frame and never open past MOUTH_MAX, so the lips never snap or gape.
const MOUTH_MAX = 0.8, MOUTH_EASE = 0.35;
const isMouth = (n) => !/blink|smile|relaxed/i.test(n);
function easer(apply) {
  const cur = new Map();
  return (n, v) => {
    const target = isMouth(n) ? Math.min(MOUTH_MAX, clamp(v)) : clamp(v);
    const c = cur.has(n) ? cur.get(n) : 0, next = isMouth(n) ? c + (target - c) * MOUTH_EASE : target;
    cur.set(n, next); apply(n, next);
  };
}
const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || matchMedia('(pointer: coarse)').matches;

export async function mount(root, url, accent = '#e4002b') {
  const renderer = new THREE.WebGLRenderer({ antialias: !mobile, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
  root.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(20, 9 / 16, 0.05, 20);

  // Compressed avatar files (Draco, Meshopt, KTX2) are supported with three.js's own decoders.
  const loader = new GLTFLoader();
  const draco = new DRACOLoader().setDecoderPath('/vendor/three/addons/libs/draco/gltf/');
  const ktx2 = new KTX2Loader().setTranscoderPath('/vendor/three/addons/libs/basis/').detectSupport(renderer);
  loader.setDRACOLoader(draco).setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
  loader.register((p) => new VRMLoaderPlugin(p));
  const gltf = await loader.loadAsync(url);
  const vrm = gltf.userData.vrm;
  const rig = vrm ? vrmRig(vrm, gltf, scene) : glbRig(gltf, scene, renderer);

  // Light: soft studio light; realistic avatars also get a room reflection for natural skin
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, vrm ? 1.4 : 0.6));
  const key = new THREE.DirectionalLight(0xffffff, vrm ? 2.0 : 1.6); key.position.set(0.8, 1.6, 2.2); scene.add(key);
  const rim = new THREE.DirectionalLight(new THREE.Color(accent), vrm ? 2.4 : 1.6); rim.position.set(-1.6, 1.8, -1.4); scene.add(rim);

  // Frame head and shoulders
  const hp = rig.headPos;
  const lookAt = new THREE.Vector3(hp.x, hp.y - (rig.fit ? 0 : 0.06), hp.z);
  function frameCamera() {
    const r = root.getBoundingClientRect(), w = Math.max(1, r.width), h = Math.max(1, r.height);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const viewH = rig.fit ? Math.max(rig.fit, rig.fit * 0.6 / camera.aspect) : Math.max(0.62, 0.42 / camera.aspect); // ~0.62 m of height on a tall screen, wider when wide
    camera.near = viewH / 50; camera.far = viewH * 40;
    camera.position.set(hp.x, hp.y - (rig.fit ? 0 : 0.02), hp.z + viewH / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    camera.lookAt(lookAt); camera.updateProjectionMatrix();
  }
  frameCamera();
  const ro = new ResizeObserver(frameCamera); ro.observe(root);
  if (vrm && vrm.lookAt) vrm.lookAt.target = camera; // eyes follow the viewer

  // Eye contact: the head turns a little toward the visitor's pointer or touch (small, clamped angles).
  let px = 0, py = 0, lx = 0, ly = 0;
  const onPointer = (e) => { const r = root.getBoundingClientRect(); if (!r.width) return; px = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1)); py = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1)); };
  addEventListener('pointermove', onPointer, { passive: true }); addEventListener('pointerdown', onPointer, { passive: true });
  const born = performance.now();

  let last = performance.now(), alive = true;
  return {
    // o: { open 0..1, wide 0..1, round 0..1, blink 0..1, t seconds, talk 0..1, still }
    draw(o) {
      if (!alive) return;
      const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
      lx += (px - lx) * 0.05; ly += (py - ly) * 0.05;
      // Greeting: one gentle nod when the character first appears.
      const g = (now - born) / 1000, greet = g > 0.4 && g < 1.6 ? Math.sin(((g - 0.4) / 1.2) * Math.PI) : 0;
      rig.pose({ ...o, nod: Math.max(o.nod || 0, greet), lookX: o.still ? 0 : lx, lookY: o.still ? 0 : ly }, dt);
      renderer.render(scene, camera);
    },
    destroy() { alive = false; removeEventListener('pointermove', onPointer); removeEventListener('pointerdown', onPointer); ro.disconnect(); rig.dispose(); draco.dispose(); ktx2.dispose(); renderer.dispose(); renderer.domElement.remove(); },
  };
}

// Small idle motion shared by both kinds: breathing, sway, livelier head while talking (radians)
function life(o) {
  const t = o.t, m = o.still ? 0 : 1;
  return {
    chestX: Math.sin(t * 1.4) * 0.012 * m,
    spineY: Math.sin(t * 0.35) * 0.03 * m,
    // gx: a glance to the side while listening; nod: a small nod as a new phrase starts; think: a thoughtful tilt
    neckY: (Math.sin(t * 0.5) * 0.05 + o.talk * Math.sin(t * 1.9) * 0.05 + (o.gx || 0) * 0.12 + (o.lookX || 0) * 0.14) * m,
    neckX: (o.talk * Math.sin(t * 2.6) * 0.03 + (o.nod || 0) * 0.09 - (o.think || 0) * 0.05 + (o.lookY || 0) * 0.08) * m,
    headZ: (Math.sin(t * 0.7) * 0.025 + o.talk * Math.sin(t * 1.3) * 0.03 + (o.think || 0) * 0.07) * m,
  };
}

/* ---------- VRM (VRoid) ---------- */
function vrmRig(vrm, gltf, scene) {
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  if (VRMUtils.combineSkeletons) VRMUtils.combineSkeletons(gltf.scene);
  VRMUtils.rotateVRM0(vrm); // older VRM 0.x files face the other way
  vrm.scene.traverse((o) => { o.frustumCulled = false; });
  scene.add(vrm.scene);
  const bone = (n) => vrm.humanoid && vrm.humanoid.getNormalizedBoneNode(n);
  const head = bone('head'), neck = bone('neck'), spine = bone('spine'), chest = bone('upperChest') || bone('chest');
  for (const [n, z] of [['leftUpperArm', -1.2], ['rightUpperArm', 1.2], ['leftLowerArm', -0.15], ['rightLowerArm', 0.15]]) { const b = bone(n); if (b) b.rotation.z = z; }
  vrm.update(0);
  const headPos = new THREE.Vector3(); (head || vrm.scene).getWorldPosition(headPos);
  const em = vrm.expressionManager;
  const set = easer((n, v) => { if (em && em.getExpression(n)) em.setValue(n, v); });
  return {
    headPos,
    pose(o, dt) {
      const open = Math.min(1, o.open * 1.1);
      set('aa', open * (1 - o.round) * (1 - o.wide * 0.6));
      set('ee', open * o.wide * 0.8);
      set('ih', open * 0.25 * (1 - o.round));
      set('oh', open * o.round * 0.9);
      set('ou', o.round * 0.35 * (o.talk > 0.5 ? 1 : 0));
      set('blink', o.blink);
      set('relaxed', 0.25 + o.talk * 0.15);
      const l = life(o);
      if (chest) chest.rotation.x = l.chestX;
      if (spine) spine.rotation.y = l.spineY;
      if (neck) { neck.rotation.y = l.neckY; neck.rotation.x = l.neckX; }
      if (head) head.rotation.z = l.headZ;
      vrm.update(dt);
    },
    dispose() { VRMUtils.deepDispose(vrm.scene); },
  };
}

/* ---------- realistic GLB (Avaturn and similar) ---------- */
function glbRig(gltf, scene, renderer) {
  const model = gltf.scene;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  model.traverse((o) => { o.frustumCulled = false; });
  scene.add(model);
  model.updateMatrixWorld(true);

  // Bones by common names (Mixamo / Avaturn / Ready Player Me style), with or without a prefix
  const bones = []; model.traverse((o) => { if (o.isBone) bones.push(o); });
  const find = (re) => bones.find((b) => re.test(b.name));
  const head = find(/(^|[:_\s])head$/i), neck = find(/neck$/i), spine = find(/spine$/i), chest = find(/spine2$/i) || find(/spine1$/i) || find(/chest$/i);
  const lArm = find(/left_?(upper_?)?arm$/i), rArm = find(/right_?(upper_?)?arm$/i);

  // Lower the arms from a T-pose: point each upper arm mostly down, a little out and forward
  const V = THREE.Vector3, Q = THREE.Quaternion;
  function pointDown(bone) {
    const child = bone && bone.children.find((c) => c.isBone);
    if (!child) return;
    const a = bone.getWorldPosition(new V()), b = child.getWorldPosition(new V()), cur = b.sub(a).normalize();
    if (cur.y < -0.8) return; // already down (A-pose or relaxed export)
    const target = new V(Math.sign(cur.x) * 0.22, -1, 0.06).normalize();
    const delta = new Q().setFromUnitVectors(cur, target);
    const world = delta.multiply(bone.getWorldQuaternion(new Q()));
    const parent = bone.parent.getWorldQuaternion(new Q()).invert();
    bone.quaternion.copy(parent.multiply(world));
    model.updateMatrixWorld(true);
  }
  pointDown(lArm); pointDown(rArm);

  // Framing: by the head bone on a full avatar; by the model's own size when there is no skeleton (head-only files)
  const headPos = new V(); let fit = 0;
  if (head) head.getWorldPosition(headPos);
  else { const box = new THREE.Box3().setFromObject(model), c = box.getCenter(new V()), sz = box.getSize(new V()); headPos.set(c.x, c.y, c.z + sz.z / 2); fit = Math.max(sz.y, sz.x * 1.6) * 1.25; }

  // Rest poses, so idle motion is added on top
  const rest = new Map(); for (const b of [head, neck, spine, chest]) if (b) rest.set(b, b.quaternion.clone());
  const tmp = new Q(), eul = new THREE.Euler();
  const turn = (b, x, y, z) => { if (!b) return; b.quaternion.copy(rest.get(b)).multiply(tmp.setFromEuler(eul.set(x, y, z))); };

  // Face shapes across all meshes that have them
  const meshes = []; model.traverse((o) => { if (o.isMesh && o.morphTargetDictionary) meshes.push(o); });
  const names = new Set(meshes.flatMap((m) => Object.keys(m.morphTargetDictionary)));
  const set = easer((n, v) => { for (const m of meshes) { const i = m.morphTargetDictionary[n]; if (i !== undefined) m.morphTargetInfluences[i] = v; } });
  const visemes = names.has('viseme_aa'), arkit = names.has('jawOpen');
  const blinkL = names.has('eyeBlinkLeft') ? 'eyeBlinkLeft' : names.has('eyeBlink_L') ? 'eyeBlink_L' : null;
  const blinkR = names.has('eyeBlinkRight') ? 'eyeBlinkRight' : names.has('eyeBlink_R') ? 'eyeBlink_R' : null;

  return {
    headPos, fit,
    pose(o) {
      const open = Math.min(1, o.open * 1.1);
      if (visemes) {
        set('viseme_aa', open * (1 - o.round) * (1 - o.wide * 0.5) * 0.9);
        set('viseme_E', open * o.wide * 0.7);
        set('viseme_I', open * 0.2 * (1 - o.round));
        set('viseme_O', open * o.round * 0.85);
        set('viseme_U', o.round * 0.3 * (o.talk > 0.5 ? 1 : 0));
        set('viseme_PP', o.talk > 0.5 && open < 0.08 ? 0.35 : 0);
      } else if (arkit) {
        set('jawOpen', open * 0.45);
        set('mouthFunnel', open * o.round * 0.55);
        set('mouthPucker', o.round * 0.25 * (o.talk > 0.5 ? 1 : 0));
        set('mouthStretchLeft', open * o.wide * 0.3); set('mouthStretchRight', open * o.wide * 0.3);
        set('mouthClose', o.talk > 0.5 && open < 0.08 ? 0.2 : 0);
      }
      if (blinkL) set(blinkL, o.blink); if (blinkR) set(blinkR, o.blink);
      set('mouthSmileLeft', 0.12); set('mouthSmileRight', 0.12); // a friendly, professional face
      const l = life(o);
      turn(chest, l.chestX, 0, 0); turn(spine, 0, l.spineY, 0); turn(neck, l.neckX, l.neckY, 0); turn(head, 0, 0, l.headZ);
    },
    dispose() {
      model.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) [].concat(o.material).forEach((m) => { for (const k in m) if (m[k] && m[k].isTexture) m[k].dispose(); m.dispose(); }); });
      if (scene.environment) scene.environment.dispose(); pmrem.dispose();
    },
  };
}
