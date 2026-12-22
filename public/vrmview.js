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
// Quality: 'low' (phones), 'medium' (default), 'high' (soft shadows + ambient occlusion). ?avatarQuality=high or
// localStorage.avatarQuality overrides. If frames get slow, it steps down by itself.
function pickQuality(q) {
  try { q = new URLSearchParams(location.search).get('avatarQuality') || localStorage.getItem('avatarQuality') || q; } catch {}
  return ['low', 'medium', 'high'].includes(q) ? q : mobile ? 'low' : 'medium';
}

export async function mount(root, url, accent = '#e4002b', quality) {
  let Q = pickQuality(quality);
  const renderer = new THREE.WebGLRenderer({ antialias: Q !== 'low', alpha: true, powerPreference: Q === 'high' ? 'high-performance' : 'low-power' });
  renderer.setPixelRatio(Math.min(Q === 'low' ? 1 : Q === 'medium' ? 1.5 : 2, window.devicePixelRatio || 1));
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
  const rig = vrm ? vrmRig(vrm, gltf, scene) : glbRig(gltf, scene, renderer, Q);

  // Light. Stylised (VRM): bright and even. Realistic (GLB): portrait lighting, warm key, cool soft fill, neutral rim
  // with a touch of the brand colour; the room reflection (set in glbRig) does the rest.
  let key;
  if (vrm) {
    scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.4));
    key = new THREE.DirectionalLight(0xffffff, 2.0); key.position.set(0.8, 1.6, 2.2); scene.add(key);
    const rim = new THREE.DirectionalLight(new THREE.Color(accent), 2.4); rim.position.set(-1.6, 1.8, -1.4); scene.add(rim);
  } else {
    const hp0 = rig.headPos;
    scene.add(new THREE.HemisphereLight(0xfff4ea, 0x3a3f4a, 0.35));
    key = new THREE.DirectionalLight(0xfff1e2, 2.1); key.position.set(hp0.x - 0.9, hp0.y + 0.8, hp0.z + 1.6); key.target.position.copy(hp0); scene.add(key, key.target);
    const fill = new THREE.DirectionalLight(0xdfe8ff, 0.55); fill.position.set(hp0.x + 1.3, hp0.y + 0.1, hp0.z + 1.2); fill.target.position.copy(hp0); scene.add(fill, fill.target);
    const rim = new THREE.DirectionalLight(new THREE.Color(0xffffff).lerp(new THREE.Color(accent), 0.18), 1.5); rim.position.set(hp0.x + 0.6, hp0.y + 0.9, hp0.z - 1.4); rim.target.position.copy(hp0); scene.add(rim, rim.target);
    if (Q === 'high') {
      renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.01; key.shadow.radius = 4;
      const c = key.shadow.camera; c.left = c.bottom = -0.35; c.right = c.top = 0.35; c.near = 0.1; c.far = 4;
    }
  }
  // High quality: ambient occlusion (GTAO) for contact shadows in the eyes, mouth, hairline and collar.
  let composer = null;
  if (!vrm && Q === 'high') {
    try {
      const [{ EffectComposer }, { RenderPass }, { GTAOPass }, { OutputPass }] = await Promise.all([
        import('three/addons/postprocessing/EffectComposer.js'), import('three/addons/postprocessing/RenderPass.js'),
        import('three/addons/postprocessing/GTAOPass.js'), import('three/addons/postprocessing/OutputPass.js')]);
      const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
      composer = new EffectComposer(renderer, rt);
      composer.addPass(new RenderPass(scene, camera));
      const ao = new GTAOPass(scene, camera, 1, 1); ao.updateGtaoMaterial({ radius: 0.06, distanceFallOff: 1, thickness: 1, scale: 1 }); ao.blendIntensity = 0.85; composer.addPass(ao);
      composer.addPass(new OutputPass());
    } catch (e) { console.warn('[avatar] ambient occlusion off:', e && e.message); composer = null; }
  }

  // Frame head and shoulders
  const hp = rig.headPos;
  const lookAt = new THREE.Vector3(hp.x, hp.y - (rig.fit ? 0 : 0.06), hp.z);
  function frameCamera() {
    const r = root.getBoundingClientRect(), w = Math.max(1, r.width), h = Math.max(1, r.height);
    renderer.setSize(w, h, false);
    if (composer) composer.setSize(w, h);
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

  let last = performance.now(), alive = true, slow = 0;
  // Steps quality down if frames stay slow (>28 ms average for ~2 s): high -> medium (no AO/shadows) -> low (1x pixels)
  function adapt(dtMs) {
    slow = dtMs > 28 ? slow + 1 : Math.max(0, slow - 2);
    if (slow < 120 || Q === 'low') return;
    slow = 0;
    if (Q === 'high') { Q = 'medium'; composer = null; renderer.shadowMap.enabled = false; key.castShadow = false; scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => (m.needsUpdate = true)); }); }
    else { Q = 'low'; renderer.setPixelRatio(1); frameCamera(); }
    console.info('[avatar] quality lowered to', Q);
  }
  return {
    get quality() { return Q; },
    // o: { open 0..1, wide 0..1, round 0..1, blink 0..1, t seconds, talk 0..1, still }
    draw(o) {
      if (!alive) return;
      const now = performance.now(), rawMs = now - last, dt = Math.min(0.05, rawMs / 1000); last = now;
      if (rawMs < 200) adapt(rawMs); // ignore gaps from a hidden tab
      lx += (px - lx) * 0.05; ly += (py - ly) * 0.05;
      // Greeting: one gentle nod when the character first appears.
      const g = (now - born) / 1000, greet = g > 0.4 && g < 1.6 ? Math.sin(((g - 0.4) / 1.2) * Math.PI) : 0;
      rig.pose({ ...o, nod: Math.max(o.nod || 0, greet), lookX: o.still ? 0 : lx, lookY: o.still ? 0 : ly }, dt);
      if (composer) composer.render(); else renderer.render(scene, camera);
    },
    destroy() { alive = false; removeEventListener('pointermove', onPointer); removeEventListener('pointerdown', onPointer); ro.disconnect(); rig.dispose(); if (composer) composer.dispose && composer.dispose(); draco.dispose(); ktx2.dispose(); renderer.dispose(); renderer.domElement.remove(); },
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
// Fine skin pores as a tiling normal map, made here (no download): soft noise, turned into surface slopes.
function poreNormalMap(size = 256) {
  const n = new Float32Array(size * size), rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  for (let k = 0; k < 900; k++) { // little dimples
    const cx = rnd() * size, cy = rnd() * size, r = 1 + rnd() * 1.8, d = 0.5 + rnd() * 0.5;
    for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) {
      const px = ((Math.floor(cx) + x) % size + size) % size, py = ((Math.floor(cy) + y) % size + size) % size, q = (x * x + y * y) / (r * r);
      if (q < 1) n[py * size + px] -= d * (1 - q);
    }
  }
  for (let i = 0; i < n.length; i++) n[i] += (rnd() - 0.5) * 0.25; // fine grain
  const data = new Uint8Array(size * size * 4), at = (x, y) => n[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * 0.9, dy = (at(x, y + 1) - at(x, y - 1)) * 0.9, l = Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
    data[i] = (-dx / l * 0.5 + 0.5) * 255; data[i + 1] = (-dy / l * 0.5 + 0.5) * 255; data[i + 2] = (1 / l * 0.5 + 0.5) * 255; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, size, size); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true;
  return t;
}

// MakeHuman/MPFB exports (material names like "Presenter.body", "Presenter.long01"): give each part a real-world
// material. Other GLBs (Avaturn etc.) keep their own materials.
function upgradeMaterials(model, renderer, Q) {
  const aniso = Math.min(Q === 'low' ? 2 : 8, renderer.capabilities.getMaxAnisotropy());
  const pores = Q === 'low' ? null : poreNormalMap();
  if (pores) pores.repeat.set(48, 48);
  const kind = (n) => /eyebrow|eyelash/i.test(n) ? 'lash' : /(long|short|bob|ponytail|braid|afro)\d+|hair/i.test(n) ? 'hair'
    : /high-poly|low-poly|\beyes?\b/i.test(n) ? 'eye' : /teeth|tongue/i.test(n) ? 'mouth' : /suit|cloth|shirt|dress|pants|skirt|shoes/i.test(n) ? 'cloth'
    : /lips/i.test(n) ? 'lips' : /body|ears|nail|skin|head/i.test(n) ? 'skin' : null;
  let changed = 0;
  model.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const list = [].concat(o.material).map((m) => {
      const k = kind(m.name || ''); if (!k) return m;
      changed++;
      for (const t of [m.map, m.normalMap]) if (t) t.anisotropy = aniso;
      const base = { name: m.name, map: m.map, normalMap: m.normalMap, color: m.color, side: m.side };
      let p;
      if (k === 'skin' || k === 'lips') {
        p = new THREE.MeshPhysicalMaterial({ ...base, roughness: k === 'lips' ? 0.38 : 0.52, specularIntensity: 0.45, specularColor: new THREE.Color(0xfff4ee),
          sheen: 0.12, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xd9a08c), clearcoat: k === 'lips' ? 0.25 : 0.04, clearcoatRoughness: 0.45 });
        if (pores && !p.normalMap) { p.normalMap = pores; p.normalScale = new THREE.Vector2(0.18, 0.18); }
        // Cheap subsurface look: light wraps a little past the shadow line and picks up a warm red tint there.
        p.onBeforeCompile = (sh) => {
          sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
            { float wrapLit = clamp(dot(normal, normalize(vec3(-0.45, 0.45, 0.75))) * 0.5 + 0.5, 0.0, 1.0);
              reflectedLight.directDiffuse += diffuseColor.rgb * vec3(0.8, 0.35, 0.28) * 0.04 * wrapLit * (1.0 - wrapLit) * 4.0; }`);
        };
      } else if (k === 'eye') {
        p = new THREE.MeshPhysicalMaterial({ ...base, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03, specularIntensity: 0.6, transparent: m.transparent, alphaTest: m.alphaTest, depthWrite: m.depthWrite });
      } else if (k === 'hair') {
        p = new THREE.MeshPhysicalMaterial({ ...base, side: THREE.DoubleSide, alphaTest: 0.45, alphaToCoverage: Q !== 'low', transparent: false, roughness: 0.58,
          anisotropy: 0.35, anisotropyRotation: Math.PI / 2, sheen: 0.15, sheenRoughness: 0.5, sheenColor: new THREE.Color(0x5a4034), specularIntensity: 0.3 });
      } else if (k === 'lash') {
        p = new THREE.MeshStandardMaterial({ ...base, side: THREE.DoubleSide, alphaTest: 0.3, alphaToCoverage: Q !== 'low', transparent: false, roughness: 0.6 });
      } else if (k === 'cloth') {
        p = new THREE.MeshPhysicalMaterial({ ...base, roughness: 0.82, sheen: 0.7, sheenRoughness: 0.7, sheenColor: new THREE.Color(0x8fa0c8), specularIntensity: 0.25 });
      } else {
        p = new THREE.MeshPhysicalMaterial({ ...base, roughness: 0.32, clearcoat: 0.4, clearcoatRoughness: 0.2 });
      }
      if (m.normalScale && p.normalMap === m.normalMap) p.normalScale = m.normalScale.clone();
      m.dispose(); return p;
    });
    o.material = Array.isArray(o.material) ? list : list[0]; // a single material must stay single, or nothing is drawn
    if (Q === 'high') { o.castShadow = true; o.receiveShadow = true; }
  });
  return changed;
}

function glbRig(gltf, scene, renderer, quality = 'medium') {
  const model = gltf.scene;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  const upgraded = upgradeMaterials(model, renderer, quality);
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
  const eyesMove = names.has('eyeLookInLeft'), brows = names.has('browInnerUp');

  // Eyes: quick glances (saccades) every 0.5–2.5 s, small fixational jitter, and a bias toward the visitor's pointer.
  let gazeX = 0, gazeY = 0, gx = 0, gy = 0, nextGlance = 0, emph = 0, emphAt = 0, wasTalk = 0;
  const lookShapes = (x, y) => {
    // x > 0: eyes turn to the character's left (viewer's right); y > 0: up
    set('eyeLookOutLeft', Math.max(0, x)); set('eyeLookInRight', Math.max(0, x));
    set('eyeLookInLeft', Math.max(0, -x)); set('eyeLookOutRight', Math.max(0, -x));
    set('eyeLookUpLeft', Math.max(0, y)); set('eyeLookUpRight', Math.max(0, y));
    set('eyeLookDownLeft', Math.max(0, -y)); set('eyeLookDownRight', Math.max(0, -y));
  };

  return {
    headPos, fit, upgraded,
    pose(o, dt = 0.016) {
      const t = o.t || 0;
      if (eyesMove && !o.still) {
        if (t > nextGlance) {
          const talking = o.talk > 0.5;
          gazeX = (Math.random() - 0.5) * (talking ? 0.5 : 0.35); gazeY = (Math.random() - 0.5) * 0.25;
          if (Math.random() < 0.45) { gazeX *= 0.2; gazeY *= 0.2; } // often come back to the visitor
          nextGlance = t + 0.5 + Math.random() * 2;
        }
        const tx = gazeX + (o.lookX || 0) * 0.35 + Math.sin(t * 13.1) * 0.012, ty = gazeY - (o.lookY || 0) * 0.25 + Math.sin(t * 11.7) * 0.01;
        const k = Math.min(1, dt * 22); gx += (tx - gx) * k; gy += (ty - gy) * k; // saccades are fast
        lookShapes(gx, gy - o.blink * 0.15);
      }
      if (brows) {
        // Eyebrows lift a little on emphasis: at the start of a phrase and now and then while talking.
        if (o.talk > 0.5 && (wasTalk <= 0.5 || (t > emphAt && Math.random() < dt * 0.6))) { emph = 1; emphAt = t + 1.2; }
        wasTalk = o.talk; emph = Math.max(0, emph - dt * 1.6);
        const e = Math.sin(Math.min(1, emph) * Math.PI / 2);
        set('browInnerUp', 0.06 + e * 0.35 + (o.think || 0) * 0.25);
        set('browOuterUpLeft', e * 0.22); set('browOuterUpRight', e * 0.18);
        o = { ...o, nod: Math.max(o.nod || 0, e * 0.5) }; // a small nod with the emphasis
      }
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
