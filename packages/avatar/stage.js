// Palco 3D do perfil: mostra o avatar girando, com arrastar para girar e enquadramento de corpo ou rosto.
import * as THREE from 'three';
import { createAvatar } from './index.js';

function ringTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256; const c = cv.getContext('2d');
  const g = c.createRadialGradient(128, 128, 30, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,196,119,0)'); g.addColorStop(0.62, 'rgba(255,196,119,0.05)'); g.addColorStop(0.8, 'rgba(255,196,119,0.55)'); g.addColorStop(0.86, 'rgba(255,196,119,0.12)'); g.addColorStop(1, 'rgba(255,196,119,0)');
  c.fillStyle = g; c.fillRect(0, 0, 256, 256); return new THREE.CanvasTexture(cv);
}

export class AvatarStage {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(26, 1, 0.1, 50);
    this.scene.add(new THREE.HemisphereLight(0xd6dcff, 0x1a1d29, 1.15));
    const key = new THREE.DirectionalLight(0xffffff, 1.7); key.position.set(2.5, 4, 3.5); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xffc477, 1.1); rim.position.set(-3, 2.5, -3); this.scene.add(rim);
    const fill = new THREE.DirectionalLight(0x7fa6ff, 0.5); fill.position.set(-3, 1, 2); this.scene.add(fill);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(0.75, 48), new THREE.MeshBasicMaterial({ map: ringTexture(), transparent: true, depthWrite: false }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = 0.002; this.scene.add(floor);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.62, 48), new THREE.MeshBasicMaterial({ color: 0x0e1424, transparent: true, opacity: 0.7 }));
    disc.rotation.x = -Math.PI / 2; this.scene.add(disc);
    this.pivot = new THREE.Group(); this.scene.add(this.pivot);
    this.rot = -0.35; this.vel = 0; this.focus = 'body'; this.fit = 0; this.idle = 0; this.drag = null;
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', (e) => { this.drag = { x: e.clientX }; this.idle = 0; try { canvas.setPointerCapture(e.pointerId); } catch (err) {} });
    canvas.addEventListener('pointermove', (e) => { if (!this.drag) return; const dx = e.clientX - this.drag.x; this.drag.x = e.clientX; this.vel = dx * 0.012; this.rot += this.vel; });
    const end = () => { this.drag = null; }; canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas);
    this.resize();
  }
  set(config) {
    if (this.av) this.pivot.remove(this.av.group);
    this.av = createAvatar(config); this.pivot.add(this.av.group); this.frameCamera(!this.cur);
  }
  setFocus(f) { this.focus = f; this.frameCamera(); }
  frameCamera(instant) {
    if (!this.av) return;
    const h = this.av.height, face = this.focus === 'face';
    const center = face ? h - (this.av.realistic ? 0.12 : 0.17) : h * 0.52, span = face ? (this.av.realistic ? 0.34 : 0.42) : h * 1.12;
    const fov = THREE.MathUtils.degToRad(this.camera.fov), aspect = this.camera.aspect || 1;
    const dist = (span / 2) / Math.tan(fov / 2) / Math.min(1, aspect * 1.2);
    this.target = { y: center, d: dist };
    if (instant || !this.cur) this.cur = { ...this.target };
  }
  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.frameCamera(true);
  }
  frame(dt) {
    if (!this.av || !this.cur) return;
    if (!this.drag) { this.idle += dt; this.vel *= 0.92; this.rot += this.vel; if (this.idle > 2.5) this.rot += dt * 0.25; }
    this.pivot.rotation.y = this.rot;
    this.cur.y += (this.target.y - this.cur.y) * 0.12; this.cur.d += (this.target.d - this.cur.d) * 0.12;
    this.camera.position.set(0, this.cur.y + 0.06, this.cur.d); this.camera.lookAt(0, this.cur.y, 0);
    this.av.update(dt, 0);
    this.renderer.render(this.scene, this.camera);
  }
  dispose() { this.ro.disconnect(); this.renderer.dispose(); }
}
