// Desenho dos nós em canvas: cada nó é uma pequena janela para a publicação.
import { userOf, topicOf, hash, rng } from '../domain/data.js';

export const TYPES = {
  texto: { label: 'TEXTO', tint: '#c9d4ff' },
  imagem: { label: 'IMAGEM', tint: '#5fd4c4' },
  video: { label: 'VÍDEO', tint: '#ff7d6b' },
  audio: { label: 'ÁUDIO', tint: '#b79cff' },
};
export const SIGNAL = '#ffc477';
const INK = '#e9edf7', MUTE = '#8e98b3';
const MONO = '"IBM Plex Mono", ui-monospace, monospace', SANS = '"Instrument Sans", system-ui, sans-serif';
export const CW = 320, CH = 400;

function rr(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function wrap(c, text, maxW, maxLines) {
  const words = text.split(/\s+/), lines = []; let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (c.measureText(t).width <= maxW) cur = t; else { if (cur) lines.push(cur); cur = w; }
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines && cur) lines.push(cur);
  const used = lines.join(' ').length;
  if (used < text.length - 1 && lines.length) {
    let l = lines[lines.length - 1];
    while (l.length > 1 && c.measureText(l + '…').width > maxW) l = l.slice(0, -1);
    lines[lines.length - 1] = l.replace(/[\s,.;:]+$/, '') + '…';
  }
  return lines;
}
function spaced(c, px) { try { c.letterSpacing = px + 'px'; } catch (e) {} }

const STYLE = { ast: 'nebula', coz: 'nebula', arq: 'geo', fot: 'geo', cod: 'flow', mus: 'flow', lit: 'flow', cin: 'horizon' };

// Mídia simulada, gerada por semente. `t` anima o quadro (usado na reprodução de vídeo).
export function drawMedia(c, w, h, post, t = 0) {
  const r = rng(hash(post.id)), hue = topicOf(post).hue, style = STYLE[post.topic] || 'flow';
  c.save(); c.beginPath(); c.rect(0, 0, w, h); c.clip();
  c.fillStyle = `hsl(${hue} 40% 6%)`; c.fillRect(0, 0, w, h);
  if (style === 'nebula') {
    c.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 6; i++) {
      const x = r() * w + Math.sin(t * .7 + i) * w * .04, y = r() * h + Math.cos(t * .5 + i * 2) * h * .04, rad = (.22 + r() * .4) * w;
      const g = c.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, `hsla(${hue + r() * 70 - 35},75%,58%,.42)`); g.addColorStop(1, 'hsla(0,0%,0%,0)');
      c.fillStyle = g; c.fillRect(0, 0, w, h);
    }
    for (let i = 0; i < 110; i++) {
      const a = .25 + r() * .75, tw = .6 + .4 * Math.sin(t * 3 + i);
      c.fillStyle = `rgba(255,255,255,${a * tw})`; const s = r() < .08 ? 2.2 : 1.1;
      c.fillRect(r() * w, r() * h, s * w / 300, s * w / 300);
    }
  } else if (style === 'geo') {
    const sat = post.topic === 'fot' ? 6 : 38;
    for (let i = 0; i < 8; i++) {
      const x0 = (i / 7) * w * 1.3 - w * .2 + Math.sin(t * .6 + i) * w * .03, sk = (r() - .3) * w * .5, bw = (.08 + r() * .16) * w;
      c.fillStyle = `hsl(${hue} ${sat}% ${10 + r() * 62}%)`;
      c.beginPath(); c.moveTo(x0, 0); c.lineTo(x0 + bw, 0); c.lineTo(x0 + bw + sk, h); c.lineTo(x0 + sk, h); c.closePath(); c.fill();
    }
    if (post.topic === 'arq') {
      c.fillStyle = `hsla(${hue},60%,82%,.2)`; const s = w / 14;
      for (let y = s * .5; y < h; y += s) for (let x = s * .5; x < w; x += s) c.fillRect(x, y, s * .46, s * .46);
    }
    for (let i = 0; i < 500; i++) { c.fillStyle = `rgba(255,255,255,${r() * .09})`; c.fillRect(r() * w, r() * h, 1.2, 1.2); }
  } else if (style === 'flow') {
    for (let i = 0; i < 30; i++) {
      const y0 = r() * h, f = .5 + r() * 2, ph = r() * 6.28, amp = (.03 + r() * .1) * h;
      c.strokeStyle = `hsla(${hue + r() * 50 - 15},75%,${55 + r() * 25}%,${.25 + r() * .5})`; c.lineWidth = (.6 + r() * 1.6) * w / 300;
      c.beginPath();
      for (let x = 0; x <= w; x += w / 40) { const y = y0 + Math.sin(x / w * 6 * f + ph + t) * amp + Math.sin(x / w * 17 + t * 1.4 + i) * amp * .3; x ? c.lineTo(x, y) : c.moveTo(x, y); }
      c.stroke();
    }
    for (let i = 0; i < 5; i++) { c.strokeStyle = `hsla(${hue},60%,85%,.5)`; c.lineWidth = w / 260; c.beginPath(); c.arc(r() * w, r() * h, (.02 + r() * .06) * w, 0, 6.28); c.stroke(); }
  } else {
    const hz = h * .6, g = c.createLinearGradient(0, 0, 0, hz);
    g.addColorStop(0, `hsl(${hue + 230} 45% 9%)`); g.addColorStop(1, `hsl(${hue + r() * 30} 75% 48%)`);
    c.fillStyle = g; c.fillRect(0, 0, w, hz);
    const sx = w * (.28 + r() * .44) + Math.sin(t * .4) * w * .02, sr = w * (.1 + r() * .08);
    const sg = c.createRadialGradient(sx, hz - sr * .3, 0, sx, hz - sr * .3, sr * 2.4);
    sg.addColorStop(0, 'rgba(255,236,200,.95)'); sg.addColorStop(.4, `hsla(${hue + 20},90%,62%,.5)`); sg.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = sg; c.fillRect(0, 0, w, hz);
    c.fillStyle = `hsl(${hue + 230} 40% 5%)`; c.fillRect(0, hz, w, h - hz);
    c.strokeStyle = `hsla(${hue + 20},80%,60%,.28)`; c.lineWidth = 1;
    for (let i = -8; i <= 8; i++) { c.beginPath(); c.moveTo(w / 2 + i * w * .02, hz); c.lineTo(w / 2 + i * w * .16, h); c.stroke(); }
    for (let i = 1; i < 6; i++) { const y = hz + (h - hz) * Math.pow(((i + (t * .5 % 1)) / 6), 2); c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
    c.fillStyle = '#000'; c.fillRect(0, 0, w, h * .07); c.fillRect(0, h * .93, w, h * .07);
  }
  c.restore();
}

// Forma de onda real do áudio publicado (calculada uma vez, no navegador).
const peaks = new Map();
function resample(src, n) { const out = []; for (let i = 0; i < n; i++) { const a = Math.floor(i / n * src.length), b = Math.max(a + 1, Math.floor((i + 1) / n * src.length)); let m = 0; for (let j = a; j < b; j++) m = Math.max(m, src[j]); out.push(m); } return out; }
function loadPeaks(post) {
  if (peaks.has(post.id)) return; peaks.set(post.id, null);
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  fetch(post.media_url).then(r => r.arrayBuffer()).then(buf => new Promise((res, rej) => { const ac = new AC(); ac.decodeAudioData(buf, (d) => { ac.close(); res(d); }, rej); }))
    .then(d => {
      const ch = d.getChannelData(0), N = 200, step = Math.floor(ch.length / N) || 1, raw = [];
      for (let i = 0; i < N; i++) { let m = 0; for (let j = i * step; j < Math.min(ch.length, (i + 1) * step); j += 8) m = Math.max(m, Math.abs(ch[j])); raw.push(m); }
      const top = Math.max(...raw) || 1; peaks.set(post.id, raw.map(v => Math.max(.06, v / top)));
      thumbHooks.forEach(f => f(post.id));
    }).catch(() => {});
}
export function waveform(post, n = 44) {
  if (post.media_url && post.content_type === 'audio') { loadPeaks(post); const p = peaks.get(post.id); if (p) return resample(p, n); }
  const r = rng(hash(post.id + 'w')), out = [];
  for (let i = 0; i < n; i++) out.push(Math.max(.08, (0.25 + r() * .75) * (.45 + .55 * Math.abs(Math.sin(i / n * 3.14 * (1.5 + (hash(post.id) % 3)))))));
  return out;
}
export function drawWave(c, x, y, w, h, post, tint, progress = -1, n = 44) {
  const wv = waveform(post, n), bw = w / n;
  wv.forEach((v, i) => {
    const bh = v * h, played = progress >= 0 && i / n <= progress;
    c.fillStyle = played ? SIGNAL : tint; c.globalAlpha = progress >= 0 && !played ? .45 : .9;
    rr(c, x + i * bw + bw * .2, y + (h - bh) / 2, bw * .6, bh, bw * .3); c.fill();
  });
  c.globalAlpha = 1;
}

function icon(c, type, x, y, s, color) {
  c.save(); c.translate(x, y); c.strokeStyle = color; c.fillStyle = color; c.lineWidth = 1.6; c.lineCap = 'round';
  if (type === 'texto') { for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(0, s * (.2 + i * .3)); c.lineTo(i === 2 ? s * .6 : s, s * (.2 + i * .3)); c.stroke(); } }
  else if (type === 'imagem') { rr(c, 0, s * .1, s, s * .8, 2); c.stroke(); c.beginPath(); c.moveTo(s * .1, s * .8); c.lineTo(s * .4, s * .45); c.lineTo(s * .6, s * .65); c.lineTo(s * .75, s * .5); c.lineTo(s * .92, s * .8); c.stroke(); }
  else if (type === 'video') { c.beginPath(); c.moveTo(s * .15, s * .08); c.lineTo(s * .95, s * .5); c.lineTo(s * .15, s * .92); c.closePath(); c.fill(); }
  else { [.45, .9, .6, 1, .35].forEach((v, i) => { c.beginPath(); c.moveTo(s * (.08 + i * .21), s * (.5 - v * .45)); c.lineTo(s * (.08 + i * .21), s * (.5 + v * .45)); c.stroke(); }); }
  c.restore();
}
function pill(c, text, x, y, color, bg = 'rgba(4,6,12,.78)', right = false) {
  c.font = `500 11px ${MONO}`; spaced(c, .6);
  const w = c.measureText(text).width + 14; if (right) x -= w;
  rr(c, x, y, w, 20, 10); c.fillStyle = bg; c.fill();
  c.fillStyle = color; c.textBaseline = 'middle'; c.fillText(text, x + 7, y + 10.5); spaced(c, 0);
}

const thumbs = new Map();
export const thumbHooks = [];
// Mídia tocando agora (id -> elemento <video>/<audio>): o cartão no grafo mostra a reprodução ao vivo.
export const live = new Map();
function cover(c, el, sw, sh, x, y, w, h) { const k = Math.max(w / sw, h / sh), dw = sw * k, dh = sh * k; c.drawImage(el, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh); }
function thumb(post) {
  let t = thumbs.get(post.id);
  if (!t) {
    t = document.createElement('canvas'); t.width = 288; t.height = 210; drawMedia(t.getContext('2d'), 288, 210, post, 0); thumbs.set(post.id, t);
    if (post.media_url && post.content_type === 'imagem') { // mídia real: troca a miniatura gerada quando a imagem chega
      const img = new Image(); img.crossOrigin = 'anonymous';
      img.onload = () => { const k = Math.max(288 / img.width, 210 / img.height), w = img.width * k, h = img.height * k; t.getContext('2d').drawImage(img, (288 - w) / 2, (210 - h) / 2, w, h); thumbHooks.forEach(f => f(post.id)); };
      img.src = post.media_url;
    }
    if (post.media_url && post.content_type === 'video') { // primeiro quadro do vídeo real como miniatura
      const v = document.createElement('video'); v.crossOrigin = 'anonymous'; v.muted = true; v.playsInline = true; v.preload = 'metadata';
      v.onloadedmetadata = () => { try { v.currentTime = Math.min(1, (v.duration || 2) * 0.1); } catch (e) {} };
      v.onseeked = () => { try { cover(t.getContext('2d'), v, v.videoWidth, v.videoHeight, 0, 0, 288, 210); thumbHooks.forEach(f => f(post.id)); } catch (e) {} v.removeAttribute('src'); v.load(); };
      v.src = post.media_url;
    }
  }
  return t;
}

// st: { selected, hover, related, visited, expanded, recovered }
export function drawCard(c, post, st = {}) {
  const T = TYPES[post.content_type], user = userOf(post);
  c.clearRect(0, 0, CW, CH);
  const pad = 8;
  // corpo
  c.save();
  if (st.selected) { c.shadowColor = SIGNAL; c.shadowBlur = 16; }
  rr(c, pad, pad, CW - pad * 2, CH - pad * 2, 22);
  c.fillStyle = st.selected ? 'rgba(20,20,30,.96)' : 'rgba(9,13,24,.9)'; c.fill();
  c.restore();
  c.lineWidth = st.selected ? 4 : st.hover ? 2.5 : st.related ? 2.5 : 1.5;
  c.strokeStyle = st.selected ? SIGNAL : st.hover ? T.tint : st.related ? 'rgba(255,196,119,.75)' : st.visited ? 'rgba(142,152,179,.3)' : T.tint + '66';
  rr(c, pad, pad, CW - pad * 2, CH - pad * 2, 22); c.stroke();
  if (st.expanded) { c.lineWidth = 1; c.strokeStyle = st.selected ? SIGNAL : T.tint + '88'; rr(c, pad + 5, pad + 5, CW - pad * 2 - 10, CH - pad * 2 - 10, 18); c.stroke(); }

  // palavras-chave (topo)
  const x0 = 24, maxW = CW - 48;
  let fs = 17; c.textBaseline = 'alphabetic';
  const main = post.keywords[0].toUpperCase();
  do { c.font = `600 ${fs}px ${MONO}`; spaced(c, 1.2); fs -= 1; } while (c.measureText(main).width > maxW && fs > 11);
  c.fillStyle = T.tint; c.fillText(main, x0, 44); spaced(c, 0);
  c.font = `400 12.5px ${MONO}`; c.fillStyle = MUTE;
  wrap(c, post.keywords.slice(1).join(' · '), maxW, 2).forEach((l, i) => c.fillText(l, x0, 64 + i * 16));

  // mídia (centro)
  const mx = 16 + pad / 2, my = 104, mw = CW - 2 * mx, mh = 210;
  c.save(); rr(c, mx, my, mw, mh, 14); c.clip();
  if (post.content_type === 'texto') {
    const g = c.createLinearGradient(0, my, 0, my + mh); g.addColorStop(0, 'rgba(201,212,255,.1)'); g.addColorStop(1, 'rgba(201,212,255,.03)');
    c.fillStyle = g; c.fillRect(mx, my, mw, mh);
    c.font = `600 18px ${SANS}`; c.fillStyle = INK;
    const tl = wrap(c, post.title, mw - 28, 2); tl.forEach((l, i) => c.fillText(l, mx + 14, my + 32 + i * 22));
    c.font = `400 14px ${SANS}`; c.fillStyle = 'rgba(233,237,247,.74)';
    const top = my + 32 + tl.length * 22 + 8;
    wrap(c, post.content_text, mw - 28, Math.floor((my + mh - top - 4) / 19)).forEach((l, i) => c.fillText(l, mx + 14, top + i * 19));
  } else if (post.content_type === 'audio') {
    c.fillStyle = 'rgba(183,156,255,.07)'; c.fillRect(mx, my, mw, mh);
    const el = live.get(post.id), prog = el && el.duration ? el.currentTime / el.duration : -1;
    drawWave(c, mx + 16, my + 34, mw - 32, 104, post, T.tint, prog);
    if (el) pill(c, el.paused ? 'PAUSADO' : 'TOCANDO', mx + 8, my + 8, SIGNAL);
    c.font = `600 15px ${SANS}`; c.fillStyle = INK; wrap(c, post.title, mw - 28, 2).forEach((l, i) => c.fillText(l, mx + 14, my + 166 + i * 19));
  } else {
    const el = live.get(post.id), playing = el && el.readyState >= 2 && el.videoWidth;
    if (playing) { c.fillStyle = '#000'; c.fillRect(mx, my, mw, mh); cover(c, el, el.videoWidth, el.videoHeight, mx, my, mw, mh); }
    else c.drawImage(thumb(post), mx, my, mw, mh);
    const g = c.createLinearGradient(0, my + mh * .45, 0, my + mh); g.addColorStop(0, 'rgba(4,6,12,0)'); g.addColorStop(1, 'rgba(4,6,12,.86)');
    c.fillStyle = g; c.fillRect(mx, my, mw, mh);
    c.font = `600 15px ${SANS}`; c.fillStyle = INK; const tl = wrap(c, post.title, mw - 28, 2);
    tl.forEach((l, i) => c.fillText(l, mx + 14, my + mh - 14 - (tl.length - 1 - i) * 19));
    if (playing && el.duration) { c.fillStyle = SIGNAL; c.fillRect(mx, my + mh - 4, mw * el.currentTime / el.duration, 4); }
    if (post.content_type === 'video' && !(playing && !el.paused)) {
      c.beginPath(); c.arc(mx + mw / 2, my + mh / 2 - 14, 26, 0, 6.28); c.fillStyle = 'rgba(4,6,12,.6)'; c.fill(); c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 1.5; c.stroke();
      c.beginPath(); c.moveTo(mx + mw / 2 - 8, my + mh / 2 - 26); c.lineTo(mx + mw / 2 + 13, my + mh / 2 - 14); c.lineTo(mx + mw / 2 - 8, my + mh / 2 - 2); c.closePath(); c.fillStyle = '#fff'; c.fill();
    }
  }
  c.restore();
  if (post.duration) pill(c, post.duration, mx + mw - 8, my + 8, INK, 'rgba(4,6,12,.78)', true);
  if (st.recovered) pill(c, `RECUPERADA · ${post.year}`, mx + 8, my + 8, SIGNAL);

  // autor e tipo (base)
  const by = 352;
  c.beginPath(); c.arc(40, by, 15, 0, 6.28); c.fillStyle = `hsl(${user.hue} 45% 32%)`; c.fill();
  c.font = `600 14px ${SANS}`; c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(user.display_name[0], 40, by + 1); c.textAlign = 'left';
  c.font = `500 14px ${SANS}`; c.fillStyle = INK; c.fillText('@' + user.username + (user.is_agent ? '  · agente de IA' : ''), 64, by + 1);
  c.font = `500 10.5px ${MONO}`; spaced(c, 1); const lw = c.measureText(T.label).width;
  c.fillStyle = T.tint; c.fillText(T.label, CW - 24 - lw, by + 1); spaced(c, 0);
  icon(c, post.content_type, CW - 24 - lw - 22, by - 7, 14, T.tint);
  if (st.visited && !st.selected) { c.beginPath(); c.arc(CW - 26, 30, 4, 0, 6.28); c.fillStyle = MUTE; c.fill(); }
}

export function labelCanvas(text, hue) {
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 128; const c = cv.getContext('2d');
  c.font = `500 54px "Unbounded", ${SANS}`; spaced(c, 10); c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillStyle = `hsl(${hue} 55% 80%)`; c.fillText(text.toUpperCase(), 512, 64);
  return cv;
}
export function glowCanvas() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const c = cv.getContext('2d');
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.12, 'rgba(255,255,255,.7)'); g.addColorStop(.4, 'rgba(255,255,255,.14)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(0, 0, 128, 128); return cv;
}
