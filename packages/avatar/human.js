// Avatar realista a partir da malha MakeHuman (CC0), com controles de forma, esqueleto e roupas.
// As formas são combinadas no processador uma vez por avatar (sem custo por quadro),
// e o esqueleto é posicionado conforme a forma final. A caminhada é procedural.
import * as THREE from 'three';
import { SKIN, normalize } from './avatar.js';

let DATA = null, loading = null;
const BASE = (typeof location !== 'undefined' ? location.origin : '') + '/assets/';
export const humanReady = () => !!DATA;
export function loadHuman() {
  if (DATA) return Promise.resolve(DATA);
  if (loading) return loading;
  loading = Promise.all([fetch(BASE + 'human.json').then(r => r.json()), fetch(BASE + 'human.bin').then(r => r.arrayBuffer()),
    new Promise((res) => { const t = new THREE.TextureLoader().load(BASE + 'human-regioes.png', res, undefined, () => res(null)); })])
    .then(([meta, buf, regions]) => {
      const f32 = (k) => new Float32Array(buf, meta[k][0], meta[k][1]);
      const u8 = (k) => new Uint8Array(buf, meta[k][0], meta[k][1]);
      const d = {
        meta, n: meta.verts, pos: f32('position'), uv: new THREE.BufferAttribute(f32('uv'), 2),
        index: new Uint16Array(buf, meta.index[0], meta.index[1]), skinIndex: new THREE.Uint8BufferAttribute(u8('skinIndex'), 4),
        skinWeight: new THREE.Uint8BufferAttribute(u8('skinWeight'), 4, true), obj: new Uint16Array(buf, meta.objIndex[0], meta.objIndex[1]),
        lips: u8('lips'), regions, morph: {},
      };
      meta.morphs.forEach((m, i) => { d.morph[m.name] = { q: new Int16Array(buf, m.offset, meta.verts * 3), s: m.scale, i }; });
      // osso dominante por vértice e índices por parte
      d.domBone = new Uint8Array(d.n); const si = u8('skinIndex'), sw = u8('skinWeight');
      for (let v = 0; v < d.n; v++) { let best = 0; for (let k = 1; k < 4; k++) if (sw[v * 4 + k] > sw[v * 4 + best]) best = k; d.domBone[v] = si[v * 4 + best]; }
      d.boneIdx = Object.fromEntries(meta.bones.map((b, i) => [b.name, i]));
      d.partIndex = (name) => { const [s, c] = meta.parts[name]; return d.index.subarray(s, s + c); };
      if (regions) { regions.colorSpace = THREE.NoColorSpace; regions.flipY = true; }
      DATA = d; return d;
    });
  return loading;
}

const sat = (x) => Math.max(0, Math.min(1, x));
// Converte a configuração do avatar em pesos dos alvos de forma.
function influences(c) {
  const g = c.shape, a = 1 - g, w = {};
  const split = (v, up, down, k = 1) => { const t = (v - 0.5) * 2; if (t > 0) w[up] = (w[up] || 0) + t * k; else w[down] = (w[down] || 0) - t * k; };
  w.corpoB = g;
  for (const [key, f] of [['A', a], ['B', g]]) {
    if (f <= 0) continue;
    const t = (c.weight - 0.5) * 2; w[t > 0 ? `peso+${key}` : `peso-${key}`] = Math.abs(t) * f;
    const m = (c.muscle - 0.5) * 2; w[m > 0 ? `musculo+${key}` : `musculo-${key}`] = Math.abs(m) * f;
    const h = (c.height - 0.5) * 2; w[h > 0 ? `altura+${key}` : `altura-${key}`] = Math.abs(h) * f;
    w[`proporcao${key}`] = 0.5 * f;
  }
  split(c.bust, 'busto+B', 'busto-B');
  split(c.curves, 'quadril+', 'quadril-', 0.7); split(1 - c.curves, 'cintura+', 'cintura-', 0.45);
  split(c.shoulders, 'ombros+', 'ombros-', 0.8);
  if (c.belly > 0) w['barriga+'] = c.belly * 0.6;
  split(c.headSize, 'cabeca+', 'cabeca-', 0.5);
  if (c.faceShape === 'redondo') w['rosto-redondo'] = 0.6; else if (c.faceShape === 'quadrado') w['rosto-quadrado'] = 0.6; else if (c.faceShape === 'oval') w['rosto-oval'] = 0.6;
  return w;
}

const geoCache = new Map(); // mesma forma -> mesma geometria (a cidade reaproveita)
function bake(d, c) {
  const key = ['shape', 'weight', 'muscle', 'height', 'bust', 'curves', 'shoulders', 'belly', 'headSize', 'faceShape'].map(k => typeof c[k] === 'number' ? c[k].toFixed(2) : c[k]).join('|');
  if (geoCache.has(key)) return geoCache.get(key);
  const w = influences(c), n = d.n, P = new Float32Array(d.pos);
  const active = Object.entries(w).filter(([k, v]) => v > 0.001 && d.morph[k]);
  for (const [k, v] of active) { const { q, s } = d.morph[k], f = v * s; for (let i = 0; i < n * 3; i++) P[i] += q[i] * f; }
  // apoia os pés no chão
  let minY = Infinity; const [bs, bc] = d.meta.parts.body;
  for (let i = bs; i < bs + bc; i++) minY = Math.min(minY, P[d.index[i] * 3 + 1]);
  for (let i = 1; i < n * 3; i += 3) P[i] -= minY;
  // normais suaves: média por vértice original (ignora as costuras de UV)
  const N = new Float32Array(n * 3), acc = new Float32Array(65536 * 3), ix = d.index, va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3();
  for (let t = 0; t < ix.length; t += 3) {
    const i0 = ix[t] * 3, i1 = ix[t + 1] * 3, i2 = ix[t + 2] * 3;
    va.set(P[i1] - P[i0], P[i1 + 1] - P[i0 + 1], P[i1 + 2] - P[i0 + 2]); vb.set(P[i2] - P[i0], P[i2 + 1] - P[i0 + 1], P[i2 + 2] - P[i0 + 2]); vc.crossVectors(va, vb);
    for (const i of [ix[t], ix[t + 1], ix[t + 2]]) { const o = d.obj[i] * 3; acc[o] += vc.x; acc[o + 1] += vc.y; acc[o + 2] += vc.z; }
  }
  for (let i = 0; i < n; i++) { const o = d.obj[i] * 3, l = Math.hypot(acc[o], acc[o + 1], acc[o + 2]) || 1; N[i * 3] = acc[o] / l; N[i * 3 + 1] = acc[o + 1] / l; N[i * 3 + 2] = acc[o + 2] / l; }
  // posição dos ossos para esta forma
  const heads = d.meta.bones.map(b => { const h = [...b.head]; for (const [k, v] of active) { const dh = b.dhead[d.morph[k].i]; h[0] += dh[0] * v; h[1] += dh[1] * v; h[2] += dh[2] * v; } h[1] -= minY; return h; });
  const out = { position: new THREE.BufferAttribute(P, 3), normal: new THREE.BufferAttribute(N, 3), heads, P };
  if (geoCache.size > 24) geoCache.delete(geoCache.keys().next().value);
  geoCache.set(key, out); return out;
}

function partGeometry(d, b, indexArr) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', b.position); g.setAttribute('normal', b.normal); g.setAttribute('uv', d.uv);
  g.setAttribute('skinIndex', d.skinIndex); g.setAttribute('skinWeight', d.skinWeight);
  g.setIndex(new THREE.BufferAttribute(indexArr, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.3);
  return g;
}
// Índices da malha do corpo filtrados por região (osso dominante dos três vértices).
function subset(d, b, key, test) {
  const subsetCache = b.subsets || (b.subsets = new Map());
  if (subsetCache.has(key)) return subsetCache.get(key);
  const src = d.partIndex('body'), out = [], tris = [];
  for (let t = 0; t < src.length; t += 6) {
    if (test(src[t]) && test(src[t + 1]) && test(src[t + 2]) && test(src[t + 4])) { out.push(src[t], src[t + 1], src[t + 2], src[t + 3], src[t + 4], src[t + 5]); tris.push(t / 3, t / 3 + 1); }
  }
  const a = new Uint16Array(out); a.tris = tris; subsetCache.set(key, a); return a;
}
// Vizinhança por vértice original (une as costuras de UV), calculada uma vez.
function adjacency(d) {
  if (d.adj) return d.adj;
  const ix = d.partIndex('body'), nb = new Map(), outs = new Map();
  for (let i = 0; i < d.n; i++) { const o = d.obj[i]; if (!outs.has(o)) outs.set(o, []); outs.get(o).push(i); }
  const link = (a, b) => { if (!nb.has(a)) nb.set(a, new Set()); nb.get(a).add(b); };
  for (let t = 0; t < ix.length; t += 3) { const a = d.obj[ix[t]], b = d.obj[ix[t + 1]], c = d.obj[ix[t + 2]]; link(a, b); link(b, a); link(b, c); link(c, b); link(a, c); link(c, a); }
  d.adj = { nb: new Map([...nb].map(([k, v]) => [k, [...v]])), outs }; return d.adj;
}
// Malha de tecido: suaviza a superfície (Taubin, sem encolher) e recalcula as normais.
function fabric(d, b, idx, iters) {
  const key = 'fab' + iters; if (idx[key]) return idx[key];
  const { nb, outs } = adjacency(d), objs = new Set(); for (const v of idx) objs.add(d.obj[v]);
  const list = [...objs], pos = new Map(list.map(o => { const v = outs.get(o)[0]; return [o, [b.P[v * 3], b.P[v * 3 + 1], b.P[v * 3 + 2]]]; }));
  const get = (o) => pos.get(o) || (() => { const v = outs.get(o)[0]; return [b.P[v * 3], b.P[v * 3 + 1], b.P[v * 3 + 2]]; })();
  for (let it = 0; it < iters * 2; it++) {
    const f = it % 2 === 0 ? 0.55 : -0.58, next = new Map();
    for (const o of list) { const p = pos.get(o), n = nb.get(o) || []; let x = 0, y = 0, z = 0; for (const q of n) { const r = get(q); x += r[0]; y += r[1]; z += r[2]; } const k = n.length || 1; next.set(o, [p[0] + f * (x / k - p[0]), p[1] + f * (y / k - p[1]), p[2] + f * (z / k - p[2])]); }
    for (const [o, p] of next) pos.set(o, p);
  }
  const P = new Float32Array(b.P), N = new Float32Array(b.normal.array);
  for (const o of list) for (const v of outs.get(o)) { const p = pos.get(o); P[v * 3] = p[0]; P[v * 3 + 1] = p[1]; P[v * 3 + 2] = p[2]; }
  const acc = new Map(); const A = new THREE.Vector3(), Bv = new THREE.Vector3(), C = new THREE.Vector3();
  for (let t = 0; t < idx.length; t += 3) {
    const i0 = idx[t] * 3, i1 = idx[t + 1] * 3, i2 = idx[t + 2] * 3;
    A.set(P[i1] - P[i0], P[i1 + 1] - P[i0 + 1], P[i1 + 2] - P[i0 + 2]); Bv.set(P[i2] - P[i0], P[i2 + 1] - P[i0 + 1], P[i2 + 2] - P[i0 + 2]); C.crossVectors(A, Bv);
    for (const v of [idx[t], idx[t + 1], idx[t + 2]]) { const o = d.obj[v], a = acc.get(o) || [0, 0, 0]; a[0] += C.x; a[1] += C.y; a[2] += C.z; acc.set(o, a); }
  }
  for (const [o, a] of acc) { const l = Math.hypot(a[0], a[1], a[2]) || 1; for (const v of outs.get(o)) { N[v * 3] = a[0] / l; N[v * 3 + 1] = a[1] / l; N[v * 3 + 2] = a[2] / l; } }
  idx[key] = { position: new THREE.BufferAttribute(P, 3), normal: new THREE.BufferAttribute(N, 3) }; return idx[key];
}
function clothGeometry(d, b, idx, iters) { const f = fabric(d, b, idx, iters); return partGeometry(d, { position: f.position, normal: f.normal }, idx); }
function clothMat(color, offset, extra = {}) {
  const { cut, ...rest } = extra;
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0, ...rest });
  if (cut) m.side = THREE.DoubleSide;
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n transformed += objectNormal * ${offset.toFixed(4)};`);
    if (cut) {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float cut; varying float vCut;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCut = cut;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vCut;').replace('void main() {', 'void main() {\n if (vCut < 0.0) discard;');
    }
  };
  m.customProgramCacheKey = () => 'cloth' + offset + (cut ? 'c' : ''); return m;
}
function skinMat(d, skin, lip) {
  const m = new THREE.MeshStandardMaterial({ color: skin, roughness: 0.58, metalness: 0 });
  if (d.regions) {
    m.userData.regions = d.regions;
    m.onBeforeCompile = (sh) => {
      sh.uniforms.regions = { value: d.regions }; sh.uniforms.lipColor = { value: new THREE.Color(lip) };
      sh.vertexShader = sh.vertexShader.replace('#include <uv_pars_vertex>', '#include <uv_pars_vertex>\nvarying vec2 vRegUv;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvRegUv = uv;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <uv_pars_fragment>', '#include <uv_pars_fragment>\nvarying vec2 vRegUv; uniform sampler2D regions; uniform vec3 lipColor;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 rg = texture2D(regions, vRegUv).rgb;
          diffuseColor.rgb = mix(diffuseColor.rgb, lipColor, rg.r * 0.75);
          diffuseColor.rgb *= 1.0 - rg.g * 0.18;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.82, 0.8), rg.b * 0.6);`);
    };
    m.customProgramCacheKey = () => 'skin-mh';
  }
  return m;
}
const darker = (hex, t) => '#' + new THREE.Color(hex).lerp(new THREE.Color('#2a1410'), t).getHexString();

export function buildHuman(input) {
  const d = DATA; if (!d) throw new Error('Malha humana ainda não carregada');
  const c = normalize(input), bi = d.boneIdx;
  const b = bake(d, c);
  const skin = c.skinColor || SKIN[c.skin];

  // esqueleto: ossos alinhados ao mundo, posicionados nas juntas desta forma
  const bones = d.meta.bones.map((m) => { const o = new THREE.Bone(); o.name = m.name; return o; });
  d.meta.bones.forEach((m, i) => {
    const h = b.heads[i];
    if (m.parent >= 0) { const p = b.heads[m.parent]; bones[i].position.set(h[0] - p[0], h[1] - p[1], h[2] - p[2]); bones[m.parent].add(bones[i]); }
    else bones[i].position.set(h[0], h[1], h[2]);
  });
  const root = new THREE.Group(); root.name = 'avatar-realista';
  const rig = new THREE.Group(); root.add(rig); rig.add(bones[0]); rig.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  const meshes = [];
  const add = (geo, mat, order = 0) => { const m = new THREE.SkinnedMesh(geo, mat); m.bind(skeleton, new THREE.Matrix4()); m.frustumCulled = false; m.renderOrder = order; m.castShadow = true; rig.add(m); meshes.push(m); return m; };

  add(partGeometry(d, b, d.partIndex('eyes')), new THREE.MeshStandardMaterial({ color: '#f4f3ef', roughness: 0.25 }));
  add(partGeometry(d, b, d.partIndex('lashes')), new THREE.MeshStandardMaterial({ color: '#141010', roughness: 0.9, side: THREE.DoubleSide }));

  // roupas: recortes da própria malha do corpo, levemente afastados da pele
  const B = (names) => new Set(names.map(n => bi[n]));
  const TORSO = B(['spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r']);
  const ARM_UP = B(['upperarm_l', 'upperarm_r']), ARM_LO = B(['lowerarm_l', 'lowerarm_r']);
  const PELV = B(['pelvis']), THIGH = B(['thigh_l', 'thigh_r']), CALF = B(['calf_l', 'calf_r']), FOOT = B(['foot_l', 'foot_r', 'ball_l', 'ball_r']);
  const dom = d.domBone, isDress = c.bottom === 'vestido', topCol = isDress ? c.bottomColor : c.topColor;
  const chestY = b.heads[bi.spine_02][1], waistY = b.heads[bi.spine_01][1] + 0.05, hipY = b.heads[bi.pelvis][1] + 0.03;
  const topKey = isDress ? 'regata' : c.top;
  const H = (n) => b.heads[bi[n]];
  const along = (v, a, z) => { const A = H(a), Z = H(z), dx = Z[0] - A[0], dy = Z[1] - A[1], dz = Z[2] - A[2], L = dx * dx + dy * dy + dz * dz || 1; return ((b.P[v * 3] - A[0]) * dx + (b.P[v * 3 + 1] - A[1]) * dy + (b.P[v * 3 + 2] - A[2]) * dz) / L; };
  const side = (v) => b.P[v * 3] > 0 ? 'l' : 'r';
  const neckY = H('neck_01')[1] - 0.012;
  const PT = (n) => new THREE.Vector3(...H(n)), dist = (v, q) => Math.hypot(b.P[v * 3] - q.x, b.P[v * 3 + 1] - q.y, b.P[v * 3 + 2] - q.z);
  const neckC = PT('neck_01'), shL = PT('upperarm_l').add(new THREE.Vector3(0.02, -0.06, -0.005)), shR = PT('upperarm_r').add(new THREE.Vector3(-0.02, -0.06, -0.005));
  const blen = (a, z) => PT(a).distanceTo(PT(z));
  const covered = [];
  // Roupa por "corte": cada vértice recebe uma distância até a borda (>0 dentro). O desenho descarta o que
  // fica do lado de fora, então barras, golas e mangas saem lisas, sem depender da malha.
  const garment = (key, region, cut, iters, color, offset, extra, order = 1, hideSkin = true) => {
    const src = d.partIndex('body'), out = [], tris = [], hideTris = [], cv = new Float32Array(d.n).fill(-1);
    for (let t = 0; t < src.length; t += 6) {
      const q = [src[t], src[t + 1], src[t + 2], src[t + 4]];
      if (!q.every(region)) continue;
      const cs = q.map(v => (cv[v] !== -1 ? cv[v] : (cv[v] = cut(v))));
      if (Math.max(...cs) <= 0) continue;
      out.push(src[t], src[t + 1], src[t + 2], src[t + 3], src[t + 4], src[t + 5]);
      if (Math.min(...cs) > 0.006) hideTris.push(t / 3, t / 3 + 1);
    }
    const idx = new Uint16Array(out); idx.tris = hideTris; if (hideSkin) covered.push(idx);
    const g = iters ? clothGeometry(d, b, idx, iters) : partGeometry(d, b, idx);
    g.setAttribute('cut', new THREE.BufferAttribute(cv, 1));
    return add(g, clothMat(color, offset, { ...extra, cut: true }), order);
  };
  const isTorso = (k) => TORSO.has(k) || PELV.has(k);
  const hemY = topKey === 'cropped' ? chestY - 0.035 : waistY - 0.04;
  const armhole = topKey === 'regata';
  garment('top-' + topKey, (v) => { const k = dom[v]; return isTorso(k) || k === bi.neck_01 || ARM_UP.has(k) || ARM_LO.has(k); }, (v) => {
    const k0 = dom[v], k = k0 === bi.neck_01 ? bi.spine_03 : k0, y = b.P[v * 3 + 1];
    const neck = dist(v, neckC) - (topKey === 'moletom' ? 0.084 : topKey === 'regata' ? 0.105 : 0.088);
    if (isTorso(k)) {
      let c = Math.min(y - hemY, neck);
      if (armhole) c = Math.min(c, Math.min(dist(v, shL), dist(v, shR)) - 0.08);
      return c;
    }
    const s = side(v);
    if (armhole) return ARM_UP.has(k) ? Math.min(Math.min(dist(v, shL), dist(v, shR)) - 0.08, (0.1 - along(v, 'upperarm_' + s, 'lowerarm_' + s)) * blen('upperarm_l', 'lowerarm_l')) : -0.05;
    if (ARM_UP.has(k)) return (topKey === 'camiseta' || topKey === 'cropped') ? (0.48 - along(v, 'upperarm_' + s, 'lowerarm_' + s)) * blen('upperarm_l', 'lowerarm_l') : 0.1;
    return (topKey === 'moletom' || topKey === 'jaqueta' || topKey === 'camisa') ? (0.92 - along(v, 'lowerarm_' + s, 'hand_' + s)) * blen('lowerarm_l', 'hand_l') : -0.05;
  }, 40, topCol, topKey === 'jaqueta' || topKey === 'moletom' ? 0.012 : 0.008, {});
  const legCut = (v, thighLen, calfLen) => {
    const k = dom[v], s = side(v), y = b.P[v * 3 + 1];
    if (isTorso(k)) return waistY - y;
    if (THIGH.has(k)) return (thighLen - along(v, 'thigh_' + s, 'calf_' + s)) * blen('thigh_l', 'calf_l');
    if (CALF.has(k)) return (calfLen - along(v, 'calf_' + s, 'foot_' + s)) * blen('calf_l', 'foot_l');
    return -0.05;
  };
  const legRegion = (v) => { const k = dom[v]; return isTorso(k) || THIGH.has(k) || CALF.has(k); };
  if (c.bottom === 'calca') garment('calca', legRegion, (v) => legCut(v, 2, 0.9), 18, c.bottomColor, 0.006, {});
  else if (c.bottom === 'bermuda') garment('bermuda', legRegion, (v) => legCut(v, 0.6, -1), 18, c.bottomColor, 0.006, {});
  else {
    garment('under', legRegion, (v) => legCut(v, 0.22, -1), 18, isDress ? c.bottomColor : darker(c.bottomColor, 0.2), 0.005, {});
    const skg = partGeometry(d, b, d.partIndex('skirt')), skc = new Float32Array(d.n).fill(1);
    for (const v of d.partIndex('skirt')) skc[v] = (hemY + 0.012) - b.P[v * 3 + 1];
    skg.setAttribute('cut', new THREE.BufferAttribute(skc, 1));
    add(skg, clothMat(c.bottomColor, 0.006, { side: THREE.DoubleSide, cut: true }), 1);
  }
  const shoeLen = c.shoes === 'bota' ? 0.55 : 0.86;
  garment('shoes-' + c.shoes, (v) => { const k = dom[v]; return FOOT.has(k) || CALF.has(k); }, (v) => {
    const k = dom[v]; if (FOOT.has(k)) return 0.1; const s = side(v); return (along(v, 'calf_' + s, 'foot_' + s) - shoeLen) * blen('calf_l', 'foot_l');
  }, c.shoes === 'sandalia' ? 0 : 45, c.shoes === 'sandalia' ? '#5a3d2b' : c.shoesColor, c.shoes === 'tenis' ? 0.014 : c.shoes === 'sandalia' ? 0.002 : 0.009, { roughness: 0.6 }, 2, c.shoes !== 'sandalia');
  // pele: só o que não está coberto (evita a pele atravessar o tecido)
  const hide = new Uint8Array(d.partIndex('body').length / 3); for (const s of covered) for (const t of s.tris) hide[t] = 1;
  const src = d.partIndex('body'), keep = []; for (let t = 0; t < hide.length; t++) if (!hide[t]) keep.push(src[t * 3], src[t * 3 + 1], src[t * 3 + 2]);
  add(partGeometry(d, b, new Uint16Array(keep)), skinMat(d, skin, darker(skin, 0.35)));

  // cabeça: centro e tamanho pelos vértices da cabeça (para cabelo, barba, óculos)
  const hb = bi.head; let mn = [9, 9, 9], mx = [-9, -9, -9];
  for (let v = 0; v < d.n; v++) if (dom[v] === hb) for (let k = 0; k < 3; k++) { const x = b.P[v * 3 + k]; if (x < mn[k]) mn[k] = x; if (x > mx[k]) mx[k] = x; }
  const hc = new THREE.Vector3((mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2 + 0.01, (mn[2] + mx[2]) / 2), hs = new THREE.Vector3(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]);
  const headBone = bones[hb], headWorld = new THREE.Vector3(...b.heads[hb]);
  const head = new THREE.Group(); head.position.copy(hc).sub(headWorld); headBone.add(head);

  // cabelo
  const hairM = new THREE.MeshStandardMaterial({ color: c.hairColor, roughness: 0.75 });
  const R = hs.x * 0.5, cap = (rs, tl, ps = 0, pl = Math.PI * 2) => { const m = new THREE.Mesh(new THREE.SphereGeometry(R * rs, 28, 16, ps, pl, 0, Math.PI * tl), hairM); m.scale.set(1, (hs.y * 0.52) / R * 0.92, (hs.z * 0.5) / R); return m; };
  const backShell = (rs, tl) => cap(rs, tl, Math.PI, Math.PI);
  if (c.hair !== 'careca') {
    const scalp = subset(d, b, 'scalp', (v) => {
      if (dom[v] !== hb) return false;
      const x = b.P[v * 3], y = b.P[v * 3 + 1] - hc.y, z = b.P[v * 3 + 2];
      const front = Math.max(0, Math.min(1, (z - (hc.z - 0.05 * hs.z)) / (0.45 * hs.z)));
      if (Math.abs(x) > hs.x * 0.44 && y < hs.y * 0.05) return false; // orelhas
      return y > (-0.3 + 0.46 * front) * hs.y;
    });
    const shaved = c.hair === 'raspado' || c.hair === 'moicano';
    add(partGeometry(d, b, scalp), clothMat(shaved ? '#' + new THREE.Color(c.hairColor).lerp(new THREE.Color(skin), 0.45).getHexString() : c.hairColor, shaved ? 0.0012 : 0.007, { roughness: 0.85 }), 1);
    const yTop = hs.y * 0.08;
    const put = (m, x = 0, y = 0, z = 0) => { m.position.set(x, y, z); head.add(m); return m; };
    if (c.hair === 'franja') put(new THREE.Mesh(new THREE.SphereGeometry(R * 1.08, 24, 10, 0.15 * Math.PI, 0.7 * Math.PI, 0.3 * Math.PI, 0.13 * Math.PI), hairM), 0, yTop).scale.copy(cap(1, 1).scale);
    if (c.hair === 'medio' || c.hair === 'longo') put(backShell(1.04, 0.8), 0, yTop * 0.5);
    if (c.hair === 'longo') { const s = put(new THREE.Mesh(new THREE.CapsuleGeometry(R * 0.85, hs.y * 0.9, 4, 12), hairM), 0, -hs.y * 0.45, -hs.z * 0.2); s.scale.z = 0.4; }
    if (c.hair === 'coque') { put(new THREE.Mesh(new THREE.SphereGeometry(R * 0.42, 18, 12), hairM), 0, hs.y * 0.42, -hs.z * 0.38); }
    if (c.hair === 'afro') { const a = put(new THREE.Mesh(new THREE.SphereGeometry(R * 1.4, 28, 18), hairM), 0, hs.y * 0.2, -hs.z * 0.16); a.scale.set(1.05, 0.95, 1.05); }
    if (c.hair === 'trancas') { for (const s of [-1, 1]) put(new THREE.Mesh(new THREE.CapsuleGeometry(R * 0.14, hs.y * 1.1, 4, 8), hairM), s * R * 0.6, -hs.y * 0.6, -hs.z * 0.22); }
    if (c.hair === 'moicano') put(new THREE.Mesh(new THREE.BoxGeometry(R * 0.32, hs.y * 0.32, hs.z * 0.95), hairM), 0, hs.y * 0.48, -hs.z * 0.04);
  }
  // sobrancelhas
  const eyeY = hs.y * 0.04;
  // íris e pupilas na frente dos olhos
  const irisM = new THREE.MeshStandardMaterial({ color: c.eyes, roughness: 0.2 }), pupM = new THREE.MeshBasicMaterial({ color: '#050505' });
  const eyes = [[], []]; const [es, ec] = d.meta.parts.eyes;
  for (let i = es; i < es + ec; i++) { const v = d.index[i]; eyes[b.P[v * 3] > 0 ? 1 : 0].push(v); }
  eyes.forEach((list, k) => {
    if (!list.length) return; const ctr = new THREE.Vector3(), top = new THREE.Vector3(-9, -9, -9); let rad = 0;
    list.forEach(v => ctr.add(new THREE.Vector3(b.P[v * 3], b.P[v * 3 + 1], b.P[v * 3 + 2]))); ctr.multiplyScalar(1 / list.length);
    list.forEach(v => { const p = new THREE.Vector3(b.P[v * 3], b.P[v * 3 + 1], b.P[v * 3 + 2]); rad = Math.max(rad, p.distanceTo(ctr)); if (p.z > top.z) top.copy(p); });
    const iris = new THREE.Mesh(new THREE.CircleGeometry(rad * 0.48, 20), irisM), pupil = new THREE.Mesh(new THREE.CircleGeometry(rad * 0.2, 14), pupM);
    iris.position.copy(top).sub(headWorld); iris.position.z += 0.0008; pupil.position.copy(iris.position); pupil.position.z += 0.0004;
    headBone.add(iris, pupil);
  });
  const eyeBox = eyes.map(list => { let x0 = 9, x1 = -9, y1 = -9, z1 = -9; list.forEach(v => { x0 = Math.min(x0, b.P[v * 3]); x1 = Math.max(x1, b.P[v * 3]); y1 = Math.max(y1, b.P[v * 3 + 1]); z1 = Math.max(z1, b.P[v * 3 + 2]); }); return { x0, x1, y1, z1 }; });
  if (eyeBox.every(e => e.x1 > -9)) {
    garment('brows', (v) => dom[v] === hb && b.P[v * 3 + 2] > hc.z, (v) => {
      const x = b.P[v * 3], y = b.P[v * 3 + 1], z = b.P[v * 3 + 2], e = eyeBox[x > 0 ? 1 : 0], w = e.x1 - e.x0, cx = (e.x0 + e.x1) / 2;
      if (z < e.z1 - 0.03) return -0.01;
      const rel = (x - cx) / (w * 0.8) * (x > 0 ? 1 : -1), r = Math.abs(rel); if (r > 1.15) return -0.01;
      const mid = e.y1 + 0.0085 + 0.004 * (1 - rel * rel) - (rel > 0 ? rel * 0.002 : 0);
      const half = 0.0032 * (1 - Math.min(1, Math.max(0, rel)) * 0.55) * (r > 1 ? (1.15 - r) / 0.15 : 1);
      return half - Math.abs(y - mid);
    }, 0, darker(c.hairColor, 0.15), 0.0012, { roughness: 0.95 }, 1, false);
  }
  // barba e bigode: recortes da pele do rosto abaixo e acima da boca
  if (c.facial !== 'nenhum') {
    let lipTop = -9, lipBot = 9, lipX = 0; for (let v = 0; v < d.n; v++) if (d.lips[v] > 140) { const y = b.P[v * 3 + 1]; lipTop = Math.max(lipTop, y); lipBot = Math.min(lipBot, y); lipX = Math.max(lipX, Math.abs(b.P[v * 3])); }
    const fh = c.facialColor || c.hairColor, chinY = mn[1];
    const test = (mode) => (v) => {
      if (dom[v] !== hb && !(mode === 'cheia' && dom[v] === bi.neck_01)) return false;
      const x = b.P[v * 3], y = b.P[v * 3 + 1], z = b.P[v * 3 + 2]; if (d.lips[v] > 60) return false;
      if (z < hc.z - (mode === 'cheia' ? hs.z * 0.15 : -hs.z * 0.05)) return false;
      if (mode === 'bigode') return y > lipTop - 0.002 && y < lipTop + 0.016 && Math.abs(x) < lipX * 1.25 && z > hc.z + hs.z * 0.3;
      if (mode === 'cavanhaque') return y < lipBot && y > chinY - 0.01 && Math.abs(x) < lipX * 1.05 && z > hc.z + hs.z * 0.2;
      return y < lipTop + 0.016 && y > chinY - (mode === 'cheia' ? 0.04 : 0.01) && (mode === 'cheia' ? true : Math.abs(x) < hs.x * 0.42);
    };
    const parts = c.facial === 'bigode' ? ['bigode'] : c.facial === 'cavanhaque' ? ['bigode', 'cavanhaque'] : c.facial === 'barba_curta' ? ['curta'] : ['cheia'];
    for (const p of parts) add(partGeometry(d, b, subset(d, b, 'beard-' + p, test(p))), clothMat(fh, p === 'cheia' ? 0.006 : 0.0025, { roughness: 0.95 }), 2);
  }
  // óculos e chapéu presos à cabeça
  if (c.glasses !== 'nenhum') {
    const fr = new THREE.MeshStandardMaterial({ color: '#151515', metalness: 0.4, roughness: 0.3 }), seg = c.glasses === 'quadrado' ? 4 : 18;
    for (const s of [-1, 1]) { const ring = new THREE.Mesh(new THREE.TorusGeometry(R * 0.2, R * 0.025, 6, seg), fr); if (seg === 4) ring.rotation.z = Math.PI / 4; ring.position.set(s * R * 0.4, eyeY, hs.z * 0.53); head.add(ring);
      if (c.glasses === 'escuro') { const l = new THREE.Mesh(new THREE.CircleGeometry(R * 0.19, 18), new THREE.MeshStandardMaterial({ color: '#0b0b10', roughness: 0.1, metalness: 0.6 })); l.position.copy(ring.position); l.position.z -= 0.001; head.add(l); } }
    const br = new THREE.Mesh(new THREE.BoxGeometry(R * 0.4, R * 0.03, R * 0.03), fr); br.position.set(0, eyeY + R * 0.03, hs.z * 0.54); head.add(br);
  }
  if (c.hat !== 'nenhum') {
    const hm = new THREE.MeshStandardMaterial({ color: c.hatColor, roughness: 0.8 }), big = c.hair === 'afro' ? 1.42 : 1.12;
    const dome = cap(big, c.hat === 'gorro' ? 0.55 : 0.5); dome.material = hm; dome.position.y = hs.y * (c.hair === 'afro' ? 0.25 : 0.1); head.add(dome);
    if (c.hat === 'bone') { const brim = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.7, R * 0.7, R * 0.05, 20, 1, false, 0, Math.PI), hm); brim.rotation.y = -Math.PI / 2; brim.position.set(0, hs.y * 0.18, hs.z * 0.42); head.add(brim); }
  }

  // pose de repouso: braços ao lado do corpo
  const P = (n) => bones[bi[n]];
  const ul = P('upperarm_l'), ur = P('upperarm_r'), ll = P('lowerarm_l'), lr = P('lowerarm_r'), tl = P('thigh_l'), tr = P('thigh_r'), cl = P('calf_l'), cr = P('calf_r');
  const sp = P('spine_01'), sp3 = P('spine_03'), hd = P('head'), pel = P('pelvis');
  const armDown = Math.atan2(b.heads[bi.lowerarm_l][0] - b.heads[bi.upperarm_l][0], b.heads[bi.upperarm_l][1] - b.heads[bi.lowerarm_l][1]) - 0.02;
  const height = mx[1] + 0.02;
  let phase = Math.random() * 6.28, walk = 0, t = 0;
  const pelY = pel.position.y;
  return {
    group: root, height, config: c, realistic: true,
    update(dt, speed = 0) {
      t += dt; walk += (speed - walk) * Math.min(1, dt * 8); phase += dt * (2 + 6 * walk);
      const s = Math.sin(phase), k = walk;
      tl.rotation.x = -s * 0.55 * k; tr.rotation.x = s * 0.55 * k;
      cl.rotation.x = Math.max(0, Math.sin(phase + Math.PI)) * 0.85 * k; cr.rotation.x = Math.max(0, Math.sin(phase)) * 0.85 * k;
      ul.rotation.set(s * 0.45 * k, 0, -armDown + Math.sin(t * 1.2) * 0.015 * (1 - k)); ur.rotation.set(-s * 0.45 * k, 0, armDown - Math.sin(t * 1.2) * 0.015 * (1 - k));
      ll.rotation.x = -0.18 - 0.25 * k; lr.rotation.x = -0.18 - 0.25 * k;
      sp.rotation.y = s * 0.06 * k; sp3.rotation.x = Math.sin(t * 2) * 0.01 * (1 - k);
      pel.position.y = pelY + Math.abs(Math.cos(phase)) * 0.025 * k;
      hd.rotation.y = Math.sin(t * 0.5) * 0.1 * (1 - k);
    },
  };
}
