// A parked Indian commuter motorcycle (110 cc, Splendor / Shine class) for the TIU frontage, built from
// primitives into a Batch: about 600 triangles, no textures, and only materials the street set already has.
// Local frame: x to the bike's left, y up, z forward (the front wheel is at +z). The bike stands on its side
// stand, leaning a little to its left; `yaw` turns it, `lean` is the lean in radians (about 0.12 is a stand).
import * as THREE from "three";

const V = new THREE.Vector3();

export function addParkedBike(B, M, { x = 0, z = 0, yaw = 0, lean = 0.12, wheelSegs = 10, detail = 1, stats = null } = {}) {
  const count = () => { let n = 0; for (const b of B.buffers.values()) n += b.idx.length / 3; return n; };
  let last = count();
  const mark = (name) => { if (!stats) return; const n = count(); stats[name] = (stats[name] || 0) + n - last; last = n; };
  // M: { dark, chrome, paint (the bike's colour), glass, amber, lamp, plate }
  const T = new THREE.Matrix4()
    .makeTranslation(x, 0, z)
    .multiply(new THREE.Matrix4().makeRotationY(yaw))
    .multiply(new THREE.Matrix4().makeRotationZ(-lean)); // top of the bike toward +x, the stand side
  const P = (p) => { V.set(p[0], p[1], p[2]).applyMatrix4(T); return [V.x, V.y, V.z]; };
  const D = (d) => { V.set(d[0], d[1], d[2]).transformDirection(T); return [V.x, V.y, V.z]; };
  const UV = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const quad = (mat, a, b, c, d, facing) => B.quad(mat, [P(a), P(b), P(c), P(d)], UV, D(facing));
  const tri = (mat, a, b, c, facing) => B.tri(mat, [P(a), P(b), P(c)], [[0, 0], [1, 0], [0, 1]], D(facing));
  const box = (mat, x0, x1, y0, y1, z0, z1) => B.obox(mat, T.clone().multiply(new THREE.Matrix4().makeTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)), x1 - x0, y1 - y0, z1 - z0);
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

  // a rod between two points, `n` sides
  function tube(mat, a, b, r, n = 4) {
    const d = norm(sub(b, a));
    const u = norm(Math.abs(d[1]) > 0.9 ? cross(d, [1, 0, 0]) : cross(d, [0, 1, 0]));
    const w = cross(d, u);
    const ring = (c) => Array.from({ length: n }, (_, i) => {
      const t = (i / n) * Math.PI * 2 + Math.PI / n;
      return add(c, add(mul(u, Math.cos(t) * r), mul(w, Math.sin(t) * r)));
    });
    const ra = ring(a), rb = ring(b);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const mid = add(mul(u, Math.cos(((i + 0.5) / n) * Math.PI * 2 + Math.PI / n)), mul(w, Math.sin(((i + 0.5) / n) * Math.PI * 2 + Math.PI / n)));
      quad(mat, ra[i], ra[j], rb[j], rb[i], mid);
    }
  }
  // a solid shaped by cross-sections along z: { z, w (half width), y0, y1, cx }
  function loft(mat, sections, caps = true) {
    const ring = (s) => {
      const cx = s.cx || 0, w = s.w, ym = (s.y0 + s.y1) / 2;
      return [[-0.6 * w, s.y1], [0.6 * w, s.y1], [w, ym], [0.6 * w, s.y0], [-0.6 * w, s.y0], [-w, ym]].map(([px, py]) => [cx + px, py, s.z]);
    };
    const rings = sections.map(ring);
    const centre = (r) => r.reduce((c, p) => add(c, mul(p, 1 / r.length)), [0, 0, 0]);
    for (let i = 0; i + 1 < rings.length; i++) {
      const c = centre(rings[i]);
      for (let k = 0; k < 6; k++) {
        const k2 = (k + 1) % 6;
        const m = mul(add(rings[i][k], rings[i][k2]), 0.5);
        quad(mat, rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k], sub(m, c));
      }
    }
    if (caps) {
      for (const [r, f] of [[rings[0], [0, 0, -1]], [rings[rings.length - 1], [0, 0, 1]]]) {
        const c = centre(r);
        for (let k = 0; k < 6; k++) tri(mat, c, r[k], r[(k + 1) % 6], f);
      }
    }
  }
  // a plate bent to the arc of a wheel: the mudguard
  function fender(mat, cz, cy, r, a0, a1, half, steps) {
    for (let i = 0; i < steps; i++) {
      const s0 = a0 + ((a1 - a0) * i) / steps, s1 = a0 + ((a1 - a0) * (i + 1)) / steps;
      const p = (s, dx, rr) => [dx, cy + Math.sin(s) * rr, cz + Math.cos(s) * rr];
      const mid = [0, Math.sin((s0 + s1) / 2), Math.cos((s0 + s1) / 2)];
      quad(mat, p(s0, -half, r), p(s0, half, r), p(s1, half, r), p(s1, -half, r), mid);
      quad(mat, p(s0, half, r - 0.012), p(s0, -half, r - 0.012), p(s1, -half, r - 0.012), p(s1, half, r - 0.012), mul(mid, -1));
      for (const sx of [-1, 1]) quad(mat, p(s0, sx * half, r - 0.012), p(s0, sx * half, r), p(s1, sx * half, r), p(s1, sx * half, r - 0.012), [sx, 0, 0]);
    }
  }
  // a wheel: round tyre with a rounded shoulder, a dark rim face with alloy spokes, a hub
  function wheel(cz, cy = 0.31) {
    const prof = detail ? [[-0.048, 0.23], [-0.05, 0.275], [-0.026, 0.31], [0.026, 0.31], [0.05, 0.275], [0.048, 0.23]] : [[-0.048, 0.23], [-0.05, 0.28], [0, 0.31], [0.05, 0.28], [0.048, 0.23]];
    const mid = [0, 0.27];
    const N = wheelSegs;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2, b = ((i + 1) / N) * Math.PI * 2, m = (a + b) / 2;
      const at = (pr, ang) => [pr[0], cy + Math.sin(ang) * pr[1], cz + Math.cos(ang) * pr[1]];
      for (let j = 0; j + 1 < prof.length; j++) {
        const e0 = prof[j], e1 = prof[j + 1];
        let n2 = [e1[1] - e0[1], -(e1[0] - e0[0])];
        const em = [(e0[0] + e1[0]) / 2 - mid[0], (e0[1] + e1[1]) / 2 - mid[1]];
        if (n2[0] * em[0] + n2[1] * em[1] < 0) n2 = [-n2[0], -n2[1]];
        quad(M.dark, at(e0, a), at(e0, b), at(e1, b), at(e1, a), [n2[0], n2[1] * Math.sin(m), n2[1] * Math.cos(m)]);
      }
      for (const sx of [-1, 1]) { // the rim face
        const c = [sx * 0.03, cy, cz];
        const p0 = [sx * 0.03, cy + Math.sin(a) * 0.232, cz + Math.cos(a) * 0.232], p1 = [sx * 0.03, cy + Math.sin(b) * 0.232, cz + Math.cos(b) * 0.232];
        tri(M.dark, c, sx > 0 ? p0 : p1, sx > 0 ? p1 : p0, [sx, 0, 0]);
      }
    }
    if (detail) for (const sx of [-1, 1]) for (let k = 0; k < 5; k++) { // five alloy spokes
      const a = (k / 5) * Math.PI * 2 + 0.3, w = 0.16;
      const rad = (r, off) => [sx * 0.034, cy + Math.sin(a + off) * r, cz + Math.cos(a + off) * r];
      quad(M.chrome, rad(0.05, -w * 0.5), rad(0.05, w * 0.5), rad(0.225, w * 0.22), rad(0.225, -w * 0.22), [sx, 0, 0]);
    }
    box(M.chrome, -0.07, 0.07, cy - 0.035, cy + 0.035, cz - 0.035, cz + 0.035); // hub
  }

  const RZ = -0.65, FZ = 0.65; // axle positions
  wheel(RZ); wheel(FZ);
  mark("wheels");
  // front end: fork tubes (rake 27 degrees), steering head, handlebar, headlamp, mudguard
  const top = [0.075, 0.95, 0.325], axle = [0.075, 0.31, FZ];
  for (const s of [-1, 1]) {
    const a = [s * 0.075, 0.31, FZ], b = [s * 0.075, 0.95, 0.325];
    tube(M.chrome, a, [s * 0.075, 0.62, 0.52], 0.019, 4); // outer stanchion
    tube(M.dark, [s * 0.075, 0.62, 0.52], b, 0.015, 4);
  }
  tube(M.dark, [-0.075, 0.95, 0.325], [0.075, 0.95, 0.325], 0.014, 4); // yoke
  tube(M.chrome, [-0.36, 1.03, 0.25], [0.36, 1.03, 0.25], 0.012, 5); // handlebar
  tube(M.dark, [-0.36, 1.03, 0.25], [-0.25, 1.03, 0.25], 0.019, 5); // grips
  tube(M.dark, [0.25, 1.03, 0.25], [0.36, 1.03, 0.25], 0.019, 5);
  if (detail) for (const s of [-1, 1]) { // mirrors, on short stalks just above the grips
    tube(M.dark, [s * 0.34, 1.035, 0.25], [s * 0.37, 1.12, 0.22], 0.008, 4);
    box(M.dark, s * 0.38 - 0.045, s * 0.38 + 0.045, 1.11, 1.17, 0.19, 0.23);
  }
  loft(M.dark, [{ z: 0.34, w: 0.07, y0: 0.9, y1: 1.02 }, { z: 0.43, w: 0.095, y0: 0.88, y1: 1.05 }, { z: 0.52, w: 0.08, y0: 0.9, y1: 1.03 }], false); // headlamp shell
  quad(M.glass, [-0.07, 0.915, 0.522], [0.07, 0.915, 0.522], [0.07, 1.015, 0.522], [-0.07, 1.015, 0.522], [0, 0, 1]); // lens
  if (detail) for (const s of [-1, 1]) box(M.amber, s * 0.125 - 0.025, s * 0.125 + 0.025, 0.925, 0.975, 0.4, 0.47);
  mark("front-end-before-fender");
  fender(M.paint, FZ, 0.31, 0.345, -0.15, 1.6, 0.058, 5);
  mark("front-fender");
  // the cluster over the lamp
  if (detail) box(M.dark, -0.065, 0.065, 1.03, 1.09, 0.25, 0.33);

  // body: tank, seat, side panels, tail
  mark("cluster");
  loft(M.paint, [{ z: 0.3, w: 0.06, y0: 0.81, y1: 0.9 }, { z: 0.2, w: 0.14, y0: 0.77, y1: 0.97 }, { z: -0.04, w: 0.16, y0: 0.75, y1: 0.95 }, { z: -0.15, w: 0.1, y0: 0.75, y1: 0.87 }], false); // tank
  loft(M.dark, [{ z: -0.1, w: 0.1, y0: 0.82, y1: 0.89 }, { z: -0.3, w: 0.15, y0: 0.8, y1: 0.93 }, { z: -0.52, w: 0.15, y0: 0.79, y1: 0.9 }, { z: -0.66, w: 0.1, y0: 0.79, y1: 0.87 }], false); // seat
  loft(M.paint, [{ z: -0.14, w: 0.145, y0: 0.5, y1: 0.77 }, { z: -0.5, w: 0.1, y0: 0.52, y1: 0.78 }]); // side covers
  loft(M.paint, [{ z: -0.5, w: 0.09, y0: 0.74, y1: 0.8 }, { z: -0.72, w: 0.08, y0: 0.7, y1: 0.78 }], false); // rear fender
  box(M.lamp, -0.06, 0.06, 0.75, 0.8, -0.77, -0.71); // tail lamp
  box(M.plate, -0.085, 0.085, 0.66, 0.76, -0.78, -0.768); // number plate
  if (detail) {
    tube(M.chrome, [-0.12, 0.84, -0.4], [-0.115, 0.92, -0.72], 0.01, 4); // grab rail
    tube(M.chrome, [0.12, 0.84, -0.4], [0.115, 0.92, -0.72], 0.01, 4);
    tube(M.chrome, [-0.115, 0.92, -0.72], [0.115, 0.92, -0.72], 0.01, 4);
  }

  mark("body");
  // frame, engine, drive
  tube(M.dark, [0, 0.9, 0.32], [0, 0.42, 0.2], 0.02, 4); // down tube
  if (detail) tube(M.dark, [0, 0.75, -0.1], [0, 0.45, -0.28], 0.018, 4); // seat post / rear frame
  for (const s of [-1, 1]) tube(M.dark, [s * 0.095, 0.36, -0.2], [s * 0.095, 0.31, RZ], 0.017, 4); // swing arm
  tube(M.chrome, [0.12, 0.45, -0.55], [0.12, 0.74, -0.45], 0.017, detail ? 5 : 4); // shock absorbers
  if (detail) tube(M.chrome, [-0.12, 0.45, -0.55], [-0.12, 0.74, -0.45], 0.017, 5);
  box(M.chrome, 0.0 - 0.075, 0.075, 0.3, 0.55, -0.2, 0.15); // crankcase
  if (detail) loft(M.chrome, [{ z: 0.0, w: 0.058, y0: 0.52, y1: 0.7 }, { z: 0.14, w: 0.06, y0: 0.5, y1: 0.7 }]); // cylinder
  if (detail) box(M.dark, -0.098, -0.082, 0.26, 0.34, -0.62, -0.04); // chain guard
  if (detail) tube(M.chrome, [0.1, 0.45, 0.17], [0.13, 0.3, -0.1], 0.016, 5); // exhaust header
  tube(M.chrome, [0.13, 0.3, -0.1], [0.15, 0.4, -0.64], 0.046, 6); // muffler
  if (detail) for (const s of [-1, 1]) box(M.chrome, s * 0.17 - 0.03, s * 0.17 + 0.03, 0.29, 0.31, -0.08, 0.05); // foot pegs
  if (detail) tube(M.dark, [0.06, 0.34, -0.1], [0.2, 0.024, -0.02], 0.012, 4); // side stand
  mark("frame-engine-drive");
}
