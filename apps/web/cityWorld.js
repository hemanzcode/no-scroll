// Cidade noturna mais realista: ruas com faixas e faixas de pedestre, calçadas com meio-fio,
// prédios variados (torres de vidro, comerciais, residenciais) com fachadas e lojas no térreo,
// postes com poças de luz, árvores, bancos, carros circulando e céu com lua.
// Geometrias repetidas são mescladas ou instanciadas para caber no celular.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { rng } from '../../packages/domain/data.js';

export const P = 38;          // distância entre eixos de ruas
export const ROAD = 12;       // largura do asfalto
export const SIDE = 3.2;      // largura da calçada
export const NB = 4;          // quarteirões de -NB a NB (9 x 9)
export const HALF = (NB + 0.5) * P;
export const LINES = Array.from({ length: NB * 2 + 2 }, (_, i) => (i - NB - 0.5) * P);
export const WALK_OFF = ROAD / 2 + SIDE / 2; // pedestres andam no meio da calçada
// Bairros: centro comercial (anel 0-1), hotéis e escritórios (anel 2), residencial (anéis 3-4)
export const district = (bx, bz) => { const d = Math.max(Math.abs(bx), Math.abs(bz)); return d <= 1 ? 'centro' : d === 2 ? 'hoteis' : 'residencial'; };
const HOTEL_BLOCKS = [[2, -1], [-2, 1], [0, -2], [1, 2], [-2, -2], [2, 2]];
const HOTEL_NAMES = ['HOTEL AURORA', 'HOTEL MIRANTE', 'HOTEL ESTRELA', 'GRANDE HOTEL LUA', 'HOTEL HORIZONTE', 'HOTEL FAROL'];
// Terreno da obra coletiva: quarteirão logo a leste da praça, 19 m x 19 m, entrada virada para a praça (x = 0)
export const LOT_BLOCK = [1, 0], LOT_SIZE = 19;
export const LOT = { x0: LOT_BLOCK[0] * P - LOT_SIZE / 2, z0: LOT_BLOCK[1] * P - LOT_SIZE / 2, size: LOT_SIZE };
// Central de energia: quarteirão logo ao sul do terreno
export const POWER_BLOCK = [1, 1];
export const POWER = { x: POWER_BLOCK[0] * P, z: POWER_BLOCK[1] * P };

function canvasTex(w, h, draw, repeat = true) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function noise(c, w, h, n, a) { for (let i = 0; i < n; i++) { c.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * a})`; c.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2); } }

// Fachadas: uma textura de cor (paredes e caixilhos) e uma de emissão (janelas acesas), por estilo.
function facade(style, seed) {
  const r = rng(seed), W = 256, H = 512, cols = style === 'vidro' ? 8 : 6, rows = style === 'vidro' ? 16 : 12;
  const lit = []; for (let i = 0; i < cols * rows; i++) lit.push(r());
  const cw = W / cols, ch = H / rows;
  const map = canvasTex(W, H, (c) => {
    const wall = style === 'vidro' ? '#1b2533' : style === 'tijolo' ? '#4a2f2a' : style === 'concreto' ? '#3a3c42' : '#2c3140';
    c.fillStyle = wall; c.fillRect(0, 0, W, H); noise(c, W, H, 1800, style === 'vidro' ? 0.04 : 0.1);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const px = x * cw, py = y * ch;
      if (style === 'vidro') { c.fillStyle = `rgb(${30 + r() * 20},${48 + r() * 25},${70 + r() * 30})`; c.fillRect(px + 1, py + 1, cw - 2, ch - 2); c.fillStyle = 'rgba(160,190,220,.12)'; c.fillRect(px + 1, py + 1, cw - 2, (ch - 2) * 0.35); }
      else { c.fillStyle = '#10141c'; c.fillRect(px + cw * 0.18, py + ch * 0.2, cw * 0.64, ch * 0.62); c.fillStyle = 'rgba(255,255,255,.06)'; c.fillRect(px + cw * 0.18, py + ch * 0.8, cw * 0.64, ch * 0.05); }
    }
    if (style === 'vidro') { c.fillStyle = '#0c1118'; for (let x = 0; x <= cols; x++) c.fillRect(x * cw - 1, 0, 2, H); for (let y = 0; y <= rows; y++) c.fillRect(0, y * ch - 1, W, 2); }
    c.fillStyle = wall; c.fillRect(0, 0, 4, 4); // canto liso para tetos
  });
  const emissive = canvasTex(W, H, (c) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
    lit.forEach((v, i) => {
      if (v > (style === 'vidro' ? 0.55 : 0.62)) return;
      const x = i % cols, y = Math.floor(i / cols), warm = r() < 0.72, k = 0.35 + r() * 0.65;
      c.fillStyle = warm ? `rgba(255,${185 + r() * 50 | 0},${110 + r() * 60 | 0},${k})` : `rgba(150,215,255,${k})`;
      if (style === 'vidro') c.fillRect(x * cw + 2, y * ch + 2, cw - 4, ch - 4);
      else c.fillRect(x * cw + cw * 0.2, y * ch + ch * 0.22, cw * 0.6, ch * 0.58);
    });
  });
  return { map, emissive, cellW: style === 'vidro' ? 2.2 : 3.2, cellH: style === 'vidro' ? 3.2 : 3.4, cols, rows };
}

// Caixa com UV proporcional ao tamanho (para repetir janelas sem esticar) e topo em cor lisa.
function box(w, h, d, x, y, z, cellW, cellH, cols, rows) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
    const i = f * 4 + k; let u = uv.getX(i), v = uv.getY(i);
    if (f === 2 || f === 3) { u = 0.005; v = 0.995; }
    else { const span = f < 2 ? d : w; u *= span / (cellW * cols); v *= h / (cellH * rows); }
    uv.setXY(i, u, v);
  }
  g.translate(x, y, z); return g;
}

export function buildCity(scene, renderer, { mobile }) {
  const r = rng(11), colliders = [], lampSpots = [];
  // iluminação e ambiente
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.25;
  scene.background = new THREE.Color(0x070a14); scene.fog = new THREE.FogExp2(0x0a0f1c, mobile ? 0.011 : 0.0085);
  scene.add(new THREE.HemisphereLight(0x8aa0ff, 0x1a1410, 0.55));
  const moon = new THREE.DirectionalLight(0xbfd0ff, 1.1); moon.position.set(-60, 90, 40); scene.add(moon, moon.target);
  if (!mobile) {
    moon.castShadow = true; moon.shadow.mapSize.set(2048, 2048); moon.shadow.bias = -0.0004; moon.shadow.normalBias = 0.03;
    const sc = moon.shadow.camera; sc.left = -45; sc.right = 45; sc.top = 45; sc.bottom = -45; sc.near = 10; sc.far = 260;
  }
  // céu: gradiente, estrelas e lua
  const sky = new THREE.Mesh(new THREE.SphereGeometry(600, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x03050c) }, mid: { value: new THREE.Color(0x0d1530) }, glow: { value: new THREE.Color(0x3a2a44) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'uniform vec3 top, mid, glow; varying vec3 vP; void main(){ float h = normalize(vP).y; vec3 c = mix(glow, mid, smoothstep(-0.02, 0.18, h)); c = mix(c, top, smoothstep(0.18, 0.75, h)); gl_FragColor = vec4(c, 1.); }',
  }));
  scene.add(sky);
  const starN = mobile ? 900 : 2000, sp = new Float32Array(starN * 3);
  for (let i = 0; i < starN; i++) { const th = Math.random() * 6.283, ph = Math.acos(0.15 + Math.random() * 0.85); sp.set([Math.sin(ph) * Math.cos(th) * 560, Math.cos(ph) * 560, Math.sin(ph) * Math.sin(th) * 560], i * 3); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xdfe6ff, size: 1.3, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8 })));
  const moonTex = canvasTex(128, 128, (c) => { const g = c.createRadialGradient(64, 64, 10, 64, 64, 64); g.addColorStop(0, 'rgba(255,250,235,1)'); g.addColorStop(0.42, 'rgba(240,236,220,1)'); g.addColorStop(0.5, 'rgba(200,210,255,.25)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(0, 0, 128, 128); }, false);
  const moonS = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTex, fog: false, depthWrite: false })); moonS.position.set(-230, 300, 160); moonS.scale.setScalar(60); scene.add(moonS);

  // chão: asfalto + calçadas
  const asphalt = canvasTex(512, 512, (c, w, h) => { c.fillStyle = '#16181d'; c.fillRect(0, 0, w, h); noise(c, w, h, 9000, 0.07); c.strokeStyle = 'rgba(0,0,0,.35)'; for (let i = 0; i < 6; i++) { c.beginPath(); let x = Math.random() * w, y = Math.random() * h; c.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (Math.random() - 0.5) * 60; y += (Math.random() - 0.5) * 60; c.lineTo(x, y); } c.stroke(); } });
  asphalt.repeat.set(HALF / 8, HALF / 8);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2 + 80, HALF * 2 + 80), new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.92, metalness: 0 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const tiles = canvasTex(256, 256, (c, w, h) => { c.fillStyle = '#3d4049'; c.fillRect(0, 0, w, h); noise(c, w, h, 2500, 0.08); c.strokeStyle = 'rgba(15,17,22,.7)'; c.lineWidth = 2; for (let i = 0; i <= 4; i++) { c.beginPath(); c.moveTo(i * 64, 0); c.lineTo(i * 64, h); c.stroke(); c.beginPath(); c.moveTo(0, i * 64); c.lineTo(w, i * 64); c.stroke(); } });
  tiles.repeat.set(1, 1);
  const B = P - ROAD; // quarteirão inteiro, com calçada
  const walkGeo = [], curbGeo = [];
  for (let bx = -NB; bx <= NB; bx++) for (let bz = -NB; bz <= NB; bz++) {
    const g = new THREE.BoxGeometry(B, 0.18, B); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * B / 4, uv.getY(i) * B / 4);
    g.translate(bx * P, 0.09, bz * P); walkGeo.push(g);
    for (const [w, d, ox, oz] of [[B + 0.3, 0.3, 0, B / 2], [B + 0.3, 0.3, 0, -B / 2], [0.3, B, B / 2, 0], [0.3, B, -B / 2, 0]]) { const c = new THREE.BoxGeometry(w, 0.22, d); c.translate(bx * P + ox, 0.11, bz * P + oz); curbGeo.push(c); }
  }
  const walks = new THREE.Mesh(mergeGeometries(walkGeo), new THREE.MeshStandardMaterial({ map: tiles, roughness: 0.85 })); walks.receiveShadow = true; scene.add(walks);
  scene.add(new THREE.Mesh(mergeGeometries(curbGeo), new THREE.MeshStandardMaterial({ color: 0x6b6f78, roughness: 0.7 })));
  // faixas: tracejado central e faixas de pedestre
  const paint = new THREE.MeshStandardMaterial({ color: 0xdedcd2, roughness: 0.6, emissive: 0x111111 }), yellow = new THREE.MeshStandardMaterial({ color: 0xd9a63a, roughness: 0.6 });
  const dashG = [], zebraG = [];
  for (const v of LINES) for (let k = -HALF; k < HALF; k += 5) {
    const near = LINES.some(l => Math.abs(k + 1.25 - l) < ROAD / 2 + 1); if (near) continue;
    const a = new THREE.PlaneGeometry(0.16, 2.4); a.rotateX(-Math.PI / 2); a.translate(v, 0.012, k + 1.25); dashG.push(a);
    const b2 = new THREE.PlaneGeometry(2.4, 0.16); b2.rotateX(-Math.PI / 2); b2.translate(k + 1.25, 0.012, v); dashG.push(b2);
  }
  for (const x of LINES) for (const z of LINES) for (const [dx, dz, rot] of [[0, ROAD / 2 + 1.6, 0], [0, -(ROAD / 2 + 1.6), 0], [ROAD / 2 + 1.6, 0, 1], [-(ROAD / 2 + 1.6), 0, 1]]) {
    for (let s = -4; s <= 4; s++) { const g = new THREE.PlaneGeometry(rot ? 2.6 : 0.55, rot ? 0.55 : 2.6); g.rotateX(-Math.PI / 2); g.translate(x + dx + (rot ? 0 : s * 1.1), 0.013, z + dz + (rot ? s * 1.1 : 0)); zebraG.push(g); }
  }
  scene.add(new THREE.Mesh(mergeGeometries(dashG), yellow), new THREE.Mesh(mergeGeometries(zebraG), paint));

  // prédios
  const styles = ['vidro', 'concreto', 'tijolo', 'moderno'], facades = {}, mats = {};
  for (const s of styles) {
    const f = facades[s] = facade(s, s.length * 31);
    mats[s] = new THREE.MeshStandardMaterial({ map: f.map, emissive: 0xffffff, emissiveMap: f.emissive, emissiveIntensity: 1.15, roughness: s === 'vidro' ? 0.18 : 0.8, metalness: s === 'vidro' ? 0.65 : 0.05 });
  }
  const byStyle = Object.fromEntries(styles.map(s => [s, []])), roofG = [], shopG = [], signG = [], acG = [];
  const shopCols = [0xffc477, 0x5fd4c4, 0xff7d6b, 0xb79cff, 0xffffff, 0x7fb2ff];
  // vitrines: parede escura, vidros iluminados e portas, repetidos a cada 6 m
  const shopMap = canvasTex(256, 128, (c) => { c.fillStyle = '#15171d'; c.fillRect(0, 0, 256, 128); noise(c, 256, 128, 600, 0.08); c.fillStyle = '#0a0c10'; c.fillRect(12, 34, 150, 86); c.fillRect(186, 40, 52, 88); c.fillStyle = '#2a2d36'; c.fillRect(0, 0, 256, 14); }, true);
  const shopEm = canvasTex(256, 128, (c) => { c.fillStyle = '#000'; c.fillRect(0, 0, 256, 128); const g = c.createLinearGradient(0, 34, 0, 120); g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(1, 'rgba(255,255,255,.45)'); c.fillStyle = g; c.fillRect(16, 38, 142, 78); c.fillStyle = 'rgba(255,255,255,.6)'; c.fillRect(190, 44, 44, 84); c.fillStyle = 'rgba(0,0,0,.6)'; for (let x = 40; x < 158; x += 36) c.fillRect(x, 38, 3, 78); }, true);
  const shopMats = shopCols.map(c => new THREE.MeshStandardMaterial({ map: shopMap, emissive: c, emissiveMap: shopEm, emissiveIntensity: 0.9, roughness: 0.35, metalness: 0.2 }));
  const shopByCol = shopCols.map(() => []);
  const inner = B - SIDE * 2;
  const buildings = []; // prédios e casas, para portas e interiores
  // casas: parede clara (tingida por casa), janelas acesas e porta
  const houseMap = canvasTex(256, 256, (c) => { c.fillStyle = '#d8d2c6'; c.fillRect(0, 0, 256, 256); noise(c, 256, 256, 1600, 0.1); c.fillStyle = '#1a1c22'; c.fillRect(30, 40, 70, 60); c.fillRect(156, 40, 70, 60); c.fillRect(30, 160, 70, 60); c.fillStyle = '#4a3020'; c.fillRect(160, 140, 60, 116); c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(0, 124, 256, 6); }, true);
  const houseEm = canvasTex(256, 256, (c) => { c.fillStyle = '#000'; c.fillRect(0, 0, 256, 256); c.fillStyle = 'rgba(255,200,130,.85)'; c.fillRect(34, 44, 62, 52); c.fillRect(34, 164, 62, 52); c.fillStyle = 'rgba(255,200,130,.35)'; c.fillRect(160, 44, 62, 52); }, true);
  const houseMat = new THREE.MeshStandardMaterial({ map: houseMap, emissive: 0xffffff, emissiveMap: houseEm, emissiveIntensity: 0.8, roughness: 0.85, vertexColors: true });
  // andar de cima das casas: só janelas, sem porta
  const upMap = canvasTex(256, 256, (c) => { c.fillStyle = '#d8d2c6'; c.fillRect(0, 0, 256, 256); noise(c, 256, 256, 1600, 0.1); c.fillStyle = '#1a1c22'; c.fillRect(30, 80, 70, 70); c.fillRect(156, 80, 70, 70); c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(0, 0, 256, 6); }, true);
  const upEm = canvasTex(256, 256, (c) => { c.fillStyle = '#000'; c.fillRect(0, 0, 256, 256); c.fillStyle = 'rgba(255,200,130,.8)'; c.fillRect(34, 84, 62, 62); c.fillStyle = 'rgba(255,200,130,.3)'; c.fillRect(160, 84, 62, 62); }, true);
  const houseUpMat = new THREE.MeshStandardMaterial({ map: upMap, emissive: 0xffffff, emissiveMap: upEm, emissiveIntensity: 0.8, roughness: 0.85, vertexColors: true });
  const houseUpG = [];
  const roofHouseMat = new THREE.MeshStandardMaterial({ color: 0x7a3b2a, roughness: 0.8, flatShading: true, vertexColors: true });
  const houseG = [], houseRoofG = [], fenceHG = [];
  const tint = (g, col) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  const wallCols = ['#f2e6d0', '#cfe3e0', '#f0d5c2', '#e4e0f0', '#f5efc9', '#d9e8cf', '#ffffff'].map(c => new THREE.Color(c));
  const roofCols = ['#7a3b2a', '#5a2f26', '#3c4250', '#6b4a2f', '#8a4a32'].map(c => new THREE.Color(c));
  // letreiros de hotel: nome em neon no alto, dos dois lados
  const hotelSign = (name, w, x, y, z, rotY) => {
    const tex = canvasTex(1024, 192, (c, W, H) => { c.fillStyle = '#05060a'; c.fillRect(0, 0, W, H); c.shadowColor = '#ffb35c'; c.shadowBlur = 24; c.fillStyle = '#ffd59a'; c.font = 'bold 110px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(name, W / 2, H / 2 + 6); }, false);
    const sw = Math.min(w * 0.95, 16), m = new THREE.Mesh(new THREE.BoxGeometry(sw, sw * 0.19, 0.3), new THREE.MeshBasicMaterial({ map: tex }));
    m.position.set(x, y + sw * 0.12, z); m.rotation.y = rotY; scene.add(m);
  };
  let hotelIdx = 0, tallestHotel = null;
  for (let bx = -NB; bx <= NB; bx++) for (let bz = -NB; bz <= NB; bz++) {
    const cx = bx * P, cz = bz * P;
    if (bx === 0 && bz === 0) continue; // praça
    if (bx === LOT_BLOCK[0] && bz === LOT_BLOCK[1]) { r(); r(); continue; } // terreno da obra coletiva
    if (bx === POWER_BLOCK[0] && bz === POWER_BLOCK[1]) { r(); r(); continue; } // central de energia
    const dist = district(bx, bz), isHotel = HOTEL_BLOCKS.some(([a, b]) => a === bx && b === bz);
    const ringR = Math.max(Math.abs(bx), Math.abs(bz));
    // bairro residencial: casas com quintal (o anel 3 mistura casas e prédios baixos)
    if (dist === 'residencial' && (ringR === 4 || r() < 0.55)) {
      const per = 3, cell = inner / per;
      for (let i = 0; i < per; i++) for (let j = 0; j < per; j++) {
        if (i === 1 && j === 1) { // miolo do quarteirão: quintal com árvore
          continue;
        }
        const hw = cell * (0.62 + r() * 0.14), hd = cell * (0.55 + r() * 0.14), floors = r() < 0.4 ? 2 : 1, hh = floors * 3.1;
        const x = cx - inner / 2 + cell * (i + 0.5), z = cz - inner / 2 + cell * (j + 0.5);
        const col = wallCols[Math.floor(r() * wallCols.length)], rc = roofCols[Math.floor(r() * roofCols.length)];
        houseG.push(tint(box(hw, 3.1, hd, x, 3.1 / 2 + 0.18, z, hw, 3.1, 1, 1), col));
        if (floors > 1) houseUpG.push(tint(box(hw, 3.1, hd, x, 3.1 * 1.5 + 0.18, z, hw, 3.1, 1, 1), col));
        const roof = new THREE.ConeGeometry(Math.max(hw, hd) * 0.78, 1.8 + r() * 0.8, 4, 1); roof.rotateY(Math.PI / 4); roof.scale(hw / Math.max(hw, hd), 1, hd / Math.max(hw, hd)); roof.translate(x, hh + 0.18 + 0.95, z);
        houseRoofG.push(tint(roof, rc));
        // porta virada para a rua mais próxima
        const face = Math.abs(x - cx) > Math.abs(z - cz) ? (x > cx ? 'L' : 'O') : (z > cz ? 'S' : 'N');
        buildings.push({ x, z, w: hw, d: hd, h: hh, kind: 'casa', floors, face });
        colliders.push({ x0: x - hw / 2, x1: x + hw / 2, z0: z - hd / 2, z1: z + hd / 2 });
      }
      continue;
    }
    const central = dist === 'centro';
    const lots = isHotel || central && r() < 0.5 ? [[0, 0, inner, inner]] : r() < 0.35 ? [[0, 0, inner, inner]] : r() < 0.5 ? [[-inner / 4, 0, inner / 2 - 0.6, inner], [inner / 4, 0, inner / 2 - 0.6, inner]]
      : [[-inner / 4, -inner / 4, inner / 2 - 0.6, inner / 2 - 0.6], [inner / 4, -inner / 4, inner / 2 - 0.6, inner / 2 - 0.6], [-inner / 4, inner / 4, inner / 2 - 0.6, inner / 2 - 0.6], [inner / 4, inner / 4, inner / 2 - 0.6, inner / 2 - 0.6]];
    for (const [ox, oz, w0, d0] of lots) {
      const w = isHotel ? w0 * 0.82 : w0, d = isHotel ? d0 * 0.82 : d0;
      const style = isHotel ? (r() < 0.5 ? 'moderno' : 'vidro') : central && r() < 0.65 ? 'vidro' : dist === 'residencial' ? (r() < 0.6 ? 'tijolo' : 'concreto') : styles[Math.floor(r() * styles.length)], f = facades[style];
      const total = isHotel ? 48 + r() * 30 : central ? 34 + r() * 60 : dist === 'hoteis' ? 16 + Math.pow(r(), 1.2) * 40 : 9 + r() * 14;
      const x = cx + ox, z = cz + oz, shopH = 4.2;
      // térreo com lojas iluminadas (hotel: saguão)
      const ci = Math.floor(r() * shopCols.length);
      shopByCol[ci].push(box(w, shopH, d, x, shopH / 2 + 0.18, z, 6, shopH, 1, 1));
      // faixa de letreiro
      if (!isHotel && r() < 0.7) { const sw = w * (0.4 + r() * 0.4), s = new THREE.BoxGeometry(sw, 0.7, 0.18); const face = Math.floor(r() * 4), off = [[0, d / 2 + 0.1], [0, -d / 2 - 0.1], [w / 2 + 0.1, 0], [-w / 2 - 0.1, 0]][face]; if (face > 1) s.rotateY(Math.PI / 2); s.translate(x + off[0], shopH + 0.2, z + off[1]); signG.push({ g: s, c: shopCols[Math.floor(r() * shopCols.length)] }); }
      // corpo em até 3 recuos
      let y = shopH + 0.18, cw2 = w, cd2 = d; const tiers = isHotel ? 2 : total > 40 ? 3 : total > 22 ? 2 : 1;
      for (let t = 0; t < tiers; t++) {
        const h = t === tiers - 1 ? total - (y - shopH) : (total - shopH) * (t === 0 ? (isHotel ? 0.8 : 0.55) : 0.3);
        if (h < 3) break;
        byStyle[style].push(box(cw2, h, cd2, x, y + h / 2, z, f.cellW, f.cellH, f.cols, f.rows));
        y += h;
        const pr = new THREE.BoxGeometry(cw2 + 0.25, 0.5, cd2 + 0.25); pr.translate(x, y + 0.25, z); roofG.push(pr);
        if (t < tiers - 1) { cw2 *= 0.78; cd2 *= 0.78; }
      }
      const kind = isHotel ? 'hotel' : central || total > 28 ? 'escritorio' : dist === 'residencial' ? 'residencial' : 'comercial';
      const face = Math.abs(x) > Math.abs(z) ? (x > 0 ? 'O' : 'L') : (z > 0 ? 'N' : 'S'); // entrada virada para o centro
      const bInfo = { x, z, w, d, h: y - 0.18, kind, face, roofY: y + 0.5, roofW: cw2, roofD: cd2 };
      if (isHotel) {
        bInfo.name = HOTEL_NAMES[hotelIdx++ % HOTEL_NAMES.length];
        hotelSign(bInfo.name, cw2, x, y + 0.5, z + cd2 / 2 - 0.2, 0); hotelSign(bInfo.name, cw2, x, y + 0.5, z - cd2 / 2 + 0.2, Math.PI);
        // toldo na entrada
        const fz = face === 'N' ? -d / 2 : face === 'S' ? d / 2 : 0, fx = face === 'O' ? -w / 2 : face === 'L' ? w / 2 : 0;
        const aw = new THREE.BoxGeometry(fx ? 1.6 : 5, 0.15, fx ? 5 : 1.6); aw.translate(x + fx + Math.sign(fx) * 0.8, 3.4, z + fz + Math.sign(fz) * 0.8); signG.push({ g: aw, c: 0xffc477 });
        if (!tallestHotel || bInfo.h > tallestHotel.h) tallestHotel = bInfo;
      } else {
        // telhado: caixas d'água, ar-condicionado e antenas
        for (let k = 0; k < 2 + Math.floor(r() * 3); k++) { const a = new THREE.BoxGeometry(1 + r() * 2, 0.8 + r() * 1.6, 1 + r() * 2); a.translate(x + (r() - 0.5) * cw2 * 0.8, y + 0.9, z + (r() - 0.5) * cd2 * 0.8); acG.push(a); }
        if (total > 45) { const ant = new THREE.CylinderGeometry(0.08, 0.12, 8, 6); ant.translate(x + cw2 * 0.3, y + 4.5, z + cd2 * 0.3); acG.push(ant); }
      }
      buildings.push(bInfo);
      colliders.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
    }
  }
  // heliponto na cobertura do hotel mais alto (o helicóptero chega na parte 4)
  let helipad = null;
  if (tallestHotel) {
    const t = tallestHotel, padTex = canvasTex(256, 256, (c) => { c.fillStyle = '#2b2f36'; c.fillRect(0, 0, 256, 256); c.strokeStyle = '#ffd34d'; c.lineWidth = 12; c.beginPath(); c.arc(128, 128, 104, 0, 6.3); c.stroke(); c.fillStyle = '#ffffff'; c.font = 'bold 150px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('H', 128, 138); }, false);
    const sz = Math.min(t.roofW, t.roofD) * 0.7, pad = new THREE.Mesh(new THREE.PlaneGeometry(sz, sz), new THREE.MeshStandardMaterial({ map: padTex, roughness: 0.8 }));
    pad.rotation.x = -Math.PI / 2; pad.position.set(t.x, t.roofY + 0.02, t.z); scene.add(pad);
    helipad = { x: t.x, y: t.roofY, z: t.z, size: sz, hotel: t.name };
  }

  // ---------- terreno da obra coletiva ----------
  {
    const { x0, z0, size } = LOT, cx = x0 + size / 2, cz = z0 + size / 2;
    const dirt = canvasTex(256, 256, (c, w, h) => { c.fillStyle = '#3b2e22'; c.fillRect(0, 0, w, h); noise(c, w, h, 7000, 0.12); for (let i = 0; i < 90; i++) { c.fillStyle = `rgba(${90 + Math.random() * 40},${80 + Math.random() * 30},${60 + Math.random() * 30},.5)`; c.beginPath(); c.arc(Math.random() * w, Math.random() * h, 1 + Math.random() * 2.5, 0, 6.3); c.fill(); } });
    dirt.repeat.set(size / 5, size / 5);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(size + 1, size + 1), new THREE.MeshStandardMaterial({ map: dirt, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.position.set(cx, 0.185, cz); ground.receiveShadow = true; scene.add(ground);
    // cerca baixa de madeira, com entrada larga virada para a praça
    const wood = new THREE.MeshStandardMaterial({ color: 0x8a6a45, roughness: 0.85 }), fenceG = [];
    const post = (x, z) => { const g = new THREE.BoxGeometry(0.14, 1.1, 0.14); g.translate(x, 0.73, z); fenceG.push(g); };
    const rail = (xa, za, xb, zb) => { const len = Math.hypot(xb - xa, zb - za); for (const hy of [0.55, 0.95]) { const g = new THREE.BoxGeometry(len, 0.08, 0.05); g.rotateY(-Math.atan2(zb - za, xb - xa)); g.translate((xa + xb) / 2, hy + 0.18, (za + zb) / 2); fenceG.push(g); } };
    const e = 0.6, X0 = x0 - e, X1 = x0 + size + e, Z0 = z0 - e, Z1 = z0 + size + e, gate = 3.5;
    for (const [xa, za, xb, zb] of [[X0, Z0, X1, Z0], [X1, Z0, X1, Z1], [X1, Z1, X0, Z1], [X0, Z1, X0, cz + gate], [X0, cz - gate, X0, Z0]]) {
      rail(xa, za, xb, zb); const n = Math.max(1, Math.round(Math.hypot(xb - xa, zb - za) / 2.4)); for (let i = 0; i <= n; i++) post(xa + (xb - xa) * i / n, za + (zb - za) * i / n);
      const t = 0.12; colliders.push({ x0: Math.min(xa, xb) - t, x1: Math.max(xa, xb) + t, z0: Math.min(za, zb) - t, z1: Math.max(za, zb) + t });
    }
    const fence = new THREE.Mesh(mergeGeometries(fenceG), wood); fence.castShadow = true; scene.add(fence);
    // placa na entrada
    const signTex = canvasTex(512, 200, (c, w, h) => { c.fillStyle = '#1a140e'; c.fillRect(0, 0, w, h); c.strokeStyle = '#ffc477'; c.lineWidth = 6; c.strokeRect(8, 8, w - 16, h - 16); c.fillStyle = '#ffc477'; c.font = 'bold 54px sans-serif'; c.textAlign = 'center'; c.fillText('TERRENO COLETIVO', w / 2, 92); c.fillStyle = '#e8dcc8'; c.font = '30px sans-serif'; c.fillText('pessoas e IAs constroem juntas', w / 2, 150); }, false);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1), new THREE.MeshStandardMaterial({ map: signTex, emissive: 0xffffff, emissiveMap: signTex, emissiveIntensity: 0.35, side: THREE.DoubleSide }));
    sign.position.set(X0 - 0.3, 2.1, cz - gate - 0.9); sign.rotation.y = Math.PI / 2; scene.add(sign);
    for (const dz of [-1.2, 1.2]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.2, 0.1), wood); p.position.set(X0 - 0.3, 1.25, cz - gate - 0.9 + dz); scene.add(p); }
    // pilhas de material no fundo do terreno
    const stone = new THREE.MeshStandardMaterial({ color: 0x8b8f96, roughness: 0.95, flatShading: true });
    const brick = new THREE.MeshStandardMaterial({ color: 0x9c4a35, roughness: 0.9 }), tile = new THREE.MeshStandardMaterial({ color: 0xb5603c, roughness: 0.8 });
    const pile = new THREE.Group(), px = x0 + size - 2.2;
    for (let i = 0; i < 14; i++) { const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.25 + Math.random() * 0.2, 0), stone); m.position.set(px + (Math.random() - 0.5) * 1.6, 0.35 + Math.random() * 0.35, z0 + 2 + (Math.random() - 0.5) * 1.4); m.rotation.set(Math.random() * 3, Math.random() * 3, 0); pile.add(m); }
    for (let k = 0; k < 4; k++) for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.12, 0.22), wood); m.position.set(px, 0.25 + k * 0.13, z0 + 5.2 + (i - 2) * 0.25); m.rotation.y = Math.PI / 2 * 0 ; pile.add(m); }
    for (let k = 0; k < 4; k++) for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.11), brick); m.position.set(px - 0.4 + i * 0.25, 0.23 + k * 0.08, z0 + 8); pile.add(m); m.scale.setScalar(1.6); }
    for (let k = 0; k < 5; k++) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.5, 8, 1, false, 0, Math.PI), tile); m.rotation.z = Math.PI / 2; m.position.set(px, 0.3 + k * 0.06, z0 + 10.5); pile.add(m); }
    pile.traverse(o => { if (o.isMesh) o.castShadow = true; }); scene.add(pile);
    colliders.push({ x0: px - 1.3, x1: px + 1.3, z0: z0 + 1, z1: z0 + 10.9 });
  }

  // ---------- central de energia ----------
  const power = new THREE.Group(); power.name = 'central';
  {
    const { x: cx, z: cz } = POWER, size = 18;
    const conc = new THREE.MeshStandardMaterial({ color: 0x5d6068, roughness: 0.9 }), metal = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.35, metalness: 0.8 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1f2329, roughness: 0.6, metalness: 0.4 }), copper = new THREE.MeshStandardMaterial({ color: 0xc27a3a, roughness: 0.35, metalness: 0.9 });
    const glow = new THREE.MeshStandardMaterial({ color: 0x9fe8ff, emissive: 0x4fd2ff, emissiveIntensity: 2.4 });
    const pad = new THREE.Mesh(new THREE.BoxGeometry(size, 0.12, size), conc); pad.position.set(cx, 0.24, cz); pad.receiveShadow = true; power.add(pad);
    // alambrado
    const fenceM = new THREE.MeshStandardMaterial({ color: 0x8c949e, metalness: 0.6, roughness: 0.4, transparent: true, opacity: 0.55, side: THREE.DoubleSide });
    for (const [w, d, ox, oz] of [[size, 0.04, 0, size / 2], [size, 0.04, 0, -size / 2], [0.04, size, size / 2, 0], [0.04, size, -size / 2, 0]]) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(w, 2.4, d), fenceM); f.position.set(cx + ox, 1.4, cz + oz); power.add(f);
      colliders.push({ x0: cx + ox - w / 2 - 0.1, x1: cx + ox + w / 2 + 0.1, z0: cz + oz - d / 2 - 0.1, z1: cz + oz + d / 2 + 0.1 });
    }
    // transformadores
    for (let i = 0; i < 3; i++) {
      const t = new THREE.Group(), bx2 = cx - 5 + i * 5, bz2 = cz + 5;
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.4, 1.8), dark); body.position.y = 1.5; t.add(body);
      for (let k = -1; k <= 1; k++) { const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2, 1.9), metal); fin.position.set(k * 0.5, 1.5, 0); t.add(fin); }
      for (let k = -1; k <= 1; k++) { const ins = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 0.8, 8), copper); ins.position.set(k * 0.7, 3.1, 0); t.add(ins); }
      t.position.set(bx2, 0, bz2); t.traverse(o => { if (o.isMesh) o.castShadow = true; }); power.add(t);
      colliders.push({ x0: bx2 - 1.4, x1: bx2 + 1.4, z0: bz2 - 1, z1: bz2 + 1 });
    }
    // duas bobinas altas com coroa brilhante
    power.userData.coils = [];
    for (const [ox, oz] of [[-4.5, -3.5], [4.5, -3.5]]) {
      const g = new THREE.Group();
      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 1, 16), conc); base.position.y = 0.8; g.add(base);
      const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 6, 20, 1, true), copper); coil.position.y = 4.3; g.add(coil);
      for (let k = 0; k < 14; k++) { const ring = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.04, 6, 24), copper); ring.rotation.x = Math.PI / 2; ring.position.y = 1.6 + k * 0.42; g.add(ring); }
      const top = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.32, 12, 28), metal); top.rotation.x = Math.PI / 2; top.position.y = 7.6; g.add(top);
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.42, 16, 12), glow); orb.position.y = 8.1; g.add(orb);
      const L = new THREE.PointLight(0x6fdcff, 10, 22, 1.6); L.position.y = 8.3; g.add(L);
      g.position.set(cx + ox, 0.18, cz + oz); g.traverse(o => { if (o.isMesh) o.castShadow = true; }); power.add(g);
      power.userData.coils.push({ orb, L });
      colliders.push({ x0: cx + ox - 1.3, x1: cx + ox + 1.3, z0: cz + oz - 1.3, z1: cz + oz + 1.3 });
    }
    // placa
    const tex = canvasTex(512, 160, (c, w, h) => { c.fillStyle = '#071018'; c.fillRect(0, 0, w, h); c.strokeStyle = '#4fd2ff'; c.lineWidth = 6; c.strokeRect(8, 8, w - 16, h - 16); c.fillStyle = '#9fe8ff'; c.font = 'bold 58px sans-serif'; c.textAlign = 'center'; c.fillText('CENTRAL DE ENERGIA', w / 2, 100); }, false);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4, 1.25), new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.5, side: THREE.DoubleSide }));
    sign.position.set(cx, 3.4, cz - size / 2 - 0.1); sign.rotation.y = Math.PI; power.add(sign);
    for (const dx of [-1.8, 1.8]) { const p2 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3.4, 0.12), metal); p2.position.set(cx + dx, 1.9, cz - size / 2 - 0.1); power.add(p2); }
    // cabo aéreo até o terreno: postes atravessando a rua
    const zA = cz - size / 2 - 0.6, zB = LOT.z0 + LOT.size + 0.9, xC = cx + 6;
    const poles = [[xC, zA], [xC, zB]], sag = [[xC, zA, 7], [xC, (zA + zB) / 2, 5.6], [xC, zB, 7]];
    for (const [px2, pz2] of poles) { const pl = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 7, 8), new THREE.MeshStandardMaterial({ color: 0x5b4632, roughness: 0.9 })); pl.position.set(px2, 3.7, pz2); pl.castShadow = true; power.add(pl); colliders.push({ x0: px2 - 0.2, x1: px2 + 0.2, z0: pz2 - 0.2, z1: pz2 + 0.2 }); }
    const cable = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(sag.map(([a, b2, y]) => new THREE.Vector3(a, y, b2))), 24, 0.04, 6), dark); power.add(cable);
    const glowLine = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(sag.map(([a, b2, y]) => new THREE.Vector3(a, y + 0.06, b2))), 24, 0.025, 6), glow); power.add(glowLine);
    power.userData.glow = glow;
    scene.add(power);
  }
  const meshes = [];
  for (const s of styles) if (byStyle[s].length) { const m = new THREE.Mesh(mergeGeometries(byStyle[s]), mats[s]); m.castShadow = m.receiveShadow = true; scene.add(m); meshes.push(m); }
  shopByCol.forEach((list, i) => { if (list.length) scene.add(new THREE.Mesh(mergeGeometries(list), shopMats[i])); });
  if (houseG.length) { const hm = new THREE.Mesh(mergeGeometries(houseG), houseMat); hm.castShadow = hm.receiveShadow = true; scene.add(hm); const rm = new THREE.Mesh(mergeGeometries(houseRoofG), roofHouseMat); rm.castShadow = true; scene.add(rm); if (houseUpG.length) { const um = new THREE.Mesh(mergeGeometries(houseUpG), houseUpMat); um.castShadow = um.receiveShadow = true; scene.add(um); } }
  const roofM = new THREE.MeshStandardMaterial({ color: 0x23262e, roughness: 0.9 });
  scene.add(new THREE.Mesh(mergeGeometries(roofG), roofM), new THREE.Mesh(mergeGeometries(acG), new THREE.MeshStandardMaterial({ color: 0x4a4f5a, roughness: 0.6, metalness: 0.3 })));
  const signByCol = new Map(); for (const { g, c } of signG) { if (!signByCol.has(c)) signByCol.set(c, []); signByCol.get(c).push(g); }
  for (const [c, list] of signByCol) scene.add(new THREE.Mesh(mergeGeometries(list), new THREE.MeshBasicMaterial({ color: c })));

  // postes com poças de luz no chão
  const pole = new THREE.CylinderGeometry(0.08, 0.11, 6, 8); pole.translate(0, 3, 0);
  const arm = new THREE.BoxGeometry(1.6, 0.08, 0.08); arm.translate(0.75, 5.95, 0);
  const lampHead = new THREE.BoxGeometry(0.55, 0.14, 0.3); lampHead.translate(1.45, 5.85, 0);
  const poleGeo = mergeGeometries([pole, arm]);
  const lampPos = [];
  for (const v of LINES) for (let k = -HALF + P / 2; k < HALF; k += P / 2) {
    if (LINES.some(l => Math.abs(k - l) < ROAD / 2 + 2)) continue;
    lampPos.push([v + ROAD / 2 + 0.6, k, Math.PI]); lampPos.push([k, v - ROAD / 2 - 0.6, -Math.PI / 2]);
  }
  const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x2b2f38, roughness: 0.5, metalness: 0.5 }), lampPos.length);
  const heads = new THREE.InstancedMesh(lampHead, new THREE.MeshBasicMaterial({ color: 0xffe2b0 }), lampPos.length);
  const pool = canvasTex(128, 128, (c) => { const g = c.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,214,150,.55)'); g.addColorStop(0.5, 'rgba(255,190,120,.18)'); g.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = g; c.fillRect(0, 0, 128, 128); }, false);
  const poolGeo = new THREE.PlaneGeometry(11, 11); poolGeo.rotateX(-Math.PI / 2);
  const pools = new THREE.InstancedMesh(poolGeo, new THREE.MeshBasicMaterial({ map: pool, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), lampPos.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
  lampPos.forEach(([x, z, ry], i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry); m4.compose(new THREE.Vector3(x, 0.18, z), q, one); poles.setMatrixAt(i, m4); heads.setMatrixAt(i, m4);
    const dirx = Math.cos(ry) * 1.45, dirz = -Math.sin(ry) * 1.45;
    m4.compose(new THREE.Vector3(x + dirx, 0.03, z + dirz), new THREE.Quaternion(), one); pools.setMatrixAt(i, m4);
    lampSpots.push([x + dirx, z + dirz]); colliders.push({ x0: x - 0.2, x1: x + 0.2, z0: z - 0.2, z1: z + 0.2 });
  });
  pools.renderOrder = 1; scene.add(poles, heads, pools);

  // árvores e bancos nas calçadas
  const trunk = new THREE.CylinderGeometry(0.14, 0.2, 2.6, 7); trunk.translate(0, 1.3, 0);
  const crownA = new THREE.IcosahedronGeometry(1.5, 1); crownA.translate(0, 3.4, 0);
  const crownB = new THREE.IcosahedronGeometry(1.05, 1); crownB.translate(0.5, 4.4, 0.25);
  const crownGeo = mergeGeometries([crownA, crownB]);
  const treePos = [];
  for (const v of LINES) for (let k = -HALF + P / 4; k < HALF; k += P / 2) {
    if (LINES.some(l => Math.abs(k - l) < ROAD / 2 + 3)) continue;
    const tp = mobile ? 0.45 : 0.75; if (r() < tp) treePos.push([v - ROAD / 2 - 1.2, k + 3]); if (r() < tp) treePos.push([k + 3, v + ROAD / 2 + 1.2]);
  }
  const trunks = new THREE.InstancedMesh(trunk, new THREE.MeshStandardMaterial({ color: 0x3b2b20, roughness: 0.9 }), treePos.length + 10);
  const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ color: 0x1f4a33, roughness: 0.85, flatShading: true }), treePos.length + 10);
  const addTree = (x, z, i) => { const s = 0.8 + r() * 0.45; q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6.28); m4.compose(new THREE.Vector3(x, 0.18, z), q, new THREE.Vector3(s, s, s)); trunks.setMatrixAt(i, m4); crowns.setMatrixAt(i, m4); crowns.setColorAt(i, new THREE.Color().setHSL(0.33 + r() * 0.08, 0.35 + r() * 0.2, 0.16 + r() * 0.08)); colliders.push({ x0: x - 0.3, x1: x + 0.3, z0: z - 0.3, z1: z + 0.3 }); };
  treePos.forEach(([x, z], i) => addTree(x, z, i));
  // praça central
  const plazaR = (B - SIDE) * 0.48;
  const plaza = new THREE.Mesh(new THREE.CircleGeometry(plazaR, 64), new THREE.MeshStandardMaterial({ color: 0x2a2d35, roughness: 0.75 })); plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.19; plaza.receiveShadow = true; scene.add(plaza);
  const ring = new THREE.Mesh(new THREE.RingGeometry(plazaR - 0.25, plazaR, 96), new THREE.MeshBasicMaterial({ color: 0xffc477, transparent: true, opacity: 0.7 })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.2; scene.add(ring);
  const grass = new THREE.Mesh(new THREE.RingGeometry(plazaR * 0.55, plazaR * 0.8, 64), new THREE.MeshStandardMaterial({ color: 0x1d3a26, roughness: 1 })); grass.rotation.x = -Math.PI / 2; grass.position.y = 0.195; scene.add(grass);
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; addTree(Math.cos(a) * plazaR * 0.78, Math.sin(a) * plazaR * 0.78, treePos.length + i); const k = treePos.length + i; trunks.getMatrixAt(k, m4); m4.scale(new THREE.Vector3(0.7, 0.85, 0.7)); trunks.setMatrixAt(k, m4); crowns.setMatrixAt(k, m4); }
  trunks.count = crowns.count = treePos.length + 6; trunks.castShadow = crowns.castShadow = true; scene.add(trunks, crowns);
  // monólito
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 1024; const c = cv.getContext('2d');
  c.fillStyle = '#05070d'; c.fillRect(0, 0, 256, 1024); c.fillStyle = '#ffc477'; c.font = '700 116px "Unbounded", system-ui, sans-serif'; c.textAlign = 'center';
  'NOSCROLL'.split('').forEach((ch, i) => c.fillText(ch, 128, 150 + i * 112));
  const mt = new THREE.CanvasTexture(cv); mt.colorSpace = THREE.SRGBColorSpace;
  const dark = new THREE.MeshStandardMaterial({ color: 0x07090f, roughness: 0.2, metalness: 0.8 }), face = new THREE.MeshStandardMaterial({ map: mt, emissive: 0xffffff, emissiveMap: mt, emissiveIntensity: 0.8, roughness: 0.3 });
  const mono = new THREE.Mesh(new THREE.BoxGeometry(1.6, 9, 0.5), [dark, dark, dark, dark, face, face]); mono.position.set(0, 4.7, 0); mono.castShadow = true; scene.add(mono);
  colliders.push({ x0: -1.1, x1: 1.1, z0: -0.6, z1: 0.6 });
  // bancos ao redor da praça
  const seat = new THREE.BoxGeometry(1.8, 0.08, 0.5); seat.translate(0, 0.5, 0); const back = new THREE.BoxGeometry(1.8, 0.45, 0.06); back.translate(0, 0.78, -0.22);
  const legs = [-0.75, 0.75].map(x => { const l = new THREE.BoxGeometry(0.08, 0.5, 0.45); l.translate(x, 0.25, 0); return l; });
  const benchGeo = mergeGeometries([seat, back, ...legs]);
  const benches = new THREE.InstancedMesh(benchGeo, new THREE.MeshStandardMaterial({ color: 0x5a3d28, roughness: 0.7 }), 8);
  for (let i = 0; i < 8; i++) { const a = (i + 0.5) / 8 * Math.PI * 2, rr = plazaR * 0.45; q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a - Math.PI / 2); m4.compose(new THREE.Vector3(Math.cos(a) * rr, 0.19, Math.sin(a) * rr), q, one); benches.setMatrixAt(i, m4); colliders.push({ x0: Math.cos(a) * rr - 0.8, x1: Math.cos(a) * rr + 0.8, z0: Math.sin(a) * rr - 0.8, z1: Math.sin(a) * rr + 0.8 }); }
  benches.castShadow = true; scene.add(benches);

  // carros circulando
  const carColors = [0xb3202a, 0x1d3f8a, 0xe8e8e8, 0x1a1a1a, 0x7d8590, 0xd1a23a, 0x2e6b4e];
  const wheelG = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14); wheelG.rotateZ(Math.PI / 2);
  const wheelM = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.8 }), glassM = new THREE.MeshStandardMaterial({ color: 0x0c1220, roughness: 0.05, metalness: 0.9 });
  const headM = new THREE.MeshBasicMaterial({ color: 0xfff3d6 }), tailM = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
  const bodyGeo = new THREE.BoxGeometry(1.8, 0.62, 4.2), cabGeo = new THREE.BoxGeometry(1.6, 0.55, 2.2), headGeo = new THREE.BoxGeometry(0.35, 0.14, 0.05), tailGeo = new THREE.BoxGeometry(0.35, 0.12, 0.05);
  const bodyMats = new Map();
  // carro (de frente para +z): usado no trânsito, nos estacionados e no que você dirige
  const makeCar = (col) => {
    if (!bodyMats.has(col)) bodyMats.set(col, new THREE.MeshStandardMaterial({ color: col, roughness: 0.25, metalness: 0.6 }));
    const g = new THREE.Group();
    const body = new THREE.Mesh(bodyGeo, bodyMats.get(col)); body.position.y = 0.62;
    const cab = new THREE.Mesh(cabGeo, glassM); cab.position.set(0, 1.18, -0.2);
    g.add(body, cab); g.userData.wheels = [];
    for (const [x, z] of [[-0.85, 1.35], [0.85, 1.35], [-0.85, -1.35], [0.85, -1.35]]) { const w = new THREE.Mesh(wheelG, wheelM); w.position.set(x, 0.34, z); g.add(w); g.userData.wheels.push(w); }
    for (const x of [-0.6, 0.6]) { const h = new THREE.Mesh(headGeo, headM); h.position.set(x, 0.72, 2.11); const t = new THREE.Mesh(tailGeo, tailM); t.position.set(x, 0.75, -2.11); g.add(h, t); }
    body.castShadow = true; return g;
  };
  const cars = [], nCars = mobile ? 16 : 30;
  for (let i = 0; i < nCars; i++) {
    const g = makeCar(carColors[i % carColors.length]);
    const horiz = r() < 0.5, line = LINES[Math.floor(r() * LINES.length)], dir = r() < 0.5 ? 1 : -1, lane = dir * 2.6;
    const car = { g, horiz, line, dir, lane, s: (r() * 2 - 1) * HALF, speed: 6 + r() * 5, cur: 0 };
    cars.push(car); scene.add(g);
  }
  const placeCar = (car) => {
    const p = car.horiz ? [car.s, car.line + car.lane] : [car.line - car.lane, car.s];
    car.g.position.set(p[0], 0.0, p[1]); car.g.rotation.y = car.horiz ? (car.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (car.dir > 0 ? 0 : Math.PI);
  };
  cars.forEach(placeCar);

  return {
    colliders, lampSpots, moon, power, buildings, helipad, makeCar, carColors,
    update(dt, focus, avoid) {
      for (const car of cars) {
        // freia se alguém está logo à frente na faixa
        let want = car.speed;
        const ax = car.g.position.x, az = car.g.position.z, fx = car.horiz ? car.dir : 0, fz = car.horiz ? 0 : car.dir;
        for (const p of avoid) { const dx = p.x - ax, dz = p.z - az, ahead = dx * fx + dz * fz, lat = Math.abs(dx * fz - dz * fx); if (ahead > 0 && ahead < 9 && lat < 1.6) { want = 0; break; } }
        car.cur += (want - car.cur) * Math.min(1, dt * 3);
        car.s += car.dir * car.cur * dt;
        if (car.s > HALF + 20) car.s = -HALF - 20; if (car.s < -HALF - 20) car.s = HALF + 20;
        placeCar(car);
      }
      if (power.userData.coils) { const t = performance.now() / 1000; for (const [i, c] of power.userData.coils.entries()) { const k = 0.75 + 0.25 * Math.sin(t * 3.1 + i * 2) + (Math.random() < 0.02 ? 0.8 : 0); c.L.intensity = 10 * k * (power.userData.level ?? 1); c.orb.scale.setScalar(0.9 + 0.2 * k); } }
      if (moon.castShadow && focus) { moon.position.set(focus.x - 60, 90, focus.z + 40); moon.target.position.set(focus.x, 0, focus.z); moon.target.updateMatrixWorld(); }
    },
  };
}
