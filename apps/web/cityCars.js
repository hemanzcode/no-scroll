// Carros estacionados na beira das ruas: chegue perto, entre e dirija pela cidade.
// Cada carro estacionado ocupa espaço (ninguém atravessa); o que você dirige bate em prédios, postes e outros carros.
import * as THREE from 'three';
import { HALF, LINES, ROAD } from './cityWorld.js';
import { rng } from '../../packages/domain/data.js';

export class CityCars {
  constructor(scene, world, colliders, mobile) {
    this.scene = scene; this.world = world; this.colliders = colliders;
    const r = rng(77), slots = [];
    const off = ROAD / 2 - 1.3, gap = ROAD / 2 + 5;
    for (const v of LINES) for (let k = -HALF + 6; k < HALF - 6; k += 7) {
      if (LINES.some((l) => Math.abs(k - l) < gap)) continue;
      const side = r() < 0.5 ? 1 : -1;
      if (r() < 0.5) slots.push({ x: k, z: v + side * off, ry: side > 0 ? -Math.PI / 2 : Math.PI / 2 });
      else slots.push({ x: v + side * off, z: k, ry: side > 0 ? Math.PI : 0 });
    }
    const n = mobile ? 18 : 30, list = [];
    for (let i = 0; i < n && slots.length; i++) list.push(slots.splice(Math.floor(r() * slots.length), 1)[0]);
    this.list = list.map((s, i) => {
      const ci = i % world.carColors.length, g = world.makeCar(world.carColors[ci]);
      g.position.set(s.x, 0, s.z); g.rotation.y = s.ry; scene.add(g);
      const car = { id: 'car-' + i, ci, g, col: null };
      this.park(car); return car;
    });
  }
  // ocupa o lugar onde está parado
  park(car) {
    const p = car.g.position, a = car.g.rotation.y, hw = Math.abs(Math.sin(a)) * 2.1 + Math.abs(Math.cos(a)) * 0.9, hd = Math.abs(Math.cos(a)) * 2.1 + Math.abs(Math.sin(a)) * 0.9;
    car.col = { x0: p.x - hw, x1: p.x + hw, z0: p.z - hd, z1: p.z + hd, car: true };
    this.colliders.push(car.col);
  }
  unpark(car) { const i = this.colliders.indexOf(car.col); if (i >= 0) this.colliders.splice(i, 1); car.col = null; }
  near(p, r = 3.4) {
    let best = null, bd = r * r;
    for (const c of this.list) { if (!c.col) continue; const dx = p.x - c.g.position.x, dz = p.z - c.g.position.z, d = dx * dx + dz * dz; if (d < bd) { bd = d; best = c; } }
    return best;
  }
}

// Física simples de carro: aceleração, freio, ré e direção que fica mais leve parado
export function driveStep(car, input, dt) {
  const MAX = 19, REV = 6, ACC = 9, BRAKE = 16, DRAG = 0.6;
  let v = car.v || 0;
  if (input.throttle > 0.05) v += (v < 0 ? BRAKE : ACC) * input.throttle * dt;
  else if (input.throttle < -0.05) v += (v > 0 ? -BRAKE : -ACC * 0.6) * -input.throttle * dt;
  else v -= Math.sign(v) * Math.min(Math.abs(v), (DRAG + Math.abs(v) * 0.05) * dt * 3);
  v = Math.max(-REV, Math.min(MAX, v));
  const steer = input.steer * Math.min(1, Math.abs(v) / 4) * (1.25 - Math.min(0.6, Math.abs(v) / 30));
  car.heading = (car.heading ?? 0) + steer * Math.sign(v) * dt * 1.6;
  car.v = v;
  const dir = new THREE.Vector3(Math.sin(car.heading), 0, Math.cos(car.heading));
  return dir.multiplyScalar(v * dt);
}
