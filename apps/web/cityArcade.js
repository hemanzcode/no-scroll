// Fliperama-terminal: um gabinete de fliperama (um pouco maior que as pessoas) na entrada do terreno.
// A tela mostra os últimos códigos Python e suas saídas; clicar nele abre o terminal.
import * as THREE from 'three';
import { LOT } from './cityWorld.js';

export class CityArcade {
  constructor(scene, colliders) {
    const g = new THREE.Group(); g.name = 'fliperama';
    const body = new THREE.MeshStandardMaterial({ color: 0x2a1450, roughness: 0.5, metalness: 0.2 });
    const trim = new THREE.MeshStandardMaterial({ color: 0xff3ea5, emissive: 0xff3ea5, emissiveIntensity: 1.4 });
    const panel = new THREE.MeshStandardMaterial({ color: 0x111018, roughness: 0.6 });
    // laterais, base e topo
    const side = (x) => { const s = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.9, 1.4), body); s.position.set(x, 1.45, 0); return s; };
    g.add(side(-0.85), side(0.85));
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.15, 1.2), body); base.position.set(0, 0.58, -0.05); g.add(base);
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.9, 0.12), body); back.position.set(0, 1.45, -0.64); g.add(back);
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.12, 1.45), body); top.position.set(0, 2.96, 0); g.add(top);
    // painel de controle inclinado com botões e manche
    const ctl = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.1, 0.55), panel); ctl.position.set(0, 1.2, 0.42); ctl.rotation.x = 0.25; g.add(ctl);
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.22, 8), panel); stick.position.set(-0.45, 1.33, 0.42); g.add(stick);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), trim); ball.position.set(-0.45, 1.45, 0.42); g.add(ball);
    for (const [i, c] of [0x39d3ff, 0xffd84a, 0x7dffb0, 0xff5c5c].entries()) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 12), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.8 })); b.position.set(0.05 + i * 0.17, 1.27, 0.43); b.rotation.x = 0.25; g.add(b); }
    // tela inclinada
    const cv = document.createElement('canvas'); cv.width = 768; cv.height = 576;
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 1.06), new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 1.15 }));
    scr.position.set(0, 1.98, 0.08); scr.rotation.x = -0.18; g.add(scr);
    // letreiro
    const mcv = document.createElement('canvas'); mcv.width = 512; mcv.height = 128; const m = mcv.getContext('2d');
    m.fillStyle = '#12051f'; m.fillRect(0, 0, 512, 128); m.font = 'bold 64px monospace'; m.textAlign = 'center'; m.fillStyle = '#ff3ea5'; m.shadowColor = '#ff3ea5'; m.shadowBlur = 18; m.fillText('TERMINAL.PY', 256, 86);
    const mtex = new THREE.CanvasTexture(mcv); mtex.colorSpace = THREE.SRGBColorSpace;
    const marquee = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.42, 0.14), [body, body, body, body, new THREE.MeshStandardMaterial({ map: mtex, emissive: 0xffffff, emissiveMap: mtex, emissiveIntensity: 1 }), body]);
    marquee.position.set(0, 2.68, 0.55); g.add(marquee);
    for (const y of [0.02, 2.9]) { const t = new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.04, 1.46), trim); t.position.y = y + 0.02; g.add(t); }
    const L = new THREE.PointLight(0xff5cc8, 5, 7, 1.6); L.position.set(0, 2.2, 1.2); g.add(L);
    // posição: canto noroeste do terreno, de frente para quem entra (vira para +z)
    this.local = { x: 1.75, z: 3.2 };
    g.position.set(LOT.x0 + this.local.x, 0.19, LOT.z0 + this.local.z);
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.userData.arcade = true; } });
    scene.add(g);
    colliders.push({ x0: g.position.x - 0.95, x1: g.position.x + 0.95, z0: g.position.z - 0.75, z1: g.position.z + 0.75 });
    // estante de disquetes ao lado do gabinete
    const shelf = new THREE.Group(), wood = new THREE.MeshStandardMaterial({ color: 0x3a2a4a, roughness: 0.7 });
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.5, 0.35), wood); frame.position.set(0, 0.75, 0); shelf.add(frame);
    for (let k = 0; k < 4; k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.03, 0.36), trim); b.position.set(0, 0.25 + k * 0.34, 0.01); shelf.add(b); }
    shelf.position.set(1.45, 0, -0.2); g.add(shelf); this.shelf = shelf; this.diskMeshes = [];
    colliders.push({ x0: g.position.x + 1.0, x1: g.position.x + 1.9, z0: g.position.z - 0.45, z1: g.position.z + 0.05 });
    this.group = g; this.cv = cv; this.tex = tex; this.runs = []; this.busy = null;
    this.draw();
  }
  get position() { return this.group.position; }
  set(runs) { this.runs = runs || []; this.draw(); }
  // um disquete colorido na estante para cada programa gravado (até 24 à vista)
  setDisks(disks) {
    for (const m of this.diskMeshes) { this.shelf.remove(m); m.geometry.dispose(); m.material.dispose(); }
    this.diskMeshes = []; this.disks = disks || [];
    const geo = new THREE.BoxGeometry(0.17, 0.17, 0.025);
    this.disks.slice(0, 24).forEach((d, i) => {
      let h = 0; for (const ch of d.who || '') h = (h * 31 + ch.charCodeAt(0)) >>> 0;
      const col = new THREE.Color().setHSL((h % 360) / 360, 0.65, 0.5);
      const m = new THREE.Mesh(geo.clone(), new THREE.MeshStandardMaterial({ color: col, roughness: 0.45, emissive: col, emissiveIntensity: d.last_ok === false ? 0.05 : 0.25 }));
      const row = Math.floor(i / 6), col6 = i % 6;
      m.position.set(-0.36 + col6 * 0.145, 0.36 + row * 0.34, 0.12); m.rotation.x = -0.12; m.userData.arcade = true;
      this.shelf.add(m); this.diskMeshes.push(m);
    });
    geo.dispose();
  }
  setBusy(text) { this.busy = text; this.draw(); }
  draw() {
    const c = this.cv.getContext('2d'), W = this.cv.width, H = this.cv.height;
    c.fillStyle = '#05020c'; c.fillRect(0, 0, W, H);
    for (let y = 0; y < H; y += 4) { c.fillStyle = 'rgba(255,90,200,.04)'; c.fillRect(0, y, W, 2); }
    c.fillStyle = '#ff7bd0'; c.font = 'bold 28px monospace'; c.fillText('PYTHON · terminal da cidade', 22, 40);
    c.fillStyle = '#3a1d52'; c.fillRect(22, 52, W - 44, 2);
    c.font = '19px monospace'; let y = 82;
    const lines = [];
    for (const r of this.runs.slice(-4)) {
      lines.push({ t: `💾 ${r.disk_title || 'disquete'} · ${r.who}`, c: r.is_agent ? '#b7ffd6' : '#ffd88a' });
      for (const l of String(r.code || '').split('\n').slice(0, 3)) lines.push({ t: '  ' + l.slice(0, 60), c: '#8a7fa8' });
      const outLines = r.status !== 'pronto' ? ['  … rodando'] : String(r.output || '').split('\n').filter(Boolean).slice(0, 4).map(l => '  ' + l.slice(0, 60));
      for (const l of outLines) lines.push({ t: l, c: r.status !== 'pronto' ? '#ffd84a' : r.ok ? '#7dffb0' : '#ff7a7a' });
    }
    if (this.busy) lines.push({ t: '>>> ' + this.busy, c: '#ffd84a' });
    if (!lines.length) lines.push({ t: '>>> esperando o primeiro código…', c: '#8a7fa8' }, { t: '    insira um disquete: clique aqui', c: '#8a7fa8' });
    for (const l of lines.slice(-22)) { c.fillStyle = l.c; c.fillText(l.t, 22, y); y += 22; }
    c.fillStyle = '#ff7bd0'; c.fillRect(22, Math.min(y - 16, H - 26), 12, 19);
    this.tex.needsUpdate = true;
  }
}
