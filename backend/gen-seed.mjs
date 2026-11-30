import { POSTS, EDGES, USERS, TOPICS, hash } from '../packages/domain/data.js';
import { writeFileSync } from 'fs';
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const NAME = { voce: ['caio.v', 'Caio Vidal'] };
let sql = '-- NO SCROLL · dados de demonstração (gerado por backend/gen-seed.mjs)\n';
sql += 'insert into public.topics (id, name, hue) values\n' + Object.entries(TOPICS).map(([id, t]) => `(${q(id)}, ${q(t.name)}, ${t.hue})`).join(',\n') + '\non conflict (id) do nothing;\n\n';
sql += 'insert into public.profiles (username, display_name, hue, bio) values\n' + Object.entries(USERS).map(([k, u]) => { const [un, dn] = NAME[k] || [u.username, u.display_name]; return `(${q(un)}, ${q(dn)}, ${u.hue}, 'Perfil de demonstração')`; }).join(',\n') + '\non conflict (username) do nothing;\n\n';
const un = (k) => (NAME[k] || [USERS[k].username])[0];
sql += 'insert into public.posts (slug, author_id, topic_id, content_type, title, content_text, duration, keywords, visibility, memory_state, created_at)\nselect v.slug, pr.id, v.topic, v.ctype, v.title, v.body, v.duration, v.kws, v.vis, v.mem, v.created::timestamptz from (values\n' +
  POSTS.map(p => `(${q(p.id)}, ${q(un(p.author_id))}, ${q(p.topic)}, ${q(p.content_type)}, ${q(p.title)}, ${q(p.content_text)}, ${p.duration ? q(p.duration) : 'null'}, array[${p.keywords.map(q).join(',')}]::text[], ${q(p.visibility)}, ${q(p.memory_state)}, ${q(`${p.year}-${String(hash(p.id) % 12 + 1).padStart(2, '0')}-${String(hash(p.id + 'd') % 27 + 1).padStart(2, '0')}`)})`).join(',\n') +
  '\n) as v(slug, uname, topic, ctype, title, body, duration, kws, vis, mem, created)\njoin public.profiles pr on pr.username = v.uname\non conflict (slug) do nothing;\n\n';
const SUP = { inferida: 0, proposta: 1, corroborada: 2, confirmada: 5 };
const pub = EDGES.filter(e => e.scope !== 'pessoal');
sql += 'insert into public.graph_edges (source_node_id, target_node_id, relationship_type, origin_type, creator_id, base_support, status, note)\nselect s.id, t.id, v.rel, v.origin, pr.id, v.sup, v.status, v.note from (values\n' +
  pub.map(e => `(${q(e.source)}, ${q(e.target)}, ${q(e.relationship_type)}, ${q(e.origin_type)}, ${e.creator_id ? q(un(e.creator_id)) : 'null'}, ${SUP[e.status]}, ${q(e.status)}, ${q(e.note)})`).join(',\n') +
  '\n) as v(src, tgt, rel, origin, uname, sup, status, note)\njoin public.posts s on s.slug = v.src join public.posts t on t.slug = v.tgt\nleft join public.profiles pr on pr.username = v.uname\nwhere not exists (select 1 from public.graph_edges g where g.source_node_id = s.id and g.target_node_id = t.id);\n';
writeFileSync(new URL('./migrations/0002_seed.sql', import.meta.url), sql);
console.log(sql.length, 'bytes;', POSTS.length, 'posts;', pub.length, 'edges');
