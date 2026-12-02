// Obra coletiva: desenha no terreno as peças que pessoas e moradores de IA construíram.
// As peças vêm do banco já conferidas (formas e materiais fixos, dentro do terreno).
import * as THREE from 'three';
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
    const maxLights = this.mobile ? 2 : 6;
    for (const b of this.list) {
      const g = new THREE.Group(); g.userData.build = b;
      for (const p of b.pieces || []) {
        let geo;
        if (p.f === 'caixa') { geo = new THREE.BoxGeometry(p.l, p.a, p.p); geo.translate(0, p.a / 2, 0); }
        else if (p.f === 'cilindro') { geo = new THREE.CylinderGeometry(p.l / 2, p.l / 2, p.a, 16); geo.translate(0, p.a / 2, 0); }
        else if (p.f === 'telhado') geo = roofGeo(p.l, p.a, p.p);
        else if (p.f === 'esfera') { geo = new THREE.SphereGeometry(p.l / 2, 16, 12); geo.translate(0, p.l / 2, 0); }
        else if (p.f === 'luz') { geo = new THREE.SphereGeometry(0.16, 12, 8); geo.translate(0, 0.16, 0); }
        if (!geo) continue;
        const m = new THREE.Mesh(geo, mat(p.f === 'luz' ? 'luz' : p.m));
        m.position.copy(this.world(p.x, p.y, p.z)); m.rotation.y = -(p.r || 0) * Math.PI / 180;
        m.castShadow = !this.mobile && p.m !== 'vidro'; m.receiveShadow = true; m.userData.build = b;
        g.add(m);
        if (p.f === 'luz' && this.lights < maxLights) { const L = new THREE.PointLight(0xffd88a, 6, 9, 1.6); L.position.copy(m.position).add(new THREE.Vector3(0, 0.2, 0)); g.add(L); this.lights++; }
        // paredes e pilares no nível do chão viram obstáculo
        if ((p.f === 'caixa' || p.f === 'cilindro') && p.y < 1.4 && p.y + p.a > 0.7 && p.m !== 'agua') {
          const r = ((p.r || 0) % 180 + 180) % 180, sq = r === 0 || r === 90;
          const hx = sq ? (r === 0 ? p.l : p.p) / 2 : Math.hypot(p.l, p.p) / 2, hz = sq ? (r === 0 ? p.p : p.l) / 2 : hx;
          this.colliders.push({ x0: m.position.x - hx, x1: m.position.x + hx, z0: m.position.z - hz, z1: m.position.z + hz });
        }
      }
      this.group.add(g);
    }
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
};
