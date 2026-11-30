#!/usr/bin/env python3
"""Converte os dados CC0 do MakeHuman (via repositório MPFB2) num pacote compacto
para o three.js: malha base, alvos de forma (morphs), esqueleto game-engine e pesos.

Uso: python3 build_human.py <pasta mpfb2/src/mpfb/data> <saída sem extensão>
Gera <saída>.bin e <saída>.json. Não usa código do MPFB, só os dados (licença CC0).
"""
import gzip, json, os, struct, sys
import numpy as np

DATA, OUT = sys.argv[1], sys.argv[2]
S = 0.1  # decímetros -> metros

# ---------- malha base ----------
V, VT, faces = [], [], []  # faces: (group, [(vi, ti), ...])
cur = None
for line in open(os.path.join(DATA, '3dobjs/base.obj')):
    if line.startswith('v '): V.append([float(x) for x in line.split()[1:4]])
    elif line.startswith('vt '): VT.append([float(x) for x in line.split()[1:3]])
    elif line.startswith('g '): cur = line.split(None, 1)[1].strip()
    elif line.startswith('f '):
        idx = []
        for t in line.split()[1:]:
            p = t.split('/'); idx.append((int(p[0]) - 1, int(p[1]) - 1 if len(p) > 1 and p[1] else 0))
        faces.append((cur, idx))
V = np.array(V, dtype=np.float64); VT = np.array(VT, dtype=np.float64); NV = len(V)

group_verts = {}
for g, idx in faces:
    group_verts.setdefault(g, set()).update(i for i, _ in idx)

def target(rel, w=1.0):
    d = np.zeros((NV, 3))
    path = os.path.join(DATA, 'targets', rel + '.target.gz')
    with gzip.open(path, 'rt') as f:
        for line in f:
            p = line.split()
            if len(p) == 4 and not line.startswith('#'):
                d[int(p[0])] += [float(p[1]), float(p[2]), float(p[3])]
    return d * w

ETH = ['african', 'asian', 'caucasian']
def macro(g, m='averagemuscle', w='averageweight'):
    d = target(f'macrodetails/universal-{g}-young-{m}-{w}')
    for e in ETH: d += target(f'macrodetails/{e}-{g}-young', 1 / 3)
    return d

baseA = macro('male')
baseB = macro('female')
P0 = V + baseA  # forma base: corpo A, jovem, médio

morphs = [('corpoB', baseB - baseA)]
for key, g in (('A', 'male'), ('B', 'female')):
    avg = target(f'macrodetails/universal-{g}-young-averagemuscle-averageweight')
    morphs += [
        (f'peso+{key}', target(f'macrodetails/universal-{g}-young-averagemuscle-maxweight') - avg),
        (f'peso-{key}', target(f'macrodetails/universal-{g}-young-averagemuscle-minweight') - avg),
        (f'musculo+{key}', target(f'macrodetails/universal-{g}-young-maxmuscle-averageweight') - avg),
        (f'musculo-{key}', target(f'macrodetails/universal-{g}-young-minmuscle-averageweight') - avg),
        (f'altura+{key}', target(f'macrodetails/height/{g}-young-averagemuscle-averageweight-maxheight')),
        (f'altura-{key}', target(f'macrodetails/height/{g}-young-averagemuscle-averageweight-minheight')),
        (f'proporcao{key}', target(f'macrodetails/proportions/{g}-young-averagemuscle-averageweight-idealproportions')),
    ]
morphs += [
    ('busto+B', target('breast/female-young-averagemuscle-averageweight-maxcup-averagefirmness')),
    ('busto-B', target('breast/female-young-averagemuscle-averageweight-mincup-averagefirmness')),
    ('quadril+', target('hip/hip-scale-horiz-incr')), ('quadril-', target('hip/hip-scale-horiz-decr')),
    ('ombros+', target('torso/measure-shoulder-dist-incr')), ('ombros-', target('torso/measure-shoulder-dist-decr')),
    ('cintura+', target('torso/measure-waist-circ-incr')), ('cintura-', target('torso/measure-waist-circ-decr')),
    ('barriga+', target('stomach/stomach-pregnant-incr')),
    ('cabeca+', target('head/head-scale-horiz-incr') + target('head/head-scale-vert-incr') + target('head/head-scale-depth-incr')),
    ('cabeca-', target('head/head-scale-horiz-decr') + target('head/head-scale-vert-decr') + target('head/head-scale-depth-decr')),
    ('rosto-redondo', target('head/head-round')), ('rosto-quadrado', target('head/head-square')), ('rosto-oval', target('head/head-oval')),
]

# ---------- partes exportadas ----------
PARTS = [('body', ['body']), ('tights', ['helper-tights']), ('skirt', ['helper-skirt']), ('hair', ['helper-hair']),
         ('eyes', ['helper-l-eye', 'helper-r-eye']), ('lashes', ['helper-l-eyelashes-1', 'helper-r-eyelashes-1', 'helper-l-eyelashes-2', 'helper-r-eyelashes-2'])]
out_obj, out_uv, out_idx, part_ranges = [], [], [], {}
for name, groups in PARTS:
    remap, start = {}, len(out_idx)
    for g, idx in faces:
        if g not in groups: continue
        ids = []
        for vi, ti in idx:
            k = (vi, ti)
            if k not in remap:
                remap[k] = len(out_obj); out_obj.append(vi); out_uv.append(VT[ti] if ti < len(VT) else (0, 0))
            ids.append(remap[k])
        out_idx += [ids[0], ids[1], ids[2]] + ([ids[0], ids[2], ids[3]] if len(ids) == 4 else [])
    part_ranges[name] = [start, len(out_idx) - start]
out_obj = np.array(out_obj); NO = len(out_obj)
assert NO < 65536, NO

pos = (P0[out_obj] * S).astype(np.float32)
uv = np.array(out_uv, dtype=np.float32)

# ---------- pesos (4 ossos por vértice) ----------
rig = json.load(open(os.path.join(DATA, 'rigs/standard/rig.game_engine.json')))
wts = json.load(open(os.path.join(DATA, 'rigs/standard/weights.game_engine.json')))['weights']
bones = list(rig.keys())
# ordem: pais antes dos filhos
ordered, seen = [], set()
def visit(b):
    if b in seen: return
    p = rig[b].get('parent')
    if p: visit(p)
    seen.add(b); ordered.append(b)
for b in bones: visit(b)
bi = {b: i for i, b in enumerate(ordered)}
per = [[] for _ in range(NV)]
for b, lst in wts.items():
    for v, w in lst: per[v].append((w, bi[b]))
skin_i = np.zeros((NO, 4), np.uint8); skin_w = np.zeros((NO, 4), np.uint8)
for o, v in enumerate(out_obj):
    top = sorted(per[v], reverse=True)[:4]
    if not top: top = [(1.0, bi['head'])]
    tot = sum(w for w, _ in top) or 1
    ws = [round(w / tot * 255) for w, _ in top]; ws[0] += 255 - sum(ws)
    for k, (w, b) in enumerate(top): skin_i[o, k] = b; skin_w[o, k] = ws[k]

# ---------- ossos: posição de cabeça (centro do cubo de junta) por forma ----------
def joint_center(spec, shape):
    if spec['strategy'] == 'CUBE': ids = sorted(group_verts[spec['cube_name']])
    else: ids = spec['vertex_indices']
    return shape[ids].mean(0)
bone_meta = []
for b in ordered:
    spec = rig[b]
    head = joint_center(spec['head'], P0) * S; tail = joint_center(spec['tail'], P0) * S
    dh = []
    for n, d in morphs: dh.append(((joint_center(spec['head'], P0 + d) * S) - head).round(5).tolist())
    bone_meta.append({'name': b, 'parent': bi[spec['parent']] if spec.get('parent') else -1,
                      'head': head.round(5).tolist(), 'tail': tail.round(5).tolist(), 'dhead': dh})

# ---------- escreve binário ----------
blobs, meta = [], {'verts': NO, 'parts': part_ranges, 'morphs': [], 'bones': bone_meta, 'license': 'MakeHuman/MPFB assets, CC0 1.0'}
off = 0
def add(name, arr):
    global off
    b = arr.tobytes(); pad = (-len(b)) % 4
    blobs.append(b + b'\0' * pad); meta[name] = [off, arr.size]; off += len(b) + pad
add('position', pos); add('uv', uv); add('index', np.array(out_idx, np.uint16)); add('skinIndex', skin_i); add('skinWeight', skin_w)
add('objIndex', out_obj.astype(np.uint16))
# máscaras de região (lábios, pálpebras, unhas) -> textura RGB 1024 e valor de lábio por vértice
from PIL import Image
def mask(n): return Image.open(os.path.join(DATA, 'textures', n)).convert('L').resize((1024, 1024), Image.LANCZOS)
nails = Image.fromarray(np.maximum(np.array(mask('mpfb_fingernails.jpg')), np.array(mask('mpfb_toenails.jpg'))))
Image.merge('RGB', (mask('mpfb_lips.jpg'), mask('mpfb_eyelids.jpg'), nails)).save(OUT + '-regioes.png', optimize=True)
lips_img = np.array(mask('mpfb_lips.jpg'))
lips_v = np.array([lips_img[min(1023, int((1 - v) * 1023)), min(1023, int(u * 1023))] for u, v in uv], np.uint8)
add('lips', lips_v)
for n, d in morphs:
    dd = (d[out_obj] * S).astype(np.float32); m = float(np.abs(dd).max()) or 1e-6
    q = np.round(dd / m * 32767).astype(np.int16)
    meta['morphs'].append({'name': n, 'scale': m / 32767, 'offset': off}); add('m_' + n, q)
open(OUT + '.bin', 'wb').write(b''.join(blobs))
json.dump(meta, open(OUT + '.json', 'w'), separators=(',', ':'))
print('vértices', NO, 'morphs', len(morphs), 'ossos', len(ordered), 'bytes', off)
