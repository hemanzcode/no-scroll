// Cidade: todos os avatares andam pelas ruas; o seu é controlado por você.
// Quem está online ao mesmo tempo aparece se movendo de verdade (canal em tempo real).
import * as THREE from 'three';
import { buildAvatar, randomAvatar, hasAvatar, normalize } from '../../packages/avatar/avatar.js';
import { hash, rng } from '../../packages/domain/data.js';

const P = 36, S = 10, HALF = 2.5 * P, LINES = [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5].map(k => k * P);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function windowsTexture(seed) {
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128; const c = cv.getContext('2d'), r = rng(seed);
  c.fillStyle = '#000'; c.fillRect(0, 0, 64, 128);
  for (let y = 4; y < 128; y += 10) for (let x = 4; x < 64; x += 10) {
    if (r() < 0.38) { c.fillStyle = r() < 0.7 ? `rgba(255,${190 + r() * 40 | 0},${120 + r() * 50 | 0},${0.5 + r() * 0.5})` : `rgba(120,220,230,${0.4 + r() * 0.5})`; c.fillRect(x, y, 6, 6); }
  }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function streetTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 512; const c = cv.getContext('2d');
  c.fillStyle = '#0d111b'; c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4000; i++) { c.fillStyle = `rgba(255,255,255,${Math.random() * 0.025})`; c.fillRect(Math.random() * 512, Math.random() * 512, 2, 2); }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(12, 12); return t;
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
  }

  async open() {
    const el = this.el = document.createElement('section'); el.className = 'screen city'; el.setAttribute('aria-label', 'Cidade');
    el.innerHTML = `<canvas aria-label="Cidade em 3D com os avatares"></canvas>
      <header class="scr-top city-top"><button class="btn" data-act="back">← Voltar ao universo</button><h2>Cidade</h2><span class="mono online" id="ct-online"></span><button class="btn" data-act="edit">Editar avatar</button></header>
      <p class="hint mono city-hint">${this.mobile ? 'Joystick move · arraste a tela para girar a câmera · toque num avatar para ver o perfil' : 'WASD ou setas movem · Shift corre · arraste para girar a câmera · roda dá zoom · clique num avatar para ver o perfil'}</p>
      <div class="joy" ${this.mobile ? '' : 'hidden'}><i></i></div>
      <aside class="pcard" hidden></aside>`;
    document.body.append(el);
    const canvas = this.canvas = el.querySelector('canvas');
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !this.mobile });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.mobile ? 1.5 : 2)); r.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(0x05070d); this.scene.fog = new THREE.Fog(0x05070d, 45, this.mobile ? 110 : 150);
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 400);
    this.buildWorld();
    this.bind();
    this.resize(); this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas);
    el.addEventListener('click', (e) => this.click(e));
    await this.populate();
    this.connect();
    this.last = performance.now();
    const loop = (now) => { if (!this.el) return; this.frame(Math.min(0.05, (now - this.last) / 1000)); this.last = now; this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
    setTimeout(() => { const h = el.querySelector('.city-hint'); if (h) h.style.opacity = 0; }, 9000);
  }

  buildWorld() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0x8fa6ff, 0x141018, 0.9));
    const moon = new THREE.DirectionalLight(0xcfd8ff, 0.9); moon.position.set(40, 80, 30); s.add(moon);
    const warm = new THREE.DirectionalLight(0xffc477, 0.35); warm.position.set(-50, 30, -40); s.add(warm);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2 + 60, HALF * 2 + 60), new THREE.MeshStandardMaterial({ map: streetTexture(), roughness: 0.95 }));
    ground.rotation.x = -Math.PI / 2; s.add(ground);
    // faixas das ruas
    const lineM = new THREE.MeshBasicMaterial({ color: 0x3a4466 });
    for (const v of LINES) for (let k = -HALF; k < HALF; k += 6) {
      for (const horiz of [0, 1]) { const d = new THREE.Mesh(new THREE.PlaneGeometry(horiz ? 2.4 : 0.18, horiz ? 0.18 : 2.4), lineM); d.rotation.x = -Math.PI / 2; d.position.set(horiz ? k + 3 : v, 0.01, horiz ? v : k + 3); s.add(d); }
    }
    const walkM = new THREE.MeshStandardMaterial({ color: 0x1a2030, roughness: 0.9 }), r = rng(7);
    const winTex = [windowsTexture(1), windowsTexture(2), windowsTexture(3)];
    const lampM = new THREE.MeshBasicMaterial({ color: 0xffd9a0 }), poleM = new THREE.MeshStandardMaterial({ color: 0x2a3040 });
    for (let bx = -2; bx <= 2; bx++) for (let bz = -2; bz <= 2; bz++) {
      const cx = bx * P, cz = bz * P, B = P - S;
      const curb = new THREE.Mesh(new THREE.BoxGeometry(B, 0.25, B), walkM); curb.position.set(cx, 0.125, cz); s.add(curb);
      if (bx === 0 && bz === 0) { this.plaza(cx, cz, B); continue; }
      // 1 a 4 prédios por quarteirão, deixando calçada de 2 m
      const n = 1 + Math.floor(r() * 4), inner = B - 4, cells = n === 1 ? [[0, 0, inner, inner]] : n === 2 ? [[-inner / 4, 0, inner / 2 - 1, inner], [inner / 4, 0, inner / 2 - 1, inner]] : [[-inner / 4, -inner / 4, inner / 2 - 1, inner / 2 - 1], [inner / 4, -inner / 4, inner / 2 - 1, inner / 2 - 1], [-inner / 4, inner / 4, inner / 2 - 1, inner / 2 - 1], [inner / 4, inner / 4, inner / 2 - 1, inner / 2 - 1]].slice(0, n);
      for (const [ox, oz, w, d] of cells) {
        const h = 8 + Math.pow(r(), 1.6) * (Math.abs(bx) + Math.abs(bz) <= 2 ? 46 : 26);
        const tex = winTex[Math.floor(r() * 3)].clone(); tex.needsUpdate = true; tex.repeat.set(Math.max(1, Math.round(w / 6)), Math.max(1, Math.round(h / 12)));
        const hue = 0.6 + r() * 0.1, m = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(hue, 0.2, 0.08 + r() * 0.06), emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.9, roughness: 0.6, metalness: 0.2 });
        const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(cx + ox, h / 2 + 0.25, cz + oz); s.add(b);
        if (r() < 0.35) { const neon = new THREE.Mesh(new THREE.BoxGeometry(w * 1.002, 0.25, d * 1.002), new THREE.MeshBasicMaterial({ color: r() < 0.5 ? 0x5fd4c4 : 0xff7d6b })); neon.position.set(cx + ox, h * (0.3 + r() * 0.6), cz + oz); s.add(neon); }
        this.buildings.push({ x0: cx + ox - w / 2, x1: cx + ox + w / 2, z0: cz + oz - d / 2, z1: cz + oz + d / 2 });
      }
      // postes nas esquinas do quarteirão
      for (const [px, pz] of [[-1, -1], [1, 1]]) {
        const x = cx + px * (B / 2 - 0.8), z = cz + pz * (B / 2 - 0.8);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 5, 6), poleM); pole.position.set(x, 2.75, z); s.add(pole);
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), lampM); bulb.position.set(x, 5.3, z); s.add(bulb);
      }
    }
  }
  plaza(cx, cz, B) {
    const s = this.scene;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(B * 0.46, 48), new THREE.MeshStandardMaterial({ color: 0x141a2a, roughness: 0.8 })); floor.rotation.x = -Math.PI / 2; floor.position.set(cx, 0.26, cz); s.add(floor);
    const ring = new THREE.Mesh(new THREE.RingGeometry(B * 0.44, B * 0.46, 64), new THREE.MeshBasicMaterial({ color: 0xffc477, transparent: true, opacity: 0.5 })); ring.rotation.x = -Math.PI / 2; ring.position.set(cx, 0.27, cz); s.add(ring);
    // monólito com o nome
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 1024; const c = cv.getContext('2d');
    c.fillStyle = '#05070d'; c.fillRect(0, 0, 256, 1024); c.fillStyle = '#ffc477'; c.font = '700 120px "Unbounded", system-ui, sans-serif'; c.textAlign = 'center';
    'NOSCROLL'.split('').forEach((ch, i) => c.fillText(ch, 128, 150 + i * 112));
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const mono = new THREE.Mesh(new THREE.BoxGeometry(1.6, 9, 0.5), [0, 1, 2, 3].map(() => new THREE.MeshStandardMaterial({ color: 0x07090f, roughness: 0.3, metalness: 0.6 })).concat([new THREE.MeshBasicMaterial({ map: tex }), new THREE.MeshBasicMaterial({ map: tex })]));
    mono.position.set(cx, 4.75, cz); s.add(mono); this.buildings.push({ x0: cx - 1.1, x1: cx + 1.1, z0: cz - 0.6, z1: cz + 0.6 });
    const treeM = new THREE.MeshStandardMaterial({ color: 0x1f5a4a, roughness: 0.8, emissive: 0x0b2a22 }), trunkM = new THREE.MeshStandardMaterial({ color: 0x3a2a1e });
    for (let i = 0; i < 8; i++) {
      const a = (i + 0.5) / 8 * Math.PI * 2, x = cx + Math.cos(a) * B * 0.34, z = cz + Math.sin(a) * B * 0.34;
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 1.4, 6), trunkM); tr.position.set(x, 0.95, z); s.add(tr);
      const top = new THREE.Mesh(new THREE.ConeGeometry(1.1, 2.8, 8), treeM); top.position.set(x, 2.9, z); s.add(top);
      this.buildings.push({ x0: x - 0.35, x1: x + 0.35, z0: z - 0.35, z1: z + 0.35 });
    }
  }

  async populate() {
    let people = [];
    try { people = await this.api.cityPeople(this.mobile ? 36 : 70); } catch (e) { this.toast('Não foi possível carregar os moradores da cidade.'); }
    let mine = people.find(p => p.id === this.meId);
    if (!mine && this.meId) { try { const p = await this.api.myProfile(); if (p) mine = { id: p.id, username: p.username, display_name: p.display_name, avatar: p.avatar }; } catch (e) {} }
    const r = rng(42);
    for (const p of people) if (p.id !== this.meId) this.spawn(p, false, r);
    if (mine) this.player = this.spawn(mine, true, r);
    else { this.player = this.spawn({ id: 'visitante', username: 'visitante', display_name: 'Você', avatar: {} }, true, r); }
    this.updateOnline();
  }
  spawn(p, mine, r) {
    const cfg = hasAvatar(p.avatar) ? normalize(p.avatar) : randomAvatar(p.id);
    const av = buildAvatar(cfg), g = av.group;
    const w = { id: p.id, p, av, g, mine, speed: 0, mode: 'npc', vel: 1.1 + r() * 0.7, wait: r() * 3, lane: (r() - 0.5) * 6 };
    if (mine) { g.position.set(0, 0.25, 5.5); g.rotation.y = Math.PI; const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.52, 32), new THREE.MeshBasicMaterial({ color: 0xffc477, transparent: true, opacity: 0.85 })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02; g.add(ring); }
    else {
      const i = Math.floor(r() * LINES.length), j = Math.floor(r() * LINES.length);
      w.node = [i, j]; g.position.set(LINES[i] + (r() - 0.5) * 4, 0.25, LINES[j] + (r() - 0.5) * 4); this.pickTarget(w, r);
    }
    w.label = labelSprite(mine ? `${p.display_name} (você)` : (p.display_name || '@' + p.username), mine); w.label.position.y = av.height + 0.45; g.add(w.label);
    g.traverse(o => { o.userData.walker = w; });
    this.scene.add(g); this.walkers.push(w); this.byId.set(w.id, w); return w;
  }
  pickTarget(w, r = Math.random) {
    // anda pelas ruas, de cruzamento em cruzamento; às vezes entra na praça
    const [i, j] = w.node, opts = [];
    if (i > 0) opts.push([i - 1, j]); if (i < LINES.length - 1) opts.push([i + 1, j]); if (j > 0) opts.push([i, j - 1]); if (j < LINES.length - 1) opts.push([i, j + 1]);
    const back = w.prev && opts.length > 1 ? opts.filter(o => o[0] !== w.prev[0] || o[1] !== w.prev[1]) : opts;
    const next = back[Math.floor(r() * back.length)]; w.prev = w.node; w.node = next;
    const nearPlaza = Math.abs(LINES[w.prev[0]]) < P && Math.abs(LINES[w.prev[1]]) < P;
    if (nearPlaza && r() < 0.3) { const a = r() * Math.PI * 2, d = 4 + r() * 6; w.target = new THREE.Vector3(Math.cos(a) * d, 0.25, Math.sin(a) * d); w.node = w.prev; return; }
    const horiz = next[1] === w.prev[1];
    w.target = new THREE.Vector3(LINES[next[0]] + (horiz ? 0 : w.lane), 0.25, LINES[next[1]] + (horiz ? w.lane : 0));
  }

  bind() {
    const c = this.canvas;
    this.onKey = (e) => {
      if (/INPUT|TEXTAREA/.test(e.target.tagName)) return;
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) { e.type === 'keydown' ? this.keys.add(k) : this.keys.delete(k); if (k.startsWith('arrow')) e.preventDefault(); }
      if (e.type === 'keydown' && k === 'escape') { const card = this.el.querySelector('.pcard'); if (!card.hidden) card.hidden = true; else this.close(); }
    };
    addEventListener('keydown', this.onKey); addEventListener('keyup', this.onKey);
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
    const hit = ray.intersectObjects(objs, true)[0]; const w = hit && hit.object.userData.walker;
    if (w) this.showCard(w); else this.el.querySelector('.pcard').hidden = true;
  }
  async showCard(w) {
    const card = this.el.querySelector('.pcard');
    card.innerHTML = `<div class="phead"><b>${esc(w.p.display_name || '')}</b><button class="x" data-act="close-card" aria-label="Fechar">×</button></div><p class="sub">@${esc(w.p.username || '')}</p><p class="sub">Carregando…</p>`; card.hidden = false;
    if (w.id === 'visitante') { card.querySelector('.sub:last-child').textContent = 'Seu avatar de visitante.'; return; }
    try {
      const p = await this.api.publicProfile(w.id); if (!p || card.hidden) return;
      const G = { feminino: 'Feminino', masculino: 'Masculino', fluido: 'Fluido', trans: 'Trans', nao_binario: 'Não binário' };
      card.innerHTML = `<div class="phead"><b>${esc(p.display_name)}</b><button class="x" data-act="close-card" aria-label="Fechar">×</button></div>
        <p class="sub">@${esc(p.username)}${p.pronouns ? ` · ${esc(p.pronouns)}` : ''}${w.mode === 'remote' ? ' · <span class="mem">online agora</span>' : ''}</p>
        ${p.bio ? `<p>${esc(p.bio)}</p>` : ''}
        ${(p.gender_identity || []).length ? `<p class="sub">${p.gender_identity.map(g => G[g] || g).join(' · ')}</p>` : ''}
        ${p.location ? `<p class="sub">${esc(p.location)}</p>` : ''}
        ${p.website ? `<p class="sub"><a href="${esc(p.website)}" target="_blank" rel="noopener noreferrer">${esc(p.website.replace(/^https?:\/\//, ''))}</a></p>` : ''}
        <p class="mono sub">${p.posts} ${p.posts === 1 ? 'publicação' : 'publicações'}</p>${w.mine ? '<button class="btn" data-act="edit">Editar meu avatar</button>' : (this.api.chat ? `<button class="btn pri" data-msg="${esc(p.id)}">Enviar mensagem</button>` : '')}`;
      if (p.avatar_url) card.querySelector('.phead').insertAdjacentHTML('afterbegin', `<span class="cav" style="width:40px;height:40px;background-image:url('${esc(p.avatar_url)}')"></span>`);
    } catch (e) { card.querySelector('.sub:last-child').textContent = 'Não foi possível carregar este perfil.'; }
  }
  click(e) {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.msg) { const id = t.dataset.msg; this.close(); this.onMessage && this.onMessage(id); return; }
    const a = t.dataset.act;
    if (a === 'back') this.close();
    else if (a === 'edit') { this.close(); this.onEditAvatar && this.onEditAvatar(); }
    else if (a === 'close-card') this.el.querySelector('.pcard').hidden = true;
  }

  connect() {
    if (!this.api.channel || !this.player || this.player.id === 'visitante') return;
    try {
      const ch = this.ch = this.api.channel('cidade', { config: { broadcast: { self: false }, presence: { key: this.player.id } } });
      ch.on('broadcast', { event: 'pos' }, ({ payload }) => this.remote(payload));
      ch.on('presence', { event: 'sync' }, () => { const st = ch.presenceState(); this.online = new Map(Object.keys(st).map(k => [k, true])); this.updateOnline(); });
      ch.on('presence', { event: 'leave' }, ({ key }) => { const w = this.byId.get(key); if (w && !w.mine) { w.mode = 'npc'; w.speed = 0; this.pickTarget(w); } });
      ch.subscribe((status) => { if (status === 'SUBSCRIBED') { ch.track({ at: Date.now() }); this.live = true; this.send(true); } });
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
    w.mode = 'remote'; w.seen = performance.now(); w.target = new THREE.Vector3(m.x, 0.25, m.z); w.ry = m.ry; w.remoteMoving = m.m;
    if (w.g.position.distanceTo(w.target) > 12) w.g.position.copy(w.target);
  }
  send(force) {
    if (!this.live || !this.ch) return;
    const now = performance.now(), g = this.player.g, moving = this.player.speed > 0.05;
    if (!force && now - (this.sent || 0) < (moving ? 120 : 2000)) return;
    this.sent = now;
    this.ch.send({ type: 'broadcast', event: 'pos', payload: { id: this.player.id, x: +g.position.x.toFixed(2), z: +g.position.z.toFixed(2), ry: +g.rotation.y.toFixed(2), m: moving } }).catch?.(() => {});
  }
  updateOnline() {
    const n = this.online.size, el = this.el && this.el.querySelector('#ct-online'); if (!el) return;
    el.textContent = `${this.walkers.length} moradores${n > 1 ? ` · ${n} online agora` : ''}`;
  }

  collide(pos, rad = 0.45) {
    pos.x = Math.max(-HALF - 8, Math.min(HALF + 8, pos.x)); pos.z = Math.max(-HALF - 8, Math.min(HALF + 8, pos.z));
    for (const b of this.buildings) {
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
    const mag = Math.min(1, Math.hypot(ix, iz));
    if (mag > 0.08) {
      const run = k.has('shift') || Math.hypot(this.joy.x, this.joy.y) > 0.92, sp = (run ? 6.2 : 3.2) * mag;
      const a = Math.atan2(ix, iz) + this.cam.yaw, dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
      pl.g.position.addScaledVector(dir, sp * dt); this.collide(pl.g.position);
      const want = Math.atan2(dir.x, dir.z); let d = want - pl.g.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); pl.g.rotation.y += d * Math.min(1, dt * 12);
      pl.speed = run ? 1 : 0.75 * mag + 0.25;
    } else pl.speed = 0;
    pl.av.update(dt, pl.speed); this.send();

    // os outros: andam sozinhos ou seguem quem está online
    const cp = this.camera.position, far = this.mobile ? 70 : 100, now = performance.now();
    for (const w of this.walkers) {
      if (w.mine) continue;
      const g = w.g, vis = g.position.distanceTo(cp) < far; g.visible = vis;
      if (w.mode === 'remote' && now - w.seen > 6000) { w.mode = 'npc'; w.node = [2, 2]; this.pickTarget(w); }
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
    this.renderer.render(this.scene, this.camera);
  }
  resize() { const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return; this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  close() {
    cancelAnimationFrame(this.raf); removeEventListener('keydown', this.onKey); removeEventListener('keyup', this.onKey); removeEventListener('blur', this.onBlur);
    try { this.ch && this.ch.unsubscribe(); } catch (e) {}
    this.ro.disconnect(); this.renderer.dispose(); this.el.remove(); this.el = null; this.onClose && this.onClose();
  }
}
