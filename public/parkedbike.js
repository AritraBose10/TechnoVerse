// A parked Indian commuter motorcycle (110 cc, Splendor / Shine class) for the TIU frontage, built from
// smooth-shaded sweeps into a Batch: rounded tank, seat, panels and mudguards, a real round tyre on a wire
// wheel, telescopic fork, engine, exhaust. About 3.5k triangles near, 0.9k far.
// Local frame: x to the bike's left, y up, z forward (the front wheel is at +z). The bike stands on its side
// stand, leaning a little to its left; `yaw` turns it, `lean` is the lean in radians (about 0.12 is a stand).
import * as THREE from "three";

const V = new THREE.Vector3();
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const SQ = (c, n) => Math.sign(c) * Math.pow(Math.abs(c), 2 / n); // superellipse: n 2 round, higher squarer
const cr = (a, b, c, d, t) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);

/** Materials every bike shares (clear-coated paints, rubber, vinyl, chrome, alloy, lamps, one number-plate atlas). */
export function makeBikeMaterials() {
  const std = (color, roughness, metalness = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const coat = (color, roughness = 0.42) => new THREE.MeshPhysicalMaterial({ color, roughness, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.1 });
  const m = {
    paints: [coat("#8c1627"), coat("#1d3c5c"), coat("#a9adb1", 0.5), coat("#14171a", 0.38), coat("#5d1219"), coat("#2f4a3f")],
    rubber: std("#0f1112", 0.96),
    vinyl: std("#17191a", 0.82),
    plastic: std("#202426", 0.55),
    chrome: std("#d4d8da", 0.2, 0.55, { envMapIntensity: 1.3 }),
    alloy: std("#5f666a", 0.45, 0.4),
    lens: std("#9fb4b8", 0.12, 0, { envMapIntensity: 1.1, emissive: "#6f8589", emissiveIntensity: 0.12 }),
    amber: std("#e0a02a", 0.3, 0, { emissive: "#7a4a08", emissiveIntensity: 0.35 }),
    tail: std("#b01222", 0.3, 0, { emissive: "#6a0610", emissiveIntensity: 0.5 }),
    plate: std("#ffffff", 0.6),
    plateCells: 8,
  };
  if (typeof document !== "undefined") { // eight plates on one texture, West Bengal style
    const c = document.createElement("canvas");
    c.width = 512; c.height = 256;
    const g = c.getContext("2d");
    for (let i = 0; i < 8; i++) {
      const x = (i % 2) * 256, y = Math.floor(i / 2) * 64, yellow = i % 4 === 3;
      g.fillStyle = yellow ? "#e8c93c" : "#f2f2ee"; g.fillRect(x, y, 256, 64);
      g.strokeStyle = "#222"; g.lineWidth = 3; g.strokeRect(x + 3, y + 3, 250, 58);
      g.fillStyle = "#16181a"; g.font = "bold 34px Arial, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      const n = (i * 7919 + 1303) % 10000;
      g.fillText(`WB ${10 + ((i * 13) % 80)} ${String.fromCharCode(65 + ((i * 5) % 20))}${String.fromCharCode(66 + ((i * 3) % 20))} ${String(n).padStart(4, "0")}`, x + 128, y + 34);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    m.plate = std("#ffffff", 0.6, 0, { map: t });
  }
  return m;
}

export function addParkedBike(B, M, { x = 0, z = 0, yaw = 0, lean = 0.12, wheelSegs = 24, detail = 1, paint = 0, plate = 0, stats = null } = {}) {
  const count = () => { let n = 0; for (const b of B.buffers.values()) n += b.idx.length / 3; return n; };
  let last = count();
  const mark = (name) => { if (!stats) return; const n = count(); stats[name] = (stats[name] || 0) + n - last; last = n; };
  const body = M.paints[paint % M.paints.length];
  const T = new THREE.Matrix4()
    .makeTranslation(x, 0, z)
    .multiply(new THREE.Matrix4().makeRotationY(yaw))
    .multiply(new THREE.Matrix4().makeRotationZ(-lean)); // top of the bike toward +x, the stand side
  const P = (p) => { V.set(p[0], p[1], p[2]).applyMatrix4(T); return [V.x, V.y, V.z]; };
  const D = (d) => { V.set(d[0], d[1], d[2]).transformDirection(T); return [V.x, V.y, V.z]; };
  const box = (mat, x0, x1, y0, y1, z0, z1) => B.obox(mat, T.clone().multiply(new THREE.Matrix4().makeTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)), x1 - x0, y1 - y0, z1 - z0);

  // smooth vertex normals for a grid of rings (outward from each ring's centre)
  function ringNormals(rings, wrap = false) {
    const n = rings.length, K = rings[0].length;
    return rings.map((ring, i) => {
      const c = mul(ring.reduce((s, p) => add(s, p), [0, 0, 0]), 1 / K);
      const prev = rings[wrap ? (i + n - 1) % n : Math.max(i - 1, 0)], next = rings[wrap ? (i + 1) % n : Math.min(i + 1, n - 1)];
      return ring.map((p, k) => {
        const around = sub(ring[(k + 1) % K], ring[(k + K - 1) % K]), along = sub(next[k], prev[k]);
        let nv = cross(around, along);
        const radial = sub(p, c);
        if (Math.hypot(...nv) < 1e-9) nv = radial;
        if (dot(nv, radial) < 0) nv = mul(nv, -1);
        return norm(nv);
      });
    });
  }
  // a smooth skin over rings of points; quads wound to face along the vertex normals
  function strip(mat, rings, nors, wrap = false) {
    const b = B._buf(mat), base = b.pos.length / 3, K = rings[0].length, R = rings.length;
    for (let i = 0; i < R; i++) for (let k = 0; k < K; k++) {
      b.pos.push(...P(rings[i][k])); b.nor.push(...D(nors[i][k])); b.uv.push(k / K, i / R);
    }
    for (let i = 0; i < (wrap ? R : R - 1); i++) {
      const i2 = (i + 1) % R;
      for (let k = 0; k < K; k++) {
        const k2 = (k + 1) % K;
        const a = base + i * K + k, bb = base + i * K + k2, c = base + i2 * K + k2, d = base + i2 * K + k;
        const flip = dot(cross(sub(rings[i][k2], rings[i][k]), sub(rings[i2][k], rings[i][k])), nors[i][k]) < 0;
        if (flip) b.idx.push(a, c, bb, a, d, c); else b.idx.push(a, bb, c, a, c, d);
      }
    }
  }
  // a flat cap over one ring, facing `f`
  function cap(mat, ring, f) {
    const b = B._buf(mat), base = b.pos.length / 3, K = ring.length;
    const c = mul(ring.reduce((s, p) => add(s, p), [0, 0, 0]), 1 / K);
    b.pos.push(...P(c)); b.nor.push(...D(f)); b.uv.push(0.5, 0.5);
    for (const p of ring) { b.pos.push(...P(p)); b.nor.push(...D(f)); b.uv.push(0, 0); }
    for (let k = 0; k < K; k++) {
      const k2 = (k + 1) % K;
      const g = cross(sub(ring[k], c), sub(ring[k2], c));
      if (dot(g, f) >= 0) b.idx.push(base, base + 1 + k, base + 1 + k2); else b.idx.push(base, base + 1 + k2, base + 1 + k);
    }
  }
  const Kr = detail ? 12 : 8;
  // a rod between two points
  function tube(mat, a, b2, r, n = detail ? 8 : 5, caps = false) {
    const d = norm(sub(b2, a));
    const u = norm(Math.abs(d[1]) > 0.9 ? cross(d, [1, 0, 0]) : cross(d, [0, 1, 0]));
    const w = cross(d, u);
    const ring = (c) => Array.from({ length: n }, (_, i) => { const t = (i / n) * Math.PI * 2; return add(c, add(mul(u, Math.cos(t) * r), mul(w, Math.sin(t) * r))); });
    const rings = [ring(a), ring(b2)];
    strip(mat, rings, ringNormals(rings));
    if (caps) { cap(mat, rings[0], mul(d, -1)); cap(mat, rings[1], d); }
  }
  // sections along z -> a smooth solid: { z, w (half width), y0, y1, cx }, Catmull-Rom between sections
  function loft(mat, secs, { n = 2.4, K = Kr, M2 = detail ? 3 : 1, caps = true } = {}) {
    const keys = ["z", "w", "y0", "y1", "cx"], S = [];
    const get = (i) => secs[Math.max(0, Math.min(secs.length - 1, i))];
    for (let i = 0; i + 1 < secs.length; i++) for (let m = 0; m < M2; m++) {
      const t = m / M2, s = {};
      for (const key of keys) s[key] = cr(get(i - 1)[key] || 0, get(i)[key] || 0, get(i + 1)[key] || 0, get(i + 2)[key] || 0, t);
      S.push(s);
    }
    S.push({ cx: 0, ...secs[secs.length - 1] });
    const rings = S.map((s) => {
      const ym = (s.y0 + s.y1) / 2, hh = (s.y1 - s.y0) / 2;
      return Array.from({ length: K }, (_, k) => { const t = (k / K) * Math.PI * 2; return [(s.cx || 0) + s.w * SQ(Math.cos(t), n), ym + hh * SQ(Math.sin(t), n), s.z]; });
    });
    strip(mat, rings, ringNormals(rings));
    if (caps) { cap(mat, rings[0], [0, 0, -1]); cap(mat, rings[rings.length - 1], [0, 0, 1]); }
  }
  // an arched plate over a wheel: the mudguard
  function fender(mat, cz, cy, r, a0, a1, half, steps) {
    const rings = [];
    for (let i = 0; i <= steps; i++) {
      const s = a0 + ((a1 - a0) * i) / steps, p = (dx, rr) => [dx, cy + Math.sin(s) * rr, cz + Math.cos(s) * rr];
      rings.push([p(-half, r + 0.004), p(half, r + 0.004), p(half * 0.92, r - 0.01), p(-half * 0.92, r - 0.01)]);
    }
    strip(mat, rings, ringNormals(rings));
  }
  // a round tyre on a wire wheel with a hub drum
  function wheel(cz, cy = 0.31) {
    const N = wheelSegs, KT = detail ? 10 : 6, rings = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      rings.push(Array.from({ length: KT }, (_, k) => {
        const t = (k / KT) * Math.PI * 2, rr = 0.27 + 0.04 * SQ(Math.sin(t), 2.2);
        return [0.052 * SQ(Math.cos(t), 2.8), cy + Math.sin(a) * rr, cz + Math.cos(a) * rr];
      }));
    }
    strip(M.rubber, rings, ringNormals(rings, true), true);
    if (!detail) { // far: a dark disc on each side stands in for the open wheel
      for (const sx of [-1, 1]) cap(M.plastic, Array.from({ length: N }, (_, i) => { const a = (i / N) * Math.PI * 2; return [sx * 0.02, cy + Math.sin(a) * 0.232, cz + Math.cos(a) * 0.232]; }), [sx, 0, 0]);
      return;
    }
    const rim = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      rim.push(Array.from({ length: 6 }, (_, k) => { const t = (k / 6) * Math.PI * 2; const rr = 0.226 + 0.011 * Math.sin(t); return [0.026 * Math.cos(t), cy + Math.sin(a) * rr, cz + Math.cos(a) * rr]; }));
    }
    strip(M.chrome, rim, ringNormals(rim, true), true);
    tube(M.alloy, [-0.064, cy, cz], [0.064, cy, cz], 0.058, 12, true); // hub drum
    for (const sx of [-1, 1]) { // 16 laced spokes a side, thin flat blades facing both ways
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2, off = (k % 2 ? 1 : -1) * 0.26;
        const hub = [sx * 0.05, cy + Math.sin(a) * 0.05, cz + Math.cos(a) * 0.05], rm = [sx * 0.005, cy + Math.sin(a + off) * 0.222, cz + Math.cos(a + off) * 0.222];
        const dir = norm(sub(rm, hub)), side = norm(cross(dir, [1, 0, 0])), w = mul(side, 0.0035);
        const q = [add(hub, w), sub(hub, w), sub(rm, w), add(rm, w)], nrm = norm(cross(sub(q[1], q[0]), sub(q[3], q[0])));
        for (const f of [1, -1]) {
          const b = B._buf(M.chrome), base = b.pos.length / 3;
          for (const p of q) { b.pos.push(...P(p)); b.nor.push(...D(mul(nrm, f))); b.uv.push(0, 0); }
          if (f > 0) b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3); else b.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
        }
      }
    }
  }

  const RZ = -0.65, FZ = 0.65; // axle positions
  wheel(RZ); wheel(FZ);
  mark("wheels");
  // front end: telescopic fork (rake 27 degrees), yoke, handlebar, headlamp, mirrors, indicators
  for (const s of [-1, 1]) {
    tube(M.chrome, [s * 0.075, 0.31, FZ], [s * 0.075, 0.62, 0.52], 0.019, detail ? 8 : 5);
    tube(M.alloy, [s * 0.075, 0.62, 0.52], [s * 0.075, 0.95, 0.325], 0.024, detail ? 8 : 5);
  }
  tube(M.plastic, [-0.075, 0.95, 0.325], [0.075, 0.95, 0.325], 0.016, detail ? 8 : 5);
  tube(M.chrome, [-0.36, 1.03, 0.25], [0.36, 1.03, 0.25], 0.012, detail ? 8 : 5); // handlebar
  tube(M.rubber, [-0.36, 1.03, 0.25], [-0.25, 1.03, 0.25], 0.02, detail ? 8 : 5, true); // grips
  tube(M.rubber, [0.25, 1.03, 0.25], [0.36, 1.03, 0.25], 0.02, detail ? 8 : 5, true);
  loft(M.plastic, [{ z: 0.34, w: 0.07, y0: 0.9, y1: 1.02 }, { z: 0.43, w: 0.098, y0: 0.875, y1: 1.05 }, { z: 0.52, w: 0.088, y0: 0.885, y1: 1.04 }], { n: 2 }); // headlamp bucket
  { // lens: a shallow dome
    const f = 0.522, c = [0, 0.962, f], ring = Array.from({ length: detail ? 16 : 10 }, (_, k) => { const t = (k / (detail ? 16 : 10)) * Math.PI * 2; return [Math.cos(t) * 0.078, 0.962 + Math.sin(t) * 0.078, f]; });
    cap(M.lens, ring, [0, 0, 1]);
    if (detail) cap(M.chrome, ring.map((p) => [p[0] * 1.12, 0.962 + (p[1] - 0.962) * 1.12, f - 0.004]), [0, 0, 1]);
    void c;
  }
  if (detail) {
    for (const s of [-1, 1]) {
      tube(M.plastic, [s * 0.34, 1.035, 0.25], [s * 0.37, 1.12, 0.22], 0.008, 6); // mirror stalk
      loft(M.plastic, [{ z: 0.195, w: 0.048, y0: 1.105, y1: 1.175, cx: s * 0.385 }, { z: 0.215, w: 0.05, y0: 1.1, y1: 1.18, cx: s * 0.385 }, { z: 0.235, w: 0.044, y0: 1.108, y1: 1.172, cx: s * 0.385 }], { n: 2, M2: 1 }); // mirror housing
      loft(M.amber, [{ z: 0.4, w: 0.026, y0: 0.925, y1: 0.975, cx: s * 0.135 }, { z: 0.46, w: 0.03, y0: 0.92, y1: 0.98, cx: s * 0.135 }], { n: 2, K: 8, M2: 1 }); // indicators
      tube(M.plastic, [s * 0.1, 0.92, 0.38], [s * 0.135, 0.95, 0.4], 0.007, 5);
    }
    loft(M.plastic, [{ z: 0.24, w: 0.06, y0: 1.03, y1: 1.085 }, { z: 0.31, w: 0.065, y0: 1.03, y1: 1.1 }], { n: 2.6, M2: 1 }); // instrument pod
    for (const s of [-1, 1]) tube(M.chrome, [s * 0.3, 1.03, 0.25], [s * 0.31, 1.0, 0.36], 0.005, 4); // levers
  }
  mark("front-end");
  fender(body, FZ, 0.31, 0.345, -0.12, 1.7, 0.056, detail ? 12 : 5);
  mark("front-fender");

  // body: tank, seat, side panels, tail
  loft(body, [{ z: 0.31, w: 0.055, y0: 0.82, y1: 0.9 }, { z: 0.22, w: 0.125, y0: 0.775, y1: 0.97 }, { z: 0.04, w: 0.152, y0: 0.745, y1: 0.955 }, { z: -0.1, w: 0.13, y0: 0.75, y1: 0.915 }, { z: -0.17, w: 0.09, y0: 0.76, y1: 0.87 }], { n: 2.3 }); // tank
  if (detail) for (const s of [-1, 1]) cap(M.chrome, Array.from({ length: 8 }, (_, k) => { const t = (k / 8) * Math.PI * 2; return [s * 0.1535, 0.855 + Math.sin(t) * 0.028, 0.06 + Math.cos(t) * 0.05]; }), [s, 0, 0]); // tank badges
  loft(M.vinyl, [{ z: -0.1, w: 0.075, y0: 0.805, y1: 0.885 }, { z: -0.24, w: 0.125, y0: 0.79, y1: 0.915 }, { z: -0.5, w: 0.15, y0: 0.79, y1: 0.915 }, { z: -0.68, w: 0.11, y0: 0.79, y1: 0.89 }], { n: 2.8 }); // seat
  for (const s of [-1, 1]) loft(body, [{ z: -0.17, w: 0.02, y0: 0.58, y1: 0.78, cx: s * 0.112 }, { z: -0.33, w: 0.024, y0: 0.52, y1: 0.79, cx: s * 0.118 }, { z: -0.52, w: 0.02, y0: 0.6, y1: 0.8, cx: s * 0.105 }], { n: 2.6, M2: detail ? 3 : 1 }); // side panels
  loft(M.plastic, [{ z: -0.2, w: 0.09, y0: 0.58, y1: 0.78 }, { z: -0.5, w: 0.09, y0: 0.6, y1: 0.78 }], { n: 3, M2: 1 }); // battery box between the panels
  fender(body, RZ, 0.31, 0.345, 0.55, 2.5, 0.055, detail ? 10 : 4); // rear mudguard
  loft(body, [{ z: -0.5, w: 0.085, y0: 0.745, y1: 0.8 }, { z: -0.65, w: 0.075, y0: 0.72, y1: 0.785 }, { z: -0.75, w: 0.07, y0: 0.7, y1: 0.775 }], { n: 2.4 }); // tail
  loft(M.tail, [{ z: -0.76, w: 0.055, y0: 0.745, y1: 0.795 }, { z: -0.785, w: 0.05, y0: 0.745, y1: 0.79 }], { n: 2.2, K: 8, M2: 1 }); // tail lamp
  { // number plate on the atlas
    const b = B._buf(M.plate), base = b.pos.length / 3, cells = M.plateCells || 1, c = plate % cells;
    const u0 = (c % 2) * 0.5, u1 = u0 + 0.5, v1 = 1 - Math.floor(c / 2) * 0.25, v0 = v1 - 0.25;
    const q = [[-0.1, 0.63, -0.775], [0.1, 0.63, -0.775], [0.1, 0.72, -0.78], [-0.1, 0.72, -0.78]], uv = M.plateCells ? [[u1, v0], [u0, v0], [u0, v1], [u1, v1]] : [[0, 0], [1, 0], [1, 1], [0, 1]];
    q.forEach((p, i) => { b.pos.push(...P(p)); b.nor.push(...D([0, 0, -1])); b.uv.push(...uv[i]); });
    b.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  if (detail) {
    tube(M.chrome, [-0.12, 0.84, -0.4], [-0.115, 0.92, -0.72], 0.01, 6); // grab rail
    tube(M.chrome, [0.12, 0.84, -0.4], [0.115, 0.92, -0.72], 0.01, 6);
    tube(M.chrome, [-0.115, 0.92, -0.72], [0.115, 0.92, -0.72], 0.01, 6);
  }
  mark("body");

  // frame, engine, drive
  tube(M.plastic, [0, 0.9, 0.32], [0, 0.42, 0.2], 0.022, detail ? 8 : 5); // down tube
  if (detail) tube(M.plastic, [0, 0.75, -0.1], [0, 0.45, -0.28], 0.018, 6);
  for (const s of [-1, 1]) tube(M.plastic, [s * 0.095, 0.36, -0.2], [s * 0.095, 0.31, RZ], 0.017, detail ? 6 : 4); // swing arm
  for (const s of detail ? [-1, 1] : [1]) {
    tube(M.chrome, [s * 0.12, 0.45, -0.55], [s * 0.12, 0.74, -0.45], 0.012, 6, true); // shock
    if (detail) tube(M.plastic, [s * 0.12, 0.5, -0.535], [s * 0.12, 0.69, -0.465], 0.02, 8, true); // spring
  }
  loft(M.alloy, [{ z: -0.21, w: 0.078, y0: 0.31, y1: 0.5 }, { z: -0.04, w: 0.088, y0: 0.29, y1: 0.55 }, { z: 0.14, w: 0.07, y0: 0.32, y1: 0.5 }], { n: 3 }); // crankcase
  if (detail) {
    loft(M.plastic, [{ z: 0.02, w: 0.055, y0: 0.5, y1: 0.72 }, { z: 0.14, w: 0.057, y0: 0.47, y1: 0.72 }], { n: 3.4, M2: 1 }); // cylinder
    loft(M.alloy, [{ z: 0.05, w: 0.062, y0: 0.7, y1: 0.76 }, { z: 0.15, w: 0.062, y0: 0.68, y1: 0.76 }], { n: 3, M2: 1 }); // head
    box(M.plastic, -0.1, -0.084, 0.26, 0.34, -0.62, -0.04); // chain guard
    tube(M.chrome, [0.1, 0.45, 0.17], [0.13, 0.3, -0.1], 0.016, 8); // exhaust header
    for (const s of [-1, 1]) loft(M.chrome, [{ z: -0.09, w: 0.032, y0: 0.288, y1: 0.312, cx: s * 0.172 }, { z: 0.06, w: 0.032, y0: 0.288, y1: 0.312, cx: s * 0.172 }], { n: 2, K: 6, M2: 1 }); // foot pegs
    tube(M.plastic, [0.06, 0.34, -0.1], [0.2, 0.024, -0.02], 0.012, 6); // side stand
  }
  loft(M.chrome, [{ z: -0.1, w: 0.046, y0: 0.255, y1: 0.345, cx: 0.13 }, { z: -0.38, w: 0.054, y0: 0.31, y1: 0.42, cx: 0.145 }, { z: -0.66, w: 0.046, y0: 0.34, y1: 0.43, cx: 0.15 }], { n: 2 }); // muffler
  mark("frame-engine-drive");
}
