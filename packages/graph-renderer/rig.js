// Câmera orbital com inércia. Mouse: arrastar gira, botão direito move, roda dá zoom.
// Toque: um dedo move (ou gira, conforme o modo), pinça dá zoom, dois dedos giram.
import { Vector3 } from 'three';

export class Rig {
  constructor(camera, dom, { onTap, onDouble, onHover, onInput }) {
    this.cam = camera; this.dom = dom; this.cb = { onTap, onDouble, onHover, onInput };
    this.t = new Vector3(); this.theta = 0.5; this.phi = 1.32; this.r = 150;
    this.vT = 0; this.vP = 0; this.vPan = new Vector3(); this.vR = 0;
    this.touchMode = 'pan'; this.auto = 0;
    // Rotação contínua (imersão): gira ao redor do ponto focado e pausa enquanto a pessoa interage.
    this.spin = false; this.spinSpeed = 0.0024; this.spinVel = 0; this.lastInput = 0; this.spinDir = 1; this.tween = null; this.enabled = true;
    this.ptrs = new Map(); this.lastTap = null;
    const o = { passive: false };
    dom.addEventListener('pointerdown', e => this.down(e), o);
    dom.addEventListener('pointermove', e => this.move(e), o);
    dom.addEventListener('pointerup', e => this.up(e), o);
    dom.addEventListener('pointercancel', e => this.ptrs.delete(e.pointerId), o);
    dom.addEventListener('wheel', e => { e.preventDefault(); if (!this.enabled) return; this.stop(); this.vR += e.deltaY * (e.ctrlKey ? 0.004 : 0.00045); }, o);
    dom.addEventListener('contextmenu', e => e.preventDefault());
  }
  stop() { this.lastInput = performance.now(); this.tween = null; this.onStop && this.onStop(); this.cb.onInput && this.cb.onInput(); }
  down(e) {
    if (!this.enabled) return;
    try { this.dom.setPointerCapture(e.pointerId); } catch (err) {}
    this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), btn: e.button, shift: e.shiftKey, type: e.pointerType });
    this.pinch = null; this.vT = this.vP = 0; this.vPan.set(0, 0, 0); this.lastInput = performance.now();
  }
  move(e) {
    const p = this.ptrs.get(e.pointerId);
    if (!p) { if (e.pointerType === 'mouse' && this.enabled) this.cb.onHover && this.cb.onHover(e.clientX, e.clientY); return; }
    e.preventDefault();
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (Math.hypot(p.x - p.sx, p.y - p.sy) > 6) { p.moved = true; this.stop(); }
    if (this.ptrs.size === 1) {
      if (!p.moved) return;
      const rotate = p.type === 'mouse' ? (p.btn === 0 && !p.shift) : this.touchMode === 'rotate';
      if (rotate) { if (dx) this.spinDir = dx < 0 ? 1 : -1; this.vT = -dx * 0.0055; this.vP = -dy * 0.0055; this.theta += this.vT; this.phi += this.vP; }
      else this.pan(dx, dy, true);
    } else if (this.ptrs.size === 2) {
      const [a, b] = [...this.ptrs.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if (this.pinch) {
        this.r *= this.pinch.d / Math.max(20, d);
        this.vT = -(mx - this.pinch.mx) * 0.006; this.vP = -(my - this.pinch.my) * 0.006;
        this.theta += this.vT; this.phi += this.vP;
      }
      this.pinch = { d, mx, my }; a.moved = b.moved = true;
    }
  }
  pan(dx, dy, live) {
    const k = this.r * 0.0017, right = new Vector3().setFromMatrixColumn(this.cam.matrixWorld, 0), up = new Vector3().setFromMatrixColumn(this.cam.matrixWorld, 1);
    const d = right.multiplyScalar(-dx * k).add(up.multiplyScalar(dy * k));
    this.t.add(d); if (live) this.vPan.copy(d);
  }
  up(e) {
    const p = this.ptrs.get(e.pointerId); if (!p) return;
    this.ptrs.delete(e.pointerId); this.pinch = null;
    if (!p.moved && performance.now() - p.t < 450 && p.btn === 0) {
      const now = performance.now(), l = this.lastTap;
      if (l && now - l.t < 340 && Math.hypot(l.x - p.x, l.y - p.y) < 28) { this.lastTap = null; this.cb.onDouble(p.x, p.y); }
      else { this.lastTap = { t: now, x: p.x, y: p.y }; this.cb.onTap(p.x, p.y); }
    }
  }
  zoom(f) { this.stop(); this.tween = { t0: performance.now(), dur: 380, from: { t: this.t.clone(), r: this.r, theta: this.theta, phi: this.phi }, to: { t: this.t.clone(), r: this.r * f } }; }
  flyTo(v, r, dur = 900, angles) {
    this.vT = this.vP = this.vR = 0; this.vPan.set(0, 0, 0);
    this.tween = { t0: performance.now(), dur, from: { t: this.t.clone(), r: this.r, theta: this.theta, phi: this.phi }, to: { t: v.clone(), r: r ?? this.r, ...(angles || {}) } };
  }
  state() { return { t: this.t.toArray().map(n => +n.toFixed(2)), theta: +this.theta.toFixed(3), phi: +this.phi.toFixed(3), r: +this.r.toFixed(1) }; }
  set(s) { this.t.fromArray(s.t); this.theta = s.theta; this.phi = s.phi; this.r = s.r; this.tween = null; }
  update() {
    if (this.tween) {
      const w = this.tween, k = Math.min(1, (performance.now() - w.t0) / w.dur), e = 1 - Math.pow(1 - k, 3);
      this.t.lerpVectors(w.from.t, w.to.t, e); this.r = w.from.r + (w.to.r - w.from.r) * e;
      if (w.to.theta != null) this.theta = w.from.theta + (w.to.theta - w.from.theta) * e;
      if (w.to.phi != null) this.phi = w.from.phi + (w.to.phi - w.from.phi) * e;
      if (k >= 1) this.tween = null;
    } else if (!this.ptrs.size) {
      this.theta += this.vT; this.phi += this.vP; this.t.add(this.vPan);
      this.vT *= 0.92; this.vP *= 0.92; this.vPan.multiplyScalar(0.9);
      this.theta += this.auto;
      const now = performance.now(), active = this.spin && now - this.lastInput > 1600;
      this.spinVel += ((active ? this.spinSpeed * this.spinDir : 0) - this.spinVel) * 0.03;
      this.theta += this.spinVel;
      if (active) this.phi += Math.sin(now * 0.00021) * 0.00055; // leve balanço vertical para dar profundidade
    } else this.spinVel *= 0.8;
    this.r *= Math.exp(this.vR); this.vR *= 0.82;
    this.phi = Math.max(0.12, Math.min(Math.PI - 0.12, this.phi)); this.r = Math.max(13, Math.min(330, this.r));
    const s = Math.sin(this.phi);
    this.cam.position.set(this.t.x + this.r * s * Math.sin(this.theta), this.t.y + this.r * Math.cos(this.phi), this.t.z + this.r * s * Math.cos(this.theta));
    this.cam.lookAt(this.t); this.cam.updateMatrixWorld();
  }
}
