// Avatar 3D gerado em código (three.js). Corpo, cabelo, rosto, roupas e acessórios
// vêm de um objeto de configuração simples (salvo em profiles.avatar).
// Identidade de gênero NÃO decide o corpo: qualquer pessoa usa qualquer combinação.
import * as THREE from 'three';
import { hash, rng } from '../domain/data.js';
import { faceMesh } from './face.js';

export const SKIN = ['#f7dcc8', '#efc3a4', '#e0aa80', '#c98d5e', '#a86b43', '#8a5232', '#6a3c25', '#45281a'];
export const HAIR_COLORS = ['#141414', '#3b2416', '#6a4426', '#a8723f', '#e2c48d', '#b5462e', '#d6d6d6', '#7f5af0', '#2ec4b6', '#ff5d8f'];
export const CLOTH_COLORS = ['#e9edf7', '#1c2133', '#5fd4c4', '#ff7d6b', '#b79cff', '#ffc477', '#3d7bd9', '#2f8f5b', '#c23b5a', '#8e98b3'];
export const EYE_COLORS = ['#3a2414', '#6b4423', '#3f6e9e', '#4f7f3f', '#7a7a7a'];

export const OPTIONS = {
  hair: [['careca', 'Careca'], ['raspado', 'Raspado'], ['curto', 'Curto'], ['franja', 'Franja'], ['medio', 'Médio'], ['longo', 'Longo'], ['coque', 'Coque'], ['afro', 'Black power'], ['trancas', 'Tranças'], ['moicano', 'Moicano']],
  facial: [['nenhum', 'Nenhum'], ['bigode', 'Bigode'], ['cavanhaque', 'Cavanhaque'], ['barba_curta', 'Barba curta'], ['barba_cheia', 'Barba cheia']],
  top: [['camiseta', 'Camiseta'], ['regata', 'Regata'], ['cropped', 'Cropped'], ['moletom', 'Moletom'], ['jaqueta', 'Jaqueta'], ['camisa', 'Camisa social']],
  bottom: [['calca', 'Calça'], ['bermuda', 'Bermuda'], ['saia', 'Saia'], ['vestido', 'Vestido']],
  shoes: [['tenis', 'Tênis'], ['bota', 'Bota'], ['sandalia', 'Sandália']],
  glasses: [['nenhum', 'Nenhum'], ['redondo', 'Redondos'], ['quadrado', 'Quadrados'], ['escuro', 'Escuros']],
  hat: [['nenhum', 'Nenhum'], ['bone', 'Boné'], ['gorro', 'Gorro']],
};

export const DEFAULT = {
  v: 1, style: 'realista', shape: 0, muscle: 0.5, bust: 0.5, belly: 0, headSize: 0.5, faceShape: 'padrao',
  height: 0.5, weight: 0.45, curves: 0.45, shoulders: 0.5,
  skin: 2, eyes: EYE_COLORS[0],
  hair: 'curto', hairColor: HAIR_COLORS[1], facial: 'nenhum', facialColor: '',
  top: 'camiseta', topColor: CLOTH_COLORS[2], bottom: 'calca', bottomColor: CLOTH_COLORS[1],
  shoes: 'tenis', shoesColor: CLOTH_COLORS[0], glasses: 'nenhum', hat: 'nenhum', hatColor: CLOTH_COLORS[3], earrings: false,
};

// Pontos de partida rápidos. São só atalhos de corpo e estilo; tudo continua editável.
export const PRESETS = [
  ['Base A', { style: 'realista', shape: 0, height: 0.55, weight: 0.45, muscle: 0.55, curves: 0.4, shoulders: 0.55, bust: 0.5, hair: 'curto', top: 'camiseta', bottom: 'calca' }],
  ['Base B', { style: 'realista', shape: 1, height: 0.45, weight: 0.42, muscle: 0.45, curves: 0.6, shoulders: 0.45, bust: 0.5, hair: 'longo', top: 'regata', bottom: 'saia' }],
  ['Estilizado', { style: 'estilizado', height: 0.5, weight: 0.4, curves: 0.5, shoulders: 0.5, hair: 'medio', top: 'moletom', bottom: 'calca' }],
];
export const FACE_SHAPES = [['padrao', 'Padrão'], ['oval', 'Oval'], ['redondo', 'Redondo'], ['quadrado', 'Quadrado']];

const pick = (r, a) => a[Math.floor(r() * a.length)];
export function randomAvatar(seed) {
  const r = rng(hash(String(seed) + 'avatar'));
  const ids = (k) => OPTIONS[k].map(o => o[0]);
  const hair = pick(r, ids('hair'));
  return normalize({
    style: 'realista', shape: r() < 0.5 ? r() * 0.25 : 0.75 + r() * 0.25, muscle: 0.3 + r() * 0.4, bust: 0.3 + r() * 0.4, belly: r() < 0.2 ? r() * 0.6 : 0, headSize: 0.4 + r() * 0.2, faceShape: pick(r, ['padrao', 'oval', 'redondo', 'quadrado']),
    height: 0.2 + r() * 0.6, weight: 0.15 + r() * 0.7, curves: r(), shoulders: 0.2 + r() * 0.6,
    skin: Math.floor(r() * SKIN.length), eyes: pick(r, EYE_COLORS),
    hair, hairColor: pick(r, HAIR_COLORS.slice(0, r() < 0.85 ? 7 : 10)),
    facial: r() < 0.3 ? pick(r, ids('facial').slice(1)) : 'nenhum', facialColor: '',
    top: pick(r, ids('top')), topColor: pick(r, CLOTH_COLORS), bottom: pick(r, ids('bottom')), bottomColor: pick(r, CLOTH_COLORS),
    shoes: pick(r, ids('shoes')), shoesColor: pick(r, CLOTH_COLORS),
    glasses: r() < 0.25 ? pick(r, ids('glasses').slice(1)) : 'nenhum', hat: r() < 0.15 ? pick(r, ids('hat').slice(1)) : 'nenhum',
    hatColor: pick(r, CLOTH_COLORS), earrings: r() < 0.3,
  });
}

const clamp01 = (n, d) => (typeof n === 'number' && isFinite(n) ? Math.max(0, Math.min(1, n)) : d);
const hex = (c, d) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : d);
const opt = (k, v) => (OPTIONS[k].some(o => o[0] === v) ? v : DEFAULT[k]);
// Aceita qualquer coisa vinda do banco e devolve uma configuração válida.
export function normalize(c = {}) {
  return {
    v: 1, style: c.style === 'estilizado' ? 'estilizado' : 'realista', shape: clamp01(c.shape, DEFAULT.shape), muscle: clamp01(c.muscle, DEFAULT.muscle), bust: clamp01(c.bust, DEFAULT.bust),
    belly: clamp01(c.belly, DEFAULT.belly), headSize: clamp01(c.headSize, DEFAULT.headSize), faceShape: ['padrao', 'oval', 'redondo', 'quadrado'].includes(c.faceShape) ? c.faceShape : 'padrao',
    height: clamp01(c.height, DEFAULT.height), weight: clamp01(c.weight, DEFAULT.weight), curves: clamp01(c.curves, DEFAULT.curves), shoulders: clamp01(c.shoulders, DEFAULT.shoulders),
    skin: Number.isInteger(c.skin) && c.skin >= 0 && c.skin < SKIN.length ? c.skin : DEFAULT.skin, eyes: hex(c.eyes, DEFAULT.eyes),
    hair: opt('hair', c.hair), hairColor: hex(c.hairColor, DEFAULT.hairColor), facial: opt('facial', c.facial), facialColor: hex(c.facialColor, ''),
    top: opt('top', c.top), topColor: hex(c.topColor, DEFAULT.topColor), bottom: opt('bottom', c.bottom), bottomColor: hex(c.bottomColor, DEFAULT.bottomColor),
    shoes: opt('shoes', c.shoes), shoesColor: hex(c.shoesColor, DEFAULT.shoesColor), glasses: opt('glasses', c.glasses), hat: opt('hat', c.hat), hatColor: hex(c.hatColor, DEFAULT.hatColor),
    earrings: !!c.earrings,
    skinColor: hex(c.skinColor, ''),
    face: validFace(c.face),
  };
}
const FACE_URL = /^(blob:|https:\/\/lvnwsuwiemengtggujez\.supabase\.co\/storage\/v1\/object\/public\/media\/)/;
function validFace(f) { return f && typeof f.img === 'string' && FACE_URL.test(f.img) && typeof f.pts === 'string' && f.pts.length > 3000 && f.pts.length < 4600 ? { img: f.img, pts: f.pts } : null; }
export const hasAvatar = (c) => c && typeof c === 'object' && Object.keys(c).length > 0;

/* ---------- construção ---------- */
const mats = new Map();
function mat(color, opts = {}) {
  const k = color + JSON.stringify(opts);
  if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.02, ...opts }));
  return mats.get(k);
}
const geos = new Map();
function geo(key, make) { if (!geos.has(key)) geos.set(key, make()); return geos.get(key); }
const r3 = (n) => Math.round(n * 1000) / 1000;
function mesh(g, m, x = 0, y = 0, z = 0) { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; return o; }
function capsule(radius, length) { return geo(`cap${r3(radius)}_${r3(length)}`, () => new THREE.CapsuleGeometry(radius, length, 5, 12)); }
function sphere(radius, ps = 0, pl = Math.PI * 2, ts = 0, tl = Math.PI) { return geo(`sph${r3(radius)}_${r3(ps)}_${r3(pl)}_${r3(ts)}_${r3(tl)}`, () => new THREE.SphereGeometry(radius, 28, 18, ps, pl, ts, tl)); }
function mixHex(a, b, t) { return '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString(); }

// Perfil do tronco: raio por altura relativa (0 = quadril, 1 = ombro).
function torsoProfile(c, W) {
  const hip = 0.15 * W * (1 + c.curves * 0.2), waist = 0.128 * W * (1 - c.curves * 0.12) + 0.01 * c.weight;
  const chest = 0.15 * W * (1 + c.curves * 0.06), sh = 0.155 * (0.82 + c.shoulders * 0.36) * (0.85 + W * 0.2);
  const pts = [[0, hip * 0.86], [0.1, hip], [0.34, waist], [0.62, chest], [0.86, sh], [0.97, sh * 0.62], [1, 0.07]];
  return (t) => {
    for (let i = 1; i < pts.length; i++) if (t <= pts[i][0]) {
      const [t0, a] = pts[i - 1], [t1, b] = pts[i], k = (t - t0) / (t1 - t0), s = k * k * (3 - 2 * k);
      return a + (b - a) * s;
    }
    return pts[pts.length - 1][1];
  };
}
function lathe(rf, T, from, to) {
  const pts = [], n = 10;
  if (from === 0) pts.push(new THREE.Vector2(0.001, 0));
  for (let i = 0; i <= n; i++) { const t = from + (to - from) * i / n; pts.push(new THREE.Vector2(rf(t), t * T)); }
  if (to === 1) pts.push(new THREE.Vector2(0.001, T));
  return new THREE.LatheGeometry(pts, 26);
}

export function buildAvatar(input) {
  const c = normalize(input);
  const skin = c.skinColor || SKIN[c.skin], hairC = c.hairColor, faceHairC = c.facialColor || hairC;
  const hs = 0.88 + c.height * 0.24, W = 0.74 + c.weight * 0.72;
  const shoeH = c.shoes === 'bota' ? 0.1 : c.shoes === 'sandalia' ? 0.03 : 0.06;
  const legLen = 0.78 * hs, hipY = legLen + shoeH, T = 0.56 * hs, shY = hipY + T;
  const headR = 0.142 * (0.96 + hs * 0.04);
  const isDress = c.bottom === 'vestido';
  const topCol = isDress ? c.bottomColor : c.topColor;
  const rf = torsoProfile(c, W);

  const root = new THREE.Group(); root.name = 'avatar';
  const body = new THREE.Group(); root.add(body);

  // tronco em três faixas: quadril (parte de baixo), barriga e peito (parte de cima)
  const lowerM = mat(isDress ? c.bottomColor : c.bottomColor), bellyM = mat(c.top === 'cropped' && !isDress ? skin : topCol), chestM = mat(topCol);
  for (const [a, b, m] of [[0, 0.14, lowerM], [0.14, 0.42, bellyM], [0.42, 1, chestM]]) {
    const t = mesh(lathe(rf, T, a, b), m, 0, hipY, 0); t.scale.z = 0.7 + c.weight * 0.08; body.add(t);
  }
  // pescoço e detalhes da roupa
  body.add(mesh(capsule(0.045 * (0.9 + W * 0.15), 0.06), mat(skin), 0, shY + 0.03, 0));
  if (c.top === 'moletom' && !isDress) { const hood = mesh(geo('hood', () => new THREE.TorusGeometry(0.085, 0.035, 10, 24)), mat(topCol), 0, shY + 0.005, -0.015); hood.rotation.x = Math.PI / 2; body.add(hood); }
  if ((c.top === 'camisa' || c.top === 'jaqueta') && !isDress) {
    const col = mesh(geo('collar', () => new THREE.TorusGeometry(0.06, 0.016, 8, 20)), mat(c.top === 'camisa' ? '#f2f4f8' : mixHex(topCol, '#000', 0.25)), 0, shY - 0.005, 0); col.rotation.x = Math.PI / 2; body.add(col);
    const zip = mesh(geo('zip' + r3(T), () => new THREE.BoxGeometry(0.012, T * 0.8, 0.01)), mat(c.top === 'camisa' ? '#f2f4f8' : '#d0d4dc'), 0, hipY + T * 0.5, rf(0.5) * (0.7 + c.weight * 0.08) + 0.002); body.add(zip);
  }

  // saia / vestido
  if (c.bottom === 'saia' || isDress) {
    const len = (isDress ? 0.46 : 0.3) * hs, rt = rf(0.08) * 1.02, rb = rt * (isDress ? 1.75 : 1.55);
    const sk = mesh(geo(`skirt${r3(rt)}_${r3(rb)}_${r3(len)}`, () => new THREE.CylinderGeometry(rt, rb, len, 26, 1, true)), mat(c.bottomColor, { side: THREE.DoubleSide }), 0, hipY + 0.03 - len / 2, 0);
    sk.scale.z = 0.8; body.add(sk);
  }

  // braços: pivô no ombro, cotovelo dobrável
  const armR = 0.043 * Math.pow(W, 0.8), up = 0.29 * hs, lo = 0.27 * hs;
  const sleeve = isDress || c.top === 'regata' ? 'none' : (c.top === 'camiseta' || c.top === 'cropped') ? 'short' : 'long';
  const arms = [];
  for (const s of [-1, 1]) {
    const shoulder = new THREE.Group(); shoulder.position.set(s * (rf(0.86) * 0.96 + armR * 0.25), shY - 0.05, 0);
    const upper = mesh(capsule(armR, up), mat(sleeve === 'long' ? topCol : skin), 0, -up / 2 - armR * 0.3, 0); shoulder.add(upper);
    if (sleeve === 'short') shoulder.add(mesh(capsule(armR * 1.18, up * 0.32), mat(topCol), 0, -up * 0.18, 0));
    const elbow = new THREE.Group(); elbow.position.y = -up - armR * 0.5; shoulder.add(elbow);
    elbow.add(mesh(capsule(armR * 0.9, lo), mat(sleeve === 'long' ? topCol : skin), 0, -lo / 2, 0));
    elbow.add(mesh(sphere(armR * 1.15), mat(skin), 0, -lo - armR * 0.6, 0));
    shoulder.rotation.z = s * (0.07 + c.weight * 0.05);
    body.add(shoulder); arms.push({ shoulder, elbow, s });
  }

  // pernas: pivô no quadril, joelho dobrável
  const thighR = 0.066 * Math.pow(W, 0.9), shinR = 0.05 * Math.pow(W, 0.85), th = legLen * 0.48, sh = legLen * 0.46;
  const legM = c.bottom === 'calca' ? mat(c.bottomColor) : mat(skin);
  const thighM = c.bottom === 'calca' || c.bottom === 'bermuda' ? mat(c.bottomColor) : mat(skin);
  const legs = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(s * rf(0.05) * 0.48, hipY, 0);
    hip.add(mesh(capsule(thighR, th), thighM, 0, -th / 2, 0));
    const knee = new THREE.Group(); knee.position.y = -th - thighR * 0.4; hip.add(knee);
    knee.add(mesh(capsule(shinR, sh), legM, 0, -sh / 2, 0));
    const foot = new THREE.Group(); foot.position.y = -sh - shinR * 0.4 - shoeH / 2 + 0.01; knee.add(foot);
    const shoeM = mat(c.shoes === 'sandalia' ? '#5a3d2b' : c.shoesColor);
    if (c.shoes === 'sandalia') { foot.add(mesh(geo('sole', () => new THREE.BoxGeometry(0.1, 0.025, 0.25)), shoeM, 0, -0.01, 0.04)); foot.add(mesh(sphere(shinR * 0.95), mat(skin), 0, 0.02, 0.05)); }
    else foot.add(mesh(geo('shoe' + c.shoes, () => { const g = new THREE.BoxGeometry(0.11, shoeH + 0.02, 0.26, 2, 1, 2); return g; }), shoeM, 0, 0, 0.045));
    if (c.shoes === 'tenis') foot.add(mesh(geo('stripe', () => new THREE.BoxGeometry(0.114, 0.012, 0.2)), mat('#ffffff'), 0, -0.02, 0.05));
    body.add(hip); legs.push({ hip, knee, s });
  }

  // cabeça
  const head = new THREE.Group(); head.position.y = shY + 0.07 + headR; body.add(head);
  const skull = mesh(sphere(headR), mat(skin)); skull.scale.set(1, 1.08, 1); head.add(skull);
  const photoFace = c.face ? faceMesh(c.face, headR) : null;
  if (photoFace) head.add(photoFace);
  for (const s of [-1, 1]) {
    head.add(mesh(sphere(headR * 0.2), mat(skin), s * headR * 0.98, 0, 0));
    if (photoFace) { if (c.earrings) { const e = mesh(geo('ear', () => new THREE.TorusGeometry(headR * 0.1, headR * 0.022, 6, 14)), mat('#ffc477', { metalness: 0.8, roughness: 0.25 }), s * headR * 1.0, -headR * 0.3, 0); e.rotation.y = Math.PI / 2; head.add(e); } continue; }
    head.add(mesh(sphere(headR * 0.17), mat('#f7f7f2', { roughness: 0.3 }), s * headR * 0.36, headR * 0.06, headR * 0.86));
    head.add(mesh(sphere(headR * 0.095), mat(c.eyes, { roughness: 0.2 }), s * headR * 0.36, headR * 0.06, headR * 1.0));
    const brow = mesh(geo('brow', () => new THREE.BoxGeometry(headR * 0.36, headR * 0.06, headR * 0.06)), mat(hairC), s * headR * 0.36, headR * 0.3, headR * 0.92); brow.rotation.z = -s * 0.08; head.add(brow);
    if (c.earrings) { const e = mesh(geo('ear', () => new THREE.TorusGeometry(headR * 0.1, headR * 0.022, 6, 14)), mat('#ffc477', { metalness: 0.8, roughness: 0.25 }), s * headR * 1.0, -headR * 0.3, 0); e.rotation.y = Math.PI / 2; head.add(e); }
  }
  if (!photoFace) head.add(mesh(sphere(headR * 0.13), mat(mixHex(skin, '#7a4a3a', 0.15)), 0, -headR * 0.12, headR * 1.02));
  const hasBeard = c.facial === 'barba_curta' || c.facial === 'barba_cheia';
  const mouth = mesh(geo('mouth', () => new THREE.TorusGeometry(headR * 0.22, headR * 0.035, 6, 16, Math.PI)), mat('#8a3f3f'), 0, -headR * 0.36, headR * (hasBeard ? 1.14 : 0.93));
  mouth.rotation.z = Math.PI; if (!photoFace) head.add(mouth);

  // cabelo
  const hm = mat(hairC), tall = (m) => { m.scale.y = 1.09; return m; };
  const cap = (rs, tl) => tall(mesh(sphere(headR * rs, 0, Math.PI * 2, 0, Math.PI * tl), hm));
  const back = (rs, tl) => tall(mesh(sphere(headR * rs, Math.PI, Math.PI, 0, Math.PI * tl), hm));
  const add = (...o) => o.forEach(x => { if (x.scale.y === 1 && x.geometry.type === 'SphereGeometry' && x.position.y === 0) x.scale.y = 1.09; head.add(x); });
  switch (c.hair) {
    case 'raspado': add(mesh(sphere(headR * 1.015, 0, Math.PI * 2, 0, Math.PI * 0.46), mat(mixHex(hairC, skin, 0.45)))); break;
    case 'curto': add(cap(1.06, 0.34), back(1.05, 0.7)); break;
    case 'franja': add(cap(1.06, 0.34), back(1.05, 0.7), mesh(sphere(headR * 1.09, 0.15 * Math.PI, 0.7 * Math.PI, 0.26 * Math.PI, 0.14 * Math.PI), hm)); break;
    case 'medio': add(cap(1.07, 0.36), back(1.07, 0.8), mesh(sphere(headR * 1.08, 0.75 * Math.PI, 1.5 * Math.PI, 0.38 * Math.PI, 0.36 * Math.PI), hm)); break;
    case 'longo': {
      add(cap(1.07, 0.36), back(1.08, 0.82), mesh(sphere(headR * 1.08, 0.78 * Math.PI, 1.44 * Math.PI, 0.38 * Math.PI, 0.4 * Math.PI), hm));
      const slab = mesh(capsule(headR * 0.78, 0.26 * hs), hm, 0, -headR * 1.25, -headR * 0.52); slab.scale.z = 0.42; head.add(slab); break;
    }
    case 'coque': add(cap(1.04, 0.36), back(1.04, 0.72), mesh(sphere(headR * 0.42), hm, 0, headR * 0.8, -headR * 0.62)); break;
    case 'afro': { const a = mesh(sphere(headR * 1.38), hm, 0, headR * 0.38, -headR * 0.5); a.scale.set(1.06, 1, 1); add(a); break; }
    case 'trancas': {
      add(cap(1.05, 0.36), back(1.05, 0.72));
      for (const s of [-1, 1]) { const b = mesh(capsule(headR * 0.16, 0.34 * hs), hm, s * headR * 0.62, -headR * 1.45, -headR * 0.3); b.rotation.z = s * 0.08; head.add(b); }
      break;
    }
    case 'moicano': add(mesh(sphere(headR * 1.012, 0, Math.PI * 2, 0, Math.PI * 0.46), mat(mixHex(hairC, skin, 0.55))), mesh(geo('mohawk', () => new THREE.BoxGeometry(headR * 0.36, headR * 0.7, headR * 1.9)), hm, 0, headR * 0.98, -headR * 0.1)); break;
    default: break;
  }

  // barba e bigode
  const fm = mat(faceHairC);
  if (c.facial === 'bigode' || c.facial === 'cavanhaque') { const m = mesh(capsule(headR * 0.085, headR * 0.36), fm, 0, -headR * 0.25, headR * 1.0); m.rotation.z = Math.PI / 2; head.add(m); }
  if (c.facial === 'cavanhaque') head.add(mesh(geo('goatee', () => new THREE.BoxGeometry(headR * 0.32, headR * 0.34, headR * 0.2)), fm, 0, -headR * 0.72, headR * 0.82));
  if (hasBeard) {
    const full = c.facial === 'barba_cheia';
    const b = mesh(sphere(headR * (full ? 1.12 : 1.04), -0.08 * Math.PI, 1.16 * Math.PI, (full ? 0.52 : 0.58) * Math.PI, (full ? 0.46 : 0.36) * Math.PI), fm); b.scale.set(1, full ? 1.12 : 1.08, 1); head.add(b);
    const m = mesh(capsule(headR * 0.07, headR * 0.34), fm, 0, -headR * 0.24, headR * 1.0); m.rotation.z = Math.PI / 2; head.add(m);
  }

  // óculos
  if (c.glasses !== 'nenhum') {
    const frame = mat(c.glasses === 'escuro' ? '#111' : '#1c1c1c', { metalness: 0.4, roughness: 0.3 });
    const seg = c.glasses === 'quadrado' ? 4 : 18;
    for (const s of [-1, 1]) {
      const ring = mesh(geo('gl' + seg, () => new THREE.TorusGeometry(headR * 0.24, headR * 0.035, 6, seg)), frame, s * headR * 0.36, headR * 0.06, headR * 1.08);
      if (seg === 4) ring.rotation.z = Math.PI / 4; head.add(ring);
      if (c.glasses === 'escuro') head.add(mesh(geo('lens', () => new THREE.CircleGeometry(headR * 0.23, 18)), mat('#0b0b10', { roughness: 0.1, metalness: 0.6 }), s * headR * 0.36, headR * 0.06, headR * 1.075));
    }
    head.add(mesh(geo('bridge', () => new THREE.BoxGeometry(headR * 0.26, headR * 0.035, headR * 0.035)), frame, 0, headR * 0.1, headR * 1.08));
  }

  // chapéu
  if (c.hat === 'bone') {
    const big = c.hair === 'afro' ? 1.4 : 1.12;
    head.add(mesh(sphere(headR * big, 0, Math.PI * 2, 0, Math.PI * 0.5), mat(c.hatColor), 0, headR * (c.hair === 'afro' ? 0.45 : 0.05), c.hair === 'afro' ? -headR * 0.35 : 0));
    const brim = mesh(geo('brim', () => new THREE.CylinderGeometry(headR * 0.75, headR * 0.75, headR * 0.06, 20, 1, false, 0, Math.PI)), mat(c.hatColor), 0, headR * 0.12, headR * 0.72); brim.rotation.y = -Math.PI / 2; head.add(brim);
  } else if (c.hat === 'gorro') {
    const big = c.hair === 'afro' ? 1.42 : 1.14;
    head.add(mesh(sphere(headR * big, 0, Math.PI * 2, 0, Math.PI * 0.55), mat(c.hatColor), 0, headR * (c.hair === 'afro' ? 0.45 : 0.04), c.hair === 'afro' ? -headR * 0.35 : 0));
    const band = mesh(geo('band' + big, () => new THREE.TorusGeometry(headR * big * 0.98, headR * 0.09, 8, 28)), mat(mixHex(c.hatColor, '#000', 0.2)), 0, headR * 0.02 + (c.hair === 'afro' ? headR * 0.12 : 0), 0); band.rotation.x = Math.PI / 2; head.add(band);
  }

  const height = head.position.y + headR * 1.3;
  let phase = Math.random() * 6.28, walk = 0, t = 0;
  return {
    group: root, height, config: c,
    // speed: 0 parado, 1 andando
    update(dt, speed = 0) {
      t += dt; walk += (speed - walk) * Math.min(1, dt * 8);
      phase += dt * (2.2 + 6.4 * walk);
      const sw = Math.sin(phase), k = walk;
      legs.forEach(({ hip, knee, s }) => { const a = sw * s; hip.rotation.x = a * 0.62 * k; knee.rotation.x = Math.max(0, -Math.sin(phase * 1 + (s > 0 ? 0 : Math.PI))) * 0.9 * k; });
      arms.forEach(({ shoulder, elbow, s }) => { shoulder.rotation.x = -sw * s * 0.55 * k + Math.sin(t * 1.3 + s) * 0.03 * (1 - k); elbow.rotation.x = -0.25 - 0.25 * k; });
      body.position.y = Math.abs(Math.cos(phase)) * 0.035 * k + Math.sin(t * 2) * 0.004 * (1 - k);
      head.rotation.y = Math.sin(t * 0.5) * 0.12 * (1 - k);
    },
  };
}
