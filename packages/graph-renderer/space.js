// Renderer 3D. Lê o motor de grafos e desenha; nunca é a fonte dos dados.
import * as THREE from 'three';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { TOPICS } from '../domain/data.js';
import { drawCard, labelCanvas, glowCanvas, thumbHooks, live, TYPES, CW, CH } from './cards.js';
import { Rig } from './rig.js';

const VOID = 0x04060c;
// Níveis de confiança: uma conexão inferida nunca se parece com uma confirmada.
export const EDGE_STYLE = {
  inferida: { width: 1, dash: [0.5, 1.5], opacity: 0.3, color: 0x8fa6e8 },
  proposta: { width: 1.4, dash: [2.2, 1.3], opacity: 0.46, color: 0x8fa6e8 },
  corroborada: { width: 1.7, dash: null, opacity: 0.55, color: 0xa9bdf5 },
  confirmada: { width: 3, dash: null, opacity: 0.92, color: 0xdfe8ff },
  contestada: { width: 1.4, dash: [0.8, 0.8], opacity: 0.6, color: 0xff7d6b },
};
const CAP = 2600;

export class Space {
  constructor(canvas, engine, { mobile, handlers }) {
    this.engine = engine; this.mobile = mobile; this.canvas = canvas;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, alpha: false, powerPreference: 'high-performance' });
    this.pr = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2); r.setPixelRatio(this.pr); r.setClearColor(VOID);
    this.scene = new THREE.Scene(); this.scene.fog = new THREE.FogExp2(VOID, 0.0042);
    this.camera = new THREE.PerspectiveCamera(52, 1, 0.5, 1600);
    this.rig = new Rig(this.camera, canvas, {
      onTap: (x, y) => handlers.tap(this.pick(x, y)),
      onDouble: (x, y) => handlers.double(this.pick(x, y)),
      onHover: (x, y) => this.setHover(this.pick(x, y)),
      onInput: () => handlers.input && handlers.input(),
    });
    this.rig.onStop = () => { this.follow = false; }; this.ray = new THREE.Raycaster(); this.objs = new Map(); this.cards = [];
    this.ui = { hover: null, related: new Set() };
    this.off = { x: 0, y: 0, tx: 0, ty: 0 };
    this.glowTex = new THREE.CanvasTexture(glowCanvas());
    this.root = new THREE.Group(); this.scene.add(this.root);
    this._stars(); this._edges(); this.labels = new Map();
    this.frameMs = 16; this.slow = 0; thumbHooks.push((id) => this.redraw(id));
    this.resize(); window.addEventListener('resize', () => this.resize());
    engine.on((type, d) => { if (type === 'reset') this.sync(true); else if (type === 'changed') this.sync(false, d); else if (type === 'selection') this.refreshStates(); this.edgesDirty = true; });
  }

  _stars() {
    const n = this.mobile ? 1400 : 3200, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1, th = Math.random() * 6.283, rad = 380 + Math.random() * 620, s = Math.sqrt(1 - u * u);
      pos.set([rad * s * Math.cos(th), rad * u, rad * s * Math.sin(th)], i * 3);
      const b = 0.35 + Math.random() * 0.65, w = Math.random(); col.set([b * (0.8 + w * 0.2), b * 0.88, b * (1 - w * 0.2)], i * 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.85, fog: false, depthWrite: false })));
  }

  _edges() {
    this.lines = {};
    for (const [status, st] of Object.entries(EDGE_STYLE)) for (const hl of [0, 1]) {
      const geo = new LineSegmentsGeometry(); geo.setPositions(new Float32Array(CAP * 6)); geo.instanceCount = 0;
      const mat = new LineMaterial({ color: hl ? 0xffd9a0 : st.color, linewidth: st.width + (hl ? 0.4 : 0), transparent: true, opacity: st.opacity, depthWrite: false });
      const line = new LineSegments2(geo, mat); line.frustumCulled = false; line.renderOrder = 1;
      this.scene.add(line); this.lines[status + hl] = { line, geo, mat, base: st.opacity, arr: geo.attributes.instanceStart.data.array, hl };
    }
  }

  _makeNode(n) {
    const g = new THREE.Group(); g.position.set(n.x, n.y, n.z);
    const tint = new THREE.Color(TYPES[n.post.content_type].tint);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: tint, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.55, depthWrite: false }));
    glow.scale.setScalar(20); glow.renderOrder = 0;
    const cv = document.createElement('canvas'); cv.width = CW; cv.height = CH;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    if (this.mobile) { tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; } else tex.anisotropy = 4;
    const card = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    card.scale.set(9.6, 12, 1); card.renderOrder = 2; card.userData.id = n.id;
    g.add(glow, card); this.root.add(g);
    const o = { g, glow, card, cv, tex, born: performance.now(), node: n, k: 1 };
    this.objs.set(n.id, o); this.cards.push(card); this.redraw(n.id);
    return o;
  }
  _dropNode(id) {
    const o = this.objs.get(id); if (!o) return;
    this.root.remove(o.g); o.tex.dispose(); o.card.material.dispose(); o.glow.material.dispose();
    this.objs.delete(id); this.cards = this.cards.filter(c => c !== o.card);
  }
  sync(reset) {
    for (const id of [...this.objs.keys()]) if (reset || !this.engine.nodes.has(id)) this._dropNode(id);
    for (const n of this.engine.nodes.values()) if (!this.objs.has(n.id)) { const o = this._makeNode(n); if (reset) o.born -= 260 - Math.random() * 500; }
    this.refreshStates();
  }
  stateOf(id) {
    const s = this.engine.session, n = this.engine.nodes.get(id);
    return { selected: s.selected === id, hover: this.ui.hover === id, related: this.ui.related.has(id), visited: s.visited.has(id), expanded: s.expanded.has(id), recovered: n && n.recovered };
  }
  redraw(id) { const o = this.objs.get(id); if (!o) return; const st = this.stateOf(id); drawCard(o.cv.getContext('2d'), o.node.post, st); o.tex.needsUpdate = true; o.key = JSON.stringify(st); }
  redrawAll() { for (const id of this.objs.keys()) this.redraw(id); for (const l of this.labels.values()) { this.scene.remove(l); l.material.map.dispose(); } this.labels.clear(); }
  refreshStates() {
    const sel = this.engine.session.selected;
    this.ui.related = new Set(sel ? this.engine.neighbors(sel).map(x => x.other.id) : []);
    for (const id of this.objs.keys()) { const o = this.objs.get(id); if (o.key !== JSON.stringify(this.stateOf(id))) this.redraw(id); }
    this.edgesDirty = true;
  }
  setHover(id) { if (id === this.ui.hover) return; const prev = this.ui.hover; this.ui.hover = id; if (prev) this.redraw(prev); if (id) this.redraw(id); this.canvas.style.cursor = id ? 'pointer' : 'grab'; }

  pick(x, y) {
    const b = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((x - b.left) / b.width) * 2 - 1, -((y - b.top) / b.height) * 2 + 1), this.camera);
    const hit = this.ray.intersectObjects(this.cards, false)[0];
    return hit ? hit.object.userData.id : null;
  }

  focus(id, dur) { this.follow = true; const n = this.engine.nodes.get(id); if (n) this.rig.flyTo(new THREE.Vector3(n.x, n.y, n.z), this.mobile ? 64 : 31, dur); }
  overview(dur = 1100, k = 1) { this.follow = false;
    const c = new THREE.Vector3(); let m = 0; const ns = [...this.engine.nodes.values()];
    if (!ns.length) return; ns.forEach(n => c.add(new THREE.Vector3(n.x, n.y, n.z))); c.multiplyScalar(1 / ns.length);
    ns.forEach(n => m = Math.max(m, c.distanceTo(new THREE.Vector3(n.x, n.y, n.z))));
    const asp = this.camera.aspect; this.rig.flyTo(c, Math.min(320, (m + 14) / Math.tan(0.45) / Math.min(1, asp * 0.95) * k), dur);
  }
  setOffset(x, y) { this.off.tx = x; this.off.ty = y; }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    this.w = w; this.h = h; this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    for (const l of Object.values(this.lines)) l.mat.resolution.set(w, h);
  }

  _updateEdges() {
    const sel = this.engine.session.selected, counts = {};
    for (const k in this.lines) counts[k] = 0;
    const put = (L, k, ax, ay, az, bx, by, bz) => { const i = counts[k]; if (i >= CAP) return; L.arr.set([ax, ay, az, bx, by, bz], i * 6); counts[k] = i + 1; };
    for (const e of this.engine.edges.values()) {
      const a = this.engine.nodes.get(e.source), b = this.engine.nodes.get(e.target); if (!a || !b) continue;
      const st = EDGE_STYLE[e.status] ? e.status : 'inferida', hl = sel && (e.source === sel || e.target === sel) ? 1 : 0, k = st + hl, L = this.lines[k], dash = EDGE_STYLE[st].dash;
      if (!dash) { put(L, k, a.x, a.y, a.z, b.x, b.y, b.z); continue; }
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, len = Math.sqrt(dx * dx + dy * dy + dz * dz), per = dash[0] + dash[1];
      for (let s = 0; s < len; s += per) { const t0 = s / len, t1 = Math.min(1, (s + dash[0]) / len); put(L, k, a.x + dx * t0, a.y + dy * t0, a.z + dz * t0, a.x + dx * t1, a.y + dy * t1, a.z + dz * t1); }
    }
    for (const k in this.lines) { const L = this.lines[k]; L.geo.instanceCount = counts[k]; L.geo.attributes.instanceStart.data.needsUpdate = true; L.line.visible = counts[k] > 0; L.mat.opacity = L.hl ? Math.min(1, L.base + 0.4) : sel ? L.base * 0.38 : L.base; }
  }

  _updateLabels() {
    const acc = {};
    for (const n of this.engine.nodes.values()) { const a = acc[n.post.topic] || (acc[n.post.topic] = { x: 0, y: 0, z: 0, c: 0, top: -1e9 }); a.x += n.x; a.y += n.y; a.z += n.z; a.c++; a.top = Math.max(a.top, n.y); }
    for (const t of Object.keys(TOPICS)) {
      let s = this.labels.get(t); const a = acc[t];
      if (!a || a.c < 2) { if (s) s.visible = false; continue; }
      if (!s) { const tex = new THREE.CanvasTexture(labelCanvas(TOPICS[t].name, TOPICS[t].hue)); tex.colorSpace = THREE.SRGBColorSpace; s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, fog: false })); s.scale.set(44, 5.5, 1); s.renderOrder = 3; this.scene.add(s); this.labels.set(t, s); }
      s.visible = true; s.position.set(a.x / a.c, a.top + 11, a.z / a.c);
      const d = s.position.distanceTo(this.camera.position); s.material.opacity = Math.max(0, Math.min(0.62, (d - 48) / 70));
    }
  }

  frame(now) {
    const dt = now - (this.last || now); this.last = now; this.frameMs += (dt - this.frameMs) * 0.05;
    // Adaptação à capacidade gráfica: reduz a resolução se a taxa de quadros cair.
    if (this.frameMs > 30 && this.pr > 1 && ++this.slow > 90) { this.pr = 1; this.renderer.setPixelRatio(1); this.resize(); }
    const moved = this.engine.step();
    if (moved && this.follow && !this.rig.ptrs.size) { const f = this.engine.nodes.get(this.engine.session.selected); if (f) { if (this.rig.tween) this.rig.tween.to.t.set(f.x, f.y, f.z); else this.rig.t.lerp(new THREE.Vector3(f.x, f.y, f.z), 0.1); } }
    this.rig.update();
    const sel = this.engine.session.selected, cp = this.camera.position, far = this.mobile ? 190 : 270;
    for (const o of this.objs.values()) {
      const n = o.node; if (moved) o.g.position.set(n.x, n.y, n.z);
      const age = Math.min(1, (now - o.born) / 520), grow = age <= 0 ? 0 : 1 - Math.pow(1 - age, 3);
      const isSel = sel === n.id, target = (isSel ? 1.22 : this.ui.hover === n.id ? 1.08 : 1);
      o.k += (target - o.k) * 0.18; const k = o.k * grow;
      o.card.scale.set(9.6 * k, 12 * k, 1); o.glow.scale.setScalar(20 * grow);
      const d = o.g.position.distanceTo(cp), lod = Math.max(0, Math.min(1, (far - d) / 50));
      const dim = sel && !isSel && !this.ui.related.has(n.id) ? 0.36 : 1;
      o.card.material.opacity = lod * dim * grow; o.card.visible = lod > 0.01;
      o.glow.material.opacity = (0.3 + (1 - lod) * 0.6) * (dim < 1 ? 0.5 : 1) * grow;
    }
    this.liveTick = (this.liveTick || 0) + 1;
    if (this.liveTick % 2 === 0) for (const [id, el] of live) if (!el.paused && this.objs.has(id)) this.redraw(id);
    if (moved || this.edgesDirty) { this._updateEdges(); this.edgesDirty = false; }
    this._updateLabels();
    const f = this.off; f.x += (f.tx - f.x) * 0.12; f.y += (f.ty - f.y) * 0.12;
    if (Math.abs(f.x) > 0.5 || Math.abs(f.y) > 0.5) this.camera.setViewOffset(this.w, this.h, f.x, f.y, this.w, this.h); else this.camera.clearViewOffset();
    this.renderer.render(this.scene, this.camera);
  }
}
