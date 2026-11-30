// Rosto do avatar a partir de uma foto.
// O reconhecimento roda no próprio navegador (MediaPipe Face Landmarker): 478 pontos do rosto
// com profundidade. Esses pontos viram uma malha 3D, texturizada com a própria foto e
// encaixada na cabeça do avatar. A foto não é enviada a nenhum serviço de reconhecimento.
import * as THREE from 'three';
import Delaunator from 'delaunator';

const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
// Contorno do rosto (ordem do MediaPipe), usado para a máscara de borda suave.
export const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const CHEEKS = [50, 280, 101, 330, 205, 425, 36, 266];

let landmarker = null;
async function getLandmarker(onStatus) {
  if (landmarker) return landmarker;
  onStatus && onStatus('Preparando o reconhecimento de rosto (só na primeira vez)…');
  const load = new Function('u', 'return import(u)');
  const { FaceLandmarker, FilesetResolver } = await load(`${MP}/vision_bundle.mjs`);
  const files = await FilesetResolver.forVisionTasks(`${MP}/wasm`);
  landmarker = await FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL }, runningMode: 'IMAGE', numFaces: 1 });
  return landmarker;
}

// Recebe um arquivo de imagem, encontra o rosto e devolve: recorte quadrado 512x512 (JPEG),
// pontos normalizados ao recorte e a cor média da pele.
export async function analyzePhoto(file, onStatus) {
  const lm = await getLandmarker(onStatus);
  onStatus && onStatus('Procurando o rosto na foto…');
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const max = 1280, k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const src = document.createElement('canvas'); src.width = Math.round(bmp.width * k); src.height = Math.round(bmp.height * k);
  src.getContext('2d').drawImage(bmp, 0, 0, src.width, src.height);
  const res = lm.detect(src);
  const pts = res.faceLandmarks && res.faceLandmarks[0];
  if (!pts) throw new Error('Não encontrei um rosto na foto. Use uma foto de frente, com o rosto bem iluminado.');
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
  for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  const W = src.width, H = src.height, cx = (x0 + x1) / 2 * W, cy = (y0 + y1) / 2 * H;
  const side = Math.max((x1 - x0) * W, (y1 - y0) * H) * 1.5;
  const sx = cx - side / 2, sy = cy - side / 2;
  const out = document.createElement('canvas'); out.width = out.height = 512; const c = out.getContext('2d');
  c.fillStyle = '#000'; c.fillRect(0, 0, 512, 512); c.drawImage(src, sx, sy, side, side, 0, 0, 512, 512);
  const local = pts.map(p => [(p.x * W - sx) / side, (p.y * H - sy) / side, (p.z * W) / side]);
  // cor da pele: média em volta das bochechas
  let r = 0, g = 0, b = 0, n = 0;
  for (const i of CHEEKS) {
    const px = Math.round(local[i][0] * 512), py = Math.round(local[i][1] * 512);
    const d = c.getImageData(Math.max(0, px - 6), Math.max(0, py - 6), 12, 12).data;
    for (let j = 0; j < d.length; j += 4) { r += d[j]; g += d[j + 1]; b += d[j + 2]; n++; }
  }
  const hex = '#' + [r, g, b].map(v => Math.round(v / n).toString(16).padStart(2, '0')).join('');
  const blob = await new Promise(res2 => out.toBlob(res2, 'image/jpeg', 0.88));
  return { blob, url: URL.createObjectURL(blob), pts: encodePts(local), skin: hex };
}

// 478 pontos x 3 coordenadas em Int16, em base64 (~3,8 KB): cabe na configuração do avatar.
export function encodePts(local) {
  const a = new Int16Array(local.length * 3);
  local.forEach((p, i) => { a[i * 3] = Math.round(p[0] * 30000); a[i * 3 + 1] = Math.round(p[1] * 30000); a[i * 3 + 2] = Math.max(-32000, Math.min(32000, Math.round(p[2] * 30000))); });
  let s = ''; const u8 = new Uint8Array(a.buffer); for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s);
}
export function decodePts(b64) {
  try {
    const s = atob(b64), u8 = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
    const a = new Int16Array(u8.buffer); if (a.length < 468 * 3) return null;
    const out = []; for (let i = 0; i < a.length; i += 3) out.push([a[i] / 30000, a[i + 1] / 30000, a[i + 2] / 30000]);
    return out;
  } catch (e) { return null; }
}

const textures = new Map();
// Textura da foto com a borda do rosto esfumada, para fundir com a pele do avatar.
function faceTexture(url, pts, onReady) {
  const key = url;
  if (textures.has(key)) { const t = textures.get(key); if (t.ready) onReady(); else t.wait.push(onReady); return t.tex; }
  const cv = document.createElement('canvas'); cv.width = cv.height = 512;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const entry = { tex, ready: false, wait: [onReady] }; textures.set(key, entry);
  const img = new Image(); img.crossOrigin = 'anonymous';
  img.onload = () => {
    const c = cv.getContext('2d');
    c.drawImage(img, 0, 0, 512, 512);
    const m = document.createElement('canvas'); m.width = m.height = 512; const mc = m.getContext('2d');
    mc.filter = 'blur(14px)'; mc.fillStyle = '#fff'; mc.beginPath();
    OVAL.forEach((i, j) => { const cx = 256 + (pts[i][0] * 512 - 256) * 0.93, cy = 256 + (pts[i][1] * 512 - 256) * 0.93; j ? mc.lineTo(cx, cy) : mc.moveTo(cx, cy); });
    mc.closePath(); mc.fill();
    c.globalCompositeOperation = 'destination-in'; c.drawImage(m, 0, 0); c.globalCompositeOperation = 'source-over';
    tex.needsUpdate = true; entry.ready = true; entry.wait.forEach(f => f()); entry.wait = [];
  };
  img.onerror = () => { entry.ready = true; };
  img.src = url;
  return tex;
}

const tris = new Map();
// Malha do rosto encaixada na frente da cabeça (esfera de raio R, achatada em Y por sy).
export function faceMesh(face, R, sy = 1.08) {
  const pts = decodePts(face.pts); if (!pts) return null;
  let idx = tris.get(face.pts.length + face.pts.slice(0, 40));
  if (!idx) { idx = Delaunator.from(pts.map(p => [p[0], p[1]])).triangles; tris.set(face.pts.length + face.pts.slice(0, 40), idx); }
  // escala: distância entre as têmporas (234 e 454) ocupa ~1,55 R
  const L = pts[234], Rt = pts[454], width = Math.hypot(Rt[0] - L[0], Rt[1] - L[1]) || 0.4;
  const s = (R * 1.55) / width, cx = (L[0] + Rt[0]) / 2, cy = pts[168][1] * 0.6 + pts[1][1] * 0.4;
  const ovalZ = OVAL.reduce((a, i) => a + pts[i][2], 0) / OVAL.length;
  const pos = new Float32Array(pts.length * 3), uv = new Float32Array(pts.length * 2);
  pts.forEach((p, i) => {
    let x = (p[0] - cx) * s, y = -(p[1] - cy) * s + R * 0.04;
    const ny = y / sy, rr = Math.min(R * R * 0.995, x * x + ny * ny);
    const surf = Math.sqrt(R * R - rr) + R * 0.012;
    const relief = (ovalZ - p[2]) * s * 0.75; // nariz e boca para frente, contorno na superfície
    pos.set([x, y, surf + Math.max(-R * 0.05, relief)], i * 3);
    uv.set([p[0], 1 - p[1]], i * 2);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(Array.from(idx)); g.computeVertexNormals();
  // a triangulação vem da imagem (eixo Y para baixo): garante a face voltada para fora
  const m = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0, transparent: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
  m.map = faceTexture(face.img, pts, () => { m.needsUpdate = true; });
  const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 1;
  return mesh;
}
