// Metrô elevado que corta a cidade de ponta a ponta, com 3 estações, e helicóptero no heliponto.
// O trem segue um horário calculado pelo relógio: todo mundo vê o trem no mesmo ponto da linha.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HALF, LINES, ROAD, SIDE } from './cityWorld.js';

export const METRO_Z = LINES[3];                // avenida ao norte da praça
const DECK_Y = 8.2;                            // topo do viaduto
const STATIONS = [{ x: -114, name: 'OESTE' }, { x: 0, name: 'CENTRO' }, { x: 114, name: 'LESTE' }];
const END = HALF + 26, SPEED = 14, DWELL = 12, TURN = 6, CAR_L = 13;

function sign(text, fg, bg, w = 1024, h = 160) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const c = cv.getContext('2d');
  c.fillStyle = bg; c.fillRect(0, 0, w, h); c.fillStyle = fg; c.font = `bold ${h * 0.55}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, w / 2, h / 2 + 4);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Metro {
  constructor(scene, colliders) {
    this.scene = scene;
    const concrete = new THREE.MeshStandardMaterial({ color: 0x6d7078, roughness: 0.85 }), steel = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, metalness: 0.8, roughness: 0.35 });
    const deckG = [], pillarG = [], railG = [];
    const L = END * 2 + 20;
    { const d = new THREE.BoxGeometry(L, 0.8, 4.4); d.translate(0, DECK_Y - 0.4, METRO_Z); deckG.push(d); }
    for (const dz of [-0.75, 0.75]) { const r = new THREE.BoxGeometry(L, 0.14, 0.12); r.translate(0, DECK_Y + 0.07, METRO_Z + dz); railG.push(r); }
    for (const dz of [-2.15, 2.15]) { const r = new THREE.BoxGeometry(L, 0.9, 0.12); r.translate(0, DECK_Y + 0.45, METRO_Z + dz); railG.push(r); }
    for (let x = -END; x <= END; x += 19) {
      if (LINES.some((l) => Math.abs(x - l) < ROAD / 2 + 1)) continue; // pilares fora dos cruzamentos
      const p = new THREE.BoxGeometry(1, DECK_Y - 0.8, 1); p.translate(x, (DECK_Y - 0.8) / 2, METRO_Z); pillarG.push(p);
      const cap = new THREE.BoxGeometry(1.4, 0.5, 4.6); cap.translate(x, DECK_Y - 1.05, METRO_Z); pillarG.push(cap);
      colliders.push({ x0: x - 0.6, x1: x + 0.6, z0: METRO_Z - 0.6, z1: METRO_Z + 0.6 });
    }
    // estações: plataforma ao sul do trilho, cobertura, placa e torre de escada até a calçada
    const platG = [], roofG = [], towerG = [];
    this.stations = STATIONS.map((s) => {
      const pz0 = METRO_Z + 2.3, pz1 = METRO_Z + 5.6, x0 = s.x - 12, x1 = s.x + 12;
      const pl = new THREE.BoxGeometry(x1 - x0, 0.5, pz1 - pz0); pl.translate(s.x, DECK_Y - 0.25, (pz0 + pz1) / 2); platG.push(pl);
      const rf = new THREE.BoxGeometry(x1 - x0, 0.2, pz1 - pz0 + 0.6); rf.translate(s.x, DECK_Y + 3.6, (pz0 + pz1) / 2); roofG.push(rf);
      for (const px of [x0 + 1, s.x, x1 - 1]) { const c = new THREE.BoxGeometry(0.2, 3.6, 0.2); c.translate(px, DECK_Y + 1.8, pz1 - 0.3); roofG.push(c); }
      const sideZ = METRO_Z + ROAD / 2 + SIDE / 2, tx = x1 - 1.5; // torre na calçada, na ponta da plataforma
      const tw = new THREE.BoxGeometry(2.8, DECK_Y + 3.4, 2.8); tw.translate(tx, (DECK_Y + 3.4) / 2, sideZ - 0.4); towerG.push(tw);
      colliders.push({ x0: tx - 1.4, x1: tx + 1.4, z0: sideZ - 1.8, z1: sideZ + 1 });
      const st = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.3), new THREE.MeshBasicMaterial({ map: sign('ESTAÇÃO ' + s.name, '#ffffff', '#1d4fbf') })); st.position.set(s.x, DECK_Y + 3, pz1 - 0.15); st.rotation.y = Math.PI; scene.add(st);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.9), new THREE.MeshBasicMaterial({ map: sign('🚇 METRÔ', '#ffffff', '#1d4fbf', 512, 190) })); m.position.set(tx, 3.4, sideZ + 1.01); scene.add(m);
      return { ...s, x0, x1, pz0, pz1, street: { x: tx, z: sideZ + 2 }, top: { x: x1 - 1.5, z: (pz0 + pz1) / 2 + 0.6 } };
    });
    scene.add(new THREE.Mesh(mergeGeometries(deckG), concrete), new THREE.Mesh(mergeGeometries(pillarG), concrete), new THREE.Mesh(mergeGeometries(railG), steel));
    scene.add(new THREE.Mesh(mergeGeometries(platG), new THREE.MeshStandardMaterial({ color: 0x8c8f96, roughness: 0.8 })));
    scene.add(new THREE.Mesh(mergeGeometries(roofG), new THREE.MeshStandardMaterial({ color: 0x2b3a55, roughness: 0.6, metalness: 0.3 })));
    scene.add(new THREE.Mesh(mergeGeometries(towerG), new THREE.MeshStandardMaterial({ color: 0x1d4fbf, roughness: 0.6 })));
    // trem de 3 vagões
    const train = new THREE.Group(), bodyM = [0x8f98a3, 0x8f98a3, 0x3a3f46, 0x3a3f46, 0x8f98a3, 0x8f98a3].map((c) => new THREE.MeshStandardMaterial({ color: c, metalness: 0.55, roughness: 0.4 }));
    const winM = new THREE.MeshStandardMaterial({ color: 0x1a2230, emissive: 0xffe6b8, emissiveIntensity: 0.9 }), stripe = new THREE.MeshBasicMaterial({ color: 0x2a6bff });
    for (let i = 0; i < 3; i++) {
      const cx = (i - 1) * (CAR_L + 0.6), car = new THREE.Mesh(new THREE.BoxGeometry(CAR_L, 3, 3), bodyM); car.position.set(cx, 1.7, 0); train.add(car);
      for (const dz of [-1.51, 1.51]) { const w = new THREE.Mesh(new THREE.PlaneGeometry(CAR_L - 1.2, 1.1), winM); w.position.set(cx, 2.1, dz); w.rotation.y = dz > 0 ? 0 : Math.PI; train.add(w); const s2 = new THREE.Mesh(new THREE.PlaneGeometry(CAR_L, 0.25), stripe); s2.position.set(cx, 1.1, dz * 1.001); s2.rotation.y = w.rotation.y; train.add(s2); }
    }
    for (const sx of [-1, 1]) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 2.2), new THREE.MeshBasicMaterial({ color: 0xfff3d6 })); f.position.set(sx * (CAR_L * 1.5 + 0.65), 1.4, 0); train.add(f); }
    train.position.set(0, DECK_Y + 0.1, METRO_Z); scene.add(train); this.train = train;
    // horário: oeste → estações → leste e volta, parando em cada estação
    const stops = [-END, ...STATIONS.map((s) => s.x), END];
    const legs = []; let t = 0;
    const route = [...stops, ...stops.slice(1, -1).reverse(), -END];
    for (let i = 0; i < route.length - 1; i++) {
      const a = route[i], b = route[i + 1], wait = Math.abs(a) >= END ? TURN : DWELL, st = this.stations.find((s) => s.x === a);
      legs.push({ t0: t, t1: t + wait, a, b: a, st }); t += wait;
      const dur = Math.abs(b - a) / SPEED; legs.push({ t0: t, t1: t + dur, a, b }); t += dur;
    }
    this.legs = legs; this.T = t;
  }
  state(ms = Date.now()) {
    const tt = (ms / 1000) % this.T; const lg = this.legs.find((l) => tt >= l.t0 && tt < l.t1) || this.legs[0];
    const f = lg.t1 > lg.t0 ? (tt - lg.t0) / (lg.t1 - lg.t0) : 0, e = lg.a === lg.b ? 0 : f * f * (3 - 2 * f);
    return { x: lg.a + (lg.b - lg.a) * e, stopped: lg.a === lg.b, at: lg.a === lg.b ? lg.st || null : null, left: lg.t1 - tt };
  }
  update() { const s = this.state(); this.train.position.x = s.x; this.now = s; return s; }
  stationNear(p, r = 2.6) { return this.stations.find((s) => Math.hypot(p.x - s.street.x, p.z - s.street.z) < r) || null; }
  platformColliders(s) {
    const t = 0.4, y0 = s.pz0, y1 = s.pz1;
    return [{ x0: s.x0 - t, x1: s.x0, z0: y0 - 1, z1: y1 + 1 }, { x0: s.x1, x1: s.x1 + t, z0: y0 - 1, z1: y1 + 1 }, { x0: s.x0, x1: s.x1, z0: y0 - t, z1: y0 + 0.1 }, { x0: s.x0, x1: s.x1, z0: y1 - 0.1, z1: y1 + t }];
  }
  get deckY() { return DECK_Y; }
}

// ---------- helicóptero ----------
export function makeHeli() {
  const g = new THREE.Group(), red = new THREE.MeshStandardMaterial({ color: 0xc8202a, metalness: 0.4, roughness: 0.35 }), white = new THREE.MeshStandardMaterial({ color: 0xaeb4bb, roughness: 0.5 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1a1d22, metalness: 0.6, roughness: 0.4 }), glass = new THREE.MeshStandardMaterial({ color: 0x0c1220, roughness: 0.05, metalness: 0.9 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(1.25, 20, 14), red); body.scale.set(1, 0.9, 1.6); body.position.y = 1.55; g.add(body);
  const win = new THREE.Mesh(new THREE.SphereGeometry(1.0, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2.2), glass); win.scale.set(1, 0.9, 1.3); win.rotation.x = Math.PI / 2.4; win.position.set(0, 1.75, 1.1); g.add(win);
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.32, 4.6, 10), white); boom.rotation.x = Math.PI / 2; boom.position.set(0, 1.75, -3.6); g.add(boom);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.2, 0.7), red); fin.position.set(0, 2.25, -5.7); g.add(fin);
  const tail = new THREE.Group(); for (const r of [0, Math.PI / 2]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.3, 0.14), dark); b.rotation.x = r; tail.add(b); } tail.position.set(0.18, 2.3, -5.7); g.add(tail);
  for (const sx of [-0.85, 0.85]) { const sk = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 3.2), dark); sk.position.set(sx, 0.1, 0.2); g.add(sk); for (const sz of [-0.8, 0.9]) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.6, 0.08), dark); st.position.set(sx * 0.85, 0.4, sz); g.add(st); } }
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.5, 8), dark); mast.position.y = 2.85; g.add(mast);
  const rotor = new THREE.Group(); for (const r of [0, Math.PI / 2]) { const b = new THREE.Mesh(new THREE.BoxGeometry(9, 0.05, 0.32), dark); b.rotation.y = r; rotor.add(b); } rotor.position.y = 3.1; g.add(rotor);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff3030 })); beacon.position.set(0, 1.0, -1.2); g.add(beacon);
  g.rotation.order = 'YXZ'; g.userData.rotor = rotor; g.userData.tail = tail; g.userData.spin = 0;
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}
export function spinHeli(g, dt) { const s = g.userData; s.rotor.rotation.y += dt * s.spin * 30; s.tail.rotation.x += dt * s.spin * 40; }

// altura do chão ou do telhado embaixo de (x, z): para pousar e não atravessar prédios
export function surfaceAt(buildings, x, z) {
  for (const b of buildings) {
    if (Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2) {
      if (b.roofY != null && Math.abs(x - b.x) < (b.roofW || b.w) / 2 && Math.abs(z - b.z) < (b.roofD || b.d) / 2) return { y: b.roofY, b };
      return { y: b.kind === 'casa' ? b.h + 2.8 : b.h + 0.7, b, rough: true };
    }
  }
  return { y: 0.19, b: null };
}
