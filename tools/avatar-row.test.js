import * as THREE from 'three';
import { buildAvatar, randomAvatar, DEFAULT, PRESETS } from '../packages/avatar/avatar.js';
const r = new THREE.WebGLRenderer({ antialias: true }); r.setSize(1400, 620); r.setClearColor(0x0b0f1c); r.shadowMap.enabled = true; document.body.style.margin = 0; document.body.append(r.domElement);
const s = new THREE.Scene(); const cam = new THREE.PerspectiveCamera(30, 1400 / 620, 0.1, 100); cam.position.set(window.Z||0, 1.55, window.D||9.5); cam.lookAt(window.Z||0, window.Y||0.95, 0);
s.add(new THREE.HemisphereLight(0xcfd8ff, 0x20242f, 1.1)); const d = new THREE.DirectionalLight(0xffffff, 1.6); d.position.set(3, 5, 4); s.add(d); const rim = new THREE.DirectionalLight(0xffc477, 0.8); rim.position.set(-4, 3, -3); s.add(rim);
const list = [DEFAULT, ...PRESETS.map(p => ({ ...DEFAULT, ...p[1] })), { ...DEFAULT, hair: 'afro', facial: 'barba_cheia', glasses: 'redondo', top: 'jaqueta', weight: .8 }, { ...DEFAULT, hair: 'coque', bottom: 'vestido', bottomColor: '#c23b5a', earrings: true, curves: .7 }, randomAvatar('a'), randomAvatar('b'), randomAvatar('c'), { ...DEFAULT, hair: 'moicano', hat: 'nenhum', facial: 'cavanhaque', top: 'regata', bottom: 'bermuda', shoes: 'bota', height: 1, weight: .2 }];
list.forEach((c, i) => { const a = buildAvatar(c); a.group.position.x = (i - (list.length - 1) / 2) * 0.82; a.group.rotation.y = 0.25; a.update(0.016, i % 3 === 0 ? 1 : 0); s.add(a.group); });
r.render(s, cam); window.done = true;
