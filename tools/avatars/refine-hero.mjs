// Apply the approved portrait's facial proportions and fine beard texture to the TIU hero.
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

// Rest-space metres. Give the upper lids a little weight and keep the lower lids on the eye.
function sculpt(p, hair) {
  const { x, y, z } = p;
  if (hair) {
    const top = ramp(1.70, 1.79, y);
    const fringe = ramp(0.08, 0.127, z) * ramp(1.695, 1.731, y);
    const sweep = soft(x + 0.022, 0.050);
    const wave = Math.sin(138*x + 57*z) * Math.cos(34*z);
    return new Vector3(x + 0.008 * top * soft(x, 0.055),
      y - top*(0.014 + 0.007*ramp(-0.04,0.06,x)) - fringe*sweep*(0.025 + 0.005*wave),
      z + fringe*(0.003 + 0.002*wave));
  }
  const front = ramp(0.065, 0.119, z) * ramp(1.51, 1.535, y);
  const lid = soft(Math.abs(x) - 0.0341, 0.022) * soft(y - 1.662, 0.010);
  const brow = soft(Math.abs(x) - 0.036, 0.025) * soft(y - 1.680, 0.009);
  const cheek = soft(Math.abs(x) - 0.049, 0.023) * soft(y - 1.629, 0.027);
  const jaw = soft(y - 1.554, 0.035) * ramp(0.018, 0.048, Math.abs(x));
  const nose = soft(x, 0.021) * soft(y - 1.617, 0.021);
  const mouth = soft(x, 0.030) * soft(y - 1.586, 0.011);
  return new Vector3(x + front * (Math.sign(x) * 0.003 * cheek - x * (0.09 * jaw + 0.08 * nose)),
    y + front * (-0.0026 * lid + brow * (x > 0 ? 0.002 : -0.001) + 0.0016 * mouth * ramp(0.01, 0.027, Math.abs(x))),
    z + front * (0.003 * cheek + 0.004 * nose + 0.003 * mouth));
}

const skin = root.listTextures().find(t => t.getName() === "Skin_BaseColor");
const {data: texels, info} = await sharp(skin.getImage()).removeAlpha().raw().toBuffer({resolveWithObject:true});
const original = Buffer.from(texels);
const reference = "docs/reference/bengali-male-face-target.png";
const grey = await sharp(reference).greyscale().raw().toBuffer();
const blurred = await sharp(reference).greyscale().blur(9).raw().toBuffer();
const {width: rw, height: rh} = await sharp(reference).metadata();

// Project only fine whisker detail. Removing broad lighting keeps the beard responsive to the game's sun.
function paintFace(index, x, y, z) {
  const front = ramp(0.050, 0.112, z) * ramp(1.515, 1.547, y);
  if (!front) return;
  const rx = clamp(Math.round(705 + 3880*x), 0, rw-1);
  const ry = clamp(Math.round(503 + (1.6585-y)*3890 + 335*x), 0, rh-1);
  const sample = ry*rw+rx;
  const beard = ramp(1.609,1.590,y) * (1-soft(x,0.031)*soft(y-1.584,0.009));
  const grain = 1 - front*beard*clamp((blurred[sample]-grey[sample])/130,0,0.47);
  for (let c=0;c<3;c++) texels[index+c]=Math.min(255,Math.round(original[index+c]*grain*(1+front*[0.13,0.065,0.025][c])));
}

function paintTriangles(prim, points) {
  const uv=prim.getAttribute("TEXCOORD_0"), ids=prim.getIndices().getArray(), w=info.width, h=info.height;
  const pixels=points.map((_,i)=>{const [u,v]=uv.getElement(i,[]); return [u*w-0.5,v*h-0.5];});
  for(let i=0;i<ids.length;i+=3){
    const a=ids[i],b=ids[i+1],c=ids[i+2], A=points[a],B=points[b],C=points[c];
    if(Math.max(A.y,B.y,C.y)<1.515 || Math.max(A.z,B.z,C.z)<0.050) continue;
    const [[x0,y0],[x1,y1],[x2,y2]]=[pixels[a],pixels[b],pixels[c]];
    const det=(y1-y2)*(x0-x2)+(x2-x1)*(y0-y2);
    if(Math.abs(det)<1e-8) continue;
    for(let y=Math.max(0,Math.ceil(Math.min(y0,y1,y2)));y<=Math.min(h-1,Math.max(y0,y1,y2));y++){
      for(let x=Math.max(0,Math.ceil(Math.min(x0,x1,x2)));x<=Math.min(w-1,Math.max(x0,x1,x2));x++){
        const u=((y1-y2)*(x-x2)+(x2-x1)*(y-y2))/det,v=((y2-y0)*(x-x2)+(x0-x2)*(y-y2))/det,s=1-u-v;
        if(Math.min(u,v,s)>=0) paintFace((y*w+x)*3,u*A.x+v*B.x+s*C.x,u*A.y+v*B.y+s*C.y,u*A.z+v*B.z+s*C.z);
      }
    }
  }
}

for(const node of root.listNodes()){
  const name=node.getName(), hair=name.startsWith("Hair");
  if(!hair && !["Body","Eyelashes","EyeShadow","EyeTearLine"].includes(name)) continue;
  const bind=node.getSkin();
  const frame=new Matrix4().fromArray(bind.listJoints()[0].getWorldMatrix())
    .multiply(new Matrix4().fromArray(bind.getInverseBindMatrices().getElement(0,[])));
  const inverse=frame.clone().invert();
  for(const prim of node.getMesh().listPrimitives()){
    const pos=prim.getAttribute("POSITION");
    const points=Array.from({length:pos.getCount()},(_,i)=>new Vector3().fromArray(pos.getElement(i,[])).applyMatrix4(frame));
    if(prim.getMaterial().getName()==="Skin") paintTriangles(prim,points);
    for(let i=0;i<points.length;i++){
      const p=points[i];
      if(p.y<1.51) continue;
      const edited=sculpt(p,hair);
      if(edited.distanceToSquared(p)<1e-16) continue;
      // Transform the normal with the local slope of the sculpt, including the swept hairline.
      const slopes=["x","y","z"].map(axis=>{
        const sample=p.clone();sample[axis]+=0.0001;
        return sculpt(sample,hair).sub(edited).multiplyScalar(10000);
      });
      const normalMatrix=new Matrix3().setFromMatrix4(new Matrix4().makeBasis(...slopes)).invert().transpose();
      const normals=prim.getAttribute("NORMAL");
      normals.setElement(i,new Vector3().fromArray(normals.getElement(i,[])).applyNormalMatrix(normalMatrix).toArray());
      pos.setElement(i,edited.applyMatrix4(inverse).toArray().map(v=>clamp(v,-1,1)));
    }
  }
}
skin.setImage(await sharp(texels,{raw:info}).webp({quality:94}).toBuffer());
const iris=root.listTextures().find(t=>t.getName()==="Eye_BaseColor");
const eye=await sharp(iris.getImage()).removeAlpha().raw().toBuffer({resolveWithObject:true});
for(let y=0;y<eye.info.height;y++) for(let x=0;x<eye.info.width;x++){
  const r=Math.hypot((x+0.5)/eye.info.width-0.5,(y+0.5)/eye.info.height-0.5);
  const mask=ramp(0.227,0.201,r);
  for(let c=0;c<3;c++) eye.data[(y*eye.info.width+x)*3+c]*=1-mask*[0.26,0.32,0.29][c];
}
iris.setImage(await sharp(eye.data,{raw:eye.info}).webp({quality:96}).toBuffer());
await io.write(output,doc);
