// Cliente real (Supabase). Mesmo contrato do mockApi: o motor de grafos não muda.
// Toda regra de visibilidade está no banco (RLS + funções), não aqui.
import { createClient } from '@supabase/supabase-js';
import { USERS, TOPICS } from '../domain/data.js';

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const timeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('tempo esgotado')), ms))]);

// Lê o que o Supabase devolveu na volta de um link de e-mail ou do Google, antes que o cliente limpe a URL.
function readAuthReturn() {
  const h = new URLSearchParams(location.hash.slice(1)), q = new URLSearchParams(location.search);
  const get = (k) => h.get(k) || q.get(k);
  return { type: get('type'), error: get('error_code') || get('error'), description: get('error_description') };
}
const accountError = (msg) => { const e = new Error(msg || 'Crie sua conta ou entre para fazer isso.'); e.needAccount = true; return e; };

// Um cliente só para todas as tentativas: vários clientes disputam a mesma sessão salva e um trava o outro.
let shared = null, authReturnFirst = null;
export async function connectSupabase(url, key, wait = 6000) {
  const authReturn = authReturnFirst ||= readAuthReturn();
  const sb = shared ||= createClient(url, key);
  let account = null;
  const ok = (r) => {
    if (!r.error) return r.data;
    const m = r.error.message || '';
    if (/Crie sua conta/.test(m) || /row-level security/i.test(m) && account && account.visitor) throw accountError(m.startsWith('Crie') ? m : null);
    throw new Error(m);
  };

  // Falha rápido quando a rede está bloqueada (ex.: prévia sem acesso externo).
  const topics = ok(await timeout(sb.from('topics').select('id,name,hue'), wait));
  if (!topics.length) throw new Error('banco sem dados');

  let session = (await timeout(sb.auth.getSession(), wait)).data.session;
  if (!session) { const r = await timeout(sb.auth.signInAnonymously(), wait); session = r.error ? null : r.data.session; }
  let me = null;
  let asked = false;
  if (session) { try { me = ok(await sb.rpc('my_profile_id')); asked = true; } catch (e) {} }
  // Sessão salva de um usuário que não existe mais (conta excluída em outra aba): volta a ser visitante.
  // Só quando o banco respondeu que não há perfil; falha de rede não derruba ninguém.
  if (session && asked && !me) {
    await sb.auth.signOut({ scope: 'local' }).catch(() => {});
    const r = await sb.auth.signInAnonymously(); session = r.error ? null : r.data.session;
    if (session) { try { me = ok(await sb.rpc('my_profile_id')); } catch (e) {} }
  }
  if (session) {
    try { account = ok(await sb.rpc('my_account')); } catch (e) { account = { visitor: !!session.user.is_anonymous, providers: [] }; }
  }
  // Troca de usuário (entrar, sair, outra aba) recarrega o app inteiro: tudo depende de quem é "me".
  const startUser = session ? session.user.id : null;
  sb.auth.onAuthStateChange((ev, s) => {
    const uid = s ? s.user.id : null;
    if ((ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') && uid !== startUser) setTimeout(() => location.reload(), 50);
  });

  for (const k of Object.keys(TOPICS)) delete TOPICS[k];
  for (const t of topics) TOPICS[t.id] = { name: t.name, hue: t.hue };
  for (const k of Object.keys(USERS)) delete USERS[k];
  const addUsers = (rows) => { for (const u of rows) USERS[u.id] = { username: u.username, display_name: u.id === me ? 'Você' : u.display_name, hue: u.hue, avatar_url: u.avatar_url || null, is_agent: !!u.is_agent }; };
  try { addUsers(ok(await timeout(sb.from('profiles').select('id,username,display_name,hue,avatar_url,is_agent').limit(500), wait))); } catch (e) { console.warn('perfis', e.message); }

  const saved = new Set(), following = new Set();
  if (me) { try { for (const r of ok(await sb.from('follows').select('followee_id').eq('follower_id', me))) following.add(r.followee_id); } catch (e) {} }
  if (me) { try { for (const r of ok(await sb.from('saved_posts').select('post_id'))) saved.add(r.post_id); } catch (e) { console.warn('salvos', e.message); } }

  // Arquivo enviado ao nosso storage, ou foto do Wikimedia Commons (o Acervo usa com crédito); outros endereços não são aceitos.
  const mediaUrl = (ref) => !ref ? null : /^https:\/\/upload\.wikimedia\.org\//.test(ref) ? ref : /^https?:/.test(ref) ? null : sb.storage.from('media').getPublicUrl(ref).data.publicUrl;
  const post = (p) => {
    const d = new Date(p.created_at);
    return { ...p, topic: TOPICS[p.topic] ? p.topic : Object.keys(TOPICS)[0], year: d.getFullYear(), date: `${MONTHS[d.getMonth()]} ${d.getFullYear()}`,
      media_url: mediaUrl(p.media_reference) };
  };
  const refreshTopics = async () => { for (const t of ok(await sb.from('topics').select('id,name,hue'))) TOPICS[t.id] = { name: t.name, hue: t.hue }; };
  const graph = async (g) => {
    if ((g.nodes || []).some(p => p.topic && !TOPICS[p.topic])) await refreshTopics();
    const nodes = (g.nodes || []).map(post);
    const missing = [...new Set(nodes.map(n => n.author_id).filter(id => !USERS[id]))];
    if (missing.length) addUsers(ok(await sb.from('profiles').select('id,username,display_name,hue,avatar_url,is_agent').in('id', missing)));
    return { nodes, edges: g.edges || [], remaining: g.remaining || 0 };
  };
  const needAuth = () => { if (!me) throw new Error('Entrada anônima indisponível. Tente recarregar.'); if (account && account.visitor) throw accountError(); };
  const home = location.origin + location.pathname;
  const clean = (e) => {
    const m = (e && e.message) || '';
    if (/already been registered|already registered|email_exists/i.test(m)) return 'Esse e-mail já tem conta. Use Entrar.';
    if (/Invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
    if (/Email not confirmed/i.test(m)) return 'Confirme seu e-mail pelo link que enviamos antes de entrar.';
    if (/rate limit|too many/i.test(m)) return 'Muitas tentativas seguidas. Espere alguns minutos e tente de novo.';
    if (/Password should be at least|weak/i.test(m)) return 'A senha precisa ter pelo menos 8 caracteres, com letras e números.';
    if (/same as the old|different from the old/i.test(m)) return 'A nova senha precisa ser diferente da atual.';
    if (/provider is not enabled|Unsupported provider/i.test(m)) return 'Entrar com Google ainda não foi ativado.';
    if (/Manual linking is disabled/i.test(m)) return 'Vincular o Google ainda não foi ativado no servidor.';
    if (/invalid.*email|Unable to validate email/i.test(m)) return 'Esse e-mail não parece válido.';
    return m || 'Não foi possível concluir. Tente de novo.';
  };
  const auth = (r) => { if (r.error) throw new Error(clean(r.error)); return r.data; };
  const accountApi = {
    info: () => account,
    authReturn,
    async refresh() { account = ok(await sb.rpc('my_account')); return account; },
    // Visitante vira conta: o e-mail é vinculado ao mesmo usuário, então nada se perde.
    async startSignup(email) {
      if (account && !account.visitor) throw new Error('Você já está em uma conta.');
      auth(await sb.auth.updateUser({ email }, { emailRedirectTo: home }));
    },
    async signIn(email, password) { auth(await sb.auth.signInWithPassword({ email, password })); },
    async google() {
      const opts = { provider: 'google', options: { redirectTo: home } };
      if (account && account.visitor) {
        const r = await sb.auth.linkIdentity(opts);
        if (!r.error) return;
        if (!/Manual linking is disabled/i.test(r.error.message)) throw new Error(clean(r.error));
      }
      auth(await sb.auth.signInWithOAuth(opts));
    },
    googleSignIn: async () => auth(await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: home } })),
    async resetPassword(email) { auth(await sb.auth.resetPasswordForEmail(email, { redirectTo: home })); },
    async setPassword(password) { auth(await sb.auth.updateUser({ password })); },
    suggestUsername: async (base) => ok(await sb.rpc('suggest_username', { p_base: base })),
    async finishOnboarding(username, displayName) {
      account = ok(await sb.rpc('finish_onboarding', { p_username: username, p_display_name: displayName }));
      if (me) USERS[me] = { ...(USERS[me] || {}), username: account.username, display_name: 'Você' };
      return account;
    },
    async signOut() { await sb.auth.signOut(); location.reload(); },
    async cityLog(hours = 72) {
      const text = ok(await sb.rpc('city_log_text', { p_hours: hours }));
      const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' })), a = document.createElement('a');
      a.href = url; a.download = 'cidade-log.txt'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
    },
    async deleteAccount() {
      if (!session) throw new Error('Sessão não encontrada.');
      const folder = session.user.id, bucket = sb.storage.from('media');
      for (let i = 0; i < 20; i++) {
        const list = ok(await bucket.list(folder, { limit: 100 }));
        if (!list.length) break;
        ok(await bucket.remove(list.map(f => folder + '/' + f.name)));
        if (list.length < 100) break;
      }
      ok(await sb.rpc('delete_my_account'));
      await sb.auth.signOut({ scope: 'local' }).catch(() => {});
      location.replace(home);
    },
  };

  return {
    live: true, canWrite: !!me, get member() { return !!me && !!account && !account.visitor; }, account: accountApi, me, users: USERS, topics: TOPICS,
    isSaved: (id) => saved.has(id),
    isFollowing: (id) => following.has(id),
    async follow(id, on) {
      needAuth();
      const info = ok(await sb.rpc('follow', { p_profile: id, p_on: on }));
      if (info.i_follow) following.add(id); else following.delete(id);
      return info;
    },
    async searchPeople(q) {
      const c = String(q || '').replace(/^@+/, '').replace(/[,()%*\\]/g, ' ').trim();
      if (c.length < 2) return [];
      return ok(await sb.from('profiles').select('id,username,display_name,avatar_url,hue,is_agent').or(`username.ilike.%${c}%,display_name.ilike.%${c}%`).not('username', 'like', 'explorador\\_%').limit(6));
    },
    npcs: null,
    async npcList() {
      // só guarda a lista quando ela veio de verdade: uma falha no começo (conexão ainda abrindo) não pode deixar a cidade sem moradores
      if (this.npcs && this.npcs.size) return this.npcs;
      try { const m = new Map((ok(await sb.rpc('npc_list')) || []).map(n => [n.id, n])); if (m.size) this.npcs = m; return m; } catch (e) { return new Map(); }
    },
    async npcFresh() { this.npcs = null; return this.npcList(); },
    terminalSay(text) { return this.npcSay(null, null, { mode: 'terminal', text }); },
    terminalHistory: async () => (me ? ok(await sb.rpc('terminal_history')) : []) || [],
    forgetMe: async () => ok(await sb.rpc('npc_forget_me')),
    npcThread: async (id) => (me ? ok(await sb.rpc('npc_thread', { p_npc: id })) : []) || [],
    cityBuilds: async () => ok(await sb.rpc('city_build_list')) || [],
    cityEnergy: async () => ok(await sb.rpc('city_energy_info')),
    runList: async () => ok(await sb.rpc('city_run_list')) || [],
    async runAdd(code, title, disk) { if (account && account.visitor) throw accountError('Crie sua conta para usar o terminal.'); return ok(await sb.rpc('city_run_add', { p_code: code || null, p_title: title || null, p_disk: disk ?? null })); },
    runBuild: async (id, pieces) => ok(await sb.rpc('city_build_from_run', { p_run: id, p_pieces: pieces })),
    diskList: async () => ok(await sb.rpc('city_disk_list')) || [],
    runClaim: async (id) => (me && !(account && account.visitor) ? ok(await sb.rpc('city_run_claim', { p_id: id ?? null })) : null),
    runResult: async (id, out, okk) => ok(await sb.rpc('city_run_result', { p_id: id, p_output: out, p_ok: okk })),
    cityScreen: async () => ok(await sb.rpc('city_screen_list')) || [],
    computerStatus: async () => ok(await sb.rpc('computer_status')),
    async programAdd(title, source) { if (account && account.visitor) throw accountError('Crie sua conta para rodar programas no computador.'); return ok(await sb.rpc('computer_program_add', { p_title: title || null, p_source: source })); },
    cityProject: async () => ok(await sb.rpc('city_project_active')),
    myCityPos: async () => (me ? ok(await sb.rpc('my_city_pos')) : null),
    saveCityPos: async (x, z, ry) => { if (me) ok(await sb.rpc('save_city_pos', { p_x: x, p_z: z, p_ry: ry })); },
    async buildAdd(title, pieces) { if (account && account.visitor) throw accountError('Crie sua conta para construir.'); return ok(await sb.rpc('city_build_add', { p_title: title, p_pieces: pieces })); },
    async buildRemove(id) { return ok(await sb.rpc('city_build_remove', { p_id: id })); },
    npcGroupThread: async (grp) => (me ? ok(await sb.rpc('npc_group_thread', { p_grp: grp })) : []) || [],
    // rolê: { grp, members, following, text } → { replies: [{ npc, name, text, action, target }] }
    npcGroupSay(body) { return this.npcSay(null, null, body); },
    async npcSay(id, text, group) {
      if (account && account.visitor) throw accountError('Crie sua conta para conversar com os moradores da cidade.');
      const { data, error } = await sb.functions.invoke('npc-chat', { body: group || { npc: id, text } });
      if (error) {
        let msg = 'Não foi possível conversar agora.', need = false;
        try { const b = await error.context.json(); msg = b.error || msg; need = !!b.needAccount; } catch (e) {}
        if (need) throw accountError(msg);
        throw new Error(msg);
      }
      return data;
    },
    followInfo: async (id) => ok(await sb.rpc('follow_info', { p_profile: id })),
    followList: async (id, kind) => ok(await sb.rpc('follow_list', { p_profile: id, p_kind: kind })) || [],
    async toggleSaved(id) {
      needAuth();
      if (saved.has(id)) { ok(await sb.from('saved_posts').delete().eq('post_id', id).eq('profile_id', me)); saved.delete(id); }
      else { ok(await sb.from('saved_posts').insert({ post_id: id, profile_id: me })); saved.add(id); }
      return saved.has(id);
    },
    async stats() {
      const g = await sb.from('posts').select('id', { count: 'exact', head: true }).eq('visibility', 'publica');
      const mine = me ? await sb.from('posts').select('id', { count: 'exact', head: true }).eq('author_id', me) : { count: 0 };
      let personal = (mine.count || 0) + saved.size;
      if (me) { try { personal = ok(await sb.rpc('my_universe_count')); } catch (e) {} }
      return { global: g.count || 0, personal, topics: Object.keys(TOPICS).length };
    },
    seed: async (scope, perTopic = 3) => graph(ok(await sb.rpc('graph_seed', { p_scope: scope, p_per_topic: perTopic }))),
    neighborhood: async (id, scope, loaded, limit = 5) => graph(ok(await sb.rpc('graph_neighborhood', { p_node: id, p_scope: scope, p_loaded: loaded, p_limit: limit }))),
    byIds: async (ids, scope) => graph(ok(await sb.rpc('graph_by_ids', { p_ids: ids, p_scope: scope }))),
    edgesAmong: async (ids, scope) => ok(await sb.rpc('graph_edges_among', { p_ids: ids, p_scope: scope })) || [],
    search: async (q) => (await graph({ nodes: ok(await sb.rpc('graph_search', { p_q: q })) })).nodes,
    advanceEdge: async (id) => { needAuth(); return ok(await sb.rpc('edge_react', { p_edge: id, p_reaction: 'aceita' })); },
    contestEdge: async (id) => { needAuth(); return ok(await sb.rpc('edge_react', { p_edge: id, p_reaction: 'contesta' })); },
    rejectEdge: async (id) => { needAuth(); ok(await sb.rpc('edge_react', { p_edge: id, p_reaction: 'rejeita' })); },
    async createEdge(source, target, note, scope) {
      needAuth();
      const r = ok(await sb.from('graph_edges').insert({ source_node_id: source, target_node_id: target, note, creator_id: me, origin_type: 'humana', relationship_type: 'humana', status: 'proposta', base_support: 1, scope: scope === 'pessoal' ? 'pessoal' : 'publico' }).select().single());
      return { id: r.id, source: r.source_node_id, target: r.target_node_id, relationship_type: r.relationship_type, origin_type: r.origin_type, status: r.status, note: r.note, creator_id: r.creator_id, scope: r.scope };
    },
    async createPost({ content_type, title, content_text, keywords, topic, visibility, file, duration }) {
      needAuth();
      const tp = ok(await sb.rpc('ensure_topic', { p_name: topic })); TOPICS[tp.id] = { name: tp.name, hue: tp.hue }; topic = tp.id;
      let media_reference = null;
      if (file) {
        const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
        media_reference = `${session.user.id}/${crypto.randomUUID()}.${ext}`;
        ok(await sb.storage.from('media').upload(media_reference, file, { contentType: file.type, cacheControl: '31536000' }));
      }
      const row = ok(await sb.from('posts').insert({ author_id: me, topic_id: topic, content_type, title, content_text, keywords, visibility, media_reference, duration: duration || null }).select().single());
      return post({ ...row, topic: row.topic_id });
    },
    myProfile: async () => { if (!me) needAuth(); const p = ok(await sb.rpc('my_profile')); if (p) USERS[p.id] = { username: p.username, display_name: 'Você', hue: p.hue }; return p; },
    async updateProfile(fields) {
      if (!me) needAuth();
      const p = ok(await sb.rpc('update_my_profile', { p: account && account.visitor ? { avatar: fields.avatar } : fields }));
      if (p) USERS[p.id] = { username: p.username, display_name: 'Você', hue: p.hue }; return p;
    },
    async uploadPhoto(blob, previousUrl) {
      needAuth();
      const path = `${session.user.id}/perfil-${Date.now()}.jpg`;
      ok(await sb.storage.from('media').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' }));
      const url = sb.storage.from('media').getPublicUrl(path).data.publicUrl;
      const p = ok(await sb.rpc('set_my_photo', { p_url: url }));
      const prefix = sb.storage.from('media').getPublicUrl('').data.publicUrl;
      if (previousUrl && previousUrl.startsWith(prefix) && previousUrl !== url) sb.storage.from('media').remove([previousUrl.slice(prefix.length)]).catch(() => {});
      return p;
    },
    async removePhoto(previousUrl) {
      needAuth(); const p = ok(await sb.rpc('set_my_photo', { p_url: null }));
      const prefix = sb.storage.from('media').getPublicUrl('').data.publicUrl;
      if (previousUrl && previousUrl.startsWith(prefix)) sb.storage.from('media').remove([previousUrl.slice(prefix.length)]).catch(() => {});
      return p;
    },
    publicProfile: async (id) => ok(await sb.rpc('public_profile', { p_id: id })),
    async cityPeople(limit = 60) {
      // os mais recentes e, sempre, os moradores de IA (que são os perfis mais antigos)
      const cols = 'id,username,display_name,hue,avatar,avatar_url,is_agent';
      const recent = ok(await sb.from('profiles').select(cols).not('username', 'like', 'explorador\\_%').order('created_at', { ascending: false }).limit(limit));
      const npcs = await this.npcList(), missing = [...npcs.keys()].filter(id => !recent.some(p => p.id === id));
      const extra = missing.length ? ok(await sb.from('profiles').select(cols).in('id', missing)) : [];
      return [...extra, ...recent];
    },
    channel: (name, opts) => sb.channel(name, opts),
    chat: me ? (() => {
      const listeners = new Set(); let ch = null;
      const ensure = () => {
        if (ch) return;
        ch = sb.channel('mensagens-' + me).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (p) => listeners.forEach(f => { try { f(p.new); } catch (e) {} })).subscribe();
      };
      const clean = (q) => String(q || '').replace(/^@+/, '').replace(/[,()%*\\]/g, ' ').trim();
      return {
        list: async () => ok(await sb.rpc('chat_list')) || [],
        messages: async (id) => ok(await sb.rpc('chat_messages', { p_conv: id })) || [],
        send: async (id, body) => ok(await sb.rpc('chat_send', { p_conv: id, p_body: body })),
        // mensagem de voz: sobe o áudio para o bucket privado e registra na conversa
        async sendAudio(id, blob, ms) {
          const uid = (await sb.auth.getSession()).data.session?.user?.id; if (!uid) throw new Error('É preciso estar autenticado.');
          const type = (blob.type || 'audio/webm').split(';')[0], ext = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/mpeg': 'mp3', 'audio/aac': 'aac' }[type] || 'webm';
          const path = `${uid}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
          const up = await sb.storage.from('voice').upload(path, blob, { contentType: type === 'audio/x-m4a' ? 'audio/mp4' : type, upsert: false });
          if (up.error) throw new Error('Não foi possível enviar o áudio. Tente de novo.');
          return ok(await sb.rpc('chat_send_audio', { p_conv: id, p_path: path, p_ms: Math.round(ms) }));
        },
        audioUrl: (() => { const cache = new Map(); return async (path) => {
          const c = cache.get(path); if (c && c.until > Date.now()) return c.url;
          const r = await sb.storage.from('voice').createSignedUrl(path, 3600); if (r.error) throw new Error('Não foi possível tocar o áudio.');
          cache.set(path, { url: r.data.signedUrl, until: Date.now() + 3300 * 1000 }); return r.data.signedUrl;
        }; })(),
        markRead: async (id) => ok(await sb.rpc('chat_mark_read', { p_conv: id })),
        startDm: async (other) => ok(await sb.rpc('chat_start_dm', { p_other: other })),
        createGroup: async (name, members) => ok(await sb.rpc('chat_create_group', { p_name: name, p_members: members })),
        addMembers: async (id, members) => ok(await sb.rpc('chat_add_members', { p_conv: id, p_members: members })),
        rename: async (id, name) => ok(await sb.rpc('chat_rename', { p_conv: id, p_name: name })),
        leave: async (id) => ok(await sb.rpc('chat_leave', { p_conv: id })),
        async searchPeople(q) { const c = clean(q); if (c.length < 2) return []; return ok(await sb.from('profiles').select('id,username,display_name,avatar_url,hue,is_agent').or(`username.ilike.%${c}%,display_name.ilike.%${c}%`).limit(12)); },
        subscribe(f) { listeners.add(f); ensure(); return () => listeners.delete(f); },
      };
    })() : null,
    // arquivos compartilhados (caixa de passagem com validade)
    files: me ? {
      list: async () => ok(await sb.rpc('files_list')) || [],
      get: async (id) => ok(await sb.rpc('files_get', { p_id: id })),
      usage: async () => ok(await sb.rpc('files_usage')),
      queue: async () => ok(await sb.rpc('files_queue_status')) || [],
      cancelQueue: async (id) => ok(await sb.rpc('files_queue_cancel', { p_id: id })),
      remove: async (id) => ok(await sb.rpc('files_remove', { p_id: id })),
      report: async (id) => ok(await sb.rpc('files_report', { p_id: id })),
      // reserva espaço, sobe e registra; se a rede estiver cheia devolve { queued, position }
      async send(file, { scope = 'pessoas', people = [], conv = null, onProgress } = {}) {
        const r = ok(await sb.rpc('files_prepare', { p_name: file.name, p_size: file.size }));
        if (r.queued) return r;
        onProgress && onProgress(0.05);
        const up = await sb.storage.from('files').upload(r.path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
        if (up.error) throw new Error(/size|large|exceed/i.test(up.error.message) ? 'O arquivo passa de 50 MB.' : 'O envio falhou. Tente de novo.');
        onProgress && onProgress(1);
        return ok(await sb.rpc('files_commit', { p_path: r.path, p_name: file.name, p_mime: file.type || '', p_scope: scope, p_people: people, p_conv: conv }));
      },
      async download(id) {
        const r = ok(await sb.rpc('files_download', { p_id: id }));
        const u = await sb.storage.from('files').createSignedUrl(r.path, 600, { download: r.name });
        if (u.error) throw new Error('Não foi possível gerar o link. Tente de novo.');
        return u.data.signedUrl;
      },
    } : null,
    async saveSession(snap) { if (me) await sb.from('exploration_sessions').upsert({ profile_id: me, scope: snap.scope, current_node_id: snap.selected, context_snapshot: snap, updated_at: new Date().toISOString() }, { onConflict: 'profile_id' }); },
    async loadSession() { if (!me) return null; const r = await sb.from('exploration_sessions').select('context_snapshot').maybeSingle(); return r.data ? r.data.context_snapshot : null; },
  };
}
