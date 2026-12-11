// Computador funcional no terreno, criado do zero pelos moradores: uma placa-mãe com os módulos da planta
// que a equipe adotou (o número e as ligações vêm da planta). Módulo sem código é só o contorno azul;
// esperando testes fica tracejado; rodando testes pisca âmbar; esperando revisão pulsa azul; instalado
// fica sólido, com LEDs que mostram os bits reais da saída do último programa. Os barramentos seguem as
// dependências da planta. Um telão mostra a fase (planta, construção, prova, pronto), e um cabo traz a
// energia da central.
import * as THREE from 'three';
import { LOT, POWER } from './cityWorld.js';

// posições: até 12 módulos numa grade de 4 colunas sobre a placa (x = 0 é a entrada do terreno)
const COLS = [7.2, 9.9, 12.6, 15.3];
function spot(i, n) { const rows = Math.ceil(n / 4), r = Math.floor(i / 4); return [COLS[i % 4], 9.6 + (r - (rows - 1) / 2) * 3.5]; }
const STATUS = {
  testes: { label: 'SEM TESTES', col: '#5aa8ff' },
  aberto: { label: 'A CONSTRUIR', col: '#5aa8ff' },
  teste: { label: 'EM TESTE', col: '#ffb347' },
  revisao: { label: 'REVISÃO', col: '#7d9bff' },
  instalado: { label: 'INSTALADO', col: '#7dffb0' },
};
const short = (m) => String(m.key || '').toUpperCase().slice(0, 11);
const PHASE = { planta: 'PLANTA: a equipe decide a arquitetura', construcao: 'CONSTRUÇÃO: testes, código e revisão', prova: 'PROVA DA PREFEITURA', pronto: 'FUNCIONANDO' };
const bits8 = (v) => (v & 255).toString(2).padStart(8, '0');

export class CityComputer {
  constructor(scene, colliders, mobile) {
    this.mobile = mobile; this.data = null; this.lines = []; this.energy = null;
    const g = this.group = new THREE.Group(); g.name = 'computador';
    g.position.set(LOT.x0, 0.19, LOT.z0); scene.add(g);
    // placa-mãe: verde escuro com trilhas douradas
    const pcv = document.createElement('canvas'); pcv.width = pcv.height = 512; const p = pcv.getContext('2d');
    p.fillStyle = '#0b2a1c'; p.fillRect(0, 0, 512, 512); p.strokeStyle = 'rgba(214,176,90,.55)'; p.lineWidth = 3;
    let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 70; i++) { let x = rnd() * 512, y = rnd() * 512; p.beginPath(); p.moveTo(x, y); for (let k = 0; k < 3; k++) { if (rnd() < 0.5) x += (rnd() - 0.5) * 220; else y += (rnd() - 0.5) * 220; p.lineTo(x, y); } p.stroke(); p.fillStyle = 'rgba(214,176,90,.8)'; p.beginPath(); p.arc(x, y, 4, 0, 7); p.fill(); }
    const ptex = new THREE.CanvasTexture(pcv); ptex.colorSpace = THREE.SRGBColorSpace; ptex.wrapS = ptex.wrapT = THREE.RepeatWrapping; ptex.repeat.set(2, 2);
    const board = new THREE.Mesh(new THREE.BoxGeometry(12.6, 0.22, 11.4), new THREE.MeshStandardMaterial({ map: ptex, roughness: 0.55, metalness: 0.25 }));
    board.position.set(11.3, 0.11, 9.6); board.receiveShadow = true; board.userData.computer = true; g.add(board);
    this.mods = new Map(); this.buses = [];
    this.ghostMat = new THREE.LineBasicMaterial({ color: 0x5aa8ff, transparent: true, opacity: 0.85 });
    this.busMat = new THREE.MeshStandardMaterial({ color: 0x0a2a3a, emissive: 0x2fd6ff, emissiveIntensity: 0.25 });
    this.colliders = colliders; this.myColliders = [];
    // telão no fundo do terreno, virado para a entrada
    const SW = 9, SH = 5.06;
    this.scv = document.createElement('canvas'); this.scv.width = mobile ? 1024 : 1280; this.scv.height = Math.round(this.scv.width * SH / SW);
    this.stex = new THREE.CanvasTexture(this.scv); this.stex.colorSpace = THREE.SRGBColorSpace;
    const frame = new THREE.MeshStandardMaterial({ color: 0x15151c, roughness: 0.5, metalness: 0.6 });
    const scr = new THREE.Mesh(new THREE.BoxGeometry(0.25, SH + 0.3, SW + 0.3), [new THREE.MeshBasicMaterial({ map: this.stex, toneMapped: false }), frame, frame, frame, frame, frame]);
    // a face +x da caixa é a de índice 0; giramos para ela olhar para a entrada (-x)
    scr.rotation.y = Math.PI; scr.position.set(18.35, 1.4 + SH / 2, 9.6); scr.userData.computer = true; g.add(scr);
    for (const zz of [9.6 - SW / 2 + 0.6, 9.6 + SW / 2 - 0.6]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.5, 0.2), frame); post.position.set(18.35, 0.75, zz); g.add(post); }
    colliders.push({ x0: LOT.x0 + 18.1, x1: LOT.x0 + 18.6, z0: LOT.z0 + 9.6 - SW / 2, z1: LOT.z0 + 9.6 + SW / 2 });
    // cabo de energia da central até a placa
    const a = new THREE.Vector3(POWER.x - LOT.x0, 0.06, POWER.z - LOT.z0 - 9), b = new THREE.Vector3(17.4, 0.06, 15.2);
    const curve = new THREE.CatmullRomCurve3([a, new THREE.Vector3(a.x + 2, 0.06, (a.z + b.z) / 2 + 4), new THREE.Vector3(b.x + 1, 0.06, b.z + 3), b]);
    this.cableMat = new THREE.MeshStandardMaterial({ color: 0x102030, emissive: 0x39d3ff, emissiveIntensity: 0.4 });
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.09, 6, false), this.cableMat));
    this.step = 0; this.stepT = 0; this.lastDraw = 0;
    this.drawScreen();
  }

  set(data, lines, energy) {
    this.data = data || this.data; if (lines) this.lines = lines; if (energy) this.energy = energy;
    if (this.data?.state && this.data.state.at !== this.lastRunAt) { this.lastRunAt = this.data.state.at; this.step = 0; this.stepT = 0; }
    const layout = (this.data?.modules || []).map(m => m.key + ':' + (m.deps || []).join(',')).join(';');
    if (layout !== this.layout) { this.layout = layout; this.build(); }
    this.drawSigns(); this.drawScreen();
  }
  // monta (ou remonta) os blocos dos módulos e os barramentos conforme a planta adotada
  build() {
    const g = this.group;
    for (const m of this.mods.values()) for (const o of [m.body, m.ghost, m.sign, ...m.ledMeshes]) { g.remove(o); o.geometry.dispose(); if (o !== m.ghost) (Array.isArray(o.material) ? o.material : [o.material]).forEach(x => { x.map?.dispose(); x.dispose(); }); }
    for (const b of this.buses) { g.remove(b); b.geometry.dispose(); }
    for (const c of this.myColliders) { const i = this.colliders.indexOf(c); if (i >= 0) this.colliders.splice(i, 1); }
    this.mods = new Map(); this.buses = []; this.myColliders = [];
    const list = this.data?.modules || [], n = list.length;
    const ndeps = new Map(list.map(m => [m.key, 0])); for (const m of list) for (const d of m.deps || []) ndeps.set(d, (ndeps.get(d) || 0) + 1);
    list.forEach((info, i) => {
      const [x, z] = spot(i, n), hub = (info.deps || []).length >= 3, w = hub ? 2.3 : 1.8, h = hub ? 1.45 : 1.1;
      const m = { key: info.key, w, h, x, z, status: null, ledMeshes: [], leds: [] };
      const geo = new THREE.BoxGeometry(w, h, w);
      m.mat = new THREE.MeshStandardMaterial({ color: 0x1b2230, roughness: 0.45, metalness: 0.55, emissive: 0x000000 });
      m.body = new THREE.Mesh(geo, m.mat); m.body.position.set(x, 0.22 + h / 2, z); m.body.castShadow = true; m.body.userData.computer = true; g.add(m.body);
      m.ghost = new THREE.LineSegments(new THREE.EdgesGeometry(geo), this.ghostMat); m.ghost.position.copy(m.body.position); g.add(m.ghost);
      m.cv = document.createElement('canvas'); m.cv.width = 256; m.cv.height = 160;
      m.tex = new THREE.CanvasTexture(m.cv); m.tex.colorSpace = THREE.SRGBColorSpace;
      m.sign = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.92, w * 0.92 * 160 / 256), new THREE.MeshBasicMaterial({ map: m.tex, transparent: true, toneMapped: false }));
      m.sign.position.set(x - w / 2 - 0.02, 0.22 + h + 0.05 + w * 0.29, z); m.sign.rotation.y = -Math.PI / 2; m.sign.userData.computer = true; g.add(m.sign);
      for (let k = 0; k < 8; k++) {
        const lm = new THREE.MeshStandardMaterial({ color: 0x103018, emissive: 0x39ff88, emissiveIntensity: 0 });
        const led = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.14), lm);
        led.position.set(x - w / 2 - 0.03, 0.22 + h * 0.45, z - (w * 0.8) / 2 + (k + 0.5) * (w * 0.8) / 8); g.add(led); m.leds.push(lm); m.ledMeshes.push(led);
      }
      const c = { x0: LOT.x0 + x - w / 2 - 0.1, x1: LOT.x0 + x + w / 2 + 0.1, z0: LOT.z0 + z - w / 2 - 0.1, z1: LOT.z0 + z + w / 2 + 0.1 };
      this.colliders.push(c); this.myColliders.push(c); this.mods.set(info.key, m);
    });
    // barramentos: uma trilha para cada dependência da planta
    for (const info of list) for (const d of info.deps || []) {
      const a = this.mods.get(info.key), b = this.mods.get(d); if (!a || !b) continue;
      const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
      const bus = new THREE.Mesh(new THREE.BoxGeometry(len, 0.03, 0.12), this.busMat);
      bus.position.set((a.x + b.x) / 2, 0.235, (a.z + b.z) / 2); bus.rotation.y = -Math.atan2(dz, dx); this.group.add(bus); this.buses.push(bus);
    }
  }
  get phase() { return this.data?.phase || 'planta'; }
  get complete() { return this.phase === 'prova' || this.phase === 'pronto'; }
  modInfo(key) { return (this.data?.modules || []).find(m => m.key === key); }

  drawSigns() {
    for (const m of this.mods.values()) {
      const info = this.modInfo(m.key), status = info?.status || 'testes', S = STATUS[status] || STATUS.aberto;
      const sig = status + '|' + (info?.builder || '') + '|' + (info?.attempts || 0);
      if (sig !== m.sig) {
        m.sig = sig; m.status = status;
        const c = m.cv.getContext('2d'); c.clearRect(0, 0, 256, 160);
        c.fillStyle = status === 'aberto' || status === 'testes' ? 'rgba(8,24,48,.82)' : 'rgba(6,10,16,.9)'; c.fillRect(0, 0, 256, 160);
        c.strokeStyle = S.col; c.lineWidth = 4; c.strokeRect(2, 2, 252, 156);
        c.fillStyle = '#fff'; c.font = 'bold 34px monospace'; c.textAlign = 'center'; c.font = (info?.key || '').length > 8 ? 'bold 26px monospace' : 'bold 34px monospace'; c.fillText(short(info || m), 128, 50);
        c.fillStyle = S.col; c.font = 'bold 24px monospace'; c.fillText(S.label, 128, 88);
        c.fillStyle = '#b9c6d8'; c.font = '19px monospace';
        const who = info?.builder ? (status === 'instalado' && info.reviewer ? `${info.builder} + ${info.reviewer}` : info.builder) : info?.tester ? `testes: ${info.tester}` : 'esperando testes';
        c.fillText(who.length > 22 ? who.slice(0, 21) + '…' : who, 128, 124);
        if (info?.attempts > 1) { c.fillStyle = '#ffb347'; c.font = '16px monospace'; c.fillText(`${info.attempts}ª tentativa`, 128, 148); }
        m.tex.needsUpdate = true;
        const solid = status !== 'aberto' && status !== 'testes';
        m.body.visible = solid; m.ghost.visible = !solid; for (const l of m.ledMeshes) l.visible = solid;
        m.ghost.material = this.ghostMat;
        m.mat.color.set(status === 'instalado' ? 0x1b2230 : status === 'teste' ? 0x3a2a12 : status === 'revisao' ? 0x18203a : 0x1b2230);
        m.mat.emissive.set(status === 'instalado' ? 0x0c3a22 : status === 'teste' ? 0xffa030 : status === 'revisao' ? 0x5070ff : 0x000000);
      }
    }
  }

  // valores reais: a saída do último programa, um número por passo
  values() {
    const out = this.data?.state?.saida; if (!out || !out.length) return null;
    const i = Math.min(this.step, out.length - 1);
    return { i, n: out.length, v: out[i] | 0, out };
  }

  update(dt, t, near) {
    if (!near) return;
    // pulsos: teste pisca, revisão respira, cabo e barramento correm quando a máquina roda
    for (const m of this.mods.values()) {
      if (m.status === 'teste') m.mat.emissiveIntensity = 0.25 + 0.55 * (Math.sin(t * 6) > 0 ? 1 : 0);
      else if (m.status === 'revisao') m.mat.emissiveIntensity = 0.3 + 0.25 * Math.sin(t * 2);
      else if (m.status === 'instalado') m.mat.emissiveIntensity = 0.6;
    }
    const v = this.values(), ok = this.complete && v;
    this.cableMat.emissiveIntensity = (this.energy ? 0.25 + 0.5 * this.energy.amount / this.energy.cap : 0.4) * (0.75 + 0.25 * Math.sin(t * 3));
    this.busMat.emissiveIntensity = ok ? 0.35 + 0.5 * Math.abs(Math.sin(t * 5)) : 0.18;
    if (ok) {
      this.stepT += dt;
      const hold = this.step >= v.n - 1 ? 2.5 : 0.7;
      if (this.stepT > hold) { this.stepT = 0; this.step = this.step >= v.n - 1 ? 0 : this.step + 1; }
    }
    const vv = this.values();
    for (const m of this.mods.values()) {
      const val = m.status === 'instalado' ? (vv ? vv.v : (Math.floor(t * 2) % 2 ? 0b10000001 : 0b00011000)) : (m.status === 'teste' ? (Math.sin(t * 6) > 0 ? 0b10101010 : 0b01010101) : 0);
      for (let k = 0; k < 8; k++) m.leds[k].emissiveIntensity = (val >> (7 - k)) & 1 ? 2.2 : 0;
    }
    if (t - this.lastDraw > (this.mobile ? 1 : 0.4)) { this.lastDraw = t; this.drawScreen(); }
  }

  drawScreen() {
    const cv = this.scv, c = cv.getContext('2d'), W = cv.width, H = cv.height, k = W / 1280;
    c.setTransform(k, 0, 0, k, 0, 0); const w = 1280, h = H / k, D = this.data || {}, ph = this.phase;
    c.fillStyle = '#03070b'; c.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 4) { c.fillStyle = 'rgba(90,200,255,.03)'; c.fillRect(0, y, w, 2); }
    c.fillStyle = '#9fe3ff'; c.font = 'bold 36px monospace'; c.fillText('COMPUTADOR DA CIDADE', 30, 50);
    c.fillStyle = ph === 'pronto' ? '#7dffb0' : '#ffd88a'; c.font = 'bold 22px monospace'; c.fillText('FASE · ' + (PHASE[ph] || ph), 30, 82);
    if (this.energy) {
      const f = Math.max(0, Math.min(1, this.energy.amount / this.energy.cap));
      c.strokeStyle = '#9fe3ff'; c.lineWidth = 2; c.strokeRect(w - 330, 24, 300, 26); c.fillStyle = f > 0.25 ? '#39d3ff' : '#ffb347'; c.fillRect(w - 327, 27, 294 * f, 20);
      c.fillStyle = '#cfefff'; c.font = '19px monospace'; c.fillText(`⚡ ${this.energy.amount}/${this.energy.cap} kWh`, w - 330, 72);
    }
    c.fillStyle = '#16384a'; c.fillRect(30, 98, w - 60, 2);
    const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
    const L = 30, X = 660; let y;
    if (ph === 'planta') {
      const plans = D.plans || [];
      c.fillStyle = '#5aa8ff'; c.font = 'bold 24px monospace'; c.fillText(`PROPOSTAS DE PLANTA (${plans.length}) · 3 votos adotam`, L, 136);
      y = 176;
      for (const p of plans.slice(0, 6)) {
        c.fillStyle = '#e6f0fa'; c.font = 'bold 22px monospace'; c.fillText(cut(`#${p.id} ${p.title}`, 46), L, y);
        c.fillStyle = '#ffd88a'; c.fillText('★'.repeat(Math.min(p.votes, 5)) + (p.votes ? ` ${p.votes}` : ' 0 votos'), L + 620, y);
        c.fillStyle = '#9fb0c2'; c.font = '19px monospace'; c.fillText(cut(`${p.who || '?'} · ${(p.modules || []).map(m => m.key).join(' → ')}`, 100), L, y + 26); y += 64;
      }
      if (!plans.length) { c.fillStyle = '#9fb0c2'; c.font = '22px monospace'; ['Ninguém propôs ainda.', 'Os moradores vão desenhar a arquitetura do zero:', 'módulos, ligações e a linguagem do computador.'].forEach((l, i) => c.fillText(l, L, 180 + i * 32)); }
    } else {
      const mods = D.modules || [], inst = mods.filter(m => m.status === 'instalado').length, plan = (D.plans || []).find(p => p.id === D.plan_id);
      c.fillStyle = '#5aa8ff'; c.font = 'bold 22px monospace'; c.fillText(cut(`PLANTA #${D.plan_id} ${plan ? plan.title : ''}`, 44), L, 132);
      c.fillStyle = '#10283a'; c.fillRect(L, 144, 580, 10); c.fillStyle = '#7dffb0'; c.fillRect(L, 144, 580 * inst / (mods.length || 1), 10);
      y = 184; const step = Math.min(33, (h - 280) / Math.max(1, mods.length)); c.font = `${Math.min(21, step - 6)}px monospace`;
      for (const m of mods) {
        const S = STATUS[m.status] || STATUS.aberto;
        c.fillStyle = '#e6f0fa'; c.fillText(cut(m.key, 12).padEnd(12, ' '), L, y);
        c.fillStyle = S.col; c.fillText(S.label.padEnd(11, ' '), L + 170, y);
        c.fillStyle = '#9fb0c2'; c.fillText(cut([m.tester && 't:' + m.tester, m.builder && 'c:' + m.builder, m.reviewer && m.status === 'instalado' && 'r:' + m.reviewer].filter(Boolean).join(' '), 26), L + 330, y); y += step;
      }
      c.fillStyle = '#16384a'; c.fillRect(X - 20, 116, 2, h - 220);
      c.fillStyle = '#9fe3ff'; c.font = 'bold 22px monospace'; c.fillText('PROVA DA PREFEITURA', X, 132);
      y = 170; c.font = '20px monospace';
      for (const ms of D.missions || []) { c.fillStyle = ms.done ? '#7dffb0' : '#9fb0c2'; c.fillText(cut(`${ms.done ? '✓' : '·'} ${ms.n}) ${ms.title}`, 52), X, y); y += 30; }
      const v = this.values(), st = D.state || {};
      if (v) {
        c.fillStyle = '#e6f0fa'; c.font = '20px monospace'; c.fillText(cut(`último: “${st.title || ''}” · ${st.author || ''}`, 52), X, y + 22);
        c.fillStyle = '#7dffb0'; c.font = 'bold 30px monospace'; c.fillText(`${String(v.v).padStart(3, ' ')} | ${bits8(v.v)}`, X, y + 64);
        c.fillStyle = '#9fb0c2'; c.font = '19px monospace'; c.fillText(cut('saída ' + JSON.stringify(v.out), 56), X, y + 96);
      } else if (ph === 'construcao') { c.fillStyle = '#9fb0c2'; c.font = '20px monospace'; c.fillText('A máquina liga quando todos os módulos', X, y + 24); c.fillText('estiverem instalados.', X, y + 50); }
    }
    c.fillStyle = '#16384a'; c.fillRect(30, h - 92, w - 60, 2); c.font = '18px monospace';
    (this.lines || []).slice(-2).forEach((l, i) => { c.fillStyle = l.is_agent ? '#b7ffd6' : '#ffd88a'; c.fillText(cut(`${l.who}> ${l.body}`, 110), 30, h - 60 + i * 26); });
    c.setTransform(1, 0, 0, 1, 0, 0); this.stex.needsUpdate = true;
  }
}
