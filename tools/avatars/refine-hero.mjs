// Rebuild from the original TIU hero (git 554cd15), not an already sculpted export.
// Usage: node tools/avatars/refine-hero.mjs original.glb candidate.glb
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";
import { Matrix3, Matrix4, Vector3 } from "../../public/vendor/three.module.js";

const [, , source, output] = process.argv;
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  "meshopt.decoder": MeshoptDecoder, "meshopt.encoder": MeshoptEncoder,
});
const doc = await io.read(source);
const root = doc.getRoot();
const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const ramp = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const soft = (x, radius) => Math.exp(-((x / radius) ** 2));
const faceFit = [[254.8,211,259.6,211],[335.9,218.4,335.6,219.1],[390.4,250.6,388.1,252.6],[405.8,300.4,405.3,305],[405.2,362.1,405.2,369.5],[398.4,425.4,398.1,434.8],[377.1,487,378.6,496.3],[342.8,526,345.7,532.4],[307.6,551.4,311.5,553.9],[256,562.4,262.9,562.4],[204.8,552.3,213.1,554.4],[170.2,527.4,176.2,533.4],[136,488.4,139.9,496.9],[114.4,426.5,116.5,435.4],[106.3,363.2,106.3,370.1],[105.1,301.9,105.8,305.4],[121.4,252,125.8,252.3],[174.9,219.3,181.8,218.7],[153.1,324.7,160.4,325],[179.3,316,185.3,314.5],[215,326.7,222,327.6],[181.8,332.6,188.1,332.9],[157.9,327.7,165.1,328.3],[360.1,323.7,357.4,325.6],[333,314.5,333,315.2],[296.9,327.1,297.8,327.7],[331,332.9,330.8,332.7],[355.5,327.6,353.1,328.8],[124.2,294.2,129.3,293.1],[158.8,276,165.3,273.3],[221.4,281.4,227.5,281.5],[226.3,299.4,232.6,300],[131.6,300.4,137.6,299],[290.6,277.1,293.6,280.7],[354.3,270,353.8,273.2],[388.7,289.8,387.2,293.4],[285.9,295.8,288.7,299.1],[381.7,295.8,380,299.1],[255.4,314.6,261,315.4],[255.3,344.8,261.6,344.1],[255.5,373.4,262.3,371.6],[255.6,391.4,262.7,389.2],[255.7,405.3,262.7,403],[255.8,416.2,262.5,414.3],[256,419.4,262.4,417.8],[256.1,430.9,262.4,429.7],[213.9,414.9,224.3,415],[236.7,418.6,245.1,417.5],[218.1,413.2,228.4,412.9],[208.3,406.5,219.4,406.6],[227,403.6,237.1,402.3],[222.5,401.3,232.9,400.2],[298.6,415.8,298.6,415.2],[275.4,418.9,279.1,417.4],[294.4,413.9,295,413.1],[304.3,407.4,303.8,406.7],[284.5,404,286.9,402.3],[288.7,401.7,290.8,400.2],[193.2,463.3,201.9,463],[207.7,479.4,217.6,474.5],[237,496.6,245.4,486.5],[256.4,498.7,262.4,487.8],[276.3,496.9,279.7,486.3],[306.8,480.2,307.5,474.3],[321.5,464,322.6,462.6],[316.2,464.7,318,463],[297.5,466.6,300.5,463.6],[272.1,469.2,276.6,464.8],[256.7,470.1,262.5,465.5],[241.4,468.7,248.1,464.7],[216.7,466,224.1,463.9],[208.5,465.2,215.8,463.9],[198.8,463.9,206.8,463.2],[216.8,465.9,224.3,463.9],[241.4,468.6,248.4,465.2],[256.5,470,262.5,466],[272,469.3,276.7,465.4],[297.1,466.6,300.2,463.9],[305.7,465.7,308.4,463.4],[145.7,393.3,153.2,395],[176.4,377.2,184.3,378.3],[184.9,394,193.7,395],[204.5,400.4,215.2,401],[201,383.1,210.2,383.8],[198.2,367.8,206.4,368.6],[212.9,359.6,221.1,360.1],[223,350.8,230.9,351.1],[241.8,333.6,248.6,333.4],[269.3,333.3,273.9,333.3],[268.8,347.6,273.8,347],[288.3,351,290.3,351.1],[298.9,359.8,300,360.2],[314,367.7,314.4,368.3],[311.6,383.4,311.6,383.8],[376.6,421.8,377,424.8],[367.4,392.4,367.2,394],[394.9,387.2,393.6,390.8]];

function fitFacePixel(px,py){
  let w=0,dx=0,dy=0;
  for(const [x,y,tx,ty] of faceFit){
    const d2=(x-px)**2+(y-py)**2;
    const k=1/(1+(d2/900)**2);
    w+=k;dx+=k*(tx-x);dy+=k*(ty-y);
  }
  return [dx/w,dy/w];
}

// Rest-space metres. Give the upper lids a little weight and keep the lower lids on the eye.
function sculpt(p, hair) {
  const { x, y, z } = p;
  if (hair) {
    if (hair === "HairStrands") return p.clone();
    // Keep the cap close to the skull; the existing 1,991 cards supply silhouette and wind motion.
    const top = ramp(1.69, 1.81, y);
    const side = ramp(0.028, 0.075, Math.abs(x)) * ramp(1.64, 1.74, y);
    const wave=Math.sin(x*72+z*38)+0.45*Math.sin(x*137-z*61);
    return new Vector3(x*(1+0.055*top+0.030*side)-0.006*top*soft(x+0.025,0.055),
      y-0.004*top+0.0065*top*wave,z-0.006*top+0.0025*top*wave);
  }
  const front = ramp(0.028, 0.102, z) * ramp(1.51, 1.535, y);
  const eye = soft(Math.abs(x) - 0.0341, 0.022);
  const upperLid = eye * soft(y - 1.669, 0.0075);
  const lowerLid = eye * soft(y - 1.653, 0.0075);
  const brow = soft(Math.abs(x) - 0.036, 0.025) * soft(y - 1.680, 0.009);
  const cheek = soft(Math.abs(x) - 0.049, 0.023) * soft(y - 1.629, 0.027);
  const jaw = soft(y - 1.554, 0.035) * ramp(0.018, 0.048, Math.abs(x));
  const nose = soft(x, 0.024) * soft(y - 1.617, 0.023);
  const mouth = soft(x, 0.030) * soft(y - 1.586, 0.011);
  const lip = soft(x,0.035)*soft(y-1.584,0.013);
  const corner = soft(Math.abs(x)-0.027,0.012)*soft(y-1.584,0.012);
  const edited = new Vector3(x + front * (Math.sign(x)*(0.008*cheek-0.003*jaw) + x*0.16*nose + x*0.035*lip),
    y + front * (-0.0054*upperLid + 0.0025*lowerLid + brow*(x>0 ? 0.001 : -0.002) + 0.0012*corner + 0.72*(y-1.584)*lip),
    z + front * (0.007*cheek + 0.008*nose + 0.0052*mouth + 0.0014*(upperLid+lowerLid)));
  const [fitX,fitY]=fitFacePixel(256+2000*edited.x,(1.82-edited.y)*2000);
  edited.x+=front*fitX/2000;
  edited.y-=front*fitY/2000;
  return edited;
}

// Keep the rig untouched and improve the silhouette in rest space. The values
// stay below six percent so clothes retain clearance and existing motion does
// not expose the bind pose beneath them.
const bodyNodes = new Set(["Body", "Decal_TIU_Chest", "Polo_TIU", "Trousers", "Underwear"]);
const bonePoint = name => {
  const matrix = root.listNodes().find(node => node.getName() === name).getWorldMatrix();
  return new Vector3(matrix[12], matrix[13], matrix[14]);
};
const bones = Object.fromEntries([
  "LeftArm", "LeftForeArm", "LeftHand", "RightArm", "RightForeArm", "RightHand",
  "LeftUpLeg", "LeftLeg", "LeftFoot", "RightUpLeg", "RightLeg", "RightFoot",
].map(name => [name, bonePoint(name)]));

function scaleAroundSegment(point, start, end, amount, radius) {
  const axis = end.clone().sub(start);
  const t = clamp(point.clone().sub(start).dot(axis) / axis.lengthSq());
  const centre = start.clone().addScaledVector(axis, t);
  const offset = point.clone().sub(centre);
  if (offset.length() > radius) return point;
  const scale = typeof amount === "function" ? amount(t) : amount;
  return centre.add(offset.multiplyScalar(scale));
}

function sculptLimb(point, side, kind, clothing = false) {
  const q = point.clone();
  const prefix = side > 0 ? "Left" : "Right";
  if (kind === "arm") {
    const upper = scaleAroundSegment(q, bones[`${prefix}Arm`], bones[`${prefix}ForeArm`], clothing ? 1.012 : 1.020, clothing ? 0.105 : 0.082);
    const forearm = scaleAroundSegment(upper, bones[`${prefix}ForeArm`], bones[`${prefix}Hand`], 1.025, clothing ? 0.095 : 0.070);
    const hand = bones[`${prefix}Hand`];
    const distance = forearm.distanceTo(hand);
    if (!clothing && distance < 0.105) return hand.clone().add(forearm.sub(hand).multiplyScalar(1.045));
    return forearm;
  }
  const thigh = scaleAroundSegment(q, bones[`${prefix}UpLeg`], bones[`${prefix}Leg`], 1.022, clothing ? 0.145 : 0.125);
  return scaleAroundSegment(thigh, bones[`${prefix}Leg`], bones[`${prefix}Foot`],
    t => 1.030 - 0.048 * ramp(0.35, 1, t), clothing ? 0.125 : 0.105);
}

function sculptBody(point, name) {
  let q = point.clone();
  const torso = ["Body", "Decal_TIU_Chest", "Polo_TIU"].includes(name);
  if (torso && q.y > 0.82 && q.y < 1.555) {
    const core = 1 - ramp(0.20, 0.285, Math.abs(q.x));
    const waist = core * soft(q.y - 1.045, 0.18);
    const chest = core * soft(q.y - 1.325, 0.14);
    q.x *= 1 - 0.040 * waist + 0.018 * chest;
    const centreZ = 0.008;
    q.z = centreZ + (q.z - centreZ) * (1 - 0.045 * waist + 0.040 * chest);

    // A small downward falloff at the sleeve caps avoids the mannequin-straight shoulder line.
    const shoulder = ramp(0.13, 0.31, Math.abs(q.x)) * ramp(1.34, 1.47, q.y) * (1 - ramp(1.49, 1.555, q.y));
    q.y -= 0.0055 * shoulder;

    // Blend the neck into the clavicle rather than pinching it above the collar.
    const neck = (1 - ramp(0.065, 0.105, Math.abs(q.x))) * ramp(1.445, 1.485, q.y) * (1 - ramp(1.505, 1.535, q.y));
    q.x *= 1 + 0.028 * neck;
  }

  // Leave clearance beneath the shirt so the skinned body cannot poke through
  // the cleaned cloth surface during idle breathing and arm motion.
  if (name === "Body" && q.y > 0.82 && q.y < 1.44 && Math.abs(q.x) < 0.27) {
    const covered = ramp(0.82, 0.91, q.y) * (1 - ramp(1.36, 1.44, q.y));
    q.x *= 1 - 0.018 * covered;
    q.z = 0.008 + (q.z - 0.008) * (1 - 0.055 * covered);
  }

  if ((name === "Body" || name === "Polo_TIU") && Math.abs(q.x) > 0.16 && q.y > 0.78 && q.y < 1.49) {
    q = sculptLimb(q, Math.sign(q.x), "arm", name === "Polo_TIU");
  }
  if (["Body", "Trousers"].includes(name) && q.y < 1.02) {
    q = sculptLimb(q, Math.sign(q.x) || 1, "leg", name === "Trousers");
  }
  if (["Trousers", "Underwear"].includes(name) && q.y > 0.78 && q.y < 1.09) {
    const waist = soft(q.y - 1.02, 0.10) * (1 - ramp(0.17, 0.25, Math.abs(q.x)));
    q.x *= 1 - 0.026 * waist;
    q.z = 0.008 + (q.z - 0.008) * (1 - 0.025 * waist);
  }
  return q;
}

function sculptPoint(point, name, hair) {
  if (hair) return sculpt(point, hair);
  let body = bodyNodes.has(name) ? sculptBody(point, name) : point.clone();
  if (name === "Polo_TIU" || name === "Decal_TIU_Chest")
    body = cleanPoloSurface(body, name === "Decal_TIU_Chest");
  return ["Body", "Eyelashes", "EyeShadow", "EyeTearLine"].includes(name) && body.y >= 1.51
    ? sculpt(body, null) : body;
}

function cleanPoloSurface(point, decal = false) {
  const q = point.clone();
  const torso = (1 - ramp(0.13, 0.19, Math.abs(q.x))) * ramp(0.82, 0.91, q.y)
    * (1 - ramp(1.35, 1.44, q.y));
  if (torso < 0.001) return q;

  // Refit the wrinkled torso to a shallow, body-shaped shell. This removes the
  // deep baked folds without flattening the chest or changing the hem and sleeves.
  const radial = Math.sqrt(Math.max(0.08, 1 - (q.x / 0.315) ** 2));
  const chest = soft(q.y - 1.29, 0.19);
  const waist = soft(q.y - 1.02, 0.18);
  const front = 0.008 + (0.142 + 0.016 * chest - 0.004 * waist) * radial;
  const back = 0.008 - (0.104 + 0.010 * chest) * radial;
  const isFront = q.z >= 0.008;
  const target = isFront ? front : back;
  q.z += (target - q.z) * 0.78 * torso;
  const oldFold = isFront * soft(Math.abs(q.x) - 0.105, 0.040) * soft(q.y - 1.025, 0.060);
  q.z += 0.008 * oldFold;
  if (decal) q.z += 0.0025 * torso;
  return q;
}

function capPoloTears(primitive, points) {
  const indexAccessor = primitive.getIndices();
  const source = indexAccessor.getArray();
  const edges = new Map();
  for (let i = 0; i < source.length; i += 3) {
    for (const [a, b] of [[source[i], source[i + 1]], [source[i + 1], source[i + 2]], [source[i + 2], source[i]]]) {
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const edge = edges.get(key) || {count: 0, a, b};
      edge.count++;
      edges.set(key, edge);
    }
  }
  const adjacency = new Map();
  for (const edge of edges.values()) if (edge.count === 1) {
    if (!adjacency.has(edge.a)) adjacency.set(edge.a, new Set());
    if (!adjacency.has(edge.b)) adjacency.set(edge.b, new Set());
    adjacency.get(edge.a).add(edge.b); adjacency.get(edge.b).add(edge.a);
  }
  const additions = [];
  const seen = new Set();
  const normalAccessor = primitive.getAttribute("NORMAL");
  for (const start of adjacency.keys()) {
    if (seen.has(start)) continue;
    const stack = [start], component = [];
    seen.add(start);
    while (stack.length) {
      const vertex = stack.pop(); component.push(vertex);
      for (const next of adjacency.get(vertex)) if (!seen.has(next)) { seen.add(next); stack.push(next); }
    }
    if (component.length < 3 || component.length > 80 || component.some(vertex => adjacency.get(vertex).size !== 2)) continue;
    const centre = component.reduce((sum, vertex) => sum.add(points[vertex]), new Vector3()).multiplyScalar(1 / component.length);
    if (centre.y < 0.97 || centre.y > 1.11 || centre.z < 0.10 || Math.abs(centre.x) < 0.055 || Math.abs(centre.x) > 0.18) continue;

    const loop = [component[0]];
    let previous = -1, current = component[0];
    while (loop.length < component.length) {
      const next = [...adjacency.get(current)].find(vertex => vertex !== previous);
      if (next === undefined || next === loop[0]) break;
      loop.push(next); previous = current; current = next;
    }
    if (loop.length !== component.length) continue;
    const averageNormal = loop.reduce((sum, vertex) => sum.add(new Vector3().fromArray(normalAccessor.getElement(vertex, []))), new Vector3()).normalize();
    const firstFace = points[loop[1]].clone().sub(points[loop[0]]).cross(points[loop[2]].clone().sub(points[loop[0]]));
    const reverse = firstFace.dot(averageNormal) < 0;
    for (let i = 1; i < loop.length - 1; i++)
      additions.push(loop[0], reverse ? loop[i + 1] : loop[i], reverse ? loop[i] : loop[i + 1]);
  }
  if (additions.length)
    indexAccessor.setArray(new source.constructor([...source, ...additions]));
}

const skin = root.listTextures().find(t => t.getName() === "Skin_BaseColor");
const {data: texels, info} = await sharp(skin.getImage()).removeAlpha().raw().toBuffer({resolveWithObject:true});
const original = Buffer.from(texels);
const skinNormal = root.listTextures().find(t => t.getName() === "Skin_Normal");
const normalFace = await sharp(skinNormal.getImage()).removeAlpha().raw().toBuffer({resolveWithObject:true});
const skinMask = new Uint8Array(info.width * info.height);
const reference = "docs/reference/bengali-male-face-target.png";
const rgb = await sharp(reference).removeAlpha().raw().toBuffer();
const lighting = await sharp(reference).greyscale().blur(48).raw().toBuffer();
const {width: rw, height: rh} = await sharp(reference).metadata();

// Corresponding landmarks in the original orthographic front view and the approved portrait.
// The rest-space camera covers 256 mm across 512 pixels with its upper edge at 1.82 m.
const landmarks = [[257,211.2,640.6,393.9],[335.8,218.7,792.9,409.4],[390,251.6,898.2,473.9],[406.9,303.6,932.6,575],[407.5,368.1,932.4,699.3],[401.1,434,918.2,825.3],[381,497.1,879.2,943.7],[346,533.8,813.1,1013.4],[308.5,553.7,744.6,1054.7],[256,561.1,647.3,1071.1],[203.3,554.7,547.6,1055.8],[165.1,535.6,473.6,1015.2],[129.3,498.8,401,944.9],[109.5,434.7,354.1,826.4],[102.7,368.6,333.6,700.4],[103.2,304.4,332.6,575.8],[122.4,252.2,372.6,473.3],[177.9,218.9,484.9,408.7],[156.5,325.1,442,613.5],[181.1,315.6,491.8,593.3],[216.6,328,565.3,618.6],[183.1,333.8,497.4,628.9],[160.7,328.6,451.3,619.9],[355.6,324.4,836.6,614.7],[331.4,314.8,787.8,594.6],[296.7,327.8,717.3,618.7],[329.3,333.3,783.4,628.3],[351.5,328.2,828,621],[125.9,294,379.7,552.1],[160.2,273.4,451.7,513.8],[223.2,278.9,576.4,529.7],[228.1,297.4,586.6,565.3],[133.9,299.9,396.3,563.3],[291.9,277.6,708.7,528.2],[354.2,271.6,829.4,513.6],[387.1,292.2,896.4,552.6],[287.1,296.1,699.1,563.6],[379.7,298.1,881.9,563.7],[257.5,315.4,643.6,595.1],[257.5,345.8,644.8,650.4],[257.8,374.2,646.1,703.3],[258,392.4,646.8,737.2],[258,406.5,647,764],[257.7,418.3,646.6,785.8],[257.5,421.6,646.3,792.5],[257.3,434.3,646.2,815.4],[217.8,418.1,570,787.1],[239.1,421.1,611.6,791.9],[222,416.2,578.3,783.1],[212.8,409.6,560.2,770.8],[230.4,405.8,595.6,762.6],[226.1,403.4,587.2,758.5],[296.6,418.7,718.9,787.5],[276,421.1,679.9,791.6],[292.8,416.7,711.6,783.4],[302,410.1,729.3,771.1],[284.7,405.9,695.5,762.6],[288.6,403.5,703.2,758.5],[190.7,467.1,525.1,879.5],[206.1,480.9,556.7,901.7],[236.9,494.2,612.2,924.9],[256.5,495.5,646.3,927.3],[276.4,494.3,681,924.5],[308.5,481.5,736.7,901.3],[324.6,467.7,766.9,878.7],[319.5,468.2,757.6,879.6],[299.8,469.5,722.7,880.7],[272.9,471,674.9,883],[257.1,471.5,646.5,884.5],[241.1,470.5,617.7,882.9],[214.7,469.1,569.6,881.4],[205.9,468.6,552.9,881.2],[196,467.6,535,880],[215.3,468.8,570.1,881.4],[241.3,470.2,618.2,883.8],[256.9,471.3,646.4,885.4],[272.8,470.8,674.9,884.2],[299,469.4,722.1,881.2],[308.6,468.9,738.6,880.4],[146.2,396,427.5,748.4],[178.1,379.5,489.9,716.2],[187.2,396.8,508.6,748.4],[208.8,403.6,551.7,760.1],[204.4,385.7,541.7,727],[200.9,369.9,534.2,697.6],[215.7,361.4,563.5,681.2],[225.6,352.4,583.2,663.8],[244.2,334.6,618.7,629.8],[270.7,334.4,669.4,629.6],[270.2,348.7,669.1,655.9],[288.4,352.4,702.3,663.9],[298.4,361.6,721.7,681.4],[313.1,369.8,750.5,697],[310,385.9,744.8,726.8],[377.2,426.4,876,805.9],[367.3,395.5,856.2,746.6],[394.6,391.4,909.3,740.3]];
const fittedLandmarks = landmarks.map(([x,y,u,v])=>{const [dx,dy]=fitFacePixel(x,y);return [x+dx,y+dy,u,v];});

// A locally affine warp aligns both eyelid rims and the mouth seam even though the
// reference is tilted. Precompute the projection once for all the UV islands.
const projection = new Float32Array(512*640*2);
const outline = [[640.6,393.9],[792.9,409.4],[898.2,473.9],[932.6,575],[932.4,699.3],[918.2,825.3],[879.2,943.7],[813.1,1013.4],[744.6,1054.7],[647.3,1071.1],[547.6,1055.8],[473.6,1015.2],[401,944.9],[354.1,826.4],[333.6,700.4],[332.6,575.8],[372.6,473.3],[484.9,408.7]];
function faceEdge(x,y) {
  let inside=false, distance=Infinity;
  for(let i=0,j=outline.length-1;i<outline.length;j=i++){
    const [ax,ay]=outline[j],[bx,by]=outline[i],dx=bx-ax,dy=by-ay;
    if((ay>y)!==(by>y) && x<ax+dx*(y-ay)/dy) inside=!inside;
    const t=clamp(((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy));
    distance=Math.min(distance,(x-ax-dx*t)**2+(y-ay-dy*t)**2);
  }
  return inside?ramp(0,55,Math.sqrt(distance)):0;
}
function project(px,py) {
  let w=0, sx=0, sy=0, tx=0, ty=0, xx=0, xy=0, yy=0, xu=0, xv=0, yu=0, yv=0;
  for(const [ax,ay,u,v] of fittedLandmarks){
    const dx=ax-px, dy=ay-py, k=1/(1+dx*dx+dy*dy)**2;
    w+=k; sx+=k*dx; sy+=k*dy; tx+=k*u; ty+=k*v;
    xx+=k*dx*dx; xy+=k*dx*dy; yy+=k*dy*dy;
    xu+=k*dx*u; xv+=k*dx*v; yu+=k*dy*u; yv+=k*dy*v;
  }
  xx-=sx*sx/w; xy-=sx*sy/w; yy-=sy*sy/w;
  xu-=sx*tx/w; xv-=sx*ty/w; yu-=sy*tx/w; yv-=sy*ty/w;
  const det=xx*yy-xy*xy;
  const a=(sx*yy-sy*xy)/det,b=(sy*xx-sx*xy)/det;
  return [(tx-a*xu-b*yu)/w,(ty-a*xv-b*yv)/w];
}
for(let y=120;y<610;y++) for(let x=65;x<450;x++) projection.set(project(x,y),(y*512+x)*2);

function paintFace(index, x, y, z) {
  const px=Math.round(256+2000*x),py=Math.round((1.82-y)*2000);
  if(px<65||px>=450||py<120||py>=610) return;
  const offset=(py*512+px)*2;
  const rx=clamp(Math.round(projection[offset]),0,rw-1), ry=clamp(Math.round(projection[offset+1]),0,rh-1);
  const sample = ry*rw+rx;
  let coverage=faceEdge(rx,ry)*ramp(0.045,0.095,z)*ramp(1.528,1.545,y)*ramp(0.083,0.065,Math.abs(x));
  // Keep the nostril openings and the lid/eyeball contact lines modelled in real depth.
  const nostril=soft(Math.abs(px-256)-23,15)*soft(py-413,11);
  const lid=soft(Math.abs(px-256)-68,26)*soft(py-325,10);
  const lips=soft(px-256,52)*soft(py-470,28);
  coverage*=1-Math.max(0.45*nostril,0.90*lid,0.10*lips);
  // Correct the broad photographic light gradient in sRGB before the engine lights the skin.
  const exposure=0.90*(160/Math.max(90,lighting[sample]))**0.65;
  for(let c=0;c<3;c++){
    const pigment=clamp(8+rgb[3*sample+c]*exposure*[1.02,1,0.98][c],0,255);
    texels[index+c]=Math.round(original[index+c]*(1-coverage)+pigment*coverage);
  }
}

function softenForehead(index,x,y,z){
  const strength=0.20*ramp(0.045,0.095,z)*ramp(1.678,1.695,y)*ramp(1.742,1.720,y)*soft(x,0.075);
  if(!strength) return;
  const flat=[128,128,255];
  for(let c=0;c<3;c++) normalFace.data[index+c]=Math.round(normalFace.data[index+c]*(1-strength)+flat[c]*strength);
}

function paintTriangles(prim, points, atlas, paint) {
  const {width:w,height:h,channels}=atlas;
  const uv=prim.getAttribute("TEXCOORD_0"), ids=prim.getIndices().getArray();
  const pixels=points.map((_,i)=>{const [u,v]=uv.getElement(i,[]); return [u*w-0.5,v*h-0.5];});
  for(let i=0;i<ids.length;i+=3){
    const a=ids[i],b=ids[i+1],c=ids[i+2], A=points[a],B=points[b],C=points[c];
    if(Math.max(A.y,B.y,C.y)<1.515) continue;
    const [[x0,y0],[x1,y1],[x2,y2]]=[pixels[a],pixels[b],pixels[c]];
    const det=(y1-y2)*(x0-x2)+(x2-x1)*(y0-y2);
    if(Math.abs(det)<1e-8) continue;
    for(let y=Math.max(0,Math.ceil(Math.min(y0,y1,y2)));y<=Math.min(h-1,Math.max(y0,y1,y2));y++){
      for(let x=Math.max(0,Math.ceil(Math.min(x0,x1,x2)));x<=Math.min(w-1,Math.max(x0,x1,x2));x++){
        const u=((y1-y2)*(x-x2)+(x2-x1)*(y-y2))/det,v=((y2-y0)*(x-x2)+(x0-x2)*(y-y2))/det,s=1-u-v;
        if(Math.min(u,v,s)>=0) paint((y*w+x)*channels,u*A.x+v*B.x+s*C.x,u*A.y+v*B.y+s*C.y,u*A.z+v*B.z+s*C.z);
      }
    }
  }
}

function rasterAtlas(prim, atlas, mask) {
  const {width:w,height:h}=atlas, uv=prim.getAttribute("TEXCOORD_0"), ids=prim.getIndices().getArray();
  const pixels=Array.from({length:uv.getCount()},(_,i)=>{const [u,v]=uv.getElement(i,[]);return [u*w-0.5,v*h-0.5];});
  for(let i=0;i<ids.length;i+=3){
    const [[x0,y0],[x1,y1],[x2,y2]]=[pixels[ids[i]],pixels[ids[i+1]],pixels[ids[i+2]]];
    const det=(y1-y2)*(x0-x2)+(x2-x1)*(y0-y2);
    if(Math.abs(det)<1e-8) continue;
    for(let y=Math.max(0,Math.ceil(Math.min(y0,y1,y2)));y<=Math.min(h-1,Math.floor(Math.max(y0,y1,y2)));y++){
      for(let x=Math.max(0,Math.ceil(Math.min(x0,x1,x2)));x<=Math.min(w-1,Math.floor(Math.max(x0,x1,x2)));x++){
        const a=((y1-y2)*(x-x2)+(x2-x1)*(y-y2))/det,b=((y2-y0)*(x-x2)+(x0-x2)*(y-y2))/det;
        if(Math.min(a,b,1-a-b)>=0) mask[y*w+x]=1;
      }
    }
  }
}

// Pad every skin UV island so mipmaps sample nearby skin instead of the atlas' black background.
function bleedAtlas(images, mask, radius=12) {
  const count=mask.length, queue=new Int32Array(count), distance=new Uint8Array(count).fill(255);
  let read=0,write=0;
  for(let i=0;i<count;i++) if(mask[i]){distance[i]=0;queue[write++]=i;}
  while(read<write){
    const from=queue[read++], d=distance[from];
    if(d>=radius) continue;
    const x=from%info.width, next=[];
    if(x) next.push(from-1); if(x+1<info.width) next.push(from+1);
    if(from>=info.width) next.push(from-info.width); if(from+info.width<count) next.push(from+info.width);
    for(const to of next){
      if(distance[to]!==255) continue;
      distance[to]=d+1;queue[write++]=to;
      for(const image of images) for(let c=0;c<image.channels;c++) image.data[to*image.channels+c]=image.data[from*image.channels+c];
    }
  }
}

// Sample a continuous patch of waves from the crown. Retain the original cutout
// alpha, strand normals and roughness so the silhouette and highlights still move in 3D.
const cap=root.listTextures().find(t=>t.getName()==="HairCap_BaseColor");
const capImage=await sharp(cap.getImage()).ensureAlpha().raw().toBuffer({resolveWithObject:true});
function hairPigment(x,y,z) {
  const u=clamp(Math.round(640+x*3300+180*(z-0.06)),220,1050);
  const v=clamp(Math.round(60+(1.82-y)*3300+z*130+18*Math.sin(x*62)),12,500);
  const i=(v*rw+u)*3;
  const luminance=0.21*rgb[i]+0.72*rgb[i+1]+0.07*rgb[i+2];
  if(luminance>92) return [24,17,14];
  const shade=clamp(9+0.72*luminance,14,78);
  const edge=0.52+0.48*ramp(1.69,1.745,y);
  return [shade*edge,shade*0.72*edge,shade*0.54*edge].map(Math.round);
}
function paintCap(index,x,y,z){
  const pigment=hairPigment(x,y,z);
  for(let c=0;c<3;c++) capImage.data[index+c]=pigment[c];
}

for(const node of root.listNodes()){
  const name=node.getName(), hair=name.startsWith("Hair") ? name : null;
  if(!hair && !bodyNodes.has(name) && !["Eyelashes","EyeShadow","EyeTearLine"].includes(name)) continue;
  const bind=node.getSkin();
  const frame=new Matrix4().fromArray(bind.listJoints()[0].getWorldMatrix())
    .multiply(new Matrix4().fromArray(bind.getInverseBindMatrices().getElement(0,[])));
  const inverse=frame.clone().invert();
  for(const prim of node.getMesh().listPrimitives()){
    const pos=prim.getAttribute("POSITION");
    const points=Array.from({length:pos.getCount()},(_,i)=>new Vector3().fromArray(pos.getElement(i,[])).applyMatrix4(frame));
    const editedPoints=points.map(point=>sculptPoint(point,name,hair));
    if(name==="Polo_TIU") capPoloTears(prim,editedPoints);
    if(prim.getMaterial().getName()==="Skin"){
      rasterAtlas(prim,info,skinMask);
      paintTriangles(prim,editedPoints,info,paintFace);
      paintTriangles(prim,editedPoints,normalFace.info,softenForehead);
    }
    if(name==="HairCap") paintTriangles(prim,points,capImage.info,paintCap);
    for(let i=0;i<points.length;i++){
      const p=points[i];
      const edited=editedPoints[i];
      if(edited.distanceToSquared(p)<1e-16) continue;
      // Transform the normal with the local slope of the analytic sculpt. The polo's
      // wrinkle smoothing is shallow enough to retain these stable authored normals.
      const slopes=["x","y","z"].map(axis=>{
        const sample=p.clone();sample[axis]+=0.0001;
        return sculptPoint(sample,name,hair).sub(sculptPoint(p,name,hair)).multiplyScalar(10000);
      });
      const normalMatrix=new Matrix3().setFromMatrix4(new Matrix4().makeBasis(...slopes)).invert().transpose();
      const normals=prim.getAttribute("NORMAL");
      normals.setElement(i,new Vector3().fromArray(normals.getElement(i,[])).applyNormalMatrix(normalMatrix).toArray());
      pos.setElement(i,edited.clone().applyMatrix4(inverse).toArray().map(v=>clamp(v,-1,1)));
    }
  }
}
bleedAtlas([{data:texels,channels:info.channels},{data:normalFace.data,channels:normalFace.info.channels}],skinMask);
skin.setImage(await sharp(texels,{raw:info}).webp({quality:94}).toBuffer());
skinNormal.setImage(await sharp(normalFace.data,{raw:normalFace.info}).webp({quality:94}).toBuffer());
for(let y=0;y<capImage.info.height;y++)for(let x=0;x<capImage.info.width;x++){
  const index=(y*capImage.info.width+x)*4+3;
  const groove=Math.sin(x*0.16+y*0.025+2.8*Math.sin(y*0.012))+0.38*Math.sin(x*0.47-y*0.08);
  if(groove>1.08) capImage.data[index]=Math.round(capImage.data[index]*0.30);
}
cap.setImage(await sharp(capImage.data,{raw:capImage.info}).webp({quality:94,alphaQuality:100}).toBuffer());
const iris=root.listTextures().find(t=>t.getName()==="Eye_BaseColor");
const eye=await sharp(iris.getImage()).removeAlpha().raw().toBuffer({resolveWithObject:true});
const originalEye=Buffer.from(eye.data);
for(let y=0;y<eye.info.height;y++) for(let x=0;x<eye.info.width;x++){
  const r=Math.hypot((x+0.5)/eye.info.width-0.5,(y+0.5)/eye.info.height-0.5);
  const mask=ramp(0.29,0.25,r);
  const scale=1-0.18*mask;
  const sx=Math.round(eye.info.width/2+(x-eye.info.width/2)*scale);
  const sy=Math.round(eye.info.height/2+(y-eye.info.height/2)*scale);
  for(let c=0;c<3;c++) eye.data[(y*eye.info.width+x)*3+c]=originalEye[(sy*eye.info.width+sx)*3+c]*(1-mask*[0.34,0.50,0.60][c]);
}
iris.setImage(await sharp(eye.data,{raw:eye.info}).webp({quality:96}).toBuffer());

// HairStrands contains 1,991 independent twelve-vertex cards. Encode one phase,
// root-to-tip flexibility and amplitude per card for controllable wind in character.js.
const strandNode=root.listNodes().find(n=>n.getName()==="HairStrands");
for(const prim of strandNode.getMesh().listPrimitives()){
  const pos=prim.getAttribute("POSITION"), indices=prim.getIndices().getArray(), count=pos.getCount();
  const parent=Int32Array.from({length:count},(_,i)=>i);
  const find=i=>parent[i]===i?i:(parent[i]=find(parent[i]));
  for(let i=0;i<indices.length;i+=3){
    const a=find(indices[i]);
    for(let j=1;j<3;j++){const b=find(indices[i+j]);if(a!==b)parent[b]=a;}
  }
  const frame=new Matrix4().fromArray(strandNode.getSkin().listJoints()[0].getWorldMatrix())
    .multiply(new Matrix4().fromArray(strandNode.getSkin().getInverseBindMatrices().getElement(0,[])));
  const inverse=frame.clone().invert();
  const point=Array.from({length:count},(_,i)=>new Vector3().fromArray(pos.getElement(i,[])).applyMatrix4(frame));
  const cards=new Map();
  for(let i=0;i<count;i++){const id=find(i);(cards.get(id)||cards.set(id,[]).get(id)).push(i);}
  const wind=new Float32Array(count*3), scalp=new Vector3(0,1.665,-0.005);
  for(const vertices of cards.values()){
    const distances=vertices.map(i=>point[i].distanceTo(scalp)), lo=Math.min(...distances), hi=Math.max(...distances);
    const centre=vertices.reduce((v,i)=>v.add(point[i]),new Vector3()).multiplyScalar(1/vertices.length);
    const phase=((Math.sin(centre.x*833+centre.y*317+centre.z*619)*43758.5)%1+1)%1;
    const amplitude=0.35+0.65*ramp(1.69,1.81,centre.y);
    vertices.forEach((index,j)=>{
      const flexible=clamp((distances[j]-lo)/Math.max(0.0001,hi-lo));
      // Separate crown-card tips by a few millimetres. The roots stay planted,
      // while alternating lift and lateral offsets break the helmet silhouette.
      const crown=ramp(1.675,1.755,centre.y);
      const bend=flexible*flexible;
      const flow=Math.sin(centre.x*58+centre.z*24)+0.35*Math.sin(centre.x*121-centre.z*37);
      const lift=0.004+0.003*Math.max(0,flow)+0.003*soft(centre.x+0.042,0.05);
      point[index].x+=bend*crown*(0.0028*flow-0.0012);
      point[index].y+=bend*crown*lift;
      point[index].z+=bend*crown*0.0024*Math.sin(centre.x*47-centre.z*31);
      pos.setElement(index,point[index].clone().applyMatrix4(inverse).toArray().map(v=>clamp(v,-1,1)));
      wind.set([phase,flexible,amplitude],index*3);
    });
  }
  prim.setAttribute("_WIND",doc.createAccessor("HairWind").setType("VEC3").setArray(wind));
}

// Encode cloth flexibility without adding bones to the production skeleton. The
// shader moves only the free hem and sleeve cuffs; the chest, collar and armholes
// remain fully controlled by the existing skin weights.
const poloNode=root.listNodes().find(n=>n.getName()==="Polo_TIU");
for(const prim of poloNode.getMesh().listPrimitives()){
  const pos=prim.getAttribute("POSITION"), count=pos.getCount();
  const frame=new Matrix4().fromArray(poloNode.getSkin().listJoints()[0].getWorldMatrix())
    .multiply(new Matrix4().fromArray(poloNode.getSkin().getInverseBindMatrices().getElement(0,[])));
  const cloth=new Float32Array(count*4);
  for(let i=0;i<count;i++){
    const point=new Vector3().fromArray(pos.getElement(i,[])).applyMatrix4(frame);
    const hem=ramp(1.015,0.855,point.y)*(1-ramp(0.26,0.32,Math.abs(point.x)));
    const sleeve=ramp(0.17,0.285,Math.abs(point.x))*ramp(1.17,1.29,point.y)*(1-ramp(1.43,1.53,point.y));
    const flexibility=Math.max(hem,0.48*sleeve);
    const phase=((Math.sin(point.x*613+point.y*277+point.z*431)*43758.5)%1+1)%1;
    cloth.set([phase,flexibility,Math.sign(point.x)||1,sleeve],i*4);
  }
  prim.setAttribute("_CLOTH",doc.createAccessor("PoloClothMotion").setType("VEC4").setArray(cloth));
}

const lashes=root.listTextures().find(t=>t.getName()==="Lash_BaseColor");
const lash=await sharp(lashes.getImage()).ensureAlpha().raw().toBuffer({resolveWithObject:true});
for(let i=3;i<lash.data.length;i+=4) lash.data[i]=Math.round(lash.data[i]*0.58);
lashes.setImage(await sharp(lash.data,{raw:lash.info}).webp({quality:94,alphaQuality:100}).toBuffer());
const strands=root.listTextures().find(t=>t.getName()==="HairStrands_BaseColor");
const strandImage=await sharp(strands.getImage()).ensureAlpha().raw().toBuffer({resolveWithObject:true});
for(let i=0;i<strandImage.data.length;i+=4){
  strandImage.data[i]=Math.min(255,10+strandImage.data[i]*2.8);
  strandImage.data[i+1]=Math.min(255,7+strandImage.data[i+1]*2.5);
  strandImage.data[i+2]=Math.min(255,5+strandImage.data[i+2]*2.2);
}
strands.setImage(await sharp(strandImage.data,{raw:strandImage.info}).webp({quality:94,alphaQuality:100}).toBuffer());
for(const material of root.listMaterials()){
  if(material.getName()==="Skin") material.setRoughnessFactor(0.74);
  if(material.getName()==="Eye") material.setRoughnessFactor(0.18);
  if(material.getName()==="EyeTearLine") material.setRoughnessFactor(0.12);
  if(material.getName()==="Mouth") material.setRoughnessFactor(0.54);
  if(material.getName()==="HairCap") material.setRoughnessFactor(0.82);
  if(material.getName()==="HairStrands") material.setRoughnessFactor(0.72);
  if(material.getName()==="Polo_TIU") material.setNormalScale(0.18).setRoughnessFactor(0.92);
}
await io.write(output,doc);
