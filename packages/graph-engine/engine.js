// Motor de grafos: independente do renderer. Guarda nós e arestas carregados,
// calcula expansão, layout e contexto de exploração. As posições são derivadas
// e podem ser recalculadas sem tocar nos relacionamentos.
import { TOPICS, hash, rng } from '../domain/data.js';

function anchor(topic, radius) {
  const TKEYS = Object.keys(TOPICS), i = Math.max(0, TKEYS.indexOf(topic)), n = TKEYS.length || 1;
  const y = 1 - (i + 0.5) * 2 / n, r = Math.sqrt(1 - y * y), th = i * 2.399963;
  return [Math.cos(th) * r * radius, y * radius * 0.62, Math.sin(th) * r * radius];
}

export class GraphEngine {
  constructor(api, { maxVisible = 90, seedPerTopic = 3 } = {}) {
    this.api = api; this.maxVisible = maxVisible; this.seedPerTopic = seedPerTopic;
    this.scope = 'global';
    this.nodes = new Map(); this.edges = new Map();
    this.session = { selected: null, trail: [], visited: new Set(), expanded: new Set() };
    this.alpha = 0; this.tick = 0; this.listeners = [];
    this.memory = {}; // último snapshot por universo (em memória)
  }
  on(fn) { this.listeners.push(fn); }
  emit(type, data) { for (const f of this.listeners) f(type, data); }
  get radius() { return this.scope === 'pessoal' ? 30 : 52; }

  _add(post, near, flags = {}) {
    if (this.nodes.has(post.id)) return null;
    const r = rng(hash(post.id + this.scope));
    const a = anchor(post.topic, this.radius);
    const base = near ? [near.x, near.y, near.z] : a;
    const j = near ? 5 : 14;
    const n = { id: post.id, post, x: base[0] + (r() - .5) * j, y: base[1] + (r() - .5) * j, z: base[2] + (r() - .5) * j, vx: 0, vy: 0, vz: 0, ax: a[0], ay: a[1], az: a[2], addedAt: ++this.tick, seed: !!flags.seed, recovered: !!flags.recovered };
    this.nodes.set(n.id, n); return n;
  }
  _setEdges(list) {
    this.edges.clear();
    for (const e of list) if (this.nodes.has(e.source) && this.nodes.has(e.target)) this.edges.set(e.id, e);
  }
  ids() { return [...this.nodes.keys()]; }

  async load(scope) {
    this.scope = scope; this.nodes.clear(); this.edges.clear();
    this.session = { selected: null, trail: [], visited: new Set(), expanded: new Set() };
    const res = await this.api.seed(scope, this.seedPerTopic);
    for (const p of res.nodes) this._add(p, null, { seed: true });
    this._setEdges(res.edges);
    for (let i = 0; i < 220; i++) this.step(1, true); // pré-acomoda antes de mostrar
    this.alpha = 0.25;
    this.emit('reset');
  }

  async expand(id, limit = 5) {
    const parent = this.nodes.get(id); if (!parent) return { added: [], remaining: 0 };
    const res = await this.api.neighborhood(id, this.scope, this.ids(), limit);
    const added = [];
    for (const p of res.nodes) {
      const n = this._add(p, parent, { recovered: p.memory_state === 'LATENTE' || p.memory_state === 'ADORMECENDO' });
      if (n) added.push(n);
    }
    this.session.expanded.add(id);
    const dropped = this._density(id);
    const all = await this.api.edgesAmong(this.ids(), this.scope);
    this._setEdges(all);
    this.alpha = Math.max(this.alpha, 0.7);
    this.emit('changed', { added, dropped });
    return { added, remaining: res.remaining, dropped };
  }

  async reveal(postId) { // busca ou recuperação solicitada
    if (this.nodes.has(postId)) return this.nodes.get(postId);
    const res = await this.api.byIds([postId], this.scope);
    if (!res.nodes.length) return null;
    const p = res.nodes[0];
    const n = this._add(p, null, { recovered: p.memory_state !== 'ATIVA' });
    this._density(postId);
    this._setEdges(await this.api.edgesAmong(this.ids(), this.scope));
    this.alpha = Math.max(this.alpha, 0.5);
    this.emit('changed', { added: [n], dropped: [] });
    return n;
  }

  // Controle de densidade: recolhe as regiões mais antigas quando passa do limite.
  _density(keepId) {
    const dropped = [];
    if (this.nodes.size <= this.maxVisible) return dropped;
    const keep = new Set([keepId, this.session.selected, ...this.session.trail.slice(-4)]);
    for (const e of this.edges.values()) { if (e.source === keepId) keep.add(e.target); if (e.target === keepId) keep.add(e.source); }
    const cand = [...this.nodes.values()].filter(n => !keep.has(n.id)).sort((a, b) => a.addedAt - b.addedAt);
    while (this.nodes.size > this.maxVisible && cand.length) {
      const n = cand.shift(); this.nodes.delete(n.id); dropped.push(n.id);
      for (const e of this.edges.values()) if (e.source === n.id || e.target === n.id) { this.session.expanded.delete(e.source); this.session.expanded.delete(e.target); }
    }
    return dropped;
  }

  neighbors(id) {
    const out = [];
    for (const e of this.edges.values()) {
      if (e.source === id) out.push({ edge: e, other: this.nodes.get(e.target) });
      else if (e.target === id) out.push({ edge: e, other: this.nodes.get(e.source) });
    }
    return out.filter(x => x.other);
  }

  select(id, { pushTrail = true } = {}) {
    const s = this.session;
    if (id && pushTrail && s.selected && s.selected !== id) { s.trail.push(s.selected); if (s.trail.length > 30) s.trail.shift(); }
    s.selected = id; if (id) s.visited.add(id);
    this.emit('selection');
  }
  back() {
    const s = this.session;
    while (s.trail.length) { const id = s.trail.pop(); if (this.nodes.has(id)) { s.selected = id; this.emit('selection'); return id; } }
    return null;
  }

  async advanceEdge(id) { const e = await this.api.advanceEdge(id); if (e) this.edges.set(id, e); this.emit('edges'); return e; }
  async contestEdge(id) { const e = await this.api.contestEdge(id); if (e) this.edges.set(id, e); this.emit('edges'); return e; }
  async rejectEdge(id) { await this.api.rejectEdge(id); this.edges.delete(id); this.alpha = Math.max(this.alpha, .2); this.emit('edges'); }
  async createEdge(a, b, note) { const e = await this.api.createEdge(a, b, note, this.scope); this.edges.set(e.id, e); this.alpha = Math.max(this.alpha, .4); this.emit('edges'); return e; }
  insert(post) { const n = this._add(post, null, {}); if (n) { this.alpha = Math.max(this.alpha, .5); this.emit('changed', { added: [n], dropped: [] }); } return n; }

  // Layout por forças em 3D: repulsão, molas nas arestas e atração à constelação do assunto.
  step(dt = 1, force = false) {
    if (!force && this.alpha < 0.01) return false;
    const a = force ? 1 : Math.min(1, this.alpha * 2.2);
    const ns = [...this.nodes.values()];
    for (let i = 0; i < ns.length; i++) {
      const p = ns[i];
      for (let j = i + 1; j < ns.length; j++) {
        const q = ns[j];
        let dx = p.x - q.x, dy = p.y - q.y, dz = p.z - q.z;
        let d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > 3600) continue;
        if (d2 < 0.01) { dx = (i - j) * .1; dy = .1; dz = .07; d2 = 0.03; }
        const d = Math.sqrt(d2), f = Math.min(2.2, 260 / d2) / d;
        p.vx += dx * f; p.vy += dy * f; p.vz += dz * f;
        q.vx -= dx * f; q.vy -= dy * f; q.vz -= dz * f;
      }
      p.vx += (p.ax - p.x) * 0.0045; p.vy += (p.ay - p.y) * 0.0045; p.vz += (p.az - p.z) * 0.0045;
    }
    for (const e of this.edges.values()) {
      const p = this.nodes.get(e.source), q = this.nodes.get(e.target); if (!p || !q) continue;
      const dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      const same = p.post.topic === q.post.topic;
      const f = (d - (same ? 17 : 34)) * (same ? 0.012 : 0.004) / d;
      p.vx += dx * f; p.vy += dy * f; p.vz += dz * f; q.vx -= dx * f; q.vy -= dy * f; q.vz -= dz * f;
    }
    for (const n of ns) {
      n.vx *= 0.78; n.vy *= 0.78; n.vz *= 0.78;
      n.x += n.vx * a * dt; n.y += n.vy * a * dt; n.z += n.vz * a * dt;
    }
    if (!force) this.alpha *= 0.985;
    return true;
  }

  snapshot(camera, keepPath = true) {
    const s = this.session;
    const snap = {
      scope: this.scope, at: Date.now(), camera,
      nodes: [...this.nodes.values()].map(n => ({ id: n.id, x: +n.x.toFixed(2), y: +n.y.toFixed(2), z: +n.z.toFixed(2), seed: n.seed, recovered: n.recovered })),
      selected: s.selected, expanded: [...s.expanded],
      trail: keepPath ? s.trail.slice(-30) : [], visited: keepPath ? [...s.visited] : [],
      title: s.selected && this.nodes.get(s.selected) ? this.nodes.get(s.selected).post.title : null,
    };
    this.memory[this.scope] = snap;
    return snap;
  }

  async restore(snap) {
    this.scope = snap.scope; this.nodes.clear(); this.edges.clear();
    const res = await this.api.byIds(snap.nodes.map(n => n.id), snap.scope);
    const pos = new Map(snap.nodes.map(n => [n.id, n]));
    for (const p of res.nodes) {
      const s = pos.get(p.id), n = this._add(p, null, { seed: s.seed, recovered: s.recovered });
      n.x = s.x; n.y = s.y; n.z = s.z;
    }
    this._setEdges(res.edges);
    const has = (id) => this.nodes.has(id);
    this.session = { selected: has(snap.selected) ? snap.selected : null, trail: (snap.trail || []).filter(has), visited: new Set((snap.visited || []).filter(has)), expanded: new Set((snap.expanded || []).filter(has)) };
    this.alpha = 0.05;
    this.emit('reset');
  }
}
