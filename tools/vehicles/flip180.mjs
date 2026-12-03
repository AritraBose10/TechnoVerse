// Turn a converted vehicle .glb 180 degrees about Y (nose -x <-> +x) by baking it into the vertices.
// node tools/vehicles/flip180.mjs public/models/vehicles/gsrtc.glb   (writes the same file; keep a copy first)
import { NodeIO } from "@gltf-transform/core";
const file = process.argv[2];
const doc = await new NodeIO().read(file);
for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
  for (const name of ["POSITION", "NORMAL"]) {
    const a = prim.getAttribute(name);
    if (!a) continue;
    const v = [0, 0, 0];
    for (let i = 0; i < a.getCount(); i++) { a.getElement(i, v); a.setElement(i, [-v[0], v[1], -v[2]]); }
  }
  const t = prim.getAttribute("TANGENT");
  if (t) { const v = [0, 0, 0, 0]; for (let i = 0; i < t.getCount(); i++) { t.getElement(i, v); t.setElement(i, [-v[0], v[1], -v[2], v[3]]); } }
}
await new NodeIO().write(file, doc);
console.log("flipped", file);
