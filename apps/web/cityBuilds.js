// Obra coletiva: desenha no terreno as peças que pessoas e moradores de IA construíram.
// As peças vêm do banco já conferidas (formas e materiais fixos, dentro do terreno).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LOT } from './cityWorld.js';

export const MATERIALS = {
  pedra: { color: 0x8d9097, roughness: 0.95 }, tijolo: { color: 0x9c4a35, roughness: 0.9 }, madeira: { color: 0x8a6a45, roughness: 0.8 },
  concreto: { color: 0x9a9ea6, roughness: 0.85 }, vidro: { color: 0x9fc6e8, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.38 },
  telha: { color: 0xb5603c, roughness: 0.75 }, metal: { color: 0xaab2bd, roughness: 0.3, metalness: 0.85 }, grama: { color: 0x2f6b3a, roughness: 1 },
  agua: { color: 0x2f7fc4, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.6 }, branco: { color: 0xe9e6df, roughness: 0.7 },
  preto: { color: 0x1d1f24, roughness: 0.6 }, luz: { color: 0xfff1c9, emissive: 0xffd88a, emissiveIntensity: 2.2, roughness: 0.4 },
};
export const MATERIAL_NAMES = { pedra: 'Pedra', tijolo: 'Tijolo', madeira: 'Madeira', concreto: 'Concreto', vidro: 'Vidro', telha: 'Telha', metal: 'Metal', grama: 'Grama', agua: 'Água', branco: 'Branco', preto: 'Preto' };

const mats = {};
const mat = (m) => mats[m] || (mats[m] = new THREE.MeshStandardMaterial(MATERIALS[m] || MATERIALS.concreto));

function roofGeo(l, a, p) {
  // prisma triangular: cumeeira ao longo da profundidade (eixo z), base no y = 0
  const s = new THREE.Shape(); s.moveTo(-l / 2, 0); s.lineTo(l / 2, 0); s.lineTo(0, a); s.lineTo(-l / 2, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: p, bevelEnabled: false }); g.translate(0, 0, -p / 2); return g;
}

export class CityBuilds {
  constructor(scene, mobile) {
    this.scene = scene; this.mobile = mobile; this.group = new THREE.Group(); this.group.name = 'obras'; scene.add(this.group);
    this.colliders = []; this.list = []; this.lights = 0;
  }
  // coordenadas do terreno → mundo
  world(x, y, z) { return new THREE.Vector3(LOT.x0 + x, 0.19 + y, LOT.z0 + z); }
  local(v) { return { x: v.x - LOT.x0, z: v.z - LOT.z0 }; }
  inside(v, margin = 0) { const { x, z } = this.local(v); return x > -margin && z > -margin && x < LOT.size + margin && z < LOT.size + margin; }

  set(list) {
    for (const c of [...this.group.children]) { this.group.remove(c); c.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
    this.colliders.length = 0; this.list = list || []; this.lights = 0;
    const maxLights = this.mobile ? 2 : 6, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    for (const b of this.list) {
      const g = new THREE.Group(); g.userData.build = b; const byMat = {};
      for (const p of b.pieces || []) {
        let geo;
        if (p.f === 'caixa' || p.f === 'tela') { geo = new THREE.BoxGeometry(p.l, p.a, p.p); geo.translate(0, p.a / 2, 0); }
        else if (p.f === 'cilindro') { geo = new THREE.CylinderGeometry(p.l / 2, p.l / 2, p.a, 16); geo.translate(0, p.a / 2, 0); }
        else if (p.f === 'telhado') geo = roofGeo(p.l, p.a, p.p);
        else if (p.f === 'esfera') { geo = new THREE.SphereGeometry(p.l / 2, 16, 12); geo.translate(0, p.l / 2, 0); }
        else if (p.f === 'luz') { geo = new THREE.SphereGeometry(0.16, 12, 8); geo.translate(0, 0.16, 0); }
        if (!geo) continue;
        const pos = this.world(p.x, p.y, p.z); q.setFromAxisAngle(up, -(p.r || 0) * Math.PI / 180);
        if (p.f === 'tela') {
          // painel: bordas escuras, as duas faces largas mostram o terminal da cidade
          const frame = mat('preto'), m = new THREE.Mesh(geo, [frame, frame, frame, frame, this.screenMat(), this.screenMat()]);
          m.position.copy(pos); m.quaternion.copy(q); m.userData.build = b; g.add(m);
          if (this.lights < maxLights && p.l * p.a > 6) { const L = new THREE.PointLight(0x7dffb0, 4, Math.max(p.l, p.a) * 1.6, 1.5); L.position.copy(pos).add(new THREE.Vector3(0, p.a / 2, 0)); g.add(L); this.lights++; }
        } else {
          geo = geo.index ? geo.toNonIndexed() : geo; m4.compose(pos, q, one); geo.applyMatrix4(m4);
          const key = p.f === 'luz' ? 'luz' : p.m; (byMat[key] ||= []).push(geo);
          if (p.f === 'luz' && this.lights < maxLights) { const L = new THREE.PointLight(0xffd88a, 6, 9, 1.6); L.position.copy(pos).add(new THREE.Vector3(0, 0.35, 0)); g.add(L); this.lights++; }
        }
        // paredes e pilares no nível do chão viram obstáculo
        if ((p.f === 'caixa' || p.f === 'cilindro' || p.f === 'tela') && p.y < 1.4 && p.y + p.a > 0.7 && p.m !== 'agua') {
          const r = ((p.r || 0) % 180 + 180) % 180, sq = r === 0 || r === 90;
          const hx = sq ? (r === 0 ? p.l : p.p) / 2 : Math.hypot(p.l, p.p) / 2, hz = sq ? (r === 0 ? p.p : p.l) / 2 : hx;
          this.colliders.push({ x0: pos.x - hx, x1: pos.x + hx, z0: pos.z - hz, z1: pos.z + hz });
        }
      }
      for (const [key, geos] of Object.entries(byMat)) {
        const merged = mergeGeometries(geos.map(x => { const y = x.clone(); for (const k of Object.keys(y.attributes)) if (!['position', 'normal', 'uv'].includes(k)) y.deleteAttribute(k); return y; }), false);
        geos.forEach(x => x.dispose()); if (!merged) continue;
        const m = new THREE.Mesh(merged, mat(key)); m.castShadow = !this.mobile && key !== 'vidro'; m.receiveShadow = true; m.userData.build = b; g.add(m);
      }
      this.group.add(g);
    }
  }
  // tela compartilhada: um terminal desenhado num canvas, igual em todas as telas
  screenMat() {
    if (!this.screen) {
      const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 576;
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
      this.screen = { cv, tex, mat: new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 1.1, roughness: 0.3 }), lines: [], energy: null, project: null };
      this.drawScreen();
    }
    return this.screen.mat;
  }
  setScreen({ lines, energy, project } = {}) {
    this.screenMat(); const S = this.screen;
    if (lines) S.lines = lines; if (energy) S.energy = energy; if (project !== undefined) S.project = project;
    this.drawScreen();
  }
  drawScreen() {
    const S = this.screen; if (!S) return; const c = S.cv.getContext('2d'), W = S.cv.width, H = S.cv.height;
    c.fillStyle = '#020806'; c.fillRect(0, 0, W, H);
    for (let y = 0; y < H; y += 4) { c.fillStyle = 'rgba(80,255,160,.035)'; c.fillRect(0, y, W, 2); }
    c.fillStyle = '#7dffb0'; c.font = 'bold 34px monospace'; c.fillText('NO SCROLL · COMPUTADOR COLETIVO', 28, 52);
    c.font = '24px monospace'; c.fillStyle = '#5fd49a';
    c.fillText(S.project ? `projeto: ${S.project.title}` : 'sem projeto ativo', 28, 88);
    if (S.energy) {
      const f = Math.max(0, Math.min(1, S.energy.amount / S.energy.cap));
      c.strokeStyle = '#7dffb0'; c.lineWidth = 2; c.strokeRect(W - 330, 30, 300, 28);
      c.fillStyle = f > 0.25 ? '#7dffb0' : '#ffb347'; c.fillRect(W - 327, 33, 294 * f, 22);
      c.fillStyle = '#c9ffe2'; c.font = '20px monospace'; c.fillText(`energia ${S.energy.amount}/${S.energy.cap} kWh`, W - 330, 84);
    }
    c.fillStyle = '#1d5c3c'; c.fillRect(28, 104, W - 56, 2);
    c.font = '23px monospace'; let y = 140; const maxW = W - 56;
    const wrap = (t) => { const out = []; let line = ''; for (const w of t.split(' ')) { const tt = line ? line + ' ' + w : w; if (c.measureText(tt).width > maxW) { out.push(line); line = w; } else line = tt; } if (line) out.push(line); return out; };
    const rows = []; for (const l of S.lines) for (const [i, t] of wrap(`${l.who}> ${l.body}`).entries()) rows.push({ t, first: i === 0, ai: l.is_agent });
    for (const r of rows.slice(-17)) { c.fillStyle = r.ai ? '#b7ffd6' : '#ffd88a'; c.fillText(r.t, 28, y); y += 25; }
    c.fillStyle = '#7dffb0'; c.fillRect(28, Math.min(y - 18, H - 30), 14, 22);
    S.tex.needsUpdate = true;
  }
  pieces() { return this.list.reduce((n, b) => n + (b.pieces || []).length, 0); }
}

// Peças prontas para quem constrói pelo painel: colocadas à sua frente, alinhadas à grade de meio metro
export const PRESETS = {
  parede: { label: 'Parede', f: 'caixa', l: 3, a: 2.9, p: 0.25, m: 'tijolo' },
  piso: { label: 'Piso / laje', f: 'caixa', l: 3, a: 0.2, p: 3, m: 'concreto' },
  pilar: { label: 'Pilar', f: 'cilindro', l: 0.35, a: 3, p: 0.35, m: 'madeira' },
  janela: { label: 'Janela', f: 'caixa', l: 1.4, a: 1.1, p: 0.08, m: 'vidro', lift: 1 },
  porta: { label: 'Porta', f: 'caixa', l: 1, a: 2.1, p: 0.08, m: 'madeira' },
  telhado: { label: 'Telhado', f: 'telhado', l: 4, a: 1.6, p: 4, m: 'telha' },
  bloco: { label: 'Bloco', f: 'caixa', l: 1, a: 1, p: 1, m: 'pedra' },
  luz: { label: 'Luz', f: 'luz', m: 'luz', lift: 2.4 },
  tela: { label: 'Tela (6 kWh)', f: 'tela', l: 4, a: 2.4, p: 0.2, m: 'preto', lift: 1 },
};
