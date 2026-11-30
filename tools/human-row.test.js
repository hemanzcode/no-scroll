import * as THREE from 'three';
import { loadHuman, createAvatar } from '../packages/avatar/index.js';
import { DEFAULT, PRESETS } from '../packages/avatar/avatar.js';
const r = new THREE.WebGLRenderer({ antialias: true }); r.setSize(1400, 700); r.setClearColor(0x0b0f1c); document.body.style.margin = 0; document.body.append(r.domElement);
const s = new THREE.Scene(); const cam = new THREE.PerspectiveCamera(window.F || 26, 2, 0.1, 100); cam.position.set(window.X || 0, window.Y || 1.0, window.D || 7.5); cam.lookAt(window.X || 0, window.LY || 0.95, 0);
s.add(new THREE.HemisphereLight(0xd6dcff, 0x1a1d29, 1.1)); const d = new THREE.DirectionalLight(0xffffff, 1.8); d.position.set(2, 4, 4); s.add(d); const rim = new THREE.DirectionalLight(0xffc477, 0.9); rim.position.set(-3, 3, -3); s.add(rim);
await loadHuman();
const list = [
  { ...DEFAULT, ...PRESETS[0][1] }, { ...DEFAULT, ...PRESETS[1][1] },
  { ...DEFAULT, shape: 0, weight: 0.9, muscle: 0.3, belly: 0.6, hair: 'careca', facial: 'barba_cheia', top: 'moletom', topColor: '#3d7bd9', skin: 6 },
  { ...DEFAULT, shape: 1, weight: 0.2, height: 0.9, hair: 'afro', bottom: 'vestido', bottomColor: '#c23b5a', skin: 5, glasses: 'redondo' },
  { ...DEFAULT, shape: 0.5, muscle: 0.9, hair: 'moicano', top: 'regata', bottom: 'bermuda', shoes: 'bota', facial: 'cavanhaque', skin: 1 },
  { ...DEFAULT, shape: 1, weight: 0.6, hair: 'coque', top: 'jaqueta', topColor: '#2f8f5b', bottom: 'calca', hat: 'bone', skin: 3 },
];
list.forEach((c, i) => { const a = createAvatar(c); a.group.position.x = (i - (list.length - 1) / 2) * 0.9; a.group.rotation.y = window.RY ?? 0.3; a.update(0.016, i === 4 ? 1 : 0); a.update(0.2, i === 4 ? 1 : 0); s.add(a.group); window['a' + i] = a; });
r.render(s, cam); window.done = true;
