// Exhaust smoke and crash steam for the real cars (vehicles.js gives each model its tailpipe, see EXHAUST there).
//
// One THREE.Points (one draw call) holds a ring buffer of puffs. A puff is written once when it is born; the
// vertex shader then moves it (drag, buoyancy, wind), grows it and fades it from the time since birth, so nothing
// is simulated on the CPU per frame. Puffs live in world space, so a moving car leaves a trail behind it.
//
// What makes it believable (all driven by what the vehicle is actually doing):
//   - Only a running engine smokes: parked cars stay clean; a car that was off and starts gets a thick start-up puff
//     (cold engine, water vapour: Kolkata winter mornings).
//   - Load decides the rate: idle is a thin wisp, hard acceleration a thick plume, lifting off the throttle
//     (fuel cut) almost nothing. Load comes from the car's acceleration and speed, or from the throttle and rpm for the player.
//   - Fuel decides the colour: petrol is nearly invisible once warm, diesel (SUVs, the bus) blows dark soot when
//     it accelerates, CNG (the auto) is clean.
//   - A crashed car steams from the bonnet for a while.
//   - Budget: nothing is emitted beyond ~55 m from the camera, the rate fades with distance, the pool is fixed
//     (a full pool simply overwrites the oldest puffs).
import * as THREE from "three";

const N = 700; // puffs in the pool
const LIFE = 2.6; // seconds a puff lives
const RANGE = 55; // metres from the camera beyond which nothing is emitted
const T0 = performance.now();
const now = () => (performance.now() - T0) / 1000;

const _p = new THREE.Vector3();
const _d = new THREE.Vector3();
const _f = new THREE.Vector3();
const _cam = new THREE.Vector3();
const _sz = new THREE.Vector2();

// fuel -> base = puffs per second at idle (per car), vis = opacity of a warm puff, soot = how black hard acceleration makes it
const FUEL = {
  petrol: { base: 2.2, vis: 0.1, soot: 0.0 },
  diesel: { base: 2.6, vis: 0.2, soot: 0.85 },
  cng: { base: 1.4, vis: 0.05, soot: 0.0 },
};

let sys = null;
let cold = 0.45; // 0 warm afternoon .. 1 cold morning: how visible the water vapour of a petrol exhaust is
let light = 1; // 1 by day .. 0 at night (smoke is lit by the sky: grey in the dark)
let rng = 1;
const rnd = () => ((rng = (rng * 16807) % 2147483647) / 2147483647); // cheap deterministic noise

export function setSmokeCold(k) { cold = Math.min(1, Math.max(0, k)); }
/** dayK: 1 by day .. 0 at night */
export function setSmokeLight(dayK) { light = Math.min(1, Math.max(0, dayK)); if (sys) sys.mat.uniforms.uLight.value = 0.3 + 0.7 * light; }

function build(scene) {
  const g = new THREE.BufferGeometry();
  const meta = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) meta[i * 4] = -1e6; // not born yet
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute("aVel", new THREE.BufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute("aMeta", new THREE.BufferAttribute(meta, 4).setUsage(THREE.DynamicDrawUsage)); // birth, life, start size, opacity
  g.setAttribute("aDark", new THREE.BufferAttribute(new Float32Array(N), 1).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    uniforms: { uTime: { value: 0 }, uScale: { value: 800 }, uLight: { value: 0.3 + 0.7 * light } },
    vertexShader: /* glsl */ `
      attribute vec3 aVel; attribute vec4 aMeta; attribute float aDark;
      uniform float uTime, uScale;
      varying float vA; varying float vDark; varying float vAge; varying float vSeed;
      void main() {
        float t = uTime - aMeta.x;
        float f = t / aMeta.y;
        if (t < 0.0 || f > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vA = 0.0; vDark = 0.0; vAge = 1.0; vSeed = 0.0; return; }
        float k = 1.7; // drag: the jet slows down within a second
        vec3 p = position + aVel * (1.0 - exp(-k * t)) / k;
        float s = aMeta.x * 7.31;
        p.y += 0.28 * t + 0.12 * t * t;                       // hot gas rises, more as it goes
        p.x += sin(s + t * 1.7) * 0.10 * t + 0.10 * t * t;    // a faint breeze and some wobble
        p.z += cos(s * 1.3 + t * 1.3) * 0.10 * t + 0.04 * t * t;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float size = aMeta.z * (1.0 + 5.5 * sqrt(f));         // the puff spreads as it thins out
        gl_PointSize = clamp(size * uScale / max(-mv.z, 0.5), 0.0, 140.0);
        gl_Position = projectionMatrix * mv;
        vA = aMeta.w * pow(1.0 - f, 1.6) * smoothstep(0.0, 0.06, f);
        vDark = aDark; vAge = f; vSeed = fract(s);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uLight;
      varying float vA; varying float vDark; varying float vAge; varying float vSeed;
      void main() {
        if (vA < 0.004) discard;
        vec2 c = gl_PointCoord * 2.0 - 1.0;
        float r = length(c);
        if (r > 1.0) discard;
        // soft, slightly lumpy disc
        float lump = 0.85 + 0.15 * sin(atan(c.y, c.x) * 3.0 + vSeed * 6.28);
        float a = vA * smoothstep(1.0, 0.15, r / lump);
        // soot turns grey as it mixes with air; clean smoke is pale grey-white; both dim in the dark
        vec3 col = mix(vec3(0.84), vec3(0.09), vDark * (1.0 - 0.55 * vAge));
        gl_FragColor = vec4(col * uLight, a);
      }`,
  });
  const s = { points: null, g, mat, head: 0, dirty: false, scene, camReady: false };
  mat.onBeforeRender = (renderer, _s, camera) => {
    const h = renderer.getDrawingBufferSize(_sz).y;
    mat.uniforms.uScale.value = (h * 0.5) / Math.tan(THREE.MathUtils.degToRad(camera.fov || 60) * 0.5);
    mat.uniforms.uTime.value = now();
    camera.getWorldPosition(_cam);
    s.camReady = true;
  };
  s.points = new THREE.Points(g, mat);
  s.points.frustumCulled = false;
  s.points.renderOrder = 5;
  s.points.name = "exhaust";
  scene.add(s.points);
  return s;
}

function root(o) { while (o.parent) o = o.parent; return o; }

function emit(p, d, size, alpha, dark, spread = 0.18) {
  const i = sys.head;
  sys.head = (i + 1) % N;
  const a = sys.g.attributes;
  a.position.setXYZ(i, p.x, p.y, p.z);
  a.aVel.setXYZ(i, d.x + (rnd() - 0.5) * spread, d.y + (rnd() - 0.2) * spread * 0.8, d.z + (rnd() - 0.5) * spread);
  a.aMeta.setXYZW(i, now(), LIFE * (0.75 + rnd() * 0.5), size, alpha);
  a.aDark.setX(i, dark);
  sys.dirty = true;
}

function flush() {
  if (!sys.dirty) return;
  const a = sys.g.attributes;
  a.position.needsUpdate = a.aVel.needsUpdate = a.aMeta.needsUpdate = a.aDark.needsUpdate = true;
  sys.dirty = false;
}

/**
 * Call once per frame for each vehicle whose engine may be running (skip parked cars: silence means "off").
 * mesh: the vehicle group (userData.exhaust says where its pipes are); speed: m/s forward; dt: seconds.
 * opts.load: 0..1 engine load if known (the player's car); otherwise it comes from acceleration and speed.
 * opts.running: false when the engine is off or stalled. opts.crash: true to steam from the bonnet instead.
 */
export function exhaustFeed(mesh, speed, dt, opts = {}) {
  const u = mesh.userData, ex = u.exhaust;
  if (!ex || !(dt > 0)) return;
  const r = root(mesh);
  if (!r.isScene) return; // not in the scene (yet)
  if (!sys || sys.scene !== r) {
    if (sys) { sys.scene.remove(sys.points); sys.g.dispose(); sys.mat.dispose(); }
    sys = build(r);
  }
  if (!sys.camReady) return;
  const t = now();
  const st = (u.exhaustState ||= { acc: 0, v: speed, a: 0, last: t, crashT: 0 });
  const gap = t - st.last; // a silence of more than half a second means the engine had been off: this is a start-up
  st.last = t;
  const dv = speed - st.v;
  st.v = speed;
  st.a += (dv / dt - st.a) * Math.min(1, dt * 4); // smoothed acceleration, m/s^2
  mesh.getWorldPosition(_p);
  const dist = _p.distanceTo(_cam);
  if (dist > RANGE) { st.acc = 0; return; }
  const near = 1 - THREE.MathUtils.smoothstep(dist, RANGE * 0.45, RANGE); // fewer puffs the further away
  const fuel = FUEL[ex.fuel] || FUEL.petrol;
  mesh.updateWorldMatrix(true, false);
  const M = mesh.matrixWorld;
  _f.set(1, 0, 0).transformDirection(M); // car forward in the world

  if (opts.crash) {
    // a dead engine: steam and a little smoke from under the bonnet, thinning out over about 40 s
    st.crashT += dt;
    const k = Math.max(0, 1 - st.crashT / 40);
    st.acc += dt * 7 * k * near;
    let n = 0;
    while (st.acc >= 1 && n < 4) {
      st.acc -= 1; n++;
      _p.set(u.size.L * 0.28, u.size.H * 0.55, (rnd() - 0.5) * u.size.W * 0.5).applyMatrix4(M);
      _d.set(0, 0.5 + rnd() * 0.5, 0).addScaledVector(_f, 0.15);
      emit(_p, _d, 0.2, 0.3 * k + 0.05, 0.12, 0.3);
    }
    if (st.acc > 3) st.acc = 0;
    flush();
    return;
  }
  st.crashT = 0;
  if (opts.running === false) { st.acc = 0; st.off = true; return; }

  // engine load 0..1
  const load = opts.load ?? THREE.MathUtils.clamp(0.12 + st.a / 2.6 + Math.abs(speed) * 0.012, 0, 1);
  const lifting = opts.load == null && st.a < -0.8; // braking or coasting: fuel cut, almost no smoke
  const cl = lifting ? 0.1 : load;
  const surge = THREE.MathUtils.clamp((st.a - 0.4) / 2.2, 0, 1); // thick puffs on hard acceleration
  const surgeK = opts.load != null ? Math.max(surge, THREE.MathUtils.clamp((load - 0.6) / 0.4, 0, 1)) : surge;
  const warm = opts.cold ?? cold;
  const vapour = ex.fuel === "petrol" ? warm * 0.1 * (1 - Math.min(1, Math.abs(speed) / 12)) : 0; // visible mostly when slow, in the cold
  const alpha = Math.min(0.55, fuel.vis * (0.5 + cl * 1.2) + vapour);
  const dark = ex.fuel === "diesel" ? Math.min(1, fuel.soot * surgeK + (ex.big ? 0.15 : 0)) : 0;
  const rate = fuel.base * (0.7 + 3.2 * cl * cl) * near * (ex.rate ?? 1) / ex.pipes.length;

  const jet = 0.7 + 1.6 * cl; // exit speed of the gas, m/s, backwards
  st.acc += dt * rate * ex.pipes.length;
  let n = 0;
  while (st.acc >= 1 && n < 6) {
    st.acc -= 1; n++;
    _p.copy(ex.pipes[(rnd() * ex.pipes.length) | 0]).applyMatrix4(M);
    _d.copy(_f).multiplyScalar(speed * 0.3 - jet);
    emit(_p, _d, ex.size * (0.8 + cl * 0.5), alpha, dark);
  }
  if (st.acc > 3) st.acc = 0;
  const start = st.off || (gap > 0.5 && gap < 600); // engine just started, or it was not fed for a while (a parked car pulling out)
  st.off = false;
  if (start && Math.abs(speed) < 2 && near > 0.2) {
    // start-up: a thick pale puff from a cold engine (a first call after a long time is a spawn, not a start)
    for (let k = 0; k < 9; k++) {
      _p.copy(ex.pipes[k % ex.pipes.length]).applyMatrix4(M);
      _d.copy(_f).multiplyScalar(-1.4 - rnd() * 1.2);
      emit(_p, _d, ex.size * 1.3, 0.28 + warm * 0.2, ex.fuel === "diesel" ? 0.55 : 0, 0.3);
    }
  }
  flush();
}
