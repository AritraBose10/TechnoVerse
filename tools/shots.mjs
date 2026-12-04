// Quick look at named spots, small JPEGs. Built from tools/smoke.mjs (same boot, same software-WebGL caveats).
// Usage: node tools/shots.mjs [spot ...] [--time=12:00] [--w=960] [http://localhost:3000]
//   spots: lobby-hall hall-side corridor corridor-end foyer rear-outside   (see SPOTS), or a custom one:
//   node tools/shots.mjs mine=12,1.7,-12,12,2,-28   (x,y,z then lookX,lookY,lookZ in the TIU building frame, see tiu.js)
// Output: tools/smoke-out/shots/<spot>.jpg (~960x540, ~40-80 KB: about 1k tokens each to view). Geometry only: headless
// software WebGL says nothing about frame rate or how motion looks; check that on a GPU machine.
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";

const PX = 12; // centre of the lobby along the face (tiu.js)
const SPOTS = {
  "lobby-hall": [PX, 1.7, -12, PX, 2.5, -28], // inner hall from the door, towards the kiosks
  "hall-side": [PX + 5, 1.6, -14, PX - 6, 3, -22], // side wall and ceiling height
  "foyer": [PX, 1.7, 3, PX, 2.5, -12],
  "corridor": [PX, 1.7, -29.5, PX, 1.6, -38], // the rear corridor from its start
  "corridor-end": [PX, 1.6, -33.5, PX - 0.2, 1.3, -38], // office door and the two biometric units
  "rear-outside": [PX + 9, 3, -46, PX, 2, -32], // the back of the building where the corridor leaves it
};
const args = process.argv.slice(2);
const opt = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) || `--${k}=${d}`).split("=")[1];
const time = opt("time", "12:00"), W = +opt("w", 960), H = Math.round((W * 9) / 16);
let url = args.find((a) => a.startsWith("http"));
const wanted = args.filter((a) => !a.startsWith("--") && !a.startsWith("http"));
const spots = (wanted.length ? wanted : Object.keys(SPOTS)).map((n) => {
  const [name, v] = n.includes("=") ? n.split("=") : [n, SPOTS[n]?.join(",")];
  if (!v) throw new Error(`unknown spot ${n}; known: ${Object.keys(SPOTS).join(" ")}`);
  return [name, v.split(",").map(Number)];
});

const OUT = "tools/smoke-out/shots";
mkdirSync(OUT, { recursive: true });
let server;
if (!url) {
  server = spawn(process.execPath, ["server.js"], { env: { ...process.env, PORT: "3991" } });
  url = await new Promise((ok, fail) => {
    server.stdout.on("data", (d) => { const m = String(d).match(/http:\/\/localhost:\d+/); if (m) ok(m[0]); });
    server.on("exit", () => fail(new Error("server.js exited before listening")));
  });
}
const browser = await chromium.launch({ executablePath: process.env.SMOKE_CHROME || undefined, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--no-sandbox"] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 200)));
try {
  await page.goto(url, { waitUntil: "load" });
  await page.fill("#name", "Shots");
  await page.waitForSelector("#enterBtn:not([disabled])", { timeout: 240_000 });
  await page.click("#enterBtn", { noWaitAfter: true, timeout: 240_000 });
  await page.waitForFunction(() => !document.body.classList.contains("entering") && window.__tiu?.renderInfo().calls > 0 && window.__tiuLocal, null, { timeout: 240_000 });
  await page.evaluate((t) => window.__tiu.time(t), time);
  for (const [name, v] of spots) {
    await page.evaluate(([a, b, c, d, e, f]) => {
      const p = window.__tiuLocal(a, c), q = window.__tiuLocal(d, f); // world x/z for the eye and the target
      window.__tiu.cam(p[0], b, p[1], q[0], e, q[1]);
    }, v);
    await page.waitForTimeout(3500); // software GL: give streaming and shadows a few frames
    await page.screenshot({ path: `${OUT}/${name}.jpg`, type: "jpeg", quality: 72 });
    console.log(`${OUT}/${name}.jpg`);
  }
  console.log(JSON.stringify({ errors: errors.length, first: errors[0] }));
} finally {
  await browser.close();
  server?.kill();
}
