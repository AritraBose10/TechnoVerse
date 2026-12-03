import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const baseline = process.argv.includes("--baseline"), label = baseline ? "before" : "after";
const out = "tools/validate-out/tiu-left";
mkdirSync(out, { recursive: true });
const server = spawn(process.execPath, ["server.js"], { env: { ...process.env, PORT: "3997" }, windowsHide: true });
const report = { label, errors: [], views: [] };
let browser;
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Server start timeout")), 15000);
    server.stdout.on("data", chunk => { const m = String(chunk).match(/http:\/\/localhost:\d+/); if (m) { clearTimeout(timer); resolve(m[0]); } });
    server.once("error", reject);
  });
  browser = await chromium.launch({ executablePath: ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(existsSync), args: ["--ignore-gpu-blocklist"] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on("pageerror", error => report.errors.push(error.message));
  page.on("response", response => { if (response.status() >= 400 && !response.url().endsWith("favicon.ico")) report.errors.push(`${response.status()} ${response.url()}`); });
  await page.goto(`${url}/?q=low`);
  await page.fill("#name", "LeftExteriorReview");
  await page.waitForSelector("#enterBtn:not([disabled])", { timeout: 240000 });
  await page.click("#enterBtn");
  await page.waitForFunction(() => window.__tiu?.me && !document.body.classList.contains("entering"), null, { timeout: 240000 });
  report.street = await page.evaluate(() => window.__tiu.videoStreetStats);
  const views = [
    { id: "boundary", camera: [-260, 2.5, 25], target: [-260, 2, 0] },
    { id: "utility", camera: [-210, 2.5, 28], target: [-200, 4, -4] },
    { id: "times", camera: [-117.37, 2.5, 30], target: [-117, 10, -10] },
    { id: "palms", camera: [-67.36, 2.5, 26], target: [-65, 5, -5] },
  ];
  for (const view of views) {
    await page.evaluate(v => { const t = window.__tiu; t.time("12:00"); const [x,z] = t.local(v.camera[0],v.camera[2]), [tx,tz] = t.local(v.target[0],v.target[2]); t.cam(x,v.camera[1],z,tx,v.target[1],tz); }, view);
    await page.waitForTimeout(1000);
    await page.screenshot({ path: `${out}/${label}-${view.id}.png` });
    report.views.push({ ...view, render: await page.evaluate(() => window.__tiu.renderInfo()) });
  }
  if (process.argv.includes("--pdf")) {
    // One capture per PDF page image, from the same Street View camera: pdf-NN.png, to compare with the PDF side by side.
    const survey = JSON.parse(readFileSync("data/world/tiu-left-survey.json"));
    for (const ref of survey.references.filter(r => r.camera && r.target)) {
      await page.evaluate(v => { const t = window.__tiu; t.time("12:00"); const [x,z] = t.local(v.camera[0],v.camera[2]), [tx,tz] = t.local(v.target[0],v.target[2]); t.cam(x,v.camera[1],z,tx,v.target[1],tz); }, ref);
      await page.waitForTimeout(1000);
      await page.screenshot({ path: `${out}/pdf-${String(ref.reference).padStart(2,"0")}.png` });
    }
  }
  if (!baseline) {
    report.geometry = await page.evaluate(async () => {
      const THREE = await import("three"), { buildTIUStreet } = await import("/tiu-street.js"), { makeMaterials } = await import("/pbr.js");
      const data = await (await fetch("/tiu-street.json")).json(), authored = await (await fetch("/authored-sets.json")).json();
      const result = [];
      for (const phi of [0, 0.7]) {
        const scene = new THREE.Scene(), boxes = [], cylinders = [];
        const model = buildTIUStreet({ scene, data, mid: [90,-75], phi, materials: makeMaterials(), deferBox: (...a) => boxes.push(a), deferCylinder: (...a) => cylinders.push(a) });
        let finite = true, radius = 0;
        for (const mesh of model.meshes) { const p = mesh.geometry.attributes.position; for (let i=0;i<p.count;i++) { const x=p.getX(i), y=p.getY(i), z=p.getZ(i); finite &&= Number.isFinite(x+y+z); radius=Math.max(radius,Math.hypot(x,y,z)); } }
        const localBoxes = boxes.map(([w,h,d,x,y,z,yaw]) => ({w,h,d,x:(x-90)*Math.cos(phi)-(z+75)*Math.sin(phi),z:(x-90)*Math.sin(phi)+(z+75)*Math.cos(phi),y,yaw}));
        const blocked = (x,z) => localBoxes.some(b => Math.abs(b.x-x)<b.w/2 && Math.abs(b.z-z)<b.d/2 && b.y+b.h/2>0.5);
        result.push({ finite, radius, limit: authored.find(a=>a.file==="tiu-street.js").radius, boxes: boxes.length, cylinders:cylinders.length, stats:model.stats, boundary:blocked(-260,2), utility:blocked(-200,-4), driveways:[blocked(-44,6),blocked(-90,6),blocked(-117,6)] });
      }
      return result;
    });
    for (const g of report.geometry) { assert.ok(g.finite && g.radius <= g.limit); assert.ok(g.boundary && g.utility); assert.ok(g.driveways.every(v=>!v), "Driveways stay clear"); }
    const before = JSON.parse(readFileSync(`${out}/before.json`));
    assert.ok(report.street.triangles-before.street.triangles<=35000, "Added geometry budget");
    assert.ok(report.street.materials-before.street.materials<=3, "Added material budget");
    report.streaming = await page.evaluate(() => { const t=window.__tiu,[x,z]=t.local(-200,2); t.staticColliders.update(x,z,0,0); const near=t.staticColliders.near(x,z,35); t.staticColliders.update(x+2000,z+2000,0,0); const far=t.staticColliders.near(x,z,35); t.staticColliders.update(t.me.x,t.me.z,0,0); t.simulate(20); return {near,far}; });
    assert.ok(report.streaming.near.need>0 && report.streaming.near.have===report.streaming.near.need);
    assert.equal(report.streaming.far.have,0);
  }
  assert.deepEqual(report.errors,[]);
  report.ok=true;
} catch(error) { report.failure=error.stack; report.ok=false; }
finally { await browser?.close(); server.kill(); writeFileSync(`${out}/${label}.json`,JSON.stringify(report,null,2)); }
console.log(JSON.stringify(report));
process.exitCode=report.ok?0:1;
