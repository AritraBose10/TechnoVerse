import { runInstanceCull } from "/instcull.js";
import * as THREE from "three";
import RAPIER from "/vendor/rapier.es.js";
import { createDriving } from "/drive.js";
import { buildWorld } from "/world.js";
import { buildClearance } from "/clearance.js";
import { loadLandmarks, landmarkPoints } from "/landmarks.js";
import { createMinimap } from "/minimap.js";
import { loadCharacterKit, loadCrowdBody, loadAvatarBody, loadPolo, makeCharacter } from "/character.js";
import { vehiclesReady } from "/vehicles.js";
import { buildBicycle, newRide, stepBike, BICYCLE_KINDS } from "/bicycle.js";
import { buildDaylight } from "/daylight.js";
import { newHuman, stepHuman, pushHuman, landHuman, GETUP_TIME, fallLimbs } from "/humanphys.js";
import { buildMotorcycle, MOTORCYCLE_KINDS, MOTORCYCLE_DESIGNS, makeEngineSound, setMotorcycleNight } from "/motorcycle.js";
import { buildTraffic } from "/traffic.js";
import { buildPeople } from "/people.js";
import { createTrack, pushSample, sampleTrack } from "/interp.js";
import { loadCrowdBodies, crowdBodies } from "/crowdbodies.js";
import { EffectComposer } from "/vendor/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "/vendor/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "/vendor/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "/vendor/jsm/postprocessing/OutputPass.js";
import { createLook } from "/look.js";

await RAPIER.init(); // loads the physics engine (WebAssembly)

// ---------- Settings ----------
const CHAT_BUBBLE_MS = 5000;
const VOICE_CONNECT = 20; // metres: start a voice link when closer than this
const VOICE_DROP = 26; // metres: drop the link when farther than this
const NEARBY_RANGE = 20; // metres: who shows in the "Nearby" list
const MAX_VOICE_PEERS = 8; // direct browser-to-browser links; keep small
const WALK_SPEED = 1.9; // a relaxed human walk, metres a second
const RUN_SPEED = 4.8; // a steady run
const GRAVITY = 9.81; // real gravity: jumps and falls take the time they take in life
// A person standing still clears about 45 cm with a two-footed jump; off a run, a little more.
const JUMP_HEIGHT = { stand: 0.45, run: 0.55 };
const STEP = 1 / 60; // physics runs at a fixed 60 steps a second
const BODY_HALF = 0.5; // capsule: half height of the straight part
const BODY_RADIUS = 0.4;
const BODY_CENTRE = BODY_HALF + BODY_RADIUS; // centre of the capsule above the feet
// Replaced by the server's list (which adds a TURN relay when one is configured) on joining voice.
let iceServers = [{ urls: "stun:stun.l.google.com:19302" }];
const COLORS = ["#4f7cff", "#ff6b6b", "#2ec4a6", "#ffb53d", "#b072ff", "#ff7ab8"];

const $ = (sel) => document.querySelector(sel);

// ---------- Scene ----------
const canvas = $("#scene");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
// Capped at 1.25: integrated graphics pay for every pixel rendered
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25));
const SHADOW_RANGE = 110; // metres: static shadow casters further out are switched off
const CHUNK_HALF = 150; // chunks are 300 m wide (world.js); distances are to the chunk centre
const CHUNK_RANGE = 800; // m; fog (FogExp2 0.0026) has hidden everything by then.
let shadowTick = 0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.34;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.2, 1500);

// Soft light from the hazy sky plus a warm afternoon sun. The sun's shadow follows the player.
// The sky itself lights the scene (see world.js); this adds a little bounce from the ground.
const hemi = new THREE.HemisphereLight("#cfd9e2", "#9a927c", 0.35);
scene.add(hemi);
const sun = new THREE.DirectionalLight("#fff1dc", 3.6);
const SUN_OFFSET = new THREE.Vector3(55, 85, 35);
sun.castShadow = true;
// Picture quality: "high" adds soft contact shadows where surfaces meet (ambient occlusion) and
// sharper sun shadows. Phones start on "low". Override with ?q=high or ?q=low in the address.
const QUALITY = new URLSearchParams(location.search).get("q") || (matchMedia("(pointer:coarse)").matches ? "low" : "high");
const HIGH = QUALITY !== "low";
sun.shadow.mapSize.set(HIGH ? 4096 : 2048, HIGH ? 4096 : 2048);
sun.shadow.bias = -0.0003;
sun.shadow.normalBias = 0.04;
sun.shadow.radius = 2.5;
Object.assign(sun.shadow.camera, { left: -62, right: 62, top: 62, bottom: -62, near: 1, far: 260 });
sun.position.copy(SUN_OFFSET);
scene.add(sun, sun.target);

let composer = null;
let aoPass = null;
function draw() {
  if (composer) composer.render();
  else renderer.render(scene, camera);
}
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  if (composer) composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

// Text drawn on a canvas and shown as a sprite that always faces the camera.
function makeLabel(text, { size = 44, color = "#ffffff", bg = "rgba(16,24,36,.78)", height = 1 } = {}) {
  const c = document.createElement("canvas");
  const g = c.getContext("2d");
  const font = `600 ${size}px system-ui, sans-serif`;
  g.font = font;
  const w = Math.ceil(g.measureText(text).width) + size * 0.8;
  const h = Math.ceil(size * 1.45);
  c.width = w;
  c.height = h;
  g.font = font;
  g.fillStyle = bg;
  g.beginPath();
  g.roundRect(0, 0, w, h, h / 3);
  g.fill();
  g.fillStyle = color;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, w / 2, h / 2 + size * 0.04);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sprite.scale.set((height * w) / h, height, 1);
  sprite.renderOrder = 10;
  return sprite;
}
function disposeLabel(sprite) {
  sprite.material.map.dispose();
  sprite.material.dispose();
}

// ---------- World ----------
const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
world.timestep = STEP;
const campus = await (await fetch("/campus.json")).json();
const streetMode = new URLSearchParams(location.search).get("street");
const streetData = streetMode === "0" ? null : await (await fetch("/models/street/street-furniture.json")).json();
const tiuStreet = await (await fetch("/tiu-street.json")).json();
// Only suppress a generated building once its replacement has actually loaded.
const landmarkModels = new Map();
const __landmarkT0 = performance.now();
await loadLandmarks({ scene, campus, models: landmarkModels });
const __landmarkLoadMs = Math.round(performance.now() - __landmarkT0);
const __t0 = performance.now(), __heap0 = performance.memory ? performance.memory.usedJSHeapSize : 0;
const worldInfo = buildWorld({ RAPIER, scene, world, renderer, campus, makeLabel, landmarkModels, streetData, tiuStreet });
// Startup cost of the world, for deciding what to stream. ?fp=1 adds a fingerprint of every mesh (same number = same world).
window.__boot = {
  landmarkLoadMs: __landmarkLoadMs, buildWorldMs: Math.round(performance.now() - __t0), colliders: world.colliders.len(), sceneChildren: scene.children.length, buildings: campus.buildings.length,
  heapMB: performance.memory ? Math.round((performance.memory.usedJSHeapSize - __heap0) / 1e6) : null,
  fp: location.search.includes("fp=1") ? (() => { let f = 0, n = 0; scene.traverse((o) => { if (!o.isMesh) return; n++; const p = o.geometry.attributes.position; f += p.count + p.getX(0) + p.getY(0) + p.getZ(p.count - 1) + o.position.x + o.position.z; if (o.isInstancedMesh) { for (let i = 0; i < o.instanceMatrix.array.length; i += 997) f += o.instanceMatrix.array[i]; f += o.count; } }); return [n, Math.round(f * 100) / 100]; })() : undefined,
};
console.info("[boot]", JSON.stringify(window.__boot));
const minimap = createMinimap({ campus, getMe: () => me, getPlayers: () => players, getCamYaw: () => camYaw });
const { places, props, focus, entranceYaw, animate: animateWorld, captureReflections } = worldInfo;
// Clearance (clearance.js): everything you can see at body height along the street becomes a no-walk zone
// for the people, from the rendered geometry itself, before anything that moves exists. Fed to the navmesh
// below and used by people.js as the last word on where a body may stand. Handle: __tiu.clearance
const clearance = buildClearance({ RAPIER, world, scene, local: worldInfo.local, toLocal: worldInfo.toLocal, bounds: { x0: -135, x1: 155, z0: -12, z1: 33 }, skipMeshes: new Set(props.map((p) => p.mesh)) });
console.info("clearance:", clearance.stats);
// The walking navmesh and Detour crowd (nav.js): built from the fixed colliders in the background; the
// people wait for it. ?nav=1 also shows the mesh as a green overlay (debug view). Handle: __tiu.nav
let nav = null;
const bikes = []; // parked two-wheelers
let riding = null; // { bike, r }: the machine I am on
const bikeColliders = new Set(); // parked two-wheelers are not part of the mesh: they carve obstacles in it
const navDebug = new URLSearchParams(location.search).get("nav") === "1";
const navLoading = import("/nav.js").then(({ buildNav }) => buildNav({ RAPIER, world, local: worldInfo.local, toLocal: worldInfo.toLocal, scene, debug: navDebug, skip: (c) => bikeColliders.has(c.handle), extraBlocks: clearance.rects })).then((n) => {
  n.clearance = clearance;
  nav = n;
  if (navDebug) scene.add(n.debugMesh);
  for (const b of bikes) if (riding?.bike !== b && !b.navObs) bikeObstacle(b);
  return n;
});
if (HIGH) {
  composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 }));
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.addPass(new RenderPass(scene, camera));
  aoPass = new GTAOPass(scene, camera, innerWidth, innerHeight);
  aoPass.updateGtaoMaterial({ radius: 1.4, distanceExponent: 1.4, thickness: 1.2, scale: 1.4, samples: 12, screenSpaceRadius: false });
  aoPass.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
  aoPass.blendIntensity = 1.0;
  composer.addPass(aoPass);
  composer.addPass(new OutputPass());
  composer.setSize(innerWidth, innerHeight);
}

// My own body: a capsule moved by a character controller, so it walks up steps and
// ramps, slides along walls, falls with gravity and pushes loose objects.
const controller = world.createCharacterController(0.02);
controller.enableAutostep(0.3, 0.2, false); // a high kerb or a stair, not a knee-high wall
controller.enableSnapToGround(0.3);
controller.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
controller.setMinSlopeSlideAngle((35 * Math.PI) / 180);
controller.setApplyImpulsesToDynamicBodies(true);
controller.setCharacterMass(60);
const body = { rigid: null, collider: null, vy: 0, grounded: false, impact: 0 };

function spawnBody(x, y, z) {
  body.rigid = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y + BODY_CENTRE, z));
  body.collider = world.createCollider(RAPIER.ColliderDesc.capsule(BODY_HALF, BODY_RADIUS), body.rigid);
}
function placeBody(x, y, z) {
  body.rigid.setTranslation({ x, y: y + BODY_CENTRE, z }, true);
  body.vy = 0;
}
// One fixed physics step. vx and vz are the walking speed in metres a second.
// `launch` is the take-off speed (m/s) on the step the feet leave the ground, otherwise 0.
function stepPhysics(vx, vz, launch) {
  if (launch && body.grounded) body.vy = launch;
  body.vy -= GRAVITY * STEP;
  const wasGrounded = body.grounded;
  const vyBefore = body.vy;
  // people are not solid to the player (they step aside, see meetPlayer in people.js): their colliders are in group 2
  controller.computeColliderMovement(body.collider, { x: vx * STEP, y: body.vy * STEP, z: vz * STEP }, undefined, 0x00010001);
  body.grounded = controller.computedGrounded() && !(launch && body.vy > 0);
  if (body.grounded && !wasGrounded) body.impact = Math.max(0, -vyBefore); // speed at touchdown
  if (body.grounded && body.vy < 0) body.vy = 0;
  const move = controller.computedMovement();
  const t = body.rigid.translation();
  body.rigid.setNextKinematicTranslation({ x: t.x + move.x, y: t.y + move.y, z: t.z + move.z });
  world.step();
}

// ---------- Avatars ----------
const players = new Map(); // id -> avatar (other people)
let me = null; // my avatar
const muted = new Set(); // ids I muted (voice and chat)

function makeAvatar(info) {
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 1.2, 12), new THREE.MeshStandardMaterial({ color: info.color, roughness: 0.8 }));
  body.position.y = 0.95;
  const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.5, 10), new THREE.MeshStandardMaterial({ color: "#2c3440" }));
  legs.position.y = 0.25;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 16, 12), new THREE.MeshStandardMaterial({ color: "#d9a57e", roughness: 0.7 }));
  head.position.y = 1.9;
  const nose = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.16), new THREE.MeshStandardMaterial({ color: "#c08f6a" }));
  nose.position.set(0, 1.88, -0.36); // shows which way the avatar faces (-z is forward)
  body.castShadow = head.castShadow = true;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.06, 8, 24), new THREE.MeshBasicMaterial({ color: "#5be08a" }));
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 2.45;
  ring.visible = false;
  const tag = makeLabel(info.name, { height: 0.2 });
  tag.position.y = 2.6;
  group.add(body, legs, head, nose, ring, tag);
  const simple = [body, legs, head, nose];
  group.position.set(info.x, info.y || 0, info.z);
  group.rotation.y = info.ry;
  scene.add(group);
  return {
    ...info,
    group,
    ring,
    tag,
    simple,
    bubbleY: 2.98,
    tx: info.x,
    ty: info.y || 0,
    tz: info.z,
    try: info.ry,
    track: createTrack(info.x, info.y || 0, info.z, info.ry),
    vy: 0,
    bikeOn: info.bike | 0,
    tlean: info.lean || 0,
    bubble: null,
    bubbleUntil: 0,
    speaking: false,
    dist: Infinity,
  };
}
// Every player swaps the simple figure for the detailed animated character once it has loaded:
// the same body and TIU polo for everyone, each with their own animation.
let hero = null;
const kitLoading = loadCharacterKit(renderer).catch((err) => {
  console.warn("Could not load the detailed character; using the simple figure.", err);
  return null;
});
// The street's own life: traffic on both carriageways, and the people on the pavements and at
// the stalls (see traffic.js and people.js).
const streetLife = new URLSearchParams(location.search).get("life") !== "off";
const traffic = streetLife ? buildTraffic({ scene, world, RAPIER, local: worldInfo.local, phi: worldInfo.phi, kitLoading, quality: HIGH ? "high" : "low" }) : null;
const bodiesLoading = streetLife ? loadCrowdBodies(renderer, HIGH ? 12 : 8, HIGH ? 99 : 10) : null;
const crowd = streetLife ? buildPeople({ scene, world, RAPIER, local: worldInfo.local, phi: worldInfo.phi, spots: worldInfo.spots, kitLoading, bodiesLoading, traffic, quality: HIGH ? "high" : "low", camera, nav: navLoading }) : null;
// the real time of day in Salt Lake: sun, moon, sky, lamps (see daylight.js)
const daylight = buildDaylight({ scene, renderer, sun, hemi, sunOffset: SUN_OFFSET, worldInfo, traffic, high: HIGH, clockEl: document.getElementById("clock") });
const look = createLook({ THREE, scene, camera, renderer, high: HIGH, worldInfo, sun, hemi });
if (look.gradePass && composer) composer.addPass(look.gradePass);
let lastLocal = null;
// ---- the time of day: set by the player, not synced to the real time ----
const TIMES = [["Dawn", 6 * 60], ["Morning", 9 * 60 + 30], ["Noon", 12 * 60 + 30], ["Evening", 16 * 60 + 30], ["Sunset", 18 * 60], ["Night", 21 * 60], ["Midnight", 30]];
const timeSlider = $("#timeSlider");
function setClock(min) {
  min = ((Math.round(min) % 1440) + 1440) % 1440;
  daylight.setTime(`${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`);
  timeSlider.value = min;
  for (const b of $("#timePresets").children) b.setAttribute("aria-pressed", String(+b.dataset.m === min));
}
function stepTime() {
  const now = daylight.minutes();
  const next = TIMES.find(([, m]) => m > now + 1) || TIMES[0];
  setClock(next[1]);
}
for (const [name, m] of TIMES) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = name;
  b.dataset.m = m;
  b.addEventListener("click", () => setClock(m));
  $("#timePresets").append(b);
}
timeSlider.addEventListener("input", () => setClock(+timeSlider.value));
timeSlider.addEventListener("change", () => timeSlider.blur()); // so the arrow keys go back to the game
setClock(daylight.minutes());
let streetT = 0; // the street's own clock
function updateStreet(dt, pos) {
  if (!traffic) return;
  streetT += dt;
  const t = streetT;
  // me and the other players, in the street's frame: obstacles for drivers and walkers
  const [lx, lz] = worldInfo.toLocal(pos.x, pos.z);
  const vx = lastLocal ? (lx - lastLocal[0]) / Math.max(dt, 1e-3) : 0;
  const vz = lastLocal ? (lz - lastLocal[1]) / Math.max(dt, 1e-3) : 0;
  lastLocal = [lx, lz];
  const extra = [drive.active ? drive.streetExtra(lx, lz, vx, vz) : { x: lx, z: lz, r: riding ? 0.7 : 0.35, vx, vz, riding: Boolean(riding) }];
  for (const a of players.values()) {
    const [ax, az] = worldInfo.toLocal(a.group.position.x, a.group.position.z);
    extra.push({ x: ax, z: az, r: a.bikeOn ? 0.7 : 0.35, vx: 0, vz: 0 });
  }
  extra[0].horn = keys.has("KeyH") && (drive.active || Boolean(riding));
  // (parked bicycles and motorcycles are obstacles in the navmesh, see bikeObstacle)
  const onRoad = crowd.onRoad();
  for (const e of extra) if ((e.z > 8.4 && e.z < 15.4) || (e.z > 19.4 && e.z < 25.6)) onRoad.push({ x: e.x, z: e.z, vx: e.vx, w: e.w ?? (e.r > 0.5 ? 0.9 : 0.7) });
  for (const b of bikes) {
    if (riding?.bike === b) continue;
    const [bx, bz] = worldInfo.toLocal(b.x, b.z);
    if ((bz > 8.4 && bz < 15.4) || (bz > 19.4 && bz < 25.6)) onRoad.push({ x: bx, z: bz, vx: 0, w: 0.9 });
  }
  traffic.update(dt, onRoad, t, [lx, lz]);
  if (traffic.playerStruck) {
    // a moving vehicle has run into us: thrown the way it was going
    const s = traffic.playerStruck;
    traffic.playerStruck = null;
    if (riding && !seq && !crash && Math.abs(riding.r.v) < 3) {
      const f = new THREE.Vector3(1, 0, 0).applyQuaternion(s.veh.mesh.quaternion);
      const l = Math.hypot(f.x, f.z) || 1;
      riding.r.v = 0;
      crashIntoVehicle(s.veh, s.v * 0.7, null, "struck", { x: f.x / l, z: f.z / l });
    }
  }
  if (nav) nav.update(dt);
  crowd.update(dt, t, extra);
  cullStreet(dt, me.group.position);
  if (crowd.playerBump) {
    // walked or ran into someone: the player recoils (a nudge at a walk, thrown back at a run)
    const bump = crowd.playerBump;
    crowd.playerBump = null;
    if (!riding && !seq && !crash && bump.p && bump.p.group) {
      const me0 = me.group.position, pp = bump.p.group.position;
      const l = Math.hypot(me0.x - pp.x, me0.z - pp.z) || 1;
      const dv = bump.hard ? 0.85 * bump.sp : 0.3 * bump.sp;
      pushHuman(human, ((me0.x - pp.x) / l) * dv * 70, ((me0.z - pp.z) / l) * dv * 70);
    }
  }
  if (crowd.playerHit) {
    // rode into a pedestrian: slow, the bike stops; fast, the rider goes over the bars and the pedestrian is knocked flying
    const h = crowd.playerHit;
    crowd.playerHit = null;
    if (riding && !seq && !crash) {
      const v0 = riding.r.v;
      if (Math.abs(v0) > 2.5 && h.p && h.p.group) {
        const me0 = me.group.position, pp = h.p.group.position;
        const l = Math.hypot(me0.x - pp.x, me0.z - pp.z) || 1;
        riding.r.v = 0;
        crashIntoVehicle(null, v0, { x: (me0.x - pp.x) / l, y: 0, z: (me0.z - pp.z) / l }, "person");
        return;
      }
      riding.r.v = 0;
    }
  }
}
// Someone else on a bike: a lighter copy of the bike under their figure, leaning as they lean.
function showRemoteBike(a, dt, roll) {
  if (a.bikeOn && a.bikeCode !== a.bikeOn) {
    // which machine they are on (see RIDE_KINDS); built the first time, rebuilt if they change
    if (a.bikeModel) a.bikeRig.remove(a.bikeModel.group);
    a.bikeCode = a.bikeOn;
    a.bikeModel = buildRide(a.bikeOn, { detail: false });
    if (!a.bikeRig) {
      a.bikeRig = new THREE.Group();
      a.group.add(a.bikeRig);
      for (const part of a.simple) {
        part.userData.baseY = part.position.y;
        a.bikeRig.attach(part);
      }
      a.lean = 0;
      a.crank = 0;
    }
    a.bikeRig.add(a.bikeModel.group);
  }
  if (!a.bikeModel) return;
  if (a.char) {
    const holder = a.char.model;
    const want = a.bikeOn ? a.bikeRig : a.group;
    if (holder.parent !== want) want.add(holder);
  }
  a.bikeModel.group.visible = Boolean(a.bikeOn);
  if (a.char && a.helmetOn !== Boolean(a.bikeOn && a.bikeModel.spec.motor)) {
    a.helmetOn = Boolean(a.bikeOn && a.bikeModel.spec.motor);
    a.char.showGear("helmet", a.helmetOn);
  }
  for (const part of a.simple) part.position.y = part.userData.baseY + (a.bikeOn ? 0.45 : 0); // seated on the saddle
  a.lean += ((a.bikeOn ? a.tlean : 0) - a.lean) * (1 - Math.exp(-dt * 8));
  a.bikeRig.rotation.z = -a.lean;
  if (a.bikeOn) {
    a.crank += roll / a.bikeModel.spec.wheelRadius / a.bikeModel.spec.gear;
    a.bikeModel.pose({ roll, crankAngle: a.crank });
  }
}
// Players wear a photographic body in a short-sleeved collared shirt, dyed and printed as the
// chosen T-shirt (see dressRocketboxShirt in character.js); the older stylised body is the
// fallback if it cannot load. A MetaHuman replaces this when it is ready.
const playerKitLoading = loadCrowdBody(renderer, "/models/people/Male_Adult_16.glb").catch((err) => {
  console.warn("Could not load the player body; using the older one.", err);
  return null;
});
// Reboot uses the black SoF body with its decal hidden until it gets a dedicated artist export.
const AVATARS = { tiu: "/models/avatars/avatar_tiu.glb", sof: "/models/avatars/avatar_sof.glb", reboot: "/models/avatars/avatar_sof.glb" };
const HERO_AVATARS = { tiu: "/models/avatars/avatar_tiu_hero.glb", sof: "/models/avatars/avatar_sof_hero.glb", reboot: "/models/avatars/avatar_sof_hero.glb" };
const avatarKits = {};
const heroAvatarKits = {};
// TechnoVerse avatars are the default; ?avatar=0 keeps the Rocketbox fallback available for comparisons.
const USE_AVATARS = new URLSearchParams(location.search).get("avatar") !== "0";
const avatarKit = (shirt) =>
  USE_AVATARS && AVATARS[shirt] ? (avatarKits[shirt] ||= loadAvatarBody(renderer, AVATARS[shirt]).catch((err) => { console.warn("Could not load the avatar", shirt, err); return null; })) : Promise.resolve(null);
const heroAvatarKit = (shirt) =>
  USE_AVATARS && HERO_AVATARS[shirt] ? (heroAvatarKits[shirt] ||= loadAvatarBody(renderer, HERO_AVATARS[shirt], { detail: true }).catch((err) => { console.warn("Could not load the detailed avatar", shirt, err); return null; })) : Promise.resolve(null);
const avatarLoading = avatarKit("tiu"); // the first screen's default
async function attachCharacter(a, mine = false) {
  // The local body stays close to the camera, so it earns the denser mesh and physical materials.
  const kit = (mine && (await heroAvatarKit(a.shirt))) || (await avatarKit(a.shirt)) || (await playerKitLoading) || (await kitLoading);
  if (!kit || a.removed) return;
  const polo = kit.kind === "rocketbox" ? await loadPolo(a.shirt) : null;
  if (a.removed) return;
  const c = makeCharacter(kit, { uniform: true, shirt: a.shirt, polo, gear: [...(polo || kit.kind === "tv" ? [] : [{ kind: "polocollar", color: a.shirt === "reboot" ? "#141416" : "#14203f" }]), { kind: "helmet", color: mine ? "#1b1d22" : ["#1b1d22", "#c41e24", "#e8e8e8", "#1e3a8a"][a.id.length % 4] }] });
  c.showGear("helmet", false); // worn on a motorcycle
  a.char = c;
  if (mine) {
    hero = c;
    window.__heroModel = hero.model; // for checking the character in the console
  }
  for (const part of a.simple) part.visible = false;
  (a.bikeOn && a.bikeRig ? a.bikeRig : a.group).add(c.model);
  a.tag.position.y = 2.02;
  a.ring.position.y = 2.02;
  a.ring.scale.setScalar(0.7);
  a.bubbleY = 2.32;
}
const JUMP_PHASES = [null, "prep", "air", "land"];
// ---------- Greetings between people ----------
// 1 nomoshkar (palms together), 2 a wave, 3 a handshake. Others see yours; when someone beside
// you offers a hand, your character takes it.
const GREETINGS = [null, "namaste", "wave", "handshake"];
const myGreet = { code: 0, until: 0, cool: 0 };
const _hand = new THREE.Vector3();
const _g = {};
function partnerOf(a) {
  // whoever stands closest to this person, within arm's reach
  let best = null;
  let bd = 2.0;
  for (const o of [me, ...players.values()]) {
    if (!o || o === a) continue;
    const d = Math.hypot(o.group.position.x - a.group.position.x, o.group.position.z - a.group.position.z);
    if (d < bd && d > 0.25) {
      bd = d;
      best = o;
    }
  }
  return best;
}
function greet(code, answering = false, ms = 0) {
  if (!me || riding) return;
  const now = performance.now();
  if (code === 3 && !partnerOf(me)) {
    if (!answering) logLine("Step up to someone to shake hands.", true);
    return;
  }
  Object.assign(myGreet, { code, until: now + (ms || (code === 2 ? 2200 : 2600)) });
  if (!answering && crowd && me.group) crowd.greetBack(me.group.position.x, me.group.position.z, code);
}

// ---------- Ask the way (Y): walk up to someone, pick a landmark; they point and a pin goes on your map ----------
const askPoints = landmarkPoints(campus);
let askBox = null;
function closeAsk() {
  if (!askBox) return;
  askBox.remove();
  askBox = null;
  removeEventListener("keydown", askKeys, true);
}
function askKeys(e) {
  if (e.code === "Escape") closeAsk();
  else if (/^Digit[1-9]$/.test(e.code) && askBox) askBox.children[+e.code.slice(5)]?.click();
  else return;
  e.stopImmediatePropagation();
  e.preventDefault();
}
function openAsk() {
  if (askBox || !me || riding || !crowd || drive.active) return;
  const mx = me.group.position.x, mz = me.group.position.z;
  const who = crowd.nearestTalker(mx, mz, 3.4);
  if (!who) return logLine("Nobody close enough to ask. Walk up to someone first.", true);
  const list = askPoints.map((l) => ({ ...l, d: Math.hypot(l.x - mx, l.z - mz) })).sort((a, b) => a.d - b.d).slice(0, 9);
  askBox = document.createElement("div");
  askBox.style.cssText = "position:fixed;left:50%;bottom:22%;transform:translateX(-50%);background:rgba(18,20,26,.92);color:#fff;font:14px system-ui;padding:10px;border-radius:10px;z-index:50;min-width:260px";
  const head = document.createElement("div");
  head.textContent = "Excuse me, how do I get to…  (1-9, Esc)";
  head.style.cssText = "opacity:.7;margin:0 4px 6px";
  askBox.append(head);
  list.forEach((l, i) => {
    const b = document.createElement("div");
    b.textContent = `${i + 1}. ${l.name}  ·  ${Math.round(l.d / 10) * 10} m`;
    b.style.cssText = "padding:5px 8px;border-radius:6px;cursor:pointer";
    b.onmouseenter = () => (b.style.background = "rgba(255,255,255,.14)");
    b.onmouseleave = () => (b.style.background = "");
    b.onclick = () => {
      closeAsk();
      crowd.pointTo(who, mx, mz, l.x, l.z);
      minimap.setWaypoint(l.x, l.z);
      const dir = ["east", "south-east", "south", "south-west", "west", "north-west", "north", "north-east"][Math.round(Math.atan2(l.z - mz, l.x - mx) / (Math.PI / 4) + 8) % 8];
      logLine(`"${l.name}? That way, ${dir}, about ${Math.round(l.d / 10) * 10} m." Pin dropped on your map.`, true);
    };
    askBox.append(b);
  });
  document.body.append(askBox);
  addEventListener("keydown", askKeys, true);
}
function greetingOf(a, now) {
  const code = a === me ? (now < myGreet.until ? myGreet.code : 0) : a.gest || 0;
  for (const k in _g) delete _g[k];
  if (!code) return _g;
  _g[GREETINGS[code]] = 1;
  if (code === 3) {
    const other = partnerOf(a);
    if (other) {
      // hands meet halfway between the two, at about waist-to-chest height
      _hand.copy(a.group.position).add(other.group.position).multiplyScalar(0.5);
      _hand.y += 1.02;
      _g.at = _hand;
      // turn to face them
      const want = Math.atan2(-(other.group.position.x - a.group.position.x), -(other.group.position.z - a.group.position.z));
      if (a === me && Math.hypot(vel.x, vel.z) < 0.3) me.group.rotation.y = lerpAngle(me.group.rotation.y, want, 0.2);
    }
  }
  return _g;
}
const _r = { saddle: new THREE.Vector3(), gripL: new THREE.Vector3(), gripR: new THREE.Vector3(), pedalL: new THREE.Vector3(), pedalR: new THREE.Vector3(), groundL: new THREE.Vector3(), groundR: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3(), back: new THREE.Vector3() };
// Someone else's character, animated from what the network tells us: how fast they move, whether
// they are jumping, riding, talking.
function animateRemote(a, dt, moved, turned, now) {
  const c = a.char;
  if (!c) return;
  const speed = moved / Math.max(dt, 1e-3);
  a.spd = (a.spd || 0) + (Math.min(speed, 9) - (a.spd || 0)) * (1 - Math.exp(-dt * 6));
  if (a.dist > 70) return; // too far to see the detail; keep the cost down
  let talk = 0;
  if (a.speaking) talk = 0.3 + 0.3 * Math.abs(Math.sin(now / 90 + a.id.length));
  else if (a.bubble && now - (a.bubbleUntil - CHAT_BUBBLE_MS) < 1600) talk = 0.25 + 0.25 * Math.sin(now / 55) * Math.sin(now / 23);
  if (a.bikeOn && a.bikeModel) {
    a.group.updateMatrixWorld(true);
    const m = a.bikeModel;
    m.saddle.getWorldPosition(_r.saddle);
    m.grips[0].getWorldPosition(_r.gripL);
    m.grips[1].getWorldPosition(_r.gripR);
    m.pedals[1].getWorldPosition(_r.pedalL);
    m.pedals[0].getWorldPosition(_r.pedalR);
    const q = a.bikeRig.getWorldQuaternion(new THREE.Quaternion());
    _r.right.set(1, 0, 0).applyQuaternion(q);
    _r.up.set(0, 1, 0).applyQuaternion(q);
    _r.back.set(0, 0, 1).applyQuaternion(q);
    a.group.localToWorld(_r.groundL.set(-0.36, 0.1, 0.12));
    a.group.localToWorld(_r.groundR.set(0.36, 0.1, 0.12));
    c.update(dt, { speed: 0, grounded: true, turnRate: 0, facing: a.group.rotation.y, ride: { ..._r, crank: a.bikeModel.spec.motor ? 0.6 : a.crank, effort: a.bikeModel.spec.motor ? 0.1 : Math.min(1, a.spd / 7), footDown: a.spd < 0.3 ? 1 : 0, backing: 0, backDist: 0, posture: a.bikeModel.spec.posture } });
    return;
  }
  const phase = JUMP_PHASES[a.jump || 0];
  c.update(dt, {
    speed: phase === "air" ? a.spd : a.spd < 0.15 ? 0 : a.spd,
    grounded: phase !== "air",
    jump: { phase, t: phase === "prep" ? 0.5 : 0, crouch: a.crouch || 0, run: a.spd > 2.5 ? 1 : 0, vy: a.vy, launchV: 3 },
    turnRate: turned / Math.max(dt, 1e-3),
    facing: a.group.rotation.y,
    lookAt: null,
    talk,
    friendly: false,
    gesture: greetingOf(a, now),
    groundAt: a.dist < 25 ? groundAt : null,
  });
}
function removeAvatar(a) {
  a.removed = true;
  scene.remove(a.group);
  a.group.traverse((o) => {
    if (o.isSprite) disposeLabel(o);
    else if (o.isMesh) {
      o.geometry.dispose();
      o.material.dispose();
    }
  });
}
function showBubble(a, text) {
  if (a.bubble) {
    a.group.remove(a.bubble);
    disposeLabel(a.bubble);
  }
  const short = text.length > 48 ? text.slice(0, 47) + "…" : text;
  a.bubble = makeLabel(short, { height: 0.28, color: "#14202e", bg: "rgba(255,255,255,.95)" });
  a.bubble.position.y = a.bubbleY;
  a.group.add(a.bubble);
  a.bubbleUntil = performance.now() + CHAT_BUBBLE_MS;
}

// ---------- Network ----------
let ws = null;
let chatRange = 15;
const sendMsg = (msg) => ws && ws.readyState === 1 && ws.send(JSON.stringify(msg));

// ---------- Entering loader (between "Enter campus" and spawning) ----------
let joining = false;
let autoResuming = false;
let enTimer = 0;
const EN_STAGES = ["Connecting to the campus…", "Finding your spot…", "Putting on your shirt…", "Stepping outside…"];
function setEntering(on, name) {
  clearInterval(enTimer);
  const btn = $("#enterBtn");
  document.body.classList.toggle("entering", on);
  $("#entering").setAttribute("aria-hidden", on ? "false" : "true");
  btn.classList.toggle("busy", on);
  if (on) {
    btn.disabled = true;
    $("#enName").textContent = name ? `Welcome, ${name}` : "";
    let i = 0;
    const st = $("#enStage");
    st.textContent = EN_STAGES[0];
    enTimer = setInterval(() => {
      i = Math.min(i + 1, EN_STAGES.length - 1);
      st.style.opacity = 0;
      setTimeout(() => { st.textContent = EN_STAGES[i]; st.style.opacity = 1; }, 220);
    }, 1400);
  } else {
    btn.disabled = false;
    joining = false;
  }
}
function joinFailed(text) {
  $("#joinError").textContent = text;
  $("#join").hidden = false;
  $("#join").style.display = "";
  document.body.classList.remove("playing");
  autoResuming = false;
  setEntering(false);
}

function connect(profile) {
  ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
  ws.onopen = () => sendMsg({ t: "join", ...profile });
  ws.onerror = () => joinFailed("Could not reach the server.");
  ws.onclose = () => {
    if (!me) { if (joining) joinFailed("Lost the connection. Try again."); return; }
    logLine("Disconnected from the server. Reload the page to rejoin.", true);
    for (const id of [...peers.keys()]) closePeer(id);
  };
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    switch (msg.t) {
      case "welcome":
        chatRange = msg.chatRange;
        me = makeAvatar(msg.you);
        spawnBody(msg.you.x, 0, msg.you.z);
        const restored = autoResuming ? restoreWorldState() : null;
        const characterReady = attachCharacter(me, true);
        if (restored?.ride) characterReady.then(() => restoreRideState(restored)).catch((err) => console.warn("Could not restore the ride", err));
        if (!restored) camYaw = msg.you.ry;
        for (const p of msg.players) {
          const a = makeAvatar(p);
          players.set(p.id, a);
          attachCharacter(a);
        }
        document.body.classList.add("playing"); // the canvas fades in, the join screen and its flyover go
        if (autoResuming) { document.body.classList.remove("booting"); autoResuming = false; }
        $("#join").hidden = true;
        $("#join").style.display = "none";
        $("#hud").hidden = false;
        setTimeout(() => setEntering(false), 700); // let the first frames draw under the loader, then fade it
        logLine(`Welcome, ${me.name}. Messages reach people within ${chatRange} m.`, true);
        break;
      case "full":
        joinFailed("The campus is full right now. Try again soon.");
        break;
      case "joined":
        {
          const a = makeAvatar(msg.player);
          players.set(msg.player.id, a);
          attachCharacter(a);
        }
        break;
      case "left": {
        const a = players.get(msg.id);
        if (a) removeAvatar(a);
        players.delete(msg.id);
        closePeer(msg.id);
        break;
      }
      case "snap":
        for (const [id, x, y, z, ry, bk, lean, jump, crouch, gest] of msg.p) {
          const a = players.get(id);
          if (a) pushSample(a.track, x, y, z, ry, performance.now());
          if (a) Object.assign(a, { tx: x, ty: y, tz: z, try: ry, bikeOn: bk | 0, tlean: lean || 0, jump: jump || 0, crouch: crouch || 0, gest: gest || 0 });
        }
        break;
      case "chat": {
        if (muted.has(msg.from)) break;
        const a = msg.from === me.id ? me : players.get(msg.from);
        if (a) showBubble(a, msg.text);
        logChat(msg.name, msg.text);
        break;
      }
      case "voice": {
        const a = players.get(msg.id);
        if (a) a.voice = msg.on;
        if (!msg.on) closePeer(msg.id);
        break;
      }
      case "signal":
        onSignal(msg.from, msg.data);
        break;
    }
  };
}

// ---------- Chat UI ----------
const chatLog = $("#chatLog");
function addLine(node) {
  chatLog.append(node);
  while (chatLog.children.length > 60) chatLog.firstChild.remove();
  chatLog.scrollTop = chatLog.scrollHeight;
}
function logLine(text, sys = false) {
  const d = document.createElement("div");
  if (sys) d.className = "sys";
  d.textContent = text;
  addLine(d);
}
function logChat(name, text) {
  const d = document.createElement("div");
  const b = document.createElement("b");
  b.textContent = name + ": ";
  d.append(b, text);
  addLine(d);
}
$("#chatForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = $("#chatInput");
  const text = input.value.trim();
  if (text) sendMsg({ t: "chat", text });
  input.value = "";
  input.blur();
});

// ---------- Voice ----------
// Each nearby pair of players gets a direct audio link (WebRTC). The sound of each
// person is placed at their position in the 3D world, so it fades with distance and
// comes from the correct side.
const voice = { on: false, ctx: null, stream: null, track: null, talking: false, analyser: null };
const peers = new Map(); // id -> { pc, panner, gain, analyser, audioEl, pending: [], hasRemote }
const levelBuf = new Uint8Array(256);

function level(analyser) {
  analyser.getByteTimeDomainData(levelBuf);
  let sum = 0;
  for (let i = 0; i < levelBuf.length; i++) {
    const v = (levelBuf[i] - 128) / 128;
    sum += v * v;
  }
  return Math.sqrt(sum / levelBuf.length);
}

async function joinVoice() {
  try {
    voice.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch {
    $("#voiceHint").textContent = "Microphone was blocked. Allow it in your browser and try again.";
    return;
  }
  try {
    const res = await fetch("/ice", { cache: "no-store" });
    const list = (await res.json()).iceServers;
    if (Array.isArray(list) && list.length) iceServers = list;
  } catch {
    // Keep the STUN-only default; voice still works on open networks.
  }
  voice.ctx = voice.ctx || new (window.AudioContext || window.webkitAudioContext)();
  await voice.ctx.resume();
  voice.track = voice.stream.getAudioTracks()[0];
  voice.track.enabled = false; // push-to-talk: silent until you hold the button
  voice.analyser = voice.ctx.createAnalyser();
  voice.analyser.fftSize = 256;
  voice.ctx.createMediaStreamSource(voice.stream).connect(voice.analyser);
  voice.on = true;
  sendMsg({ t: "voice", on: true });
  $("#voiceJoin").textContent = "Leave voice";
  $("#voiceJoin").classList.add("on");
  $("#talk").hidden = false;
  $("#voiceHint").textContent = "You can hear people nearby. Hold V or the button to talk.";
}
function leaveVoice() {
  voice.on = false;
  setTalking(false);
  sendMsg({ t: "voice", on: false });
  for (const id of [...peers.keys()]) closePeer(id);
  voice.stream?.getTracks().forEach((t) => t.stop());
  voice.stream = voice.track = voice.analyser = null;
  $("#voiceJoin").textContent = "🎙 Join voice";
  $("#voiceJoin").classList.remove("on");
  $("#talk").hidden = true;
  $("#voiceHint").textContent = "Voice is off. Nobody can hear you.";
}
function setTalking(on) {
  if (!voice.track || voice.talking === on) return;
  voice.talking = on;
  voice.track.enabled = on;
  $("#talk").classList.toggle("live", on);
  $("#talk").textContent = on ? "Talking…" : "Hold to talk (V)";
}
$("#ride").addEventListener("click", () => toggleRide());
for (const b of document.querySelectorAll("#greet button")) b.addEventListener("click", () => greet(+b.dataset.g));
$("#voiceJoin").addEventListener("click", () => (voice.on ? leaveVoice() : joinVoice()));
const talkBtn = $("#talk");
talkBtn.addEventListener("pointerdown", (e) => {
  talkBtn.setPointerCapture(e.pointerId);
  setTalking(true);
});
for (const ev of ["pointerup", "pointercancel"]) talkBtn.addEventListener(ev, () => setTalking(false));

function createPeer(id) {
  const pc = new RTCPeerConnection({ iceServers });
  const peer = { pc, panner: null, gain: null, analyser: null, audioEl: null, pending: [], hasRemote: false };
  peers.set(id, peer);
  pc.addTrack(voice.track, voice.stream);
  pc.onicecandidate = (e) => e.candidate && sendMsg({ t: "signal", to: id, data: { ice: e.candidate } });
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "failed" || pc.connectionState === "closed") closePeer(id);
  };
  pc.ontrack = (e) => {
    if (peer.panner) return;
    const stream = e.streams[0] || new MediaStream([e.track]);
    // Chrome only feeds a remote stream into Web Audio if it is also attached to a media element.
    peer.audioEl = new Audio();
    peer.audioEl.muted = true;
    peer.audioEl.srcObject = stream;
    peer.audioEl.play().catch(() => {});
    const src = voice.ctx.createMediaStreamSource(stream);
    peer.analyser = voice.ctx.createAnalyser();
    peer.analyser.fftSize = 256;
    peer.panner = new PannerNode(voice.ctx, {
      panningModel: "HRTF",
      distanceModel: "linear",
      refDistance: 3,
      maxDistance: VOICE_CONNECT + 2,
      rolloffFactor: 1,
    });
    peer.gain = voice.ctx.createGain();
    peer.gain.gain.value = muted.has(id) ? 0 : 1;
    src.connect(peer.analyser);
    src.connect(peer.panner).connect(peer.gain).connect(voice.ctx.destination);
  };
  return peer;
}
function closePeer(id) {
  const peer = peers.get(id);
  if (!peer) return;
  peers.delete(id);
  peer.pc.onconnectionstatechange = null;
  peer.pc.close();
  peer.gain?.disconnect();
  if (peer.audioEl) peer.audioEl.srcObject = null;
  const a = players.get(id);
  if (a) a.speaking = a.ring.visible = false;
}
async function callPeer(id) {
  const peer = createPeer(id);
  try {
    await peer.pc.setLocalDescription(await peer.pc.createOffer());
    sendMsg({ t: "signal", to: id, data: { sdp: peer.pc.localDescription } });
  } catch {
    closePeer(id);
  }
}
async function onSignal(from, data) {
  if (!voice.on || !data) return;
  let peer = peers.get(from);
  try {
    if (data.sdp?.type === "offer") {
      if (peer) closePeer(from);
      peer = createPeer(from);
      await peer.pc.setRemoteDescription(data.sdp);
      peer.hasRemote = true;
      await peer.pc.setLocalDescription(await peer.pc.createAnswer());
      sendMsg({ t: "signal", to: from, data: { sdp: peer.pc.localDescription } });
    } else if (data.sdp?.type === "answer" && peer) {
      await peer.pc.setRemoteDescription(data.sdp);
      peer.hasRemote = true;
    } else if (data.ice && peer) {
      if (!peer.hasRemote) peer.pending.push(data.ice);
      else await peer.pc.addIceCandidate(data.ice);
      return;
    } else return;
    for (const ice of peer.pending.splice(0)) await peer.pc.addIceCandidate(ice);
  } catch {
    closePeer(from);
  }
}

// Decide who to link with, a few times a second. The player with the smaller id makes the call.
function updateVoiceLinks() {
  if (!voice.on) return;
  for (const [id, peer] of peers) {
    const a = players.get(id);
    if (!a || !a.voice || a.dist > VOICE_DROP) closePeer(id);
  }
  const wanted = [...players.values()]
    .filter((a) => a.voice && a.dist < VOICE_CONNECT && !peers.has(a.id) && me.id < a.id)
    .sort((a, b) => a.dist - b.dist);
  for (const a of wanted) {
    if (peers.size >= MAX_VOICE_PEERS) break;
    callPeer(a.id);
  }
}

function updateAudioPositions(yaw) {
  if (!voice.ctx) return;
  const L = voice.ctx.listener;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  if (L.positionX) {
    L.positionX.value = me.group.position.x;
    L.positionY.value = me.group.position.y + 1.8;
    L.positionZ.value = me.group.position.z;
    L.forwardX.value = fx;
    L.forwardY.value = 0;
    L.forwardZ.value = fz;
    L.upX.value = 0;
    L.upY.value = 1;
    L.upZ.value = 0;
  } else {
    L.setPosition(me.group.position.x, me.group.position.y + 1.8, me.group.position.z);
    L.setOrientation(fx, 0, fz, 0, 1, 0);
  }
  for (const [id, peer] of peers) {
    const a = players.get(id);
    if (!a || !peer.panner) continue;
    peer.panner.positionX.value = a.group.position.x;
    peer.panner.positionY.value = a.group.position.y + 1.8;
    peer.panner.positionZ.value = a.group.position.z;
    a.speaking = !muted.has(id) && level(peer.analyser) > 0.02;
    a.ring.visible = a.speaking;
  }
  if (voice.analyser) me.ring.visible = voice.talking && level(voice.analyser) > 0.02;
}

// ---------- Nearby list ----------
const nearbyList = $("#nearbyList");
function updateNearby() {
  const near = [...players.values()].filter((a) => a.dist <= NEARBY_RANGE).sort((a, b) => a.dist - b.dist);
  $("#nearbyEmpty").hidden = near.length > 0;
  $("#count").textContent = players.size + 1;
  nearbyList.replaceChildren(
    ...near.map((a) => {
      const li = document.createElement("li");
      const dot = document.createElement("span");
      dot.className = "dot" + (a.speaking ? " talk" : "");
      dot.style.background = a.color;
      const who = document.createElement("span");
      who.className = "who";
      who.textContent = `${a.voice ? "🎙 " : ""}${a.name} `;
      const small = document.createElement("small");
      small.textContent = `${a.dept ? a.dept + " · " : ""}${Math.round(a.dist)} m`;
      who.append(small);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = muted.has(a.id) ? "Muted" : "Mute";
      btn.setAttribute("aria-pressed", muted.has(a.id));
      btn.addEventListener("click", () => {
        muted.has(a.id) ? muted.delete(a.id) : muted.add(a.id);
        const peer = peers.get(a.id);
        if (peer?.gain) peer.gain.gain.value = muted.has(a.id) ? 0 : 1;
        updateNearby();
      });
      li.append(dot, who, btn);
      return li;
    }),
  );
  let best = places[0];
  for (const p of places) {
    if (Math.hypot(p.x - me.group.position.x, p.z - me.group.position.z) < Math.hypot(best.x - me.group.position.x, best.z - me.group.position.z)) best = p;
  }
  $("#place").textContent = best.name;
}

// ---------- Controls ----------
const keys = new Set();
const typing = () => ["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName);
addEventListener("keydown", (e) => {
  if (!me) return;
  if (typing()) {
    if (e.key === "Escape") document.activeElement.blur();
    return;
  }
  if (e.key === "Enter") {
    $("#chatInput").focus();
    e.preventDefault();
    return;
  }
  keys.add(e.code);
  if (drive.keydown(e)) { e.preventDefault(); return; } // E near a car, and every driving key while in one
  if (e.code === "Space") e.preventDefault();
  if (e.code === "KeyV") setTalking(true);
  if (e.code === "KeyE" && !e.repeat) toggleRide();
  if (e.code === "KeyF" && !e.repeat && me?.group) worldInfo.tiu?.useDoor?.(me.group.position.x, me.group.position.z); // F: open or close the nearest door
  if (e.code === "KeyT" && !e.repeat) stepTime();
  if (e.code === "KeyY" && !e.repeat) openAsk();
  if (!e.repeat && (e.code === "Digit1" || e.code === "Digit2" || e.code === "Digit3")) greet(+e.code.slice(5));
});
addEventListener("keyup", (e) => {
  keys.delete(e.code);
  if (e.code === "KeyV") setTalking(false);
});
addEventListener("blur", () => {
  keys.clear();
  setTalking(false);
});

let timeScale = 1; // slow motion for checking animation: __tiu.slow(0.2)
let debugCam = null; // set from the console with __tiu.cam(), for screenshots
let camYaw = 0; // 0 = camera looks toward -z (into the campus from the gate)
let camPitch = 0.3;
let camDist = 5.5;
let drag = null;
canvas.addEventListener("pointerdown", (e) => {
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  canvas.setPointerCapture(e.pointerId);
  document.activeElement?.blur?.();
});
canvas.addEventListener("pointermove", (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  camYaw -= (e.clientX - drag.x) * 0.006;
  camPitch = Math.max(-0.1, Math.min(1.2, camPitch + (e.clientY - drag.y) * 0.004));
  drag.x = e.clientX;
  drag.y = e.clientY;
});
for (const ev of ["pointerup", "pointercancel"]) canvas.addEventListener(ev, () => (drag = null));
canvas.addEventListener("wheel", (e) => {
  camDist = Math.max(2.5, Math.min(14, camDist + e.deltaY * 0.01));
}, { passive: true });

// Touch joystick
const stick = $("#stick");
const knob = stick.querySelector("i");
const stickVec = { x: 0, y: 0 };
function stickMove(e) {
  const r = stick.getBoundingClientRect();
  let x = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
  let y = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
  const len = Math.hypot(x, y);
  if (len > 1) {
    x /= len;
    y /= len;
  }
  stickVec.x = x;
  stickVec.y = y;
  knob.style.transform = `translate(${x * 32}px, ${y * 32}px)`;
}
stick.addEventListener("pointerdown", (e) => {
  stick.setPointerCapture(e.pointerId);
  stickMove(e);
});
stick.addEventListener("pointermove", (e) => stick.hasPointerCapture(e.pointerId) && stickMove(e));
for (const ev of ["pointerup", "pointercancel"]) {
  stick.addEventListener(ev, () => {
    stickVec.x = stickVec.y = 0;
    knob.style.transform = "";
  });
}

// Jump button (phones)
let jumpHeld = false;
const jumpBtn = $("#jump");
jumpBtn.addEventListener("pointerdown", (e) => {
  jumpBtn.setPointerCapture(e.pointerId);
  jumpHeld = true;
});
for (const ev of ["pointerup", "pointercancel"]) jumpBtn.addEventListener(ev, () => (jumpHeld = false));

// ---------- Join form ----------
const PROFILE_KEY = "tv-profile";
const WORLD_STATE_KEY = "tv-world-state";
let resumeProfile = null;
try {
  const p = JSON.parse(localStorage.getItem(PROFILE_KEY));
  if (p && typeof p.name === "string" && p.name.trim() && COLORS.includes(p.color) && ["tiu", "reboot", "sof"].includes(p.shirt)) resumeProfile = p;
} catch {}
let resumeWorld = null;
let pendingRideState = null;
try {
  const s = JSON.parse(sessionStorage.getItem(WORLD_STATE_KEY));
  const sameProfile = resumeProfile && s?.profile?.name === resumeProfile.name && s.profile.color === resumeProfile.color && s.profile.shirt === resumeProfile.shirt;
  const validPlace = [s?.x, s?.y, s?.z, s?.ry].every(Number.isFinite) && Math.hypot(s.x, s.z) < 10000;
  if (s?.version === 1 && sameProfile && validPlace) resumeWorld = s;
} catch {}
let chosenColor = resumeProfile?.color || COLORS[Math.floor(Math.random() * COLORS.length)];
// which T-shirt (see shirt.js): remembered on this device
let chosenShirt = resumeProfile?.shirt || "tiu";
try {
  if (!resumeProfile) chosenShirt = localStorage.getItem("tv-shirt") || "tiu";
} catch {}
if (resumeProfile) {
  $("#name").value = resumeProfile.name;
  $("#dept").value = resumeProfile.dept || "";
}
for (const b of document.querySelectorAll("#shirts button")) {
  b.setAttribute("aria-pressed", b.dataset.shirt === chosenShirt);
  b.addEventListener("click", () => {
    chosenShirt = b.dataset.shirt;
    try {
      localStorage.setItem("tv-shirt", chosenShirt);
    } catch {}
    for (const o of document.querySelectorAll("#shirts button")) o.setAttribute("aria-pressed", o === b);
  });
}
const swatches = $("#swatches");
for (const c of COLORS) {
  const b = document.createElement("button");
  b.type = "button";
  b.style.background = c;
  b.setAttribute("aria-label", "Colour " + c);
  b.setAttribute("aria-pressed", c === chosenColor);
  b.addEventListener("click", () => {
    chosenColor = c;
    for (const o of swatches.children) o.setAttribute("aria-pressed", o === b);
  });
  swatches.append(b);
}
$("#joinForm").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!appReady || joining) return; // one click is enough
  if (ws && ws.readyState <= 1) return;
  joining = true;
  $("#joinError").textContent = "";
  const profile = { name: $("#name").value.trim(), dept: $("#dept").value, color: chosenColor, shirt: chosenShirt };
  try { localStorage.setItem(PROFILE_KEY, JSON.stringify(profile)); } catch {}
  setEntering(true, profile.name);
  connect(profile);
});
// A refresh restores the last local profile and reconnects while assets warm up. Add ?join=1 to choose again.
if (resumeProfile && new URLSearchParams(location.search).get("join") !== "1") {
  joining = true;
  autoResuming = true;
  $("#join").hidden = true;
  $("#join").style.display = "none";
  $("#loadText").textContent = `Restoring ${resumeProfile.name}…`;
  connect(resumeProfile);
}

const RIDE_STATE_KEYS = ["v", "heading", "steerInput", "steer", "lean", "leanVel", "crank", "roll", "footDown", "effort", "wobble", "bump", "backing", "backDist", "rpm", "gearNo", "throttle"];
function restoreWorldState() {
  const s = resumeWorld;
  if (!s) return null;
  placeBody(s.x, s.y, s.z);
  me.group.position.set(s.x, s.y, s.z);
  me.group.rotation.y = s.ry;
  body.vy = Number.isFinite(s.bodyVy) ? s.bodyVy : 0;
  body.grounded = Boolean(s.grounded);
  vel.x = Number.isFinite(s.vx) ? s.vx : 0;
  vel.z = Number.isFinite(s.vz) ? s.vz : 0;
  for (const key of ["vx", "vz", "heading", "stamina", "leanFwd", "leanSide", "stagger", "fallen"]) {
    if (Number.isFinite(s.human?.[key])) human[key] = s.human[key];
  }
  if (typeof s.human?.pivoting === "boolean") human.pivoting = s.human.pivoting;
  if ([null, "prep", "air", "land"].includes(s.jump?.phase)) jumpState.phase = s.jump.phase;
  for (const key of ["t", "dur", "depth", "crouch", "run", "launchV"]) {
    if (Number.isFinite(s.jump?.[key])) jumpState[key] = s.jump[key];
  }
  jumpState.held = false;
  pendingLaunch = 0;
  physicsTime = 0;
  camYaw = Number.isFinite(s.camera?.yaw) ? s.camera.yaw : s.ry;
  camPitch = Math.max(-0.1, Math.min(1.2, Number.isFinite(s.camera?.pitch) ? s.camera.pitch : camPitch));
  camDist = Math.max(2.5, Math.min(14, Number.isFinite(s.camera?.dist) ? s.camera.dist : camDist));
  camNow = Math.max(0.6, Math.min(14, Number.isFinite(s.camera?.now) ? s.camera.now : camDist));
  if (Number.isFinite(s.minutes)) setClock(s.minutes);
  lastLocal = null;
  lastSent = "";
  pendingRideState = s.ride || null;
  return s;
}

function restoreRideState(s) {
  const saved = s.ride;
  const bike = Number.isInteger(saved?.index) ? bikes[saved.index] : null;
  if (!hero || !bike) return;
  world.removeCollider(bike.collider, true);
  unbikeObstacle(bike);
  scene.remove(bike.stand);
  bike.stand.remove(bike.model.group);
  bike.model.group.rotation.set(0, 0, 0);
  me.group.add(rideRig);
  rideRig.position.set(0, 0, 0);
  rideRig.add(bike.model.group, hero.model);
  const r = newRide(s.ry);
  for (const key of RIDE_STATE_KEYS) if (Number.isFinite(saved[key])) r[key] = saved[key];
  r.heading = s.ry;
  riding = { bike, r };
  pendingRideState = null;
  rideRig.rotation.z = -r.lean;
  bike.model.pose({ steerAngle: r.steer, roll: r.roll, crankAngle: r.crank, kickstand: false });
  const hung = bike.model.hung;
  if (bike.model.spec.motor && hung) {
    const head = hero.model.getObjectByName("Head");
    const ref = hero.model.getObjectByName("gear-helmet");
    if (head && ref) {
      head.attach(hung.helmet.group);
      hung.helmet.group.position.copy(ref.position);
      hung.helmet.group.quaternion.copy(ref.quaternion);
      hung.helmet.group.scale.copy(ref.scale);
      hung.helmet.strap(true);
      hung.strap.visible = false;
      hero.pressHair?.(true);
    }
    setMotorcycleNight(daylight.state.night);
    engine.set(r.rpm || 1300, r.throttle || 0, true);
  }
}

// ---------- Main loop ----------
const clock = new THREE.Clock();
let physicsTime = 0;
let airTime = 0;
const vel = { x: 0, z: 0 };
const human = newHuman(0);
const fall = { th: 0, w: 0, gu: null }; // the player's body physics (humanphys.js); gu: the get-up in progress (character.js getUp)
let walkGrade = 0;
let lastImpact = 0;
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
// The jump, in the phases a person goes through:
//   prep  dip at the knees and hips, arms swing back, then drive up (the push-off)
//   air   ballistic flight: momentum kept, almost no steering
//   land  feet touch, knees and hips give to soak up the impact, then stand back up
// Falls that were not jumps (off a step or a wall) use the same air and land phases.
let pendingLaunch = 0;
const jumpState = { phase: null, t: 0, dur: 0, depth: 0, crouch: 0, run: 0, launchV: 0, held: false };
const lerp = (a, b, t) => a + (b - a) * t;
const easeOut = (t) => 1 - (1 - t) * (1 - t);
const easeInOut = (t) => t * t * (3 - 2 * t);
function updateJump(dt, wantJump, speedNow) {
  const j = jumpState;
  const pressed = wantJump && !j.held; // one jump per press, as with a real body
  j.held = wantJump;
  let launch = 0;
  if (!j.phase) {
    if (pressed && body.grounded) {
      j.run = Math.min(1, speedNow / RUN_SPEED);
      j.phase = "prep";
      j.t = 0;
      j.dur = lerp(0.26, 0.09, j.run); // a deep dip from standing, a quick one in stride
      j.depth = lerp(0.17, 0.06, j.run);
    } else if (!body.grounded && airTime > 0.12) {
      j.phase = "air"; // stepped off something
      j.launchV = 0;
    }
  }
  if (j.phase === "prep") {
    j.t += dt / j.dur;
    if (!body.grounded) {
      j.phase = "air";
      j.launchV = 0;
    } else if (j.t < 0.68) {
      j.crouch = j.depth * Math.sin((j.t / 0.68) * (Math.PI / 2)); // going down
    } else if (j.t < 1) {
      const k = (j.t - 0.68) / 0.32;
      j.crouch = j.depth * (1 - easeInOut(k)) - 0.03 * k; // driving up onto the toes
    } else {
      const h = lerp(JUMP_HEIGHT.stand, JUMP_HEIGHT.run, j.run);
      launch = j.launchV = Math.sqrt(2 * GRAVITY * h);
      j.phase = "air";
      j.t = 0;
      j.crouch = 0;
    }
  } else if (j.phase === "air") {
    j.t += dt;
    j.crouch = 0;
    if (body.grounded && !pendingLaunch && j.t > 0.05) {
      const v = body.impact;
      j.phase = "land";
      j.t = 0;
      j.depth = Math.min(0.4, Math.max(0.05, 0.03 + 0.055 * v)); // harder landings bend further
      j.dur = Math.min(0.6, Math.max(0.18, 0.14 + 0.07 * v));
    }
  } else if (j.phase === "land") {
    j.t += dt / j.dur;
    if (j.t < 0.3) j.crouch = j.depth * easeOut(j.t / 0.3);
    else j.crouch = j.depth * (1 - easeInOut((j.t - 0.3) / 0.7));
    if (j.t >= 1) {
      j.phase = null;
      j.crouch = 0;
    }
    if (!body.grounded && airTime > 0.12) j.phase = "air";
  }
  return launch;
}
const lookTarget = new THREE.Vector3();
const DOWN = { x: 0, y: -1, z: 0 };
// Height of the solid ground under a point, ignoring my own body and loose objects.
// ---------- Bicycles and motorcycles ----------
// Five kinds of bicycle and three everyday motorcycles stand on the forecourt and along the
// street. Each visitor's machines are their own (like the footballs); other people see you on
// the one you ride.
const RIDE_KINDS = [...BICYCLE_KINDS.map((d) => ["bicycle", d]), ...MOTORCYCLE_KINDS.map((d) => ["motorcycle", d])]; // place in this list + 1 is what goes over the network
function buildRide(code, opts = {}) {
  const [kind, design] = RIDE_KINDS[code - 1] || RIDE_KINDS[0];
  return kind === "bicycle" ? buildBicycle({ design, ...opts }) : buildMotorcycle({ design, ...opts });
}
const rideCode = (model) => RIDE_KINDS.findIndex(([k, d]) => k === model.kind && d === model.design) + 1;
function parkBike(b, x, y, z, heading) {
  Object.assign(b, { x, y, z, heading });
  scene.add(b.stand);
  b.stand.add(b.model.group);
  b.model.group.position.set(0, 0, 0);
  b.model.group.rotation.set(0, 0, b.model.spec.parkLean); // resting on its side stand, leaning left (upright on a centre stand)
  b.stand.position.set(x, y, z);
  b.stand.rotation.set(0, heading, 0);
  b.model.pose({ steerAngle: b.model.spec.parkLean ? -0.3 : 0, kickstand: true });
  const { L, H } = b.model.size;
  b.collider = world.createCollider(RAPIER.ColliderDesc.cuboid(0.24, H / 2, L / 2 - 0.05).setTranslation(x, y + H / 2, z).setRotation({ x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) }));
  bikeColliders.add(b.collider.handle);
  bikeObstacle(b);
}
// A parked machine blocks the walkers' navmesh: three circles along its length (a wheel at each end
// and the middle), wide enough that a walker's body stays clear of it. Taking it frees the spot.
function bikeObstacle(b) {
  unbikeObstacle(b);
  if (!nav) return; // the navmesh loads in the background: it adds the parked ones when it is ready
  const half = b.model.size.L / 2 - 0.3;
  b.navObs = [-1, 0, 1].map((s) => {
    const [bx, bz] = worldInfo.toLocal(b.x - Math.sin(b.heading) * half * s, b.z - Math.cos(b.heading) * half * s);
    return nav.addObstacle(bx, bz, 0.6);
  });
}
function unbikeObstacle(b) {
  if (b.navObs && nav) for (const id of b.navObs) nav.removeObstacle(id);
  b.navObs = null;
}
function addRide(model, lx, lz, turn = Math.PI / 2) {
  const b = { model, stand: new THREE.Group() };
  const [x, z] = worldInfo.local(lx, lz);
  parkBike(b, x, 0, z, entranceYaw + turn);
  bikes.push(b);
  return b;
}
{
  const plates = ["WB 06 AF 6627", "WB 02 AK 3391", "WB 08 H 5012", "WB 04 J 8847", "WB 12 BC 1204", "WB 26 S 7730", "WB 10 P 4459"];
  const moto = (design, i) => buildMotorcycle({ design, color: MOTORCYCLE_DESIGNS[design].colors[i % MOTORCYCLE_DESIGNS[design].colors.length][0], plate: plates[i % plates.length] });
  // On the forecourt between the raised entrance floor (ends 3 m out) and the railing (6.3 m out):
  // one of each bicycle side by side, front wheels toward the gate, then the three motorcycles.
  addRide(buildBicycle({ design: "city" }), 25.2, 3.6);
  addRide(buildBicycle({ design: "roadster" }), 25.2, 4.2);
  addRide(buildBicycle({ design: "mtb" }), 25.2, 4.8);
  addRide(buildBicycle({ design: "ladies" }), 25.2, 5.4);
  addRide(buildBicycle({ design: "sport" }), 25.2, 6.0);
  // the motorcycles stand in a row at the kerb just outside the gate, the way they do
  ["commuter", "scooter", "classic", "bullet", "commuter", "bullet"].forEach((d, i) => addRide(moto(d, i === 4 ? 1 : i === 5 ? 2 : i === 1 ? 2 : 0), 33.2 + i * 1.25, 9.0, Math.PI * 0.82));
  // and by the stalls opposite
  addRide(moto("classic", 2), -3.2, 25.1, -Math.PI * 0.2);
  addRide(moto("scooter", 4), -4.4, 25.1, -Math.PI * 0.2);
  addRide(moto("commuter", 3), 9.5, 25.1, -Math.PI * 0.2);
  addRide(buildBicycle({ design: "roadster", color: "#15301f" }), 10.9, 25.2, -Math.PI * 0.35);
  addRide(buildBicycle({ design: "ladies", color: "#1f8a8a" }), 14.5, 25.2, -Math.PI * 0.35);
}
const engine = makeEngineSound();
const rideRig = new THREE.Group(); // leans the bike and rider together about the tyre contact line
let rideGrade = 0;
let landBob = 0;
function nearestBike() {
  if (!me) return null;
  if (forcedBike != null) return bikes[forcedBike] || null;
  const p = me.group.position;
  let best = null;
  for (const b of bikes) {
    if (riding?.bike === b) continue;
    const d = Math.hypot(b.x - p.x, b.z - p.z);
    if (d < 1.8 && Math.abs(b.y - p.y) < 1 && (!best || d < best.d)) best = { b, d };
  }
  return best?.b || null;
}
// ---------- Getting on and off ----------
// Getting on is a sequence, as it is in life. On a motorcycle: stand on its left, take the helmet
// off the handlebar, lift it over your head, pull it down and fasten the strap; hands on the
// grips, lift the bike upright off its side stand, swing the right leg over the seat and sit,
// flick the side stand up with the left foot, put the key in and turn it, then press the starter
// (or, on the 350, unfold the kick lever and kick it through). Getting off runs it backwards: key
// off, side stand down, lean the bike onto it, leg back over, strap undone, helmet off and hung
// back on the bar. A bicycle: hands on the bars, lift it upright and knock the stand up, leg over.
let seq = null; // { bike, steps, i, t, then }
const ss = (k) => {
  const t = Math.max(0, Math.min(1, k));
  return t * t * (3 - 2 * t);
};
const span = (k, a, b) => ss((k - a) / (b - a)); // 0 before a, 1 after b, smooth between
const _m = { saddle: new THREE.Vector3(), gripL: new THREE.Vector3(), gripR: new THREE.Vector3(), pedalL: new THREE.Vector3(), pedalR: new THREE.Vector3(), groundL: new THREE.Vector3(), groundR: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3(), back: new THREE.Vector3(), fwd: new THREE.Vector3(), at: new THREE.Vector3(), key: new THREE.Vector3(), kick: new THREE.Vector3(), head: new THREE.Vector3() };
const _h = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), p0: new THREE.Vector3(), q0: new THREE.Quaternion(), p1: new THREE.Vector3(), q1: new THREE.Quaternion(), mtx: new THREE.Matrix4(), s: new THREE.Vector3(), ws: new THREE.Vector3(1, 1, 1) };
const V = () => new THREE.Vector3();
const bez = (a, b, c, k, out) => out.copy(a).multiplyScalar((1 - k) * (1 - k)).addScaledVector(b, 2 * k * (1 - k)).addScaledVector(c, k * k);
// a curve from a to c that passes through `top` halfway (a plain quadratic only aims at its middle
// point and would carry the foot through the seat)
const over = (a, top, c, k, out) => bez(a, V().copy(top).multiplyScalar(2).addScaledVector(a, -0.5).addScaledVector(c, -0.5), c, k, out);
// where things are this frame, in the world
function markers(bike) {
  const m = bike.model;
  me.group.updateMatrixWorld(true);
  m.saddle.getWorldPosition(_m.saddle);
  m.grips[0].getWorldPosition(_m.gripL);
  m.grips[1].getWorldPosition(_m.gripR);
  m.pedals[1].getWorldPosition(_m.pedalL);
  m.pedals[0].getWorldPosition(_m.pedalR);
  const q = rideRig.getWorldQuaternion(new THREE.Quaternion());
  _m.right.set(1, 0, 0).applyQuaternion(q);
  _m.up.set(0, 1, 0).applyQuaternion(q);
  _m.back.set(0, 0, 1).applyQuaternion(q);
  _m.fwd.set(0, 0, -1).applyQuaternion(me.group.quaternion);
  me.group.localToWorld(_m.groundL.set(-0.36, 0.09, 0.12));
  me.group.localToWorld(_m.groundR.set(0.36, 0.09, 0.12));
  // standing beside it on the left, level with the seat
  const sl = me.group.worldToLocal(_m.saddle.clone());
  me.group.localToWorld(_m.at.set(-0.52, 0, sl.z - 0.05));
  if (m.key) m.key.getWorldPosition(_m.key);
  m.kick.getWorldPosition(_m.kick);
  hero.model.getObjectByName("Head").getWorldPosition(_m.head);
}
// the helmet's world place when worn (from the reference helmet on the character's head) and
// when hanging on the handlebar
function helmetWorn(pos, quat) {
  const ref = hero.model.getObjectByName("gear-helmet");
  ref.updateWorldMatrix(true, false);
  ref.matrixWorld.decompose(pos, quat, _h.ws); // _h.ws: the size the helmet is fitted to this head at
}
function helmetHung(hung, pos, quat) {
  hung.hang.updateWorldMatrix(true, false);
  _h.mtx.compose(hung.home.position, hung.home.quaternion, _h.s.set(1, 1, 1));
  _h.mtx.premultiply(hung.hang.matrixWorld).decompose(pos, quat, _h.s);
}
// k: 0 the size it hangs at on the handlebar .. 1 the size fitted to the head (helmetWorn)
function placeHelmet(h, pos, quat, k = 1) {
  if (h.group.parent !== scene) scene.attach(h.group);
  h.group.position.copy(pos);
  h.group.quaternion.copy(quat);
  h.group.scale.set(1, 1, 1).lerp(_h.ws, k);
}
// where the feet stand beside the machine
const footSpot = (side, out) => out.copy(_m.at).addScaledVector(_m.right, side * 0.11).addScaledVector(_m.fwd, side > 0 ? 0.05 : -0.02).setY(_m.at.y + 0.085);

function stepsOn(bike) {
  const m = bike.model;
  const motor = m.spec.motor;
  const lean0 = m.spec.parkLean;
  const hung = m.hung;
  const steps = [];
  const P = {}; // the pose being built this frame (see seqFrame)
  const relaxed = (side) => false;
  const head = hero?.model?.getObjectByName("Head");
  const wearingHelmet = Boolean(motor && hung && head && (hung.helmet.group.parent === head || head.getObjectByName("helmet")));
  if (motor && hung && !wearingHelmet) {
    // The helmet is held by its rim, one hand each side (the left hand alone while picking it up).
    // The grips are points on the helmet itself, so the hands and the helmet move as one piece:
    // the helmet goes where the path says and the wrists follow it through the arm IK.
    const rim = (pos, quat, side, out) => out.set(side * 0.155, -0.045, 0.02).applyQuaternion(quat).add(pos); // side +1 is the helmet's left
    // how a hand holds the rim: palm against the side of the shell, fingers up along it and a little inward, curled
    // (side +1 is the helmet's left); w fades the hold in as the hand arrives
    const rimPose = (quat, side, w = 1) => ({ F: new THREE.Vector3(-side * 0.3, 0.92, 0.2).normalize().applyQuaternion(quat), N: new THREE.Vector3(-side, 0, 0).applyQuaternion(quat), curl: [0.5, 0.7, 0.5], w });
    // where it is held above the head before going on: straight above its worn place, a clear gap
    const above = (out) => out.copy(_h.p1).addScaledVector(UPV, 0.16);
    steps.push({
      name: "take the helmet", dur: 0.75,
      start() {
        this.from = handNow.L.clone();
      },
      run(k) {
        helmetHung(hung, _h.pos, _h.quat);
        // the left hand reaches the left side of the rim as it hangs, and takes hold
        P.handL = V().copy(this.from).lerp(rim(_h.pos, _h.quat, 1, V()), ss(Math.min(1, k * 1.15)));
        P.handR = false;
        P.handOri = { L: rimPose(_h.quat, 1, ss(k)) };
        P.stoop = 0.12 * Math.sin(Math.PI * k);
      },
    });
    steps.push({
      name: "lift it up", dur: 0.8,
      start() {
        helmetHung(hung, _h.p0, _h.q0);
        this.fromR = handNow.R.clone();
      },
      run(k) {
        // Stage 1: up from the handlebar in a smooth arc out in front, turning upright on the way,
        // and arriving above the head (Stage 2) with a clear gap
        helmetWorn(_h.p1, _h.q1);
        const top = above(V());
        const ctrl = V().copy(_h.p0).lerp(top, 0.5).addScaledVector(UPV, 0.18).addScaledVector(_m.fwd, 0.22);
        bez(_h.p0, ctrl, top, ss(k), _h.pos);
        _h.quat.slerpQuaternions(_h.q0, _h.q1, ss(Math.min(1, k * 1.25)));
        placeHelmet(hung.helmet, _h.pos, _h.quat, ss(k));
        P.handL = rim(_h.pos, _h.quat, 1, V());
        // the right hand comes up from the side and takes the other side of the rim
        const w = span(k, 0.25, 0.7);
        P.handR = V().copy(this.fromR).lerp(rim(_h.pos, _h.quat, -1, V()), w);
        P.handOri = { L: rimPose(_h.quat, 1), R: rimPose(_h.quat, -1, w) };
      },
    });
    steps.push({
      name: "put it on", dur: 0.7,
      run(k) {
        // Stage 2 then 3: a moment held above the head, then straight down onto it
        helmetWorn(_h.p1, _h.q1);
        above(_h.pos).lerp(_h.p1, span(k, 0.18, 0.9));
        placeHelmet(hung.helmet, _h.pos, _h.q1);
        P.handL = rim(_h.pos, _h.q1, 1, V());
        P.handR = rim(_h.pos, _h.q1, -1, V());
        P.handOri = { L: rimPose(_h.q1, 1), R: rimPose(_h.q1, -1) };
      },
      end() {
        // on the head: it moves with the head from now on, and the hands let go
        hero.model.getObjectByName("Head").attach(hung.helmet.group);
        const ref = hero.model.getObjectByName("gear-helmet");
        hung.helmet.group.position.copy(ref.position);
        hung.helmet.group.quaternion.copy(ref.quaternion);
        hung.helmet.group.scale.copy(ref.scale);
        hero.pressHair?.(true); // the hair goes under it
        hung.strap.visible = false;
      },
    });
    steps.push({
      name: "fasten the strap", dur: 0.7,
      start() {
        this.fromL = handNow.L.clone();
        this.fromR = handNow.R.clone();
      },
      run(k) {
        // from the rim down the outside of the cheeks to the buckle under the chin and back: each
        // hand's path bows outwards and forwards, clear of the face, neck and chest
        const chin = V().copy(_m.head).addScaledVector(UPV, -0.1).addScaledVector(_m.fwd, 0.1);
        const go = span(k, 0, 0.45);
        const back = span(k, 0.75, 1);
        for (const [key, side, from] of [["handL", -1, this.fromL], ["handR", 1, this.fromR]]) {
          const buckle = V().copy(chin).addScaledVector(_m.right, side * 0.065); // fingertips meet at the buckle; the wrists stay a hand's width apart
          const bow = V().copy(from).lerp(buckle, 0.5).addScaledVector(_m.right, side * 0.07).addScaledVector(_m.fwd, 0.1);
          const there = bez(from, bow, buckle, go, V());
          // done: the hands drop forward and down, toward where the bars are
          P[key] = back > 0 ? there.lerp(V().copy(buckle).addScaledVector(_m.fwd, 0.18).addScaledVector(UPV, -0.22).addScaledVector(_m.right, side * 0.14), back) : there;
        }
        P.handOri = {};
        for (const [key, side] of [["L", -1], ["R", 1]]) {
          const F = V().copy(_m.right).multiplyScalar(-side * 0.8).addScaledVector(_m.fwd, 0.3).addScaledVector(UPV, 0.2).normalize();
          P.handOri[key] = { F, N: V().copy(UPV), curl: [0.4, 0.55, 0.4], w: go * (1 - back) };
        }
        if (k > 0.5) hung.helmet.strap(true);
      },
    });
  }
  steps.push({
    name: "hands on the bars", dur: 0.55,
    start() {
      this.fromL = handNow.L.clone();
      this.fromR = handNow.R.clone();
    },
    run(k) {
      // from wherever the hands are (by the chin after the strap, at the sides otherwise) out to
      // the grips, in front of the body
      for (const [key, grip, from] of [["handL", _m.gripL, this.fromL], ["handR", _m.gripR, this.fromR]]) {
        const to = V().copy(grip).addScaledVector(_m.back, 0.05).addScaledVector(_m.up, 0.02); // = where the riding pose holds it
        const ctrl = V().copy(from).lerp(to, 0.5).addScaledVector(_m.fwd, 0.1);
        P[key] = bez(from, ctrl, to, ss(k), V());
      }
      P.stoop = 0.15 * ss(k);
      P.blendGrip = true; // the wrists turn and the fingers close round the grips as the hands arrive (character.js)
    },
  });
  if (lean0) {
    steps.push({
      name: "lift it upright", dur: motor ? 0.75 : 0.45,
      run(k) {
        P.lean = lean0 * (1 - ss(k));
        P.stoop = 0.15 + (motor ? 0.1 : 0.04) * Math.sin(Math.PI * k); // a heavy bike takes some effort
      },
    });
  }
  steps.push({
    name: "leg over", dur: motor ? 1.0 : 0.85,
    run(k) {
      P.stand = 1 - span(k, 0.25, 0.9);
      P.lift = 0.07 * Math.sin(Math.PI * span(k, 0.1, 0.85));
      // the right foot lifts behind, swings over the back of the seat and comes down on the far side
      const from = footSpot(1, V());
      const top = V().copy(_m.saddle).addScaledVector(_m.back, m.kind === "bicycle" && m.design === "ladies" ? -0.25 : 0.32).addScaledVector(UPV, m.kind === "bicycle" && m.design === "ladies" ? -0.25 : 0.2);
      const to = V().copy(_m.pedalR); // footrest, or the pedal on a bicycle: where the ride starts from
      P.footR = over(from, top, to, span(k, 0.05, 0.85), V());
      P.footL = footSpot(-1, V()).lerp(V().copy(_m.groundL), span(k, 0.55, 1));
      P.stoop = 0.15 * (1 - k);
    },
  });
  // the stand goes up: kicked back with the left foot
  if (!m.centreStand && !(m.kind === "bicycle" && m.design === "roadster")) {
    steps.push({
      name: "stand up", dur: 0.55,
      run(k) {
        const onIt = V().copy(_m.kick).addScaledVector(UPV, -0.05).addScaledVector(_m.right, -0.05);
        P.footL = bez(V().copy(_m.groundL), onIt, V().copy(_m.groundL), ss(k), V());
        P.kick = 1 - span(k, 0.35, 0.75);
        if (motor) P.footR = V().copy(_m.pedalR);
      },
    });
  } else {
    steps.push({
      name: "roll off the stand", dur: 0.6,
      run(k) {
        P.roll = 0.25 * span(k, 0, 0.8); // pushed forward off the centre stand
        P.kick = 1 - span(k, 0.1, 0.6);
        if (motor) P.footR = V().copy(_m.pedalR);
      },
    });
  }
  if (motor) {
    steps.push({
      name: "key", dur: 1.0,
      run(k) {
        const w = span(k, 0, 0.35) * (1 - span(k, 0.7, 1));
        P.handR = V().copy(_m.gripR).addScaledVector(_m.back, 0.05).addScaledVector(_m.up, 0.02).lerp(V().copy(_m.key).addScaledVector(_m.back, 0.04).addScaledVector(UPV, 0.02), w);
        if (k > 0.5 && !this.done) {
          this.done = true;
          setMotorcycleNight(Math.max(daylight.state.night, 0.35)); // dash and headlamp come on with the ignition
          engine.click();
        }
        P.footR = V().copy(_m.pedalR);
      },
    });
    if (m.kickLever) {
      steps.push({
        name: "kick start", dur: 1.5,
        run(k) {
          // unfold the lever with the right foot, then stand on the left peg and kick it through
          const lever = m.kickLever;
          lever.rotation.x = -1.2 + 1.2 * span(k, 0.05, 0.3) + 0.35 * span(k, 0.45, 0.65) - 1.55 * span(k, 0.8, 0.98);
          const pad = lever.localToWorld(V().set(0.04, 0.22, 0));
          P.footR = V().copy(_m.pedalR).lerp(pad.addScaledVector(UPV, 0.07), span(k, 0, 0.12) * (1 - span(k, 0.75, 0.95)));
          P.lift = 0.09 * span(k, 0.35, 0.45) * (1 - span(k, 0.55, 0.7)); // rises a little to put weight into the kick
          if (k > 0.6 && !this.done) {
            this.done = true;
            engine.start();
          }
        },
      });
    } else {
      steps.push({
        name: "starter", dur: 0.9,
        run(k) {
          if (k > 0.1 && !this.done) {
            this.done = true;
            engine.start();
          }
          P.footR = V().copy(_m.pedalR);
        },
      });
    }
  }
  return { steps, P };
}
function stepsOff(bike) {
  const m = bike.model;
  const motor = m.spec.motor;
  const lean0 = m.spec.parkLean;
  const hung = m.hung;
  const steps = [];
  const P = {};
  if (motor) {
    steps.push({
      name: "key off", dur: 0.9,
      run(k) {
        const w = span(k, 0, 0.35) * (1 - span(k, 0.7, 1));
        P.handR = V().copy(_m.gripR).addScaledVector(_m.back, 0.05).addScaledVector(_m.up, 0.02).lerp(V().copy(_m.key).addScaledVector(_m.back, 0.04).addScaledVector(UPV, 0.02), w);
        if (k > 0.5 && !this.done) {
          this.done = true;
          engine.stop();
          setMotorcycleNight(daylight.state.night);
        }
        P.footR = V().copy(_m.pedalR);
        P.footL = V().copy(_m.groundL);
      },
    });
  }
  if (!m.centreStand && !(m.kind === "bicycle" && m.design === "roadster")) {
    steps.push({
      name: "stand down", dur: 0.55,
      run(k) {
        const onIt = V().copy(_m.kick).addScaledVector(UPV, -0.04).addScaledVector(_m.right, -0.08);
        P.footL = bez(V().copy(_m.groundL), onIt, V().copy(_m.groundL), ss(k), V());
        P.kick = span(k, 0.25, 0.7);
        if (motor) P.footR = V().copy(_m.pedalR);
      },
    });
  } else {
    steps.push({
      name: "onto the stand", dur: 0.6,
      run(k) {
        P.kick = span(k, 0, 0.5);
        P.roll = -0.2 * span(k, 0.3, 1); // pulled back up onto the centre stand
        if (motor) P.footR = V().copy(_m.pedalR);
        P.footL = V().copy(_m.groundL);
      },
    });
  }
  steps.push({
    name: "leg back over", dur: motor ? 1.0 : 0.85,
    run(k) {
      P.kick = 1;
      P.lean = lean0 * span(k, 0.6, 1);
      P.stand = span(k, 0.1, 0.75);
      P.lift = 0.07 * Math.sin(Math.PI * span(k, 0.15, 0.9));
      const from = V().copy(_m.pedalR);
      const top = V().copy(_m.saddle).addScaledVector(_m.back, m.kind === "bicycle" && m.design === "ladies" ? -0.25 : 0.32).addScaledVector(UPV, m.kind === "bicycle" && m.design === "ladies" ? -0.25 : 0.2);
      P.footR = over(from, top, footSpot(1, V()), span(k, 0.15, 0.95), V());
      P.footL = V().copy(_m.groundL).lerp(footSpot(-1, V()), span(k, 0, 0.45));
    },
  });
  const head = hero?.model?.getObjectByName("Head");
  const wearingHelmet = Boolean(motor && hung && head && (hung.helmet.group.parent === head || head.getObjectByName("helmet")));
  if (motor && hung && wearingHelmet) {
    steps.push({
      name: "undo the strap", dur: 0.6,
      run(k) {
        P.kick = 1;
        P.lean = lean0;
        const chin = V().copy(_m.head).addScaledVector(UPV, -0.1).addScaledVector(_m.fwd, 0.1);
        const w = Math.sin(Math.PI * k);
        P.handL = V().copy(_m.gripL).lerp(V().copy(chin).addScaledVector(_m.right, -0.025), w);
        P.handR = V().copy(_m.gripR).lerp(V().copy(chin).addScaledVector(_m.right, 0.025), w);
        if (k > 0.5) hung.helmet.strap(false);
      },
    });
    steps.push({
      name: "helmet off", dur: 0.75,
      start() {
        helmetWorn(_h.p0, _h.q0);
        scene.attach(hung.helmet.group);
        hero.pressHair?.(false);
      },
      run(k) {
        P.kick = 1;
        P.lean = lean0;
        helmetHung(hung, _h.p1, _h.q1);
        const front = V().copy(_m.head).addScaledVector(_m.fwd, 0.3).addScaledVector(UPV, 0.0);
        bez(_h.p0, V().copy(_h.p0).addScaledVector(UPV, 0.15), front, ss(k), _h.pos);
        placeHelmet(hung.helmet, _h.pos, _h.q0);
        P.handL = V().copy(_h.pos).addScaledVector(_m.right, -0.16).addScaledVector(UPV, -0.05);
        P.handR = V().copy(_h.pos).addScaledVector(_m.right, 0.16).addScaledVector(UPV, -0.05);
      },
    });
    steps.push({
      name: "hang it up", dur: 0.7,
      start() {
        _h.p0.copy(hung.helmet.group.position);
        _h.q0.copy(hung.helmet.group.quaternion);
      },
      run(k) {
        P.kick = 1;
        P.lean = lean0;
        helmetHung(hung, _h.p1, _h.q1);
        bez(_h.p0, V().copy(_h.p0).lerp(_h.p1, 0.5).addScaledVector(UPV, 0.12), _h.p1, ss(k), _h.pos);
        _h.quat.slerpQuaternions(_h.q0, _h.q1, ss(k));
        placeHelmet(hung.helmet, _h.pos, _h.quat, 1 - ss(k));
        P.handL = V().copy(_h.pos).addScaledVector(UPV, 0.13).addScaledVector(_m.right, -0.02);
        P.handR = k < 0.4 ? V().copy(_h.pos).addScaledVector(_m.right, 0.15) : false;
      },
      end() {
        hung.hang.attach(hung.helmet.group);
        hung.helmet.group.position.copy(hung.home.position);
        hung.helmet.group.quaternion.copy(hung.home.quaternion);
        hung.helmet.group.scale.set(1, 1, 1);
        hung.strap.visible = true;
      },
    });
  } else {
    steps.push({ name: "step back", dur: 0.35, run() { P.kick = 1; P.lean = lean0; P.handL = false; P.handR = false; } });
  }
  return { steps, P };
}
const UPV = new THREE.Vector3(0, 1, 0);

function toggleRide() {
  if (!me || !hero || seq || crash) return;
  if (riding) {
    const { bike, r } = riding;
    if (Math.abs(r.v) > 0.6) {
      logLine("Stop first to get off.", true);
      return;
    }
    if (!body.grounded) return;
    r.v = 0;
    const { steps, P } = stepsOff(bike);
    seq = { bike, steps, P, i: -1, t: 0, off: true, lean: r.lean, kickK: 0 };
    me.group.add(hero.model); // standing up beside it, the body no longer leans with the bike
    return;
  }
  const b = nearestBike();
  if (!b) return;
  world.removeCollider(b.collider, true);
  unbikeObstacle(b);
  scene.remove(b.stand);
  b.stand.remove(b.model.group);
  b.model.group.rotation.set(0, 0, 0);
  me.group.add(rideRig);
  rideRig.add(b.model.group);
  me.group.add(hero.model);
  placeBody(b.x, b.y, b.z);
  me.group.position.set(b.x, b.y, b.z);
  me.group.rotation.y = b.heading;
  vel.x = vel.z = 0;
  myGreet.code = 0;
  jumpState.phase = null;
  camYaw = b.heading;
  hero.model.getObjectByName("LeftHand").getWorldPosition(handNow.L);
  hero.model.getObjectByName("RightHand").getWorldPosition(handNow.R);
  const { steps, P } = stepsOn(b);
  seq = { bike: b, steps, P, i: -1, t: 0, off: false, lean: b.model.spec.parkLean, kickK: 1 };
}
const handNow = { L: new THREE.Vector3(), R: new THREE.Vector3() }; // wrists, last frame of the sequence
function seqFrame(dt) {
  const q = seq;
  const m = q.bike.model;
  // next step when this one is done
  if (q.i < 0 || q.t >= q.steps[q.i].dur) {
    if (q.i >= 0) q.steps[q.i].end?.call(q.steps[q.i]);
    q.i++;
    q.t = 0;
    if (q.i >= q.steps.length) return finishSeq();
    q.steps[q.i].start?.call(q.steps[q.i]);
  }
  q.t += dt;
  const step = q.steps[q.i];
  const P = q.P;
  // what holds unless the step says otherwise
  for (const key of ["handL", "handR", "footL", "footR", "lift", "stoop", "roll", "blendGrip", "handOri"]) delete P[key];
  P.lean = q.lean;
  P.kick = q.kickK;
  // carried over from the step before, like the lean and the stand (a step that does not set it
  // keeps the rider where the last one left them)
  P.stand = q.standNow ?? (q.off ? 0 : 1);
  markers(q.bike);
  step.run.call(step, Math.min(1, q.t / step.dur));
  q.lean = P.lean;
  q.kickK = P.kick;
  q.standNow = P.stand;
  // the machine: leaning on its stand or held upright, the stand, a little roll off a centre stand
  rideRig.rotation.z = P.lean;
  if (P.roll !== undefined) rideRig.position.z = -P.roll;
  m.pose({ steerAngle: 0, roll: 0, crankAngle: 0, kickstand: P.kick });
  // the person: standing beside it or seated, hands and feet where the step puts them
  if (P.stand > 0.5 && P.footL === undefined) P.footL = footSpot(-1, V());
  if (P.stand > 0.5 && P.footR === undefined) P.footR = footSpot(1, V());
  if (P.stand <= 0.5 && P.footL === undefined) P.footL = V().copy(_m.groundL);
  if (P.stand <= 0.5 && P.footR === undefined) P.footR = V().copy(_m.pedalR);
  hero.update(dt, {
    speed: 0,
    grounded: true,
    turnRate: 0,
    facing: me.group.rotation.y,
    lookAt: null,
    talk: 0,
    ride: { ..._m, crank: m.spec.motor ? 0.6 : 0, effort: 0, footDown: 0, backing: 0, backDist: 0, posture: m.spec.posture, stand: P.stand, at: _m.at, lift: P.lift || 0, stoop: P.stoop || 0, handL: P.handL, handR: P.handR, blendGrip: P.blendGrip, handOri: P.handOri, footL: P.footL, footR: P.footR },
  });
  hero.model.getObjectByName("LeftHand").getWorldPosition(handNow.L);
  hero.model.getObjectByName("RightHand").getWorldPosition(handNow.R);
}
// Rode into a car, auto or bus: the bike stops dead and falls on its side, the rider is on their feet
// beside it, the other driver stops, puts the hazards on and gets out (people.js "argue").
function crashIntoVehicle(veh, v0 = 0, normal = null, what = null, dir = null) {
  const { bike, r } = riding;
  const label = what === "wall" ? "wall" : what === "person" ? "person" : what === "bike" ? "parked bike" : veh.kind === "bus" ? "bus" : veh.kind === "auto" ? "auto" : veh.kind === "bike" ? "motorbike" : veh.kind === "cycle" ? "cycle" : "car";
  logLine(what === "struck" ? `A ${label} hit you!` : `You crashed into ${label === "wall" ? "a wall" : "a " + label}!`, true);
  if (veh) traffic.crashWithPlayer(veh);
  const p = me.group.position;
  const heading = r.heading;
  rideRig.position.set(0, 0, 0);
  rideRig.rotation.z = 0;
  rideRig.remove(bike.model.group);
  parkBike(bike, p.x, p.y, p.z, heading);
  bike.model.group.rotation.z = 1.2; // lying on its side
  engine.set(1300, 0, false);
  engine.horn(false);
  me.group.add(hero.model);
  me.group.remove(rideRig);
  // the machine stops dead against the vehicle's side and slides a little; the rider does not stop
  placeBody(p.x, p.y, p.z);
  vel.x = vel.z = 0;
  riding = null;
  startCrash(v0, heading, bike, veh, normal, what, dir);
}
// ---------- the crash ----------
// What happens to a rider who hits something depends on WHAT and on HOW FAST (impact speed, m/s).
//   what:  a bike, cycle, parked bike or pedestrian is light: the rider goes on over the bars and comes
//          down forward. A car, auto, bus or wall is hard: the rider hits it and bounces back off it
//          (a bus gives least, an auto most) and slides along it, so the fall goes onto the back, or onto
//          a shoulder, by how square or glancing the hit was (a glancing one is a side-swipe: he keeps his
//          speed along the side and scrapes). A vehicle that runs into the rider from behind or the side
//          ("struck") throws them the way it was going.
//   speed: < 3.5 stumble, < 6 a fall, < 8.5 a hard fall with a longer slide, above that a roll.
// Hard hits get a camera shake, a flash, a slow-motion beat and a thud and scrape; every crash varies a
// little (which arm flails, how long it takes, which side the legs fold). The body is tipped over about
// the hips (hero.applyTip) with scripted limbs: arms reach for the ground, the head snaps on impact, the
// legs trail in the slide, the bike tumbles and bounces. Over a kerb the slide gets a hop. Then: lie, push
// up onto the knees, stand, and a limp for a few seconds.
const FX = { shake: 0, slow: 0, slowTotal: 1, slowK: 1, red: 0, white: 0 };
const flashRed = document.createElement("div");
flashRed.style.cssText = "position:fixed;inset:0;pointer-events:none;opacity:0;z-index:20;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 30%,rgba(170,10,10,.8) 100%)";
const flashWhite = document.createElement("div");
flashWhite.style.cssText = "position:fixed;inset:0;pointer-events:none;opacity:0;z-index:21;background:#fff";
document.body.append(flashRed, flashWhite);
function stepFx(raw) {
  FX.shake *= Math.exp(-raw * 4.5);
  if (FX.slow > 0) {
    FX.slow -= raw;
    FX.slowK = FX.slow > 0 ? 0.3 + 0.7 * smooth01(1 - FX.slow / FX.slowTotal) : 1;
  } else FX.slowK = 1;
  if (FX.red > 0.005 || FX.white > 0.005) {
    FX.red *= Math.exp(-raw * 2.2);
    FX.white *= Math.exp(-raw * 9);
    flashRed.style.opacity = FX.red.toFixed(3);
    flashWhite.style.opacity = FX.white.toFixed(3);
  } else if (flashRed.style.opacity !== "0") flashRed.style.opacity = flashWhite.style.opacity = "0";
}
let fxCtx = null;
let fxNoise = null;
function crashSound(speed, hard, scrape = true) {
  try {
    fxCtx = fxCtx || voice.ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (fxCtx.state === "suspended") fxCtx.resume();
    const ctx = fxCtx, t0 = ctx.currentTime, vol = Math.min(1, 0.25 + speed / 12);
    if (!fxNoise) {
      fxNoise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = fxNoise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    // the thud: a sine dropping fast
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "sine";
    o.frequency.setValueAtTime(hard ? 150 : 110, t0);
    o.frequency.exponentialRampToValueAtTime(38, t0 + 0.28);
    g.gain.setValueAtTime(0.9 * vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.4);
    o.connect(g).connect(ctx.destination);
    o.start(t0);
    o.stop(t0 + 0.45);
    const noise = (freq, q, type, len, level, delay = 0) => {
      const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), gg = ctx.createGain();
      s.buffer = fxNoise;
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      gg.gain.setValueAtTime(0.0001, t0 + delay);
      gg.gain.linearRampToValueAtTime(level * vol, t0 + delay + 0.02);
      gg.gain.exponentialRampToValueAtTime(0.001, t0 + delay + len);
      s.connect(f).connect(gg).connect(ctx.destination);
      s.start(t0 + delay);
      s.stop(t0 + delay + len + 0.05);
    };
    if (hard) noise(1800, 0.7, "highpass", 0.2, 0.5); // a crunch of metal or brick
    if (scrape) noise(1100, 1.2, "bandpass", 0.5 + Math.min(1.2, speed * 0.08), 0.35, 0.08); // the scrape along the road
  } catch (e) {}
}
function impactFx(speed, hard) {
  const s = Math.min(1, speed / 12);
  FX.shake = Math.max(FX.shake, (hard ? 1 : 0.7) * s);
  if (speed > 5.5) {
    FX.slowTotal = 0.35 + 0.3 * s;
    FX.slow = FX.slowTotal;
  }
  if (speed > 7.5) {
    FX.red = Math.max(FX.red, 0.35 + 0.4 * s);
    FX.white = Math.max(FX.white, 0.45);
  }
  crashSound(speed, hard);
}
let crash = null;
let forcedBike = null; // test hook: __tiu.forceBike(i)
let paused = false; // test hook: __tiu.pause(true) stops the frame loop so tests can step it
let limp = 0;
const SLIDE_DECEL = 5.5; // m/s^2, a body on asphalt
const BIKE_DECEL = 4;
const smooth01 = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
const rr = (a, b) => a + Math.random() * (b - a);
function startCrash(v0, heading, bike, veh = null, normal = null, what = null, dirOv = null) {
  const speed = Math.abs(v0);
  const dir = Math.sign(v0) || 1;
  let fx = -Math.sin(heading) * dir;
  let fz = -Math.cos(heading) * dir;
  if (dirOv) { fx = dirOv.x; fz = dirOv.z; }
  const kind = veh ? veh.kind : what || "car";
  const struck = what === "struck";
  const soft = struck || kind === "bike" || kind === "cycle" || kind === "person";
  const stumble = speed < 3.5;
  const u = speed * (stumble ? 0.3 : 0.85); // the machine stops, the body's momentum does not
  const vx = fx * u, vz = fz * u;
  // the surface normal, horizontal, pointing from the vehicle to the rider
  let nx = -fx, nz = -fz;
  if (normal && Math.hypot(normal.x, normal.z) > 0.3) {
    const l = Math.hypot(normal.x, normal.z);
    nx = normal.x / l;
    nz = normal.z / l;
    if (nx * fx + nz * fz > 0) { nx = -nx; nz = -nz; }
  }
  const glance = !soft && Math.abs(fx * nx + fz * nz) < 0.5; // a side-swipe
  const side = Math.random() < 0.5 ? -1 : 1;
  const into = Math.max(0, -(vx * nx + vz * nz)); // speed into the surface
  const tx = vx + into * nx, tz = vz + into * nz; // what is left along it
  let ox, oz, lx, lz;
  if (soft) {
    // over the bars (or thrown the way the vehicle was going): most of the speed carries on, head first
    const carry = struck ? 0.6 : kind === "person" ? 0.5 : 0.65;
    ox = vx * carry; oz = vz * carry;
    lx = fx; lz = fz;
  } else {
    const e = (kind === "wall" ? 0.12 : kind === "bus" ? 0.08 : kind === "auto" ? 0.3 : 0.2) * (glance ? 0.5 : 1); // how much it gives back
    // a square hit has no along-the-side part; give it a push to one side so it does not always go flat on the back
    const px = -nz * side * into * 0.4, pz = nx * side * into * 0.4;
    const keep = glance ? 0.95 : 0.8; // a side-swipe keeps its speed along the side
    ox = (tx + px) * keep + nx * into * e;
    oz = (tz + pz) * keep + nz * into * e;
    lx = nx * into * 1.1 + tx + px; lz = nz * into * 1.1 + tz + pz;
    if (Math.hypot(lx, lz) < 1e-3) { lx = nx; lz = nz; }
  }
  const ll = Math.hypot(lx, lz);
  lx /= ll; lz /= ll;
  // the head direction in the player's own frame (the model is tipped in me.group's frame)
  const yaw = me.group.rotation.y;
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const lLocalX = lx * cy - lz * sy;
  const lLocalZ = lx * sy + lz * cy;
  // the parked bike becomes a tumbling one: its collider and nav obstacle come out until it stops
  if (bike.collider) {
    world.removeCollider(bike.collider, true);
    bikeColliders.delete(bike.collider.handle);
    bike.collider = null;
  }
  unbikeObstacle(bike);
  const vy = stumble ? 0 : Math.min(2.5, (soft ? 1.1 : 0.4) * (glance ? 0.5 : 1) + speed * (soft ? 0.12 : 0.08));
  // what is different about this one
  const vr = { phase: rr(0, 6.28), rate: rr(12, 18), dur: rr(0.88, 1.18), mirror: Math.random() < 0.5 ? -1 : 1, lie: rr(0.85, 1.25) };
  crash = {
    stumble, soft, speed, bike, phase: "fall", t: 0, pt: 0, vr,
    vx: stumble ? ox * 0.5 : ox, vz: stumble ? oz * 0.5 : oz,
    vy, air: !stumble, floor: me.group.position.y, kerbT: 0,
    // the vehicle gives the bike a shove away from it; a light one just drops it
    bvx: soft ? fx * speed * 0.35 : nx * speed * 0.12, bvz: soft ? fz * speed * 0.35 : nz * speed * 0.12,
    lx: lLocalX, lz: lLocalZ,
    tFall: (stumble ? 1.1 : Math.max(0.5, (2 * vy) / GRAVITY + 0.2)) * vr.dur,
    spin: 0,
    spinV: speed > 8.5 || glance ? (Math.random() < 0.5 ? -1 : 1) * Math.min(4, Math.max(1.5, (speed - 6) * 0.7)) : 0,
    lieHold: (speed < 6 ? 1.2 : 2.2) * vr.lie,
    angle: 0,
    // the bike: thrown up, flips end over end, bounces, comes to rest on its side
    bt: { y: 0, vy: soft ? 1.2 + speed * 0.1 : 0.6 + speed * 0.05, pitch: 0, pitchV: (Math.random() < 0.5 ? -1 : 1) * Math.min(7, speed * 0.7) * (soft ? 1 : 0.5), roll: 0.15, base: bike.stand.position.y, landed: false },
  };
  bike.model.group.rotation.set(0, 0, 0.15);
  if (glance) logLine("Side-swiped!", true);
  impactFx(speed, !soft);
}
function endCrash() {
  const { bike } = crash;
  const p = me.group.position;
  bike.stand.position.y = crash.bt.base;
  parkBike(bike, bike.stand.position.x, bike.stand.position.y, bike.stand.position.z, bike.heading);
  bike.model.group.rotation.set(0, 0, 1.2); // on its side
  placeBody(p.x, p.y, p.z);
  vel.x = vel.z = 0;
  human.vx = human.vz = 0;
  human.heading = me.group.rotation.y;
  limp = crash.stumble ? 2.5 : 5;
  crash = null;
  hero.update(0, { speed: 0, grounded: true, turnRate: 0, facing: me.group.rotation.y, lookAt: null, talk: 0 }); // back to a plain upright pose
}
const LIE0 = { spine: 0.1, aL: 0.5, aR: -0.25, oL: 0.38, oR: 0.22, eL: 0.7, eR: 0.3, tL: 0.45, tR: 0.05, kL: 0.8, kR: 0.25, head: 0 };
const mirrorLimbs = (o, m) => (m > 0 ? o : { ...o, aL: o.aR, aR: o.aL, oL: o.oR, oR: o.oL, eL: o.eR, eR: o.eL, tL: o.tR, tR: o.tL, kL: o.kR, kR: o.kL });
const lerpN = (a, b, k) => a + (b - a) * k;
// the limbs: arms reach for the ground, then are thrown wide; the head snaps on landing; the legs trail in the slide;
// in the get-up he props on his arms, comes to his knees and stands
function crashLimbs(c) {
  const LIE = mirrorLimbs(LIE0, c.vr.mirror);
  const out = {};
  if (c.phase === "fall") {
    const k = Math.min(1, c.t / c.tFall);
    const amp = c.stumble ? 0.5 : 1;
    const fl = Math.sin(c.t * c.vr.rate + c.vr.phase);
    const brace = smooth01((k - 0.03) / 0.45); // bent, asymmetric protection rather than locked elbows at shoulder height
    const air = {
      spine: -0.15 * k,
      aL: (0.12 + 0.72 * brace + 0.14 * fl) * amp, aR: (0.16 + 0.64 * brace - 0.12 * fl) * amp,
      oL: (0.06 + 0.34 * brace + 0.08 * fl) * amp, oR: (0.08 + 0.26 * brace - 0.06 * fl) * amp,
      eL: (0.16 + 0.68 * brace + 0.08 * fl) * amp, eR: (0.18 + 0.62 * brace - 0.06 * fl) * amp,
      tL: (0.6 - 0.5 * fl) * amp, tR: (0.1 + 0.5 * fl) * amp, kL: (0.5 + 0.3 * fl) * amp, kR: (0.4 - 0.3 * fl) * amp,
      head: -0.3 * k,
    };
    const since = c.t - c.tFall;
    const settle = c.stumble ? 0 : smooth01(since / 0.4);
    for (const key in LIE) out[key] = lerpN(air[key], LIE[key], settle);
    if (since > 0 && !c.stumble) {
      out.head = -0.8 * Math.exp(-since * 7) * Math.cos(since * 18); // the head whips back and settles
      const slide = Math.min(1, Math.hypot(c.vx, c.vz) / 3);
      out.tL -= 0.6 * slide * settle; // the legs trail behind in the slide
      out.tR -= 0.5 * slide * settle;
      out.kL *= 1 - 0.5 * slide;
    }
  } else if (c.phase === "lie") Object.assign(out, LIE);
  else {
    const k = c.pt / c.standDur;
    const kneel = smooth01((k - 0.3) / 0.2) * (1 - smooth01((k - 0.65) / 0.3));
    const prop = smooth01(k / 0.2) * (1 - smooth01((k - 0.35) / 0.2));
    const base = Math.max(0, 1 - k / 0.25);
    const tuck = { spine: -0.45, aL: 0.9, aR: 0.9, oL: 0.2, oR: 0.2, eL: 0.3, eR: 0.3, tL: 1.1, tR: 1.0, kL: 1.9, kR: 1.7, head: 0.1 };
    const push = { spine: 0, aL: 0.6, aR: 0.6, oL: 0.08, oR: 0.08, eL: 0.1, eR: 0.1, tL: 0, tR: 0, kL: 0, kR: 0, head: 0 };
    for (const key in LIE) out[key] = LIE[key] * base + tuck[key] * kneel + push[key] * prop;
  }
  return out;
}
function crashFrame(dt) {
  const c = crash;
  const p = me.group.position;
  c.t += dt;
  c.kerbT -= dt;
  const sp0 = Math.hypot(c.vx, c.vz);
  // the body: flight, then a slide
  if (c.phase === "fall") {
    c.vy -= GRAVITY * dt;
    p.y += c.vy * dt;
    const g = groundAt(p.x, p.z, p.y + 1.0);
    if (g !== null) {
      // a kerb in the slide: a hop and an extra roll
      if (!c.air && c.kerbT <= 0 && sp0 > 2.5 && Math.abs(g - c.floor) > 0.06) {
        c.vy = 1.3;
        c.air = true;
        c.kerbT = 1;
        c.spinV += (Math.random() < 0.5 ? -1 : 1) * 3;
        FX.shake = Math.max(FX.shake, 0.25);
        crashSound(3, false, false);
      }
      c.floor = g;
    }
    if (p.y <= c.floor) {
      p.y = c.floor;
      c.vy = 0;
      c.air = false;
    }
    if (!c.air && sp0 > 0) {
      const d = Math.min(sp0, SLIDE_DECEL * dt);
      c.vx -= (c.vx / sp0) * d;
      c.vz -= (c.vz / sp0) * d;
    }
    const sp = Math.hypot(c.vx, c.vz);
    if (sp > 0.05) {
      const hit = world.castRay(new RAPIER.Ray({ x: p.x, y: p.y + 0.6, z: p.z }, { x: c.vx / sp, y: 0, z: c.vz / sp }), sp * dt + 0.35, true, undefined, undefined, undefined, body.rigid, fixedOnly);
      if (hit) c.vx = c.vz = 0;
      else {
        p.x += c.vx * dt;
        p.z += c.vz * dt;
      }
      // a fast fall rolls along the road while it slides
      if (c.spinV && sp0 > 0.05) c.spin += c.spinV * (sp / Math.max(sp0, 0.01 + sp)) * dt;
    }
  }
  // the machine: thrown up, tumbles, bounces, slides on its side
  const b = c.bike;
  const bt = c.bt;
  bt.vy -= GRAVITY * dt;
  bt.y += bt.vy * dt;
  if (bt.y <= 0) {
    bt.y = 0;
    if (bt.vy < -1.2) bt.vy = -bt.vy * 0.35; // a bounce
    else { bt.vy = 0; bt.landed = true; }
  }
  if (bt.landed) {
    bt.pitchV *= Math.exp(-dt * 3);
    bt.pitch += bt.pitchV * dt;
    const tgt = Math.round(bt.pitch / (2 * Math.PI)) * 2 * Math.PI; // ends the right way up (on its side), not mid-flip
    bt.pitch += (tgt - bt.pitch) * (1 - Math.exp(-dt * 6));
  } else bt.pitch += bt.pitchV * dt;
  bt.roll += (1.2 - bt.roll) * (1 - Math.exp(-dt * (bt.landed ? 10 : 4)));
  b.stand.position.y = bt.base + bt.y;
  b.model.group.rotation.set(bt.pitch, 0, bt.roll);
  const bsp = Math.hypot(c.bvx, c.bvz);
  if (bsp > 0.05) {
    const d = Math.min(bsp, BIKE_DECEL * dt);
    c.bvx -= (c.bvx / bsp) * d;
    c.bvz -= (c.bvz / bsp) * d;
    b.stand.position.x += c.bvx * dt;
    b.stand.position.z += c.bvz * dt;
    b.x = b.stand.position.x;
    b.z = b.stand.position.z;
  }
  placeBody(p.x, p.y, p.z);
  // the pose: upright idle, tipped about the hips
  let angle = 0, lift = 0;
  if (c.phase === "fall") {
    const k = c.t / c.tFall;
    if (c.stumble) angle = 0.5 * Math.sin(Math.PI * Math.min(1, k)); // reels back and recovers
    else {
      angle = (Math.PI / 2) * smooth01(Math.pow(Math.min(1, k), 1.4));
      if (k >= 1) lift = 0.06 * Math.exp(-(c.t - c.tFall) * 9) * Math.abs(Math.sin((c.t - c.tFall) * 14)); // a small bounce on landing
    }
    if (k >= 1 && (c.stumble || (Math.hypot(c.vx, c.vz) < 0.3 && !c.air) || c.t > 4.5)) {
      c.vx = c.vz = 0;
      c.pt = 0;
      if (c.stumble) { c.angle = 0; return endCrash(); }
      c.spin = ((c.spin + Math.PI) % (2 * Math.PI)) - Math.PI;
      c.phase = "lie";
    }
  } else if (c.phase === "lie") {
    c.pt += dt;
    angle = Math.PI / 2;
    lift = 0.012 * Math.sin(c.pt * 3); // breathing
    if (c.pt >= c.lieHold) {
      c.phase = "stand";
      c.pt = 0;
      c.spin0 = c.spin;
      c.standDur = rr(2.3, 2.9);
    }
  } else if (hero.getUpSupported) {
    // up off the ground by planting the hands and stepping the feet (character.js getUp); it places the body itself
    c.pt += dt;
    c.gu ||= { t: 0, lx: c.lx, lz: c.lz, spin0: c.spin0, lead: c.vr.mirror || 1, floor: 0, groundAt, limbs: crashLimbs(c) };
    c.gu.t = c.pt;
    c.angle = -1;
    hero.update(dt, { speed: 0, grounded: true, turnRate: 0, facing: me.group.rotation.y, lookAt: null, talk: 0, getUp: c.gu });
    if (c.gu.done) {
      // the holder is back to its idle place: move the player to where the pelvis ended up, facing as the body does
      const y = me.group.rotation.y, cy = Math.cos(y), sy = Math.sin(y);
      p.x += (c.gu.lx * cy + c.gu.lz * sy) * c.gu.shift;
      p.z += (-c.gu.lx * sy + c.gu.lz * cy) * c.gu.shift;
      me.group.rotation.y = y + c.gu.yaw;
      c.spin = 0;
      endCrash();
    }
    return;
  } else {
    c.pt += dt;
    const k = c.pt / c.standDur;
    c.spin = c.spin0 * (1 - smooth01(k / 0.3)); // roll onto the back, then up
    const A0 = Math.PI / 2;
    // props up on the arms, comes to his knees, then stands
    if (k < 0.3) angle = A0 - 0.35 * smooth01(k / 0.3);
    else if (k < 0.65) angle = lerpN(A0 - 0.35, 0.3, smooth01((k - 0.3) / 0.35));
    else angle = 0.3 * (1 - smooth01((k - 0.65) / 0.35));
    lift = -0.4 * smooth01((k - 0.3) / 0.2) * (1 - smooth01((k - 0.65) / 0.3)); // hips low on the knees
    if (k >= 1) {
      c.spin = 0;
      return endCrash();
    }
  }
  c.angle = angle;
  hero.update(dt, { speed: 0, grounded: true, turnRate: 0, facing: me.group.rotation.y, lookAt: null, talk: 0, limbs: crashLimbs(c) });
  hero.applyTip({ angle, lx: c.lx, lz: c.lz, spin: c.spin, lift });
}
function finishSeq() {
  const { bike, off } = seq;
  seq = null;
  if (rideRig.position.z) {
    const w = me.group.localToWorld(new THREE.Vector3(0, 0, rideRig.position.z));
    me.group.position.set(w.x, me.group.position.y, w.z);
    placeBody(w.x, me.group.position.y, w.z);
  }
  rideRig.position.set(0, 0, 0);
  if (!off) {
    rideRig.rotation.z = 0;
    rideRig.add(hero.model);
    riding = { bike, r: newRide(me.group.rotation.y) };
    riding.r.footDown = 1;
    return;
  }
  const p = me.group.position;
  const heading = riding.r.heading;
  rideRig.remove(bike.model.group);
  parkBike(bike, p.x, p.y, p.z, heading);
  engine.set(1300, 0, false);
  engine.horn(false);
  me.group.add(hero.model);
  me.group.remove(rideRig);
  // the body steps to where the person is standing, on the left of the machine
  placeBody(p.x - Math.cos(heading) * 0.55, p.y, p.z + Math.sin(heading) * 0.55);
  vel.x = vel.z = 0;
  riding = null;
}
const _w = { saddle: new THREE.Vector3(), gripL: new THREE.Vector3(), gripR: new THREE.Vector3(), pedalL: new THREE.Vector3(), pedalR: new THREE.Vector3(), groundL: new THREE.Vector3(), groundR: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3(), back: new THREE.Vector3() };
function rideFrame(dt) {
  const { bike, r } = riding;
  let pedal = keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0;
  let brake = keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0;
  let steer = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
  if (stickVec.y < -0.2) pedal = Math.max(pedal, Math.min(1, -stickVec.y * 1.25));
  if (stickVec.y > 0.2) brake = Math.max(brake, Math.min(1, stickVec.y * 1.25));
  steer = Math.max(-1, Math.min(1, steer + stickVec.x));
  const sprint = keys.has("ShiftLeft") || keys.has("ShiftRight") || Math.hypot(stickVec.x, stickVec.y) > 0.95;
  const before = body.rigid.translation();
  const spec = bike.model.spec;
  const { vx, vz } = stepBike(r, { pedal, brake, steer, sprint }, { grounded: body.grounded, grade: rideGrade }, dt, spec);
  if (spec.motor) {
    engine.set(r.rpm, r.throttle, true);
    engine.horn(keys.has("KeyH"));
  }
  // Nothing passes through a wall: look ahead of the front wheel (or behind the back one)
  const dir = Math.sign(r.v);
  if (dir) {
    const f = { x: (-Math.sin(r.heading) * dir), y: 0, z: (-Math.cos(r.heading) * dir) };
    const hit = world.castRayAndGetNormal(new RAPIER.Ray({ x: before.x, y: before.y - BODY_CENTRE + 0.5, z: before.z }, f), 1.2, true, undefined, undefined, undefined, body.rigid, (c) => !c.parent()?.isDynamic());
    if (hit && hit.toi < 0.92 + Math.abs(r.v) * dt) {
      const cHandle = (hit.collider ?? {}).handle ?? hit.colliderHandle;
      const veh = traffic && traffic.vehicleOfCollider(cHandle);
      const person = crowd && crowd.personOfCollider?.(cHandle);
      if (veh && Math.abs(r.v) > 2) {
        const v0 = r.v;
        r.v = 0;
        crashIntoVehicle(veh, v0, hit.normal);
        return;
      }
      if (person) {
        const v0 = r.v;
        r.v = 0;
        crowd.knockPerson?.(person, r.heading, v0);
        if (Math.abs(v0) > 2.5) {
          crashIntoVehicle(null, v0, hit.normal, "person");
          return;
        }
        logLine("Bump! Careful with pedestrians.", true);
        return;
      }
      if (!veh && Math.abs(r.v) > 4) {
        const v0 = r.v;
        r.v = 0;
        const parked = bikeColliders.has(cHandle);
        crashIntoVehicle(null, v0, hit.normal, parked ? "bike" : "wall");
        return;
      }
      if (Math.abs(r.v) > 3 && !veh) logLine("Bump! Mind the walls.", true);
      r.v = 0;
    }
  }
  physicsTime += dt;
  const moveX = r.v ? vx : 0;
  const moveZ = r.v ? vz : 0;
  let steps = 0;
  for (; physicsTime >= STEP && steps < 6; steps++) {
    physicsTime -= STEP;
    stepPhysics(moveX, moveZ, 0);
  }
  if (physicsTime > STEP) physicsTime = 0;
  const after = body.rigid.translation();
  const flat = Math.hypot(after.x - before.x, after.z - before.z);
  if (body.grounded && flat > 0.02) {
    // the road's slope under the wheels, from how far the body rose per metre travelled
    const g = Math.max(-0.25, Math.min(0.25, ((after.y - before.y) / flat) * Math.sign(r.v || 1)));
    rideGrade += (g - rideGrade) * (1 - Math.exp(-dt * 6));
  } else if (body.grounded) rideGrade *= 1 - Math.min(1, dt * 3);
  // blocked by something the look-ahead missed (a corner, a kerb too tall to climb)
  const expected = Math.abs(r.v) * steps * STEP; // physics may take 0, 1 or 2 steps in a frame
  if (body.grounded && expected > 0.03 && flat < expected * 0.3) r.v *= 0.3;
  if (body.impact > 0.5 && body.grounded) {
    landBob = Math.min(0.09, body.impact * 0.025); // tyres and saddle give a little on landing
    body.impact = 0;
  }
  landBob *= Math.exp(-dt * 9);
  me.group.position.set(after.x, after.y - BODY_CENTRE, after.z);
  me.group.rotation.y = r.heading;
  rideRig.rotation.z = -r.lean;
  rideRig.position.y = 0; // (a landing bob used to dip the whole rig, wheels included, up to 9 cm into the road)
  bike.model.pose({ steerAngle: r.steer, roll: r.roll, crankAngle: r.crank, kickstand: false, brake: brake > 0 });
  me.group.updateMatrixWorld(true);
  const m = bike.model;
  m.saddle.getWorldPosition(_w.saddle);
  m.grips[0].getWorldPosition(_w.gripL);
  m.grips[1].getWorldPosition(_w.gripR);
  m.pedals[1].getWorldPosition(_w.pedalL);
  m.pedals[0].getWorldPosition(_w.pedalR);
  const q = rideRig.getWorldQuaternion(new THREE.Quaternion());
  _w.right.set(1, 0, 0).applyQuaternion(q);
  _w.up.set(0, 1, 0).applyQuaternion(q);
  _w.back.set(0, 0, 1).applyQuaternion(q);
  me.group.localToWorld(_w.groundL.set(-0.36, 0.1, 0.12));
  me.group.localToWorld(_w.groundR.set(0.36, 0.1, 0.12));
  hero.update(dt, {
    speed: 0,
    grounded: true,
    turnRate: 0,
    facing: r.heading,
    lookAt: null,
    talk: 0,
    ride: { ...(_w), crank: spec.motor ? 0.6 : r.crank, effort: r.effort, footDown: r.footDown, backing: r.backing, backDist: r.backDist, posture: spec.posture },
  });
  // camera swings round behind the rider while moving, unless you are looking around
  if (!drag && Math.abs(r.v) > 1) camYaw = lerpAngle(camYaw, r.heading, 1 - Math.exp(-dt * 1.6));
  airTime = body.grounded ? 0 : airTime + dt;
}

const fixedOnly = (c) => {
  const p = c.parent();
  return !p || p.isFixed();
};
function groundAt(x, z, fromY) {
  const hit = world.castRay(new RAPIER.Ray({ x, y: fromY, z }, DOWN), 1.5, true, undefined, undefined, undefined, body.rigid, fixedOnly);
  return hit ? fromY - hit.toi : null;
}
let camNow = 5.5;
let sendTimer = 0;
let slowTimer = 0;
let lastSent = "";
const _interp = { x: 0, y: 0, z: 0, ry: 0, vx: 0, vy: 0, vz: 0 };
const lerpAngle = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

// driveable cars (drive.js): parked cars, the vehicle physics, the dashboard and the cameras
const drive = createDriving({ THREE, RAPIER, scene, world, camera, traffic, worldInfo, keys, STEP, BODY_CENTRE, getHero: () => hero, getMe: () => me, playerBody: body, placeBody, logLine, getAudio: () => fxCtx || voice.ctx || null, getView: () => ({ yaw: camYaw, pitch: camPitch, dragging: Boolean(drag) }), isBusy: () => Boolean(seq || crash || riding) });
let lastWorldSave = 0;
function persistWorldState() {
  if (!me || !body.rigid) return;
  const p = me.group.position;
  const state = {
    version: 1,
    profile: { name: me.name, color: me.color, shirt: me.shirt },
    x: p.x, y: p.y, z: p.z, ry: me.group.rotation.y,
    vx: vel.x, vz: vel.z, bodyVy: body.vy, grounded: body.grounded,
    human: Object.fromEntries(["vx", "vz", "heading", "stamina", "leanFwd", "leanSide", "stagger", "fallen", "pivoting"].map((key) => [key, human[key]])),
    jump: Object.fromEntries(["phase", "t", "dur", "depth", "crouch", "run", "launchV"].map((key) => [key, jumpState[key]])),
    camera: { yaw: camYaw, pitch: camPitch, dist: camDist, now: camNow },
    minutes: daylight.minutes(),
  };
  if (riding) {
    state.ride = { index: bikes.indexOf(riding.bike) };
    for (const key of RIDE_STATE_KEYS) state.ride[key] = riding.r[key];
  } else if (pendingRideState) state.ride = pendingRideState;
  try { sessionStorage.setItem(WORLD_STATE_KEY, JSON.stringify(state)); } catch {}
}
addEventListener("pagehide", persistWorldState);
function frame() {
  requestAnimationFrame(frame);
  const rawDt = Math.min(clock.getDelta(), 0.1);
  stepFx(rawDt);
  const dt = paused ? 0 : rawDt * timeScale * FX.slowK;
  const now = performance.now();

  if (!me) return; // the join screen has a pre-rendered flyover (CSS): nothing is drawn in 3D until the player is in
  const pos = me.group.position;
  if (paused) {
    // test hook: nothing moves (the scene is still drawn), the test steps it with crashStep / rideStep / advance
  } else if (seq && hero) seqFrame(dt);
  else if (crash && hero) crashFrame(dt);
  else if (drive.active && hero) drive.frame(dt); // while driving, drive.js steps the physics world
  else if (riding && hero) rideFrame(dt);
  else walkFrame(dt, now);
  // Shadows only where the player can see them: far chunks stop casting (4 times a second)
  if (now - shadowTick > 250) {
    shadowTick = now;
    worldInfo.updateSigns(pos.x, pos.z);
    for (const c of worldInfo.chunks) {
      const d = Math.hypot(c.x - pos.x, c.z - pos.z);
      c.mesh.castShadow = c.cast && d < SHADOW_RANGE + CHUNK_HALF;
      c.mesh.visible = d < CHUNK_RANGE + CHUNK_HALF * 1.4; // the map is 8 km long now: chunks beyond the fog are not drawn at all
    }
  }
  worldInfo.tiu?.update?.(dt);
  updateRideHint();
  daylight.update(dt / (timeScale || 1), pos);
  look.update(dt, SUN_OFFSET.clone().normalize(), Math.max(0, Math.min(1, 1 - daylight.state.night)));
  sun.position.copy(pos).add(SUN_OFFSET);
  sun.target.position.copy(pos);
  afterMove(dt, now, pos);
}
function updateRideHint() {
  if (drive.active || drive.near()) { const h = drive.hint(); $("#rideHint").textContent = h; $("#rideHint").hidden = !h; $("#ride").hidden = true; return; }
  const hint = $("#rideHint");
  const btn = $("#ride");
  let text = "";
  if (seq) {
    // what the character is doing while getting on or off
    const name = seq.steps[Math.max(0, seq.i)]?.name || "";
    hint.textContent = name.charAt(0).toUpperCase() + name.slice(1) + "…";
    hint.hidden = false;
    btn.hidden = true;
    return;
  }
  const near = riding ? null : nearestBike();
  if (riding && riding.bike.model.spec.motor) {
    const r = riding.r;
    const kmh = Math.round(Math.abs(r.v) * 3.6);
    text = r.v < -0.05 ? "Paddling it back · W to stop" : Math.abs(r.v) > 1.5 ? `${kmh} km/h${riding.bike.model.spec.cvt ? "" : " · gear " + r.gearNo} · W throttle · Shift full · S brake · H horn` : "E to get off · W throttle · hold S to back up · H horn";
  } else if (riding) text = riding.r.v < -0.05 ? "Walking it back · W to stop" : Math.abs(riding.r.v) > 1.5 ? "W pedal · S brake · A D steer · Shift sprint" : "E to get off · hold S to back up";
  else if (near) text = `E to ride the ${near.model.label}`;
  else if (me?.group) text = worldInfo.tiu?.doorHint?.(me.group.position.x, me.group.position.z) || "";
  hint.textContent = text;
  hint.hidden = !text;
  btn.hidden = !(riding || near);
  btn.textContent = riding ? "Get off" : "Ride";
}
function walkFrame(dt, now) {
  const pos = me.group.position;
  if (limp > 0) limp = Math.max(0, limp - dt);
  // My movement, relative to where the camera looks
  let mx = stickVec.x;
  let mz = stickVec.y;
  if (keys.has("KeyW") || keys.has("ArrowUp")) mz -= 1;
  if (keys.has("KeyS") || keys.has("ArrowDown")) mz += 1;
  if (keys.has("KeyA") || keys.has("ArrowLeft")) mx -= 1;
  if (keys.has("KeyD") || keys.has("ArrowRight")) mx += 1;
  const len = Math.hypot(mx, mz);
  let wantX = 0;
  let wantZ = 0;
  if (len > 0.05) {
    const speed = (keys.has("ShiftLeft") || keys.has("ShiftRight") ? RUN_SPEED : WALK_SPEED) * Math.min(1, len);
    const sin = Math.sin(camYaw);
    const cos = Math.cos(camYaw);
    wantX = ((mx * cos + mz * sin) / len) * speed;
    wantZ = ((-mx * sin + mz * cos) / len) * speed;
  }
  // Speed up and slow down over a moment, and turn the body toward the way it is going.
  // In the air there is nothing to push against, so the body keeps the speed it left the ground with.
  const inAir = jumpState.phase === "air" && !body.grounded;
  if (jumpState.phase === "land") {
    const give = Math.sin(Math.PI * Math.min(1, jumpState.t)) * Math.min(1, jumpState.depth / 0.2);
    wantX *= 1 - 0.6 * give;
    wantZ *= 1 - 0.6 * give;
  }
  // the body's own physics (humanphys.js): grip-limited speeding up, braking and turning, slopes,
  // tiredness, staggering after a push
  const running = keys.has("ShiftLeft") || keys.has("ShiftRight");
  const wish = (len > 0.05 ? Math.hypot(wantX, wantZ) / (running ? RUN_SPEED : WALK_SPEED) : 0) * (limp > 0 ? 0.45 : 1);
  const dirLen = Math.hypot(wantX, wantZ) || 1;
  human.vx = vel.x;
  human.vz = vel.z;
  if (Math.abs(wrapAngle(human.heading - me.group.rotation.y)) > 0.5) human.heading = me.group.rotation.y; // teleported or turned by a sequence
  stepHuman(human, { x: (wantX / dirLen) * wish, z: (wantZ / dirLen) * wish, run: running }, { grounded: !inAir, grade: walkGrade }, dt);
  vel.x = human.vx;
  vel.z = human.vz;
  const vx = vel.x;
  const vz = vel.z;
  const speedNow = Math.hypot(vx, vz);
  const facingBefore = me.group.rotation.y;
  me.group.rotation.y = human.heading;
  const turnRate = Math.atan2(Math.sin(me.group.rotation.y - facingBefore), Math.cos(me.group.rotation.y - facingBefore)) / Math.max(dt, 1e-3);
  const launchNow = updateJump(dt, keys.has("Space") || jumpHeld, speedNow);
  if (launchNow) pendingLaunch = launchNow; // used by the next physics step, which may come a frame later
  physicsTime += dt;
  let steps = 0;
  for (let i = 0; physicsTime >= STEP && i < 6; i++, steps++) {
    physicsTime -= STEP;
    stepPhysics(vx, vz, pendingLaunch);
    pendingLaunch = 0;
  }
  if (physicsTime > STEP) physicsTime = 0; // fell too far behind (tab was in the background)
  const t = body.rigid.translation();
  // the slope under the feet, from how far the body rose per metre walked (for the walking speed)
  {
    const flat = Math.hypot(t.x - pos.x, t.z - pos.z);
    // pressing into a wall: the body is held back, so the legs slow down instead of sliding at full pace
    if (steps && body.grounded && speedNow > 0.6) {
      const moved = flat / (steps * STEP);
      if (moved < speedNow * 0.7) {
        const k = Math.max(0.35, moved / speedNow);
        human.vx = vel.x *= k;
        human.vz = vel.z *= k;
      }
    }
    if (body.grounded && flat > 0.01) walkGrade += (Math.max(-0.4, Math.min(0.4, (t.y - BODY_CENTRE - pos.y) / flat)) - walkGrade) * Math.min(1, dt * 4);
  }
  if (t.y < -20) placeBody(0, 0, 72); // safety net: fell out of the world
  pos.set(t.x, t.y - BODY_CENTRE, t.z);
  airTime = body.grounded ? 0 : airTime + dt;
  if (body.impact > 5 && body.grounded && body.impact !== lastImpact) {
    lastImpact = body.impact; // a big drop: stumble or go down
    landHuman(human, body.impact);
  }
  // falling: an inverted pendulum about the feet (theta'' = g/L sin theta) until the body is on the
  // ground, then it lies there; in the last 1.4 s it pushes back up
  if (fall.gu) human.fallen = Math.max(human.fallen, 0.2); // no walking until the get-up is finished
  if (human.fallen > 0) {
    if (human.fallen < GETUP_TIME && fall.th >= Math.PI / 2 - 0.01 && hero?.getUpSupported) {
      // lying face down, head the way the player faced (the fall tips the body forward about the feet): hands down, push up, knees, one foot forward, stand
      fall.gu ||= { t: 0, lx: 0, lz: -1, spin0: 0, lead: Math.random() < 0.5 ? -1 : 1, floor: 0, groundAt, fromFeet: true, hStart: 0.124, limbs: fallLimbs(1) };
      fall.gu.t += dt;
    } else if (human.fallen < 1.4) fall.th = Math.max(0, fall.th - dt * (Math.PI / 2) / 1.2);
    else if (fall.th < Math.PI / 2) {
      if (fall.th === 0) { fall.th = 0.08; fall.w = 0.8; }
      fall.w += (GRAVITY / 0.95) * Math.sin(fall.th) * dt;
      // the hands, then the chest take the ground: slow down smoothly over the last 0.5 rad instead of stopping dead
      if (fall.th > 1.1) fall.w = Math.min(fall.w, Math.max(0.3, (Math.PI / 2 - fall.th) * 5));
      fall.th += fall.w * dt;
      if (fall.th >= Math.PI / 2) { fall.th = Math.PI / 2; fall.w = 0; }
    }
  } else fall.th = Math.max(0, fall.th - dt * 1.5);
  if (hero) {
    // Who to look at: the closest person within a few metres
    let nearest = null;
    for (const a of players.values()) if (a.dist < 7 && (!nearest || a.dist < nearest.dist)) nearest = a;
    let talk = 0;
    if (voice.talking && voice.analyser) talk = Math.min(1, level(voice.analyser) * 9);
    else if (me.bubble && now - (me.bubbleUntil - CHAT_BUBBLE_MS) < 1600) talk = 0.25 + 0.25 * Math.sin(now / 55) * Math.sin(now / 23);
    hero.update(dt, {
      speed: speedNow,
      grounded: jumpState.phase === "air" ? false : airTime < 0.15,
      jump: { phase: jumpState.phase, t: jumpState.t, crouch: jumpState.crouch, run: jumpState.run, vy: body.vy, launchV: jumpState.launchV || Math.sqrt(2 * GRAVITY * JUMP_HEIGHT.stand) },
      turnRate,
      leanFwd: human.leanFwd,
      leanSide: human.leanSide,
      down: fall.gu ? 0 : fall.th,
      limbs: !fall.gu && fall.th > 0.02 ? fallLimbs(fall.th / (Math.PI / 2)) : undefined,
      getUp: fall.gu || undefined,
      stagger: human.stagger > 0 || limp > 0,
      facing: me.group.rotation.y,
      lookAt: nearest ? lookTarget.set(nearest.group.position.x, nearest.group.position.y + 1.8, nearest.group.position.z) : null,
      friendly: Boolean(nearest),
      gesture: greetingOf(me, now),
      talk,
      groundAt,
    });
    if (fall.gu?.done) {
      // up: the player stands where the pelvis ended up, facing the way the body was
      const g = fall.gu, y = me.group.rotation.y, cy = Math.cos(y), sy = Math.sin(y);
      const nx = pos.x + (g.lx * cy + g.lz * sy) * g.shift, nz = pos.z + (-g.lx * sy + g.lz * cy) * g.shift;
      me.group.rotation.y = y + g.yaw;
      human.heading = me.group.rotation.y;
      human.fallen = 0;
      human.vx = human.vz = 0;
      fall.th = 0;
      fall.gu = null;
      placeBody(nx, pos.y, nz);
      pos.set(nx, pos.y, nz);
      hero.update(0, { speed: 0, grounded: true, turnRate: 0, facing: me.group.rotation.y, lookAt: null, talk: 0 });
    }
  }
}
let reflectionsDone = false;
// If the device cannot keep up with high quality, step down on its own after a few seconds.
const fullShadowInterval = HIGH ? 1 / 30 : 0; // 4K static-world shadows look continuous at 30 Hz; 120 Hz screens should not redraw them 120 times
const perf = { shadowInterval: fullShadowInterval, shadowWait: 0, level: 0, since: 0, win: 0, dts: [], good: 0, grace: 0, retried: [0, 0, 0], hitches: [] };
sun.shadow.autoUpdate = perf.shadowInterval === 0;
sun.shadow.needsUpdate = true;
// Frame-rate governor, v2. Differences from v1: it only starts after you have actually spawned (v1's
// clock ran on the loading and join screens), it judges the MEDIAN frame time (a few spawn hitches
// cannot trigger it), and it steps back UP when the laptop has headroom (one retry per step).
// Steps down: no ambient occlusion -> 2048 sun shadows, 0.9x pixels, nearer cull -> no sun shadows,
// 0.65x pixels, nearest cull. Skipped when the address says ?q=high.
const FORCE_HIGH = new URLSearchParams(location.search).get("q") === "high";
let cullRange = 130; // people and vehicles further than this from the player are not drawn
const composerHQ = composer;
const setShadowMap = (n) => { sun.shadow.mapSize.set(n, n); sun.shadow.map?.dispose(); sun.shadow.map = null; sun.shadow.needsUpdate = true; };
const GOV = [
  { down: () => { composer = null; }, up: () => { if (composerHQ) { composer = composerHQ; composer.setPixelRatio(renderer.getPixelRatio()); resize(); } } },
  { down: () => { setShadowMap(2048); renderer.setPixelRatio(Math.min(devicePixelRatio, 0.9)); resize(); cullRange = 100; },
    up: () => { setShadowMap(HIGH ? 4096 : 2048); renderer.setPixelRatio(Math.min(devicePixelRatio, 1.25)); resize(); cullRange = 130; } },
  { down: () => { setShadowMap(1024); perf.shadowInterval = 1 / 15; perf.shadowWait = 0; sun.shadow.autoUpdate = false; renderer.setPixelRatio(Math.min(devicePixelRatio, 0.65)); resize(); cullRange = 75; },
    up: () => { setShadowMap(2048); perf.shadowInterval = fullShadowInterval; perf.shadowWait = 0; sun.shadow.autoUpdate = perf.shadowInterval === 0; renderer.setPixelRatio(Math.min(devicePixelRatio, 0.9)); resize(); cullRange = 100; } },
];
function watchPerformance(dt) {
  // Scheduled light-level refreshes avoid rerendering the static city while keeping the global shadow system live.
  if (perf.shadowInterval > 0) {
    perf.shadowWait -= dt;
    if (perf.shadowWait <= 0) {
      perf.shadowWait = Math.max(0, perf.shadowWait + perf.shadowInterval);
      sun.shadow.needsUpdate = true;
    }
  }
  if (!document.body.classList.contains("playing")) return;
  perf.since += dt;
  // keep the 12 worst frames of the first 25 s after spawn: __tiu.spawnHitches()
  if (perf.since < 25 && dt > 0.05) {
    perf.hitches.push({ at: +perf.since.toFixed(2), ms: Math.round(dt * 1000) });
    if (perf.hitches.length > 12) { perf.hitches.sort((x, y) => y.ms - x.ms); perf.hitches.length = 12; }
  }
  if (FORCE_HIGH) return;
  if (perf.since < 5) return; // first seconds after spawn: textures and buffers are still uploading
  if (perf.grace > 0) { perf.grace -= dt; return; }
  perf.dts.push(dt);
  perf.win += dt;
  if (perf.win < 3) return;
  perf.dts.sort((x, y) => x - y);
  const fps = 1 / perf.dts[perf.dts.length >> 1]; // median frame time, so isolated hitches do not count
  perf.dts.length = 0; perf.win = 0;
  if (fps < 26 && perf.level < GOV.length) {
    GOV[perf.level++].down();
    perf.good = 0;
    perf.grace = 2;
    logLine(`Running at ${Math.round(fps)} FPS, so graphics went down a step (${perf.level}/${GOV.length}). Add ?q=high to the address to stop that.`, true);
  } else if (fps > 50 && perf.level > 0) {
    perf.good += 3;
    const i = perf.level - 1;
    if (perf.good >= 9 && perf.retried[i] < 1) {
      perf.retried[i]++;
      GOV[i].up();
      perf.level = i;
      perf.good = 0;
      perf.grace = 3;
      logLine(`Plenty of headroom (${Math.round(fps)} FPS), so graphics went back up a step (${perf.level}/${GOV.length}).`, true);
    }
  } else perf.good = 0;
}
let cullT = 0;
const _cp = new THREE.Vector3();
function cullStreet(dt, pos) {
  cullT -= dt;
  if (cullT > 0 || !traffic) return;
  cullT = 0.25;
  const r2 = cullRange * cullRange;
  const near = (o) => { const q = o.position; const dx = q.x - pos.x, dz = q.z - pos.z; return dx * dx + dz * dz < r2; };
  for (const v of traffic.vehicles) {
    v.mesh.visible = near(v.mesh);
    const ud = v.mesh.userData;
    if (v.mesh.visible && ud.setLod) {
      const q = v.mesh.position, dx = q.x - pos.x, dz = q.z - pos.z, d2 = dx * dx + dz * dz;
      if (ud.lodFar ? d2 < 32 * 32 : d2 > 38 * 38) { if (ud.setLod(!ud.lodFar) !== false) ud.lodFar = !ud.lodFar; }
    }
  }
  // people.js culls the crowd itself every frame (view + distance); setting visible here drew everyone within cullRange, behind the camera and on full bodies, one frame in every 0.25 s
  if (crowd) crowd.maxDist = cullRange;
}
function afterMove(dt, now, pos) {
  watchPerformance(dt / (timeScale || 1));
  if (!reflectionsDone) {
    reflectionsDone = true;
    captureReflections();
  }
  animateWorld(now / 1000); // leaves moving in the breeze
  updateStreet(dt, pos);
  minimap.update(dt);
  for (const p of props) {
    const pt = p.body.translation();
    if (pt.y < -20) {
      p.body.setTranslation(p.home, true);
      p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
    p.mesh.position.copy(pt);
    p.mesh.quaternion.copy(p.body.rotation());
  }

  // Other people: drawn ~120 ms in the past, interpolated between real snapshots (see interp.js)
  for (const a of players.values()) {
    const p = a.group.position;
    const px = p.x, pz = p.z;
    sampleTrack(a.track, performance.now(), _interp, dt);
    p.set(_interp.x, _interp.y, _interp.z);
    a.vy = _interp.vy;
    const moved = Math.hypot(p.x - px, p.z - pz);
    const before = a.group.rotation.y;
    a.group.rotation.y = _interp.ry;
    a.dist = Math.hypot(p.x - pos.x, p.z - pos.z);
    showRemoteBike(a, dt, moved);
    // someone beside me offers a hand: take it
    if (a.gest === 3 && a.dist < 1.9 && !riding && now > myGreet.until && now > myGreet.cool && partnerOf(a) === me) {
      greet(3, true);
      myGreet.cool = now + 6000;
      logLine(`You shook hands with ${a.name}.`, true);
    }
    animateRemote(a, dt, moved, Math.atan2(Math.sin(a.group.rotation.y - before), Math.cos(a.group.rotation.y - before)), now);
  }
  for (const a of [me, ...players.values()]) {
    if (a.bubble && now > a.bubbleUntil) {
      a.group.remove(a.bubble);
      disposeLabel(a.bubble);
      a.bubble = null;
    }
    a.ring.rotation.z += dt * 2;
  }

  // Send my position 10 times a second, only when it changed
  sendTimer += dt;
  if (sendTimer >= 0.1) {
    sendTimer = 0;
    const lean = riding ? riding.r.lean : 0;
    const code = riding ? rideCode(riding.bike.model) : 0;
    const gcode = now < myGreet.until ? myGreet.code : 0;
    const state = `${pos.x.toFixed(2)},${pos.y.toFixed(2)},${pos.z.toFixed(2)},${me.group.rotation.y.toFixed(2)},${code},${lean.toFixed(2)},${jumpState.phase},${(jumpState.crouch || 0).toFixed(2)},${gcode}`;
    if (state !== lastSent) {
      lastSent = state;
      sendMsg({ t: "pos", x: pos.x, y: pos.y, z: pos.z, ry: me.group.rotation.y, b: code, l: lean, j: Math.max(0, JUMP_PHASES.indexOf(jumpState.phase)), c: +(jumpState.crouch || 0).toFixed(2), g: gcode });
    }
  }
  slowTimer += dt;
  if (slowTimer >= 0.3) {
    slowTimer = 0;
    updateVoiceLinks();
    updateNearby();
  }
  updateAudioPositions(camYaw);
  if (now - lastWorldSave >= 250) {
    lastWorldSave = now;
    persistWorldState();
  }

  // Camera follows behind and above, and moves in closer rather than passing through a wall
  const eye = { x: pos.x, y: pos.y + (riding ? 1.75 : 1.55), z: pos.z };
  const dir = { x: Math.sin(camYaw) * Math.cos(camPitch), y: Math.sin(camPitch), z: Math.cos(camYaw) * Math.cos(camPitch) };
  const hit = world.castRay(new RAPIER.Ray(eye, dir), camDist + 0.4, true, undefined, undefined, undefined, body.rigid, fixedOnly);
  const reach = Math.max(0.6, (hit ? Math.min(camDist, hit.toi - 0.3) : camDist));
  camNow += (reach - camNow) * (reach < camNow ? 1 : 1 - Math.exp(-dt * 6));
  camera.position.set(eye.x + dir.x * camNow, Math.max(0.25, eye.y + dir.y * camNow), eye.z + dir.z * camNow);
  camera.lookAt(eye.x, eye.y, eye.z);
  if (FX.shake > 0.01) {
    const a = FX.shake;
    camera.position.x += (Math.random() - 0.5) * 0.24 * a;
    camera.position.y += (Math.random() - 0.5) * 0.24 * a;
    camera.position.z += (Math.random() - 0.5) * 0.24 * a;
    camera.rotation.z += (Math.random() - 0.5) * 0.06 * a;
  }
  if (debugCam) {
    camera.position.set(debugCam[0], debugCam[1], debugCam[2]);
    camera.lookAt(debugCam[3], debugCam[4], debugCam[5]);
  }
  me.tag.visible = camNow > 2.6; // my own name tag gets in the way up close
  if (drive.active) drive.camera(dt); // the car's camera replaces the walking one
  scene.userData.cullTrees?.(camera, me.group.position.x, me.group.position.z, sun.castShadow);
  runInstanceCull(camera, me.group.position.x, me.group.position.z, sun.castShadow);
  draw();
}
// ---------- loading ----------
// The name form is on screen from the start, with a progress bar in it and the button off. Behind it the
// canvas stays hidden until the characters, the cars and the shirts have loaded and the shaders are compiled;
// then the drone shot fades in and the button turns on, so it starts smooth instead of stuttering in view.
let appReady = false;
(function loading() {
  const bar = $("#loadBar"), txt = $("#loadText"), pct = $("#loadPct"), tipEl = $("#loadTip"), btn = $("#enterBtn");
  const jobs = [
    ["the people", kitLoading],
    ["the crowd", bodiesLoading],
    ["your avatar", Promise.allSettled([playerKitLoading, avatarLoading, avatarKit("sof")])],
    ["the traffic", streetLife ? vehiclesReady() : null],
    ["the shirts", Promise.allSettled(["tiu", "reboot", "sof"].map((s) => loadPolo(s)))],
  ].filter(([, p]) => p);
  const total = jobs.length + 1; // and the graphics warm-up
  let done = 0;
  const show = (n) => {
    const v = Math.max(4, Math.min(100, Math.round(n * 100)));
    bar.style.width = v + "%";
    pct.textContent = v + "%";
  };
  txt.textContent = "Loading the campus…";
  const tick = (label) => {
    done++;
    show(done / total);
    if (label) txt.textContent = label;
  };
  // a line of advice under the bar, changing every few seconds
  const TIPS = [
    "Press <b>T</b> to step through the day, from dawn to midnight.",
    "Say hello with <b>1</b> (nomoshkar), <b>2</b> (wave) or <b>3</b> (handshake).",
    "Hold <b>V</b> to talk to whoever is standing near you.",
    "Autos and buses stop at the kerb to pick people up and drop them off.",
    "Stand in a car's way for a few seconds and the driver will get out to argue.",
    "Chat reaches everyone within 15 metres.",
  ];
  let tipAt = Math.floor(Math.random() * TIPS.length);
  tipEl.innerHTML = TIPS[tipAt];
  const tipTimer = setInterval(() => {
    tipEl.style.opacity = 0;
    setTimeout(() => {
      tipAt = (tipAt + 1) % TIPS.length;
      tipEl.innerHTML = TIPS[tipAt];
      tipEl.style.opacity = 1;
    }, 450);
  }, 4200);
  const reveal = () => {
    if (appReady) return;
    appReady = true;
    clearInterval(tipTimer);
    document.body.classList.remove("booting"); // the loader fades out, the join screen fades in
    btn.disabled = false;
    if (!resumeProfile || !joining) setTimeout(() => $("#name").focus(), 400);
  };
  Promise.all(jobs.map(([name, p]) => Promise.resolve(p).catch(() => {}).then(() => tick(`Loaded ${name}`))))
    .then(async () => {
      txt.textContent = "Getting the graphics ready…";
      await new Promise((r) => requestAnimationFrame(r));
      try {
        camera.position.set(focus.x, 55, focus.z + 120);
        camera.lookAt(focus.x, focus.height * 0.4, focus.z);
        camera.updateMatrixWorld(true);
        if (renderer.compileAsync) await renderer.compileAsync(scene, camera);
        else renderer.compile(scene, camera);
        draw(); // two real frames: shaders, shadow map and the AO buffers are made here, hidden, so the first frame in the game is smooth
        draw();
      } catch (e) {
        console.warn("warm-up failed", e);
      }
      tick("Ready");
    })
    .then(() => new Promise((r) => setTimeout(r, 450)))
    .then(reveal);
  setTimeout(reveal, 45000); // never hang on a failed download
})();
frame();

// Small handle for automated tests and debugging in the console.
window.__tiu = {
  videoViews: tiuStreet.views,
  videoStreetStats: scene.userData.tiuStreet,
  staticColliders: worldInfo.staticColliders,
  clearance,
  street: worldInfo.streetLayer,
  drive: () => drive.debug(),
  get nav() {
    return nav;
  },
  world,
  RAPIER,
  toLocal: worldInfo.toLocal,
  local: worldInfo.local,
  spots: worldInfo.spots,
  // free camera for screenshots: __tiu.cam(x, y, z, lookX, lookY, lookZ); __tiu.cam() to go back
  bikes: () => bikes.map((b) => ({ x: b.x, y: b.y, z: b.z, heading: b.heading, kind: b.model.kind, design: b.model.design })),
  // move a parked machine somewhere (street frame), for testing: __tiu.moveBike(i, lx, lz, turn)
  moveBike(i, lx, lz, turn = Math.PI / 2) {
    const b = bikes[i];
    world.removeCollider(b.collider, true);
    unbikeObstacle(b);
    scene.remove(b.stand);
    const [x, z] = worldInfo.local(lx, lz);
    parkBike(b, x, 0, z, entranceYaw + turn);
    return { x: b.x, z: b.z, heading: b.heading };
  },
  rideInfo: () => riding && { v: +riding.r.v.toFixed(2), kmh: +(riding.r.v * 3.6).toFixed(1), rpm: Math.round(riding.r.rpm), gear: riding.r.gearNo, design: riding.bike.model.design, heading: riding.r.heading, steer: +riding.r.steer.toFixed(3), lean: +riding.r.lean.toFixed(3), footDown: +riding.r.footDown.toFixed(2), grade: +rideGrade.toFixed(3), saddle: _w.saddle.toArray(), gripL: _w.gripL.toArray(), gripR: _w.gripR.toArray() },
  slow(k = 1) {
    timeScale = k;
  },
  cam(...v) {
    debugCam = v.length === 6 ? v : null;
  },
  get me() {
    return me && { id: me.id, x: me.group.position.x, y: me.group.position.y, z: me.group.position.z, grounded: body.grounded, jump: jumpState.phase, crouch: jumpState.crouch, vy: body.vy };
  },
  players: () => [...players.values()].map((a) => ({ id: a.id, name: a.name, x: a.tx, y: a.ty, z: a.tz, dist: a.dist, voice: a.voice, speaking: a.speaking })),
  peers: () => [...peers].map(([id, p]) => ({ id, state: p.pc.connectionState, audio: Boolean(p.panner) })),
  props: () => props.map((p) => p.body.translation()),
  view(yaw, pitch = camPitch, dist = camDist) {
    camYaw = yaw;
    camPitch = pitch;
    camDist = dist;
  },
  entranceYaw,
  hero: () => Boolean(hero),
  hairWind(x = 0.25, z = 0.97, strength = 0.14) {
    return hero?.setHairWind(x, z, strength) || null;
  },
  hairWindInfo: () => hero?.hairWind() || null,
  // push the player (impulse in N*s, world x/z): __tiu.push(60, 0) is a shoulder bump
  push: (jx, jz) => pushHuman(human, jx, jz),
  body: () => ({ v: +Math.hypot(human.vx, human.vz).toFixed(2), state: human.state, stamina: +human.stamina.toFixed(2), leanFwd: +human.leanFwd.toFixed(3), leanSide: +human.leanSide.toFixed(3), fallen: +human.fallen.toFixed(2), th: +fall.th.toFixed(2), gu: fall.gu ? +fall.gu.t.toFixed(3) : null }),
  // test hooks: crash(6, "wall") crashes the rider off the bike they are on; crashStep(dt) steps that crash and returns
  // its state; rideStep(dt) steps the ride; pause(true) stops the simulation (the scene is still drawn); forceBike(i)
  // makes bike i the one E picks, wherever the player stands (null to undo)
  crash: (v = 6, what = "wall") => riding && crashIntoVehicle(null, v, null, what),
  crashStep(dt = 1 / 30) {
    if (crash && hero) crashFrame(dt);
    const c = crash;
    return c ? { phase: c.phase, t: +c.t.toFixed(3), pt: +c.pt.toFixed(3), lx: c.lx, lz: c.lz, floor: c.floor, spin: c.spin, spin0: c.spin0, lead: c.vr.mirror, route: c.gu?.route || null, done: false } : { done: true };
  },
  rideStep(dt = 1 / 30) {
    if (riding && hero) rideFrame(dt);
  },
  pause(on = true) {
    paused = Boolean(on);
  },
  forceBike(i = null) {
    forcedBike = i;
  },
  // run the getting-on/off sequence ahead without drawing: __tiu.advance(1.5); returns the step
  advance(seconds) {
    for (let t = 0; t < seconds && seq; t += 1 / 30) seqFrame(1 / 30);
    if (!seq && !riding) for (let t = 0; t < seconds; t += 1 / 30) walkFrame(1 / 30, performance.now());
    return seq ? seq.steps[seq.i]?.name : riding ? "riding" : "walking";
  },
  ride: () => riding && { v: +riding.r.v.toFixed(2), heading: riding.r.heading, design: riding.bike.model.design },
  greet,
  // +1 when the character's face points the way the body is travelling, -1 when it is backwards
  facingCheck() {
    const eye = hero.model.getObjectByName("LeftEye").getWorldPosition(new THREE.Vector3());
    const head = hero.model.getObjectByName("Neck").getWorldPosition(new THREE.Vector3());
    const ry = me.group.rotation.y;
    const d = Math.hypot(eye.x - head.x, eye.z - head.z);
    return { dot: +(((eye.x - head.x) * -Math.sin(ry) + (eye.z - head.z) * -Math.cos(ry)) / d).toFixed(2), holderY: hero.model.rotation.y };
  },
  vehicleModels: () => traffic && traffic.vehicles.map((v) => ({ kind: v.kind, model: v.mesh.userData.model || "procedural", x: +v.x.toFixed(1), lat: +v.lat.toFixed(1), state: v.state, real: Boolean(v.mesh.userData.occupants && v.mesh.userData.occupants.hasReal), vis: v.mesh.visible, parent: Boolean(v.mesh.parent) })),
  // Where do the triangles and milliseconds go? Run while playing: __tiu.cost()  (takes a few seconds)
  cost() {
    const gl = renderer.getContext();
    const run = () => { const t = []; let tris = 0, calls = 0; for (let i = 0; i < 4; i++) { if (renderer.shadowMap.autoUpdate) sun.shadow.needsUpdate = true; const t0 = performance.now(); renderer.render(scene, camera); gl.finish(); t.push(performance.now() - t0); tris = renderer.info.render.triangles; calls = renderer.info.render.calls; } t.sort((x, y) => x - y); return { ms: +((t[1] + t[2]) / 2).toFixed(1), tris, calls }; };
    const once = () => { renderer.render(scene, camera); return renderer.info.render.triangles; };
    const saved = composer; composer = null; // measure the plain scene render
    run();
    const base = run();
    const out = { base, tests: {} };
    const hide = (list, get) => { const saved = list.map((o) => [o, get(o).visible]); list.forEach((o) => (get(o).visible = false)); return () => saved.forEach(([o, v]) => (get(o).visible = v)); };
    let restore = () => {};
    const test = (name, off, on) => { restore = off() || (() => {}); run(); out.tests[name] = run(); restore(); if (on) on(); };
    out.sunCastShadow = sun.castShadow; out.shadowHz = perf.shadowInterval ? Math.round(1 / perf.shadowInterval) : "every frame"; out.governorLevel = perf.level;
    test("shadow pass skipped", () => { renderer.shadowMap.autoUpdate = false; }, () => { renderer.shadowMap.autoUpdate = true; });
    if (traffic) {
      test("no traffic", () => hide(traffic.vehicles, (v) => v.mesh));
    }
    if (crowd) {
      test("no crowd", () => hide(crowd.people.filter((p) => p.group), (p) => p.group));
    }
    test("no other players", () => hide([...players.values()], (p) => p.group));
    const rows = [];
    for (const c of scene.children) {
      if (c.isLight) continue;
      const was = c.visible; c.visible = false;
      const tris = once();
      c.visible = was;
      let info = "";
      if (c.geometry) { const g = c.geometry; g.boundingBox || g.computeBoundingBox(); const bb = g.boundingBox; const ctr = bb.getCenter(new THREE.Vector3()).add(c.position); const sz = bb.getSize(new THREE.Vector3()); info = ` ${(g.index ? g.index.count : g.attributes.position.count) / 3 | 0}t @(${ctr.x | 0},${ctr.y | 0},${ctr.z | 0}) size(${sz.x | 0}x${sz.y | 0}x${sz.z | 0}) mat=${c.material.name || c.material.type}${c.material.map ? "+map" : ""} cast=${c.castShadow ? 1 : 0}`; }
      rows.push({ child: `${c.name || c.type} [${c.children.length}]${info}`, trisSaved: base.tris - tris, obj: c });
    }
    rows.sort((x, y) => y.trisSaved - x.trisSaved);
    composer = saved;
    out.topSceneChildren = rows.slice(0, 14);
    console.table(Object.entries(out.tests).map(([k, v]) => ({ test: k, ms: v.ms, tris: v.tris, msSaved: +(base.ms - v.ms).toFixed(1), trisSaved: base.tris - v.tris })));
    console.table(out.topSceneChildren.map(({ child, trisSaved }) => ({ child, trisSaved })));
    return out;
  },
  spawnHitches: () => perf.hitches.slice().sort((x, y) => x.at - y.at),
  renderInfo: () => ({ treesDrawn: scene.userData.treesShown, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries }),
  // adds a stand-in person at a spot, to test looking at people without a second browser
  standIn(x, z) {
    const a = makeAvatar({ id: "stand-in", name: "Riya", dept: "", color: "#2ec4a6", x, y: 0, z, ry: 0, voice: false });
    players.set("stand-in", a);
    attachCharacter(a);
    return a.id;
  },
  stride: () => hero && hero.stride,
  locomotion: () => hero && hero.locomotion(),
  // run the street on its own for a while (traffic and people only), to check how it behaves
  simulate(seconds, step = 0.1) {
    const pos = me.group.position;
    for (let i = 0; i < seconds / step; i++) updateStreet(step, pos);
  },
  traffic: () => traffic && traffic.vehicles.map((v) => ({ kind: v.kind, road: v.road, x: +v.x.toFixed(1), lat: +v.lat.toFixed(2), v: +v.v.toFixed(2), state: v.state, ind: v.ind })),
  crowd: () => crowd && crowd.people.map((p) => ({ role: p.role, x: +p.x.toFixed(1), z: +p.z.toFixed(2), task: p.tasks[0]?.type, act: p.tasks[0]?.act, left: p.tasks.length, sp: +p.speed.toFixed(2), body: p.bodyName })),
  crowdStats: () => crowd && { ...crowd.stats, crashes: traffic ? traffic.crashCount : 0, arguing: crowd.people.filter((p) => p.tasks[0]?.type === "argue").length },
  forceCrash: () => traffic && traffic.forceCrash(),
  crashes: () => traffic && traffic.crashes.map((c) => ({ a: c.a.kind, b: c.b && c.b.kind, x: +c.x.toFixed(1), road: c.road, t: +c.t.toFixed(1), done: c.done, player: Boolean(c.player) })),
  crowdObj: () => crowd, // the whole street-life object (queues, stops, the aisle): tests
  people: () => crowd && crowd.people, // the live person objects (tests)
  deals: () => crowd && crowd.deals(),
  bodies: () => crowdBodies.map((b) => b.name),
  vehicleDetail: () => traffic && traffic.vehicles.filter((v) => v.state !== "parked" && v.state !== "drive").map((v) => ({ kind: v.kind, road: v.road, state: v.state, x: +v.x.toFixed(2), lat: +v.lat.toFixed(2), latT: +v.latTarget.toFixed(2), v: +v.v.toFixed(2), slot: v.slot && v.slot.x, stopX: v.stopX })),
  // the clock: __tiu.time("19:30") sets the time of day (it no longer follows the real time)
  time(t) {
    daylight.setTime(t);
    return daylight.state;
  },
  daylight: () => daylight.state,
  teleport(x, z, y = 0) {
    placeBody(x, y, z);
  },
};
