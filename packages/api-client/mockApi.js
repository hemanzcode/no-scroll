// Cliente de API simulado. Faz o papel do backend: toda regra de visibilidade
// é aplicada aqui, nunca no renderer. Trocar por chamadas REST mantém o contrato.
import { POSTS, EDGES, SAVED, ME, USERS, TOPICS } from '../domain/data.js';

const posts = new Map(POSTS.map(p => [p.id, p]));
const edges = EDGES.map(e => ({ ...e }));
const saved = new Set(SAVED);
const rejected = new Set();
let seq = 0;
const wait = (v) => new Promise(r => setTimeout(() => r(v), 90 + Math.random() * 120));

const canSee = (p) => p && !p.deleted_at && (p.visibility === 'publica' || p.author_id === ME);
const inPersonal = (p) => p.author_id === ME || saved.has(p.id);
const edgeOk = (e, scope) => !rejected.has(e.id) && canSee(posts.get(e.source)) && canSee(posts.get(e.target)) && (e.scope !== 'pessoal' || scope === 'pessoal');
const dormant = (p) => p.memory_state === 'LATENTE' || p.memory_state === 'ADORMECENDO';
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

function edgesAmongSync(ids, scope) {
  const set = new Set(ids);
  return edges.filter(e => set.has(e.source) && set.has(e.target) && edgeOk(e, scope)).map(e => ({ ...e }));
}

export const api = {
  member: true,
  isFollowing: () => false,
  async follow() { throw new Error('Seguir fica disponível na versão conectada ao banco.'); },
  followInfo: async () => ({ followers: 0, following: 0, i_follow: false }),
  followList: async () => [],
  searchPeople: async () => [],
  npcList: async () => new Map(),
  npcThread: async () => [],
  cityBuilds: async () => [],
  runList: async () => [],
  async npcFresh() { return this.npcList(); },
  async terminalSay() { throw new Error('O assistente funciona na versão conectada ao banco.'); },
  terminalHistory: async () => [],
  forgetMe: async () => 0,
  diskList: async () => [],
  async runBuild() { throw new Error('A obra funciona na versão conectada ao banco.'); },
  async runAdd() { throw new Error('O terminal funciona na versão conectada ao banco.'); },
  runClaim: async () => null,
  runResult: async () => {},
  cityEnergy: async () => ({ amount: 300, cap: 400, regen_per_hour: 45 }),
  cityScreen: async () => [],
  cityProject: async () => null,
  myCityPos: async () => null,
  saveCityPos: async () => {},
  async buildAdd() { throw new Error('A obra coletiva funciona na versão conectada ao banco.'); },
  async buildRemove() {},
  npcGroupThread: async () => [],
  async npcGroupSay() { throw new Error('Os moradores conversam na versão conectada ao banco.'); },
  async npcSay() { throw new Error('Os moradores conversam na versão conectada ao banco.'); },
  me: ME, users: USERS, topics: TOPICS,
  isSaved: (id) => saved.has(id),
  toggleSaved(id) { saved.has(id) ? saved.delete(id) : saved.add(id); return saved.has(id); },

  stats() {
    const pub = POSTS.filter(canSee);
    return { global: pub.length, personal: pub.filter(inPersonal).length, topics: Object.keys(TOPICS).length };
  },

  seed(scope, perTopic = 3) {
    let list;
    if (scope === 'pessoal') list = POSTS.filter(p => canSee(p) && inPersonal(p));
    else {
      list = [];
      for (const t of Object.keys(TOPICS)) list.push(...POSTS.filter(p => p.topic === t && canSee(p) && !dormant(p)).slice(0, perTopic));
    }
    return wait({ nodes: list, edges: edgesAmongSync(list.map(p => p.id), scope) });
  },

  // Paginação por vizinhança: devolve até `limit` vizinhos ainda não carregados.
  neighborhood(id, scope, loaded, limit = 5) {
    const cand = [];
    for (const e of edges) {
      if (!edgeOk(e, scope)) continue;
      const other = e.source === id ? e.target : e.target === id ? e.source : null;
      if (other && !loaded.includes(other) && !cand.includes(other)) cand.push(other);
    }
    cand.sort((a, b) => dormant(posts.get(a)) - dormant(posts.get(b)));
    const pick = cand.slice(0, limit).map(i => posts.get(i));
    return wait({ nodes: pick, edges: edgesAmongSync([...loaded, ...pick.map(p => p.id)], scope), remaining: cand.length - pick.length });
  },

  byIds(ids, scope) {
    const list = ids.map(i => posts.get(i)).filter(canSee);
    return wait({ nodes: list, edges: edgesAmongSync(list.map(p => p.id), scope) });
  },
  edgesAmong: (ids, scope) => wait(edgesAmongSync(ids, scope)),

  search(q) {
    const n = norm(q.trim());
    if (!n) return wait([]);
    const hits = POSTS.filter(canSee).map(p => {
      const hay = norm([p.title, p.content_text, p.keywords.join(' '), TOPICS[p.topic].name, USERS[p.author_id].username].join(' '));
      let s = 0; for (const w of n.split(/\s+/)) if (hay.includes(w)) s++;
      return { p, s };
    }).filter(h => h.s > 0).sort((a, b) => b.s - a.s).slice(0, 6).map(h => h.p);
    return wait(hits);
  },

  myProfile() {
    let saved = {}; try { saved = JSON.parse(localStorage.getItem('noscroll.mock.profile') || '{}'); } catch (e) {}
    return wait({ id: ME, username: 'voce', display_name: 'Você', bio: '', pronouns: '', location: '', website: '', gender_identity: [], show_gender: false, avatar: {}, created_at: '2026-11-30T12:00:00Z', stats: { posts: POSTS.filter(p => p.author_id === ME).length, saved: saved.length || SAVED.length, edges: 4 }, ...saved });
  },
  async updateProfile(f) {
    if (f.username && !/^[a-z0-9._]{3,24}$/.test(f.username)) throw new Error('O @ precisa ter de 3 a 24 caracteres: letras minúsculas, números, ponto ou sublinhado.');
    try { localStorage.setItem('noscroll.mock.profile', JSON.stringify(f)); } catch (e) {}
    return api.myProfile();
  },
  async uploadPhoto(blob) { const url = URL.createObjectURL(blob); let s = {}; try { s = JSON.parse(localStorage.getItem('noscroll.mock.profile') || '{}'); } catch (e) {} s.avatar_url = url; try { localStorage.setItem('noscroll.mock.profile', JSON.stringify(s)); } catch (e) {} return api.myProfile(); },
  async removePhoto() { let s = {}; try { s = JSON.parse(localStorage.getItem('noscroll.mock.profile') || '{}'); } catch (e) {} s.avatar_url = null; try { localStorage.setItem('noscroll.mock.profile', JSON.stringify(s)); } catch (e) {} return api.myProfile(); },
  publicProfile(id) { const u = USERS[id] || USERS.voce; return wait({ id, username: u.username, display_name: u.display_name, bio: 'Perfil de demonstração', pronouns: '', gender_identity: [], posts: POSTS.filter(p => p.author_id === id).length, avatar: {} }); },
  cityPeople() { let mine = {}; try { mine = JSON.parse(localStorage.getItem('noscroll.mock.profile') || '{}').avatar || {}; } catch (e) {} return wait(Object.entries(USERS).map(([id, u]) => ({ id, username: u.username, display_name: u.display_name, avatar: id === ME ? mine : {} }))); },
  createPost() { throw new Error('Publicar fica disponível na versão conectada ao banco.'); },
  advanceEdge(id) {
    const e = edges.find(x => x.id === id); if (!e) return null;
    if (e.status === 'inferida') e.status = 'proposta';
    else if (e.status === 'proposta' || e.status === 'contestada') e.status = 'corroborada';
    return { ...e };
  },
  contestEdge(id) { const e = edges.find(x => x.id === id); if (e) e.status = 'contestada'; return e && { ...e }; },
  rejectEdge(id) { rejected.add(id); },
  createEdge(source, target, note, scope) {
    const e = { id: 'n' + (seq++), source, target, relationship_type: 'humana', origin_type: 'humana', status: 'proposta', note, creator_id: ME, scope: scope === 'pessoal' ? 'pessoal' : 'publico' };
    edges.push(e); return { ...e };
  },
};
