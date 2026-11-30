-- NO SCROLL · esquema inicial (Supabase / PostgreSQL + pgvector)
create extension if not exists vector with schema extensions;
create extension if not exists unaccent with schema extensions;

create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete set null,
  username text unique not null,
  display_name text not null,
  avatar_url text, bio text, hue int not null default 200,
  created_at timestamptz not null default now()
);
create table if not exists public.topics (
  id text primary key, name text not null, description text, hue int not null default 200
);
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  slug text unique,
  author_id uuid not null references public.profiles(id) on delete cascade,
  topic_id text references public.topics(id),
  content_type text not null check (content_type in ('texto','imagem','video','audio')),
  title text not null check (char_length(title) between 1 and 140),
  content_text text not null default '' check (char_length(content_text) <= 5000),
  media_reference text, duration text,
  keywords text[] not null default '{}',
  visibility text not null default 'publica' check (visibility in ('publica','privada','restrita')),
  memory_state text not null default 'ATIVA' check (memory_state in ('ATIVA','ADORMECENDO','LATENTE','RECUPERADA')),
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists posts_topic_idx on public.posts(topic_id, created_at desc);
create index if not exists posts_author_idx on public.posts(author_id);

create table if not exists public.graph_edges (
  id uuid primary key default gen_random_uuid(),
  source_node_id uuid not null references public.posts(id) on delete cascade,
  target_node_id uuid not null references public.posts(id) on delete cascade,
  relationship_type text not null default 'humana',
  origin_type text not null check (origin_type in ('ia','humana','coletiva')),
  creator_id uuid references public.profiles(id) on delete set null,
  confidence real,
  base_support int not null default 0,
  status text not null default 'inferida' check (status in ('inferida','proposta','corroborada','confirmada','contestada')),
  note text not null default '' check (char_length(note) <= 200),
  scope text not null default 'publico' check (scope in ('publico','pessoal')),
  created_at timestamptz not null default now(),
  check (source_node_id <> target_node_id)
);
create index if not exists edges_source_idx on public.graph_edges(source_node_id);
create index if not exists edges_target_idx on public.graph_edges(target_node_id);

create table if not exists public.edge_reactions (
  edge_id uuid not null references public.graph_edges(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  reaction text not null check (reaction in ('aceita','rejeita','contesta')),
  created_at timestamptz not null default now(),
  primary key (edge_id, profile_id)
);
create table if not exists public.saved_posts (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (profile_id, post_id)
);
create table if not exists public.post_embeddings (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null unique references public.posts(id) on delete cascade,
  embedding extensions.vector(384),
  model_version text not null
);
create table if not exists public.exploration_sessions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  scope text not null default 'global',
  current_node_id uuid references public.posts(id) on delete set null,
  context_snapshot jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  unique (profile_id)
);

-- Quem sou eu (perfil do usuário autenticado)
create or replace function public.my_profile_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from profiles where user_id = auth.uid()
$$;

-- Cria o perfil quando alguém entra pela primeira vez
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (user_id, username, display_name, hue)
  values (new.id, 'explorador_' || substr(replace(new.id::text, '-', ''), 1, 8), 'Explorador', (random() * 360)::int)
  on conflict (user_id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- RLS: toda permissão é verificada no banco
alter table public.profiles enable row level security;
alter table public.topics enable row level security;
alter table public.posts enable row level security;
alter table public.graph_edges enable row level security;
alter table public.edge_reactions enable row level security;
alter table public.saved_posts enable row level security;
alter table public.post_embeddings enable row level security;
alter table public.exploration_sessions enable row level security;

create policy profiles_read on public.profiles for select using (true);
create policy profiles_update_own on public.profiles for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy topics_read on public.topics for select using (true);

create policy posts_read on public.posts for select
  using (deleted_at is null and (visibility = 'publica' or author_id = public.my_profile_id()));
create policy posts_insert_own on public.posts for insert to authenticated with check (author_id = public.my_profile_id());
create policy posts_update_own on public.posts for update to authenticated using (author_id = public.my_profile_id()) with check (author_id = public.my_profile_id());
create policy posts_delete_own on public.posts for delete to authenticated using (author_id = public.my_profile_id());

-- Uma conexão só aparece se as duas publicações forem visíveis para quem consulta.
-- Assim, uma publicação privada nunca vaza por uma conexão automática.
create policy edges_read on public.graph_edges for select using (
  (scope = 'publico' or creator_id = public.my_profile_id())
  and exists (select 1 from public.posts p where p.id = source_node_id)
  and exists (select 1 from public.posts p where p.id = target_node_id)
  and not exists (select 1 from public.edge_reactions r where r.edge_id = graph_edges.id and r.profile_id = public.my_profile_id() and r.reaction = 'rejeita')
);
create policy edges_insert_own on public.graph_edges for insert to authenticated with check (
  creator_id = public.my_profile_id() and origin_type = 'humana' and status = 'proposta' and base_support = 1
);
create policy edges_delete_own on public.graph_edges for delete to authenticated using (creator_id = public.my_profile_id() and origin_type = 'humana');

create policy reactions_own on public.edge_reactions for select using (profile_id = public.my_profile_id());
create policy saved_read_own on public.saved_posts for select using (profile_id = public.my_profile_id());
create policy saved_insert_own on public.saved_posts for insert to authenticated with check (profile_id = public.my_profile_id());
create policy saved_delete_own on public.saved_posts for delete to authenticated using (profile_id = public.my_profile_id());
create policy embeddings_read on public.post_embeddings for select using (exists (select 1 from public.posts p where p.id = post_id));
create policy sessions_own on public.exploration_sessions for all to authenticated using (profile_id = public.my_profile_id()) with check (profile_id = public.my_profile_id());

-- JSON no formato que o motor de grafos consome
create or replace function public.post_json(p public.posts) returns jsonb language sql stable as $$
  select jsonb_build_object('id', p.id, 'slug', p.slug, 'topic', p.topic_id, 'author_id', p.author_id, 'content_type', p.content_type,
    'title', p.title, 'content_text', p.content_text, 'keywords', to_jsonb(p.keywords), 'created_at', p.created_at,
    'memory_state', p.memory_state, 'duration', p.duration, 'visibility', p.visibility, 'media_reference', p.media_reference)
$$;
create or replace function public.edge_json(e public.graph_edges) returns jsonb language sql stable as $$
  select jsonb_build_object('id', e.id, 'source', e.source_node_id, 'target', e.target_node_id, 'relationship_type', e.relationship_type,
    'origin_type', e.origin_type, 'status', e.status, 'note', e.note, 'creator_id', e.creator_id, 'scope', e.scope)
$$;

create or replace function public.graph_edges_among(p_ids uuid[], p_scope text) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(public.edge_json(e)), '[]'::jsonb) from public.graph_edges e
  where e.source_node_id = any(p_ids) and e.target_node_id = any(p_ids) and (e.scope = 'publico' or p_scope = 'pessoal')
$$;

create or replace function public.graph_by_ids(p_ids uuid[], p_scope text) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'nodes', (select coalesce(jsonb_agg(public.post_json(p)), '[]'::jsonb) from public.posts p where p.id = any(p_ids)),
    'edges', public.graph_edges_among(p_ids, p_scope))
$$;

create or replace function public.graph_seed(p_scope text, p_per_topic int default 3) returns jsonb language plpgsql stable as $$
declare ids uuid[]; me uuid := public.my_profile_id();
begin
  if p_scope = 'pessoal' then
    select array_agg(p.id) into ids from public.posts p
    where me is not null and (p.author_id = me or exists (select 1 from public.saved_posts s where s.post_id = p.id and s.profile_id = me));
  else
    select array_agg(t.id) into ids from (
      select p.id, row_number() over (partition by p.topic_id order by p.created_at desc) rn
      from public.posts p where p.visibility = 'publica' and p.memory_state in ('ATIVA','RECUPERADA')) t
    where t.rn <= least(p_per_topic, 4);
  end if;
  return public.graph_by_ids(coalesce(ids, '{}'), p_scope);
end $$;

-- Paginação por vizinhança
create or replace function public.graph_neighborhood(p_node uuid, p_scope text, p_loaded uuid[], p_limit int default 5) returns jsonb language plpgsql stable as $$
declare cand uuid[]; pick uuid[];
begin
  select array_agg(t.id order by t.dorm, t.id) into cand from (
    select distinct p.id, (p.memory_state in ('LATENTE','ADORMECENDO'))::int as dorm
    from public.graph_edges e
    join public.posts p on p.id = case when e.source_node_id = p_node then e.target_node_id else e.source_node_id end
    where (e.source_node_id = p_node or e.target_node_id = p_node)
      and (e.scope = 'publico' or p_scope = 'pessoal') and not (p.id = any(p_loaded))) t;
  cand := coalesce(cand, '{}'); pick := cand[1:least(p_limit, 12)];
  return public.graph_by_ids(p_loaded || pick, p_scope)
    || jsonb_build_object('nodes', (select coalesce(jsonb_agg(public.post_json(p)), '[]'::jsonb) from public.posts p where p.id = any(pick)),
                          'remaining', greatest(0, coalesce(array_length(cand, 1), 0) - coalesce(array_length(pick, 1), 0)));
end $$;

create or replace function public.graph_search(p_q text) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(public.post_json(t)), '[]'::jsonb) from (
    select p.* from public.posts p left join public.topics tp on tp.id = p.topic_id left join public.profiles pr on pr.id = p.author_id
    where char_length(trim(p_q)) >= 2 and extensions.unaccent(lower(p.title || ' ' || p.content_text || ' ' || array_to_string(p.keywords, ' ') || ' ' || coalesce(tp.name, '') || ' ' || coalesce(pr.username, '')))
          like '%' || extensions.unaccent(lower(trim(p_q))) || '%'
    order by p.created_at desc limit 6) t
$$;

-- Aceitar, contestar ou rejeitar uma conexão. Cada pessoa conta uma vez:
-- popularidade não é prova, quantidade de pessoas distintas é o que sobe o nível.
create or replace function public.edge_react(p_edge uuid, p_reaction text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := my_profile_id(); a int; c int; e graph_edges; st text;
begin
  if me is null then raise exception 'É preciso estar autenticado.'; end if;
  if p_reaction not in ('aceita','rejeita','contesta') then raise exception 'Reação inválida.'; end if;
  select * into e from graph_edges where id = p_edge;
  if not found or e.scope <> 'publico' then raise exception 'Conexão não encontrada.'; end if;
  if exists (select 1 from posts p where p.id in (e.source_node_id, e.target_node_id) and (p.deleted_at is not null or (p.visibility <> 'publica' and p.author_id <> me))) then
    raise exception 'Conexão não encontrada.';
  end if;
  insert into edge_reactions (edge_id, profile_id, reaction) values (p_edge, me, p_reaction)
  on conflict (edge_id, profile_id) do update set reaction = excluded.reaction, created_at = now();
  select count(*) filter (where reaction = 'aceita'), count(*) filter (where reaction = 'contesta') into a, c from edge_reactions where edge_id = p_edge;
  a := a + e.base_support;
  st := case when c > a then 'contestada' when a >= 5 then 'confirmada' when a >= 2 then 'corroborada' when a >= 1 then 'proposta' else 'inferida' end;
  update graph_edges set status = st where id = p_edge returning * into e;
  return edge_json(e);
end $$;

-- Data API: permissões explícitas
grant usage on schema public to anon, authenticated;
grant select on public.profiles, public.topics, public.posts, public.graph_edges, public.post_embeddings to anon, authenticated;
grant select, insert, delete on public.saved_posts to authenticated;
-- A política de leitura das conexões consulta edge_reactions; visitantes precisam de SELECT (o RLS devolve zero linhas)
grant select on public.edge_reactions to anon, authenticated;
grant insert, update, delete on public.posts to authenticated;
grant insert, delete on public.graph_edges to authenticated;
grant update (display_name, username, bio, avatar_url) on public.profiles to authenticated;
grant select, insert, update, delete on public.exploration_sessions to authenticated;
grant execute on function public.my_profile_id(), public.graph_seed(text, int), public.graph_by_ids(uuid[], text), public.graph_edges_among(uuid[], text),
  public.graph_neighborhood(uuid, text, uuid[], int), public.graph_search(text), public.post_json(public.posts), public.edge_json(public.graph_edges) to anon, authenticated;
revoke execute on function public.edge_react(uuid, text) from public, anon;
grant execute on function public.edge_react(uuid, text) to authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Storage: bucket público de mídias; cada pessoa só escreve na própria pasta
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 10485760, array['image/jpeg','image/png','image/webp','image/gif','audio/mpeg','audio/mp4','audio/ogg','audio/wav','audio/webm','video/mp4','video/webm'])
on conflict (id) do nothing;
create policy media_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy media_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
