// One authored street set, placed from tiu-street.json in the mapped TIU frame.
// Dimensions are estimates from the video; the evidence ledger records the gaps.
import * as THREE from "three";
import { Batch } from "/geom.js";
import { picture } from "/pbr.js";
import { addParkedBike, makeBikeMaterials } from "/parkedbike.js";

export function buildTIUStreet({ scene, data, mid, phi, materials: M, deferBox, deferCylinder }) {
  const group = new THREE.Group();
  group.name = "TIU video street";
  group.position.set(mid[0], 0, mid[1]);
  group.rotation.y = phi;
  group.userData.staticGroup = true;
  scene.add(group);
  const B = new Batch(group);
  const bikeMats = makeBikeMaterials();
  const flat = (color, roughness = 0.8) => new THREE.MeshStandardMaterial({ color, roughness });
  const tin = flat("#777b70"), green = flat("#395d43"), wood = flat("#6e5940");
  const dark = flat("#202829"), red = flat("#7d2331"), yellow = flat("#d3ad41");
  const orange = flat("#c4551e"); // one new material; everything else reuses the set
  const blue = flat("#365e78"), bottle = flat("#779ca1", 0.28), white = M.railWhite;
  const worldPoint = (x, z) => [mid[0] + x * Math.cos(phi) + z * Math.sin(phi), mid[1] - x * Math.sin(phi) + z * Math.cos(phi)];
  const boxCollider = (a, b, y0, y1, c, d) => {
    const [x, z] = worldPoint((a + b) / 2, (c + d) / 2);
    deferBox(b - a, y1 - y0, d - c, x, (y0 + y1) / 2, z, phi);
  };
  const photoMats = {};
  // Non-tiled photo crops share one 1024 px atlas (one material); tiled ones keep their own repeat-wrapped texture.
  const PHOTO_RECTS = {
    "/textures/tiu/haldia-face.jpg": [0, 0, 256, 384],
    "/textures/tiu/atm-front.jpg": [260, 0, 192, 497],
    "/textures/tiu/utility-gate.jpg": [0, 520, 768, 184],
    "/textures/tiu/shed-front.jpg": [0, 716, 640, 270],
  };
  function photo(path) {
    if (!photoMats.__atlas) {
      const tex = new THREE.TextureLoader().load("/textures/tiu/street-photos.jpg");
      tex.colorSpace = THREE.SRGBColorSpace;
      photoMats.__atlas = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
    }
    const [x, y, w, h] = PHOTO_RECTS[path], e = 0.5 / 1024;
    const u0 = x / 1024 + e, u1 = (x + w) / 1024 - e, v0 = 1 - (y + h) / 1024 + e, v1 = 1 - y / 1024 - e;
    return { mat: photoMats.__atlas, uv: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] };
  }
  const signEntries = data.items.filter((item) => ["atm", "board", "office", "tower"].includes(item.kind));
  const atlas = picture(1024, 128 * signEntries.length, (ctx) => {
    signEntries.forEach((item, index) => {
      const y = index * 128;
      ctx.fillStyle = item.kind === "atm" ? "#b02a2c" : "#33345e";
      ctx.fillRect(0, y, 1024, 128);
      ctx.textAlign = "center";
      ctx.fillStyle = "#fff6c9";
      ctx.font = "bold 48px Arial";
      ctx.fillText(item.kind === "atm" ? "PUNJAB NATIONAL BANK · ATM" : item.text, 512, y + 58);
      ctx.font = "24px Arial";
      ctx.fillText(item.kind === "atm" ? "24 HOURS" : item.kind === "office" || item.kind === "tower" ? "" : "MEGACITY", 512, y + 100);
    });
  });
  const signs = new THREE.MeshStandardMaterial({ map: atlas, roughness: 0.8 });
  function sign(item, x0, x1, y0, y1, z) {
    const slot = signEntries.indexOf(item), v1 = 1 - slot / signEntries.length, v0 = v1 - 1 / signEntries.length;
    B.quad(signs, [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], [[0, v0], [1, v0], [1, v1], [0, v1]], [0, 0, 1]);
  }
  function runs(item) {
    let start = item.x0;
    const result = [];
    for (const [a, b] of item.gaps || []) { result.push([start, a]); start = b; }
    result.push([start, item.x1]);
    return result.filter(([a, b]) => b > a);
  }
  for (const item of data.items) {
    if (item.status === "unverified") continue;
    if (item.kind === "boundary") {
      const { z, height: h } = item;
      for (const [a,b] of runs(item)) {
        B.box(M.concrete,a,b,0,h,z-0.16,z+0.16);
        B.box(tin,a,b,h,h+0.16,z-0.24,z+0.24);
        for (let x=a;x<b;x+=4.8) {
          B.box(M.concrete,x,Math.min(x+0.3,b),0,h+0.3,z-0.24,z+0.24);
          if (item.bluePanels) B.box(blue,x+0.4,Math.min(x+3.8,b),0.4,h-0.25,z+0.17,z+0.19);
        }
        boxCollider(a,b,0,h,z-0.2,z+0.2);
      }
    } else if (item.kind === "west-shops") {
      // The western junction has separate low shops and tarps behind the white rail (new PDF refs 1-3).
      const { x0:a, x1:b, z0:c, z1:d } = item;
      for (let x=a+0.5,k=0; x<b-1; x+=9.5,k++) {
        const end=Math.min(x+7.8,b-0.4), awning=k%3===0?blue:k%3===1?tin:green;
        B.box(M.concrete,x,end,0,3.05,c,d);
        B.box(tin,x-0.25,end+0.25,3.05,3.35,c-0.3,d+0.5);
        B.box(dark,x+0.3,end-0.3,0.5,2.4,d+0.02,d+0.08);
        B.box(k%2?yellow:blue,x+0.25,end-0.25,2.45,2.95,d+0.09,d+0.13);
        B.box(awning,x-0.3,end+0.3,2.35,2.5,d+0.1,d+1.3);
        for (let q=0;q<4;q++) B.box(q%2?yellow:red,x+0.5+q*0.55,x+0.85+q*0.55,0.45,1.1+q%2*0.3,d+0.1,d+0.42);
        boxCollider(x,end,0,3.35,c,d);
      }
    } else if (item.kind === "west-fence") {
      // White rail and blue posts replace the solid boundary west of the existing shed (refs 4-7).
      for (const [a,b] of runs(item)) {
        B.box(M.concrete,a,b,0,0.5,item.z-0.2,item.z+0.2);
        for (const y of [0.68,1.45,2.12]) B.box(white,a,b,y,y+0.08,item.z-0.05,item.z+0.05);
        for (let x=a; x<b; x+=0.24) B.box(white,x,Math.min(x+0.035,b),0.5,2.2,item.z-0.035,item.z+0.035);
        for (let x=a; x<b; x+=4.8) B.box(blue,x,Math.min(x+0.28,b),0,2.4,item.z-0.18,item.z+0.18);
        boxCollider(a,b,0,2.2,item.z-0.2,item.z+0.2);
      }
    } else if (item.kind === "west-guard") {
      const { x0:a,x1:b,z0:c,z1:d,height:h } = item;
      B.box(blue,a,b,0,h,c,d);
      B.box(tin,a-0.2,b+0.2,h,h+0.22,c-0.2,d+0.35);
      B.box(dark,a+0.6,b-0.6,1.1,2.5,d+0.02,d+0.08);
      for (let x=a+2;x<b-1;x+=2.6) B.box(white,x,x+0.08,1.1,2.5,d+0.08,d+0.12);
      boxCollider(a,b,0,h,c,d);
    } else if (item.kind === "utility" || item.kind === "office") {
      const { x0:a,x1:b,z0:c,z1:d,height:h } = item, office=item.kind==="office";
      B.box(M.concrete,a,b,0,h,c,d);
      B.box(tin,a-0.3,b+0.3,h,h+0.45,c-0.3,d+0.5);
      if (office) {
        // The blue glass and broad projecting bands are visible; rear elevations remain plain.
        // Photo mode (Street View, Jan 2026): glazed ribbon above the entrance, blue corrugated cladding above it.
        const gTop = item.texture ? 8 : h - 1.2;
        B.box(M.glass,a+0.3,b-0.3,4.2,gTop,d+0.01,d+0.08);
        for(let x=a+0.5;x<b-0.3;x+=1.2) B.box(blue,x,x+0.055,4.2,gTop,d+0.08,d+0.12);
        for(let y=4.2;y<gTop-0.2;y+=3.2) B.box(M.aluminium,a,b,y,y+0.09,d+0.1,d+0.14);
        if (item.texture) {
          if (!photoMats[item.texture]) {
            const tex = new THREE.TextureLoader().load(item.texture);
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
            photoMats[item.texture] = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 });
          }
          const ur = (b - a - 0.6) / 4, vr = (h - 1.2 - 8) / 3;
          B.quad(photoMats[item.texture], [[a + 0.3, 8, d + 0.03], [b - 0.3, 8, d + 0.03], [b - 0.3, h - 1.2, d + 0.03], [a + 0.3, h - 1.2, d + 0.03]], [[0, 0], [ur, 0], [ur, vr], [0, vr]], [0, 0, 1]);
        }
        for(const y of [3.4,8,h-1.2]) B.box(tin,a-0.5,b+0.5,y,y+0.45,d,d+1.8);
        B.box(dark,a+0.7,b-0.7,0.5,3.4,d+0.02,d+0.08);
        for(let x=a+1;x<b;x+=4) B.box(M.concrete,x,x+0.35,0,3.4,d+0.1,d+0.7);
        sign(item,a+5,b-5,3.9,5.2,d+1.85);
        B.box(M.aluminium,a,b,h-1.2,h+0.4,d+0.1,d+0.4);
      } else if (item.texture) {
        // Guard cabin (Street View, Jan 2026): grey pebble-dash render, one long window on the right, sliding gate beside it.
        if (!photoMats[item.texture]) {
          const tex = new THREE.TextureLoader().load(item.texture);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
          photoMats[item.texture] = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 });
        }
        const w = b - a, ur = w / 1.5, vr = h / 1.2;
        B.quad(photoMats[item.texture], [[a, 0, d + 0.02], [b, 0, d + 0.02], [b, h, d + 0.02], [a, h, d + 0.02]], [[0, 0], [ur, 0], [ur, vr], [0, vr]], [0, 0, 1]);
        const wx0 = a + w * 0.35, wx1 = a + w * 0.95;
        B.box(dark, wx0, wx1, 1.2, 2.2, d + 0.03, d + 0.07);
        for (let x = wx0; x <= wx1 + 0.01; x += (wx1 - wx0) / 6) B.box(M.aluminium, x - 0.03, x + 0.03, 1.2, 2.2, d + 0.07, d + 0.1);
        B.box(M.aluminium, wx0 - 0.04, wx1 + 0.04, 1.14, 1.2, d + 0.03, d + 0.14);
      } else {
        const gw=Math.min(8,(b-a)*0.5), g0=a+(b-a)*0.24, g1=g0+gw;
        const gt = item.gateTexture, q0 = g0 - 3.5, q1 = g1 + 3.5, gTop = gt ? h - 3.57 : Math.min(h - 1.6, 3);
        for(let x=a+0.5;x<b-1;x+=4.5) {
          B.box(dark,x,Math.min(x+3.7,b-0.3),h-1.5,h-0.5,d+0.01,d+0.05);
          if ((x-0.3<g0||x>g1) && !(gt && x > q0 - 0.3 && x - 0.3 < q1)) B.box(M.concrete,x-0.3,x,0,h+0.3,d,d+0.4); // no pilaster across the gate
        }
        // PDF refs 9 and 10: a single blue gate about a quarter of the way along, plain concrete either side.
        B.box(blue,g0,g1,0,gTop,d+0.1,d+0.16);
        if (!gt) for(let x=g0;x<g1;x+=0.45) B.box(M.steelBlue,x,x+0.035,0,gTop,d+0.16,d+0.19);
        if (gt) {
          // Face-on Street View crop (Jan 2026): canopy, five blue gate panels and the grey wall either side, 15 m x 3.57 m.
          const ph = photo(gt);
        B.quad(ph.mat, [[q0, h - 3.57, d + 0.2], [q1, h - 3.57, d + 0.2], [q1, h, d + 0.2], [q0, h, d + 0.2]], ph.uv, [0, 0, 1]);
        }
      }
      boxCollider(a,b,0,h,c,d);
    } else if (item.kind === "utility-frame") {
      // Square steel lattice tower with a cross-arm near the top (PDF refs 8-10): four legs, rings every 1.4 m, one diagonal per bay on each face.
      const {x,z,height:h,width:w}=item, q=w/2, bay=1.4;
      for(const sx of [-q,q]) for(const sz of [-q,q]) B.box(dark,x+sx-0.06,x+sx+0.06,0,h,z+sz-0.06,z+sz+0.06);
      for(let y=0,k=0;y<h-bay+0.01;y+=bay,k++) {
        const y1=y+bay, up=k%2===0;
        for(const sz of [-q,q]) {
          B.box(dark,x-q,x+q,y1-0.03,y1+0.03,z+sz-0.03,z+sz+0.03);
          B.box(dark,x+sz-0.03,x+sz+0.03,y1-0.03,y1+0.03,z-q,z+q);
          const [xa,xb]=up?[-q,q]:[q,-q];
          const quad=(pts)=>{B.quad(dark,pts,[[0,0],[1,0],[1,1],[0,1]]);B.quad(dark,[...pts].reverse(),[[0,0],[1,0],[1,1],[0,1]]);};
          quad([[x+xa,y,z+sz],[x+xa+0.07,y,z+sz],[x+xb+0.07,y1,z+sz],[x+xb,y1,z+sz]]);
          quad([[x+sz,y,z+xa],[x+sz,y,z+xa+0.07],[x+sz,y1,z+xb+0.07],[x+sz,y1,z+xb]]);
        }
      }
      B.box(dark,x-q-0.9,x+q+0.9,h-0.5,h-0.38,z-0.05,z+0.05);
      for(const dx of [-q-0.75,-q,q,q+0.75]) B.cyl(dark,x+dx,z,0.08,h-0.38,h-0.05,6);
      const [wx,wz]=worldPoint(x,z); deferCylinder(h/2,q*1.2,wx,h/2,wz);
    } else if (item.kind === "tower") {
      // Slab tower: near face (+z) read from Street View (paired blue strips, grey vent blocks, board);
      // side faces carry a plain strip rhythm and the rear is blank (not observed).
      const { x0:a, x1:b, z0:c, z1:d, height:h } = item, floors = Math.round(h / 4), fh = h / floors, bays = 6, bw = (b - a) / bays;
      B.box(M.concrete, a, b, 0, h, c, d);
      if (item.texture) {
        // Rectified crop of the owner's Street View screenshot (wires/watermark painted out); one shared material.
        const ph = photo(item.texture);
        B.quad(ph.mat, [[a, 0, d + 0.02], [b, 0, d + 0.02], [b, h, d + 0.02], [a, h, d + 0.02]], ph.uv, [0, 0, 1]);
      }
      for (let f = 1; f < floors; f++) {
        const y = f * fh;
        if (!item.texture) B.box(tin, a, b, y - 0.1, y + 0.1, c, d + 0.1);
        for (let k = 0; k < bays && !item.texture; k++) {
          const x = a + k * bw;
          B.box(blue, x + bw * 0.14, x + bw * 0.14 + 1, y + 0.7, y + fh * 0.8, d + 0.01, d + 0.05);
          B.box(blue, x + bw * 0.14 + 1.25, x + bw * 0.14 + 2.25, y + 0.7, y + fh * 0.8, d + 0.01, d + 0.05);
          if (k % 2) B.box(tin, x + bw * 0.14 + 2.8, x + bw * 0.14 + 4, y + 0.5, y + fh * 0.5, d + 0.01, d + 0.06);
        }
        for (let zz = c + 2; zz < d - 1.5; zz += 3.6) for (const sx of [a, b]) {
          const o = sx === a ? -0.05 : 0.01;
          B.box(blue, sx + o, sx + o + 0.04, y + 0.9, y + fh * 0.75, zz, zz + 0.9);
        }
      }
      const rx0 = a + (b - a) * 0.3, rx1 = b - (b - a) * 0.3;
      B.box(M.concrete, rx0, rx1, h, h + 3.4, c + 3, d - 3);
      B.cyl(M.aluminium, (rx0 + rx1) / 2, (c + d) / 2, 0.12, h + 3.4, h + 9, 6);
      sign(item, a + 1.5, a + 9.5, h - 7, h - 5.2, d + 0.12);
      boxCollider(a, b, 0, h, c, d);
    } else if (item.kind === "shed") {
      // Blue steel shed at the west end of the wall (Street View, Jan 2026): mesh front between blue columns, low gable.
      const { x0:a, x1:b, z0:c, z1:d, height:h } = item;
      B.box(blue, a, b, 0, h, c, d);
      const ph = photo(item.texture);
        B.quad(ph.mat, [[a, 0.8, d + 0.02], [b, 0.8, d + 0.02], [b, h, d + 0.02], [a, h, d + 0.02]], ph.uv, [0, 0, 1]);
      B.box(dark, a, b, 0, 0.8, d - 0.2, d + 0.02);
      const rid = (a + b) / 2, rh = h + 1;
      B.quad(tin, [[a - 0.3, h, d + 0.4], [rid, rh, d + 0.4], [rid, rh, c - 0.4], [a - 0.3, h, c - 0.4]], ph.uv, [-0.3, 1, 0]);
      B.quad(tin, [[rid, rh, d + 0.4], [b + 0.3, h, d + 0.4], [b + 0.3, h, c - 0.4], [rid, rh, c - 0.4]], ph.uv, [0.3, 1, 0]);
      B.tri(blue, [[a, h, d], [b, h, d], [rid, rh, d]], [[0, 0], [1, 0], [0.5, 1]], [0, 0, 1]);
      boxCollider(a, b, 0, h, c, d);
    } else if (item.kind === "compound-gate") {
      // Reference frame (Jan 2026): low dark posts, two black bar leaves about 1.8 m tall swung ~45 degrees inwards (towards -z).
      const { x, z, width: w } = item, x0 = x - w / 2, x1 = x + w / 2;
      for (const px of [x0, x1]) {
        B.box(M.concrete, px - 0.22, px + 0.22, 0, 1.9, z - 0.22, z + 0.22);
        B.box(dark, px - 0.27, px + 0.27, 1.9, 1.98, z - 0.27, z + 0.27);
        boxCollider(px - 0.22, px + 0.22, 0, 1.9, z - 0.22, z + 0.22);
        const sx = px === x0 ? 1 : -1, hx = px + sx * 0.25, hz = z - 0.2, L = 3, k = Math.SQRT1_2;
        for (let t = 0; t <= L; t += 0.1) {
          const cx = hx + sx * k * t, cz = hz - k * t;
          B.box(dark, cx - 0.06, cx + 0.06, 0.25, 0.4, cz - 0.06, cz + 0.06);
          B.box(dark, cx - 0.06, cx + 0.06, 1.7, 1.85, cz - 0.06, cz + 0.06);
        }
        for (let t = 0.1; t < L; t += 0.2) {
          const cx = hx + sx * k * t, cz = hz - k * t;
          B.box(dark, cx - 0.02, cx + 0.02, 0.4, 1.7, cz - 0.02, cz + 0.02);
        }
      }
    } else if (item.kind === "kerb-paint") {
      // A thin facing on the existing median; keep its openings and collision geometry.
      for(const [a,b] of runs(item)) for(let x=a,k=0;x<b;x+=1.2,k++) {
        for(const z of item.edges) B.box(k%2?white:blue,x,Math.min(x+1.2,b),0.015,0.275,z-0.015,z+0.015);
      }
    } else if (item.kind === "atm") {
      const { x, z, width: w, depth: d, height: h } = item;
      B.box(yellow, x - w / 2, x + w / 2, 0, h, z - d, z - 0.3); // red/yellow PNB kiosk (new reference frame)
      if (!item.texture) { // portrait flex leaning on the kiosk (not drawn once the photo front is used: the photo shows the real kiosk)
        B.box(white, x - w / 2 - 0.25, x - w / 2 + 0.85, 0.3, 2.4, z - 0.1, z - 0.05); // portrait flex leaning on the kiosk
        B.box(dark, x - w / 2 + 0.05, x - w / 2 + 0.55, 1.2, 1.9, z - 0.05, z - 0.04);
        B.box(green, x - w / 2 - 0.25, x - w / 2 + 0.85, 0.3, 0.8, z - 0.05, z - 0.04);
      }
      B.box(dark, x - w * 0.34, x + w * 0.34, 0.15, 2.45, z - 0.29, z - 0.24);
      B.box(item.texture ? dark : green, x - w * 0.31, x + w * 0.31, 0.2, 2.35, z - 0.23, z - 0.2);
      B.box(M.aluminium, x - 0.035, x + 0.035, 0.2, 2.4, z - 0.2, z - 0.16);
      B.box(tin, x - w / 2 - 0.1, x + w / 2 + 0.1, h, h + 0.16, z - d - 0.1, z + 0.35);
      if (item.texture) {
        // Street View crop (Jan 2026) of the kiosk's right 0.95 m: board lettering, door and ATM panel. The political banner
        // covering the left part is not reproduced; that part keeps the generic sign.
        const px0 = x + w / 2 - 0.95, slot = signEntries.indexOf(item), v1 = 1 - slot / signEntries.length, v0 = v1 - 1 / signEntries.length, fr = (px0 - (x - w / 2)) / w;
        B.quad(signs, [[x - w / 2, 2.5, z + 0.02], [px0, 2.5, z + 0.02], [px0, h, z + 0.02], [x - w / 2, h, z + 0.02]], [[0, v0], [fr, v0], [fr, v1], [0, v1]], [0, 0, 1]);
        const ph = photo(item.texture);
        B.quad(ph.mat, [[px0, h - 2.47, z + 0.03], [x + w / 2, h - 2.47, z + 0.03], [x + w / 2, h, z + 0.03], [px0, h, z + 0.03]], ph.uv, [0, 0, 1]);
      } else sign(item, x - w / 2, x + w / 2, 2.5, h, z + 0.02);
      boxCollider(x - w / 2, x + w / 2, 0, h, z - d, z - 0.2);
    } else if (item.kind === "fence") {
      for (const [a, b] of runs(item)) {
        B.box(M.concrete, a, b, 0, 0.65, item.z - 0.17, item.z + 0.17);
        for (const y of [0.8, 2]) B.box(M.steelBlue, a, b, y, y + 0.04, item.z - 0.03, item.z + 0.03);
        for (let x = a; x < b; x += 0.2) B.box(M.steelBlue, x, x + 0.018, 0.65, 2.1, item.z - 0.01, item.z + 0.01);
        for (let x = a; x <= b; x += 4.5) B.box(M.brickTile, x - 0.2, x + 0.2, 0, 2.3, item.z - 0.25, item.z + 0.25);
        boxCollider(a, b, 0, 2.1, item.z - 0.17, item.z + 0.17);
        if (item.portraits) for (let x = Math.max(a, 66) + 1; x < b - 1.5; x += 2.3) {
          // Grey-and-white portrait boards leaning on the kerb side of the grille (57 s).
          B.box(white, x, x + 1.7, 0.55, 1.75, item.z + 0.2, item.z + 0.24);
          B.box(dark, x + 0.5, x + 1.2, 0.85, 1.6, item.z + 0.24, item.z + 0.255);
        }
      }
    } else if (item.kind === "hoardwall") {
      const { x0, x1, z, height: h } = item;
      B.box(blue, x0, x1, 0, h, z - 0.06, z + 0.06);
      for (let x = x0; x < x1; x += 0.45) B.box(dark, x, x + 0.05, 0, h, z + 0.06, z + 0.09);
      boxCollider(x0, x1, 0, h, z - 0.06, z + 0.09);
    } else if (item.kind === "gate") {
      // Half-open side gate, with a clear driveway on its west/left half as seen at 50 s.
      const a = item.x, b = item.x + item.width / 2 - 0.25, z = item.z;
      B.box(M.steelBlue, a, b, 0.75, 1.35, z - 0.025, z + 0.025);
      for (const y of [0.15, 0.7, 1.4, 2.25]) B.box(M.steelBlue, a, b, y, y + 0.05, z - 0.04, z + 0.04);
      for (let x = a; x < b; x += 0.18) B.box(M.steelBlue, x, x + 0.025, 0.15, 2.3, z - 0.02, z + 0.02);
      boxCollider(a, b, 0, 2.3, z - 0.04, z + 0.04);
    } else if (item.kind === "stall") {
      const { x, z, width: w, depth: d } = item, a = x - w / 2, b = x + w / 2;
      B.box(green, a, b, 0, 2.45, z - d, z - d + 0.1);
      B.box(wood, a, a + 0.08, 0, 2.5, z - d, z);
      B.box(wood, b - 0.08, b, 0, 2.5, z - d, z);
      for (const px of [a, b]) B.cyl(wood, px, z, 0.055, 0, 2.3, 6);
      const roof = item.roof === "green" ? green : tin;
      B.quad(roof, [[a - 0.25, 2.28, z + 0.6], [b + 0.25, 2.28, z + 0.6], [b + 0.25, 2.75, z - d - 0.2], [a - 0.25, 2.75, z - d - 0.2]], [[0, 0], [w, 0], [w, d], [0, d]], [0, 1, 0]);
      for (let px = a; px < b; px += 0.32) B.box(roof, px, px + 0.04, 2.28, 2.33, z - 0.2, z + 0.6);
      for (let k = 0, px = a - 0.1; px < b + 0.1; px += 0.42, k++) B.box(green, px, px + 0.2, 2.28 - 0.22 - (k % 3) * 0.14, 2.3, z + 0.52, z + 0.62); // vines hanging off the roof edge
      B.box(red, a + 0.15, b - 1.05, 0, 0.86, z - 0.55, z + 0.05);
      B.box(white, a + 0.12, b - 1, 0.86, 0.93, z - 0.6, z + 0.1);
      for (const y of [1.1, 1.65]) B.box(wood, a + 0.2, b - 0.2, y, y + 0.06, z - d + 0.2, z - d + 0.7);
      for (let k = 0; k < 12; k++) {
        const px = a + 0.35 + (k % 6) * 0.5, py = 1.16 + Math.floor(k / 6) * 0.55;
        if (item.goods === "bottles") B.cyl(bottle, px, z - d + 0.45, 0.065, py, py + 0.3, 6);
        else B.box(k % 2 ? yellow : red, px, px + 0.18, py, py + 0.22, z - d + 0.3, z - d + 0.55);
      }
      if (item.goods === "fruit") for (const dx of [-0.5, 0.4]) for (let k = 0; k < 6; k++) {
        B.cyl(yellow, x + dx + (k % 2) * 0.1, z + 0.05, 0.1, 1.1 + k * 0.12, 1.25 + k * 0.12, 6);
      }
      boxCollider(a, b, 0, 2.45, z - d, z - d + 0.1);
      boxCollider(a, b - 1, 0, 0.93, z - 0.55, z + 0.1);
      for (const px of [a, b]) {
        const [wx, wz] = worldPoint(px, z);
        deferCylinder(1.15, 0.065, wx, 1.15, wz);
      }
    } else if (item.kind === "railing" || item.kind === "median") {
      const median = item.kind === "median", material = median ? M.railGreen : white, z = item.z;
      for (const [a, b] of runs(item)) {
        B.box(M.concrete, a, b, 0, median ? 0.3 : 0.13, z - (median ? 0.8 : 0.15), z + (median ? 0.8 : 0.15));
        for (let x = a; x < b; x += 1.2) B.box((Math.round((x - a) / 1.2) % 2) ? blue : white, x, Math.min(x + 1.2, b), 0.02, median ? 0.29 : 0.12, z + (median ? 0.79 : 0.14), z + (median ? 0.81 : 0.16));
        for (const y of [0.45, 0.8, 1.15]) B.box(material, a, b, y, y + 0.04, z - 0.025, z + 0.025);
        for (let x = a; x < b; x += median ? 1.6 : 0.35) B.box(material, x - 0.025, x + 0.025, 0.15, 1.2, z - 0.025, z + 0.025);
        boxCollider(a, b, 0, 1.2, z - 0.06, z + 0.06);
        if (item.frames) {
          const colours = [green, yellow, blue, red];
          for (let x = a + 1.1, k = 0; x < b - 0.6; x += 1.9, k++) {
            const c = colours[k % 4], s = 0.5, y0 = 0.55 + (k % 2) * 0.12;
            B.box(c, x, x + s, y0, y0 + 0.035, z + 0.04, z + 0.07);
            B.box(c, x, x + s, y0 + s - 0.035, y0 + s, z + 0.04, z + 0.07);
            B.box(c, x, x + 0.035, y0, y0 + s, z + 0.04, z + 0.07);
            B.box(c, x + s - 0.035, x + s, y0, y0 + s, z + 0.04, z + 0.07);
          }
        }
      }
    } else if (item.kind === "board") {
      sign(item, item.x - 0.65, item.x + 0.65, item.y, item.y + 1.5, item.z + 0.1);
    } else if (item.kind === "barricade") {
      for (const dx of [-1.1, 1.1]) B.box(blue, item.x + dx - 0.04, item.x + dx + 0.04, 0, 1.15, item.z - 0.1, item.z + 0.1);
      B.box(white, item.x - 1.1, item.x + 1.1, 0.8, 1.1, item.z - 0.04, item.z + 0.04);
      boxCollider(item.x - 1.1, item.x + 1.1, 0, 1.15, item.z - 0.1, item.z + 0.1);
    } else if (item.kind === "banner") {
      // Hoarding hung on the boundary: coloured field, darker header and footer, a lighter panel for the portrait.
      const w = item.width || 1.9, h = item.height || 3.2, y = item.y ?? 0.45, z = item.z ?? 6.72, base = item.color === "blue" ? blue : orange;
      B.box(base, item.x - w / 2, item.x + w / 2, y, y + h, z - 0.03, z + 0.03);
      B.box(item.color === "blue" ? dark : red, item.x - w / 2, item.x + w / 2, y + h - 0.5, y + h, z + 0.03, z + 0.045);
      B.box(item.color === "blue" ? dark : red, item.x - w / 2, item.x + w / 2, y, y + 0.35, z + 0.03, z + 0.045);
      B.box(M.plasterCream, item.x - 0.42, item.x + 0.42, y + h * 0.36, y + h * 0.36 + 1.1, z + 0.03, z + 0.05);
      for (const px of [item.x - w / 2, item.x + w / 2]) B.box(wood, px - 0.025, px + 0.025, 0, y + h + 0.1, z - 0.05, z);
    } else if (item.kind === "pole") {
      const { x, z, height: h } = item, mat = item.color === "orange" ? yellow : M.aluminium;
      B.cyl(mat, x, z, 0.09, 0, h, 8);
      if (item.doubleLamp) {
        B.box(M.aluminium,x-0.85,x+0.85,h-0.55,h-0.48,z-0.035,z+0.035);
        for(const dx of [-0.85,0.85]) {
          B.cyl(M.aluminium,x+dx,z,0.035,h-0.55,h,6);
          B.box(white,x+dx-0.13,x+dx+0.13,h,h+0.22,z-0.13,z+0.13);
          B.box(tin,x+dx-0.17,x+dx+0.17,h+0.22,h+0.3,z-0.17,z+0.17);
        }
      }
      if (item.signal) {
        B.box(dark, x - 0.16, x + 0.16, h - 1.15, h - 0.2, z + 0.08, z + 0.34);
        [[red, 0.95], [yellow, 0.68], [green, 0.41]].forEach(([m, d]) => B.box(m, x - 0.08, x + 0.08, h - d - 0.06, h - d + 0.06, z + 0.34, z + 0.37));
      }
      if (item.stickers) for (let k = 0; k < 6; k++) B.box(k % 2 ? green : white, x - 0.085, x + 0.085, 1.4 + k * 0.42, 1.75 + k * 0.42, z + 0.085, z + 0.1);
      const [wx, wz] = worldPoint(x, z);
      deferCylinder(h / 2, 0.1, wx, h / 2, wz);
    } else if (item.kind === "photoboard") {
      // Free-standing board carrying a crop of the recording (one shared material per texture).
      if (!photoMats[item.texture]) {
        const tex = new THREE.TextureLoader().load(item.texture);
        tex.colorSpace = THREE.SRGBColorSpace;
        photoMats[item.texture] = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 });
      }
      const { x, z, y, width: w, height: h } = item;
      B.quad(photoMats[item.texture], [[x - w / 2, y, z], [x + w / 2, y, z], [x + w / 2, y + h, z], [x - w / 2, y + h, z]], [[0, 0], [1, 0], [1, 1], [0, 1]], [0, 0, 1]);
      B.box(M.aluminium, x - w / 2 - 0.05, x - w / 2 + 0.02, 0, y + h + 0.05, z - 0.06, z - 0.01);
      B.box(M.aluminium, x + w / 2 - 0.02, x + w / 2 + 0.05, 0, y + h + 0.05, z - 0.06, z - 0.01);
      B.box(M.aluminium, x - w / 2 - 0.05, x + w / 2 + 0.05, y - 0.04, y, z - 0.06, z + 0.005);
      B.box(M.aluminium, x - w / 2 - 0.05, x + w / 2 + 0.05, y + h, y + h + 0.05, z - 0.06, z + 0.005);
    } else if (item.kind === "block") {
      const { x, z, width: w, depth: d, height: h } = item;
      B.box(white, x - w / 2, x + w / 2, 0, h, z - d / 2, z + d / 2);
      B.box(blue, x + w / 2 - 0.55, x + w / 2, 0, h, z - d / 2 - 0.01, z + d / 2 + 0.01);
      B.box(M.concrete, x - w / 2 - 0.1, x + w / 2 + 0.1, 0, 0.1, z - d / 2 - 0.1, z + d / 2 + 0.1);
      boxCollider(x - w / 2, x + w / 2, 0, h, z - d / 2, z + d / 2);
    } else if (item.kind === "checkershop") {
      // Blue-and-white tiled shop front on the junction side of the small mapped building (82-88 s), upper storey blue with a yellow signal bracket.
      const { x, z0, z1 } = item, step = 0.5;
      B.box(white, x - 0.12, x, 0, 3.1, z0, z1);
      for (let k = 0, z = z0; z < z1 - 0.01; z += step, k++) for (let j = 0, y = 0; y < 3.0; y += step, j++) if ((k + j) % 2 === 0) B.box(blue, x - 0.14, x - 0.12, y, Math.min(y + step, 3.1), z, Math.min(z + step, z1));
      B.box(blue, x - 0.14, x, 3.1, 5.2, z0, z1);
      for (const y of [3.7, 4.4]) B.box(white, x - 0.16, x - 0.14, y, y + 0.08, z0 + 0.4, z1 - 0.4);
      B.box(yellow, x - 0.2, x - 0.14, 2.2, 2.6, z0 + 1.2, z0 + 3.2);
      boxCollider(x - 0.14, x + 2, 0, 5.2, z0, z1);
    } else if (item.kind === "bunting") {
      for (let i = 0; i < 32; i++) {
        const t = i / 31, [x, y, z] = item.from.map((v, axis) => v + (item.to[axis] - v) * t);
        B.quad(i % 3 === 0 ? yellow : i % 3 === 1 ? white : green, [[x, y, z], [x + 0.35, y, z], [x + 0.35, y - 0.5, z], [x, y - 0.5, z]], [[0, 1], [1, 1], [1, 0], [0, 0]], [0, 0, 1]);
      }
    } else if (item.kind === "parking") {
      for (let i = 0; i < item.count; i++) {
        const x = item.x0 + (item.x1 - item.x0) * i / (item.count - 1), z = item.z;
        if (item.gap && x > item.gap[0] && x < item.gap[1]) continue; // keep the entrance passable
        // commuter motorcycles on their side stands. Full detail near the entrance passage where the camera
        // looks, a lighter model along the rest of the frontage (see parkedbike.js for the triangle counts).
        const near = Math.abs(x - (item.gap ? (item.gap[0] + item.gap[1]) / 2 : (item.x0 + item.x1) / 2)) <= 14;
        addParkedBike(B, bikeMats, {
          x, z, yaw: (((i * 37) % 11) - 5) * 0.03, lean: 0.1 + ((i * 17) % 5) * 0.01, detail: near ? 1 : 0, wheelSegs: near ? 28 : 14,
          paint: [0, 1, 3, 2, 0, 5, 3, 1, 4, 2][i % 10], plate: (i * 5) % 8,
        });
        boxCollider(x - 0.32, x + 0.32, 0, 1.07, z - 0.95, z + 0.95);
      }
    }
  }
  const meshes = B.flush();
  const stats = { items: data.items.length, materials: meshes.length, triangles: meshes.reduce((n, mesh) => n + mesh.geometry.index.count / 3, 0) };
  scene.userData.tiuStreet = stats;
  return { group, meshes, stats };
}
