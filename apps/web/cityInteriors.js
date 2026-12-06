// Portas e interiores: cada prédio e casa da cidade tem uma porta. Ao entrar, o interior é montado
// longe da cidade (sempre no mesmo lugar para o mesmo prédio, assim quem entra no mesmo hotel se encontra lá dentro).
// As paredes olham para dentro: de fora a câmera enxerga através delas, como numa casa de bonecas.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const OFF = 4000; // interiores ficam a partir de x = z = 4000
const SHOPS = ['MERCADO CENTRAL', 'LIVRARIA ESQUINA', 'CAFÉ DA PRAÇA', 'LOJA DE DISCOS', 'FARMÁCIA', 'PADARIA DO BAIRRO', 'BAZAR', 'LOJA DE GAMES', 'FLORICULTURA', 'BICICLETARIA'];
const nice = (s) => s.toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase());
const LABEL = { hotel: (b) => b.name ? nice(b.name) : 'Hotel', escritorio: () => 'Prédio de escritórios', comercial: (b) => b.shop, residencial: () => 'Edifício residencial', casa: () => 'Casa' };

function tex(w, h, draw) { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t; }
function signTex(text, fg = '#ffd59a', bg = '#0b0d12') { return tex(1024, 160, (c, W, H) => { c.fillStyle = bg; c.fillRect(0, 0, W, H); c.shadowColor = fg; c.shadowBlur = 18; c.fillStyle = fg; c.font = 'bold 88px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, W / 2, H / 2 + 4); }); }

export class CityInteriors {
  constructor(scene, buildings) {
    this.scene = scene; this.list = buildings;
    let shop = 0;
    buildings.forEach((b, i) => {
      b.idx = i;
      if (b.kind === 'comercial') b.shop = nice(SHOPS[shop++ % SHOPS.length]);
      b.label = LABEL[b.kind] ? LABEL[b.kind](b) : 'Prédio';
      const n = { N: [0, -1], S: [0, 1], L: [1, 0], O: [-1, 0] }[b.face] || [0, 1];
      b.nx = n[0]; b.nz = n[1];
      const half = b.nx ? b.w / 2 : b.d / 2;
      b.door = { x: b.x + b.nx * half, z: b.z + b.nz * half }; // na fachada
      b.out = { x: b.x + b.nx * (half + 1.4), z: b.z + b.nz * (half + 1.4), ry: Math.atan2(b.nx, b.nz) }; // na calçada, de costas para a porta
      b.tall = b.kind !== 'casa' && b.h > 12;
    });
    this.doorMesh();
    // duas luzes fixas para os interiores (criadas já no começo para não recompilar os materiais ao entrar)
    this.lights = [new THREE.PointLight(0xffd9a8, 0, 30, 1.4), new THREE.PointLight(0xffe7c4, 0, 30, 1.4)];
    for (const l of this.lights) { l.position.set(OFF, -50, OFF); scene.add(l); }
    this.cur = null;
  }
  // portas iluminadas em todas as fachadas de entrada
  doorMesh() {
    const frames = [], glass = [];
    for (const b of this.list) {
      const dw = b.kind === 'casa' ? 1.1 : b.kind === 'hotel' ? 3.2 : 2.2, dh = b.kind === 'casa' ? 2.2 : 2.8, ry = Math.atan2(b.nx, b.nz);
      const px = b.door.x + b.nx * 0.03, pz = b.door.z + b.nz * 0.03;
      const gl = new THREE.PlaneGeometry(dw, dh); gl.rotateY(ry); gl.translate(px + b.nx * 0.01, 0.18 + dh / 2, pz + b.nz * 0.01); glass.push(gl);
      for (const [w, h, ox, oy] of [[dw + 0.3, 0.16, 0, dh + 0.08], [0.14, dh, -dw / 2 - 0.07, dh / 2], [0.14, dh, dw / 2 + 0.07, dh / 2]]) {
        const f = new THREE.BoxGeometry(w, h, 0.1); f.translate(ox, oy + 0.18, 0); f.rotateY(ry); f.translate(px, 0, pz); frames.push(f);
      }
    }
    this.scene.add(new THREE.Mesh(mergeGeometries(glass), new THREE.MeshStandardMaterial({ color: 0x1a1208, emissive: 0xffb866, emissiveIntensity: 0.55, roughness: 0.2, metalness: 0.4 })));
    this.scene.add(new THREE.Mesh(mergeGeometries(frames), new THREE.MeshBasicMaterial({ color: 0xffd59a })));
  }
  nearDoor(p, r = 2.6) {
    let best = null, bd = r * r;
    for (const b of this.list) { const dx = p.x - b.out.x, dz = p.z - b.out.z, d = dx * dx + dz * dz; if (d < bd) { bd = d; best = b; } }
    return best;
  }
  // monta o interior do prédio b; devolve onde a pessoa aparece, a porta de saída, o elevador e as paredes
  enter(b) {
    this.exit();
    const ox = OFF + (b.idx % 25) * 70, oz = OFF + Math.floor(b.idx / 25) * 70;
    const kind = b.kind, casa = kind === 'casa';
    const W = casa ? 9 : kind === 'comercial' ? 14 : 18, D = casa ? 8 : kind === 'comercial' ? 12 : 14, H = casa ? 3 : 4.6;
    const g = new THREE.Group(); g.position.set(ox, 0, oz); const add = (m, x, y, z) => { m.position.set(x, y, z); g.add(m); return m; };
    const M = (o) => new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.7 }, o));
    const floorC = { hotel: 0x9c8f7a, escritorio: 0x6d7178, comercial: 0x8f8a80, residencial: 0x9b8a72, casa: 0x8a6a48 }[kind];
    const wallC = { hotel: 0x6e4f3a, escritorio: 0xa7abb1, comercial: 0xb9b2a4, residencial: 0x9d9484, casa: 0xc9bca6 }[kind];
    const floorT = tex(256, 256, (c) => { c.fillStyle = '#' + floorC.toString(16).padStart(6, '0'); c.fillRect(0, 0, 256, 256); c.strokeStyle = 'rgba(0,0,0,.18)'; c.lineWidth = 2; const s = casa ? 32 : 64; for (let i = 0; i <= 256; i += s) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, 256); c.stroke(); if (!casa) { c.beginPath(); c.moveTo(0, i); c.lineTo(256, i); c.stroke(); } } });
    floorT.wrapS = floorT.wrapT = THREE.RepeatWrapping; floorT.repeat.set(W / 4, D / 4);
    const floor = add(new THREE.Mesh(new THREE.PlaneGeometry(W, D), M({ map: floorT, roughness: kind === 'hotel' ? 0.25 : 0.7, metalness: kind === 'hotel' ? 0.1 : 0 })), 0, 0.19, 0); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
    const ceil = add(new THREE.Mesh(new THREE.PlaneGeometry(W, D), M({ color: 0xf2efe8 })), 0, H, 0); ceil.rotation.x = Math.PI / 2;
    const wallM = M({ color: wallC, roughness: 0.9 });
    // paredes viradas para dentro (de fora a câmera enxerga através)
    for (const [w, x, z, ry] of [[W, 0, -D / 2, 0], [W, 0, D / 2, Math.PI], [D, -W / 2, 0, Math.PI / 2], [D, W / 2, 0, -Math.PI / 2]]) { const m = add(new THREE.Mesh(new THREE.PlaneGeometry(w, H), wallM), x, H / 2, z); m.rotation.y = ry; }
    const colliders = [];
    const solid = (x, z, w, d) => colliders.push({ x0: ox + x - w / 2, x1: ox + x + w / 2, z0: oz + z - d / 2, z1: oz + z + d / 2 });
    const t = 0.3; solid(0, -D / 2 - t / 2, W + 1, t); solid(0, D / 2 + t / 2, W + 1, t); solid(-W / 2 - t / 2, 0, t, D + 1); solid(W / 2 + t / 2, 0, t, D + 1);
    const boxM = (w, h, d, mat, x, y, z, block = true) => { const m = add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat), x, y + h / 2, z); m.castShadow = true; if (block) solid(x, z, w, d); return m; };
    // porta de saída na parede da frente (z = +D/2)
    const doorM = M({ color: 0x1a1208, emissive: 0xffb866, emissiveIntensity: 0.6 });
    add(new THREE.Mesh(new THREE.PlaneGeometry(casa ? 1.1 : 2.4, casa ? 2.2 : 2.8), doorM), 0, 0.19 + (casa ? 1.1 : 1.4), D / 2 - 0.02).rotation.y = Math.PI;
    const exitSign = add(new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.3), new THREE.MeshBasicMaterial({ map: signTex('SAÍDA', '#7dff9a', '#06120a') })), 0, (casa ? 2.6 : 3.4), D / 2 - 0.03); exitSign.rotation.y = Math.PI;
    let elev = null;
    const elevator = (x, z) => {
      const met = M({ color: 0xaab2bb, metalness: 0.85, roughness: 0.25 });
      boxM(2.6, 3, 0.25, M({ color: 0x3a3f46, metalness: 0.4 }), x, 0.19, z, false);
      for (const dx of [-0.6, 0.6]) add(new THREE.Mesh(new THREE.PlaneGeometry(1.15, 2.6), met), x + dx, 1.5, z + 0.14);
      add(new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.32), new THREE.MeshBasicMaterial({ map: signTex('▲ COBERTURA', '#9fe8ff', '#071018') })), x, 3.45, z + 0.14);
      elev = { x: ox + x, z: oz + z + 1.4 };
    };
    const wood = M({ color: 0x5b3a24, roughness: 0.6 }), fabric = (c) => M({ color: c, roughness: 0.95 }), glowM = (c, k = 1.6) => M({ color: c, emissive: c, emissiveIntensity: k });
    const sofa = (x, z, ry, c) => { const s = new THREE.Group(); const f = fabric(c); const a = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.45, 0.9), f); a.position.y = 0.42; const bk = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.6, 0.22), f); bk.position.set(0, 0.85, -0.34); s.add(a, bk); for (const sx of [-1.1, 1.1]) { const arm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.65, 0.9), f); arm.position.set(sx, 0.52, 0); s.add(arm); } s.rotation.y = ry; add(s, x, 0.19, z); solid(x, z, ry % Math.PI ? 1 : 2.4, ry % Math.PI ? 2.4 : 1); };
    const plant = (x, z) => { boxM(0.5, 0.5, 0.5, M({ color: 0x3b3f46 }), x, 0.19, z); const l = add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 0), M({ color: 0x2f6b3e, flatShading: true })), x, 1.2, z); l.scale.y = 1.4; };
    const rug = (w, d, c, x, z) => { const m = add(new THREE.Mesh(new THREE.PlaneGeometry(w, d), M({ color: c, roughness: 1 })), x, 0.2, z); m.rotation.x = -Math.PI / 2; };
    let title = b.label;
    if (kind === 'hotel') {
      rug(7, 5, 0x6b1f2a, 0, 1);
      boxM(5, 1.1, 0.9, wood, 0, 0.19, -D / 2 + 2.6); // balcão
      add(new THREE.Mesh(new THREE.PlaneGeometry(6, 0.9), new THREE.MeshBasicMaterial({ map: signTex(b.name || 'HOTEL') })), 0, 3.3, -D / 2 + 0.03);
      boxM(0.5, 0.05, 0.35, glowM(0xffd59a, 0.8), -1.5, 1.3, -D / 2 + 2.6, false); // campainha/luz do balcão
      sofa(-4.5, 2, Math.PI / 2, 0x2b3a55); sofa(4.5, 2, -Math.PI / 2, 0x2b3a55);
      for (const [x, z] of [[-W / 2 + 1, -D / 2 + 1], [W / 2 - 1, -D / 2 + 1], [-W / 2 + 1, D / 2 - 1.5], [W / 2 - 1, D / 2 - 1.5]]) plant(x, z);
      for (const x of [-3.5, 3.5]) boxM(0.6, H - 0.2, 0.6, M({ color: 0xe8e2d6, roughness: 0.3 }), x, 0.19, -1.5);
      add(new THREE.Mesh(new THREE.SphereGeometry(0.6, 16, 12), glowM(0xfff1d0, 1.2)), 0, H - 0.9, 0.5); // lustre
      elevator(W / 2 - 2.2, -D / 2 + 0.15);
    } else if (kind === 'escritorio') {
      boxM(4, 1.1, 0.9, M({ color: 0x23272e, metalness: 0.4 }), -3, 0.19, -D / 2 + 3);
      for (let i = 0; i < 4; i++) boxM(0.25, 1, 1.2, M({ color: 0xaab2bb, metalness: 0.8, roughness: 0.3 }), 1 + i * 1.3, 0.19, 0);
      add(new THREE.Mesh(new THREE.PlaneGeometry(5, 2.2), glowM(0x2a6bff, 0.9)), -3, 2.6, -D / 2 + 0.03);
      add(new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.6), new THREE.MeshBasicMaterial({ map: signTex('ESCRITÓRIOS', '#cfe6ff', '#0a1424') })), -3, 3.95, -D / 2 + 0.04);
      for (const [x, z] of [[-W / 2 + 1, D / 2 - 1.5], [W / 2 - 1, D / 2 - 1.5]]) plant(x, z);
      sofa(-5.5, 2.5, Math.PI / 2, 0x4a4f5a);
      elevator(W / 2 - 2.2, -D / 2 + 0.15);
    } else if (kind === 'comercial') {
      const cols = [0xd84a3a, 0xf2c14e, 0x3a8dd8, 0x4fb37a, 0xa45ad8, 0xffffff];
      const shelfM = M({ color: 0x8a8f99, metalness: 0.5 }), prodG = [], prodM = M({ vertexColors: true, roughness: 0.5 });
      for (let r2 = 0; r2 < 3; r2++) {
        const z = -D / 2 + 3 + r2 * 2.8; boxM(7, 0.6, 0.8, shelfM, -1.5, 0.19, z); boxM(7, 0.05, 0.8, shelfM, -1.5, 1.3, z, false); boxM(7, 1.6, 0.06, shelfM, -1.5, 0.19, z, false);
        for (const lv of [0.79, 1.35]) for (const sd of [-0.22, 0.22]) for (let k = 0; k < 13; k++) {
          const pg = new THREE.BoxGeometry(0.34, 0.3 + (k % 3) * 0.06, 0.26); pg.translate(-4.6 + k * 0.5, lv + 0.15, z + sd);
          const col = new THREE.Color(cols[(k + r2 + (lv > 1 ? 2 : 0)) % cols.length]), n = pg.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3); pg.setAttribute('color', new THREE.BufferAttribute(a, 3)); prodG.push(pg);
        }
      }
      g.add(new THREE.Mesh(mergeGeometries(prodG), prodM));
      boxM(3, 1, 1, wood, W / 2 - 2.5, 0.19, D / 2 - 3); // caixa
      boxM(0.5, 0.35, 0.4, M({ color: 0x1b1f26 }), W / 2 - 2.5, 1.19, D / 2 - 3, false);
      boxM(1.6, 2.2, 0.8, glowM(0x9fe8ff, 0.5), W / 2 - 1, 0.19, -D / 2 + 1.2); // geladeira
      add(new THREE.Mesh(new THREE.PlaneGeometry(6, 0.8), new THREE.MeshBasicMaterial({ map: signTex(b.shop.toUpperCase(), '#ffe7a8', '#1a1208') })), 0, 3.6, -D / 2 + 0.03);
    } else if (kind === 'residencial') {
      for (let i = 0; i < 12; i++) boxM(0.45, 0.35, 0.12, M({ color: 0x8a6a45 }), -W / 2 + 1.5 + (i % 6) * 0.5, 1.2 + Math.floor(i / 6) * 0.4, -D / 2 + 0.1, false); // caixas de correio
      for (let s = 0; s < 8; s++) boxM(2, 0.25, 0.4, M({ color: 0x6b5a48 }), -W / 2 + 2, 0.19 + s * 0.25, D / 2 - 1.2 - s * 0.4, s > 2); // escada
      plant(W / 2 - 1, D / 2 - 1.5); rug(4, 2.5, 0x3a4a5a, 0, 1);
      if (b.tall) elevator(W / 2 - 2.2, -D / 2 + 0.15);
    } else { // casa
      rug(3.6, 2.6, 0x7a4a3a, -1.2, 0.5);
      sofa(-1.2, 2.3, Math.PI, 0x5a6a4a);
      boxM(1.2, 0.4, 0.7, wood, -1.2, 0.19, 0.5); // mesinha
      boxM(2.2, 0.5, 0.45, wood, -1.2, 0.19, -D / 2 + 0.4);
      add(new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1), glowM(0x6fb0ff, 1.1)), -1.2, 1.35, -D / 2 + 0.03); // TV
      boxM(2.6, 0.9, 0.6, M({ color: 0xd8d2c6 }), W / 2 - 1.6, 0.19, -D / 2 + 0.4); // cozinha
      boxM(1.2, 0.75, 1.2, wood, W / 2 - 1.6, 0.19, 0.8); // mesa
      boxM(0.4, 1.8, 1.4, wood, -W / 2 + 0.3, 0.19, -0.8); // estante
      add(new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 8), glowM(0xffe2b0, 2)), -W / 2 + 0.8, 1.6, 2.6);
    }
    this.scene.add(g);
    this.lights[0].position.set(ox - W / 4, H - 0.6, oz); this.lights[1].position.set(ox + W / 4, H - 0.6, oz);
    for (const l of this.lights) { l.intensity = casa ? 2.2 : 3.2; l.distance = W * 1.3; }
    this.cur = { b, g, colliders, spawn: new THREE.Vector3(ox, 0.19, oz + D / 2 - 1.6), exit: { x: ox, z: oz + D / 2 - 1 }, elev, title };
    return this.cur;
  }
  exit() {
    if (!this.cur) return;
    this.scene.remove(this.cur.g);
    this.cur.g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
    for (const l of this.lights) { l.intensity = 0; l.position.y = -50; }
    this.cur = null;
  }
  // cobertura: paredes invisíveis na beirada e uma casinha de elevador para descer
  roof(b) {
    this.leaveRoof();
    const y = b.roofY, w = b.roofW || b.w, d = b.roofD || b.d, x0 = b.x - w / 2, x1 = b.x + w / 2, z0 = b.z - d / 2, z1 = b.z + d / 2, t = 0.4;
    const colliders = [{ x0: x0 - t, x1: x1 + t, z0: z0 - t, z1: z0 + 0.3 }, { x0: x0 - t, x1: x1 + t, z0: z1 - 0.3, z1: z1 + t }, { x0: x0 - t, x1: x0 + 0.3, z0, z1 }, { x0: x1 - 0.3, x1: x1 + t, z0, z1 }];
    const hx = b.x - w / 2 + 2, hz = b.z + d / 2 - 2.2;
    const hut = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.8, 2.2), new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.6 })); hut.position.set(hx, y + 1.4, hz - 0.4);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.32), new THREE.MeshBasicMaterial({ map: signTex('▼ DESCER', '#9fe8ff', '#071018') })); sign.position.set(hx + 1.21, y + 2.2, hz - 0.4); sign.rotation.y = Math.PI / 2;
    const rail = new THREE.Mesh(new THREE.BoxGeometry(w, 0.9, d), new THREE.MeshStandardMaterial({ color: 0x9aa3ad, metalness: 0.6, roughness: 0.4, transparent: true, opacity: 0.25, side: THREE.BackSide })); rail.position.set(b.x, y + 0.45, b.z);
    const grp = new THREE.Group(); grp.add(hut, sign, rail); this.scene.add(grp);
    colliders.push({ x0: hx - 1.2, x1: hx + 1.2, z0: hz - 1.5, z1: hz + 0.7 });
    this.roofCur = { b, grp, colliders, spawn: new THREE.Vector3(hx + 2, y, hz), down: { x: hx + 1.8, z: hz - 0.4 }, y };
    return this.roofCur;
  }
  leaveRoof() {
    if (!this.roofCur) return;
    this.scene.remove(this.roofCur.grp); this.roofCur.grp.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
    this.roofCur = null;
  }
}
