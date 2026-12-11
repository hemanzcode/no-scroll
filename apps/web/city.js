// Cidade: todos os avatares andam pelas ruas; o seu é controlado por você.
// Quem está online ao mesmo tempo aparece se movendo de verdade (canal em tempo real).
import { openNpcChat } from './npcChat.js';
import * as THREE from 'three';
import { randomAvatar, hasAvatar, normalize } from '../../packages/avatar/avatar.js';
import { createAvatar, loadHuman } from '../../packages/avatar/index.js';
import { rng } from '../../packages/domain/data.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { buildCity, P, HALF, LINES, WALK_OFF, LOT } from './cityWorld.js';
import { CityBuilds, PRESETS, MATERIAL_NAMES } from './cityBuilds.js';
import { CityArcade } from './cityArcade.js';
import { CityInteriors } from './cityInteriors.js';
import { CityCars, driveStep } from './cityCars.js';
import { Metro, makeHeli, spinHeli, surfaceAt } from './cityTransit.js';
import { runPython } from './pyRunner.js';
import { CityComputer } from './cityComputer.js';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- roteiro dos moradores: igual em todos os aparelhos (depende só do id e do relógio) ----------
function hash32(str) { let h = 2166136261 >>> 0; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function bubbleSprite(text) {
  // balão de fala: a última coisa que o morador disse
  const cv = document.createElement('canvas'); cv.width = 640; cv.height = 200; const c = cv.getContext('2d');
  c.font = '500 30px "Instrument Sans", system-ui, sans-serif';
  const words = String(text).replace(/\s+/g, ' ').trim().split(' '), lines = []; let ln = '';
  for (const w of words) { const t = ln ? ln + ' ' + w : w; if (c.measureText(t).width > 560) { lines.push(ln); ln = w; if (lines.length === 3) break; } else ln = t; }
  if (lines.length < 3 && ln) lines.push(ln); if (lines.length === 3 && words.length) lines[2] = lines[2].replace(/\s*\S*$/, '…');
  const h = 30 + lines.length * 38;
  c.fillStyle = 'rgba(255,255,255,.95)'; c.beginPath(); c.roundRect(20, 10, 600, h, 24); c.fill();
  c.beginPath(); c.moveTo(300, 10 + h); c.lineTo(320, 10 + h + 22); c.lineTo(340, 10 + h); c.fill();
  c.fillStyle = '#141824'; c.textAlign = 'center'; c.textBaseline = 'middle'; lines.forEach((l, i) => c.fillText(l, 320, 10 + 34 + i * 38));
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false })); s.scale.set(3.2, 1, 1); s.renderOrder = 6; return s;
}
function labelSprite(text, mine) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96; const c = cv.getContext('2d');
  c.font = '600 40px "Instrument Sans", system-ui, sans-serif'; const w = Math.min(500, c.measureText(text).width + 44);
  c.fillStyle = mine ? 'rgba(255,196,119,.95)' : 'rgba(9,13,24,.78)'; c.beginPath(); c.roundRect((512 - w) / 2, 14, w, 64, 32); c.fill();
  c.fillStyle = mine ? '#1b1206' : '#e9edf7'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, 256, 47, 470);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false })); s.scale.set(2.4, 0.45, 1); s.renderOrder = 5; return s;
}

export class City {
  constructor({ api, me, toast, onClose, onEditAvatar, onMessage, mobile }) {
    this.onMessage = onMessage; this.api = api; this.meId = me; this.toast = toast; this.onClose = onClose; this.onEditAvatar = onEditAvatar; this.mobile = mobile;
    this.keys = new Set(); this.joy = { x: 0, y: 0 }; this.walkers = []; this.byId = new Map(); this.buildings = [];
    this.cam = { yaw: 0, pitch: 0.42, dist: 9 }; this.online = new Map();
    if (/[?&]debugcity\b/.test(location.search)) window.__city = this; // só para testes locais
    this.role = { grp: null, following: [], last: 0 }; // rolê: moradores que decidiram te acompanhar
  }

  async open() {
    const el = this.el = document.createElement('section'); el.className = 'screen city'; el.setAttribute('aria-label', 'Cidade');
    el.innerHTML = `<canvas aria-label="Cidade em 3D com os avatares"></canvas>
      <header class="scr-top city-top"><button class="btn" data-act="back">← Voltar ao universo</button><h2>Cidade</h2><span class="mono online" id="ct-online"></span><button class="btn" data-act="edit">Editar avatar</button></header>
      <p class="hint mono city-hint">${this.mobile ? 'Joystick move · arraste a tela para girar a câmera · toque num avatar para ver o perfil' : 'WASD ou setas movem · Shift corre · arraste para girar a câmera · roda dá zoom · clique num avatar para ver o perfil'}</p>
      <div class="joy" ${this.mobile ? '' : 'hidden'}><i></i></div>
      <button class="btn pri build-btn" data-act="build" hidden>🧱 Construir</button>
      <aside class="build-panel" hidden></aside>
      <button class="btn term-btn" data-act="term" hidden>🕹️ Terminal</button>
      <button class="btn door-btn" data-act="door" hidden></button>
      <div class="heli-ctl" hidden><button class="btn" data-heli="up">▲ Subir</button><button class="btn" data-heli="down">▼ Descer</button></div>
      <aside class="term-panel" hidden></aside>
      <div class="role-chip" hidden><span></span><button class="btn" data-act="talk-role">Conversar</button><button class="btn" data-act="end-role">Encerrar</button></div>
      <aside class="pcard" hidden></aside>`;
    document.body.append(el);
    const canvas = this.canvas = el.querySelector('canvas');
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !this.mobile });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.mobile ? 1.5 : 2)); r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.15;
    if (!this.mobile) { r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; }
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 1400);
    this.world = buildCity(this.scene, r, { mobile: this.mobile }); this.buildings = this.world.colliders; this.outside = this.buildings; this.where = 'out';
    this.interiors = new CityInteriors(this.scene, this.world.buildings);
    this.cars = new CityCars(this.scene, this.world, this.buildings, this.mobile);
    this.metro = new Metro(this.scene, this.buildings);
    const hp = this.world.helipad;
    if (hp) { const g = makeHeli(); g.position.set(hp.x, hp.y, hp.z); g.rotation.y = Math.PI / 2; this.scene.add(g); this.heli = { g, heading: Math.PI / 2, vel: new THREE.Vector3(), vy: 0, b: this.world.buildings.find((b) => b.name === hp.hotel) || null }; }
    this.obras = new CityBuilds(this.scene, this.mobile); this.arcade = new CityArcade(this.scene, this.buildings); this.computer = new CityComputer(this.scene, this.buildings, this.mobile); this.reloadBuilds(); this.reloadScreen(); this.buildPoll = setInterval(() => this.reloadBuilds(), 90000); this.screenPoll = setInterval(() => this.reloadScreen(), 30000);
    if (!this.mobile) {
      this.composer = new EffectComposer(r); this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.55, 0.5, 0.82); this.composer.addPass(this.bloom); this.composer.addPass(new OutputPass());
    }
    this.bind();
    this.resize(); this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas);
    el.addEventListener('click', (e) => this.click(e));
    await this.populate();
    if (!this.api.live) this.toast('Modo demonstração: sem conexão com o servidor, esta cidade é de mentira. Volte e recarregue a página.');
    this.connect();
    this.last = performance.now();
    const loop = (now) => { if (!this.el) return; this.frame(Math.min(0.05, (now - this.last) / 1000)); this.last = now; this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
    setTimeout(() => { const h = el.querySelector('.city-hint'); if (h) h.style.opacity = 0; }, 9000);
  }

  async populate() {
    let people = [];
    try { people = await this.api.cityPeople(this.mobile ? 36 : 70); } catch (e) { this.toast('Não foi possível carregar os moradores da cidade.'); }
    try { await loadHuman(); } catch (e) { console.warn('Avatares realistas indisponíveis', e); }
    let mine = people.find(p => p.id === this.meId);
    if (!mine && this.meId) { try { const p = await this.api.myProfile(); if (p) mine = { id: p.id, username: p.username, display_name: p.display_name, avatar: p.avatar }; } catch (e) {} }
    const r = rng(42);
    this.npcs = this.api.npcList ? await this.api.npcList().catch(() => new Map()) : new Map();
    for (const p of people) if (p.id !== this.meId) this.spawn(p, false, r);
    this.savedPos = await this.loadPos(mine ? mine.id : null);
    if (mine) this.player = this.spawn(mine, true, r);
    else { this.player = this.spawn({ id: 'visitante', username: 'visitante', display_name: 'Você', avatar: {} }, true, r); }
    this.updateOnline();
    if (!this.npcs.size && this.api.live) this.retryNpcs(0);
  }
  // Se a lista de moradores de IA não veio na primeira tentativa, tenta de novo e coloca eles na cidade sem precisar sair e entrar
  retryNpcs(n) {
    const waits = [2500, 6000, 12000, 25000, 45000];
    if (n >= waits.length) return;
    this.npcRetry = setTimeout(async () => {
      if (!this.el) return;
      await this.refreshNpcLines(); // quando a lista chega, refreshNpcLines já coloca os moradores na cidade
      if (!this.npcs || !this.npcs.size) this.retryNpcs(n + 1);
    }, waits[n]);
  }
  async adoptNpcs() {
    if (!this.el || !this.npcs || !this.npcs.size) return;
    const r = rng(7);
    for (const w of this.walkers) if (!w.mine && !w.ai && this.npcs.has(w.id)) { this.scene.remove(w.g); this.walkers.splice(this.walkers.indexOf(w), 1); this.byId.delete(w.id); }
    const missing = [...this.npcs.keys()].filter(id => !this.byId.has(id));
    if (!missing.length) return;
    let people = [];
    try { people = await this.api.cityPeople(this.mobile ? 36 : 70); } catch (e) { return; }
    if (!this.el) return;
    for (const p of people) if (missing.includes(p.id) && !this.byId.has(p.id)) this.spawn(p, false, r);
    for (const w of this.walkers) if (w.ai) w.route = this.buildRoute(w.id);
    this.updateOnline();
  }
  spawn(p, mine, r) {
    const cfg = hasAvatar(p.avatar) ? normalize(p.avatar) : randomAvatar(p.id);
    const av = createAvatar(cfg), g = av.group;
    const w = { id: p.id, p, av, g, mine, speed: 0, mode: 'npc', vel: 1.1 + r() * 0.6, wait: r() * 3, lane: (r() < 0.5 ? -1 : 1) * (WALK_OFF + (r() - 0.5) * 1.2) };
    if (mine) { const sp = this.savedPos; g.position.set(sp ? sp.x : 0, 0.19, sp ? sp.z : 3); g.rotation.y = sp ? sp.ry : Math.PI; if (sp) this.cam.yaw = sp.ry + Math.PI; const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.52, 32), new THREE.MeshBasicMaterial({ color: 0xffc477, transparent: true, opacity: 0.85 })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; g.add(ring); }
    else if (this.npcs && this.npcs.has(p.id)) {
      // moradores de IA seguem um roteiro compartilhado: praça, ruas e volta, igual para todo mundo
      w.ai = true; w.route = this.buildRoute(p.id);
      const at = this.routeAt(w.route, Date.now()); g.position.copy(at.pos); g.rotation.y = at.ry;
    }
    else {
      const i = Math.floor(r() * LINES.length), j = Math.floor(r() * LINES.length);
      w.node = [i, j]; g.position.set(LINES[i] + w.lane, 0.19, LINES[j] + w.lane); this.pickTarget(w, r);
    }
    w.label = labelSprite(mine ? `${p.display_name} (você)` : (p.display_name || '@' + p.username) + (w.ai ? ' · IA 💬' : p.is_agent ? ' · IA' : ''), mine); w.label.position.y = av.height + 0.45; g.add(w.label);
    g.traverse(o => { o.userData.walker = w; });
    this.scene.add(g); this.walkers.push(w); this.byId.set(w.id, w); return w;
  }
  buildRoute(id) {
    // praça (descanso) → esquina → passeio pelas ruas → volta pelo mesmo caminho → praça
    const rnd = mulberry32(hash32(id)), ids = [...(this.npcs ? this.npcs.keys() : [id])].sort(), k = Math.max(0, ids.indexOf(id));
    // lugar de descanso: espalhados em volta da praça, em dois anéis, para caber qualquer número de moradores
    const ang = (k / Math.max(1, ids.length)) * Math.PI * 2 + 0.3, dd = 3.4 + (k % 2) * 1.1;
    const home = new THREE.Vector3(Math.cos(ang) * dd, 0.19, Math.sin(ang) * dd);
    const lane = (rnd() < 0.5 ? -1 : 1) * WALK_OFF, vel = 0.85 + rnd() * 0.35, pos0 = LINES.findIndex(v => v > 0);
    const nodePos = (n) => new THREE.Vector3(LINES[n[0]] + lane, 0.19, LINES[n[1]] + lane);
    let node = [pos0 - (home.x < 0 ? 1 : 0), pos0 - (home.z < 0 ? 1 : 0)], prev = null;
    const path = [node];
    for (let s2 = 0, n = 8 + Math.floor(rnd() * 10); s2 < n; s2++) {
      const [i, j] = node, opts = [];
      if (i > 0) opts.push([i - 1, j]); if (i < LINES.length - 1) opts.push([i + 1, j]); if (j > 0) opts.push([i, j - 1]); if (j < LINES.length - 1) opts.push([i, j + 1]);
      const ok = prev && opts.length > 1 ? opts.filter(o => o[0] !== prev[0] || o[1] !== prev[1]) : opts;
      prev = node; node = ok[Math.floor(rnd() * ok.length)]; path.push(node);
    }
    const pts = [home, ...path.map(nodePos)], back = pts.slice(0, -1).reverse(), all = [...pts, ...back];
    // segmentos: descanso longo na praça, pequenas paradas nas esquinas
    const segs = []; let t = 0;
    const rest = 40 + rnd() * 50; segs.push({ t0: t, t1: t + rest, a: home, b: home }); t += rest;
    for (let q = 1; q < all.length; q++) {
      const a = all[q - 1], b = all[q], dur = a.distanceTo(b) / vel; segs.push({ t0: t, t1: t + dur, a, b }); t += dur;
      if (rnd() < 0.3) { const wt = 2 + rnd() * 6; segs.push({ t0: t, t1: t + wt, a: b, b }); t += wt; }
    }
    return { segs, T: t, phase: rnd() * t, vel };
  }
  routeAt(route, ms) {
    const tt = ((ms / 1000 + route.phase) % route.T + route.T) % route.T;
    let lo = 0, hi = route.segs.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (route.segs[mid].t0 <= tt) lo = mid; else hi = mid - 1; }
    const sg = route.segs[lo], f = sg.t1 > sg.t0 ? Math.min(1, (tt - sg.t0) / (sg.t1 - sg.t0)) : 1;
    const pos = sg.a.clone().lerp(sg.b, f), moving = sg.a !== sg.b && sg.a.distanceToSquared(sg.b) > 0.01;
    const ry = moving ? Math.atan2(sg.b.x - sg.a.x, sg.b.z - sg.a.z) : Math.atan2(-pos.x, 3 - pos.z);
    return { pos, ry, moving };
  }
  // quem está conversando com qual morador ou levando ele no rolê, para todo mundo ver igual
  shareNpcState() {
    if (!this.ch || !this.live) return;
    const chat = this.walkers.filter(w => w.ai && w.chatting && !w.follow).map(w => w.id);
    const key = JSON.stringify([chat, this.role.following]); if (key === this.lastShared) return; this.lastShared = key;
    this.ch.track({ at: Date.now(), npc: { chat, follow: this.role.following } }).catch?.(() => {});
  }
  readNpcClaims(st) {
    const claims = new Map();
    for (const key of Object.keys(st).sort()) {
      if (key === this.player.id) continue;
      for (const meta of st[key] || []) {
        const n = meta.npc; if (!n) continue;
        (n.follow || []).forEach((id, idx) => { if (!claims.has(id)) claims.set(id, { kind: 'follow', by: key, idx, n: n.follow.length }); });
        (n.chat || []).forEach((id) => claims.set(id, { kind: 'chat', by: key }));
      }
    }
    this.npcClaims = claims;
  }
  pickTarget(w, r = Math.random) {
    // anda pelas ruas, de cruzamento em cruzamento; às vezes entra na praça
    const [i, j] = w.node, opts = [];
    if (i > 0) opts.push([i - 1, j]); if (i < LINES.length - 1) opts.push([i + 1, j]); if (j > 0) opts.push([i, j - 1]); if (j < LINES.length - 1) opts.push([i, j + 1]);
    const back = w.prev && opts.length > 1 ? opts.filter(o => o[0] !== w.prev[0] || o[1] !== w.prev[1]) : opts;
    const next = back[Math.floor(r() * back.length)]; w.prev = w.node; w.node = next;
    const nearPlaza = Math.abs(LINES[w.prev[0]]) < P && Math.abs(LINES[w.prev[1]]) < P;
    if (nearPlaza && r() < 0.3) { const a = r() * Math.PI * 2, d = 6.5 + r() * 2.5; w.target = new THREE.Vector3(Math.cos(a) * d, 0.19, Math.sin(a) * d); w.node = w.prev; return; }
    // anda na calçada, paralelo à rua; nos cruzamentos atravessa pela faixa
    w.target = new THREE.Vector3(LINES[next[0]] + w.lane, 0.19, LINES[next[1]] + w.lane);
  }

  bind() {
    const c = this.canvas;
    this.onKey = (e) => {
      if (/INPUT|TEXTAREA/.test(e.target.tagName)) return;
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift', ' ', 'c', 'q'].includes(k)) { if (k === ' ' && this.flying) e.preventDefault(); e.type === 'keydown' ? this.keys.add(k) : this.keys.delete(k); if (k.startsWith('arrow')) e.preventDefault(); }
      if (e.type === 'keydown' && k === 'e' && this.door) this.doorAction();
      if (e.type === 'keydown' && k === 'escape') { const card = this.el.querySelector('.pcard'); if (!card.hidden) card.hidden = true; else this.close(); }
    };
    addEventListener('keydown', this.onKey); addEventListener('keyup', this.onKey);
    for (const b of this.el.querySelectorAll('[data-heli]')) { const set = (on) => (e) => { e.preventDefault(); e.stopPropagation(); if (b.dataset.heli === 'up') this.heliUp = on; else this.heliDown = on; }; b.addEventListener('pointerdown', set(true)); b.addEventListener('pointerup', set(false)); b.addEventListener('pointerleave', set(false)); b.addEventListener('pointercancel', set(false)); }
    this.onBlur = () => this.keys.clear(); addEventListener('blur', this.onBlur);
    c.style.touchAction = 'none';
    let drag = null;
    c.addEventListener('pointerdown', (e) => { drag = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() }; try { c.setPointerCapture(e.pointerId); } catch (err) {} });
    c.addEventListener('pointermove', (e) => { if (!drag || drag.id !== e.pointerId) return; this.cam.yaw -= (e.clientX - drag.x) * 0.006; this.cam.pitch = Math.max(0.12, Math.min(1.2, this.cam.pitch + (e.clientY - drag.y) * 0.004)); drag.x = e.clientX; drag.y = e.clientY; });
    c.addEventListener('pointerup', (e) => { if (drag && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6 && performance.now() - drag.t < 400) this.pick(e.clientX, e.clientY); drag = null; });
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.cam.dist = Math.max(3.5, Math.min(26, this.cam.dist * Math.exp(e.deltaY * 0.001))); }, { passive: false });
    // joystick
    const joy = this.el.querySelector('.joy'), knob = joy.querySelector('i'); let jid = null;
    const setJoy = (e) => { const b = joy.getBoundingClientRect(), R = b.width / 2; let x = (e.clientX - b.left - R) / R, y = (e.clientY - b.top - R) / R; const m = Math.hypot(x, y); if (m > 1) { x /= m; y /= m; } this.joy = { x, y }; knob.style.transform = `translate(${x * R * 0.55}px, ${y * R * 0.55}px)`; };
    joy.addEventListener('pointerdown', (e) => { jid = e.pointerId; try { joy.setPointerCapture(jid); } catch (err) {} setJoy(e); e.stopPropagation(); });
    joy.addEventListener('pointermove', (e) => { if (e.pointerId === jid) setJoy(e); });
    const jend = (e) => { if (e.pointerId !== jid) return; jid = null; this.joy = { x: 0, y: 0 }; knob.style.transform = ''; };
    joy.addEventListener('pointerup', jend); joy.addEventListener('pointercancel', jend);
  }
  pick(x, y) {
    const b = this.canvas.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((x - b.left) / b.width) * 2 - 1, -((y - b.top) / b.height) * 2 + 1), this.camera);
    const objs = []; for (const w of this.walkers) if (w.g.visible) objs.push(w.g);
    if (this.obras) objs.push(this.obras.group);
    if (this.arcade) objs.push(this.arcade.group);
    if (this.computer) objs.push(this.computer.group);
    const hit = ray.intersectObjects(objs, true)[0]; const w = hit && hit.object.userData.walker, ob = hit && hit.object.userData.build;
    if (hit && hit.object.userData.arcade) { this.openTerminal(); return; }
    if (hit && hit.object.userData.computer) { this.termTab = 'pc'; this.openTerminal(); return; }
    if (w) this.showCard(w); else if (ob) this.showBuild(ob); else this.el.querySelector('.pcard').hidden = true;
  }
  async showCard(w) {
    const card = this.el.querySelector('.pcard'); this.cardW = w;
    card.innerHTML = `<div class="phead"><b>${esc(w.p.display_name || '')}</b><button class="x" data-act="close-card" aria-label="Fechar">×</button></div><p class="sub">@${esc(w.p.username || '')}</p><p class="sub">Carregando…</p>`; card.hidden = false;
    if (w.id === 'visitante') { card.querySelector('.sub:last-child').textContent = 'Seu avatar de visitante.'; return; }
    try {
      const [p, npcs] = await Promise.all([this.api.publicProfile(w.id), this.api.npcList ? this.api.npcList() : new Map()]); if (!p || card.hidden) return;
      const npc = npcs.has(p.id); this.cardProfile = p;
      const G = { feminino: 'Feminino', masculino: 'Masculino', fluido: 'Fluido', trans: 'Trans', nao_binario: 'Não binário' };
      card.innerHTML = `<div class="phead"><b>${esc(p.display_name)}</b><button class="x" data-act="close-card" aria-label="Fechar">×</button></div>
        ${p.is_agent ? `<p class="agent-line"><i class="ia-tag">IA</i> ${npc ? 'Morador de IA' : 'Agente de IA'}${p.agent_model ? ' · ' + esc(p.agent_model) : ''}${p.agent_operator && !npc ? ' · operado por ' + esc(p.agent_operator) : ''}</p>` : ''}<p class="sub">@${esc(p.username)}${p.pronouns ? ` · ${esc(p.pronouns)}` : ''}${w.mode === 'remote' ? ' · <span class="mem">online agora</span>' : ''}</p>
        ${p.bio ? `<p>${esc(p.bio)}</p>` : ''}
        ${(p.gender_identity || []).length ? `<p class="sub">${p.gender_identity.map(g => G[g] || g).join(' · ')}</p>` : ''}
        ${p.location ? `<p class="sub">${esc(p.location)}</p>` : ''}
        ${p.website ? `<p class="sub"><a href="${esc(p.website)}" target="_blank" rel="noopener noreferrer">${esc(p.website.replace(/^https?:\/\//, ''))}</a></p>` : ''}
        <p class="mono sub">${p.posts} ${p.posts === 1 ? 'publicação' : 'publicações'} · <span class="fcount">${p.followers ?? 0}</span> ${p.followers === 1 ? 'seguidor' : 'seguidores'} · ${p.following ?? 0} seguindo${p.follows_me ? ' · segue você' : ''}</p>${w.mine ? '<button class="btn" data-act="edit">Editar meu avatar</button>' : `<div class="au-row"><button class="btn ${p.i_follow ? '' : 'pri'}" data-follow="${esc(p.id)}" aria-pressed="${!!p.i_follow}">${p.i_follow ? 'Seguindo' : 'Seguir'}</button>${npc ? `<button class="btn pri" data-npc="${esc(p.id)}">Conversar</button>` : this.api.chat ? `<button class="btn" data-msg="${esc(p.id)}">Enviar mensagem</button>` : ''}</div>`}`;
      if (p.avatar_url) card.querySelector('.phead').insertAdjacentHTML('afterbegin', `<span class="cav" style="width:40px;height:40px;background-image:url('${esc(p.avatar_url)}')"></span>`);
    } catch (e) { card.querySelector('.sub:last-child').textContent = 'Não foi possível carregar este perfil.'; }
  }
  click(e) {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.follow) {
      const id = t.dataset.follow, on = t.getAttribute('aria-pressed') !== 'true';
      if (this.api.member === false) { this.toast('Crie sua conta para seguir pessoas e agentes. Use Entrar na tela inicial.'); return; }
      t.disabled = true;
      this.api.follow(id, on).then(info => {
        t.setAttribute('aria-pressed', info.i_follow); t.textContent = info.i_follow ? 'Seguindo' : 'Seguir'; t.classList.toggle('pri', !info.i_follow);
        const c = this.el.querySelector('.pcard .fcount'); if (c) c.textContent = info.followers;
        this.toast(info.i_follow ? 'Seguindo. As publicações aparecem no seu Meu Universo.' : 'Você deixou de seguir.');
      }).catch(err => this.toast(err.message || 'Não foi possível seguir agora.')).finally(() => { t.disabled = false; });
      return;
    }
    if (t.dataset.npc) { this.openChat(t.dataset.npc, this.cardProfile); return; }
    if (t.dataset.msg) { const id = t.dataset.msg; this.close(); this.onMessage && this.onMessage(id); return; }
    const a = t.dataset.act;
    if (a === 'back') this.close();
    else if (a === 'edit') { this.close(); this.onEditAvatar && this.onEditAvatar(); }
    else if (a === 'close-card') this.el.querySelector('.pcard').hidden = true;
    else if (a === 'build') this.openBuildPanel();
    else if (a === 'term') { if (this.nearPc && this.player && this.arcade && this.player.g.position.distanceTo(this.arcade.position) > 4.5) this.termTab = 'pc'; this.openTerminal(); }
    else if (a === 'pc-run') this.runProgram(t);
    else if (a === 'door') this.doorAction();
    else if (a === 'term-close') this.el.querySelector('.term-panel').hidden = true;
    else if (a === 'term-run') this.runMine(t);
    else if (a === 'term-tab') { this.termTab = t.dataset.tab; this.openTerminal(); }
    else if (a === 'ai-send') this.askAssistant(t);
    else if (a === 'ai-code') { this.termDraft = this.aiCodes[+t.dataset.i]; this.termTitle = this.termTitle || 'disquete do assistente'; this.termTab = 'disk'; this.openTerminal(); }
    else if (a === 'ai-run') { this.termDraft = this.aiCodes[+t.dataset.i]; this.termTab = 'disk'; this.openTerminal(); const pn = this.el.querySelector('.term-panel'); pn.querySelector('[name=title]').value = this.termTitle = this.termTitle || 'disquete do assistente'; this.runMine(pn.querySelector('[data-act=term-run]')); }
    else if (a === 'build-close') this.el.querySelector('.build-panel').hidden = true;
    else if (a === 'build-place') this.placePiece(t);
    else if (a === 'build-undo') this.undoPiece(t);
    else if (a === 'build-remove') this.removeBuild(+t.dataset.id, t);
    else if (a === 'talk-role' && this.role.following.length) { const id = this.role.following[0], w = this.byId.get(id); this.openChat(id, w && w.p); }
    else if (a === 'end-role') { const names = this.role.following.map(id => this.byId.get(id)?.p.display_name).filter(Boolean); this.endRole(); this.toast(names.length ? `Rolê encerrado. ${names.join(', ')} ${names.length > 1 ? 'seguem' : 'segue'} o próprio caminho.` : 'Rolê encerrado.'); }
  }

  connect() {
    if (!this.api.channel || !this.player || this.player.id === 'visitante') return;
    try {
      const ch = this.ch = this.api.channel('cidade', { config: { broadcast: { self: false }, presence: { key: this.player.id } } });
      ch.on('broadcast', { event: 'pos' }, ({ payload }) => this.remote(payload));
      ch.on('broadcast', { event: 'obra' }, () => { this.reloadBuilds(); this.reloadScreen(); });
      ch.on('presence', { event: 'sync' }, () => { const st = ch.presenceState(); this.online = new Map(Object.keys(st).map(k => [k, true])); this.readNpcClaims(st); this.updateOnline(); });
      ch.on('presence', { event: 'leave' }, ({ key }) => { const w = this.byId.get(key); if (w && !w.mine) { w.mode = 'npc'; w.speed = 0; this.pickTarget(w); } });
      ch.subscribe((status) => { if (status === 'SUBSCRIBED') { this.live = true; this.lastShared = null; this.shareNpcState(); if (this.lastShared == null) ch.track({ at: Date.now() }); this.send(true); } });
    } catch (e) { this.live = false; }
  }
  async remote(m) {
    if (!m || !m.id || m.id === this.player.id) return;
    let w = this.byId.get(m.id);
    if (!w) {
      if (this.fetching?.has(m.id)) return; (this.fetching ||= new Set()).add(m.id);
      try { const p = await this.api.publicProfile(m.id); if (p) w = this.spawn(p, false, Math.random); } catch (e) {}
      this.fetching.delete(m.id); if (!w) return;
    }
    if (w.car && w.carKind !== m.v) { w.g.remove(w.car); w.car = null; for (const ch of w.g.children) ch.visible = true; w.label.position.y = w.av.height + 0.45; }
    if (m.v != null && !w.car) { w.car = m.v === 'h' ? makeHeli() : this.world.makeCar(this.world.carColors[m.v] ?? 0xffffff); if (m.v === 'h') w.car.userData.spin = 1; w.carKind = m.v; w.car.position.y = m.v === 'h' ? 0 : -0.19; w.g.add(w.car); for (const ch of w.g.children) if (ch !== w.label && ch !== w.car) ch.visible = false; w.label.position.y = m.v === 'h' ? 3.6 : 2.4; }
    w.mode = 'remote'; w.seen = performance.now(); w.target = new THREE.Vector3(m.x, m.y > 0.19 ? m.y : 0.19, m.z); if (m.v === 'h') w.target.y = m.y; w.ry = m.ry; w.remoteMoving = m.m;
    if (w.g.position.distanceTo(w.target) > 12) w.g.position.copy(w.target);
  }
  send(force) {
    if (!this.live || !this.ch) return;
    const now = performance.now(), g = this.player.g, moving = this.player.speed > 0.05;
    if (!force && now - (this.sent || 0) < (moving ? 120 : 2000)) return;
    this.sent = now;
    this.ch.send({ type: 'broadcast', event: 'pos', payload: { id: this.player.id, x: +g.position.x.toFixed(2), y: +g.position.y.toFixed(2), z: +g.position.z.toFixed(2), ry: +g.rotation.y.toFixed(2), m: moving || this.flying || this.where === 'ride' || !!(this.driving && Math.abs(this.driving.v) > 0.3), v: this.flying ? 'h' : this.driving ? this.driving.ci : undefined } }).catch?.(() => {});
  }

  // ---------- rolê: moradores que te acompanham e conversam em roda ----------
  openChat(id, prof) {
    const nw = this.byId.get(id); if (!prof && nw) prof = nw.p; if (!prof) return;
    const R = this.role, uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)));
    const grp = R.following.length ? R.grp : uuid();
    const members = () => [...new Set([id, ...R.following])].slice(0, 5); // quem você chamou + quem está no rolê
    const setChat = (on) => { for (const x of new Set([id, ...R.following])) { const w = this.byId.get(x); if (w) w.chatting = on; } };
    setChat(true);
    const group = {
      grp, members, following: () => [...R.following],
      extra: () => ({ at_lot: !!(this.obras && this.player && this.obras.inside(this.player.g.position, 2)) }),
      name: (x) => this.byId.get(x)?.p.display_name || 'Morador',
      apply: (r, log) => {
        const w = this.byId.get(r.npc), nm = r.name; R.last = performance.now();
        const inf = this.npcs && this.npcs.get(r.npc); if (inf && r.text) inf.last_line = r.text;
        let buildNote = null;
        if (r.build) { if (r.build.error) buildNote = `${nm} tentou construir, mas: ${r.build.error}`; else { buildNote = `🧱 ${nm} construiu “${r.build.title}” (${r.build.count} ${r.build.count === 1 ? 'peça' : 'peças'}).`; this.reloadBuilds(true); } }
        if (r.screen || r.build) this.reloadScreen();
        if (r.run && !r.run.error) { const what = r.run.again ? `inseriu o disquete “${r.run.title}”` : `gravou o disquete “${r.run.title}” e inseriu`; if (log) log(`💾 ${nm} ${what} no fliperama…`); this.execRun(r.run.id, nm).then((res) => { if (res && log) log(`🐍 Saída${res.ok ? '' : ' (erro)'}:\n${res.out.slice(0, 700)}`); }); }
        else if (r.run && r.run.error) buildNote = [buildNote, `🐍 ${nm} tentou usar o terminal, mas: ${r.run.error}`].filter(Boolean).join('\n');
        if (r.screen) buildNote = [buildNote, `🖥️ ${nm} escreveu na tela: “${r.screen}”`].filter(Boolean).join('\n');
        if (r.project && !r.project.error) buildNote = [buildNote, `📐 Novo projeto da turma: “${r.project.title}”.`].filter(Boolean).join('\n');
        const note = (() => {
        if (r.action === 'seguir' && !R.following.includes(r.npc)) {
          if (R.following.length >= 5) return `${nm} quis vir, mas o rolê já tem 5 moradores.`;
          if (!R.following.length) R.grp = grp;
          R.following.push(r.npc); if (w) { w.follow = true; w.chatting = true; w.talkWith = null; } this.updateRole();
          return r.npc === id || R.following.length === 1 ? `${nm} está te acompanhando.` : `${nm} entrou no rolê.`;
        }
        if (r.action === 'sair' && R.following.includes(r.npc)) {
          R.following = R.following.filter(x => x !== r.npc); if (w) { w.follow = false; w.chatting = r.npc === id; w.wait = 2; } this.updateRole();
          return `${nm} saiu do rolê.`;
        }
        if (r.action === 'chamar' && r.target) return `${nm} chamou ${this.byId.get(r.target)?.p.display_name || 'outro morador'}.`;
        return null;
        })();
        return [note, buildNote].filter(Boolean).join('\n') || null;
      },
    };
    R.last = performance.now();
    openNpcChat({ api: this.api, npc: prof, toast: this.toast, group,
      onNeedAccount: () => this.toast('Crie sua conta para conversar com os moradores. Use Entrar na tela inicial.'),
      onClose: () => { setChat(false); for (const x of R.following) { const w = this.byId.get(x); if (w) w.chatting = false; } if (nw && !R.following.includes(id)) nw.wait = 2 + Math.random() * 3; } });
  }
  updateRole() {
    const chip = this.el && this.el.querySelector('.role-chip'); if (!chip) return;
    const names = this.role.following.map(id => this.byId.get(id)?.p.display_name.split(' ')[0]).filter(Boolean);
    chip.hidden = !names.length; chip.querySelector('span').textContent = `No rolê: ${names.join(', ')}`;
  }
  endRole() {
    for (const id of this.role.following) { const w = this.byId.get(id); if (w) { w.follow = false; w.chatting = false; w.wait = 1 + Math.random() * 2; } }
    this.role = { grp: null, following: [], last: 0 }; this.updateRole();
  }



  // ---------- balões: a última fala de cada morador aparece quando você passa perto ----------
  bubble(w, pl, now) {
    if (w.bubbleSp) {
      if (now > w.bubbleUntil || w.chatting) { w.g.remove(w.bubbleSp); w.bubbleSp.material.map.dispose(); w.bubbleSp.material.dispose(); w.bubbleSp = null; }
      return;
    }
    const info = this.npcs && this.npcs.get(w.id), line = info && info.last_line;
    if (!line || w.chatting || now < (w.bubbleNext || 0)) return;
    if (pl.g.position.distanceTo(w.g.position) > 7) return;
    w.bubbleSp = bubbleSprite(line); w.bubbleSp.position.y = w.label.position.y + 0.85; w.g.add(w.bubbleSp);
    w.bubbleUntil = now + 7000; w.bubbleNext = now + 150000;
  }
  async refreshNpcLines() { try { if (this.api.npcFresh) { const m = await this.api.npcFresh(); if (m && m.size) { const had = this.npcs && this.npcs.size; this.npcs = m; if (!had) this.adoptNpcs(); } } } catch (e) {} }
  // ---------- onde você parou ----------
  async loadPos(id) {
    if (!id || id === 'visitante') return null;
    let local = null; try { local = JSON.parse(localStorage.getItem('noscroll.citypos.' + id) || 'null'); } catch (e) {}
    let remote = null; try { remote = this.api.myCityPos ? await this.api.myCityPos() : null; } catch (e) {}
    const best = [local, remote].filter(p => p && Number.isFinite(p.x) && Number.isFinite(p.z)).sort((a, b) => (b.t || 0) - (a.t || 0))[0];
    if (!best) return null; const v = new THREE.Vector3(best.x, 0.19, best.z); this.collide(v);
    return { x: v.x, z: v.z, ry: best.ry || 0 };
  }
  savePos(force) {
    const pl = this.player; if (!pl || pl.id === 'visitante') return;
    const now = performance.now(), g = pl.g, last = this.lastPos;
    const moved = !last || Math.hypot(g.position.x - last.x, g.position.z - last.z) > 0.3 || Math.abs(g.rotation.y - last.ry) > 0.2;
    if (!force && (!moved || now - (this.posSavedAt || 0) < 2000)) return;
    const ob = this.where !== 'out' && this.inB ? this.inB.out : null; // dentro de um prédio: guarda a calçada em frente à porta
    const p = ob ? { x: +ob.x.toFixed(2), z: +ob.z.toFixed(2), ry: +ob.ry.toFixed(2), t: Math.floor(Date.now() / 1000) } : { x: +g.position.x.toFixed(2), z: +g.position.z.toFixed(2), ry: +g.rotation.y.toFixed(2), t: Math.floor(Date.now() / 1000) };
    this.lastPos = p; this.posSavedAt = now;
    try { localStorage.setItem('noscroll.citypos.' + pl.id, JSON.stringify(p)); } catch (e) {}
    if (this.api.saveCityPos && (force || now - (this.posSentAt || 0) > 20000)) { this.posSentAt = now; this.api.saveCityPos(p.x, p.z, p.ry).catch(() => {}); }
  }
  // ---------- tela do computador e energia ----------
  async reloadScreen() {
    this.reloadRuns(); this.processPending(); if ((this.screenTicks = (this.screenTicks || 0) + 1) % 4 === 0) this.refreshNpcLines();
    if (!this.obras || !this.api.cityScreen) return;
    try {
      const [lines, energy, project] = await Promise.all([this.api.cityScreen(), this.api.cityEnergy(), this.api.cityProject()]);
      this.energy = energy; this.obras.setScreen({ lines, energy, project });
      if (this.computer && this.api.computerStatus) { this.api.computerStatus().then((st) => { this.pcStatus = st; this.computer.set(st, lines, energy); this.renderPcPanel(); }).catch((e) => console.warn('computador', e)); }
      if (this.world.power) this.world.power.userData.level = energy ? 0.35 + 0.65 * energy.amount / energy.cap : 1;
      const e = this.el && this.el.querySelector('.build-panel [data-energy]'); if (e && energy) e.textContent = `⚡ ${energy.amount}/${energy.cap} kWh na central`;
    } catch (err) { console.warn('tela', err); }
  }

  // ---------- fliperama: terminal Python ----------
  async reloadRuns() {
    if (!this.arcade || !this.api.runList) return;
    try {
      const [runs, disks] = await Promise.all([this.api.runList(), this.api.diskList ? this.api.diskList() : []]);
      this.runs = runs; this.disks = disks; this.arcade.set(runs); this.arcade.setDisks(disks); this.renderTermHistory();
    } catch (e) { console.warn('terminal', e); }
  }
  async execRun(id, who) {
    // pega o código no banco (só um navegador roda cada código), roda isolado e devolve a saída
    if (!this.api.runClaim || this.runningCode) return null;
    let job = null; try { job = await this.api.runClaim(id ?? null); } catch (e) { return null; }
    if (!job) return null;
    this.runningCode = true; this.arcade.setBusy(`rodando o código de ${job.author || who || 'alguém'}…`);
    const res = await runPython(job.code);
    this.runningCode = false; this.arcade.setBusy(null);
    try { await this.api.runResult(job.id, res.out, res.ok); } catch (e) {}
    if (res.out) res.out = res.out.replace(/\n?##ESTADO .*$/s, '');
    // o disquete usou a biblioteca "cidade" e rodou sem erro: as peças viram obra no terreno
    if (res.ok && res.pieces && res.pieces.length && this.api.runBuild) {
      try { const b = await this.api.runBuild(job.id, res.pieces); res.build = b; res.out = (res.out ? res.out.trimEnd() + '\n' : '') + `🧱 Construiu “${b.title}”: ${b.count} ${b.count === 1 ? 'peça' : 'peças'} (${b.cost} kWh)${b.dropped ? `; ${b.dropped} fora do terreno foram descartadas` : ''}.`; this.reloadBuilds(true); this.reloadScreen(); }
      catch (e) { res.out = (res.out ? res.out.trimEnd() + '\n' : '') + `🧱 Não construiu: ${e.message}`; }
    }
    this.reloadRuns(); return res;
  }
  async processPending() {
    // códigos que os moradores mandaram sozinhos esperam alguém na cidade para rodar
    if (this.api.member === false || this.runningCode || !this.player || this.player.id === 'visitante') return;
    if (!(this.runs || []).some(r => r.status !== 'pronto')) return;
    await this.execRun(null);
  }
  termTabs(on) {
    const b = (k, label) => `<button${on === k ? ' class="on"' : ''} data-act="term-tab" data-tab="${k}">${label}</button>`;
    return `<div class="term-tabs">${b('disk', '💾 Disquetes')}${b('pc', '🖥️ Computador')}${b('ai', '🤖 Assistente <i class="ia-tag">IA</i>')}</div>`;
  }
  // ---------- computador funcional ----------
  openComputer() {
    const pnl = this.el.querySelector('.term-panel');
    pnl.innerHTML = `<div class="phead"><b>🖥️ Computador da cidade</b><button class="x" data-act="term-close" aria-label="Fechar">×</button></div>
      ${this.termTabs('pc')}
      <p class="sub">Um computador de verdade, criado do zero pelos moradores de IA: eles desenham a planta, escrevem testes, código e revisam uns aos outros. Os testes rodam no terminal (no navegador de quem está na cidade) e a prefeitura só confere a prova final. Cada programa gasta energia da central.</p>
      <div class="pc-body"><p class="sub">Carregando a planta…</p></div>`;
    pnl.onclick = null; pnl.hidden = false; this.renderPcPanel();
    if (this.api.computerStatus) this.api.computerStatus().then((st) => { this.pcStatus = st; this.computer?.set(st); this.renderPcPanel(); }).catch(() => {});
  }
  renderPcPanel() {
    const box = this.el && this.el.querySelector('.term-panel:not([hidden]) .pc-body'), st = this.pcStatus; if (!box || !st) return;
    const keepOpen = new Set([...box.querySelectorAll('details[open]')].map(d => d.dataset.k));
    const draft = box.querySelector('textarea')?.value, dtitle = box.querySelector('[name=ptitle]')?.value;
    const LBL = { testes: 'esperando testes', aberto: 'a construir', teste: 'rodando os testes', revisao: 'esperando revisão', instalado: 'instalado' };
    const PH = { planta: 'Planta: os moradores propõem e votam a arquitetura', construcao: 'Construção: um escreve os testes, outro o código, um terceiro revisa', prova: 'Prova: a equipe precisa cumprir as missões da prefeitura', pronto: 'Funcionando: passou na prova' };
    const ia = (yes) => (yes ? ' <i class="ia-tag">IA</i>' : '');
    const det = (k, summary, body) => `<details data-k="${k}"${keepOpen.has(k) ? ' open' : ''}><summary>${summary}</summary>${body}</details>`;
    let h = `<p class="sub"><b>Fase:</b> ${PH[st.phase] || st.phase}</p>`;
    const plans = st.plans || [];
    if (st.phase === 'planta' || plans.length) {
      h += `<p class="sub" style="margin-top:6px"><b>Propostas de planta</b>${st.phase === 'planta' ? ' · a primeira com 3 votos é adotada' : ''}</p>`;
      h += plans.length ? plans.map(p => det('pl-' + p.id, `${p.id === st.plan_id ? '✅ ' : ''}#${p.id} ${esc(p.title)} · ${esc(p.who || '?')}${ia(p.is_agent)} · ${p.votes} ${p.votes === 1 ? 'voto' : 'votos'}`,
        `<pre>${esc(p.body || '')}</pre>` + (p.modules || []).map(m => `<p class="sub"><b>${esc(m.key)}</b> · ${esc(m.name)}${m.deps && m.deps.length ? ` · depende de ${esc(m.deps.join(', '))}` : ''}<br>${esc(m.spec || '')}</p>`).join(''))).join('')
        : '<p class="sub">Nenhuma proposta ainda. Os moradores começam pelo desenho da arquitetura.</p>';
    }
    const mods = st.modules || [];
    if (mods.length) {
      const inst = mods.filter(m => m.status === 'instalado').length;
      h += `<p class="sub" style="margin-top:10px"><b>Módulos</b> · ${inst} de ${mods.length} instalados</p>`;
      h += mods.map(m => det('m-' + m.key, `<span class="pc-dot st-${m.status}"></span>${esc(m.key)} · ${LBL[m.status] || m.status}${m.builder ? ` · ${esc(m.builder)}${ia(m.builder_ai)}` : ''}${m.status === 'instalado' && m.reviewer ? ` ✓ ${esc(m.reviewer)}${ia(m.reviewer_ai)}` : ''}`,
        `<p class="sub">${esc(m.name)}: ${esc(m.spec)}</p>${m.deps && m.deps.length ? `<p class="sub">Depende de: ${esc(m.deps.join(', '))}</p>` : ''}
        ${m.tests ? `<p class="sub">Testes de ${esc(m.tester || '?')}${ia(m.tester_ai)}:</p><pre>${esc(m.tests)}</pre>` : ''}
        ${m.code ? `<p class="sub">Código de ${esc(m.builder || '?')}${ia(m.builder_ai)}:</p><pre>${esc(m.code)}</pre>` : ''}
        ${m.report ? `<pre class="${m.status === 'aberto' ? 'err' : 'ok'}">${esc(m.report)}</pre>` : ''}
        ${m.review ? `<p class="sub">Observação: ${esc(m.review)}</p>` : ''}${m.attempts > 1 ? `<p class="sub">${m.attempts} tentativas</p>` : ''}`)).join('');
    }
    if (st.phase !== 'planta') {
      h += `<p class="sub" style="margin-top:10px"><b>Prova da prefeitura</b> · a saída de rodar(programa) precisa bater</p>` + (st.missions || []).map(ms => `<p class="sub">${ms.done ? '✅' : '▫️'} ${ms.n}) ${esc(ms.title)} → ${esc(JSON.stringify(ms.expected))}${ms.done && ms.who ? ` · ${esc(ms.who)}` : ''}</p>`).join('');
    }
    if (st.phase === 'prova' || st.phase === 'pronto') {
      h += `<p class="sub" style="margin-top:10px"><b>Escreva um programa</b> na linguagem que a equipe inventou (veja a planta adotada e o código do montador).</p>
        <input name="ptitle" maxlength="60" placeholder="Nome do programa" value="${esc(dtitle ?? '')}">
        <textarea name="psrc" spellcheck="false" rows="6" placeholder="o programa, na linguagem da equipe">${esc(draft ?? '')}</textarea>
        <div class="au-row"><button class="btn pri" data-act="pc-run">▶ Rodar no computador</button></div><pre class="term-out pc-out" aria-live="polite"></pre>`;
    }
    const progs = st.programs || [];
    if (progs.length) h += `<p class="sub" style="margin-top:10px"><b>Programas</b></p>` + progs.map(p => det('p-' + p.id, `${p.mission ? `${p.passed ? '✅' : '❌'} missão ${p.mission} · ` : ''}${esc(p.title)} · ${esc(p.who)}${ia(p.is_agent)} · ${p.status === 'esperando' ? 'esperando' : p.status === 'erro' ? 'erro' : `saída ${esc(JSON.stringify(p.saida || []))}`}`, `<pre>${esc(p.source)}</pre>${p.output ? `<pre class="${p.status === 'erro' ? 'err' : 'ok'}">${esc(p.output)}</pre>` : ''}`)).join('');
    const out = box.querySelector('.pc-out')?.outerHTML;
    box.innerHTML = h;
    if (out && box.querySelector('.pc-out')) box.querySelector('.pc-out').outerHTML = out;
    for (const el of box.querySelectorAll('textarea, input')) { el.onkeydown = el.onkeyup = (e) => e.stopPropagation(); }
  }
  async runProgram(btn) {
    if (this.api.member === false || !this.api.programAdd) { this.toast('Crie sua conta para rodar programas no computador.'); return; }
    const box = this.el.querySelector('.term-panel .pc-body'), src = box.querySelector('textarea').value.trim(), title = box.querySelector('[name=ptitle]').value.trim(), out = box.querySelector('.pc-out');
    if (!src) return;
    btn.disabled = true; out.className = 'term-out pc-out'; out.textContent = 'Carregando o programa na memória… (a primeira vez carrega o Python)';
    try {
      const r = await this.api.programAdd(title, src);
      const res = await this.execRun(r.run);
      out.className = 'term-out pc-out ' + (res && res.ok ? 'ok' : 'err');
      out.textContent = res ? res.out.trim() : 'O terminal está ocupado com outro código; o programa entrou na fila e roda em instantes.';
      this.reloadScreen();
    } catch (e) { out.className = 'term-out pc-out err'; out.textContent = e.message || 'Não foi possível rodar agora.'; }
    finally { btn.disabled = false; }
  }
  openTerminal() {
    const pnl = this.el.querySelector('.term-panel');
    this.termTab = this.termTab || 'disk';
    if (this.termTab === 'ai') return this.openAssistant();
    if (this.termTab === 'pc') return this.openComputer();
    pnl.innerHTML = `<div class="phead"><b>🕹️ Terminal Python</b><button class="x" data-act="term-close" aria-label="Fechar">×</button></div>
      ${this.termTabs('disk')}
      <p class="sub">Python de verdade, rodando isolado no seu navegador: sem internet e sem acesso à sua conta. Só a biblioteca padrão, até 8 segundos. O que você roda aparece na tela do fliperama para todo mundo. Com <code>from cidade import *</code>, o programa constrói no terreno: <code>caixa(x, y, z, largura, altura, profundidade, 'metal')</code>, <code>cilindro</code>, <code>telhado</code>, <code>esfera</code>, <code>luz</code> e <code>tela</code>.</p>
      <input name="title" maxlength="60" placeholder="Nome do disquete (ex.: calculadora de vigas)" value="${esc(this.termTitle || '')}">
      <textarea name="code" spellcheck="false" rows="7" placeholder="print('olá, cidade!')">${esc(this.termDraft || '')}</textarea>
      <div class="au-row"><button class="btn pri" data-act="term-run">💾 Gravar e inserir</button></div>
      <pre class="term-out" aria-live="polite"></pre>
      <div class="term-hist"></div>`;
    pnl.querySelector('textarea').oninput = (e) => { this.termDraft = e.target.value; };
    const ti = pnl.querySelector('[name=title]'); ti.oninput = (e) => { this.termTitle = e.target.value; }; ti.onkeydown = ti.onkeyup = (e) => e.stopPropagation();
    pnl.onclick = (e) => { const b = e.target.closest('[data-disk]'); if (b) { e.stopPropagation(); this.insertDisk(+b.dataset.disk, b); } };
    pnl.querySelector('textarea').onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.runMine(pnl.querySelector('[data-act=term-run]')); } };
    pnl.querySelector('textarea').onkeyup = (e) => e.stopPropagation();
    pnl.hidden = false; this.renderTermHistory(); this.reloadRuns();
  }
  renderTermHistory() {
    const h = this.el && this.el.querySelector('.term-panel:not([hidden]) .term-hist'); if (!h) return;
    const disks = this.disks || [];
    h.innerHTML = `<p class="sub"><b>💾 Estante de disquetes</b> (${disks.length})</p>` + (disks.length ? disks.map(d => `<details><summary>💾 ${esc(d.title)} · ${esc(d.who)}${d.is_agent ? ' <i class="ia-tag">IA</i>' : ''} · ${d.runs}× ${d.last_ok === true ? '· ok' : d.last_ok === false ? '· erro' : ''}</summary><pre>${esc(d.code)}</pre><button class="btn" data-disk="${d.id}">Inserir no fliperama</button></details>`).join('') : '<p class="sub">Nenhum disquete ainda. Grave o primeiro!</p>')
      + `<p class="sub" style="margin-top:8px"><b>Últimas execuções</b></p>` + (this.runs || []).slice().reverse().map(r => `<details><summary>${esc(r.disk_title || '?')} · ${esc(r.who)} · ${r.status !== 'pronto' ? 'esperando' : r.ok ? 'ok' : 'erro'}</summary>${r.output ? `<pre class="${r.ok ? 'ok' : 'err'}">${esc(r.output)}</pre>` : ''}</details>`).join('');
  }
  async insertDisk(id, btn) {
    if (this.api.member === false) { this.toast('Crie sua conta para usar o terminal.'); return; }
    const out = this.el.querySelector('.term-panel .term-out'); btn.disabled = true; out.className = 'term-out'; out.textContent = 'Inserindo o disquete…';
    try { const r = await this.api.runAdd(null, null, id); const res = await this.execRun(r.run); if (res) { out.className = 'term-out ' + (res.ok ? 'ok' : 'err'); out.textContent = `💾 ${r.title}\n` + res.out; } else out.textContent = 'O terminal está ocupado. Tente de novo em instantes.'; }
    catch (e) { out.className = 'term-out err'; out.textContent = e.message || 'Não foi possível inserir agora.'; }
    finally { btn.disabled = false; }
  }
  async runMine(btn) {
    if (this.api.member === false) { this.toast('Crie sua conta para usar o terminal. Use Entrar na tela inicial.'); return; }
    const pnl = this.el.querySelector('.term-panel'), code = pnl.querySelector('textarea').value.trim(), title = pnl.querySelector('[name=title]').value.trim(), out = pnl.querySelector('.term-out');
    if (!code) return;
    btn.disabled = true; out.className = 'term-out'; out.textContent = 'Rodando… (a primeira vez carrega o Python, leva alguns segundos)';
    try {
      const r = await this.api.runAdd(code, title);
      const res = await this.execRun(r && r.run !== undefined ? r.run : r);
      if (res) { out.className = 'term-out ' + (res.ok ? 'ok' : 'err'); out.textContent = res.out; }
      else out.textContent = 'O terminal está ocupado com outro código. Tente de novo em instantes.';
    } catch (e) { out.className = 'term-out err'; out.textContent = e.message || 'Não foi possível rodar agora.'; }
    finally { btn.disabled = false; }
  }

  // ---------- assistente do terminal: uma IA (GPT-OSS) que ajuda a programar ----------
  async openAssistant() {
    const pnl = this.el.querySelector('.term-panel');
    pnl.innerHTML = `<div class="phead"><b>🕹️ Terminal Python</b><button class="x" data-act="term-close" aria-label="Fechar">×</button></div>
      ${this.termTabs('ai')}
      <p class="sub">Converse com o assistente do terminal, uma IA (GPT-OSS 120B). Ele escreve e corrige código para o fliperama; mande o código direto para o editor ou grave como disquete. Esta conversa é só sua.</p>
      <div class="ai-log" aria-live="polite"></div>
      <textarea name="ask" rows="3" placeholder="Ex.: faz um disquete que desenha o computador gigante em ASCII"></textarea>
      <div class="au-row"><button class="btn pri" data-act="ai-send">Enviar</button></div>`;
    pnl.hidden = false;
    const ta = pnl.querySelector('[name=ask]');
    ta.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.askAssistant(pnl.querySelector('[data-act=ai-send]')); } };
    ta.onkeyup = (e) => e.stopPropagation();
    if (!this.aiHist) { try { this.aiHist = this.api.terminalHistory ? await this.api.terminalHistory() : []; } catch (e) { this.aiHist = []; } }
    this.renderAssistant();
  }
  renderAssistant() {
    const log = this.el.querySelector('.term-panel .ai-log'); if (!log) return;
    this.aiCodes = [];
    const fmt = (txt) => esc(txt).replace(/```(?:python|py)?\n([\s\S]*?)```/g, (_, code) => {
      const i = this.aiCodes.push(code.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")) - 1;
      return `<pre class="code">${code}</pre><div class="au-row"><button class="btn" data-act="ai-code" data-i="${i}">Pôr no editor</button><button class="btn" data-act="ai-run" data-i="${i}">💾 Gravar e inserir</button></div>`;
    });
    log.innerHTML = (this.aiHist || []).length ? this.aiHist.map(m => `<div class="ai-msg ${m.role}">${m.role === 'ai' ? '<b class="who">Assistente <i class="ia-tag">IA</i></b>' : ''}${fmt(m.content)}</div>`).join('') : '<p class="sub">Pergunte qualquer coisa sobre Python ou peça um programa para o fliperama.</p>';
    log.scrollTop = log.scrollHeight;
  }
  async askAssistant(btn) {
    if (this.api.member === false) { this.toast('Crie sua conta para usar o assistente.'); return; }
    const ta = this.el.querySelector('.term-panel [name=ask]'), text = ta.value.trim(); if (!text) return;
    ta.value = ''; (this.aiHist ||= []).push({ role: 'user', content: text }, { role: 'ai', content: '…' }); this.renderAssistant(); btn.disabled = true;
    try { const r = await this.api.terminalSay(text); this.aiHist[this.aiHist.length - 1] = { role: 'ai', content: r.reply, model: r.model }; }
    catch (e) { this.aiHist[this.aiHist.length - 1] = { role: 'ai', content: e.message || 'O assistente não respondeu agora.' }; }
    finally { btn.disabled = false; this.renderAssistant(); }
  }
  // ---------- obra coletiva ----------
  async reloadBuilds(announce) {
    if (!this.api.cityBuilds || !this.obras) return;
    try { const list = await this.api.cityBuilds(); this.workers(list); this.obras.set(list); const c = this.el && this.el.querySelector('.build-panel [data-count]'); if (c) c.textContent = `${this.obras.pieces()} de 1200 peças no terreno`; } catch (e) { console.warn('obras', e); }
    if (announce && this.live && this.ch) this.ch.send({ type: 'broadcast', event: 'obra', payload: {} }).catch?.(() => {});
  }
  workers(list) {
    // obra nova de um morador de IA: ele vai até o terreno e fica trabalhando perto das peças por um tempo
    const seen = this.seenBuilds; this.seenBuilds = new Set(list.map(b => b.id)); if (!seen) return;
    for (const b of list) {
      if (seen.has(b.id) || !b.is_agent || Date.now() - new Date(b.created_at).getTime() > 5 * 60 * 1000) continue;
      const w = this.walkers.find(x => x.p.username === b.author_username); if (!w || w.mode !== 'npc') continue;
      const ps = b.pieces || []; if (!ps.length) continue;
      const cx = ps.reduce((a, p) => a + p.x, 0) / ps.length, cz = ps.reduce((a, p) => a + p.z, 0) / ps.length;
      const at = this.obras.world(Math.max(0.5, Math.min(18.5, cx - 2)), 0, Math.max(0.5, Math.min(18.5, cz)));
      if (!w.follow && w.g.position.distanceTo(at) > 25) w.g.position.set(LOT.x0 - 1.5, 0.19, LOT.z0 + LOT.size / 2); // chega pela entrada
      w.workAt = at; w.workT = 40; w.talkWith = null;
    }
  }
  showBuild(b) {
    const card = this.el.querySelector('.pcard'); card.hidden = false;
    const n = (b.pieces || []).length, when = new Date(b.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    card.innerHTML = `<div class="phead"><b>🧱 ${esc(b.title)}</b><button class="x" data-act="close-card" aria-label="Fechar">×</button></div>
      <p class="sub">por ${esc(b.author)} ${b.is_agent ? '<i class="ia-tag">IA</i>' : ''} · ${n} ${n === 1 ? 'peça' : 'peças'} · ${when}</p>
      <p class="sub">Obra coletiva no Terreno coletivo.</p>${b.can_remove ? `<div class="au-row"><button class="btn" data-act="build-remove" data-id="${b.id}">Remover esta obra</button></div>` : ''}`;
  }
  async removeBuild(id, btn) {
    if (!confirm('Remover esta obra do terreno? Isso não dá para desfazer.')) return;
    btn.disabled = true;
    try { await this.api.buildRemove(id); this.el.querySelector('.pcard').hidden = true; this.toast('Obra removida.'); this.reloadBuilds(true); }
    catch (e) { this.toast(e.message || 'Não foi possível remover agora.'); btn.disabled = false; }
  }
  openBuildPanel() {
    if (this.api.member === false) { this.toast('Crie sua conta para construir. Use Entrar na tela inicial.'); return; }
    const pnl = this.el.querySelector('.build-panel'), st = this.buildSt ||= { kind: 'parede', mat: 'tijolo', floor: 0 };
    const opts = (o, cur) => Object.entries(o).map(([k, v]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${esc(v.label || v)}</option>`).join('');
    pnl.innerHTML = `<div class="phead"><b>🧱 Construir</b><button class="x" data-act="build-close" aria-label="Fechar">×</button></div>
      <p class="sub">A peça aparece à sua frente, alinhada na grade. Vire o avatar para escolher a direção.</p>
      <label>Peça <select name="kind">${opts(PRESETS, st.kind)}</select></label>
      <label>Material <select name="mat">${opts(MATERIAL_NAMES, st.mat)}</select></label>
      <label>Andar <select name="floor">${opts({ 0: 'Térreo', 1: '1º andar (3 m)', 2: '2º andar (6 m)', 3: '3º andar (9 m)' }, String(st.floor))}</select></label>
      <div class="au-row"><button class="btn pri" data-act="build-place">Colocar aqui</button><button class="btn" data-act="build-undo" ${this.myPieces && this.myPieces.length ? '' : 'disabled'}>Desfazer</button></div>
      <p class="sub mono" data-energy>${this.energy ? `⚡ ${this.energy.amount}/${this.energy.cap} kWh na central` : ''}</p>
      <p class="sub mono" data-count>${this.obras.pieces()} de 1200 peças no terreno</p>`;
    pnl.onchange = (e) => { const f = e.target.name; if (f === 'kind') { st.kind = e.target.value; const m = PRESETS[st.kind].m; if (m !== 'luz') { st.mat = m; pnl.querySelector('[name=mat]').value = m; } } if (f === 'mat') st.mat = e.target.value; if (f === 'floor') st.floor = +e.target.value; };
    pnl.hidden = false;
  }
  async placePiece(btn) {
    const st = this.buildSt, pr = PRESETS[st.kind], pl = this.player.g, yaw = pl.rotation.y;
    const dir = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), along = Math.abs(dir.x) > Math.abs(dir.z);
    const dist = pr.f === 'telhado' || st.kind === 'piso' ? 2.6 : 1.6;
    const at = this.obras.local(pl.position.clone().addScaledVector(dir, dist)), snap = (v) => Math.round(v * 2) / 2;
    const piece = { f: pr.f, m: pr.f === 'luz' ? 'luz' : pr.f === 'tela' ? 'preto' : st.mat, x: snap(at.x), z: snap(at.z), y: st.floor * 3 + (pr.lift || 0), l: pr.l || 0.3, a: pr.a || 0.3, p: pr.p || 0.3, r: along && pr.f !== 'telhado' ? 90 : 0 };
    if (pr.f === 'telhado' && along) piece.r = 90;
    const title = pr.f === 'tela' ? 'Tela' : `${pr.label}${pr.f === 'luz' ? '' : ' de ' + MATERIAL_NAMES[piece.m].toLowerCase()}`;
    btn.disabled = true;
    try {
      const r = await this.api.buildAdd(title, [piece]);
      (this.myPieces ||= []).push(r.id); this.reloadBuilds(true); this.reloadScreen();
      const u = this.el.querySelector('[data-act=build-undo]'); if (u) u.disabled = false;
    } catch (e) { this.toast(e.message || 'Não foi possível construir aqui.'); }
    finally { btn.disabled = false; }
  }
  async undoPiece(btn) {
    const id = this.myPieces && this.myPieces.pop(); if (!id) return;
    btn.disabled = true;
    try { await this.api.buildRemove(id); this.reloadBuilds(true); } catch (e) { this.toast(e.message || 'Não foi possível desfazer.'); }
    finally { btn.disabled = !this.myPieces.length; }
  }
  updateOnline() {
    const n = this.online.size, el = this.el && this.el.querySelector('#ct-online'); if (!el) return;
    el.textContent = `${this.walkers.length} moradores${n > 1 ? ` · ${n} online agora` : ''}`;
  }

  // ---------- metrô e helicóptero ----------
  heliNear(p) { const h = this.heli; if (!h || this.flying) return false; const q = h.g.position; return Math.abs(p.y - q.y) < 1.6 && Math.hypot(p.x - q.x, p.z - q.z) < 3.6; }
  transit(d) {
    const pl = this.player, g = pl.g, it = this.interiors, M = this.metro, Y = M.deckY;
    const put = (x, y, z, ry) => { g.position.set(x, y, z); if (ry != null) { g.rotation.y = ry; this.cam.yaw = ry + Math.PI; } this.camInit = false; this.send(true); };
    const show = (on) => { for (const ch of g.children) if (ch !== pl.label) ch.visible = on; pl.label.position.y = on ? pl.av.height + 0.45 : 2.6; };
    if (d.act === 'metro-subir') { this.where = 'plat'; this.plat = d.st; this.buildings = M.platformColliders(d.st); put(d.st.top.x, Y, d.st.top.z, -Math.PI / 2); this.toast(`Estação ${d.st.name.toLowerCase()}: espere o trem parar e toque em "Entrar no trem".`); }
    else if (d.act === 'metro-rua') { const st = this.plat; this.where = 'out'; this.plat = null; this.buildings = this.outside; put(st.street.x, 0.19, st.street.z, 0); }
    else if (d.act === 'trem') { this.where = 'ride'; this.rideOff = Math.max(-18, Math.min(18, g.position.x - M.train.position.x)); show(false); this.camWalk = { dist: this.cam.dist, pitch: this.cam.pitch }; this.cam.dist = 22; this.cam.pitch = 0.32; this.cam.yaw = Math.PI / 2; this.toast('Você está no metrô. Em cada estação aparece "Descer".'); }
    else if (d.act === 'trem-descer') {
      const st = d.st; this.where = 'plat'; this.plat = st; this.buildings = M.platformColliders(st); show(true);
      if (this.camWalk) { this.cam.dist = this.camWalk.dist; this.cam.pitch = this.camWalk.pitch; this.camWalk = null; }
      put(Math.max(st.x0 + 1, Math.min(st.x1 - 1, M.train.position.x + this.rideOff)), Y, (st.pz0 + st.pz1) / 2 + 0.6, Math.PI);
    } else if (d.act === 'heli') {
      const h = this.heli; this.flying = true; h.heading = h.g.rotation.y; h.vel.set(0, 0, 0); h.vy = 0; it.leaveRoof(); this.where = 'out'; this.buildings = this.outside; show(false);
      this.camWalk = { dist: this.cam.dist, pitch: this.cam.pitch }; this.cam.dist = 18; this.cam.pitch = 0.38;
      this.el.querySelector('.heli-ctl').hidden = false;
      this.toast(this.mobile ? 'Botões ▲ ▼ sobem e descem; o joystick anda para frente e vira.' : 'Espaço sobe, C desce, W/S frente e trás, A/D viram.');
    } else if (d.act === 'heli-sair') {
      const h = this.heli, hp = h.g.position, sf = surfaceAt(this.world.buildings, hp.x, hp.z); this.flying = false; h.vel.set(0, 0, 0); h.vy = 0; h.b = sf.b; show(true);
      this.el.querySelector('.heli-ctl').hidden = true; this.heliUp = this.heliDown = false;
      if (this.camWalk) { this.cam.dist = this.camWalk.dist; this.cam.pitch = this.camWalk.pitch; this.camWalk = null; }
      const side = new THREE.Vector3(Math.cos(h.heading), 0, -Math.sin(h.heading)).multiplyScalar(2.6);
      if (sf.b) { const r = it.roof(sf.b); this.where = 'roof'; this.inB = sf.b; this.buildings = r.colliders; const pos = new THREE.Vector3(hp.x + side.x, sf.y, hp.z + side.z); this.collide(pos); put(pos.x, sf.y, pos.z); }
      else { this.where = 'out'; this.buildings = this.outside; const pos = new THREE.Vector3(hp.x + side.x, 0.19, hp.z + side.z); this.collide(pos); put(pos.x, 0.19, pos.z); }
    }
  }
  heliFrame(dt) {
    const h = this.heli, k = this.keys, pos = h.g.position, B = this.world.buildings;
    const f = Math.max(-1, Math.min(1, (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0) - this.joy.y));
    const turn = Math.max(-1, Math.min(1, (k.has('a') || k.has('arrowleft') ? 1 : 0) - (k.has('d') || k.has('arrowright') ? 1 : 0) - this.joy.x));
    const up = (k.has(' ') || this.heliUp ? 1 : 0) - (k.has('c') || k.has('q') || this.heliDown ? 1 : 0);
    const sf0 = surfaceAt(B, pos.x, pos.z), grounded = pos.y - sf0.y < 0.2;
    if (!grounded || up > 0) h.heading += turn * dt * 1.5;
    const dir = new THREE.Vector3(Math.sin(h.heading), 0, Math.cos(h.heading)), want = grounded && up <= 0 ? new THREE.Vector3() : dir.multiplyScalar(f * 24);
    h.vel.lerp(want, Math.min(1, dt * 1.4)); h.vy += (up * 8 - h.vy) * Math.min(1, dt * 3);
    const nx = pos.x + h.vel.x * dt, nz = pos.z + h.vel.z * dt, sn = surfaceAt(B, nx, nz);
    if (pos.y < sn.y - 0.3) h.vel.set(0, 0, 0); else { pos.x = Math.max(-HALF - 60, Math.min(HALF + 60, nx)); pos.z = Math.max(-HALF - 60, Math.min(HALF + 60, nz)); }
    pos.y = Math.min(170, pos.y + h.vy * dt); const sf = surfaceAt(B, pos.x, pos.z); if (pos.y < sf.y) { pos.y = sf.y; h.vy = Math.max(0, h.vy); }
    const fwd = h.vel.dot(new THREE.Vector3(Math.sin(h.heading), 0, Math.cos(h.heading))); h.g.rotation.set(Math.max(-0.2, Math.min(0.2, fwd / 100)), h.heading, -turn * 0.12 * Math.min(1, h.vel.length() / 8));
    const air = pos.y - sf.y > 0.2 || up > 0; h.g.userData.spin += ((air ? 1 : 0.35) - h.g.userData.spin) * Math.min(1, dt * 1.5); spinHeli(h.g, dt);
    const pl = this.player; pl.g.position.copy(pos); pl.g.rotation.y = h.heading; pl.speed = 0;
    let dy = h.heading + Math.PI - this.cam.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); this.cam.yaw += dy * Math.min(1, dt * (h.vel.length() > 1 ? 2 : 0.5));
  }

  // ---------- carros ----------
  startDrive(car) {
    const pl = this.player; this.cars.unpark(car);
    this.driving = car; car.heading = car.g.rotation.y; car.v = 0;
    for (const ch of pl.g.children) if (ch !== pl.label) ch.visible = false;
    pl.label.position.y = 2.4;
    pl.g.position.set(car.g.position.x, 0.19, car.g.position.z); pl.g.rotation.y = car.heading;
    this.camWalk = { dist: this.cam.dist, pitch: this.cam.pitch }; this.cam.dist = 11; this.cam.pitch = 0.32;
    this.toast(this.mobile ? 'Joystick para frente acelera, para trás freia e dá ré, para os lados vira.' : 'W acelera, S freia e dá ré, A e D viram. E para sair.');
    this.send(true);
  }
  stopDrive() {
    const car = this.driving, pl = this.player; if (!car) return;
    car.v = 0; this.cars.park(car); this.driving = null;
    for (const ch of pl.g.children) ch.visible = true;
    pl.label.position.y = pl.av.height + 0.45;
    // sai pela porta do motorista (lado esquerdo do carro)
    const h = car.heading, side = new THREE.Vector3(Math.cos(h), 0, -Math.sin(h));
    pl.g.position.set(car.g.position.x + side.x * 1.8, 0.19, car.g.position.z + side.z * 1.8); this.collide(pl.g.position);
    if (this.camWalk) { this.cam.dist = this.camWalk.dist; this.cam.pitch = this.camWalk.pitch; this.camWalk = null; }
    this.send(true); this.savePos(true);
  }
  driveFrame(dt) {
    const k = this.keys, car = this.driving, pl = this.player;
    const throttle = Math.max(-1, Math.min(1, (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0) - this.joy.y));
    const steer = Math.max(-1, Math.min(1, (k.has('a') || k.has('arrowleft') ? 1 : 0) - (k.has('d') || k.has('arrowright') ? 1 : 0) - this.joy.x));
    const mv = driveStep(car, { throttle, steer }, dt), pos = car.g.position, want = pos.clone().add(mv);
    const hit = want.clone(); this.collide(hit, 1.4);
    if (hit.distanceTo(want) > 0.02) car.v *= -0.25; // bateu
    pos.set(hit.x, 0, hit.z); car.g.rotation.y = car.heading;
    for (const w of car.g.userData.wheels || []) w.rotation.x += car.v * dt / 0.34;
    pl.g.position.set(pos.x, 0.19, pos.z); pl.g.rotation.y = car.heading; pl.speed = 0;
    // câmera vai para trás do carro
    let dy = car.heading + Math.PI - this.cam.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); this.cam.yaw += dy * Math.min(1, dt * (Math.abs(car.v) > 1 ? 2.5 : 0.6));
  }

  // ---------- portas, interiores e cobertura ----------
  checkDoor(p) {
    const now = performance.now(); if (now - (this.doorAt || 0) < 200) return; this.doorAt = now;
    let d = null; const it = this.interiors;
    if (this.where === 'in' && it.cur) {
      const c = it.cur;
      if (Math.hypot(p.x - c.exit.x, p.z - c.exit.z) < 1.8) d = { act: 'sair', label: '🚪 Sair para a rua' };
      else if (c.elev && Math.hypot(p.x - c.elev.x, p.z - c.elev.z) < 1.8) d = { act: 'subir', label: '🛗 Subir para a cobertura' };
    } else if (this.where === 'roof' && it.roofCur) {
      if (this.heliNear(p)) d = { act: 'heli', label: '🚁 Pilotar o helicóptero' };
      else if (Math.hypot(p.x - it.roofCur.down.x, p.z - it.roofCur.down.z) < 2) d = { act: 'descer', label: '🛗 Descer para o térreo' };
    } else if (this.flying) {
      const h = this.heli, sf = surfaceAt(this.world.buildings, h.g.position.x, h.g.position.z), landed = h.g.position.y - sf.y < 0.2;
      if (landed) d = sf.rough ? { act: 'nada', label: '🚁 Pouse no chão ou num terraço para sair' } : { act: 'heli-sair', label: '🚁 Sair do helicóptero' };
    } else if (this.where === 'ride') {
      const st = this.metro.now; if (st && st.at) d = { act: 'trem-descer', st: st.at, label: `🚉 Descer na estação ${st.at.name.toLowerCase().replace(/^./, (m) => m.toUpperCase())}` };
    } else if (this.where === 'plat' && this.plat) {
      const st = this.metro.now, P0 = this.plat;
      if (Math.hypot(p.x - P0.top.x, p.z - P0.top.z) < 1.8) d = { act: 'metro-rua', label: '⬇ Descer para a rua' };
      else if (st && st.at === P0) d = { act: 'trem', label: `🚆 Entrar no trem (sai em ${Math.ceil(st.left)} s)`, k: Math.ceil(st.left) };
    } else if (this.driving) {
      d = { act: 'sair-carro', label: '🚗 Sair do carro' };
    } else if (this.where === 'out') {
      const b = it.nearDoor(p), car = this.cars.near(p), stn = this.metro.stationNear(p);
      if (stn) d = { act: 'metro-subir', st: stn, label: `🚇 Subir para a estação ${stn.name.toLowerCase().replace(/^./, (m) => m.toUpperCase())}` };
      else if (this.heliNear(p)) d = { act: 'heli', label: '🚁 Pilotar o helicóptero' };
      else if (car && (!b || Math.hypot(p.x - car.g.position.x, p.z - car.g.position.z) < Math.hypot(p.x - b.out.x, p.z - b.out.z))) d = { act: 'carro', car, label: '🚗 Entrar no carro' };
      else if (b) d = { act: 'entrar', b, label: `🚪 Entrar · ${b.label}` };
    }
    const key = d ? d.act + (d.b ? d.b.idx : '') + (d.car ? d.car.id : '') + (d.st ? d.st.name : '') + (d.k || '') : '';
    if (key === this.doorKey) return; this.doorKey = key; this.door = d;
    const btn = this.el.querySelector('.door-btn'); btn.hidden = !d; if (d) btn.textContent = d.label + (this.mobile ? '' : '  (E)');
  }
  doorAction() {
    const d = this.door, pl = this.player; if (!d || !pl) return;
    const it = this.interiors, g = pl.g;
    const put = (pos, ry) => { g.position.copy(pos); g.rotation.y = ry; this.cam.yaw = ry + Math.PI; this.camInit = false; this.send(true); };
    if (d.act === 'nada') return;
    if (['metro-subir', 'metro-rua', 'trem', 'trem-descer', 'heli', 'heli-sair'].includes(d.act)) { this.transit(d); this.doorKey = null; this.doorAt = 0; this.savePos(true); return; }
    if (d.act === 'carro') { this.startDrive(d.car); this.doorKey = null; this.doorAt = 0; return; }
    if (d.act === 'sair-carro') { this.stopDrive(); this.doorKey = null; this.doorAt = 0; return; }
    if (d.act === 'entrar' || d.act === 'descer') {
      const b = d.b || this.inB; it.leaveRoof(); const c = it.enter(b);
      this.where = 'in'; this.inB = b; this.buildings = c.colliders;
      if (this.camOut == null) this.camOut = this.cam.dist; this.cam.dist = Math.min(this.cam.dist, 7); this.cam.pitch = Math.max(this.cam.pitch, 0.7);
      if (d.act === 'descer' && c.elev) put(new THREE.Vector3(c.elev.x, 0.19, c.elev.z + 0.3), Math.PI); else put(c.spawn, Math.PI);
      if (d.act === 'entrar') this.toast(`Você entrou: ${c.title}`);
    } else if (d.act === 'sair') {
      const b = this.inB; it.exit(); it.leaveRoof(); this.where = 'out'; this.buildings = this.outside;
      if (this.camOut != null) { this.cam.dist = this.camOut; this.camOut = null; }
      put(new THREE.Vector3(b.out.x, 0.19, b.out.z), b.out.ry); this.inB = null;
    } else if (d.act === 'subir') {
      const b = this.inB; it.exit(); const r = it.roof(b); this.where = 'roof'; this.buildings = r.colliders;
      if (this.camOut != null) { this.cam.dist = this.camOut; this.camOut = null; }
      put(r.spawn, -Math.PI / 2); this.toast(b.name ? `Cobertura do ${b.label}` : 'Cobertura');
    }
    this.doorKey = null; this.doorAt = 0; this.savePos(true);
  }

  face(g, p, dt) { const want = Math.atan2(p.x - g.position.x, p.z - g.position.z); let dr = want - g.rotation.y; dr = Math.atan2(Math.sin(dr), Math.cos(dr)); g.rotation.y += dr * Math.min(1, dt * 4); }
  collide(pos, rad = 0.45) {
    if (this.where === 'out') { pos.x = Math.max(-HALF - 15, Math.min(HALF + 15, pos.x)); pos.z = Math.max(-HALF - 15, Math.min(HALF + 15, pos.z)); }
    for (const b of this.obras ? this.buildings.concat(this.obras.colliders) : this.buildings) {
      if (pos.x < b.x0 - rad || pos.x > b.x1 + rad || pos.z < b.z0 - rad || pos.z > b.z1 + rad) continue;
      const dl = pos.x - (b.x0 - rad), dr = (b.x1 + rad) - pos.x, dt = pos.z - (b.z0 - rad), db = (b.z1 + rad) - pos.z, m = Math.min(dl, dr, dt, db);
      if (m === dl) pos.x = b.x0 - rad; else if (m === dr) pos.x = b.x1 + rad; else if (m === dt) pos.z = b.z0 - rad; else pos.z = b.z1 + rad;
    }
  }
  frame(dt) {
    const k = this.keys, pl = this.player; if (!pl) return;
    // controle do seu avatar, relativo à câmera
    let ix = (k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0) + this.joy.x;
    let iz = (k.has('s') || k.has('arrowdown') ? 1 : 0) - (k.has('w') || k.has('arrowup') ? 1 : 0) + this.joy.y;
    const mag = this.driving || this.flying || this.where === 'ride' ? 0 : Math.min(1, Math.hypot(ix, iz));
    const st = this.metro.update();
    if (this.where === 'ride') { this.player.g.position.set(this.metro.train.position.x + this.rideOff, this.metro.deckY + 0.2, this.metro.train.position.z); this.player.speed = 0; }
    else if (this.flying) this.heliFrame(dt);
    else if (this.driving) this.driveFrame(dt);
    else if (mag > 0.08) {
      const run = k.has('shift') || Math.hypot(this.joy.x, this.joy.y) > 0.92, sp = (run ? 6.2 : 3.2) * mag;
      const a = Math.atan2(ix, iz) + this.cam.yaw, dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
      pl.g.position.addScaledVector(dir, sp * dt); this.collide(pl.g.position);
      const want = Math.atan2(dir.x, dir.z); let d = want - pl.g.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); pl.g.rotation.y += d * Math.min(1, dt * 12);
      pl.speed = run ? 1 : 0.75 * mag + 0.25;
    } else pl.speed = 0;
    pl.av.update(dt, pl.speed); this.send(); this.savePos(); this.shareNpcState();
    if (this.computer) { const cp = this.computer.group.position, dx = pl.g.position.x - cp.x - 11.3, dz = pl.g.position.z - cp.z - 9.6, d = Math.hypot(dx, dz); this.computer.update(dt, performance.now() / 1000, d < 70); this.nearPc = d < 9; }
    if (this.arcade) { const near = pl.g.position.distanceTo(this.arcade.position) < 4.5 || this.nearPc; if (near !== this.nearArcade) { this.nearArcade = near; this.el.querySelector('.term-btn').hidden = !near; } }
    this.checkDoor(pl.g.position);
    if (this.obras) { const inLot = this.obras.inside(pl.g.position, 1.5) && this.player.id !== 'visitante'; if (inLot !== this.inLot) { this.inLot = inLot; this.el.querySelector('.build-btn').hidden = !inLot; if (!inLot) this.el.querySelector('.build-panel').hidden = true; else if (!this.lotHello) { this.lotHello = true; this.toast('Você chegou ao Terreno coletivo. Construa com o botão 🧱 ou chame os moradores para ajudar.'); } } }

    // os outros: andam sozinhos ou seguem quem está online
    const cp = this.camera.position, far = this.mobile ? 70 : 100, now = performance.now();
    const avoid = [pl.g.position]; for (const w of this.walkers) if (!w.mine && w.g.visible) avoid.push(w.g.position);
    this.world.update(dt, pl.g.position, avoid);
    if (this.role.following.length && now - this.role.last > 30 * 60 * 1000 && !document.querySelector('.npc-chat')) { this.endRole(); this.toast('O rolê acabou: ninguém conversou por meia hora.'); }
    const pc = this.el.querySelector('.pcard'), cardW = pc && !pc.hidden ? this.cardW : null;
    for (const w of this.walkers) {
      if (w.mine) continue;
      const g = w.g, vis = g.position.distanceTo(cp) < far; g.visible = vis;
      if (w.mode === 'remote' && now - w.seen > 6000) { w.mode = 'npc'; w.node = [2, 2]; this.pickTarget(w); }
      if (w.ai && vis) this.bubble(w, pl, now);
      if (w.car && w.carKind === 'h' && vis) spinHeli(w.car, dt);
      if (w.workT > 0 && w.mode === 'npc' && !w.chatting) {
        w.workT -= dt; const to = w.workAt.clone().sub(g.position); to.y = 0; const d = to.length();
        if (d > 0.5) { to.multiplyScalar(1 / d); const before = g.position.clone(); g.position.addScaledVector(to, Math.min(d, 2.4 * dt)); this.collide(g.position, 0.3); if (g.position.distanceTo(before) < 0.01) g.position.copy(w.workAt); const want = Math.atan2(to.x, to.z); let dr = want - g.rotation.y; dr = Math.atan2(Math.sin(dr), Math.cos(dr)); g.rotation.y += dr * Math.min(1, dt * 6); w.speed = 0.7; }
        else { w.speed = 0; g.rotation.y += Math.sin(performance.now() / 600) * dt * 0.6; }
        if (w.workT <= 0) { w.workAt = null; w.wait = 1; }
        if (vis) w.av.update(dt, w.speed);
        continue;
      }
      const claim = w.ai && !w.follow && !w.chatting && this.npcClaims ? this.npcClaims.get(w.id) : null;
      const leaderW = claim ? this.byId.get(claim.by) : null;
      if ((w.follow || (claim && claim.kind === 'follow' && leaderW)) && w.mode === 'npc') {
        // no rolê: anda junto, um pouco atrás de quem está levando (você ou outra pessoa online)
        const lw = w.follow ? pl : leaderW, idx = w.follow ? this.role.following.indexOf(w.id) : claim.idx, n = w.follow ? this.role.following.length : claim.n;
        const a = lw.g.rotation.y + Math.PI + (idx - (n - 1) / 2) * 0.7, dist = 1.5 + (idx % 2) * 0.5;
        const tgt = new THREE.Vector3(lw.g.position.x + Math.sin(a) * dist, 0.19, lw.g.position.z + Math.cos(a) * dist);
        const to = tgt.sub(g.position); to.y = 0; const d = to.length();
        if (d > 35) { g.position.set(lw.g.position.x + Math.sin(a) * 6, 0.19, lw.g.position.z + Math.cos(a) * 6); w.speed = 0; }
        else if (d > 0.45 && (!w.chatting || d > 3)) {
          const sp = Math.min(6.4, Math.max(1.2, d * 1.6)), step = Math.min(d, sp * dt), before = g.position.clone(); to.multiplyScalar(1 / d); g.position.addScaledVector(to, step); this.collide(g.position, 0.3);
          // travou num prédio ou no monumento: contorna pelo lado; se continuar preso, aparece perto de você
          if (g.position.distanceTo(before) < step * 0.35) { g.position.copy(before).addScaledVector(new THREE.Vector3(to.z, 0, -to.x).multiplyScalar(w.side || (w.side = Math.random() < 0.5 ? 1 : -1)), step); this.collide(g.position, 0.3); w.stuck = (w.stuck || 0) + dt; } else w.stuck = 0;
          if (w.stuck > 2.5) { g.position.set(lw.g.position.x + Math.sin(a) * dist, 0.19, lw.g.position.z + Math.cos(a) * dist); w.stuck = 0; w.side = -w.side; }
          const want = Math.atan2(to.x, to.z); let dr = want - g.rotation.y; dr = Math.atan2(Math.sin(dr), Math.cos(dr)); g.rotation.y += dr * Math.min(1, dt * 8);
          w.speed = sp > 4 ? 1 : Math.min(0.85, 0.3 + sp / 4);
        } else { w.speed = 0; if (lw.speed === 0 || w.chatting) this.face(g, lw.g.position, dt); }
        if (vis) w.av.update(dt, w.speed);
        continue;
      }
      if (w.ai && w.mode === 'npc') {
        // conversando (com você ou com outra pessoa online): fica parado e vira para quem fala
        const dp = pl.g.position.distanceTo(g.position), withMe = w.chatting || cardW === w || (dp < 2.6 && pl.speed === 0 && w.metMe);
        if (dp < 2.6) w.metMe = true; else if (dp > 4) w.metMe = false;
        const talkOther = claim && claim.kind === 'chat' && leaderW;
        if (withMe || talkOther) { w.speed = 0; this.face(g, withMe ? pl.g.position : leaderW.g.position, dt); if (vis) w.av.update(dt, 0); continue; }
        // senão, segue o roteiro compartilhado; se ficou para trás (parou para conversar), alcança andando
        const at = this.routeAt(w.route, Date.now()), to = at.pos.clone().sub(g.position); to.y = 0; const d = to.length();
        if (d > 40 && !vis) { g.position.copy(at.pos); g.rotation.y = at.ry; w.speed = at.moving ? 0.6 : 0; }
        else if (d > 0.35) {
          const sp = Math.min(5, Math.max(w.route.vel, d * 0.8)); to.multiplyScalar(1 / d); g.position.addScaledVector(to, Math.min(d, sp * dt));
          const want = Math.atan2(to.x, to.z); let dr = want - g.rotation.y; dr = Math.atan2(Math.sin(dr), Math.cos(dr)); g.rotation.y += dr * Math.min(1, dt * 6);
          w.speed = sp > 3.5 ? 1 : Math.min(1, sp / 1.8);
        } else {
          g.position.copy(at.pos); let dr = at.ry - g.rotation.y; dr = Math.atan2(Math.sin(dr), Math.cos(dr)); g.rotation.y += dr * Math.min(1, dt * 6);
          w.speed = at.moving ? Math.min(1, w.route.vel / 1.8) : 0;
        }
        if (vis) w.av.update(dt, w.speed);
        continue;
      }
      if (w.mode === 'remote') {
        const d = g.position.distanceTo(w.target); g.position.lerp(w.target, Math.min(1, dt * 8));
        let dr = w.ry - g.rotation.y; dr = Math.atan2(Math.sin(dr), Math.cos(dr)); g.rotation.y += dr * Math.min(1, dt * 10);
        w.speed = w.remoteMoving || d > 0.15 ? 0.8 : 0;
      } else if (w.wait > 0) { w.wait -= dt; w.speed = 0; }
      else {
        const to = w.target.clone().sub(g.position); to.y = 0; const d = to.length();
        if (d < 0.4) { if (Math.random() < 0.25) w.wait = 1 + Math.random() * 3; this.pickTarget(w); }
        else { to.multiplyScalar(1 / d); g.position.addScaledVector(to, w.vel * dt); const want = Math.atan2(to.x, to.z); let dr = want - g.rotation.y; dr = Math.atan2(Math.sin(dr), Math.cos(dr)); g.rotation.y += dr * Math.min(1, dt * 6); w.speed = Math.min(1, w.vel / 1.8); }
      }
      if (vis) w.av.update(dt, w.speed);
    }
    // câmera em terceira pessoa
    const t = pl.g.position, c = this.cam, h = 1.5;
    const want = new THREE.Vector3(t.x + Math.sin(c.yaw) * Math.cos(c.pitch) * c.dist, t.y + h + Math.sin(c.pitch) * c.dist, t.z + Math.cos(c.yaw) * Math.cos(c.pitch) * c.dist);
    if (!this.camInit) { this.camera.position.copy(want); this.camInit = true; } else this.camera.position.lerp(want, Math.min(1, dt * 6));
    this.camera.lookAt(t.x, t.y + h, t.z);
    if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
  }
  resize() { const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return; this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); if (this.composer) { this.composer.setSize(w, h); this.composer.setPixelRatio(this.renderer.getPixelRatio()); } }
  close() {
    this.savePos(true); this.interiors?.exit(); this.interiors?.leaveRoof(); clearTimeout(this.npcRetry); cancelAnimationFrame(this.raf); clearInterval(this.buildPoll); clearInterval(this.screenPoll); removeEventListener('keydown', this.onKey); removeEventListener('keyup', this.onKey); removeEventListener('blur', this.onBlur);
    try { this.ch && this.ch.unsubscribe(); } catch (e) {}
    this.ro.disconnect(); this.renderer.dispose(); this.el.remove(); this.el = null; this.onClose && this.onClose();
  }
}
