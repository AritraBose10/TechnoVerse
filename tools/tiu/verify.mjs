// Render the production TIU model and check the player passage in both local and rotated frames.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const baseline = process.argv.includes("--baseline");
const label = baseline ? "before" : "after";
const out = "tools/validate-out/tiu-exterior";
mkdirSync(out, { recursive: true });
const html = readFileSync("public/tiu-exterior.html", "utf8");
const module = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const syntax = spawnSync(process.execPath, ["--check", "--input-type=module"], { input: module, encoding: "utf8" });
assert.equal(syntax.status, 0, syntax.stderr);
const authored = JSON.parse(readFileSync("public/authored-sets.json", "utf8")).find((a) => a.file === "tiu.js");
assert.ok(authored?.anchor && authored.radius > 0);
const server = spawn(process.execPath, ["server.js"], { env: { ...process.env, PORT: "3996" }, windowsHide: true });
let browser;
const errors = [];
const knownMissing = [];
const report = { label, errors, views: [], ok: false };
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Server did not start in 15 seconds")), 15000);
    server.stdout.on("data", (data) => {
      const match = String(data).match(/http:\/\/localhost:\d+/);
      if (match) { clearTimeout(timer); resolve(match[0]); }
    });
    server.once("error", reject);
    server.once("exit", () => { clearTimeout(timer); reject(new Error("Server exited")); });
  });
  const chrome = process.env.SMOKE_CHROME || [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  ].find(existsSync);
  browser = await chromium.launch({ executablePath: chrome, args: ["--ignore-gpu-blocklist"] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const source = message.location().url;
    // The unchanged main page has no favicon. Keep this known browser-only request in the report.
    if (source === `${url}/favicon.ico` && message.text().includes("404")) knownMissing.push(source);
    else errors.push(`${message.text()} (${source})`);
  });
  if (baseline) {
    const original = spawnSync("git", ["show", "main:public/tiu.js"], { encoding: "utf8" });
    assert.equal(original.status, 0, original.stderr);
    await page.route("**/tiu.js", (route) => route.fulfill({ contentType: "text/javascript", body: original.stdout }));
  }
  for (const transform of ["", "?x=90&z=-75&rot=0.7"]) {
    await page.goto(`${url}/tiu-exterior.html${transform}`);
    await page.waitForFunction(() => window.__exterior, null, { timeout: 60000 });
    const checks = await page.evaluate(() => {
      const { model, world, RAPIER, point } = window.__exterior;
      let vertices = 0, triangles = 0, maxRadius = 0, finite = true;
      model.group.traverse((object) => {
        const position = object.geometry?.attributes.position;
        if (!position) return;
        triangles += (object.geometry.index?.count || position.count) / 3;
        vertices += position.count;
        object.updateWorldMatrix(true, false);
        for (let i = 0; i < position.count; i++) {
          const v = model.group.position.clone().set(position.getX(i), position.getY(i), position.getZ(i));
          object.localToWorld(v); model.group.worldToLocal(v);
          finite &&= Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
          maxRadius = Math.max(maxRadius, v.length());
        }
      });
      function ray(x, y, z, distance) {
        const origin = point(x, y, z);
        const direction = point(x, y, z - 1).sub(origin);
        const hit = world.castRay(new RAPIER.Ray(origin, direction), distance, true);
        return hit ? hit.toi : null;
      }
      const fenceHits = [-40, -25, -10, 0, 25, 42].map((x) => ray(x, 1, 7.4, 2));
      const pavementRailHits = [-30, 25].map((x) => ray(x, 0.8, 9, 1.5));
      const entranceHits = [11, 12, 13].map((x) => ray(x, 1, 9, 7));
      return { vertices, triangles, maxRadius, finite, fenceHits, pavementRailHits, entranceHits, sideGate: ray(37, 1, 9, 4), colliders: world.colliders.len() };
    });
    assert.ok(checks.finite && checks.vertices > 0, "Finite, nonempty model geometry");
    assert.ok(checks.maxRadius <= authored.radius, `Model exceeds authored radius: ${checks.maxRadius}`);
    assert.ok(checks.fenceHits.every((hit) => hit !== null && hit > 0), "Fence must stop the player");
    assert.ok(checks.pavementRailHits.every((hit) => baseline ? hit === null : hit !== null && hit > 0), "Outer pedestrian rail collision matches the model");
    assert.ok(checks.entranceHits.every((hit) => hit === null), "Entrance must remain open");
    assert.ok(checks.sideGate !== null, "Closed side gate must be collidable");
    if (transform) {
      assert.equal(checks.triangles, report.geometry.triangles);
      checks.fenceHits.forEach((hit, i) => assert.ok(Math.abs(hit - report.geometry.fenceHits[i]) < 0.001, "Rotated fence collider must follow model"));
      report.transformed = checks;
    } else {
      report.geometry = checks;
      for (const name of ["entrance", "tower", "frontage"]) {
        await page.getByRole("button", { name: { entrance: "Entrance", tower: "Glass tower", frontage: "Full frontage" }[name], exact: true }).click();
        const render = await page.evaluate(() => {
          const { renderer, render } = window.__exterior; render();
          return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
        });
        assert.ok(render.calls > 0 && render.triangles > 0);
        await page.screenshot({ path: `${out}/${label}-${name}.png` });
        report.views.push({ name, ...render });
      }
    }
  }
  if (!baseline) {
    const before = JSON.parse(readFileSync(`${out}/before.json`, "utf8"));
    assert.ok(report.geometry.triangles <= before.geometry.triangles * 1.1, "Geometry budget +10%");
    for (const view of report.views) {
      const old = before.views.find((v) => v.name === view.name);
      assert.ok(view.calls <= old.calls * 1.1 && view.triangles <= old.triangles * 1.1, `${view.name}: render budget +10%`);
    }
    console.log("Isolated model, transformed colliders and render budgets passed; checking the production world.");
    await page.goto(`${url}/?q=low`);
    await page.fill("#name", "ExteriorReview");
    await page.waitForSelector("#enterBtn:not([disabled])", { timeout: 240000 });
    await page.click("#enterBtn");
    await page.waitForFunction(() => window.__tiu?.me && !document.body.classList.contains("entering"), null, { timeout: 240000 });
    const street = await page.evaluate(() => window.__tiu.videoStreetStats);
    assert.ok(street.materials <= 45 && street.triangles <= 150000, "Street set geometry/material budget");
    report.street = street;
    report.route = [];
    for (const view of await page.evaluate(() => window.__tiu.videoViews)) {
      await page.evaluate((view) => {
        const t = window.__tiu;
        t.time("12:00");
        const [x, z] = t.local(view.camera[0], view.camera[2]);
        const [tx, tz] = t.local(view.target[0], view.target[2]);
        t.cam(x, view.camera[1], z, tx, view.target[1], tz);
      }, view);
      await page.waitForTimeout(1000);
      await page.screenshot({ path: `${out}/route-${view.id}.png` });
      report.route.push({ id: view.id, seconds: view.seconds, render: await page.evaluate(() => window.__tiu.renderInfo()) });
    }
    report.streaming = await page.evaluate(() => {
      const t = window.__tiu, [x, z] = t.local(90, 6);
      const near = t.staticColliders.near(x, z, 30);
      t.staticColliders.update(x + 2000, z + 2000, 0, 0);
      const far = t.staticColliders.near(x, z, 30);
      t.staticColliders.update(t.me.x, t.me.z, 0, 0);
      return { near, far };
    });
    assert.ok(report.streaming.near.need > 0 && report.streaming.near.have === report.streaming.near.need);
    assert.equal(report.streaming.far.have, 0, "Street colliders unload far from player");
    await page.evaluate(() => {
      const t = window.__tiu;
      t.time("12:00");
      const [x, z] = t.local(12, 23), [tx, tz] = t.local(12, 0);
      t.cam(x, 3, z, tx, 9, tz);
    });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${out}/after-world.png` });
    report.production = await page.evaluate(() => {
      window.__tiu.simulate(20);
      return { player: window.__tiu.me, render: window.__tiu.renderInfo(), boot: window.__boot };
    });
    assert.ok(report.production.player && report.production.render.calls > 0);
  }
  assert.deepEqual(errors, [], "Browser errors");
  report.ok = true;
} catch (error) {
  report.failure = error.stack;
  console.error(error.stack);
} finally {
  report.knownMissing = knownMissing;
  writeFileSync(`${out}/${label}.json`, JSON.stringify(report, null, 2));
  await browser?.close();
  server.kill();
}
console.log(JSON.stringify({ ok: report.ok, label, geometry: report.geometry, views: report.views, errors, failure: report.failure }));
process.exitCode = report.ok ? 0 : 1;
