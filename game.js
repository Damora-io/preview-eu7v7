/* Ends United 7v7 grey box, 3D broadcast view (Nishan 12-15 20:30: "the wide camera when you're watching a football game").
   The rules live in sim.js (EUSim, yards). This file draws the sim with Three.js (vendored, no CDN) from a camera on the
   near sideline, tracks the play left to right, and turns pointers (raycast onto the field) and keys into sim calls.
   World yards (x, y, height h) map to three.js (X = x, Y = h, Z = y). The near sideline is y = 36: the field picture's
   upright numbers face that side, so the picture reads true and the offense goes left to right. Camera HIGH (45 deg) or
   LOW (30 deg, default): in-game switch, remembered; ?cam=high|low overrides. Step 2 (12-15 ~20:55): real players from
   player.glb (GLTFLoader, clips by name), real shadows, stands, ball 1.7x with a warm glow. Damora, 2026-12-15. */
import * as THREE from 'three';
import { GLTFLoader } from './vendor/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from './vendor/addons/utils/SkeletonUtils.js';
import { sponsorElement } from './sponsor.js';
import { shareToParent, shareChallenge, readChallenge } from './share.js';

const S = window.EUSim;
const $ = (q) => document.querySelector(q);
const cv = $('#field');
const coarse = matchMedia('(pointer: coarse)').matches;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const qs = new URLSearchParams(location.search);
const BEST_KEY = 'eu7v7-best', CAM_KEY = 'eu7v7-cam';
const store = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };
let CAM = qs.get('cam') ? (qs.get('cam') === 'high' ? 'high' : 'low') : (store.get(CAM_KEY) === 'high' ? 'high' : 'low');
let PITCH = (CAM === 'low' ? 30 : 45) * Math.PI / 180;
const VFOV = 30, SHADOWS = qs.get('shadows') !== '0';
const AMBER = 0xf2a531;

// ---------- renderer, scene ----------
const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = SHADOWS; renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0c0d);
scene.fog = new THREE.Fog(0x0b0c0d, 140, 260);
const camera = new THREE.PerspectiveCamera(VFOV, 2, 1, 600);
scene.add(new THREE.HemisphereLight(0xe6eeff, 0x1c2a1e, 1.1));
// one floodlight-ish key light, high behind the far side, so shadows fall toward the camera (like the art mocks)
const sun = new THREE.DirectionalLight(0xfff0dc, 1.9); sun.position.set(-30, 60, 70); scene.add(sun); scene.add(sun.target);
if (SHADOWS) {
  sun.castShadow = true; const big = innerWidth * (devicePixelRatio || 1) > 1600;
  sun.shadow.mapSize.set(big ? 2048 : 1024, big ? 2048 : 1024);
  Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 26, bottom: -26, near: 10, far: 160 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02;
}

// field: the top-down picture as the texture of a flat plane. Picture covers x=-26..76, y=-6..42.
const FX0 = -26, FY0 = -6, FW = 102, FH = 48;
const tex = new THREE.TextureLoader().load(qs.get('field') || (innerWidth * (devicePixelRatio || 1) > 1600 ? 'field-32.webp' : 'field-24.webp'));
tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
const fieldMesh = new THREE.Mesh(new THREE.PlaneGeometry(FW, FH), new THREE.MeshBasicMaterial({ map: tex }));
fieldMesh.rotation.x = -Math.PI / 2; fieldMesh.position.set(FX0 + FW / 2, 0, FY0 + FH / 2); scene.add(fieldMesh);
const apron = new THREE.Mesh(new THREE.PlaneGeometry(600, 400), new THREE.MeshBasicMaterial({ color: 0x0c0e0d }));
apron.rotation.x = -Math.PI / 2; apron.position.set(25, -0.02, 18); scene.add(apron);
const GROUND = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
// the field keeps its painted light (unlit); a shadow-only plane on top takes the players' shadows
const catcher = new THREE.Mesh(new THREE.PlaneGeometry(FW + 40, FH + 20), new THREE.ShadowMaterial({ opacity: 0.45 }));
catcher.rotation.x = -Math.PI / 2; catcher.position.set(FX0 + FW / 2, 0.006, FY0 + FH / 2); catcher.receiveShadow = true; catcher.visible = SHADOWS; scene.add(catcher);
// a dark hint of stands along both sidelines (simple stepped boxes, no logos)
{
  const mat = new THREE.MeshLambertMaterial({ color: 0x16181b }), edge = new THREE.MeshLambertMaterial({ color: 0x24272b });
  for (let k = 0; k < 6; k++) {                 // far side, rising away from the field
    const b = new THREE.Mesh(new THREE.BoxGeometry(150, 1.6 + k * 1.6, 3), k % 2 ? mat : edge); b.position.set(25, (1.6 + k * 1.6) / 2, FY0 - 4 - k * 3); scene.add(b);
  }
  const wall = new THREE.Mesh(new THREE.BoxGeometry(150, 1.4, 1), edge); wall.position.set(25, 0.7, FY0 - 2.5); scene.add(wall);
  const near = new THREE.Mesh(new THREE.BoxGeometry(150, 1.4, 1), edge); near.position.set(25, 0.7, FY0 + FH + 2.5); scene.add(near);
}

// WORLD (round 4): everything drawn in the sim's yards (players, ball, lines, rings, dots, sparks) lives in this group.
// In the drill it is the identity, so nothing moves. On a RIVALS drive in the full game the sim still runs its offense
// left to right; the renderer mirrors it so the Rivals attack right to left toward Ends United's end: ONE mirror, here
// (setMirror), x' = 50 - x. Each player model gets a second flip under his yaw (inst.scale.x < 0) so he is never drawn
// as a mirror image (numbers read true, the QB stays right-handed) and faces the mirrored way. The field, stands and
// light stay outside it, as painted. Screen <-> field (toScreen / toField) and the camera go through mx() below.
const WORLD = new THREE.Group(); scene.add(WORLD);
const MIR = { on: false };
const mx = (x) => (MIR.on ? 50 - x : x);                   // sim x <-> world x (its own inverse)
const _wq = new THREE.Quaternion(0, 1, 0, 0);               // 180 deg about y
// a node's world position in WORLD (sim) coordinates
function wp(obj, out) { obj.getWorldPosition(out); return MIR.on ? WORLD.worldToLocal(out) : out; }
// a world orientation for the ball (inside WORLD): the ball is symmetric, so under the mirror it takes the reflection's twin
function wq(q) { if (MIR.on) { q.set(q.x, -q.y, -q.z, q.w); q.multiply(_wq); } return q; }
function setMirror(on) {
  MIR.on = !!on; WORLD.scale.x = MIR.on ? -1 : 1; WORLD.position.x = MIR.on ? 50 : 0; WORLD.updateMatrixWorld(true);
  for (const M of [...offM, ...defM]) if (M.model) M.model.inst.scale.x = (MIR.on ? -1 : 1) * YD * PSCALE;
  document.documentElement.classList.toggle('mir', MIR.on);   // round 6: the play / coverage cards move to the backfield side
}
// flat helpers on the turf
const flat = (geo, color, opacity = 1, y = 0.02) => {
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: false, side: THREE.DoubleSide }));
  m.rotation.x = -Math.PI / 2; m.position.y = y; m.renderOrder = 2; WORLD.add(m); return m;
};
const losLine = flat(new THREE.PlaneGeometry(0.24, 36), 0x78aaff, 0.9);
const gainLine = flat(new THREE.PlaneGeometry(0.28, 36), AMBER, 1);
const landRing = flat(new THREE.RingGeometry(S.REACH - 0.16, S.REACH, 48), AMBER, 1, 0.03);
const airRing = flat(new THREE.RingGeometry(S.REACH - 0.1, S.REACH, 48), AMBER, 0.55, 0.03);
const clockBack = flat(new THREE.RingGeometry(1.25, 1.5, 64), 0xffffff, 0.2, 0.025);
const clockGeo = new THREE.RingGeometry(1.25, 1.5, 64, 1, Math.PI / 2, Math.PI * 2);
const clockRing = flat(clockGeo, AMBER, 1, 0.03);
const ballShadow = flat(new THREE.CircleGeometry(0.3, 20), 0x000000, 0.42, 0.015); ballShadow.scale.set(1.5, 0.9, 1);

// dots: routes before the snap and the throw arc (instanced small spheres)
const MAXDOT = 700;
const dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.14, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), MAXDOT);
dots.instanceMatrix.setUsage(THREE.DynamicDrawUsage); dots.count = 0; dots.frustumCulled = false; dots.renderOrder = 3; WORLD.add(dots);
const _m = new THREE.Matrix4(), _c = new THREE.Color(), _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
function dot(x, h, y, color, size = 1) {
  if (dots.count >= MAXDOT) return;
  _m.compose(_v.set(x, h, y), _q.identity(), _s.set(size, size, size)); dots.setMatrixAt(dots.count, _m); dots.setColorAt(dots.count, _c.set(color)); dots.count++;
}

// particles
const PMAX = 240, pGeo = new THREE.BufferGeometry(), pPos = new Float32Array(PMAX * 3), pCol = new Float32Array(PMAX * 3);
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3)); pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
const parts = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.35, vertexColors: true, transparent: true, depthWrite: false }));
parts.frustumCulled = false; WORLD.add(parts);

// the ball
// ball: a real ball is ~0.31 yd long; game scale 1.35 x 1.7 = ~0.71 yd, with a slight warm glow
const BALL_L = 0.31 * 1.35 * 1.7;
const ball = new THREE.Mesh(new THREE.SphereGeometry(0.5, 20, 14), new THREE.MeshStandardMaterial({ color: 0x8a5428, roughness: 0.5, emissive: 0x3a1a06, emissiveIntensity: 0.8 }));
ball.scale.set(BALL_L, BALL_L * 0.6, BALL_L * 0.6); WORLD.add(ball);
const lace = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.05, 0.08), new THREE.MeshBasicMaterial({ color: 0xffffff })); lace.position.set(0, 0.5, 0); ball.add(lace);
const glow = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,190,110,.55)'); gr.addColorStop(0.45, 'rgba(255,160,60,.18)'); gr.addColorStop(1, 'rgba(255,140,40,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  sp.scale.set(1.6, 1.6, 1); WORLD.add(sp); return sp;
})();

// players: a capsule, a helmet, a contact shadow, a carrier ring, a number above the head
const PSCALE = 1.35;
function numberSprite(n, fg, bg) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128; const g = c.getContext('2d');
  g.fillStyle = bg; g.beginPath(); g.arc(64, 64, 52, 0, Math.PI * 2); g.fill();
  g.fillStyle = fg; g.font = '900 64px Arial Narrow, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), 64, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true })); sp.renderOrder = 5; return sp;
}
function makePlayer(eu, num) {
  const g = new THREE.Group();
  const body = new THREE.Group(); g.add(body);
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 0.85, 4, 12), new THREE.MeshStandardMaterial({ color: eu ? 0x17181a : 0xecebe6, roughness: 0.7 }));
  torso.position.y = 0.85; torso.castShadow = true; body.add(torso);
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.34, 16, 12), new THREE.MeshStandardMaterial({ color: eu ? 0x0c0c0d : 0x4f78a3, roughness: 0.35, metalness: 0.2 }));
  helm.position.y = 1.85; helm.castShadow = true; body.add(helm);
  body.scale.setScalar(PSCALE);
  const sh = new THREE.Mesh(new THREE.CircleGeometry(0.62 * PSCALE, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.38, depthWrite: false }));
  sh.rotation.x = -Math.PI / 2; sh.position.y = 0.012; sh.visible = !SHADOWS; g.add(sh);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.82 * PSCALE, 1.02 * PSCALE, 32), new THREE.MeshBasicMaterial({ color: AMBER, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; ring.visible = false; g.add(ring);
  const tgt = new THREE.Mesh(new THREE.RingGeometry(1.1 * PSCALE, 1.22 * PSCALE, 32), new THREE.MeshBasicMaterial({ color: AMBER, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }));
  tgt.rotation.x = -Math.PI / 2; tgt.position.y = 0.03; tgt.visible = false; g.add(tgt);
  const sp = numberSprite(num, eu ? '#ffffff' : '#1b2a3a', eu ? 'rgba(10,10,11,.85)' : 'rgba(240,238,232,.92)');
  sp.scale.set(1.05, 1.05, 1); sp.position.y = 2.25 * PSCALE + 0.55; g.add(sp);
  WORLD.add(g);
  return { g, body, ring, tgt, sp, sh, yaw: eu ? Math.PI / 2 : -Math.PI / 2, model: null, eu, num };
}
const offM = S.formation(10).map((o) => makePlayer(true, o.num));
const defM = S.create({ seed: 1 }).def.map((d) => makePlayer(false, d.num));

// ---------- real players: player.glb (contract in ../game-spec.md STEP 2). Capsules stay until it loads. ----------
const YD = 1.0936;                                   // metres -> yards
const KITS = {
  eu: { jersey: 0x0f1011, pants: 0x1b1c1f, trim: AMBER, helmet: 0x0a0a0b, facemask: 0x1d1e20, gloves: 0x101011, cleats: 0x0e0e0f, num: '#ffffff', rough: { helmet: 0.85 } },
  riv: { jersey: 0xf1f0eb, pants: 0xe4e2dc, trim: 0x4f78a3, helmet: 0xf4f3ef, facemask: 0x4f78a3, gloves: 0xe9e7e1, cleats: 0x24272b, num: '#1b2a3a', rough: { helmet: 0.35 } },
  // round 4: the RIVALS in the full game (art/out/player-kits.json "rivals": white, scarlet trim, facemask, gloves and numbers; no logo).
  // The drill keeps `riv` above, so its look, shots and checks do not change.
  rivals: { jersey: 0xf4f4f1, pants: 0xdcdee2, trim: 0xd0203a, helmet: 0xf4f4f1, facemask: 0xd0203a, gloves: 0xd0203a, cleats: 0x1c1f24, num: '#d0203a', rough: { helmet: 0.35 } }
};
const SKIN = [0x4a2c1c, 0x5a3825, 0x3d2416, 0x6b4430, 0x52321f];
const MODEL = { ok: false, clips: {}, src: null, err: null, timing: {} };
// contact times per clip (art/out/player-clips.json): a catch clip starts this many seconds before the ball arrives
(async () => { for (const u of ['player-clips.json', '../art/out/player-clips.json']) { try { const r = await fetch(u); if (r.ok) { MODEL.timing = (await r.json()).clips || {}; return; } } catch (e) {} } })();
const contactOf = (n) => (MODEL.timing[n] && MODEL.timing[n].contact) || ({ catch_chest: 0.2, catch_high: 0.233, catch_low: 0.233, catch_side: 0.2, dive_catch: 0.367 }[n] || 0.2);
function numberTexture(n, color) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  g.fillStyle = color; g.font = '900 92px Arial Narrow, Arial Black, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), 64, 70);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; return t;
}
(async function loadModel() {
  const loader = new GLTFLoader();
  for (const src of qs.get('player') ? [qs.get('player')] : ['player.glb', '../art/out/player.glb']) {
    try { const gltf = await loader.loadAsync(src); MODEL.src = src; buildModels(gltf); return; } catch (e) { MODEL.err = String(e && e.message || e); }
  }
})();
// Blender's exporter puts frame 1 at t = 1/30, so every clip began with one frame held still: a hitch once a cycle
// in every loop (the run played a 0.7 s cycle with a 33 ms freeze, not its 0.667 s stride) and every catch reached
// its contact 1 frame late. Move each clip's first key to 0 so the clips match player-clips.json (length, contact).
// Tracks can share one times array, so each array moves once.
function zeroClips(clips) {
  const t0s = clips.map((clip) => { let t0 = Infinity; for (const tr of clip.tracks) if (tr.times.length) t0 = Math.min(t0, tr.times[0]); return t0; });   // all before any moves
  const seen = new Set();
  clips.forEach((clip, c) => {
    const t0 = t0s[c]; if (!(t0 > 1e-4 && t0 < 0.5)) return;
    for (const tr of clip.tracks) { if (seen.has(tr.times)) continue; seen.add(tr.times); for (let k = 0; k < tr.times.length; k++) tr.times[k] = Math.max(0, tr.times[k] - t0); }
  });
  for (const clip of clips) clip.resetDuration();
}
// kits (round 4): a player wears the kit of the team he plays for this snap (p.team). In the drill the offense is
// always Ends United and the defense the white/blue side, exactly as before. Materials per kit are made once and kept.
const matCache = { eu: {}, riv: {}, rivals: {} };
function kitModel(M, kitName) {
  if (M.kit === kitName) return; M.kit = kitName; const kit = KITS[kitName], k = M.k;
  if (!M.model) { M.body.children[0].material.color.set(kitName === 'eu' ? 0x17181a : 0xecebe6); M.body.children[1].material.color.set(kitName === 'eu' ? 0x0c0c0d : kitName === 'rivals' ? 0xd0203a : 0x4f78a3); return; }
  M.model.inst.traverse((o) => {
    if (!o.isMesh) return;
    const src = o.userData.src || (o.userData.src = o.material);
    const recolor = (m) => {
      const n = (m.name || '').toLowerCase();
      if (n === 'number') { const key = 'n' + kitName; if (!M[key]) { const nm = m.clone(); nm.map = numberTexture(M.num, kit.num); nm.color.set(0xffffff); nm.transparent = true; nm.alphaTest = 0.4; nm.side = THREE.DoubleSide; M[key] = nm; } return M[key]; }
      if (n === 'skin') { const key = 'skin' + (k % SKIN.length); if (!matCache[kitName][key]) { const sm = m.clone(); sm.map = null; sm.color.set(SKIN[k % SKIN.length]); matCache[kitName][key] = sm; } return matCache[kitName][key]; }
      if (kit[n] == null) return m;
      if (!matCache[kitName][n]) { const cm = m.clone(); cm.map = null; cm.color.set(kit[n]); if (kit.rough[n] != null && 'roughness' in cm) cm.roughness = kit.rough[n]; matCache[kitName][n] = cm; }
      return matCache[kitName][n];
    };
    o.material = Array.isArray(src) ? src.map(recolor) : recolor(src);
  });
}
// who wears what this snap: the drill keeps EU on offense. The full game: the side with the ball (g.poss, the value
// fullgame.js copies into every p.team at the snap; read from g.poss so the kit is right during the possession plate,
// before the engine's first tick relabels the new formation)
function kitAll() {
  const R = F && !DM.on ? 'rivals' : 'riv', o = F && !DM.on && F.poss === 'riv' ? R : 'eu', d = o === 'eu' ? R : 'eu';
  for (const M of offM) kitModel(M, o); for (const M of defM) kitModel(M, d);
}
function buildModels(gltf) {
  zeroClips(gltf.animations);
  for (const c of gltf.animations) MODEL.clips[c.name.toLowerCase()] = c;
  [...offM, ...defM].forEach((M, k) => {
    M.k = k; M.kit = null;
    const inst = SkeletonUtils.clone(gltf.scene);
    inst.scale.setScalar(YD * PSCALE);
    inst.traverse((o) => { if (!o.isMesh) return; o.castShadow = SHADOWS; o.frustumCulled = false; });
    const mixer = new THREE.AnimationMixer(inst), actions = {};
    for (const [name, clip] of Object.entries(MODEL.clips)) actions[name] = mixer.clipAction(clip);
    M.g.add(inst); M.body.visible = false; M.sp.visible = false;
    const hand = inst.getObjectByName('handR') || inst.getObjectByName('hand.R') || inst.getObjectByName('hand_R');
    const sockH = inst.getObjectByName('ball_hands'), sockC = inst.getObjectByName('ball_carry');
    const bone = (n) => inst.getObjectByName(n), all = {};
    for (const n of ['upperarm.L', 'forearm.L', 'hand.L', 'upperarm.R', 'forearm.R', 'hand.R']) all[n] = bone(n);
    const b = { root: bone('root'), pelvis: bone('pelvis'), spine: bone('spine'), neck: bone('neck'), head: bone('head') || bone('neck'), ua: [bone('upperarm.L'), bone('upperarm.R')], all };
    // the bones the alive layer touches, with the pose the mixer last gave them (see cleanPose)
    const keep = [...new Set([b.pelvis, b.spine, b.neck, ...Object.values(all)])].filter(Boolean).map((o) => ({ o, p: o.position.clone(), q: o.quaternion.clone() }));
    M.model = { inst, mixer, actions, cur: null, one: null, emote: null, emoPend: null, emoAt: 0, face: null, hand, sockH, sockC, queue: [], hold: null, b, keep };
  });
  kitAll(); setMirror(MIR.on);
  // the hands-up pose: both arms from catch_high at its contact frame
  const ch = MODEL.clips.catch_high;
  if (ch) for (const tr of ch.tracks) { const m = tr.name.match(/^(upperarm|forearm|hand)[.](L|R)[.]quaternion$/); if (!m) continue; const v = tr.createInterpolant().evaluate(contactOf('catch_high')); HANDS[m[1] + '.' + m[2]] = new THREE.Quaternion(v[0], v[1], v[2], v[3]); }
  MODEL.ok = true;
}
// animation: one-shots (throw, catch, juke, dive, tagged) win; otherwise stance / run / backpedal / idle / celebrate by state
function fadeTo(md, name, d = 0.18) {
  const a = md.actions[name] || md.actions.idle; if (!a || md.cur === a) return a;
  a.enabled = true; a.setEffectiveTimeScale(1); a.setEffectiveWeight(1); a.play();
  if (md.cur) md.cur.crossFadeTo(a, d, false); md.cur = a; return a;
}
// A one-shot cross-fades in from whatever is playing, and out again into the next clip (round 2). Before, it started
// with md.cur cleared, so nothing faded: the run kept playing at full weight under the catch, and a finished one-shot
// (clamped on its last frame) stayed at full weight under everything after it. The mixer averages equal weights, so
// a ball carrier ran on a blend of run + catch + tuck + run_carry and his planted foot dragged through the turf.
// fade: the cross-fade in (s); ts: the clip's speed (the dive is timed to the ball with it), t0: start this far in.
function oneShot(M, name, hold, fade = 0.1, ts = 1, t0 = 0) {
  const md = M && M.model; if (!md || !md.actions[name]) return;
  const a = md.actions[name]; a.reset(); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true;
  if (md.cur === a) { a.setEffectiveWeight(1); a.play(); } else fadeTo(md, name, fade);
  a.setEffectiveTimeScale(ts); a.time = t0;
  md.one = { name, hold, t: t0, ts, dur: a.getClip().duration };
}
// locomotion: the clip plays at the speed his feet need. Natural speed of a loop = stride / length from
// player-clips.json (model metres a second) x the game's player scale x yards a metre = game yards a second.
// Fallback (no stride in the JSON): the round-1 hand-built speeds.
const GAIT0 = { run: 3.5, run_carry: 3.5, jog: 2.1 };                 // model m/s, round 1
const GAIT_TS = { run: [0.75, 1.35], run_carry: [0.75, 1.35], jog: [0.6, 1.35] };   // time scale clamps
function natSpeed(n) { const c = MODEL.timing[n], ms = c && c.stride > 0 && c.length > 0 ? c.stride / c.length : GAIT0[n]; return ms ? ms * PSCALE * YD : 0; }
// jog below the band, run above, keep what he has inside it: the band sits where both clips are inside their clamps
// (jog at most 1.35x, run at least 0.75x), so a switch never needs a clamped clip. Run 6.45 / jog 3.92 yd/s give 4.89-5.23.
function gaitBand() {
  const j = natSpeed('jog'), r = natSpeed('run'), mid = Math.sqrt(j * r);
  let lo = Math.max(r * GAIT_TS.run[0] + 0.05, mid - 0.2), hi = Math.min(j * GAIT_TS.jog[1] - 0.05, mid + 0.2);
  if (!(lo < hi)) { lo = mid - 0.15; hi = mid + 0.15; }
  return [lo, hi];
}
// a switch between loops keeps the stride phase (both cycles start on the left foot strike), so the feet carry on
const LOCO = { run: 1, jog: 1, run_carry: 1 };
function fadeLoco(md, name, d) {
  const a = md.actions[name], c = md.cur;
  if (a && c && c !== a && !md.one && LOCO[name] && LOCO[c.getClip().name] && c.getEffectiveWeight() > 0.5) a.time = ((c.time / c.getClip().duration) % 1) * a.getClip().duration;
  return fadeTo(md, name, d);
}
// which catch: over the head on a high lob, at the knees on a low ball, to the side when it is off his shoulder, else chest
function catchVariant(p, yaw, b) {
  const hArr = S.heightAt(b.d, 1) / (1.0936 * PSCALE);             // ball height at arrival in model metres
  const fx = Math.sin(yaw), fz = Math.cos(yaw), dx = b.tx - p.x, dz = b.ty - p.y, side = dx * fz - dz * fx;   // + = his right
  if (b.d > 32 && hArr > 1.2) return 'catch_high';
  if (hArr < 0.75) return 'catch_low';
  if (side < -0.8) return 'catch_side';
  return 'catch_chest';
}
function resetAnims() { for (const M of [...offM, ...defM]) if (M.model) { Object.assign(M.model, { one: null, emote: null, emoPend: null, face: null, catchClip: null, hold: null, up: false, waitFace: false, diveYaw: null, spikeAt: 0 }); M.model.queue.length = 0; } }

// life after the whistle: who reacts and how. A loop (celebrate, clap, dejected, wave_off...) plays until the next
// play call; a one-off (frustrated, armswipe) plays once and settles into `then`. Each starts a beat apart so
// fourteen players never move as one. face: a yaw (0 = to the camera) or a spot {x, y} to turn to.
const EMO_ONE = { frustrated: 1, armswipe: 1 }, pickOf = (a) => a[Math.floor(Math.random() * a.length)];
function emote(M, name, face, then) {
  const md = M && M.model; if (!md || !md.actions[name]) return;
  md.face = face == null ? null : face; md.emoAt = V.t + 0.05 + Math.random() * 0.3;
  if (EMO_ONE[name]) { md.emoPend = name; md.emote = then || 'dejected'; } else { md.emoPend = null; md.emote = name; }
}
const nearestTo = (list, x, y, skip) => { let bi = -1, bd = 1e9; list.forEach((p, i) => { if (skip && skip.includes(i)) return; const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; bi = i; } }); return bi; };
// the scorer's dance (round 3, Nishan 12-16 after seeing them: "I like all of them"): a random pick from every celebration
// clip, the five new ones and the old ones, never the same one twice in a row. Only the old point is left out (it stays in
// the GLB for the other reactions). A GLB without the new ones falls back to the old three.
const FACE_CELEB = { celebrate_griddy: 1, celebrate: 1, celebrate_dance: 1 };
const CELEB = ['celebrate_m1', 'celebrate_m2', 'celebrate_m3', 'celebrate_m4', 'celebrate_griddy', 'celebrate', 'celebrate_flex', 'celebrate_dance'];
function pickCeleb(md) {
  let pool = CELEB.filter((n) => md && md.actions[n] && n !== V.lastCeleb);
  if (!pool.length) pool = ['celebrate', 'celebrate_flex', 'celebrate_dance'].filter((n) => n !== V.lastCeleb);
  return (V.lastCeleb = pool[Math.floor(Math.random() * pool.length)]);
}
function reactTD() {
  const si = G.ball.carrier != null ? G.ball.carrier : (V.lastCatch != null ? V.lastCatch : 0), sc = G.off[si];
  // the camera pushes in on him (camTarget); not in the How to play demo
  V.td = DM.on || (F && F.poss === 'riv') ? null : { si, t: V.t };   // round 4: a Rivals score gets a plain beat, no push-in
  offM.forEach((M, i) => { const p = G.off[i], md = M.model;
    // the scorer keeps a dive (he lands, gets up, then dances) and the end of his catch + tuck (the ball goes into his arm)
    const keep = md && md.one && (md.one.hold || (i === si && /^(catch|tuck)/.test(md.one.name)));
    if (md && !(p.down || p.dive > 0 || p.laid > 0) && !keep) md.one = null;
    if (i === si) {
      if (md && md.hold === 'hands' && !md.one && !(p.down || p.dive > 0 || p.laid > 0) && md.actions.tuck) oneShot(M, 'tuck');
      emote(M, pickCeleb(md), 0);
      // round 3b: the spike comes at the END of the dance (when the beat ends). The clips that bring the right forearm, and
      // the carried ball with it, over his face (griddy 39 % of the clip, celebrate 61 %, celebrate_dance 12 %; m1-m4 and
      // flex never: _celebball.mjs) spike first instead, 1.05 s after the TD, and dance from there with empty hands.
      if (md) { md.emoAt = V.t + 0.05; md.waitFace = true; const face = FACE_CELEB[md.emote]; md.danceAt = V.t + (face ? 1.1 : 0.45); md.spikeAt = face ? V.t + 1.05 : -1; }
    }
    else emote(M, pickOf(['celebrate', 'clap', 'celebrate_point', 'clap', 'celebrate_dance']), { x: sc.x, y: sc.y }); });
  const near = nearestTo(G.def, sc.x, sc.y);
  defM.forEach((M, i) => emote(M, i === near ? 'frustrated' : pickOf(['dejected', 'dejected', 'armswipe', 'dejected']), null));
}
function reactDead(e) {
  const b = V.lastAir || G.ball, q = G.off[0];
  if (e.kind === 'inc') {
    const ti = b.target != null ? b.target : nearestTo(G.off, b.tx, b.ty, [0]), di = nearestTo(G.def, b.tx, b.ty);
    if (ti > 0) emote(offM[ti], V.lastInc === 'drop' ? 'frustrated' : 'armswipe', null);
    if (Math.random() < 0.5) emote(offM[0], 'armswipe', null);
    if (di >= 0) { emote(defM[di], V.lastInc === 'pbu' ? 'celebrate_flex' : 'wave_off', V.lastInc === 'pbu' ? 0 : null); const d2 = nearestTo(G.def, b.tx, b.ty, [di]); if (d2 >= 0) emote(defM[d2], V.lastInc === 'pbu' ? 'clap' : 'wave_off', G.def[di]); }
  } else if (e.kind === 'int') {
    const di = nearestTo(G.def, b.tx, b.ty);
    defM.forEach((M, i) => emote(M, i === di ? pickOf(['celebrate_flex', 'celebrate_dance']) : pickOf(['celebrate', 'clap', 'celebrate_point']), i === di ? 0 : G.def[di]));
    offM.forEach((M, i) => emote(M, i === 0 ? 'frustrated' : pickOf(['dejected', 'dejected', 'armswipe']), null));
  } else if (e.kind === 'sack') {
    const di = nearestTo(G.def, q.x, q.y); emote(offM[0], 'armswipe', null);
    if (di >= 0) { emote(defM[di], 'celebrate_flex', 0); const d2 = nearestTo(G.def, q.x, q.y, [di]); if (d2 >= 0) emote(defM[d2], 'clap', G.def[di]); }
  } else if ((e.kind === 'tackle' || e.kind === 'out') && G.ball.carrier != null) {
    const ci = G.ball.carrier, c = G.off[ci], big = e.gain >= 15 || V.firstNow;
    if (big) { emote(offM[ci], e.gain >= 15 ? 'celebrate_point' : 'clap', 0); for (let k = 0, skip = [0, ci]; k < 2; k++) { const t = nearestTo(G.off, c.x, c.y, skip); if (t < 0) break; skip.push(t); emote(offM[t], 'clap', c); } }
    else if (e.gain <= 2) { const di = nearestTo(G.def, c.x, c.y); if (di >= 0) emote(defM[di], pickOf(['clap', 'celebrate_flex']), null); }
  }
}

// ---------- camera: broadcast wide shot from the near sideline ----------
let W = 0, H = 0;
const fitTmp = new THREE.PerspectiveCamera(VFOV, 2, 1, 600);
function placeCam(c, tx, tz, D, lift = 0) { c.position.set(tx, D * Math.sin(PITCH), tz + D * Math.cos(PITCH)); c.lookAt(tx, lift, tz); c.updateMatrixWorld(); }
function ndc(c, x, z) { return _v.set(x, 0, z).project(c); }
// the closest distance that frames L yards of length at the aim line and (optionally) both sidelines between the HUD and the hint
function fitDistance(L, needWidth, tz) {
  fitTmp.aspect = W / H; fitTmp.updateProjectionMatrix();
  const top = 1 - 2 * (needWidth ? 30 : 20) / H, bot = -1 + 2 * (needWidth ? 16 : 10) / H;
  const ok = (D) => {
    placeCam(fitTmp, 0, tz, D);
    if (Math.abs(ndc(fitTmp, L / 2, tz).x) > 1) return false;
    if (needWidth) { if (ndc(fitTmp, 0, -0.8).y > top) return false; if (ndc(fitTmp, 0, 36.8).y < bot) return false; }
    return true;
  };
  let lo = 5, hi = 400; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (ok(m)) hi = m; else lo = m; }
  return hi;
}
// LOW (corrections round 3, Nishan 12-16: "the low angle seems a lot more zoomed out... very similar to the high angle,
// I liked it a little bit closer"). fitDistance frames sideline to sideline (-0.8..36.8) around the middle of the field:
// on a phone the near sideline sets the distance (it lands 16 px off the bottom) and the far side is left with empty turf
// and stands under the score bar, the same box as HIGH, so the two cameras look alike. LOW now frames the offence instead:
// the outside receivers (y 3.5 and 32.5, a yard to spare, the far one's helmet) between the score bar and the bottom
// edge, aimed where that box sits (z), never shorter than L yards of length at the aim line. The play menu plays no part
// in the distance (it only pans, camShift). HIGH keeps the sideline box.
const _fv = new THREE.Vector3();
function hudLine() { const hb = document.querySelector('.top'), b = hb ? hb.getBoundingClientRect().bottom : 0; return b > 20 ? b : 60; }
function fitBox(L) {
  fitTmp.aspect = W / H; fitTmp.updateProjectionMatrix();
  const top = hudLine() + 6, bot = H - 12, HEAD = 2.75, yFar = 2.5, yNear = 33.5;
  const sy = (y, h) => (1 - _fv.set(0, h, y).project(fitTmp).y) / 2 * H;
  const aimAt = (D) => {                                 // the look-at z that centres the box between the bar and the bottom
    let z = 18;
    for (let k = 0; k < 4; k++) {
      placeCam(fitTmp, 0, z, D); const m0 = (sy(yFar, HEAD) + sy(yNear, 0)) / 2;
      placeCam(fitTmp, 0, z + 1, D); const dm = (sy(yFar, HEAD) + sy(yNear, 0)) / 2 - m0;
      if (Math.abs(dm) > 1e-6) z += ((top + bot) / 2 - m0) / dm;
    }
    placeCam(fitTmp, 0, z, D); return z;
  };
  const ok = (D) => { const z = aimAt(D); return sy(yFar, HEAD) >= top && sy(yNear, 0) <= bot && Math.abs(ndc(fitTmp, L / 2, z).x) <= 1; };
  let lo = 5, hi = 400; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (ok(m)) hi = m; else lo = m; }
  return { D: hi, z: aimAt(hi) };
}
const FIT = {};
function resize() {
  W = cv.clientWidth; H = cv.clientHeight;
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); renderer.setSize(W, H, false);
  camera.aspect = W / H; camera.updateProjectionMatrix();
  FIT.call = fitDistance(40, true, 18);   // before the snap and in the pocket: every receiver in view
  FIT.air = fitDistance(44, true, 18);
  FIT.callZ = FIT.airZ = 18;
  if (CAM === 'low') { const a = fitBox(40), b = fitBox(44); FIT.call = a.D; FIT.callZ = a.z; FIT.air = b.D; FIT.airZ = b.z; }
  FIT.run = fitDistance(34, false, 18);   // after the catch: tighter, follows the runner
  const hb = document.querySelector('.top'); HUDB = hb && !hb.hidden ? hb.getBoundingClientRect().bottom : 60;
}
let HUDB = 60;
function setCam(c, save = true) {
  CAM = c; PITCH = (c === 'low' ? 30 : 45) * Math.PI / 180; if (save) store.set(CAM_KEY, c);
  const b = document.querySelector('#camb'); if (b) { b.textContent = c === 'low' ? 'LOW' : 'HIGH'; b.setAttribute('aria-label', 'Camera: ' + (c === 'low' ? 'low' : 'high') + '. Switch'); }
  resize(); if (typeof cam !== 'undefined') cam.D = camTarget().D;
}
addEventListener('resize', resize); resize();
// iPhone Safari (Nishan 12-16: "it stretches out when you flip the screen"): on a rotate, Safari fires `resize` BEFORE the page
// has its new size, so the canvas kept its old drawing size and CSS stretched it. Re-measure whenever the canvas box really changes.
const refit = () => { if (cv.clientWidth !== W || cv.clientHeight !== H) resize(); };
if (window.ResizeObserver) new ResizeObserver(refit).observe(cv);
if (window.visualViewport) visualViewport.addEventListener('resize', refit);
addEventListener('orientationchange', () => { for (const t of [0, 120, 350, 700]) setTimeout(refit, t); });
addEventListener('pageshow', refit);
const cam = { x: 22, z: FIT.callZ, D: FIT.call, lift: 0, liftT: 0 };
// Touchdown (round 3, Nishan: "I can't really see the celebration... maybe zoom in"): the camera pushes in on the scorer
// so he stands a third of the screen tall, feet low, in the clear strip right of where the convert plate sits (the plate
// is min(520, W-32) px wide, centred), so the plate (same timing as before) never covers him. It holds through the TD and
// the convert plate and eases back when the convert play is called. update() eases it in at rate 6 (about 0.5 s).
const STAND_YD = 1.85 * PSCALE * YD;
const TD_BEAT = 2.2;                                  // seconds of the dance on screen before the convert plate
// Round 3b (lead, 12-16): the dancer is the centre of the shot. During the beat he stands in the middle (centre at half the
// width), a third of the screen tall, in the band between the small TOUCHDOWN! banner under the score bar (its bottom, or
// 8 % of the height below the bar, whichever is lower) and 8 % above the bottom edge, with room for the jumps (1.15x).
// Once the convert plate is up he eases beside it when the strip there is wide enough for his arms (844x390: 162 px),
// else under it (667x375), always fully in frame.
const TD_EDGE = 0.08;
function tdBand() {
  const hud = hudLine(), top = Math.max(hud + H * TD_EDGE, hud + 6 + tdBannerH() + 6), bot = H * (1 - TD_EDGE);
  return { top, bot };
}
function tdBannerH() { return Math.round(Math.max(22, Math.min(40, H * 0.06)) * 1.15 + 14); }   // the TD banner: font 6vh (22-40 px), padding 6 px
function tdFrame(p) {
  fitTmp.aspect = W / H; fitTmp.updateProjectionMatrix();
  const { top, bot } = tdBand(); let sx = W / 2, want = Math.min(H / 3, (bot - top) / 1.15), feet = (top + bot) / 2 + want * 1.15 / 2;
  const r = !plConv.hidden ? plConv.getBoundingClientRect() : null;
  if (r && r.width) {
    const sw = Math.max(r.left, W - r.right);
    if (sw >= want * 0.8) { sx = r.left > W - r.right ? r.left / 2 : (r.right + W) / 2; }
    else { want = Math.min(want, (bot - r.bottom - 6) / 1.15); feet = bot; }
  }
  const scr = (x, y, h) => { _fv.set(x, h, y).project(fitTmp); return { x: (_fv.x + 1) / 2 * W, y: (1 - _fv.y) / 2 * H }; };
  let tx = p.x, tz = p.y, D = FIT.run;
  for (let k = 0; k < 8; k++) {
    placeCam(fitTmp, tx, tz, D); const h = scr(p.x, p.y, 0).y - scr(p.x, p.y, STAND_YD).y;
    D = Math.max(8, Math.min(FIT.call * 1.2, D * h / want));
    placeCam(fitTmp, tx, tz, D); const a = scr(p.x, p.y, 0), ax = scr(p.x + 1, p.y, 0).x - a.x;
    placeCam(fitTmp, tx, tz + 1, D); const ay = scr(p.x, p.y, 0).y - a.y;
    if (Math.abs(ax) > 1e-3) tx -= (sx - a.x) / ax;
    if (Math.abs(ay) > 1e-3) tz += (feet - a.y) / ay;
  }
  return { x: tx, z: tz, D };
}
function camTarget() {
  let x = 22, z = FIT.callZ, D = FIT.call;
  if (V.td && (!G || V.over || !(G.phase === 'td' || G.phase === 'convert'))) V.td = null;
  if (V.td) { const q = G.off[V.td.si]; return tdFrame({ x: mx(q.x), y: q.y }); }   // world coordinates (unmirrored on your scores)
  if (G) {
    const b = G.ball;
    if (G.phase === 'call' || (G.phase === 'live' && b.state === 'held')) { x = G.los + 13 - V.camShift; z = FIT.callZ; }
    else if (b.state === 'air' && b.diver != null) { x = b.tx + 3; z = Math.max(8, Math.min(28, b.ty)); D = FIT.run; }   // a dive: in on the diver (round 3)
    else if (b.state === 'air') { x = (b.x0 + b.tx) / 2 + 3; D = FIT.air; z = FIT.airZ; }
    else if (G.phase === 'dead' && b.carrier != null && offM[b.carrier].model && offM[b.carrier].model.diveYaw != null) { const c = G.off[b.carrier]; x = c.x + 3; z = Math.max(8, Math.min(28, c.y)); D = FIT.run; }   // a diving catch: stay in on him while he lands and gets up
    else if (b.state === 'carried' || G.phase === 'dead' || G.phase === 'td') { x = b.x + 5; z = Math.max(8, Math.min(28, b.y)); D = b.state === 'carried' ? FIT.run : FIT.call; if (b.state !== 'carried') z = FIT.callZ; }
  }
  return { x: mx(Math.max(-6, Math.min(62, x))), z, D };                  // the sim's x -> the world's (mirrored on RIVALS drives)
}

// ---------- sound: the kit in audio/sounds.json when it is there, synth placeholders when it is not ----------
// sounds.json is read loosely: { "<event>": { "m4a"|"mp3"|"file"|"files"|"src"|"variants": ..., "gain": 0.8, "loop": true } }
// (optionally wrapped in { "sounds": { ... } }). Paths are relative to the json. Loops (crowd, music) run under the game.
const MUTE_KEY = 'eu7v7-mute';
let AC = null, master = null, muted = store.get(MUTE_KEY) === '1';
const KIT = { entries: null, base: '', raw: {}, buf: {}, loops: {} };
const canM4a = (() => { try { return !!document.createElement('audio').canPlayType('audio/mp4; codecs="mp4a.40.2"'); } catch (e) { return false; } })();
function pickFile(e) {
  if (typeof e === 'string') return [e];
  const list = [].concat(e.variants || e.files || e.file || e.src || []).map((v) => (typeof v === 'string' ? v : (canM4a && v.m4a) || v.mp3 || v.m4a || v.src || v.file)).filter(Boolean);
  if (e.m4a || e.mp3) list.unshift(canM4a && e.m4a ? e.m4a : (e.mp3 || e.m4a));
  // the same sound in two formats counts once: keep the one this browser plays best
  const seen = new Map(); for (const f of list) { const k = f.replace(/\.(m4a|mp3|ogg|wav)$/i, ''); const cur = seen.get(k); if (!cur || (canM4a ? /\.m4a$/i.test(f) : /\.mp3$/i.test(f))) seen.set(k, f); }
  return [...seen.values()];
}
(async function loadKit() {
  for (const base of qs.get('audio') ? [qs.get('audio').replace(/\/?$/, '/')] : ['audio/', '../audio/']) {
    try {
      const r = await fetch(base + 'sounds.json', { cache: 'no-cache' }); if (!r.ok) continue;
      const j = await r.json(); KIT.entries = j.sounds || j; KIT.base = base; break;
    } catch (e) {}
  }
  if (!KIT.entries) return;
  await Promise.all(Object.entries(KIT.entries).map(async ([name, e]) => {
    if (!e || typeof e !== 'object' && typeof e !== 'string') return;
    const files = pickFile(e); KIT.raw[name] = [];
    for (const f of files) { try { const r = await fetch(KIT.base + f); if (r.ok) KIT.raw[name].push(await r.arrayBuffer()); } catch (err) {} }
  }));
  decodeKit();
})();
async function decodeKit() {
  if (!AC || !KIT.entries) return;
  for (const [name, raws] of Object.entries(KIT.raw)) {
    if (KIT.buf[name] || !raws.length) continue;
    KIT.buf[name] = (await Promise.all(raws.map((a) => AC.decodeAudioData(a.slice(0)).catch(() => null)))).filter(Boolean);
  }
  startLoops();
}
const entry = (n) => (KIT.entries && typeof KIT.entries[n] === 'object' ? KIT.entries[n] : {});
const isLoop = (n) => entry(n).loop === true || /^(crowd|music)/i.test(n);
function startLoops() {
  if (!AC) return;
  for (const n of Object.keys(KIT.buf)) {
    if (!isLoop(n) || KIT.loops[n] || !KIT.buf[n].length) continue;
    const e = entry(n), src = AC.createBufferSource(), g = AC.createGain(); src.buffer = KIT.buf[n][0]; src.loop = true;
    // the files carry 0.15 s of their own loop each side, so codec padding never clicks
    const ls = +e.loop_start_s || 0, le = +e.loop_end_s || 0;
    if (le > ls) { src.loopStart = ls; src.loopEnd = Math.min(le, src.buffer.duration); }
    g.gain.value = e.gain != null ? +e.gain : (/music/i.test(n) ? 0.35 : 0.5);
    src.connect(g).connect(master); src.start(0, ls); KIT.loops[n] = { src, g, base: g.gain.value };
  }
}
function unlock() {
  if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); master = AC.createGain(); master.gain.value = muted ? 0 : 1; master.connect(AC.destination); } catch (e) { AC = null; } }
  if (AC && AC.state === 'suspended') AC.resume();
  if (AC && KIT.entries) decodeKit();
}
function setMuted(m) {
  muted = m; store.set(MUTE_KEY, m ? '1' : '0');
  if (master) master.gain.setTargetAtTime(m ? 0 : 1, AC.currentTime, 0.03);
  const b = $('#snd'); if (b) { b.setAttribute('aria-pressed', String(!m)); b.setAttribute('aria-label', m ? 'Sound off' : 'Sound on'); }
}
// play a kit sound (random variant); false if the kit doesn't have it
function kit(name, vol = 1) {
  const bufs = KIT.buf[name]; if (!AC || !bufs || !bufs.length) return false;
  const src = AC.createBufferSource(), g = AC.createGain(); src.buffer = bufs[Math.floor(Math.random() * bufs.length)];
  g.gain.value = (entry(name).gain != null ? +entry(name).gain : 1) * vol; src.connect(g).connect(master); src.start(); return true;
}
function swellCrowd(to, sec) { const c = KIT.loops.crowd || Object.entries(KIT.loops).find(([k]) => /crowd/i.test(k))?.[1]; if (!c) return; const t = AC.currentTime; c.g.gain.cancelScheduledValues(t); c.g.gain.setTargetAtTime(c.base * to, t, 0.15); c.g.gain.setTargetAtTime(c.base, t + sec, 0.6); }
function tone(f, dur, type = 'sine', vol = 0.15, f2) {
  if (!AC) return; const t = AC.currentTime, o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, freq, vol = 0.2, q = 1) {
  if (!AC) return; const t = AC.currentTime, n = Math.floor(AC.sampleRate * dur), buf = AC.createBuffer(1, n, AC.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.min(1, (n - i) / (n * 0.6));
  const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain(); s.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(f).connect(g).connect(master); s.start(t);
}
const synth = {
  whistle: () => { tone(2900, 0.32, 'square', 0.035); tone(3050, 0.32, 'sine', 0.05); },
  snap: () => noise(0.08, 500, 0.25, 1.5),
  throw: () => noise(0.22, 1400, 0.12, 0.7),
  catch: () => { tone(120, 0.12, 'sine', 0.3, 70); noise(0.06, 900, 0.15); },
  bad: () => tone(160, 0.3, 'sawtooth', 0.06, 110),
  td: () => { noise(1.6, 700, 0.18, 0.4); [392, 523, 659, 784].forEach((f, i) => setTimeout(() => tone(f, 0.3, 'triangle', 0.1), i * 110)); },
  tick: () => tone(1200, 0.05, 'sine', 0.06),
  tap: () => tone(900, 0.04, 'sine', 0.05),
  ooh: () => { tone(220, 0.55, 'sawtooth', 0.025, 330); noise(0.6, 500, 0.08, 0.6); },
  aah: () => { tone(300, 0.6, 'sawtooth', 0.025, 180); noise(0.6, 450, 0.08, 0.6); },
  cheer: () => noise(0.9, 1100, 0.14, 0.35),
  bigcheer: () => { noise(1.6, 1000, 0.2, 0.3); noise(1.2, 2400, 0.08, 0.5); }
};
// event name -> kit sound, else the synth stand-in
const FALLBACK = { snap: 'snap', whistle: 'whistle', throw: 'throw', catch: 'catch', drop: 'bad', dive: null, juke: null, down: null, tick: 'tick', sack: 'bad', firstdown: 'tick', td: 'td', int: 'bad', tap: 'tap', gameover: 'whistle', tdsting: null, ooh: 'ooh', aah: 'aah', cheer: 'cheer', bigcheer: 'bigcheer' };
// the snap: the QB's "Set... HUT!" lined up so the HUT lands on the snap, then the smack 0.1 s later; old snap = fallback
function snapCall() {
  const v = KIT.buf.qbcall, m = KIT.buf.smack;
  if (!AC || !v || !v.length) { sfx('snap'); return; }
  const e = entry('qbcall'), hut = +e.hut_at_s || Math.max(0, v[0].duration - 0.35), t = AC.currentTime;
  const play = (buf, when, off, gain) => { const src = AC.createBufferSource(), g = AC.createGain(); src.buffer = buf; g.gain.value = gain; src.connect(g).connect(master); src.start(when, off); };
  play(v[0], t, Math.max(0, hut - 0.06), e.gain != null ? +e.gain : 1);
  if (m && m.length) play(m[0], t + 0.1, 0, entry('smack').gain != null ? +entry('smack').gain : 1);
}
function sfx(name) { if (kit(name)) return; const f = FALLBACK[name]; if (f && synth[f]) synth[f](); }

// ---------- state ----------
let G = null;
let F = null;                   // round 4: the FULL GAME (fullgame.js, window.EUFull); null in the drill. G is then F.s (the sim state)
const V = { t: 0, bannerT: 0, parts: [], shake: 0, over: false, mode: 'two', aim: null, ptr: null, keys: new Set(), did: { call: 0, held: 0, air: 0, carried: 0 }, nudge: 0, camShift: 0, met: { tilt: 0, side: 0, still: 0, stillWho: '', sep: 99 } };
const hud = $('#hud'), cards = $('#cards'), qbtag = $('#qbtag'), power = $('#power'), hint = $('#hint'), banner = $('#banner');
const plStart = $('#start'), plEnd = $('#end'), plConv = $('#convert');

// (round 4: the start screen's control line moved into How to play; the start screen now holds the two mode cards)

function shortRoute(r, p, u) {
  if (r.sit) return r.pts;
  const a = r.pts[r.pts.length - 2] || p, b = r.pts[r.pts.length - 1];
  return r.pts.slice(0, -1).concat([{ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }]);
}
const LAST_KEY = 'eu7v7-play', MINE_KEY = 'eu7v7-myplays';
function loadMine() { try { const a = JSON.parse(store.get(MINE_KEY) || '[]'); return [0, 1, 2].map((k) => (a[k] && a[k].routes ? S.clean(a[k]) : null)); } catch (e) { return [null, null, null]; } }
function pickPlay(i) { if (!G || DM.on) return; S.pick(G, i); if (G.play === i) store.set(LAST_KEY, String(i)); }
const cardEls = S.PLAYS.map((p, i) => {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'card'; b.setAttribute('aria-pressed', i === 0);
  const c = document.createElement('canvas'); c.width = 268; c.height = 112;
  const name = document.createElement('b'); name.textContent = p.name;
  if (!coarse) { const k = document.createElement('kbd'); k.textContent = i + 1; name.appendChild(k); }
  b.append(c, name); cards.appendChild(b);
  b.addEventListener('click', () => { unlock(); pickPlay(i); b.blur(); });
  drawCard(c, i); return b;
});
// The fourth card is MY PLAYS (corrections round 2, 12-16: one column of four cards, never a second column on a phone).
// No play saved: "DRAW A PLAY" opens the board. One or more saved: the route of the current own play, its label (MY 1/2/3)
// and chips 1 2 3 (saved = lit, empty = +). Tap the card = call it (tap it again when called = change it), tap a lit chip =
// switch to that play and call it, tap + = draw that slot. Only a wide desk (fine pointer AND 1100 px+) keeps the old
// second column of My 1 / My 2 / My 3 cards (keys 5 6 7); keys 1-7 work in both.
const wideMenu = matchMedia('(pointer: fine) and (min-width: 1100px)');
const MY = { sel: -1, drawn: null, has: false };
const mineWrap = document.createElement('div'); mineWrap.className = 'mycard'; mineWrap.id = 'mycard';
const mineCard = (() => {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'card mine'; b.id = 'mine'; b.setAttribute('aria-pressed', 'false');
  const name = document.createElement('b'); name.className = 'md'; name.innerHTML = '<span id="mine-n">✎ DRAW A PLAY</span>';
  if (!coarse) { const k = document.createElement('kbd'); k.textContent = 4; name.appendChild(k); }
  const c = document.createElement('canvas'); c.className = 'mt'; c.width = 268; c.height = 112;
  const lab = document.createElement('b'); lab.className = 'ml'; lab.innerHTML = '<small>MY<i aria-hidden="true">✎</i></small><span id="mine-k">1</span>';
  b.append(name, c, lab); mineWrap.appendChild(b); cards.appendChild(mineWrap);
  b.addEventListener('click', () => {
    unlock(); b.blur(); if (!G || DM.on) return;
    if (!MY.has) { openDraw(); return; }
    if (G.play === 3 + MY.sel) openDraw(MY.sel); else pickPlay(3 + MY.sel);
  });
  return b;
})();
const chipEls = (() => {
  const row = document.createElement('div'); row.className = 'chips'; row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'My plays');
  const out = [0, 1, 2].map((k) => {
    const c = document.createElement('button'); c.type = 'button'; c.className = 'chip'; c.dataset.k = k; c.setAttribute('aria-pressed', 'false');
    c.addEventListener('click', (e) => {
      e.stopPropagation(); unlock(); c.blur(); if (!G || DM.on) return;
      if (G.mine[k]) { MY.sel = k; pickPlay(3 + k); syncMine(); } else openDraw(k);
    });
    row.appendChild(c); return c;
  });
  mineWrap.appendChild(row); return out;
})();
const myEls = [0, 1, 2].map((k) => {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'card my'; b.id = 'my-' + (k + 1); b.hidden = true; b.setAttribute('aria-pressed', 'false');
  const c = document.createElement('canvas'); c.width = 268; c.height = 112;
  const name = document.createElement('b'); name.innerHTML = '<span>MY ' + (k + 1) + '</span><i aria-hidden="true">✎</i>';
  if (!coarse) { const kb = document.createElement('kbd'); kb.textContent = 5 + k; name.appendChild(kb); }
  b.append(c, name); cards.appendChild(b);
  b.addEventListener('click', () => { unlock(); b.blur(); if (G && G.play === 3 + k) openDraw(k); else pickPlay(3 + k); });
  return b;
});
function drawMineCard() {
  if (!G) return; let n = 0; const wide = wideMenu.matches;
  myEls.forEach((el, k) => { const pl = G.mine[k]; el.hidden = !pl || !wide; if (pl) { n++; if (wide) { const cv = el.querySelector('canvas'); cv._src = pl; drawCard(cv, pl); } } });
  cards.classList.toggle('two', wide && n > 0);
  MY.has = !wide && n > 0; mineWrap.classList.toggle('has', MY.has);
  $('#mine-n').textContent = !wide ? '✎ DRAW A PLAY' : (n >= 3 ? '✎ EDIT MY PLAYS' : (n ? '✎ NEW PLAY' : '✎ DRAW A PLAY'));
  MY.drawn = null; syncMine();
}
// the MY PLAYS card follows the called play: its route, its number, which chips are lit and which one is on
function syncMine() {
  if (!G) return;
  if (G.play >= 3 && G.mine[G.play - 3]) MY.sel = G.play - 3;
  if (MY.sel < 0 || !G.mine[MY.sel]) MY.sel = G.mine.findIndex((m) => !!m);
  const on = MY.has && G.play === 3 + MY.sel;
  mineCard.setAttribute('aria-pressed', String(on));
  mineCard.setAttribute('aria-label', MY.has ? 'My ' + (MY.sel + 1) + (on ? ', called: tap to change it' : ': tap to call it') : 'Draw a play');
  chipEls.forEach((c, k) => {
    const saved = !!G.mine[k]; c.textContent = saved ? String(k + 1) : '+'; c.classList.toggle('lit', saved);
    c.setAttribute('aria-pressed', String(MY.has && k === MY.sel)); c.setAttribute('aria-label', saved ? 'My ' + (k + 1) : 'Draw My ' + (k + 1));
  });
  if (!MY.has) return;
  const pl = G.mine[MY.sel]; $('#mine-k').textContent = String(MY.sel + 1);
  if (MY.drawn !== pl) { MY.drawn = pl; const c = mineCard.querySelector('canvas'); c._src = pl; drawCard(c, pl); }
}
wideMenu.addEventListener('change', () => { drawMineCard(); lastUi = ''; });
// a play card's route picture is drawn at the shape it is shown at (round dots, never squashed), again when that changes
const cardFit = typeof ResizeObserver === 'function' ? new ResizeObserver((es) => {
  for (const e of es) {
    const c = e.target, w = e.contentRect.width, h = e.contentRect.height; if (!w || !h || c._src == null) continue;
    const nh = Math.max(40, Math.round(c.width * h / w)); if (c.height !== nh) { c.height = nh; drawCard(c, c._src); }
  }
}) : null;
for (const c of cards.querySelectorAll('canvas')) { if (c._src == null) { const i = cardEls.findIndex((b) => b.contains(c)); if (i >= 0) c._src = i; } if (cardFit) cardFit.observe(c); }
function saveMine(k, play) {                       // into this game and onto the phone, so it is there next time
  const all = (() => { try { return JSON.parse(store.get(MINE_KEY) || '[]'); } catch (e) { return []; } })();
  all[k] = play; store.set(MINE_KEY, JSON.stringify([0, 1, 2].map((j) => all[j] || null)));
  S.setMine(G, k, play); drawMineCard();
}
function drawCard(c, i) {
  const g = c.getContext('2d'), los = 10, off = S.formation(los).map((o) => ({ ...o }));
  const mx = (x) => (x - (los - 6)) / 34 * c.width, my = (y) => y / 36 * c.height;
  g.fillStyle = '#1a3a24'; g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 2; g.beginPath(); g.moveTo(mx(los), 0); g.lineTo(mx(los), c.height); g.stroke();
  g.lineWidth = 4; g.lineCap = 'round'; g.lineJoin = 'round';
  for (const r of S.routesFor(off, i)) {
    const p = off[r.i]; g.strokeStyle = r.sit ? '#bdbdbd' : '#f2a531'; g.beginPath(); g.moveTo(mx(p.x), my(p.y));
    for (const q of shortRoute(r, p, 0.25)) g.lineTo(mx(Math.min(q.x, los + 28)), my(q.y)); g.stroke();
  }
  for (const p of off) { g.fillStyle = p.pos === 'QB' ? '#f2a531' : '#fff'; g.beginPath(); g.arc(mx(p.x), my(p.y), 6, 0, Math.PI * 2); g.fill(); }
}

// ---------- screens ----------
const LEVEL_KEY = 'eu7v7-level';
let LEVEL = store.get(LEVEL_KEY) === 'pro' ? 'pro' : 'rookie';
const bestKey = (mode, lv) => 'eu7v7-best-' + mode + '-' + lv;
const best = (mode, lv) => +(store.get(bestKey(mode, lv)) || 0);
function showLevel() {
  for (const b of document.querySelectorAll('.lv')) b.setAttribute('aria-checked', String(b.dataset.lv === LEVEL));
  const b2 = best('two', LEVEL), b1 = best('one', LEVEL);
  $('#best2').textContent = b2 ? 'Your best ' + b2 : ''; $('#best1').textContent = b1 ? 'Your best ' + b1 : '';
}
for (const b of document.querySelectorAll('.lv')) b.addEventListener('click', () => { LEVEL = b.dataset.lv; store.set(LEVEL_KEY, LEVEL); showLevel(); });
showLevel();
function start(mode) {
  unlock();
  leaveFull(); store.set(PICK_KEY, mode === 'one' ? 'go1' : 'go2'); showPick();   // round 4: the drill is drawn exactly as before
  V.mode = mode; V.over = false; V.parts = []; V.ptr = null; V.aim = null; V.loose = null; V.result = null; $('#backres').hidden = true;
  const seed = qs.get('seed') ? +qs.get('seed') : (Date.now() ^ (Math.random() * 1e9)) >>> 0;
  const mine = loadMine(), last = +store.get(LAST_KEY) || 0;
  G = S.create({ mode, seed, level: LEVEL, mine, play: last >= 3 && !mine[last - 3] ? 0 : last }); drawMineCard();
  evt('game_start', { mode }); guideStart(); careerReset();
  plStart.hidden = true; plEnd.hidden = true; plConv.hidden = true; hud.hidden = false; $('#helpb').hidden = false;
  say(MIR.on ? 'Your ball. 40 to go' : 'Your ball at the 40', 1.6);
  sfx('whistle');
  resize();                                        // the score bar is on screen now: LOW fits the offence under it
  // start with the QB already clear of the play cards: with the closer LOW camera the pan to clear them took about a
  // second, and a touch on the QB in that second could land where he had just been (round 3)
  lastUi = ''; ui();
  for (let k = 0; k < 10; k++) { Object.assign(cam, camTarget()); placeCam(camera, cam.x, cam.z, cam.D, cam.lift); V.camShift = Math.max(0, Math.min(16, V.camShift + qbShiftErr())); }
  const t = camTarget(); Object.assign(cam, t);
}
function finish() {
  V.over = true; plEnd.classList.remove('fullres');
  const sc = G.score.eu, old = best(G.mode, G.level), isBest = sc > old && sc > 0; if (sc > old) store.set(bestKey(G.mode, G.level), sc);
  V.result = { mode: G.mode, level: G.level, eu: sc, riv: G.score.riv }; $('#newbest').hidden = !isBest; showLevel();
  const co = careerEnd({ full: false, mode: G.mode, level: G.level, eu: sc, riv: G.score.riv, res: sc > G.score.riv ? 'won' : sc === G.score.riv ? 'tied' : 'lost', stats: G.stats });
  evt('game_end', { mode: G.mode, level: G.level, score: sc, rival: G.score.riv });
  $('#f-eu').textContent = sc; $('#f-riv').textContent = G.score.riv;
  $('#end-k').textContent = S.MODES[G.mode].name + ' · ' + (G.level === 'pro' ? 'Pro' : 'Rookie') + ' · final';
  $('#st-comp').textContent = G.stats.comp + '/' + G.stats.att; $('#st-yds').textContent = Math.round(G.stats.yds);
  $('#st-td').textContent = G.stats.td; $('#st-best').textContent = Math.max(old, sc);
  // the result, shouted, before the buttons
  const win = sc > G.score.riv, tie = sc === G.score.riv, sp = $('#splash');
  sp.className = 'splash ' + (win ? 'win' : tie ? 'tie' : 'loss');
  $('#sp-big').textContent = win ? 'ENDS UNITED WINS' : tie ? 'ALL SQUARE' : 'SO CLOSE';
  $('#sp-score').textContent = sc + ' \u2013 ' + G.score.riv;
  $('#sp-sub').textContent = win ? (sc - G.score.riv >= 14 ? 'Blowout. Run it back and go bigger.' : 'Game over. You took it.') : tie ? 'One more drive would have done it.' : 'Run it back.';
  $('#verdict').textContent = win ? 'Ends United wins ' + sc + '\u2013' + G.score.riv : tie ? 'All square ' + sc + '\u2013' + G.score.riv : 'So close. Run it back.';
  $('#verdict').className = 'verdict ' + (win ? 'win' : 'loss');
  setTimeout(() => { hud.hidden = true; $('#helpb').hidden = true; cards.hidden = true; qbtag.hidden = true; power.hidden = true; hint.hidden = true; sp.hidden = false;
    if (win) { sfx('tdsting'); swellCrowd(2.6, 2.5); burst(G.ball.x || 25, G.ball.y || 18, reduce ? 40 : 200, AMBER); } else sfx('gameover'); }, 900);
  setTimeout(() => { sp.hidden = true; promoThen(co, () => { plEnd.hidden = false; $('#to-parent').focus({ preventScroll: true }); }); }, 900 + 2600);
}
// ---------- FULL GAME (round 4, Packages H + I): you vs RIVALS, 4 quarters, back and forth; you play defense every RIVALS snap ----------
// The rules live in fullgame.js (window.EUFull, README "Package G"); this file draws them. G is the engine's sim state (F.s),
// so everything above (players, camera, ball, touchdown shot, convert plate) works on it unchanged. RIVALS drives are drawn
// mirrored (setMirror, the WORLD group): the Rivals attack right to left toward Ends United's end.
const FG = window.EUFull;
// round 6 (Nishan 12-18): pick your end on the start screen (the drill too); the full game switches ends every quarter like
// real football (Q1 and Q3 your pick, Q2 and Q4 the other end, overtime as Q1). The sim always runs its offense left to
// right, so this is the same ONE mirror: flipped = (the Rivals have the ball) XOR (you attack right to left this quarter).
const SIDE_KEY = 'eu7v7-side';
let SIDE_R = store.get(SIDE_KEY) === 'r';                       // true = you start attacking right to left
function mirNow() { if (!F) return SIDE_R; const flip = SIDE_R !== (F.q === 2 || F.q === 4); return (F.poss === 'riv') !== flip; }
function applyMirror() { setMirror(mirNow()); }
const PICK_KEY = 'eu7v7-pick', DEFHELP_KEY = 'eu7v7-defhelp';
const dcards = $('#dcards'), dcardEls = [...document.querySelectorAll('.dcard')], youtag = $('#youtag'), fgPlate = $('#fgplate'), pausePl = $('#pause');
// kick: the kickoff YOUR BALL plate (s left); dptr: the thumb / mouse on your defender; pickBy: who holds an interception;
// userCatch: your dive that will pick it (the last 0.14 s of flight blends into your hands); dd: defense hint counts
const FX = { kick: 0, dptr: null, pickBy: null, userCatch: null, flash: null, youT: 0, bot: null, dd: { call: 0, play: 0, carried: 0 }, plateKey: '' };
const PLATE_EU = { k: 'Ends United', h: 'YOUR BALL' }, PLATE_RIV = { k: 'Rivals ball', h: 'DEFENSE' };
// the new art clips by name, with safe fallbacks until they land (no code change when they do)
// the defender's low one-hand reach when he touches the runner (7v7 touch: the touch ends the play, the sim's own rule). The art file
// names the clip after a flag that is not in this game; it is looked up only here, so it can be renamed without a code change.
const TAG_CLIP = ['flag_pull', 'armswipe'];
const clipOf = (M, names) => { const md = M && M.model; if (!md) return null; for (const n of names) if (md.actions[n]) return n; return null; };
const fullLive = () => !!F && F.phase === 'play' && FX.kick <= 0;
// the engine may expose a pursuit assist knob for the steered defender; until it does, a light one lives here (assist())
const ENGINE_ASSIST = () => !!FG && FG.K && ['ASSIST', 'PURSUIT_ASSIST', 'DEF_ASSIST', 'STICK_ASSIST'].some((k) => FG.K[k] != null);
const ASSIST_K = 0.35;

// start screen: the last pick (mode + length) is the lit one
function showPick() {
  const p = store.get(PICK_KEY) || 'go2';
  for (const id of ['go2', 'go1', 'fg2', 'fg1']) $('#' + id).classList.toggle('alt', id !== p);
}
showPick();
function leaveFull() {
  F = null; FX.kick = 0; FX.dptr = null; V.sptr = null; FX.pickBy = null; FX.userCatch = null; DG.on = false; DG.armed = false;
  applyMirror(); kitAll();
  hud.classList.remove('full', 'poss-eu', 'poss-riv'); $('#riv-l').textContent = 'RIV';
  dcards.hidden = true; youtag.hidden = true; fgPlate.hidden = true; pausePl.hidden = true;   // (the end card keeps its full-game face for Back to results)
}
function startFull(mode) {
  unlock();
  leaveFull(); store.set(PICK_KEY, mode === 'one' ? 'fg1' : 'fg2'); showPick();
  V.mode = mode; V.over = false; V.parts = []; V.ptr = null; V.aim = null; V.loose = null; V.result = null; $('#backres').hidden = true; paused = false;
  const seed = qs.get('seed') ? +qs.get('seed') : (Date.now() ^ (Math.random() * 1e9)) >>> 0;
  const mine = loadMine(), last = +store.get(LAST_KEY) || 0;
  F = FG.create({ seed, level: LEVEL, mode, mine, play: last >= 3 && !mine[last - 3] ? 0 : last });
  G = F.s; applyMirror(); drawMineCard(); kitAll(); resetAnims();
  DG.armed = store.get(DEFHELP_KEY) !== '1'; FX.dd = { call: 0, play: 0, carried: 0 }; careerReset();
  guideStart();
  plStart.hidden = true; plEnd.hidden = true; plConv.hidden = true; hud.hidden = false; $('#helpb').hidden = false;
  hud.classList.add('full'); $('#riv-l').textContent = 'RIVALS';
  FX.kick = FG.K.PLATE.poss;                     // the first possession gets its YOUR BALL plate too (the engine has none at kickoff)
  sfx('whistle');
  resize();                                      // the score bar is on screen: LOW fits the offence under it, exactly as the drill
  lastUi = ''; ui();
  for (let k = 0; k < 10; k++) { Object.assign(cam, camTarget()); placeCam(camera, cam.x, cam.z, cam.D, cam.lift); V.camShift = Math.max(0, Math.min(16, V.camShift + qbShiftErr())); }
  Object.assign(cam, camTarget());
}
// one engine step (1/120 s); test hook: a bot that plays (fullbot-style) before each step
function fullStep() { if (FX.bot) FX.bot(F, G); return FG.tick(F); }
function finishFull() {
  V.over = true; FX.dptr = null; const r = F.result, eu = F.score.eu, riv = F.score.riv;
  V.result = { full: true, mode: F.mode, level: F.level, eu, riv, res: r };
  const co = careerEnd({ full: true, mode: F.mode, level: F.level, eu, riv, res: r, stats: F.stats.eu, picks: F.picks, swats: F.swats, ot: F.ot > 0 });
  plEnd.classList.add('fullres');
  $('#end-k').textContent = 'Full game · ' + (F.mode === 'one' ? '1 min' : '2 min') + ' quarters · ' + (F.level === 'pro' ? 'Pro' : 'Rookie');
  const word = r === 'won' ? 'WON' : r === 'lost' ? 'LOST' : 'TIED', fe = $('#end-fg');
  fe.className = 'display big fgres ' + r; fe.innerHTML = word + ' <em>' + eu + '&ndash;' + riv + '</em>';
  $('#end-line').textContent = FG.statLine(F, 'eu') + (F.picks ? ', ' + F.picks + (F.picks === 1 ? ' pick' : ' picks') + ' on defense' : '');
  $('#f-eu').textContent = eu; $('#f-riv').textContent = riv;
  const sp = $('#splash'); sp.className = 'splash ' + (r === 'won' ? 'win' : r === 'tied' ? 'tie' : 'loss');
  $('#sp-big').textContent = r === 'won' ? 'YOU BEAT THE RIVALS' : r === 'tied' ? 'ALL SQUARE' : 'RIVALS WIN';
  $('#sp-score').textContent = eu + ' – ' + riv;
  $('#sp-sub').textContent = r === 'won' ? 'Final. Ends United takes it.' : r === 'tied' ? 'Three overtimes and nobody blinked.' : 'Run it back.';
  dcards.hidden = true; youtag.hidden = true; fgPlate.hidden = true; plConv.hidden = true;
  setTimeout(() => { if (!V.result || !V.result.full) return; hud.hidden = true; $('#helpb').hidden = true; cards.hidden = true; qbtag.hidden = true; power.hidden = true; hint.hidden = true; sp.hidden = false;
    if (r === 'won') { sfx('tdsting'); swellCrowd(2.6, 2.5); burst(G.ball.x || 25, G.ball.y || 18, reduce ? 40 : 200, AMBER); } else sfx('gameover'); }, 900);
  setTimeout(() => { if (!V.result || !V.result.full || !plStart.hidden) return; sp.hidden = true; promoThen(co, () => { plEnd.hidden = false; $('#to-parent').focus({ preventScroll: true }); }); }, 900 + 2600);
}

// ---------- pause: tap the bar (or ?, Esc, P); leaving the tab pauses ----------
function pauseGame() {
  if (!F || V.over || paused) return;
  paused = true; FX.dptr = null; V.ptr = null; V.sptr = null; V.aim = null; V.keys.clear(); if (G) S.qbStick(G, null); FG.defStick(F, null); if (F.poss === 'eu' && G.ball.state === 'carried') S.stick(G, null);
  $('#pause-s').textContent = FG.bar(F).text.replace(/\s+/g, ' ');
  pausePl.hidden = false; setTimeout(() => $('#resume').focus({ preventScroll: true }), 30);
}
function resumeGame() { if (!F) return; pausePl.hidden = true; paused = false; acc = 0; lastUi = ''; }
function quitGame() {
  pausePl.hidden = true; paused = false; leaveFull(); G = null; V.over = false; V.result = null;
  hud.hidden = true; cards.hidden = true; qbtag.hidden = true; power.hidden = true; hint.hidden = true; banner.hidden = true; plConv.hidden = true; $('#helpb').hidden = true;
  $('#guide').hidden = true; ghostHide(); plEnd.hidden = true; plStart.hidden = false; $('#backres').hidden = true;
}
hud.addEventListener('click', () => { if (F && !V.over) pauseGame(); });
$('#resume').addEventListener('click', resumeGame);
$('#quit').addEventListener('click', quitGame);
$('#pause-help').addEventListener('click', () => { pausePl.hidden = true; openHelp('pause'); });
document.addEventListener('visibilitychange', () => { if (document.hidden && F && !V.over) pauseGame(); });
// plates: halftime waits for a tap
$('#fgp-go').addEventListener('click', (e) => { e.currentTarget.blur(); if (F && F.phase === 'plate' && F.plate && F.plate.tap) { FG.tap(F); lastUi = ''; } });
// your coverage card (RIVALS ball, before their snap): one tap; the Rivals snap a beat later
dcardEls.forEach((el) => el.addEventListener('click', () => { unlock(); el.blur(); coverPick(el.dataset.card); }));
if (coarse) for (const k of document.querySelectorAll('.dcard kbd')) k.remove();
function coverPick(card) {
  if (!fullLive() || F.poss !== 'riv' || G.phase !== 'call') return false;
  const ok = FG.cover(F, card); if (ok) { FX.dd.call++; const el = dcardEls.find((d) => d.dataset.card === card); if (el) { el.classList.add('tapped'); setTimeout(() => el.classList.remove('tapped'), 220); } lastUi = ''; }
  return ok;
}

// ---------- your defender: thumb drag anywhere steers (the runner's stick), flick dives at the ball; desk: keys / mouse ----------
function defDown(e) {
  const p = pt(e); try { cv.setPointerCapture(e.pointerId); } catch (err) {}
  FX.dptr = { id: e.pointerId, type: e.pointerType, p0: p, p, pts: [p] };
}
function defUp(p) {
  const P = FX.dptr; FX.dptr = null; if (!P) return;
  const dt = p.t - P.p0.t, L = Math.hypot(p.x - P.p0.x, p.y - P.p0.y), recent = P.pts.filter((q) => p.t - q.t < 180), r0 = recent[0] || P.p0;
  const fL = Math.hypot(p.x - r0.x, p.y - r0.y), flick = (fL > 26 && (p.t - r0.t) < 200) || (dt < 260 && L > 24);
  if (flick && fullLive() && F.poss === 'riv' && G.phase === 'live' && G.ball.state === 'air') FG.defDive(F);
  if (!V.keys.size) FG.defStick(F, null);                            // thumb up: the AI plays him
}
// every frame on a RIVALS drive: keys, else the thumb / mouse, else nothing (the AI); a light pursuit assist on top
function defInput() {
  if (!F || F.poss !== 'riv' || !fullLive() || F.user < 0 || FX.bot) return;   // (a test bot steers through the engine itself)
  let st = null;
  if (V.keys.size) { const v = keyVec(); if (v.x || v.y) { const L = Math.hypot(v.x, v.y); st = { x: (MIR.on ? -v.x : v.x) / L, y: v.y / L }; } }
  else if (FX.dptr) {
    const P = FX.dptr, f = P.p && toField(P.p.x, P.p.y), d = G.def[F.user];
    if (P.type === 'mouse') { if (f) { const dx = f.x - d.x, dy = f.y - d.y, L = Math.hypot(dx, dy); st = L > 0.6 ? { x: dx / L, y: dy / L } : null; } }
    else if (P.p0.f && f) { const dx = f.x - P.p0.f.x, dy = f.y - P.p0.f.y, L = Math.hypot(dx, dy); st = L > 0.5 ? { x: dx / Math.max(L, 2.5), y: dy / Math.max(L, 2.5) } : (P.st || null); P.st = st; }
  }
  if (st) { st = assist(st); FX.dd.play++; }
  FG.defStick(F, st ? st.x : null, st ? st.y : null);
}
// light pursuit assist (Package H, planner 12-16: a casual thumb defended worse than letting the AI play): only while he is
// already steering within 60 deg of the ball's landing spot (in the air) or the runner's next step (after the catch), the
// stick turns up to 35 % toward it. Never faster, never past where he points. Off when the engine exposes its own knob.
function assist(st) {
  if (ENGINE_ASSIST() || F.user < 0) return st;
  const d = G.def[F.user], b = G.ball; let tx, ty;
  if (b.state === 'carried') { const c = G.off[b.carrier]; tx = c.x + c.vx * 0.35; ty = c.y + c.vy * 0.35; }
  else if (b.state === 'air') { tx = b.tx; ty = b.ty; } else return st;
  const dx = tx - d.x, dy = ty - d.y, L = Math.hypot(dx, dy), sl = Math.hypot(st.x, st.y); if (L < 0.3 || sl < 1e-3) return st;
  const ux = dx / L, uy = dy / L, cos = (st.x * ux + st.y * uy) / sl; if (cos < 0.5) return st;
  const k = ASSIST_K * (cos - 0.5) / 0.5, nx = st.x / sl * (1 - k) + ux * k, ny = st.y / sl * (1 - k) + uy * k, nl = Math.hypot(nx, ny) || 1;
  return { x: nx / nl * sl, y: ny / nl * sl };
}
// keys in the full game: Esc / P pause; Enter / Space continue halftime; on defense 1 2 3 pick the card, arrows / WASD steer, Space dives
function fullKey(e) {
  if (e.code === 'Escape' || e.code === 'KeyP') { if (paused) resumeGame(); else pauseGame(); return true; }
  if (F.phase === 'plate' || FX.kick > 0) { if ((e.code === 'Enter' || e.code === 'Space') && F.plate && F.plate.tap) { e.preventDefault(); FG.tap(F); lastUi = ''; } return true; }
  if (F.poss !== 'riv') return false;
  if (KEYDIR[e.code]) { e.preventDefault(); V.keys.add(e.code); return true; }
  if (G.phase === 'call' && /^Digit[123]$/.test(e.code)) { coverPick(FG.CARDS[+e.code.slice(-1) - 1]); return true; }
  if (e.code === 'Space' && !e.repeat) { e.preventDefault(); if (G.phase === 'live' && G.ball.state === 'air') FG.defDive(F); return true; }
  if (e.code === 'Enter') { e.preventDefault(); return true; }
  return true;                                                       // nothing on the Rivals' ball is yours to snap or throw
}
function defHint(call, live, b) {
  const n = FX.dd; if (DG.on && !$('#guide').hidden) return '';          // the ghost finger's caption says it already
  if (call && n.call < 2) return coarse ? 'Tap a card to call your defense' : 'Call your defense: 1 2 3';
  if (live && (b.state === 'held' || b.state === 'air') && n.play < 120) return coarse ? 'Drag anywhere to steer · flick to dive at the ball' : 'Arrows or WASD to steer · Space to dive at the ball';
  if (live && b.state === 'carried' && n.play < 240) return 'Touch the runner to stop the play';
  return '';
}

// ---------- the bar, the cards, the plates ----------
function dClock() { return Math.max(0, Math.ceil((F.cardPicked ? F.cardAt + FG.K.RIV_SNAP_AFTER_CARD : FG.K.DEF_AUTO_SNAP) - G.phaseT)); }
function fullKeyOf(fb, call) { return [fb.text, F.phase, F.poss, F.card, F.cardPicked, F.user, FX.kick > 0, F.plate ? F.plate.kind + (F.plate.to || '') : '', F.poss === 'riv' && call ? dClock() : 0, V.over].join('/'); }
function fullUi(fb, call) {
  if (!fb) { dcards.hidden = true; fgPlate.hidden = true; return; }
  hud.classList.toggle('poss-eu', F.poss === 'eu'); hud.classList.toggle('poss-riv', F.poss === 'riv');
  const dOn = !V.over && call && F.poss === 'riv' && !(DG.on && DG.hold);
  dcards.hidden = !dOn;
  if (dOn) { for (const el of dcardEls) el.setAttribute('aria-pressed', String(el.dataset.card === F.card)); $('#dclock').textContent = dClock(); }
  // plates
  let pl = null;
  if (FX.kick > 0) pl = { kind: 'poss', to: 'eu' };
  else if (F.phase === 'plate' && F.plate) pl = F.plate;
  const key = pl ? pl.kind + (pl.to || '') + (pl.q || '') + (pl.pair || '') : '';
  if (key !== FX.plateKey) { FX.plateKey = key; if (pl) plateShow(pl); else fgPlate.hidden = true; }
}
function plateShow(pl) {
  const st = $('#fgp-st'), go = $('#fgp-go'), sc = 'EU ' + F.score.eu + ' – ' + F.score.riv + ' RIVALS';
  let k = '', h = '', s = '', riv = false, tap = false;
  if (pl.kind === 'poss') { const P = pl.to === 'riv' ? PLATE_RIV : PLATE_EU; riv = pl.to === 'riv'; k = P.k; h = P.h; s = riv ? 'Stop them. You have the ring.' : (F.q === 5 ? 'From the 10' : 'From the 40'); }
  else if (pl.kind === 'quarter') { k = 'End of Q' + (F.q - 1); h = 'Q' + F.q; s = sc; }
  else if (pl.kind === 'half') { k = 'Halftime'; h = sc; tap = true; }
  else if (pl.kind === 'ot') { k = 'Tied after 4'; h = 'OVERTIME'; s = 'One drive each from the 10. You go first.'; }
  fgPlate.className = 'plate fgp' + (riv ? ' riv' : '') + (tap ? ' tap' : '');
  $('#fgp-k').textContent = k; $('#fgp-h').textContent = h; $('#fgp-s').textContent = s; $('#fgp-s').hidden = !s;
  st.hidden = !tap; go.hidden = !tap;
  if (tap) { $('#fgp-eu').textContent = FG.statLine(F, 'eu'); $('#fgp-riv').textContent = FG.statLine(F, 'riv'); }
  fgPlate.hidden = false;
  if (tap) setTimeout(() => go.focus({ preventScroll: true }), 30);
}
// the ring (and the YOU tag) under your defender; on a switch it flashes
function fullRing(M, eu, i, ph) {
  const youD = F.poss === 'riv';
  if (youD) {
    M.tgt.visible = false; if (eu) { M.ring.visible = false; return; }
    const me = F.phase === 'play' && FX.kick <= 0 && i === F.user && !V.over;
    M.ring.visible = me; if (!me) { M.ring.scale.setScalar(1); return; }
    const fl = FX.flash && FX.flash.i === i ? Math.max(0, 1 - (V.t - FX.flash.t) / 0.45) : 0;
    M.ring.scale.setScalar(1 + 0.1 * Math.sin(V.t * 6) + 0.6 * fl); M.ring.material.color.set(fl > 0.3 ? 0xffffff : AMBER);
  } else if (!eu) M.ring.visible = false;
}
function youFollow() {
  const show = !!F && F.poss === 'riv' && fullLive() && F.user >= 0 && !V.over && (G.phase === 'call' || V.t < FX.youT) && !(DG.on && DG.hold);
  youtag.hidden = !show; if (!show) return;
  const d = G.def[F.user], s = toScreen(d.x, d.y, 3.0), y = Math.max(s.y, hudLine() + 26), t = `translate(${Math.round(s.x)}px, ${Math.round(y)}px) translate(-50%, -100%)`;   // never on the bar
  youtag.style.transform = t; youtag.style.setProperty('--yt', t);
}

// ---------- events ----------
function fullEvent(e) {
  if (e.e === 'poss') {
    applyMirror(); kitAll(); resetAnims(); V.td = null; V.loose = null; FX.pickBy = null; FX.userCatch = null; FX.dptr = null; lastUi = '';
  } else if (e.e === 'plate') { lastUi = ''; if (e.kind === 'half' || e.kind === 'quarter' || e.kind === 'ot') sfx('whistle'); if (e.kind === 'quarter') applyMirror(); }   // round 6: switch ends
  else if (e.e === 'plateEnd') lastUi = '';
  else if (e.e === 'final') { sfx('gameover'); finishFull(); }
  else if (e.e === 'switch') {
    FX.flash = { i: e.i, t: V.t }; FX.youT = V.t + 1.3; const M = defM[e.i]; youtag.classList.remove('flash'); void youtag.offsetWidth; youtag.classList.add('flash');
    const n = clipOf(M, ['def_break']); if (n) oneShot(M, n, false, 0.08);
  } else if (e.e === 'defDive') {
    const M = defM[e.i], d = G.def[e.i], md = M && M.model;
    // the engine's own rule, read early so the ball's last 0.14 s can go to your hands: in range and inside the pick window
    const K = FG.K, err = e.left - e.dist / K.DIVE_V;
    FX.userCatch = e.dist <= K.DIVE_LEN + K.DIVE_HANDS && Math.abs(err) <= K.PICK_WIN ? e.i : null;
    if (md) { md.diveYaw = Math.atan2(d.vx, d.vy);
      if (FX.userCatch != null && md.actions.dive_catch) { const c = contactOf('dive_catch'), left = Math.max(0, e.left); oneShot(M, 'dive_catch', true, 0.05, left > c ? Math.max(0.75, c / left) : 1, Math.max(0, Math.min(0.3, c - left))); }
      else oneShot(M, 'dive', true, 0.05); }
    sfx('dive');
  } else if (e.e === 'pick') {
    FX.pickBy = e.i;                                                  // (his dive_catch is already timed to the ball)
    burst(G.ball.tx, G.ball.ty, reduce ? 20 : 90, AMBER); flash();
  } else if (e.e === 'swat') {
    FX.userCatch = null;
    // the ball is knocked down from where his hands met it (art round 4: the arm alone reads small at this size)
    if (V.loose) { V.loose.vx *= -0.35; V.loose.vy *= -0.35; V.loose.vh = -4.5; V.loose.h = Math.max(V.loose.h, 1.4); V.loose.spin = 18; }
    burst(G.ball.tx, G.ball.ty, 18, 0xffffff);
  } else if (e.e === 'defMiss') { FX.userCatch = null; if (e.inRange) say('Just missed it', 0.8); }
}
// the sim's own events on a RIVALS drive read from your side (their score is bad news, their pick is good); returns true when handled
function fullSimEvent(e) {
  if (e.e === 'snap') { FX.pickBy = null; FX.userCatch = null; }
  if (e.e === 'int') { FX.pickBy = e.user ? e.i : nearestTo(G.def, G.ball.tx, G.ball.ty); if (!e.user) { const n = clipOf(defM[FX.pickBy], ['int_catch']); if (n) oneShot(defM[FX.pickBy], n, true, 0.06, 1, 0.3); } }
  if (e.e === 'pbu' && !e.user) { const di = nearestTo(G.def, G.ball.tx, G.ball.ty), M = defM[di], n = clipOf(M, ['swat']); if (n && M.model && !(G.def[di].dive > 0)) oneShot(M, n, false, 0.06, 1, 0.3); }
  if (e.side !== 'riv') return false;
  if (e.e === 'snap') {
    snapCall(); V.lastInc = null; V.lastCatch = null;
    const n = clipOf(offM[0], ['qb_dropback']);
    if (n) { // art round 4: the root goes back by root_curve; play it so the clip's steps cover the sim's own drop (los-5 -> los-7, ~0.6 s),
      // and hand back to his locomotion where that distance is reached (the rest of the clip backs up further than the sim does)
      const rc = (MODEL.timing.qb_dropback || {}).root_curve, want = 2 / (PSCALE * YD); let T = 0.5;
      if (rc && rc.length) { const f = rc.findIndex((v) => v >= want); T = (f > 0 ? f : rc.length - 1) / 30; }
      oneShot(offM[0], n, false, 0.1, Math.max(0.7, Math.min(1.6, T / 0.6))); if (offM[0].model.one) offM[0].model.one.dur = T;
    }
    if (DG.armed) { DG.armed = false; Object.assign(DG, { on: true, stage: 'steer', t: 0, hold: false }); }
    return true;
  }
  if (e.e === 'catch') {
    const M = offM[e.i], md = M && M.model; V.lastCatch = e.i;
    if (md && md.sockH) { md.hold = 'hands'; if (md.one) md.queue.push('tuck'); else oneShot(M, 'tuck'); } else if (!e.dive) oneShot(M, 'catch');
    sfx('catch'); if (e.dive) burst(G.ball.x, G.ball.y, 26, 0xcfd8e3); return true;
  }
  if (e.e === 'int') { sfx('bigcheer'); swellCrowd(2.2, 1.5); V.lastInc = 'int'; return true; }
  if (e.e === 'drop') { V.lastInc = e.e; looseBall(e); sfx('cheer'); return true; }
  if (e.e === 'scramble') { say('QB keeps it!', 0.9); return true; }
  if (e.e === 'dead') {
    sfx('whistle'); const good = e.kind === 'int' || e.kind === 'sack' || (e.kind === 'inc' && V.lastInc === 'pbu');
    // the painted numbers count toward the right goal line, so on their (mirrored) drive a spot is said as yards to go
    const togo = e.kind === 'tackle' || e.kind === 'out' ? Math.max(0, Math.round(S.GOAL - G.result.spot)) : null;
    say(e.kind === 'int' && !/Picked/.test(e.text) ? 'Intercepted! Your ball.' : togo != null ? (e.kind === 'out' ? 'Out of bounds. ' : 'Stopped. ') + (togo ? togo + ' to go.' : 'At the goal line.') : e.text, 1.6, good ? 'big' : '');
    if (good) { sfx('bigcheer'); swellCrowd(2, 1.5); }
    if (e.kind === 'tackle' || e.kind === 'out') {
      sfx('down'); const c = offM[G.ball.carrier]; if (c && c.model && !c.model.one) oneShot(c, 'tagged', true);
      if (e.kind === 'tackle') { const cc = G.off[G.ball.carrier], di = nearestTo(G.def, cc.x, cc.y), n = clipOf(defM[di], TAG_CLIP); if (n && defM[di].model && !defM[di].model.one) oneShot(defM[di], n, false, 0.08, 1, n === TAG_CLIP[0] ? 0.2 : 0); }   // the touch has happened: his reach, from just before its contact
    }
    V.firstNow = e.gain > 0 && !!G.result && G.result.spot >= G.line; reactDead(e); return true;
  }
  if (e.e === 'first') { say('Rivals first down', 1.2, 'bad'); return true; }
  if (e.e === 'td') { reactTD(); say('RIVALS SCORE', 1.2, 'bad'); sfx('aah'); return true; }        // a plain 1.2 s beat, no push-in
  if (e.e === 'convert') { say('Rivals go for ' + e.pts, 1.2); return true; }
  if (e.e === 'conv') {
    say(e.ok ? 'Rivals convert, +' + e.pts : 'Convert stopped!', 1.6, e.ok ? 'bad' : 'big'); if (!e.ok) { sfx('bigcheer'); swellCrowd(1.8, 1.5); }
    offM.forEach((M) => emote(M, e.ok ? pickOf(['celebrate', 'clap', 'celebrate_point']) : pickOf(['dejected', 'armswipe']), null));
    defM.forEach((M) => emote(M, e.ok ? 'dejected' : pickOf(['clap', 'celebrate_flex', 'wave_off']), null)); return true;
  }
  return false;
}

// ---------- How to play defense: the first RIVALS drive shows a ghost finger once (steer, then flick), skippable, remembered ----------
const DG = { on: false, armed: false, stage: '', t: 0, hold: false };
function defGuideEnd() { DG.on = false; DG.hold = false; store.set(DEFHELP_KEY, '1'); $('#guide').hidden = true; ghostHide(); lastUi = ''; }
function defGuideHold(dt) {
  if (!DG.on || !F || F.poss !== 'riv') return false;
  DG.t += dt;
  if (DG.stage === 'steer') {
    if (G.phase !== 'live') { DG.hold = false; return false; }
    if (G.passT < 0.25 || F.user < 0) { DG.hold = false; return false; }           // just after their snap: hold here
    if (FX.dptr || V.keys.size) { DG.stage = 'flick'; DG.hold = false; DG.t = 0; $('#guide').hidden = true; ghostHide(); return false; }
    DG.hold = true;
    guideCaption(coarse ? 'You have the amber ring. Drag anywhere to steer him.' : 'You have the amber ring. Arrows or WASD (or hold the mouse) to steer him.');
    const d = G.def[F.user], s0 = toScreen(d.x, d.y, 0), k = DG.t % 1.8, m = ease((k - 0.3) / 0.9), sx = MIR.on ? 1 : -1;   // round 6: either end
    ghostAt(s0.x + sx * (20 - 80 * m), s0.y + 46 + 8 * m, k > 0.25 && k < 1.5);
    return true;
  }
  if (DG.stage === 'flick') {
    if (G.phase === 'live' && G.ball.state === 'air') {
      DG.hold = false; guideCaption(coarse ? 'Ball in the air: flick to dive at it. Time it right for a pick.' : 'Ball in the air: Space (or flick) to dive at it. Time it right for a pick.');
      const d = G.def[F.user], s0 = toScreen(d.x, d.y, 0), k = DG.t % 0.9, sx = MIR.on ? 1 : -1; ghostAt(s0.x + sx * (40 - 70 * ease(k / 0.25)), s0.y + 50 - 40 * ease(k / 0.25), k < 0.3);
      DG.seen = true; return false;
    }
    if (DG.seen && G.ball.state !== 'air') defGuideEnd();
    else if (G.phase !== 'live' && DG.t > 0.1 && !DG.seen) { $('#guide').hidden = true; ghostHide(); }
    return false;
  }
  return false;
}

$('#snd').addEventListener('click', (e) => { unlock(); setMuted(!muted); e.currentTarget.blur(); });
$('#camb').addEventListener('click', (e) => { setCam(CAM === 'low' ? 'high' : 'low'); e.currentTarget.blur(); });
setCam(CAM, false);
setMuted(muted);
for (const el of document.querySelectorAll('.btn, .card, .chip')) el.addEventListener('pointerdown', () => { unlock(); sfx('tap'); });
addEventListener('pointerdown', unlock, { capture: true }); addEventListener('keydown', unlock, { capture: true });
// ---------- lead gen (STEP 3): sponsor line, friend's challenge, share buttons. Nothing typed, nothing stored. ----------
const evt = (name, extra) => { try { window.dispatchEvent(new CustomEvent('eu:event', { detail: { name, ...extra } })); } catch (e) {} };
sponsorElement().then((el) => $('#sp-start').append(el)).catch(() => {});
sponsorElement().then((el) => $('#sp-end').append(el.cloneNode(true))).catch(() => {});
{ const beat = readChallenge(); if (beat != null) { const b = $('#beat'); b.textContent = 'Your friend scored ' + beat + '. Beat it.'; b.hidden = false; } }
let toastT = 0;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600); }
// the full game shares its result (round 4): "I beat the Rivals 21-14 on Ends United 7v7. Your turn."
const fullRes = () => (V.result && V.result.full ? { res: V.result.res, eu: V.result.eu, riv: V.result.riv } : null);
$('#to-parent').addEventListener('click', async () => {
  if (!G) return; const fr = fullRes(); const r = await shareToParent(fr ? { score: fr.eu, won: fr.res === 'won', result: fr } : { score: G.score.eu, won: G.score.eu > G.score.riv });
  if (r === 'copied') toast('Copied. Paste it in a text to your parent.'); else if (r === 'failed') toast('Could not share from this browser.');
});
$('#challenge').addEventListener('click', async () => {
  if (!G) return; const fr = fullRes(); const r = await shareChallenge(fr ? { score: fr.eu, mode: 'full', result: fr } : { score: G.score.eu, mode: G.mode });
  if (r === 'downloaded') toast('Score card saved. Challenge text copied.'); else if (r === 'copied') toast('Challenge copied. Send it to a friend.'); else if (r === 'failed') toast('Could not share from this browser.');
});
// ---------- how to play (device-aware). Opens once by itself on the first visit; the ? pauses the game. ----------
const HELP_KEY = 'eu7v7-help-seen';
const HELP = coarse ? {
  pick: 'Tap a play card (or draw your own). Its routes show on the field.',
  snap: 'Touch the QB to snap the ball.',
  throw: 'Finger on the QB, pull back, let go. The meter shows the power, the arc where it lands. Drill: throw before the amber ring runs out. Full game: beat the rusher, or drag off the QB to run.',
  air: 'Flick the screen to make your receiver dive for it.',
  run: 'He runs on his own; thumb anywhere to steer. Flick to juke, quick tap to spin. Near the goal line, flick toward it to dive in.',
  dpick: 'When they have the ball, tap a card: Stay deep, Man up or Rush. They snap a beat later.',
  dsteer: 'You have the defender with the amber ring. Drag anywhere to steer him.',
  ddive: 'Flick to dive at the ball. Time it right for a pick, close for a swat.',
  dtouch: 'After the catch, run your man into the runner. One touch and he\'s down.'
} : {
  pick: 'Click a play card or press 1, 2 or 3 (4 draws your own). Its routes show on the field.',
  snap: 'Click the QB (or press Space or Enter) to snap.',
  throw: 'Click the QB, drag back, release. The meter shows the power, the arc where it lands. Drill: throw before the amber ring runs out. Full game: beat the rusher, or arrows/WASD to run.',
  air: 'Press Space (or flick the mouse) to make your receiver dive for it.',
  run: 'He runs on his own; arrows or WASD (or hold the mouse) to steer. Space to juke, Shift to spin. Near the goal line, juke toward it to dive in.',
  dpick: 'When they have the ball, click a card or press 1, 2 or 3: Stay deep, Man up or Rush. They snap a beat later.',
  dsteer: 'You have the defender with the amber ring. Arrows or WASD (or hold the mouse) to steer him.',
  ddive: 'Space (or flick the mouse) to dive at the ball. Time it right for a pick, close for a swat.',
  dtouch: 'After the catch, run your man into the runner. One touch and he\'s down.'
};
for (const el of document.querySelectorAll('[data-t]')) el.textContent = HELP[el.dataset.t];
let paused = false, helpFrom = null;
function helpTab(t) {
  const d = t === 'd'; $('#steps-o').hidden = d; $('#steps-d').hidden = !d;
  $('#ht-o').setAttribute('aria-selected', String(!d)); $('#ht-d').setAttribute('aria-selected', String(d));
}
$('#ht-o').addEventListener('click', (e) => { e.currentTarget.blur(); helpTab('o'); });
$('#ht-d').addEventListener('click', (e) => { e.currentTarget.blur(); helpTab('d'); });
function openHelp(from) {
  // round 5: opens on Defense when the Rivals have the ball in the full game, else on Offense; the full live tutorial is
  // always one tap away at the top (from a full game too: the game is set aside and comes back after it)
  helpFrom = from; $('#help').hidden = false; plStart.hidden = true; helpTab(F && F.poss === 'riv' ? 'd' : 'o');
  if (G && !V.over) { paused = true; V.ptr = null; V.sptr = null; V.aim = null; V.keys.clear(); S.qbStick(G, null); if (F) { FX.dptr = null; FG.defStick(F, null); } if (!F || F.poss === 'eu') S.stick(G, null); }
  setTimeout(() => $('#help-ok').focus({ preventScroll: true }), 50);
}
function closeHelp() {
  store.set(HELP_KEY, '1'); $('#help').hidden = true;
  if (helpFrom === 'pause' && F && !V.over) { pausePl.hidden = false; return; }   // back to the pause plate, still paused
  paused = false; acc = 0; lastUi = '';
  if (!G || helpFrom === 'start' || helpFrom === 'auto') { if (!G) plStart.hidden = false; }
}
// ---------- the LIVE How to play demo: a scripted drive (demo.js) on the real field, players and camera ----------
// It freezes at each step (slow-mo into the freeze), dims, shows a caption and a ghost finger (a cursor on desk) doing the
// gesture; then the play goes on. Skip, Replay, "Got it, let me play", "Show the steps" (the static screen).
const DSPEED = +qs.get('demospeed') || 1;
const DCAP = {
  pick: ['1', HELP.pick], snap: ['2', HELP.snap], throw: ['3', HELP.throw], air: ['4', HELP.air],
  run: ['5', coarse ? 'After the catch he runs on his own. Thumb anywhere to steer.' : 'After the catch he runs on his own. Arrows or WASD (or hold the mouse) to steer.'],
  juke: ['5', coarse ? 'Flick to juke past him, quick tap to spin. Near the goal line, flick toward it to dive in.' : 'Space to juke past him, Shift to spin. Near the goal line, juke toward it to dive in.'],
  spin: ['5', coarse ? 'Quick tap to spin out of a tag.' : 'Shift to spin out of a tag.'],
  rules: ['✓', 'Touchdown! 3 downs to make the line, one touch and you\'re down, TD 6, then go for 1 or 2.']
};
const DM = { on: false, plan: null, tick: 0, ai: 0, ci: 0, freeze: null, saved: null, from: null, thumb: null, hold: false, shown: [], tdSeen: false, done: false };
const ghost = $('#ghost'), trail = [...document.querySelectorAll('#ghost-trail i')];
ghost.classList.toggle('cursor', !coarse);
const gp = { x: 0, y: 0, down: false, hist: [] };
function ghostAt(x, y, down) {
  gp.x = x; gp.y = y; gp.down = down; ghost.hidden = false;
  ghost.style.transform = `translate(${x}px, ${y}px)`; ghost.classList.toggle('down', !!down);
  gp.hist.unshift({ x, y }); gp.hist.length = Math.min(gp.hist.length, 18);
  trail.forEach((t, i) => { const h = gp.hist[(i + 1) * 3]; if (h && down) { t.style.opacity = String(0.45 - i * 0.08); t.style.transform = `translate(${h.x}px, ${h.y}px)`; } else t.style.opacity = '0'; });
}
function ghostHide() { ghost.hidden = true; trail.forEach((t) => { t.style.opacity = '0'; }); gp.hist.length = 0; }
const ease = (u) => (u < 0 ? 0 : u > 1 ? 1 : u * u * (3 - 2 * u));
const lerp = (a, b, u) => a + (b - a) * u;
function elCenter(el) { const r = el.getBoundingClientRect(), c = cv.getBoundingClientRect(); return { x: r.left + r.width / 2 - c.left, y: r.top + r.height / 2 - c.top }; }
// what each gesture does over its freeze (u = 0..1 of the freeze)
function gesture(f, u, sec) {
  const g = f.cue.gesture;
  if (g.type === 'tap') {
    const tg = elCenter(cardEls[g.i]);
    const from = f.from || (f.from = { x: tg.x + 90, y: tg.y + 60 });
    const m = ease(sec / 0.55); ghostAt(lerp(from.x, tg.x, m), lerp(from.y, tg.y, m), sec > 0.65 && sec < 0.95);
    if (sec > 0.7 && !f.done) { f.done = true; cardEls[g.i].classList.add('tapped'); }
  } else if (g.type === 'qb') {                        // touch the QB = snap; the finger stays on him
    const tg = qbScreen(), from = f.from || (f.from = { x: tg.x + 110, y: tg.y + 70 });
    const m = ease(sec / 0.6); ghostAt(lerp(from.x, tg.x, m), lerp(from.y, tg.y, m), sec > 0.7);
    if (sec > 0.75 && !f.done) { f.done = true; V.nudge = 0.35; }
    if (sec > 0.75) DM.hold = true;
  } else if (g.type === 'drag') {
    if (!f.p0) {
      f.p0 = qbScreen(); const f0 = toField(f.p0.x, f.p0.y), q = G.off[0];
      f.p1 = f0 ? pullEnd(f.p0, f0, g.x - q.x, g.y - q.y) : { x: f.p0.x - 120, y: f.p0.y };
    }
    DM.hold = false;
    if (sec < 0.4) ghostAt(f.p0.x, f.p0.y, true);
    else {
      const m = ease((sec - 0.5) / 1.2), x = lerp(f.p0.x, f.p1.x, m), y = lerp(f.p0.y, f.p1.y, m); ghostAt(x, y, true);
      const a = landingFromDrag({ x: f.p0.x, y: f.p0.y, f: toField(f.p0.x, f.p0.y) }, { x, y, f: toField(x, y) });
      V.aim = a && a.px > 12 ? a : null;
    }
  } else if (g.type === 'flick') {
    let base;
    if (f.cue.key === 'air') { const b = G.ball; base = toScreen(b.x, b.y, b.h); base = { x: base.x + 40, y: base.y + 70 }; }
    else base = DM.thumb ? { x: gp.x, y: gp.y } : { x: W * 0.4, y: H * 0.72 };
    const dir = f.cue.key === 'air' ? { x: 0.6, y: -1 } : { x: g.dx, y: g.dy }, L = Math.hypot(dir.x, dir.y) || 1;
    if (sec < 0.45) ghostAt(base.x, base.y, sec > 0.3);
    else { const m = ease((sec - 0.45) / 0.18); ghostAt(base.x + dir.x / L * 70 * m, base.y + dir.y / L * 70 * m, m < 1); }
  } else if (g.type === 'thumb') {
    const o = f.o || (f.o = { x: W * 0.4, y: H * 0.72 });
    const m = ease((sec - 0.3) / 0.6); ghostAt(o.x + 46 * m, o.y - 10 * m, sec > 0.25);
    DM.thumb = { x: o.x, y: o.y };
  } else ghostHide();
}
function demoCaption(key) {
  const c = DCAP[key] || ['', '']; $('#cap-n').textContent = c[0]; $('#cap-t').textContent = c[1]; $('#cap').hidden = false;
  DM.shown.push(key);
}
function startDemo(from) {
  unlock();
  if (F && from !== 'game') leaveFull();                         // round 4: the demo is the drill, drawn unmirrored in the drill's kits
  if (!DM.plan) DM.plan = window.EUDemo.plan(S);
  if (!DM.plan.ok) { openHelp(from); return; }             // the plan can't fail on the locked seed; static screen as a net
  if (from === 'game' && G && !V.over && !DM.saved) {
    DM.saved = { G, cam: { ...cam } };
    if (F) {                                                     // round 5: "Watch full tutorial" from a full game
      DM.saved.F = F; DM.saved.mir = MIR.on; F = null; FX.dptr = null; DG.on = false; $('#guide').hidden = true;
      setMirror(false); dcards.hidden = true; youtag.hidden = true; fgPlate.hidden = true; pausePl.hidden = true;
      hud.classList.remove('full', 'poss-eu', 'poss-riv'); $('#riv-l').textContent = 'RIV';
    }
  }
  Object.assign(DM, { on: true, from, tick: 0, ai: 0, ci: 0, freeze: null, thumb: null, hold: false, shown: [], tdSeen: false, done: false });
  const o = DM.plan.opt; G = S.create({ mode: 'two', seed: o.seed }); S.place(G, o.los); drawMineCard();
  V.over = false; V.parts = []; V.aim = null; V.ptr = null; V.sptr = null; paused = false; acc = 0; resetAnims();
  for (const el of [plStart, plEnd, plConv, $('#help'), $('#demo-end'), $('#splash')]) el.hidden = true;
  hud.hidden = false; $('#helpb').hidden = true; $('#demo').hidden = false; $('#cap').hidden = true; ghostHide();
  Object.assign(cam, camTarget());
}
function endDemo(then) {
  DM.on = false; store.set(HELP_KEY, '1'); $('#demo').hidden = true; $('.top').classList.remove('demo-hide'); ghostHide(); V.aim = null; banner.hidden = true;
  cardEls.forEach((c) => c.classList.remove('tapped')); DM.hold = false;
  if (DM.saved) {
    const sv = DM.saved; G = sv.G; Object.assign(cam, sv.cam); DM.saved = null;
    if (sv.F) {                                                  // round 5: back into the full game where it was; the defense walk-through shows again on their next ball
      F = sv.F; setMirror(sv.mir); hud.classList.add('full'); $('#riv-l').textContent = 'RIVALS';
      if (F.poss === 'riv' && G.phase === 'call') Object.assign(DG, { on: true, stage: 'steer', t: 0, hold: false }); else DG.armed = true;
    }
    kitAll(); drawMineCard(); resetAnims(); hud.hidden = false; $('#helpb').hidden = false; lastUi = ''; acc = 0; if (then === 'steps') openHelp('game'); return;
  }
  G = null; hud.hidden = true; cards.hidden = true; qbtag.hidden = true; power.hidden = true; hint.hidden = true;
  if (then === 'play') start('two'); else if (then === 'steps') openHelp('start'); else plStart.hidden = false;
}
function demoUpdate(dt) {
  const P = DM.plan, f = DM.freeze;
  if (f) {
    f.sec += dt * DSPEED; const u = f.sec / f.dur; gesture(f, u, f.sec);
    if (f.sec >= f.dur) {
      DM.freeze = null; $('#dim').classList.remove('on'); V.aim = null;
      cardEls.forEach((c) => c.classList.remove('tapped'));
      if (f.cue.key === 'rules') { DM.done = true; ghostHide(); $('#demo-end').hidden = false; setTimeout(() => $('#d-play').focus({ preventScroll: true }), 50); return; }
      if (f.cue.gesture.type !== 'thumb') { if (!DM.thumb) ghostHide(); }
      setTimeout(() => { if (!DM.freeze) $('#cap').hidden = true; }, 700 / DSPEED);
    }
    return;
  }
  if (DM.done) return;
  const next = P.cues[DM.ci];
  // slow-mo into the next freeze
  let scale = G.slowT > 0 ? 0.35 : 1;
  const b = G.ball; if (G.phase === 'live' && ((b.state === 'carried' && G.off[b.carrier].x > S.GOAL - 2.5))) scale = Math.min(scale, 0.4);
  if (next) { const rem = (next.tick - DM.tick) * S.DT; scale *= Math.max(0.12, Math.min(1, rem / 0.18)); }
  acc = Math.min(acc + dt * scale * DSPEED, 0.25);
  while (acc >= S.DT) {
    const c = P.cues[DM.ci];
    if (c && c.tick === DM.tick) {
      DM.ci++; const dur = { tap: 1.5, qb: 1.7, drag: 2.6, flick: 1.4, thumb: 1.5, none: 2.4 }[c.gesture.type] || 1.5;
      DM.freeze = { cue: c, sec: 0, dur }; $('#dim').classList.add('on'); demoCaption(c.key); acc = 0; return;
    }
    while (DM.ai < P.actions.length && P.actions[DM.ai].tick === DM.tick) {
      const a = P.actions[DM.ai++];
      if (a.a === 'spin') S.spin(G);
      else if (a.a === 'pick') S.pick(G, a.i); else if (a.a === 'hike') S.hike(G); else if (a.a === 'throw') S.throwTo(G, a.x, a.y);
      else if (a.a === 'dive') S.dive(G); else if (a.a === 'stick') S.stick(G, a.dx, a.dy); else if (a.a === 'juke') S.juke(G, a.dx, a.dy);
    }
    const evs = S.tick(G); DM.tick++; acc -= S.DT;
    if (evs.some((e) => e.e === 'td')) DM.tdSeen = true;
    onEvents(evs.filter((e) => e.e !== 'over'));
    if (DM.tick >= P.endTick && DM.ci >= P.cues.length) { DM.done = true; break; }
  }
  // after the snap the finger stays on the QB (he drops back under it) until the pull
  if (DM.hold && G.phase === 'live' && G.ball.state === 'held' && !DM.freeze) { const q = qbScreen(); ghostAt(q.x, q.y, true); }
  else if (DM.hold && G.ball.state !== 'held') { DM.hold = false; ghostHide(); }
  // the ghost thumb keeps steering while he runs
  if (DM.thumb && G.ball.state === 'carried' && !DM.freeze) { const st = G.stick || { x: 1, y: 0 }; ghostAt(DM.thumb.x + st.x * 46, DM.thumb.y + st.y * 46, true); }
  else if (DM.thumb && G.phase !== 'live') { DM.thumb = null; ghostHide(); }
  if (G.ball.state !== 'held') V.aim = V.aim && DM.freeze ? V.aim : null;
  ui();
}
$('#d-skip').addEventListener('click', () => endDemo('skip'));
$('#d-replay').addEventListener('click', () => startDemo(DM.from === 'game' ? 'game' : DM.from));
$('#d-play').addEventListener('click', () => endDemo('play'));
$('#d-steps').addEventListener('click', () => endDemo('steps'));
$('#d-steps2').addEventListener('click', () => endDemo('steps'));

// ---------- the guided first real play: pauses at the snap and at the throw, shows the gesture once, waits ----------
const GUIDE_KEY = 'eu7v7-guided';
const GD = { on: false, stage: '', t: 0, p0: null, p1: null };
function guideStart() { if (store.get(GUIDE_KEY) === '1') return; Object.assign(GD, { on: true, stage: 'snap', t: 0 }); }
function guideEnd() { GD.on = false; store.set(GUIDE_KEY, '1'); $('#guide').hidden = true; ghostHide(); }
function guideCaption(t) { $('#g-t').textContent = t; $('#guide').hidden = false; }
// true while the guide holds the clock (input still works)
function guideHold(dt) {
  if (!GD.on || !G) return false;
  GD.t += dt;
  if (GD.stage === 'snap') {
    if (G.phase !== 'call') { GD.stage = 'wait-throw'; $('#guide').hidden = true; ghostHide(); return false; }
    if (!$('#draw').hidden) { ghostHide(); return true; }
    guideCaption(coarse ? 'Pick a play, then touch the QB to snap.' : 'Pick a play (1 2 3), then click the QB (or Space) to snap.');
    const tg = qbScreen(), k = (GD.t % 1.6); ghostAt(tg.x + 80 * (1 - ease(k / 0.6)), tg.y + 56 * (1 - ease(k / 0.6)), k > 0.7 && k < 1.0);
    return true;
  }
  if (GD.stage === 'wait-throw') {
    if (G.phase !== 'live') { guideEnd(); return false; }
    if (G.ball.state === 'held' && G.passT >= 0.9) {
      GD.stage = 'throw'; GD.t = 0; GD.p0 = qbScreen();
      // show the pull for the most open receiver
      let best = null, bs = -1e9; const q = G.off[0];
      for (let i = 1; i < G.off.length; i++) { let tf = 0.8, pr = null; for (let k = 0; k < 4; k++) { pr = S.project(G, i, tf); tf = S.flightTime(Math.hypot(pr.x - q.x, pr.y - q.y)); } let open = 1e9; for (const d of G.def) open = Math.min(open, Math.hypot(d.x - pr.x, d.y - pr.y)); const sc = (pr.y > 1 && pr.y < 35 ? 0 : -99) + Math.min(open, 6); if (sc > bs) { bs = sc; best = pr; } }
      const f0 = toField(GD.p0.x, GD.p0.y); GD.p1 = f0 ? pullEnd(GD.p0, f0, best.x - q.x, best.y - q.y) : { x: GD.p0.x - 120, y: GD.p0.y };
    } else return false;
  }
  if (GD.stage === 'throw') {
    if (G.ball.state !== 'held' || G.phase !== 'live') { guideEnd(); return false; }
    guideCaption(coarse ? 'Put your finger on the QB, pull back and let go. The meter shows the power, the ring where it lands.' : 'Click the QB, drag back and release. The meter shows the power, the ring where it lands.');
    if (V.ptr) { ghostHide(); return true; }                   // he's doing it: hold the clock until he lets go
    const q = qbScreen(), k = GD.t % 2.2, m = ease((k - 0.35) / 1.1); ghostAt(lerp(q.x, q.x + GD.p1.x - GD.p0.x, m), lerp(q.y, q.y + GD.p1.y - GD.p0.y, m), k > 0.3 && k < 1.8);
    return true;
  }
  return false;
}
$('#g-skip').addEventListener('click', () => (DG.on ? defGuideEnd() : guideEnd()));

$('#howb').addEventListener('click', () => startDemo('start'));
// round 5 (Nishan 12-16): the ? mid-game opens the quick how-to (paused) in both modes, with "Watch full tutorial" at the
// top. The full game's pause plate (Resume / Quit) is still a tap on the score bar.
$('#helpb').addEventListener('click', (e) => { e.currentTarget.blur(); if (G && !V.over && !DM.on && !paused) openHelp('game'); });
$('#help-ok').addEventListener('click', closeHelp);
$('#help-demo').addEventListener('click', () => { $('#help').hidden = true; startDemo(G && !V.over ? 'game' : 'start'); });
if (store.get(HELP_KEY) !== '1') setTimeout(() => startDemo('auto'), 400);
$('#go2').addEventListener('click', () => start('two'));
$('#go1').addEventListener('click', () => start('one'));
$('#fg2').addEventListener('click', () => startFull('two'));
$('#fg1').addEventListener('click', () => startFull('one'));
$('#again').addEventListener('click', () => (V.result && V.result.full ? startFull(V.result.mode) : start(V.mode)));
$('#splash').addEventListener('click', () => { $('#splash').hidden = true; plEnd.hidden = false; });
// change mode keeps the last result one tap away until a new game starts (no dead end back to the lead magnet)
$('#menu').addEventListener('click', () => { plEnd.hidden = true; plStart.hidden = false; $('#backres').hidden = !V.result; });

// ---------- round 6 (Nishan 12-18): your end and your career ----------
// your end: the start screen's toggle; the full game switches ends every quarter from there (mirNow, near FG)
function showSide() { $('#sideb-t').innerHTML = SIDE_R ? '&larr; ATTACK' : 'ATTACK &rarr;'; }
$('#sideb').addEventListener('click', () => { SIDE_R = !SIDE_R; store.set(SIDE_KEY, SIDE_R ? 'r' : 'l'); showSide(); });
showSide();
// career: career.js keeps the record (this phone only). CG = this game's counts, read from the sim's events (your side only).
const CR = window.EUCareer;
let CG = null;
function careerReset() { CG = { tds: 0, two: false, dive: 0, bomb: false, longTD: 0, jukes: 0, lastThrow: 0, half: null }; }
function careerEv(e) {
  if (!CG || DM.on) return;
  if (e.fg) { if (e.e === 'quarterEnd' && e.q === 2) CG.half = { eu: e.score.eu, riv: e.score.riv }; return; }
  if (F && e.side === 'riv') return;
  if (e.e === 'throw') CG.lastThrow = e.d || 0;
  else if (e.e === 'catch') { if (e.dive) CG.dive++; if (CG.lastThrow >= 40) CG.bomb = true; }
  else if (e.e === 'juke' || e.e === 'spin') CG.jukes++;
  else if (e.e === 'td') { CG.tds++; CG.longTD = Math.max(CG.longTD, Math.round(S.GOAL - G.los)); }
  else if (e.e === 'conv' && e.ok && e.pts === 2) CG.two = true;
}
const careerLoad = () => CR.parse(store.get(CR.KEY));
const rankName = (c) => CR.LADDER[CR.stepOf(c)].name;
const recText = (c) => c.w + '-' + c.l + (c.t ? '-' + c.t : '');
function careerChip() { const c = careerLoad(); $('#careerb-t').textContent = rankName(c) + (c.games ? ' \u00b7 ' + recText(c) : ''); }
careerChip();
// one finished game into the career; puts the new achievements on the end card; returns record()'s answer (or null)
function careerEnd(g) {
  const nb = $('#newach'); nb.hidden = true;
  if (!CR || !CG || DM.on) return null;
  const k = CG; CG = null;
  const out = CR.record(careerLoad(), { ...g, half: k.half, tds: k.tds, two: k.two, dive: k.dive, bomb: k.bomb, longTD: k.longTD, jukes: k.jukes, picks: g.picks || 0, swats: g.swats || 0, ot: !!g.ot });
  store.set(CR.KEY, JSON.stringify(out.c)); careerChip();
  if (out.newAch.length) { nb.textContent = '\u2605 New: ' + out.newAch.map((id) => CR.ACH.find((a) => a.id === id).name).join(' \u00b7 '); nb.hidden = false; }
  evt('career', { games: out.c.games, step: CR.LADDER[out.to].id, ach: out.newAch.length });
  return out;
}
// the promotion plate between the result splash and the end card; the Hall of Fame gets the ceremony (waits for a tap)
const promoPl = $('#promo');
function promoThen(out, then) {
  if (!out || !out.promoted || store.get('eu7v7-career-quiet') === '1') return then();   // (the quiet key: test runs only)
  const c = out.c, st = CR.LADDER[out.to], hof = st.id === 'hof', n = CR.stars(c);
  promoPl.classList.toggle('hof', hof);
  $('#pr-k').textContent = hof ? 'Career \u00b7 the top' : 'Career \u00b7 promoted';
  $('#pr-h').textContent = hof ? 'Hall of Fame' : 'Promoted';
  $('#pr-r').innerHTML = hof ? 'You\u2019re <em>in</em>. Welcome, legend.' : 'You made <em>' + st.name + '</em>';
  $('#pr-s').textContent = recText(c) + ' record \u00b7 ' + c.pts + ' points \u00b7 ' + c.td + ' TDs \u00b7 ' + n + ' of ' + CR.ACH.length + ' \u2605';
  promoPl.hidden = false; sfx(hof ? 'tdsting' : 'firstdown'); swellCrowd(hof ? 3 : 1.8, hof ? 3 : 1.5);
  if (hof) { flash(); burst(25, 18, reduce ? 60 : 260, AMBER); }
  let done = false; const go = () => { if (done) return; done = true; promoPl.hidden = true; then(); };
  $('#pr-go').onclick = go; setTimeout(() => $('#pr-go').focus({ preventScroll: true }), 30);
  if (!hof) setTimeout(go, 6000);                                    // a promotion moves on by itself; the Hall of Fame waits
}
// the career plate (the CAREER chip on the start screen)
const careerPl = $('#career');
function showCareer() {
  const c = careerLoad(), k = CR.stepOf(c), nx = CR.next(c), n = CR.stars(c);
  careerPl.classList.toggle('hof', CR.LADDER[k].id === 'hof');
  $('#cr-h').textContent = CR.LADDER[k].name;
  $('#ladder').innerHTML = CR.LADDER.map((s, i) => '<li class="' + (i < k ? 'done' : i === k ? 'now' : '') + '">' + s.name + '</li>').join('');
  $('#cr-next').innerHTML = !c.games ? 'Play a game to start your career. Win games and earn \u2605 to climb to the Hall of Fame.'
    : nx ? 'Next: <b>' + nx.name + '</b>. ' + [nx.w ? nx.w + ' more ' + (nx.w === 1 ? 'win' : 'wins') : '', nx.a ? nx.a + ' more \u2605' : ''].filter(Boolean).join(' and ') + '.'
    : 'You made the Hall of Fame. Keep the record going.';
  const cell = (dt, dd) => '<div><dt>' + dt + '</dt><dd>' + dd + '</dd></div>';
  $('#crstats').innerHTML = cell('Record', recText(c)) + cell('Games', c.games) + cell('Points', c.pts) + cell('TDs', c.td)
    + cell('Longest TD', c.longTD ? c.longTD + ' yd' : '\u2013') + cell('Picks', c.picks) + cell('Best streak', c.bestStreak) + cell('Achievements', n + '/' + CR.ACH.length);
  $('#achs').innerHTML = CR.ACH.map((a) => '<div class="ach' + (c.ach[a.id] ? ' got' : '') + '"><b>' + a.name + '</b><span>' + a.d + '</span></div>').join('');
  plStart.hidden = true; careerPl.hidden = false; careerPl.scrollTop = 0; document.documentElement.classList.add('careeron'); setTimeout(() => $('#cr-back').focus({ preventScroll: true }), 30);
}
$('#careerb').addEventListener('click', showCareer);
$('#cr-back').addEventListener('click', () => { careerPl.hidden = true; plStart.hidden = false; document.documentElement.classList.remove('careeron'); });
$('#backres').addEventListener('click', () => { plStart.hidden = true; plEnd.hidden = false; $('#to-parent').focus({ preventScroll: true }); });
$('#c1').addEventListener('click', () => G && S.chooseConvert(G, 1));
// ---------- Make your own play: tap a receiver, drag his route (up to 2 cuts, snapped to clean 45 deg legs, capped), save to My 1/2/3 ----------
const DR = { routes: {}, sel: null, slot: 0, raw: null, ptr: null, los: 8, s: 1, ox: 0, oy: 0 };
const CAP = 32, DRAW_POS = ['X', 'SL', 'C', 'SR', 'Z', 'RB'];
const drawCv = $('#draw-c');
function openDraw(slot) {
  if (!G || V.over || DM.on || G.phase !== 'call') return;
  paused = true; V.ptr = null; V.aim = null;
  const empty = G.mine.findIndex((m) => !m), k = slot != null ? slot : (empty >= 0 ? empty : (G.play >= 3 ? G.play - 3 : 0));
  DR.slot = k; DR.sel = null; loadSlot(k); $('#draw').hidden = false; document.body.classList.add('drawing'); drawSlots(); sizeDraw(); paintDraw();
  setTimeout(() => $('#draw-run').focus({ preventScroll: true }), 50);
}
function closeDraw() { $('#draw').hidden = true; document.body.classList.remove('drawing'); paused = false; }
function loadSlot(k) { const pl = G.mine[k]; DR.routes = {}; if (pl) for (const pos of Object.keys(pl.drawn || {})) DR.routes[pos] = pl.routes[pos].map((q) => q.slice()); }
function drawSlots() {
  document.querySelectorAll('#draw .slot').forEach((b) => { const k = +b.dataset.k; b.setAttribute('aria-pressed', String(k === DR.slot)); b.classList.toggle('saved', !!G.mine[k]); });
  $('#draw-save').textContent = 'Save to My ' + (DR.slot + 1);
}
function sizeDraw() {
  const r = drawCv.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
  drawCv.width = Math.round(r.width * dpr); drawCv.height = Math.round(r.height * dpr);
  // the full 36 yd width, 8 yd behind the line and 30 to 44 past it (as much as the board's shape allows)
  DR.s = Math.min(r.width / 38, r.height / 36); DR.len = Math.min(52, r.width / DR.s); DR.ox = (r.width - DR.s * DR.len) / 2; DR.oy = (r.height - DR.s * 36) / 2; DR.dpr = dpr;
}
const dfx = (x) => DR.ox + (x - (DR.los - 8)) * DR.s, dfy = (y) => DR.oy + y * DR.s;
const dtf = (px, py) => ({ x: (px - DR.ox) / DR.s + DR.los - 8, y: (py - DR.oy) / DR.s });
function legsToPts(p, legs) { const pts = [{ x: p.x, y: p.y }]; let x = p.x, y = p.y; for (const [dx, dy] of legs) { x += dx; y += dy; pts.push({ x, y }); } return pts; }
function paintDraw() {
  const g = drawCv.getContext('2d'), s = DR.s, off = S.formation(DR.los); g.setTransform(DR.dpr, 0, 0, DR.dpr, 0, 0);
  g.clearRect(0, 0, drawCv.width, drawCv.height);
  g.fillStyle = '#1d4a2b'; g.fillRect(dfx(DR.los - 8), dfy(0), DR.len * s, 36 * s);
  g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 1;
  for (let x = Math.ceil((DR.los - 8) / 5) * 5; x <= DR.los - 8 + DR.len; x += 5) { g.beginPath(); g.moveTo(dfx(x), dfy(0)); g.lineTo(dfx(x), dfy(36)); g.stroke(); }
  g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 2; g.beginPath(); g.moveTo(dfx(DR.los), dfy(0)); g.lineTo(dfx(DR.los), dfy(36)); g.stroke();
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const p of off) {
    const legs = DR.ptr && DR.ptr.pos === p.pos ? DR.ptr.legs : DR.routes[p.pos]; if (!legs || !legs.length) continue;
    const pts = legsToPts(p, legs); g.strokeStyle = '#f2a531'; g.lineWidth = Math.max(3, s * 0.55); g.beginPath(); g.moveTo(dfx(pts[0].x), dfy(pts[0].y)); for (const q of pts.slice(1)) g.lineTo(dfx(q.x), dfy(q.y)); g.stroke();
    // arrow head on the last leg: he keeps going that way
    const a = pts[pts.length - 2], b = pts[pts.length - 1], an = Math.atan2(dfy(b.y) - dfy(a.y), dfx(b.x) - dfx(a.x)), L = s * 1.6;
    g.beginPath(); g.moveTo(dfx(b.x), dfy(b.y)); g.lineTo(dfx(b.x) - L * Math.cos(an - 0.5), dfy(b.y) - L * Math.sin(an - 0.5)); g.moveTo(dfx(b.x), dfy(b.y)); g.lineTo(dfx(b.x) - L * Math.cos(an + 0.5), dfy(b.y) - L * Math.sin(an + 0.5)); g.stroke();
  }
  if (DR.ptr && DR.ptr.raw.length > 1) { g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 2; g.beginPath(); g.moveTo(dfx(DR.ptr.raw[0].x), dfy(DR.ptr.raw[0].y)); for (const q of DR.ptr.raw) g.lineTo(dfx(q.x), dfy(q.y)); g.stroke(); }
  for (const p of off) {
    const sel = DR.sel === p.pos, r = Math.max(7, s * 0.95);
    if (sel) { g.strokeStyle = '#f2a531'; g.lineWidth = 3; g.beginPath(); g.arc(dfx(p.x), dfy(p.y), r + 5, 0, Math.PI * 2); g.stroke(); }
    g.fillStyle = p.pos === 'QB' ? '#f2a531' : (DR.routes[p.pos] ? '#ffffff' : '#cfd5dc'); g.beginPath(); g.arc(dfx(p.x), dfy(p.y), r, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#121314'; g.font = `800 ${Math.round(r * 1.05)}px Arial`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(p.pos === 'QB' ? 'QB' : String(p.num), dfx(p.x), dfy(p.y) + 1);
  }
  const n = Object.keys(DR.routes).length;
  $('#draw-tip').textContent = DR.sel ? 'Drag from ' + DR.sel + ' to draw his route. Up to 4 cuts.' : (n ? n + (n === 1 ? ' route' : ' routes') + ' drawn. Tap another receiver, or run it.' : 'Tap a receiver, then drag his route. Up to 4 cuts.');
}
// a finger path -> clean legs: fewest straight legs (max 5, so 4 cuts), each turned to the nearest 45 deg and whole yards, capped
function rdp(pts, eps) {
  if (pts.length < 3) return pts.slice();
  const a = pts[0], b = pts[pts.length - 1], dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1e-6;
  let k = 0, dm = 0; for (let i = 1; i < pts.length - 1; i++) { const d = Math.abs((pts[i].x - a.x) * dy - (pts[i].y - a.y) * dx) / L; if (d > dm) { dm = d; k = i; } }
  if (dm <= eps) return [a, b];
  const l = rdp(pts.slice(0, k + 1), eps), r = rdp(pts.slice(k), eps); return l.slice(0, -1).concat(r);
}
function snapLegs(raw) {
  if (raw.length < 2) return [];
  let eps = 1.0, poly = rdp(raw, eps); while (poly.length > 6 && eps < 40) { eps *= 1.4; poly = rdp(raw, eps); }
  let legs = [];
  for (let i = 1; i < poly.length; i++) {
    const dx = poly[i].x - poly[i - 1].x, dy = poly[i].y - poly[i - 1].y, L = Math.round(Math.hypot(dx, dy)); if (L < 2) continue;
    const an = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), ex = Math.cos(an), ey = Math.sin(an), diag = Math.abs(ex) > 0.1 && Math.abs(ey) > 0.1;
    const leg = diag ? [Math.sign(ex) * Math.round(L * 0.7071), Math.sign(ey) * Math.round(L * 0.7071)] : [Math.round(ex * L), Math.round(ey * L)];
    const pv = legs[legs.length - 1];
    if (pv && Math.sign(pv[0]) === Math.sign(leg[0]) && Math.sign(pv[1]) === Math.sign(leg[1]) && Math.abs(pv[0] * leg[1] - pv[1] * leg[0]) < 1e-6) { pv[0] += leg[0]; pv[1] += leg[1]; } else legs.push(leg);
  }
  legs = legs.slice(0, 5);
  let tot = 0; const out = [];
  for (const [dx, dy] of legs) { const L = Math.hypot(dx, dy); if (tot + L <= CAP) { out.push([dx, dy]); tot += L; continue; } const k = (CAP - tot) / L; if (k * L >= 2) out.push([Math.round(dx * k), Math.round(dy * k)]); break; }
  return out;
}
function clampLegs(p, legs) {  // keep the route inside the field (the sim clamps too; this keeps the drawing honest)
  let x = p.x, y = p.y; return legs.map(([dx, dy]) => { const nx = Math.max(-4, Math.min(S.BACK - 2, x + dx)), ny = Math.max(1, Math.min(35, y + dy)); const r = [Math.round(nx - x), Math.round(ny - y)]; x += r[0]; y += r[1]; return r; }).filter(([a, b]) => a || b);
}
drawCv.addEventListener('pointerdown', (e) => {
  const r = drawCv.getBoundingClientRect(), f = dtf(e.clientX - r.left, e.clientY - r.top), off = S.formation(DR.los);
  let hit = null, hd = 2.6; for (const p of off) { if (p.pos === 'QB') continue; const d = Math.hypot(p.x - f.x, p.y - f.y); if (d < hd) { hd = d; hit = p; } }
  if (hit) DR.sel = hit.pos;
  if (!DR.sel) { paintDraw(); return; }
  const p = off.find((o) => o.pos === DR.sel);
  try { drawCv.setPointerCapture(e.pointerId); } catch (err) {}
  DR.ptr = { id: e.pointerId, pos: DR.sel, p, raw: [{ x: p.x, y: p.y }], legs: DR.routes[DR.sel] || [], moved: false };
  paintDraw(); e.preventDefault();
});
drawCv.addEventListener('pointermove', (e) => {
  const P = DR.ptr; if (!P || P.id !== e.pointerId) return;
  const r = drawCv.getBoundingClientRect(), f = dtf(e.clientX - r.left, e.clientY - r.top), last = P.raw[P.raw.length - 1];
  if (Math.hypot(f.x - last.x, f.y - last.y) < 0.3) return;
  P.raw.push(f); P.moved = Math.hypot(f.x - P.p.x, f.y - P.p.y) > 1.5;
  if (P.moved) P.legs = clampLegs(P.p, snapLegs(P.raw));
  paintDraw();
});
function endDrawPtr(e) {
  const P = DR.ptr; if (!P || P.id !== e.pointerId) return; DR.ptr = null;
  if (P.moved && P.legs.length) DR.routes[P.pos] = P.legs;
  paintDraw();
}
drawCv.addEventListener('pointerup', endDrawPtr); drawCv.addEventListener('pointercancel', endDrawPtr);
function draftPlay() { return { name: 'My ' + (DR.slot + 1), routes: { ...DR.routes } }; }
document.querySelectorAll('#draw .slot').forEach((b) => b.addEventListener('click', () => { DR.slot = +b.dataset.k; DR.sel = null; loadSlot(DR.slot); drawSlots(); paintDraw(); }));
$('#draw-clear').addEventListener('click', () => { DR.routes = {}; DR.sel = null; paintDraw(); });
$('#draw-back').addEventListener('click', () => closeDraw());
$('#draw-save').addEventListener('click', () => {
  if (!Object.keys(DR.routes).length) { toast('Draw at least one route first.'); return; }
  saveMine(DR.slot, draftPlay()); drawSlots(); toast('Saved to My ' + (DR.slot + 1) + '.');
});
$('#draw-run').addEventListener('click', () => {
  if (!Object.keys(DR.routes).length) { toast('Draw at least one route first.'); return; }
  saveMine(DR.slot, draftPlay()); pickPlay(3 + DR.slot); closeDraw(); lastUi = ''; toast('Saved as My ' + (DR.slot + 1) + '. It is on your play menu.');
});
addEventListener('resize', () => { if (!$('#draw').hidden) { sizeDraw(); paintDraw(); } });
$('#c2').addEventListener('click', () => G && S.chooseConvert(G, 2));

function flash() { const f = $('#flash'); f.hidden = false; f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); setTimeout(() => { f.hidden = true; }, 700); }
function say(text, sec, cls) {
  V.bannerT = sec; banner.textContent = text; banner.className = 'banner ' + (cls || ''); banner.hidden = false;
  // round 3b: TOUCHDOWN! is a small banner just under the score bar, never over the dancer in the middle of the shot
  if (/\btd\b/.test(cls || '')) Object.assign(banner.style, { top: Math.round(hudLine() + 6) + 'px', fontSize: Math.round(Math.max(22, Math.min(40, H * 0.06))) + 'px', padding: '6px 16px', borderWidth: '1px' });
  else banner.removeAttribute('style');
}

function onEvents(evs) {
  for (const e of evs) {
    (V.evlog = V.evlog || []).push(e.e + (e.kind ? ':' + e.kind : '')); if (V.evlog.length > 40) V.evlog.shift();
    careerEv(e);                                                    // round 6: this game's counts for your career
    if (F) { if (e.fg) { fullEvent(e); continue; } if (fullSimEvent(e)) continue; }   // round 4: the full game's own beats
    if (e.e === 'snap') { snapCall(); V.did.call++; V.lastInc = null; V.lastCatch = null; }
    else if (e.e === 'rush') { V.did.rush = (V.did.rush || 0) + 1; }                             // round 5: the full game's pass rush
    else if (e.e === 'scramble') { say('QB keeps it!', 0.9); V.did.rush = 9; }
    else if (e.e === 'throw') { const md = offM[0].model; if (md && md.one && md.one.name === 'throw' && md.one.wind) { md.one.wind = false; md.one.ts = 1; md.actions.throw.setEffectiveTimeScale(1); } else oneShot(offM[0], 'throw'); V.rel = { done: false, bR: 0, p0: new THREE.Vector3() }; sfx('throw'); V.did.held++; V.did.air += 0.34; }
    else if (e.e === 'dive') {
      // round 3: the layout dive (plant, flat flight, chest landing) is timed from CONTACT like the other catches: if the
      // ball is close he starts further in (the take-off is behind him), if it is far the clip runs a little slower so his
      // hands are at full stretch when it arrives. A short fade so the take-off is not lost in the blend from the run.
      const M = offM[e.i], md = M && M.model, b = G.ball;
      if (md) {
        md.catchClip = 'dive_catch'; md.diveYaw = Math.atan2(G.off[e.i].vx, G.off[e.i].vy); const n = md.actions.dive_catch ? 'dive_catch' : 'dive', c = contactOf('dive_catch'), left = Math.max(0, (b.tf || 0) - (b.t || 0));
        oneShot(M, n, true, 0.05, left > c ? Math.max(0.75, c / left) : 1, Math.max(0, Math.min(0.3, c - left)));
      }
      sfx('dive'); say('Lay out!', 0.8); V.did.air += 2;
    }
    else if (e.e === 'catch') {
      const M = offM[e.i], md = M && M.model; V.lastCatch = e.i;
      if (md && md.sockH) { md.hold = 'hands'; V.contact = contactCheck(M); if (md.one) md.queue.push('tuck'); else oneShot(M, 'tuck'); }
      else if (!e.dive) oneShot(M, 'catch'); sfx('catch'); sfx('cheer'); swellCrowd(1.4, 1); V.did.carried += 0.5; if (e.dive) burst(G.ball.x, G.ball.y, 26, AMBER); }
    else if (e.e === 'int') { sfx('int'); V.lastInc = 'int'; }
    else if (e.e === 'drop' || e.e === 'pbu' || e.e === 'inc') { V.lastInc = e.e; looseBall(e); if (e.e === 'drop') sfx('aah'); else if (e.near) sfx('ooh'); }
    else if (e.e === 'spin') { const M = offM[G.ball.carrier]; oneShot(M, M && M.model && M.model.actions.spin ? 'spin' : 'juke'); sfx('juke'); burst(G.ball.x, G.ball.y, 14, 0xffffff); V.did.carried += 2; if (e.beat) { sfx('bigcheer'); swellCrowd(1.8, 1.2); say('Spin!', 0.7); } }
    else if (e.e === 'gdive') {
      // the dive for the goal line: the same layout, ball held out in both hands (dive_catch's ball_hands), already in the air
      const M = offM[G.ball.carrier], md = M && M.model;
      if (md) md.diveYaw = Math.atan2(G.off[G.ball.carrier].vx, G.off[G.ball.carrier].vy);
      if (md && md.actions.dive_catch) { md.hold = 'hands'; oneShot(M, 'dive_catch', true, 0.05, 1.15, 0.1); } else oneShot(M, 'dive', true);
      sfx('dive');
    }
    else if (e.e === 'juke') { const M = offM[G.ball.carrier]; oneShot(M, M && M.model && M.model.actions.juke_carry ? 'juke_carry' : 'juke'); sfx('juke'); burst(G.ball.x, G.ball.y, 10, 0xffffff); V.did.carried += 2; if (e.beat) { sfx('bigcheer'); swellCrowd(1.8, 1.2); } }
    else if (e.e === 'dead') { sfx('whistle'); say(MIR.on ? e.text.replace(/ at the (\d+)\./, '. $1 to go.') : e.text, 1.6, e.kind === 'int' ? 'bad' : ''); if (e.kind === 'sack') sfx('sack'); if (e.gain >= 15) { sfx('bigcheer'); swellCrowd(2, 1.5); } else if (e.gain > 0) swellCrowd(1 + e.gain / 20, 1); if (e.kind === 'tackle' || e.kind === 'out') { sfx('down'); const c = offM[G.ball.carrier]; if (c && c.model && !c.model.one) oneShot(c, 'tagged', true); } V.firstNow = e.gain > 0 && !!G.result && G.result.spot >= G.line; reactDead(e); }
    else if (e.e === 'first') { say('First down!', 1.6, 'big first'); sfx('firstdown'); swellCrowd(1.4, 1); }
    else if (e.e === 'td') { reactTD(); say('TOUCHDOWN!', 2.4, 'big td'); flash(); sfx('td'); sfx('tdsting'); swellCrowd(2.4, 3); V.shake = 0.6; burst(G.ball.x, G.ball.y, reduce ? 30 : 160, AMBER); burst(G.ball.x, G.ball.y, reduce ? 10 : 60, 0xffffff); }
    else if (e.e === 'conv') { say(e.ok ? 'Convert good! +' + e.pts : 'Convert no good', 1.6, e.ok ? 'big' : 'bad'); if (e.ok) { sfx('tdsting'); swellCrowd(1.8, 1.5); } offM.forEach((M) => emote(M, e.ok ? pickOf(['celebrate', 'clap', 'celebrate_point']) : pickOf(['dejected', 'armswipe']), null)); defM.forEach((M) => emote(M, e.ok ? 'dejected' : pickOf(['clap', 'celebrate_flex', 'wave_off']), null)); }
    else if (e.e === 'recap') say(G.recap.text, 2.8, e.pts ? 'bad' : '');
    else if (e.e === 'drive') say(MIR.on ? 'Your ball. 40 to go' : 'Your ball at the 40', 1.4);
    else if (e.e === 'clock0') sfx('whistle');
    else if (e.e === 'over') { sfx('gameover'); finish(); }
  }
}
// the loose ball after an incomplete: it keeps its flight speed, hits the turf where its shadow is, bounces 2-3 times
// losing energy with a tumble, rolls and stops. The thud plays on the first contact.
const QZ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2), _q2 = new THREE.Quaternion(); const _pb = new THREE.Vector3();
function ballToSocket(sock) { wp(sock, _v); sock.getWorldQuaternion(_q2); ball.position.copy(_v); wq(ball.quaternion.copy(_q2).multiply(QZ)); }
// at the catch: how far the ball was from the ball_hands socket (game metres) before it snapped in
function contactCheck(M) { const b = V.lastAir || G.ball; wp(M.model.sockH, _v); const d = Math.hypot(_v.x - b.tx, _v.y - S.heightAt(b.d, 1), _v.z - b.ty) * 0.9144; return { miss: +d.toFixed(2), clip: M.model.catchClip, drawn: null }; }
// the QB's ball (round 3, Nishan 12-16: "the ball is not attached to the QB's hand"). ball_hands hangs off the spine, so
// the ball sat at his chest while his arm whipped. It now sits in the throwing hand (hand.R, pushed on into the palm
// along the forearm line) from the snap, goes back with the arm in the wind-up (the throw clip follows the pull, below)
// and leaves the hand at the clip's release (0.333 s: the hand's top forward speed, 24 m/s). The sim's ball has been in
// the air since the throw; the drawn ball starts from the hand at the release and joins the sim's path by 40 % of the
// remaining flight, so it lands on the sim's spot at the sim's time. Visual only: sim.js and its timing are untouched.
const THROW_REL = 0.333, PALM = 0.12, _hv = new THREE.Vector3(), _fv2 = new THREE.Vector3();
const M0yaw = () => offM[0].yaw;
function palmPos(md, out) { wp(md.hand, out); if (md.hand.parent && md.hand.parent.isBone) { wp(md.hand.parent, _hv); _hv.subVectors(out, _hv); const L = _hv.length(); if (L > 1e-4) out.addScaledVector(_hv, PALM / L); } return out; }
function ballToPalm(md) { palmPos(md, ball.position); md.hand.getWorldQuaternion(_q2); wq(ball.quaternion.copy(_q2).multiply(QZ)); }
function throwVisual(b) {
  const R = V.rel, md = offM[0].model; if (!R || !md || !md.hand) return;
  const one = md.one && md.one.name === 'throw' ? md.one : null;
  if (!R.done) {
    if (one && one.t < THROW_REL && b.tf - b.t > 0.2) { ballToPalm(md); return; }      // still in his hand
    R.done = true; R.bR = b.t; palmPos(md, R.p0);                                        // the release: from the hand
  }
  const span = Math.max(1e-3, b.tf - R.bR), u = Math.max(0, Math.min(1, (b.t - R.bR) / span)), w = 1 - Math.min(1, u / 0.4), k = w * w * (3 - 2 * w);
  ball.position.set(b.x0 + (b.tx - b.x0) * u, S.heightAt(b.d, u), b.y0 + (b.ty - b.y0) * u);
  _fv2.set(R.p0.x - b.x0, R.p0.y - S.heightAt(b.d, 0), R.p0.z - b.y0); ball.position.addScaledVector(_fv2, k);
}
function spike(md) {
  const sock = md.sockC || md.sockH || md.hand; if (!sock || V.loose) return;
  wp(sock, _v);
  V.loose = { x: _v.x, y: _v.z, h: Math.max(0.6, _v.y), vx: (Math.random() - 0.5) * 2, vy: 2.6, vh: -10, rot: 0, spin: 14, ang: Math.random() * 6.28, hits: 0, still: false };
}
function looseBall(e) {
  const b = G.ball, k = e.e === 'drop' ? 0.22 : 0.34; let vx = (e.vx || 0) * k, vy = (e.vy || 0) * k;
  if (e.e === 'pbu') { const a = (Math.random() < 0.5 ? 1 : -1) * (1 + Math.random()), c = Math.cos(a), s2 = Math.sin(a); [vx, vy] = [(vx * c - vy * s2) * 0.6, (vx * s2 + vy * c) * 0.6]; }
  V.loose = { x: b.tx != null ? b.tx : b.x, y: b.ty != null ? b.ty : b.y, h: Math.max(0.3, b.h || 1.2), vx, vy, vh: e.e === 'drop' ? 2.6 : -1.5, rot: 0, spin: 8 + Math.random() * 8, ang: Math.atan2(vy, vx), hits: 0, still: false };
}
function stepLoose(dt) {
  const L = V.loose; if (!L || L.still) return;
  const R0 = BALL_L * 0.3;
  L.vh -= 10.7 * dt; L.x += L.vx * dt; L.y += L.vy * dt; L.h += L.vh * dt; L.rot += L.spin * dt;
  if (L.h <= R0) {
    L.h = R0;
    if (L.vh < -0.8) { if (!L.hits) sfx('drop'); L.hits++; L.vh = -L.vh * 0.42; L.vx *= 0.72; L.vy *= 0.72; L.spin *= 0.6; }
    else { L.vh = 0; const f = Math.exp(-dt * 6.5); L.vx *= f; L.vy *= f; L.spin *= f; if (Math.hypot(L.vx, L.vy) < 0.12) { L.still = true; L.spin = 0; L.rot = Math.PI / 2 * Math.round(L.rot / (Math.PI / 2)); } }
  }
}
function burst(x, y, n, color) {
  for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, v = 2 + Math.random() * 8; V.parts.push({ x, y, h: 0.5 + Math.random() * 1.5, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vh: 2 + Math.random() * 6, life: 0, max: 0.5 + Math.random() * 0.6, color }); }
  V.parts = V.parts.slice(-PMAX);
}

// ---------- input: pointers are raycast onto the field; everything works in yards ----------
const ray = new THREE.Raycaster(), _p = new THREE.Vector2(), _hit = new THREE.Vector3();
function toField(px, py) {
  _p.set(px / W * 2 - 1, -(py / H) * 2 + 1); ray.setFromCamera(_p, camera);
  return ray.ray.intersectPlane(GROUND, _hit) ? { x: mx(_hit.x), y: _hit.z } : null;   // in the sim's yards
}
function toScreen(x, y, h = 0) { _v.set(mx(x), h, y).project(camera); return { x: (_v.x + 1) / 2 * W, y: (1 - _v.y) / 2 * H }; }
// yards of throw per yard of pull on the field; phones get a longer pull per yard so long throws are less touchy
const PULL = coarse ? 2.2 : 2.6;
const pt = (e) => { const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; return { x, y, t: performance.now(), f: toField(x, y) }; };
// Round 5 (Nishan 12-16: "if I pull back, I don't have enough space to get the full power"). On a phone the thumb stops
// at the screen edge: with the QB ~145 px from the left on LOW, a straight pull back reached only a 13-19 yd throw.
// Two parts: the QB is framed further in on touch screens (qbShiftErr, 30 % of the width), and the pull has a power curve
// sized to the room the thumb has behind the touch point (to 16 px from the edge): short pulls throw exactly as before
// (same yards per yard at the start), the curve then steepens so the edge = a full 52 yd throw. Mouse/desk: linear as
// before (the cursor can leave the canvas while dragging). The curve depends on the device (coarse), not the pointer,
// so the test helper aimDrag can invert it.
const PULL_EDGE = 16;
function pullRoom(p0) {
  if (!coarse || !p0 || !p0.f) return null;
  const e = toField(MIR.on ? W - PULL_EDGE : PULL_EDGE, p0.y); if (!e) return null;   // round 6: the right edge when you attack right to left
  const Lmax = Math.max(4, Math.hypot(p0.f.x - e.x, p0.f.y - e.y));
  if (Lmax * PULL >= S.MAX_THROW) return null;                     // room for the old linear pull: no curve
  return { Lmax, a: PULL * Lmax / S.MAX_THROW };
}
function pullToYards(L, room) {
  if (!room) return L * PULL;
  const u = L / room.Lmax;
  return u <= 1 ? S.MAX_THROW * (room.a * u + (1 - room.a) * u * u) : S.MAX_THROW * (1 + (2 - room.a) * (u - 1));
}
function yardsToPull(d, room) {
  if (!room) return d / PULL;
  const A = 1 - room.a, t = d / S.MAX_THROW;
  const u = A < 1e-6 ? t : (-room.a + Math.sqrt(room.a * room.a + 4 * A * t)) / (2 * A);
  return Math.min(1, u) * room.Lmax;
}
// the screen point a pull from p0 (field point f0) must reach to throw (dx, dy) yards: the ghost finger, the guide
function pullEnd(p0, f0, dx, dy) {
  const d = Math.hypot(dx, dy) || 1, L = yardsToPull(Math.min(d, S.MAX_THROW), pullRoom({ x: p0.x, y: p0.y, f: f0 }));
  return toScreen(f0.x - dx / d * L, f0.y - dy / d * L);
}
function landingFromDrag(p0, p) {
  if (!p0.f || !p.f) return null;
  const dx = p0.f.x - p.f.x, dy = p0.f.y - p.f.y, L = Math.hypot(dx, dy);
  if (L < 0.05) return null;
  if (p0.room === undefined) p0.room = pullRoom(p0);
  const d = pullToYards(L, p0.room), q = G.off[0], a = S.aim(G, q.x + dx / L * d, q.y + dy / L * d);
  return { ...a, L, px: Math.hypot(p.x - p0.x, p.y - p0.y) };
}
// the QB on screen (feet to helmet) and a generous hit area: about 2 yd around him, never under a thumb's width
function qbScreen() { const q = G.off[0], a = toScreen(q.x, q.y, 0), b = toScreen(q.x, q.y, 2.6); return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, a, b }; }
function qbHit(px, py) {
  if (!G) return false;
  const q = G.off[0], s = qbScreen(), a = s.a, b = s.b, r = toScreen(q.x + 2, q.y, 0), R = Math.max(coarse ? 46 : 36, Math.hypot(r.x - a.x, r.y - a.y));
  const vx = b.x - a.x, vy = b.y - a.y, u = Math.max(0, Math.min(1, ((px - a.x) * vx + (py - a.y) * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(px - (a.x + vx * u), py - (a.y + vy * u)) <= R;
}
cv.addEventListener('pointerdown', (e) => {
  if (!G || V.over || paused || DM.on) return;
  unlock();
  if (F) { if (!fullLive()) return; if (F.poss === 'riv') { defDown(e); return; } }   // round 4: plates take no input; RIVALS ball = your defender
  const p = pt(e), b = G.ball;
  if (G.phase === 'call' || (G.phase === 'live' && b.state === 'held')) {
    if (!qbHit(p.x, p.y)) {
      // round 5: FULL GAME, your ball, after the snap: a thumb off the QB moves him (a second thumb can still pull from him)
      if (scrOK() && !V.sptr) { try { cv.setPointerCapture(e.pointerId); } catch (err) {} V.sptr = { id: e.pointerId, type: e.pointerType, p0: p, p, pts: [p] }; scrMove(p); return; }
      V.nudge = 0.6; return;                                     // not on the QB: he pulses, nothing else happens
    }
    if (G.phase === 'call') S.hike(G);
    try { cv.setPointerCapture(e.pointerId); } catch (err) {}
    V.ptr = { id: e.pointerId, type: e.pointerType, p0: p, p, pts: [p], pull: true };
    return;
  }
  try { cv.setPointerCapture(e.pointerId); } catch (err) {}
  V.ptr = { id: e.pointerId, type: e.pointerType, p0: p, p, pts: [p] };
  onPointerMove(p);
});
cv.addEventListener('pointermove', (e) => { if (V.sptr && V.sptr.id === e.pointerId) { const p = pt(e); V.sptr.p = p; V.sptr.pts.push(p); if (V.sptr.pts.length > 30) V.sptr.pts.shift(); scrMove(p); return; } if (FX.dptr && FX.dptr.id === e.pointerId) { const p = pt(e); FX.dptr.p = p; FX.dptr.pts.push(p); if (FX.dptr.pts.length > 30) FX.dptr.pts.shift(); return; } if (V.ptr && V.ptr.id === e.pointerId) { const p = pt(e); V.ptr.p = p; V.ptr.pts.push(p); if (V.ptr.pts.length > 30) V.ptr.pts.shift(); onPointerMove(p); } });
cv.addEventListener('pointerup', (e) => { if (V.sptr && V.sptr.id === e.pointerId) { scrUp(pt(e)); return; } if (FX.dptr && FX.dptr.id === e.pointerId) { defUp(pt(e)); return; } if (V.ptr && V.ptr.id === e.pointerId) { onPointerUp(pt(e)); V.ptr = null; } });
cv.addEventListener('pointercancel', () => { FX.dptr = null; V.ptr = null; V.sptr = null; V.aim = null; if (G && (!F || F.poss === 'eu')) { S.stick(G, null); S.qbStick(G, null); } });
// ---------- round 5: the QB scramble (FULL GAME, your ball). Thumb off the QB = a joystick measured on the field, like the
// runner's; over the line of scrimmage it is a run and the same thumb keeps steering him (flick = juke, tap = spin). ----------
function scrOK() { return !!(F && F.poss === 'eu' && fullLive() && G.phase === 'live' && G.ball.state === 'held' && !DM.on && !GD.on); }
function scrMove(p) {
  const P = V.sptr, b = G.ball; if (!P) return;
  if (P.type === 'mouse') {                                       // mouse: he heads for the cursor
    const c = b.state === 'carried' ? G.off[b.carrier] : G.off[0]; if (!p.f) return;
    const dx = p.f.x - c.x, dy = p.f.y - c.y, L = Math.hypot(dx, dy), on = L > 0.6;
    if (b.state === 'held') S.qbStick(G, on ? dx / L : null, on ? dy / L : null); else if (b.state === 'carried') S.stick(G, on ? dx / L : null, on ? dy / L : null);
    return;
  }
  if (!P.p0.f || !p.f) return;
  const dx = p.f.x - P.p0.f.x, dy = p.f.y - P.p0.f.y, L = Math.hypot(dx, dy);
  if (L <= 0.5) { if (b.state === 'held') S.qbStick(G, null); return; }
  const k = Math.max(L, 2.5);
  if (b.state === 'held') S.qbStick(G, dx / k, dy / k); else if (b.state === 'carried') S.stick(G, dx / k, dy / k);
}
function scrUp(p) {
  const P = V.sptr; V.sptr = null; if (!P || !G) return;
  const b = G.ball, dt = p.t - P.p0.t, L = Math.hypot(p.x - P.p0.x, p.y - P.p0.y), recent = P.pts.filter((q) => p.t - q.t < 180), r0 = recent[0] || P.p0;
  const fL = Math.hypot(p.x - r0.x, p.y - r0.y), flick = (fL > 26 && (p.t - r0.t) < 200) || (dt < 260 && L > 24);
  if (G.phase === 'live' && b.state === 'carried') { if (flick) { const from = fL > 26 ? r0 : P.p0; if (from.f && p.f) S.juke(G, p.f.x - from.f.x, p.f.y - from.f.y); } if (!V.keys.size) S.stick(G, null); }
  if (!V.keys.size) S.qbStick(G, null);                           // thumb up: he sets his feet where he is
}

function onPointerMove(p) {
  const b = G.ball, ptr = V.ptr;
  if (G.phase === 'live' && b.state === 'held') {
    const a = ptr.pull ? landingFromDrag(ptr.p0, p) : null; V.aim = a && a.px > 18 ? a : null;
  } else if (G.phase === 'live' && b.state === 'carried' && !V.keys.size && p.f) {
    const c = G.off[b.carrier];
    if (ptr.type === 'mouse') {          // mouse: the runner follows the cursor on the field
      const dx = p.f.x - c.x, dy = p.f.y - c.y, L = Math.hypot(dx, dy);
      S.stick(G, L > 0.6 ? dx / L : null, L > 0.6 ? dy / L : null);
    } else if (ptr.p0.f) {               // touch: thumb anywhere is a joystick, measured on the field
      const dx = p.f.x - ptr.p0.f.x, dy = p.f.y - ptr.p0.f.y, L = Math.hypot(dx, dy);
      if (L > 0.5) S.stick(G, dx / Math.max(L, 2.5), dy / Math.max(L, 2.5));
    }
  }
}
function onPointerUp(p) {
  const ptr = V.ptr, b = G.ball, dt = p.t - ptr.p0.t, L = Math.hypot(p.x - ptr.p0.x, p.y - ptr.p0.y);
  // a flick = short, fast swipe (judged on the last ~180 ms so a long hold that ends in a flick still counts)
  const recent = ptr.pts.filter((q) => p.t - q.t < 180), r0 = recent[0] || ptr.p0;
  const fL = Math.hypot(p.x - r0.x, p.y - r0.y), flick = (fL > 26 && (p.t - r0.t) < 200) || (dt < 260 && L > 24);
  if (G.phase === 'live' && b.state === 'held') {
    const a = ptr.pull ? landingFromDrag(ptr.p0, p) : null; V.aim = null;
    if (a && a.px > 24) S.throwTo(G, a.x, a.y);
  } else if (G.phase === 'live' && b.state === 'air') {
    if (flick) S.dive(G);
  } else if (G.phase === 'live' && b.state === 'carried') {
    if (flick) { const from = fL > 26 ? r0 : ptr.p0; if (from.f && p.f) S.juke(G, p.f.x - from.f.x, p.f.y - from.f.y); }
    else if (dt < 200 && L < 14) S.spin(G);                       // a quick tap = spin
    if (!V.keys.size) S.stick(G, null);
  }
}

// keys: up = away from the camera (toward the far sideline), right = toward the end zone
const KEYDIR = { ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] };
function keyVec() { let x = 0, y = 0; for (const k of V.keys) { const d = KEYDIR[k]; if (d) { x += d[0]; y += d[1]; } } return { x, y }; }
addEventListener('keydown', (e) => {
  if (!$('#help').hidden) { if (e.code === 'Escape') closeHelp(); return; }
  if (!$('#draw').hidden) { if (e.code === 'Escape') closeDraw(); return; }
  if (DM.on) { if (e.code === 'Escape') endDemo('skip'); return; }
  if (e.target && e.target.tagName === 'BUTTON' && (e.code === 'Enter' || e.code === 'Space') && (!G || V.over || !plStart.hidden)) return;
  if (!G) { if (e.code === 'Enter') { e.preventDefault(); start('two'); } return; }
  if (V.over) return;
  unlock();
  if (F && fullKey(e)) return;                                       // round 4: pause, plates, your defense
  if (KEYDIR[e.code]) { e.preventDefault(); V.keys.add(e.code); return; }
  const b = G.ball;
  if (G.phase === 'call') {
    if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') pickPlay(+e.code.slice(-1) - 1);
    if (e.code === 'Digit4') { openDraw(); return; }
    if (e.code === 'Digit5' || e.code === 'Digit6' || e.code === 'Digit7') pickPlay(+e.code.slice(-1) - 2);
    if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); if (!e.repeat) S.hike(G); }
  } else if (G.phase === 'convert') {
    if (e.code === 'Digit1') S.chooseConvert(G, 1); if (e.code === 'Digit2') S.chooseConvert(G, 2);
  } else if (G.phase === 'live' && (e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat) {
    if (b.state === 'carried') S.spin(G);
  } else if (G.phase === 'live' && e.code === 'Space' && !e.repeat) {
    e.preventDefault();
    if (b.state === 'air') S.dive(G);
    else if (b.state === 'carried') { const v = keyVec(); if (v.x || v.y) S.juke(G, v.x === 0 && v.y !== 0 ? 0.3 : v.x, v.y); else S.juke(G, null, null); }
  }
});
addEventListener('keyup', (e) => { if (KEYDIR[e.code] && F && F.poss === 'riv') { V.keys.delete(e.code); defInput(); return; } if (KEYDIR[e.code] && F && G && G.ball.state === 'held') { V.keys.delete(e.code); const v = keyVec(); if (!V.sptr) S.qbStick(G, v.x || v.y ? v.x : null, v.y); return; } if (KEYDIR[e.code]) { V.keys.delete(e.code); if (G && G.ball.state === 'carried' && (!F || F.poss === 'eu')) { const v = keyVec(); S.stick(G, v.x || v.y ? v.x : null, v.y); } } });
addEventListener('blur', () => { V.keys.clear(); if (G && (!F || F.poss === 'eu')) { S.stick(G, null); S.qbStick(G, null); } });

// ---------- update ----------
let acc = 0;
// closest two standing players after each live tick (players on the ground and divers don't count)
function sepMetric() {
  if (!G || G.phase !== 'live') return; const all = G.off.concat(G.def);
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) { const a = all[i], b = all[j]; if (a.down || b.down || a.dive > 0 || b.dive > 0 || a.laid > 0 || b.laid > 0) continue; const d = Math.hypot(a.x - b.x, a.y - b.y); if (d < V.met.sep) V.met.sep = d; }
}
const portrait = matchMedia('(orientation: portrait) and (max-width: 760px)');
function update(dt) {
  V.t += dt; V.animK = G && G.slowT > 0 ? 0.35 : 1;
  const sideways = !portrait.matches;                               // phone held upright: the game waits
  if (DM.on && G) { if (sideways) demoUpdate(dt); }
  else if (G && !V.over && !paused && sideways) {
    if (F && FX.kick > 0) { FX.kick = Math.max(0, FX.kick - dt); ui(); acc = 0; }        // round 4: the kickoff YOUR BALL plate (no clock)
    else if ((!F || F.poss === 'eu') && guideHold(dt)) { ui(); acc = 0; }
    else if (F && defGuideHold(dt)) { ui(); acc = 0; }                                     // round 4: the first defensive snap, shown once
    else {
    if (G.ball.state === 'carried' && V.keys.size && (!F || F.poss === 'eu')) { const v = keyVec(); S.stick(G, v.x || v.y ? v.x : null, v.y); }
    else if (F && F.poss === 'eu' && G.phase === 'live' && G.ball.state === 'held' && V.keys.size) { const v = keyVec(); S.qbStick(G, v.x || v.y ? v.x : null, v.y); }   // round 5: scramble on the keys
    if (F) defInput();
    const b = G.ball, nearTD = G.phase === 'live' && ((b.state === 'carried' && G.off[b.carrier].x > S.GOAL - 2.5) || (b.state === 'air' && b.tx >= S.GOAL && b.tf - b.t < 0.35));
    let scale = G.slowT > 0 ? 0.35 : (nearTD && !reduce ? 0.4 : 1);
    if (F && DG.on && DG.stage === 'flick' && b.state === 'air' && F.poss === 'riv') scale = Math.min(scale, 0.3);   // round 4: the flick is shown once, slowed
    V.animK = scale;                                                // the clips run in the same slow motion as the play
    // the touchdown beat (Nishan 12-16): the sim waits at the end of its TD phase until the scorer's dance has been on
    // screen TD_BEAT s, then the convert plate comes as before. The game clock never runs in the TD phase.
    const beat = V.td && G.phase === 'td' && G.phaseT >= 1.75 && (V.td.danceT == null ? V.t - V.td.t < 4 : V.t - V.td.danceT < TD_BEAT);
    acc = beat ? 0 : Math.min(acc + dt * scale, 0.25);
    while (acc >= S.DT) { acc -= S.DT; if (G.ball.state === 'air') V.lastAir = { ...G.ball }; onEvents(F ? fullStep() : S.tick(G)); if (V.over) break; sepMetric(); }
    if (G.ball.state !== 'held') V.aim = null;
    ui();
    }
  }
  if (V.bannerT > 0) { V.bannerT -= dt; if (V.bannerT <= 0) banner.hidden = true; }
  for (const p of V.parts) { p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.h = Math.max(0.05, p.h + p.vh * dt); p.vh -= 14 * dt; p.vx *= 0.95; p.vy *= 0.95; }
  V.parts = V.parts.filter((p) => p.life < p.max);
  V.shake = Math.max(0, V.shake - dt);
  if (V.loose) { let r = Math.min(dt, 0.25); while (r > 0) { const h = Math.min(r, 1 / 120); stepLoose(h); r -= h; } }
  const t = camTarget(), k = 1 - Math.exp(-dt * (V.td ? 6 : 3));          // the touchdown push-in eases in faster (about 0.5 s)
  cam.x += (t.x - cam.x) * k; cam.z += (t.z - cam.z) * k; cam.D += (t.D - cam.D) * k;
  cam.lift += (cam.liftT - cam.lift) * (1 - Math.exp(-dt * 5));
  if (MODEL.ok) { const ms = dt * V.animK; for (const M of offM.concat(defM)) { cleanPose(M, true); M.model.mixer.update(ms); cleanPose(M, false); aliveLayer(M, V.t, dt); } }
  if (V.nudge > 0) V.nudge = Math.max(0, V.nudge - dt);
}

let lastUi = '';
function ui() {
  // round 4: in the full game the bar reads the engine (FG.bar): EU 14  RIVALS 7   Q2 0:41   2nd down
  const fb = F && !DM.on ? FG.bar(F) : null, mine = !fb || F.poss === 'eu', fplay = !fb || (F.phase === 'play' && FX.kick <= 0);
  const c = Math.ceil(G.clock), m = Math.floor(c / 60), s = c % 60, ct = fb ? (fb.clock ? fb.q + ' ' + fb.clock : fb.q) : m + ':' + String(s).padStart(2, '0');
  const call = G.phase === 'call' && fplay, live = G.phase === 'live' && fplay, b = G.ball;
  const need = (k) => V.did[k] < 2 && !DM.on && !GD.on;
  let h = '';
  if (!mine) h = defHint(call, live, b);
  else if (call && need('call')) h = coarse ? 'Pick a play, then touch the QB to snap' : 'Pick a play (1 2 3), then click the QB or press Space';
  else if (live && b.state === 'held' && F && (V.did.rush || 0) > 0 && (V.did.rush || 0) <= 2 && G.def.some((d) => d.rush)) h = coarse ? 'Rusher! Throw it, or drag off the QB to run' : 'Rusher! Throw it, or arrows/WASD to run';   // round 5
  else if (live && b.state === 'held' && need('held')) h = coarse ? 'Finger on the QB, pull back, let go to throw' : 'Click the QB, drag back, release to throw';
  else if (live && b.state === 'air' && need('air')) h = coarse ? 'Flick to dive' : 'Space or flick to dive';
  else if (live && b.state === 'carried' && need('carried')) h = coarse ? 'Thumb anywhere to run · flick to juke' : 'Hold the mouse or arrows/WASD to run · Space to juke';
  const key = [ct, G.score.eu, G.score.riv, S.downText(G), call, G.play, h, G.phase, call ? Math.ceil(S.PLAY_CLOCK - G.phaseT) : 0, fb ? fullKeyOf(fb, call) : ''].join('|');
  if (key === lastUi) return; lastUi = key;
  $('#clock').textContent = ct; $('#clock').classList.toggle('low', fb ? F.q <= 4 && F.clock <= 15 : G.clock <= 15);
  $('#s-eu').textContent = fb ? fb.eu : G.score.eu; $('#s-riv').textContent = fb ? fb.riv : G.score.riv;
  $('#dnd').textContent = fb ? fb.down : S.downText(G);
  cards.hidden = !(call && mine); $('.top').classList.toggle('demo-hide', DM.on);
  if (call && mine) { $('#pclock').textContent = Math.max(0, Math.ceil(S.PLAY_CLOCK - G.phaseT)); cardEls.forEach((el, i) => el.setAttribute('aria-pressed', i === G.play)); myEls.forEach((el, k) => el.setAttribute('aria-pressed', String(G.play === 3 + k))); syncMine(); }
  plConv.hidden = G.phase !== 'convert' || DM.on || !mine || !fplay;
  hint.hidden = !h; hint.textContent = h;
  if (F) fullUi(fb, call);
}

// ---------- draw ----------
const angTo = (a, b, k) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d * k; };
function placePlayer(M, p, eu, i, dt) {
  const b = G.ball;
  M.g.visible = true;
  // a jump in the sim's spot mid-play (a diving catch over the goal line puts him on it) glides over ~0.2 s, never a snap
  if (M.lx != null && G.phase !== 'call') { const jx = p.x - M.lx, jy = p.y - M.ly, j = Math.hypot(jx, jy); if (j > 0.6 && j < 4) { M.ox = (M.ox || 0) - jx; M.oy = (M.oy || 0) - jy; } }
  else { M.ox = 0; M.oy = 0; }
  { const f = Math.exp(-dt * 12); M.ox = (M.ox || 0) * f; M.oy = (M.oy || 0) * f; }
  M.lx = p.x; M.ly = p.y;
  M.g.position.set(p.x + M.ox, 0, p.y + M.oy);
  const sp = Math.hypot(p.vx, p.vy);
  const diving = p.dive > 0 || p.laid > 0;
  if (M.model) return placeModel(M, p, eu, i, dt, sp, diving);
  if (sp > 0.3) M.g.rotation.y = Math.atan2(p.vx, p.vy);
  M.body.rotation.set(0, 0, 0); M.body.position.set(0, 0, 0);
  if (diving) { M.g.rotation.y = Math.atan2(b.tx - p.x, b.ty - p.y); M.body.rotation.x = Math.PI / 2 * 0.92; M.body.position.y = 0.55; }
  else if (p.down) { M.body.rotation.x = Math.PI / 2 * 0.85; M.body.position.y = 0.45; }
  else if (p.stun > 0) M.body.rotation.z = Math.sin(V.t * 30) * 0.25;
  else if (sp > 1) M.body.rotation.x = Math.min(0.25, sp * 0.03);   // lean into the run
  const carrier = eu && ((b.state === 'held' && i === 0) || (b.state === 'carried' && b.carrier === i));
  M.ring.visible = carrier;
  M.tgt.visible = eu && b.state === 'air' && b.target === i && !diving;
  M.sp.visible = !diving;
  if (F) fullRing(M, eu, i, G.phase);
}
// the real player: face where he's going (smoothed), pick the clip from what he's doing
function placeModel(M, p, eu, i, dt, sp0, diving) {
  const b = G.ball, md = M.model, ph = G.phase;
  // the speed he is really moving on the ground (not the sim's last velocity), smoothed
  if (M.px == null) { M.px = p.x; M.py = p.y; M.gs = 0; }
  const inst = dt > 0 ? Math.hypot(p.x - M.px, p.y - M.py) / dt : 0; M.px = p.x; M.py = p.y;
  M.gs += (Math.min(inst, 12) - M.gs) * (1 - Math.exp(-dt * 12)); const sp = M.gs;
  const ak = V.animK || 1, spT = sp / ak;                          // in slow motion: his speed in play time (the clips run slowed too)
  const held = ph === 'live' && b.state === 'held';
  let want = M.yaw, loco = 'idle';
  if (ph === 'call') want = eu ? Math.PI / 2 : -Math.PI / 2;
  // a dive keeps the direction he launched in until he is up again (round 3): he can fly past the ball's spot, and
  // re-aiming at it every frame spun him round in mid-air (the ball, in his hands, swung up to 1.7 m in one frame)
  else if (md.diveYaw != null && (diving || (md.one && /^(dive|dive_catch|getup)$/.test(md.one.name)))) want = md.diveYaw;
  else if (diving && b.tx != null) want = Math.atan2(b.tx - p.x, b.ty - p.y);
  else if (md.emote && md.face != null && ph !== 'live' && V.t >= md.emoAt && sp < 2.5 && (!p.down || md.up)) want = typeof md.face === 'number' ? md.face : Math.atan2(md.face.x - p.x, md.face.y - p.y);
  else if (eu && i === 0 && held) want = Math.PI / 2;
  // in coverage: eyes on the quarterback while he shuffles or backpedals; moving any other way he turns and runs
  // (a forward-run clip while moving sideways reads as a player leaning over)
  else if (!eu && held && (sp < 1.2 || p.vx > 0.6 * Math.hypot(p.vx, p.vy))) want = -Math.PI / 2;
  else if (sp > 0.8 && Math.hypot(p.vx, p.vy) > 0.3) want = Math.atan2(p.vx, p.vy);
  { const off = Math.abs(angTo(0, want - M.yaw, 1)); M.yaw = angTo(M.yaw, want, 1 - Math.exp(-dt * (off > 1 ? 18 : 10))); }   // a big turn comes round quicker, so he is never running sideways for long
  md.inst.rotation.set(0, M.yaw, 0);   // yaw only, never pitch or roll
  // the scorer spikes the ball 1.15 s after the touchdown (it would fly about in the dance; in the griddy it covered his face)
  if (md.spikeAt && V.td && V.td.si === i && eu && !md.one && (md.spikeAt > 0 ? V.t >= md.spikeAt : (V.td.danceT != null && V.t >= V.td.danceT + TD_BEAT))) { md.spikeAt = 0; spike(md); }
  if (ph === 'call') loco = 'stance';
  else if (md.emote && ph !== 'live' && V.t >= md.emoAt && sp < 2.5 && (!p.down || md.up)) {
    // the scorer turns to the camera before his celebration starts (round 3), so no dance plays with his back to the lens
    if (md.waitFace && (Math.abs(angTo(0, want - M.yaw, 1)) > 0.45 || V.t < (md.danceAt || 0) || md.one)) loco = 'idle';
    else {
      // his first beat is a spike: the ball goes from his hand into the turf (it would fly about in the dance, and in the
      // griddy's glasses it covered his face), then the dance. Never inside the first 1.15 s after the touchdown.
      if (md.waitFace && V.td && V.td.si === i && eu) V.td.danceT = V.t;   // when the dance became visible (the beat below)
      md.waitFace = false; loco = md.emote; if (md.emoPend && !md.one) { oneShot(M, md.emoPend); md.emoPend = null; }
    }
  }
  else if (spT > 0.9) {
    const v = Math.hypot(p.vx, p.vy) || 1, fx = Math.sin(M.yaw), fz = Math.cos(M.yaw), dot = (p.vx * fx + p.vy * fz) / v;
    // jog below the band, run above, inside it he keeps what he has; a switch waits 0.12 s so he never flickers
    const [lo, hi] = gaitBand(), wantG = !M.gait ? (spT > (lo + hi) / 2 ? 'run' : 'jog') : (M.gait === 'jog' ? (spT > hi ? 'run' : 'jog') : (spT < lo ? 'jog' : 'run'));
    M.gaitT = (M.gaitT || 0) + dt * ak; if (wantG !== M.gait && (!M.gait || M.gaitT > 0.12)) { M.gait = wantG; M.gaitT = 0; }
    if (!md.actions.jog) M.gait = 'run';
    loco = dot < -0.3 && md.actions.backpedal ? 'backpedal' : M.gait;
  }
  if (md.one) {
    md.one.t += dt * ak * (md.one.ts || 1);                         // clip time: the one-shot ends when its clip does
    // a dive or a tag holds its last pose, then he gets up into idle once the whistle has gone. A dive always plays to its
    // landing first (round 3: never cut short, never snapped upright).
    const release = md.one.hold && ph !== 'live' && G.phaseT > 0.7 && md.one.t >= md.one.dur;
    if ((!md.one.hold && md.one.t >= md.one.dur) || release) {
      const was = md.one.name; md.one = null;        // md.cur stays on the finished clip, so the next one fades from it
      if (was === 'tuck') md.hold = 'carry';
      if (was === 'getup') { md.up = true; if (md.hold === 'hands') md.hold = 'carry'; }   // getup ends with the ball in the tuck
      const nx = md.queue.shift();
      if (nx && (ph === 'live' || nx === 'tuck') && !(release && /^dive/.test(was))) oneShot(M, nx);
      // off the turf, not a pop to his feet. getup starts on dive_catch's last frame; from plain `dive` the arms are
      // 63 deg away, so that one blends longer.
      else if (release && /^dive/.test(was) && md.actions.getup) { md.queue.length = 0; oneShot(M, 'getup', false, was === 'dive_catch' ? 0.08 : 0.25); }
    }
  }
  // round 4: your defender's missed dive: he lands, then gets up while he is still on the turf (the engine's GETUP), in time
  if (F && !eu && md.one && md.one.hold && /^dive/.test(md.one.name) && ph === 'live' && md.one.t >= md.one.dur && !(p.dive > 0)) {
    const left = p.laid > 0 ? p.laid : 0.3; md.queue.length = 0; oneShot(M, 'getup', false, 0.2, Math.min(3, Math.max(1, 1 / Math.max(0.3, left))));
  }
  // the QB's wind-up follows the pull: the throw clip is held between its first frames and its furthest-back point (0.22 s),
  // further back the harder he pulls; let go without a throw and he goes back to his stance clip
  if (eu && i === 0 && held && md.actions.throw) {
    if (V.ptr && V.ptr.pull && V.aim) {
      if (!md.one || md.one.name !== 'throw') { oneShot(M, 'throw', false, 0.12, 0, 0.02); md.one.wind = true; }
      if (md.one.wind) { const a = md.actions.throw, want = 0.03 + 0.19 * Math.sqrt(Math.min(1, V.aim.d / S.MAX_THROW)); a.time += (want - a.time) * (1 - Math.exp(-dt * 14)); md.one.t = a.time; }
    } else if (md.one && md.one.name === 'throw' && md.one.wind) md.one = null;
  }
  const carrying = eu && b.state === 'carried' && b.carrier === i;
  if (carrying && (loco === 'run' || loco === 'jog') && md.actions.run_carry) loco = 'run_carry';
  // alive layer: ready bounce / weight shift / looking around whenever the clip itself stands still
  md.aliveT = !md.one && (loco === 'idle' || loco === 'stance') ? 1 : (!md.one && sp < 2 && loco !== md.emote ? 0.5 : 0);
  // hands up when open: a receiver working his spot with nobody within 3 yd, ball still in the QB's hands
  let open = false; if (eu && i > 0 && held && p.work && G.passT > 0.8) { let dd = 1e9; for (const d of G.def) dd = Math.min(dd, Math.hypot(d.x - p.x, d.y - p.y)); open = dd > 3; }
  md.handsT = open ? 1 : 0;
  // the feet are planted in the run and jog loops at one ground speed each (natSpeed, yards a second): play the clip
  // at his real ground speed over that and a foot on the turf does not slide. Loop to loop: 0.15 s, stride phase kept.
  if (!md.one) {
    const from = md.cur && md.cur.getClip().name, d = loco === 'idle' || loco === md.emote ? 0.3 : (LOCO[loco] && LOCO[from] ? 0.15 : 0.18);
    const a = LOCO[loco] ? fadeLoco(md, loco, d) : fadeTo(md, loco, d), cl = GAIT_TS[loco];
    if (a && cl) a.setEffectiveTimeScale(Math.max(cl[0], Math.min(cl[1], spT / natSpeed(loco))));
    else if (a && loco === 'backpedal') a.setEffectiveTimeScale(Math.max(0.35, Math.min(1.6, spT / 6.5)));
    else if (a) a.setEffectiveTimeScale(1);
  }
  // watchdog for the check: running in place = a run/backpedal clip while he is barely moving
  const clip = md.cur && md.cur.getClip().name;
  if (!md.one && (clip === 'run' || clip === 'jog' || clip === 'run_carry' || clip === 'backpedal') && spT < 0.6) { M.badT = (M.badT || 0) + dt; V.animBad = Math.max(V.animBad || 0, M.badT); } else M.badT = 0;
  playerMetrics(M, p, i, dt, sp, clip, diving);
  if (eu && b.state === 'air' && b.target === i && !diving && !md.catchClip && md.actions.catch_chest) {
    const v = catchVariant(p, M.yaw, b), left = b.tf - b.t;
    if (left <= contactOf(v)) { md.catchClip = v; oneShot(M, v); md.one.t = Math.max(0, contactOf(v) - left); md.actions[v].time = md.one.t; }
  }
  if (ph === 'call') { md.catchClip = null; md.hold = null; md.queue.length = 0; }
  const carrier = eu && ((held && i === 0) || (b.state === 'carried' && b.carrier === i));
  M.ring.visible = carrier;
  // before the snap the QB's ring pulses: that's where the play starts
  if (eu && i === 0 && ph === 'call') { M.ring.visible = true; M.ring.scale.setScalar(1 + 0.12 * Math.sin(V.t * 6) + (V.nudge > 0 ? 0.35 * V.nudge : 0)); } else M.ring.scale.setScalar(1);
  M.tgt.visible = eu && b.state === 'air' && b.target === i && !diving;
  if (F) fullRing(M, eu, i, ph);                                    // round 4: on defense the ring is under YOUR defender
}
// checks: upright (root bone within 5 deg of world up), no sideways running, nobody stock-still in a live play
const _up = new THREE.Vector3(), _hp = new THREE.Vector3(), LAID = /^(dive|dive_catch|tagged|getup|frustrated|armswipe|celebrate.*)$/;
function playerMetrics(M, p, i, dt, sp, clip, diving) {
  const md = M.model, m = V.met; if (!md.b.root || !G || dt <= 0) return;
  const one = md.one && md.one.name, posed = diving || p.down || p.laid > 0 || LAID.test(one || '') || LAID.test(clip || '') || !!md.emote;
  if (!posed) { _up.set(0, 1, 0).applyQuaternion(md.b.root.getWorldQuaternion(_q2)); m.tilt = Math.max(m.tilt, Math.acos(Math.min(1, _up.y)) * 180 / Math.PI); }
  const v = Math.hypot(p.vx, p.vy);
  if ((clip === 'run' || clip === 'jog' || clip === 'run_carry') && !md.one && v > 1.5) { const a = Math.abs(angTo(0, Math.atan2(p.vx, p.vy) - M.yaw, 1)); M.sideT = a > 1.05 ? (M.sideT || 0) + dt : 0; if (M.sideT > m.side) { m.side = M.sideT; m.sideWho = (M.eu ? 'EU ' : 'RIV ') + M.num + ' ' + clip + ' ' + G.ball.state + ' off ' + a.toFixed(2) + ' v ' + v.toFixed(1) + ' sp ' + sp.toFixed(1) + (G.ball.state === 'held' ? ' held' : ''); } } else M.sideT = 0;
  md.b.head.getWorldPosition(_hp); const hs = M.hp ? _hp.distanceTo(M.hp) / dt : 1; (M.hp || (M.hp = new THREE.Vector3())).copy(_hp);
  if (G.phase === 'live' && !posed && !paused && !(DM.on && DM.freeze) && !(GD.on && GD.stage !== 'wait-throw')) { M.stillT = hs < 0.08 && sp < 0.25 ? (M.stillT || 0) + dt : 0; if (M.stillT > m.still) { m.still = M.stillT; m.stillWho = (M.eu ? 'EU ' : 'RIV ') + M.num + ' ' + clip; } } else M.stillT = 0;
}
// the alive layer, on top of the clip. The mixer only rewrites a bone when its clip value CHANGES, so on a held pose
// (stance, a held dive or tag, a pause) yesterday's wobble stayed and today's was added on top: heads turned round and
// bodies folded through the turf. So: put the clip's own pose back before the mixer runs, remember it again after.
function cleanPose(M, restore) { for (const k of M.model.keep) { if (restore) { k.o.position.copy(k.p); k.o.quaternion.copy(k.q); } else { k.p.copy(k.o.position); k.q.copy(k.o.quaternion); } } }
const HANDS = {}, NOALIVE = qs.get('noalive') === '1';             // noalive: test-only, proves the frozen-player check catches one
function aliveLayer(M, t, dt) {
  const md = M.model, B = md.b; if (!B.pelvis || NOALIVE) return;
  md.aliveW = (md.aliveW || 0) + ((md.aliveT || 0) - (md.aliveW || 0)) * (1 - Math.exp(-dt * 5));
  md.handsW = (md.handsW || 0) + ((md.handsT || 0) - (md.handsW || 0)) * (1 - Math.exp(-dt * 6));
  const w = md.aliveW, ph = (M.num * 0.73 + (M.eu ? 0 : 1.9)) % 6.28;
  if (w > 0.01) {
    const bob = Math.sin(t * 7.4 + ph);
    B.pelvis.position.y -= 0.016 * (1 + bob) * w;                         // light bounce on the toes
    B.spine.rotateZ(Math.sin(t * 1.15 + ph) * 0.06 * w);                  // weight shift
    B.spine.rotateX(bob * 0.03 * w);
    if (B.neck) B.neck.rotateY(Math.sin(t * (0.5 + (M.num % 5) * 0.07) + ph * 2) * 0.24 * w);    // looks around
    B.ua.forEach((a, k) => a && a.rotateX(Math.sin(t * 7.4 + ph + k * 1.3) * 0.07 * w));
  }
  if (md.handsW > 0.01) for (const n in HANDS) { const bn = B.all[n]; if (bn) bn.quaternion.slerp(HANDS[n], md.handsW); }
}
let lastPhase = '';
// the QB tag (pre-snap: touch here + the play clock) and the power meter (while pulling) ride with the QB on screen
let lastPow = '';
function hudFollow() {
  const showTag = !!G && G.phase === 'call' && !V.over && $('#draw').hidden && (!F || (F.poss === 'eu' && F.phase === 'play' && FX.kick <= 0)), a = V.aim, showPow = !!G && !!a && G.ball.state === 'held' && G.phase === 'live';
  qbtag.hidden = !showTag; power.hidden = !showPow;
  if (F) youFollow();                                                // round 4: the YOU tag over your defender
  if (!showTag && !showPow) return;
  const q = G.off[0], top = toScreen(q.x, q.y, 3.1);
  if (showTag) {
    const cb = cards.hidden ? null : cards.getBoundingClientRect(), cvL = cv.getBoundingClientRect().left, hw = qbtag.offsetWidth / 2;
    const tx = MIR.on ? Math.min(top.x, (cb ? cb.left - cvL : W) - 8 - hw) : Math.max(top.x, (cb ? cb.right - cvL : 0) + 8 + hw);   // never over the play cards (round 6: either side)
    qbtag.style.transform = `translate(${Math.round(tx)}px, ${Math.round(top.y)}px) translate(-50%, -100%)`; qbtag.classList.toggle('nudge', V.nudge > 0); }
  if (showPow) {
    const f = Math.min(1, a.d / S.MAX_THROW), okb = a.y >= 0 && a.y <= 36 && a.x <= S.BACK, key = Math.round(a.d) + '|' + okb;
    power.style.transform = MIR.on ? `translate(${Math.round(top.x - 26)}px, ${Math.round(top.y)}px) translate(-100%, -60%)` : `translate(${Math.round(top.x + 26)}px, ${Math.round(top.y)}px) translate(0, -60%)`;   // round 6: away from the pull
    if (key !== lastPow) { lastPow = key; $('#power-fill').style.transform = `scaleY(${f.toFixed(3)})`; $('#power-yd').textContent = Math.round(a.d) + ' yd'; power.classList.toggle('out', !okb); power.classList.toggle('hot', f > 0.75); }
  }
}
// how far (yards) the call-phase camera has to pan so the QB sits clear of the play cards (camera as placed now)
function qbShiftErr() {
  // the cards on screen sit on the backfield side (play cards on your ball, coverage cards on theirs); round 6: either end
  const el = F && F.poss === 'riv' ? dcards : cards, ours = !F || F.poss === 'eu', m = coarse ? 52 : 44, cvL = cv.getBoundingClientRect().left;
  const q = G.off[0], a = toScreen(q.x, q.y, 0), ppy = Math.max(2, Math.abs(toScreen(q.x + 1, q.y, 0).x - a.x));
  if (MIR.on) {   // backfield on the right: the QB sits left of the cards (round 6: on your ball also 30 % in from the right, pullRoom)
    const cl = el.hidden ? W : el.getBoundingClientRect().left - cvL; let want = Math.min(cl, W - 60) - m;
    if (ours && coarse) want = Math.min(want, W * 0.70);
    return (a.x - want) / ppy; }
  const cr = el.hidden ? 0 : el.getBoundingClientRect().right - cvL;
  // round 5: on touch screens the QB sits at least 30 % in from the left, so the thumb has room to pull back (pullRoom)
  return (Math.max(Math.max(cr, 60) + m, coarse && ours ? W * 0.30 : 0) - a.x) / ppy;
}
function draw(dt = 0) {
  // camera (lift = tilt up so a long lob never goes under the score bar)
  placeCam(camera, cam.x, cam.z, cam.D, cam.lift);
  if (G) {
    let apex = null;
    if (G.ball.state === 'air') { const b = G.ball; apex = { x: (b.x0 + b.tx) / 2, y: (b.y0 + b.ty) / 2, h: S.heightAt(b.d, 0.5) }; }
    else if (V.aim) { const q = G.off[0], a = V.aim; apex = { x: (q.x + a.x) / 2, y: (q.y + a.y) / 2, h: S.heightAt(a.d, 0.5) }; }
    if (apex) { const sy = toScreen(apex.x, apex.y, apex.h + 0.6).y, lim = HUDB + 10; if (sy < lim) cam.liftT = Math.min(14, cam.liftT + (lim - sy) / H * 18); else if (sy > lim + 50) cam.liftT = Math.max(0, cam.liftT - dt * 3); }
    else cam.liftT = Math.max(0, cam.liftT - dt * 6);
    if (G.phase === 'call' && lastPhase !== 'call') resetAnims();
    // the QB (where the play starts) always sits clear of the play cards: pan left until he does
    if (G.phase === 'call' || (G.phase === 'live' && G.ball.state === 'held')) {
      V.camShift = Math.max(0, Math.min(16, V.camShift + qbShiftErr() * Math.min(1, dt * 6)));
    }
    lastPhase = G.phase;
  }
  sun.position.set(cam.x - 30, 60, cam.z - 40); sun.target.position.set(cam.x, 0, cam.z);
  if (V.shake > 0 && !reduce) { camera.position.x += (Math.random() - 0.5) * V.shake; camera.position.y += (Math.random() - 0.5) * V.shake; }
  dots.count = 0;
  const on = !!G;
  for (const o of [losLine, gainLine, landRing, airRing, clockBack, clockRing, ballShadow, ball, glow]) o.visible = false;
  offM.forEach((M) => { M.g.visible = false; }); defM.forEach((M) => { M.g.visible = false; });
  if (on) {
    const b = G.ball;
    G.off.forEach((p, i) => placePlayer(offM[i], p, true, i, dt));
    G.def.forEach((p, i) => placePlayer(defM[i], p, false, i, dt));
    if (G.phase === 'call' || G.phase === 'live') {
      losLine.visible = true; losLine.position.set(G.los, 0.02, 18);
      if (G.line < S.GOAL && !G.convert) { gainLine.visible = true; gainLine.position.set(G.line, 0.022, 18); }
    }
    if (G.phase === 'call' && (!F || F.poss === 'eu')) {   // the called play's routes, dotted on the turf (never the Rivals')
      for (const r of S.routesFor(G.off, S.playOf(G, G.play))) {
        const p = G.off[r.i], pts = [{ x: p.x, y: p.y }].concat(shortRoute(r, p, 0.3)), col = r.sit ? 0xd0d0d0 : AMBER;
        for (let k = 1; k < pts.length; k++) { const a = pts[k - 1], c = pts[k], n = Math.max(1, Math.round(Math.hypot(c.x - a.x, c.y - a.y) / 0.9)); for (let j = 0; j < n; j++) dot(a.x + (c.x - a.x) * j / n, 0.08, a.y + (c.y - a.y) * j / n, col, 0.9); }
      }
    }
    if (G.phase === 'live' && b.state === 'held' && !F) {  // pass clock ring around the QB (drill only: the full game has a real rush, round 5)
      const q = G.off[0], left = Math.max(0, 1 - G.passT / (G.passClock || S.PASS_CLOCK));
      clockBack.visible = clockRing.visible = true; clockBack.position.set(q.x, 0.025, q.y); clockRing.position.set(q.x, 0.03, q.y);
      clockGeo.setDrawRange(0, Math.floor(left * 64) * 6); clockRing.material.color.set(left < 0.25 ? 0xff5a3c : AMBER);
    }
    if (V.aim) {                                    // the aim: dotted arc in the air to a landing ring on the turf
      const a = V.aim, q = G.off[0], okb = a.y >= 0 && a.y <= 36 && a.x <= S.BACK, col = okb ? 0xffffff : 0xff785a;
      const n = Math.max(10, Math.round(a.d / 1.3));
      for (let i = 1; i < n; i++) { const u = i / n; dot(q.x + (a.x - q.x) * u, S.heightAt(a.d, u), q.y + (a.y - q.y) * u, col, 1.1); }
      landRing.visible = true; landRing.position.set(a.x, 0.03, a.y); landRing.material.color.set(okb ? AMBER : 0xff785a);
    }
    if (b.state === 'air') { airRing.visible = true; airRing.position.set(b.tx, 0.03, b.ty); }
    if (b.state === 'held' && G.phase === 'live' && offM[0].model) {
      const md = offM[0].model; ball.visible = glow.visible = true;
      if (md.hand) ballToPalm(md); else if (md.sockH) ballToSocket(md.sockH);   // round 3: in his throwing hand, not at his chest
      glow.position.copy(ball.position);
    }
    if (G.phase === 'call') V.loose = null;
    if (V.loose && b.state === 'dead') {                            // an incomplete: on the turf, bouncing, rolling, settling
      const L = V.loose; ball.visible = glow.visible = ballShadow.visible = true;
      ball.position.set(L.x, L.h, L.y); ball.rotation.set(0, -L.ang, L.rot); glow.position.copy(ball.position);
      ballShadow.position.set(L.x, 0.015, L.y); ballShadow.material.opacity = Math.max(0.15, 0.45 - L.h * 0.03);
    } else if (b.state === 'air' || b.state === 'carried' || b.state === 'dead') {
      const h = b.state === 'air' ? b.h : BALL_L * 0.3;
      _pb.copy(ball.position); let att = null;
      ball.visible = true; ball.position.set(b.x, h, b.y);
      if (b.state === 'air') {
        const ang = Math.atan2(b.ty - b.y0, b.tx - b.x0); ball.rotation.set(0, -ang, 0.35 * Math.cos(Math.PI * b.t / b.tf));
        throwVisual(b);
        // the last 0.14 s of flight blend into the hands of the man going for it (the diver if someone dives)
        // (the sim gives the ball to whoever is closest once each man's reach is counted, now and then not the target)
        let wi = b.diver != null ? b.diver : b.target; const left = b.tf - b.t;
        if (left < 0.14) { let bd = 1e9; G.off.forEach((p, i) => { if (!i) return; const r = p.dive > 0 ? S.DIVE_REACH : (p.laid > 0 ? S.DIVE_REACH * 0.8 : (p.down ? -9 : S.REACH + (b.d < 15 ? 0.4 : 0))), d = Math.hypot(p.x - b.tx, p.y - b.ty) - r; if (d < bd) { bd = d; wi = bd <= 0.3 ? i : wi; } }); }
        const M = wi != null ? offM[wi] : null, md = M && M.model, um = F && FX.userCatch != null ? defM[FX.userCatch].model : null;
        if (um && um.sockH && left < 0.14) { wp(um.sockH, _v); const u = 1 - left / 0.14, k = u * u * (3 - 2 * u); ball.position.lerp(_v, k); }   // round 4: your pick, into your hands
        else if (md && md.sockH && (md.catchClip || wi !== b.target) && left < 0.14) { wp(md.sockH, _v); const u = 1 - left / 0.14, k = u * u * (3 - 2 * u); ball.position.lerp(_v, k); }
      }
      else {
        ball.rotation.set(0, 0, 0);
        // in the hand of whoever has it (the runner, the tagged runner, the sacked QB, the catcher when his catch ended the
        // play); on the ground only when nobody has it. Round 3: a caught ball is never left on the turf.
        const ci = b.carrier != null ? b.carrier : (G.result && G.result.kind === 'sack' ? 0 : (G.result && /^(td|tackle|conv)$/.test(G.result.kind) && V.lastCatch != null ? V.lastCatch : null)), c = ci != null ? offM[ci] : null;
        const md = c && c.model, pm = F && FX.pickBy != null && G.result && G.result.kind === 'int' ? defM[FX.pickBy].model : null;
        if (pm && pm.sockH) { ballToSocket(pm.sockH); att = 'd' + FX.pickBy + ':H'; }      // round 4: an interception stays in the picker's hands
        else if (md && md.sockH && (md.hold === 'hands' || ci === 0 && !md.hold)) {
          ballToSocket(md.sockH); att = ci + ':H';
          if (md.hold === 'hands' && V.contact && V.contact.drawn == null) { wp(md.sockH, _v); V.contact.drawn = +(ball.position.distanceTo(_v) * 0.9144).toFixed(3); }
        }
        else if (md && md.sockC) { ballToSocket(md.sockC); att = ci + ':C'; }
        else if (md && md.hand) { wp(md.hand, _v); ball.position.copy(_v); ball.rotation.y = md.inst.rotation.y + Math.PI / 2; }
        else if (c) ball.position.set(G.off[ci].x + 0.4, 1.1 * PSCALE, G.off[ci].y);
      }
      // hands to tuck and back (a goal-line dive, the get-up) in 0.15 s, never a jump from one socket to the other
      if (att && V.att && att !== V.att && att.split(':')[0] === V.att.split(':')[0]) V.attB = { t: 0, from: _pb.clone() };
      V.att = att;
      if (V.attB && att) { V.attB.t += dt; const u = Math.min(1, V.attB.t / 0.15); ball.position.lerpVectors(V.attB.from, ball.position, u * u * (3 - 2 * u)); if (u >= 1) V.attB = null; } else V.attB = null;
      glow.visible = true; glow.position.copy(ball.position);
      ballShadow.visible = b.state === 'air'; ballShadow.position.set(ball.position.x, 0.015, ball.position.z); ballShadow.material.opacity = Math.max(0.15, 0.45 - h * 0.03);
    }
  }
  hudFollow();
  dots.instanceMatrix.needsUpdate = true; if (dots.instanceColor) dots.instanceColor.needsUpdate = true;
  // particles
  let n = 0;
  for (const p of V.parts) { if (n >= PMAX) break; const f = 1 - p.life / p.max; pPos[n * 3] = p.x; pPos[n * 3 + 1] = p.h; pPos[n * 3 + 2] = p.y; _c.set(p.color).multiplyScalar(f); pCol[n * 3] = _c.r; pCol[n * 3 + 1] = _c.g; pCol[n * 3 + 2] = _c.b; n++; }
  pGeo.setDrawRange(0, n); pGeo.attributes.position.needsUpdate = true; pGeo.attributes.color.needsUpdate = true;
  const r0 = performance.now(); if (!NORENDER) renderer.render(scene, camera); perf.gl += performance.now() - r0;
}

const perf = { n: 0, sum: 0, max: 0, gl: 0 };
// a slow phone: if real frames average over 24 ms for 2 s of play, drop to blob shadows and a lower pixel ratio, once
const adapt = { n: 0, sum: 0, done: false, level: 'full' };
function adaptQuality(dtMs) {
  if (adapt.done || !G || G.phase !== 'live') return;
  adapt.n++; adapt.sum += dtMs;
  if (adapt.n < 120) return;
  adapt.done = true;
  if (adapt.sum / adapt.n > 24) {
    adapt.level = 'lite';
    renderer.shadowMap.enabled = false; sun.castShadow = false; catcher.visible = false;
    for (const M of [...offM, ...defM]) M.sh.visible = true;
    renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1)); renderer.setSize(W, H, false);
    scene.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => { m.needsUpdate = true; }); });
  }
}
let last = performance.now(), TS = 1, NORENDER = false;            // TS: test-only time scale (__eu.timeScale); NORENDER: test-only (__eu.noRender)
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); adaptQuality(now - last); last = now;
  const t0 = performance.now(); update(dt * TS); draw(dt * TS); const t1 = performance.now();
  perf.n++; perf.sum += t1 - t0; perf.max = Math.max(perf.max, t1 - t0);
  requestAnimationFrame(frame);
}
requestAnimationFrame((t) => { last = t; frame(t); });

// ---------- test hooks (checks only) ----------
window.__eu = {
  timeScale: (x) => { TS = Math.max(0, +x || 0); },
  noRender: (on) => { NORENDER = !!on; },                          // test-only: run the frame logic without drawing (the catch hunt)
  lastCatch: () => (V.lastCatch == null ? null : V.lastCatch),
  // test-only: the QB's ball against his throwing hand (yards): d = drawn ball to palm, back = palm ahead (+) / behind (-) his spot along his facing
  qbBall() {
    const md = offM[0].model, q = G && G.off[0]; if (!md || !md.hand || !q) return null;
    const p = palmPos(md, new THREE.Vector3()), one = md.one && md.one.name === 'throw' ? md.one : null, f = M0yaw();
    return { d: +ball.position.distanceTo(p).toFixed(3), back: +((p.x - q.x) * Math.sin(f) + (p.z - q.y) * Math.cos(f)).toFixed(3), vis: ball.visible, clipT: one ? +one.t.toFixed(3) : null, wind: !!(one && one.wind), rel: V.rel && G.ball.state === 'air' ? V.rel.done : null, state: G.ball.state, bt: G.ball.t != null ? +G.ball.t.toFixed(3) : null };
  },
  // test-only: where the drawn ball is against receiver i's sockets (metres); h = ball centre above the turf
  ballProbe(i) {
    const M = offM[i], md = M && M.model, w = new THREE.Vector3(), p = ball.position, m = 0.9144;
    const dist = (s) => (s ? wp(s, w).distanceTo(p) * m : null);
    return { vis: ball.visible, h: +(p.y * m).toFixed(3), x: p.x, y: p.z, dH: md ? dist(md.sockH) : null, dC: md ? dist(md.sockC) : null, clip: md && md.cur ? md.cur.getClip().name : null, one: md && md.one ? md.one.name : null, hold: md ? md.hold : null };
  },
  rig: (i, off = true) => (off ? offM : defM)[i],                  // test-only: one player's model (the foot-slip probe)
  step: (dt) => { update(dt); draw(dt); },                         // test-only: one exact frame (film capture, with timeScale(0))
  // test-only: a clip's own deepest head-over-hips gap and lowest hips (game yards), posed on a spare copy of the player
  clipPose(n) {
    const src = offM[0].model && offM[0].model.inst, clip = MODEL.clips[n]; if (!src || !clip) return null;
    const c = SkeletonUtils.clone(src); c.position.set(0, 0, 0); c.rotation.set(0, 0, 0);
    const mx = new THREE.AnimationMixer(c), a = mx.clipAction(clip); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.play();
    const P = c.getObjectByName('pelvis'), H = c.getObjectByName('head') || c.getObjectByName('neck'), v = new THREE.Vector3(); let minGap = 9, minHip = 9;
    for (let t = 0; t <= clip.duration + 1e-6; t += 1 / 30) { mx.setTime(t); c.updateMatrixWorld(true); const hp = P.getWorldPosition(v).y, hd = H.getWorldPosition(v).y; minGap = Math.min(minGap, hd - hp); minHip = Math.min(minHip, hp); }
    mx.stopAllAction(); mx.uncacheRoot(c); return { minGap: +minGap.toFixed(3), minHip: +minHip.toFixed(3) };
  },
  THREE,
  // every player's pelvis and head height (game yards above the turf) and how far his neck is turned: the sink / spin probe
  pose: () => offM.concat(defM).map((M) => { const B = M.model && M.model.b; if (!B || !B.pelvis) return null; const a = B.pelvis.getWorldPosition(new THREE.Vector3()).y, h = B.head.getWorldPosition(new THREE.Vector3()).y; return [+a.toFixed(2), +h.toFixed(2)]; }),
  qbScreen: () => (G ? qbScreen() : null), qbHit: (x, y) => qbHit(x, y), met: () => ({ ...V.met }), resetMet: () => { V.met = { tilt: 0, side: 0, still: 0, stillWho: '', sep: 99 }; },
  power: () => ({ shown: !power.hidden, yd: $('#power-yd').textContent }), draw: () => ({ open: !$('#draw').hidden, routes: JSON.parse(JSON.stringify(DR.routes)), slot: DR.slot, sel: DR.sel }), drawPt: (x, y) => { const r = drawCv.getBoundingClientRect(); return { x: r.left + dfx(x), y: r.top + dfy(y) }; }, drawLos: () => DR.los, formation: () => S.formation(DR.los),
  get g() { return G; }, evlog: () => (V.evlog || []).slice(), contact: () => V.contact || null, loose: () => V.loose && { ...V.loose }, result: () => V.result, clips: () => offM.concat(defM).map((M) => (M.model && M.model.cur ? M.model.cur.getClip().name : null) + (M.model && M.model.one ? ':' + M.model.one.name : '')), demo: () => ({ on: DM.on, tick: DM.tick, end: DM.plan && DM.plan.endTick, shown: DM.shown.slice(), done: DM.done, td: DM.tdSeen, freeze: DM.freeze ? DM.freeze.cue.key : null }), guide: () => ({ on: GD.on, stage: GD.stage }), get paused() { return paused; }, animBad: () => V.animBad || 0, resetAnimBad: () => { V.animBad = 0; }, S, cam, start, get CAM() { return CAM; }, setCam, model: () => ({ ok: MODEL.ok, src: MODEL.src, clips: Object.keys(MODEL.clips), err: MODEL.err, playing: offM.concat(defM).map((M) => M.model && M.model.cur ? M.model.cur.getClip().name : null) }), hudBottom: () => HUDB, audio: () => ({ kit: !!KIT.entries, loaded: Object.keys(KIT.buf).length, loops: Object.keys(KIT.loops), muted, ctx: AC ? AC.state : 'none' }), fire: (evs) => onEvents(evs), toScreen, toField,
  perf() { const n = Math.max(1, perf.n), r = { quality: adapt.level, avg: perf.sum / n, max: perf.max, gl: perf.gl / n, js: (perf.sum - perf.gl) / n, calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; perf.n = 0; perf.sum = 0; perf.max = 0; perf.gl = 0; return r; },
  // the screen drag (from x0,y0) that throws to receiver i where he will be when the ball arrives
  aimDrag(i, x0, y0) {
    const q = G.off[0]; let tf = 0.8, pr = null;
    for (let k = 0; k < 4; k++) { pr = S.project(G, i, tf); tf = S.flightTime(Math.hypot(pr.x - q.x, pr.y - q.y)); }
    const f0 = toField(x0, y0); if (!f0) return null;
    const room = pullRoom({ x: x0, y: y0, f: f0 }), dx = pr.x - q.x, dy = pr.y - q.y, d = Math.hypot(dx, dy) || 1, L = yardsToPull(Math.min(d, S.MAX_THROW), room);
    const f1 = { x: f0.x - dx / d * L, y: f0.y - dy / d * L }, s1 = toScreen(f1.x, f1.y);
    return { x1: s1.x, y1: s1.y, land: pr };
  },
  // how many yards of length the camera shows across the screen at the middle of the field
  visibleLength() { const a = toField(0, H * 0.55), b = toField(W, H * 0.55); return a && b ? b.x - a.x : null; },
  // ---- round 4 (full game), test-only ----
  get full() { return F; }, FG, startFull,
  setBot: (fn) => { FX.bot = fn || null; },                        // fn(F, G) runs before every engine step (a bot-driven game)
  camT: () => camTarget(), fit: () => ({ ...FIT }), mirror: () => MIR.on,
  // every ring that shows, the YOU tag, the plates, the cards
  rings: () => ({ off: offM.map((M) => M.g.visible && M.ring.visible), def: defM.map((M) => M.g.visible && M.ring.visible), tgt: offM.map((M) => M.g.visible && M.tgt.visible) }),
  // where each model is drawn in the world (x, z yards) against the sim's spot: the mirror check
  drawn: () => { const v = new THREE.Vector3(); return { off: offM.map((M) => { M.g.getWorldPosition(v); return [+v.x.toFixed(3), +v.z.toFixed(3), +(M.g.position.x - (M.ox || 0)).toFixed(3), +(M.ox || 0).toFixed(3)]; }), def: defM.map((M) => { M.g.getWorldPosition(v); return [+v.x.toFixed(3), +v.z.toFixed(3), +(M.g.position.x - (M.ox || 0)).toFixed(3), +(M.ox || 0).toFixed(3)]; }), los: losLine.getWorldPosition(v).x, kits: offM.concat(defM).map((M) => M.kit) }; },
  bar: () => ({ eu: $('#s-eu').textContent, riv: $('#s-riv').textContent, clock: $('#clock').textContent, dnd: $('#dnd').textContent, label: $('#riv-l').textContent, h: hud.getBoundingClientRect().height, full: hud.classList.contains('full'), poss: hud.classList.contains('poss-riv') ? 'riv' : hud.classList.contains('poss-eu') ? 'eu' : '' }),
  plate: () => ({ shown: !fgPlate.hidden, k: $('#fgp-k').textContent, h: $('#fgp-h').textContent, s: $('#fgp-s').textContent, tap: !$('#fgp-go').hidden, kick: FX.kick }),
  dcards: () => ({ shown: !dcards.hidden, pressed: dcardEls.filter((e) => e.getAttribute('aria-pressed') === 'true').map((e) => e.dataset.card), rect: (() => { const r = dcards.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; })(), clock: $('#dclock').textContent }),
  you: () => ({ shown: !youtag.hidden, flash: FX.flash, user: F ? F.user : -1 }), defGuide: () => ({ ...DG }), pauseGame, resumeGame, quitGame, kitOf: (i, off = true) => (off ? offM : defM)[i].kit
};
