-- Arquivos compartilhados ("caixa de passagem"): de todos para todos, com link que expira.
-- Regras: até 50 MB por arquivo, 3 arquivos ativos por pessoa, 500 MB para a rede toda, 48 h de validade,
-- até 10 downloads por arquivo e uma cota mensal de downloads. Quem recebe vê o tempo correndo;
-- se ninguém baixar, o arquivo some e quem enviou manda de novo. Rede cheia: o envio entra na fila.

insert into storage.buckets (id, name, public, file_size_limit)
values ('files', 'files', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

create table if not exists public.shared_files (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  path text not null unique,
  name text not null check (char_length(name) between 1 and 200),
  size bigint not null check (size > 0 and size <= 52428800),
  mime text,
  scope text not null default 'pessoas' check (scope in ('pessoas', 'rede')),
  conversation_id uuid references public.conversations(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '48 hours',
  max_downloads int not null default 10,
  downloads int not null default 0,
  status text not null default 'ativo' check (status in ('ativo', 'baixado', 'expirado', 'removido')),
  purged_at timestamptz,
  reports int not null default 0
);
create index if not exists shared_files_owner_idx on public.shared_files(owner_id, created_at desc);
create index if not exists shared_files_active_idx on public.shared_files(status, expires_at);
create table if not exists public.shared_file_recipients (
  file_id uuid not null references public.shared_files(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  downloaded_at timestamptz,
  primary key (file_id, profile_id)
);
create index if not exists file_recipients_profile_idx on public.shared_file_recipients(profile_id);
create table if not exists public.file_slots (  -- vaga reservada para um envio (vale 15 minutos)
  path text primary key,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  size bigint not null,
  created_at timestamptz not null default now()
);
create table if not exists public.file_queue (    -- fila quando a rede está cheia
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null, size bigint not null,
  created_at timestamptz not null default now(),
  status text not null default 'esperando' check (status in ('esperando', 'liberado', 'cancelado'))
);
create table if not exists public.file_downloads (
  file_id uuid references public.shared_files(id) on delete set null,
  profile_id uuid references public.profiles(id) on delete set null,
  bytes bigint not null, at timestamptz not null default now()
);
create table if not exists public.file_reports (
  file_id uuid references public.shared_files(id) on delete cascade,
  profile_id uuid references public.profiles(id) on delete cascade,
  at timestamptz not null default now(), primary key (file_id, profile_id)
);
alter table public.shared_files enable row level security;
alter table public.shared_file_recipients enable row level security;
alter table public.file_slots enable row level security;
alter table public.file_queue enable row level security;
alter table public.file_downloads enable row level security;
alter table public.file_reports enable row level security;
revoke all on public.shared_files, public.shared_file_recipients, public.file_slots, public.file_queue, public.file_downloads, public.file_reports from anon, authenticated;

alter table public.messages add column if not exists file_id uuid references public.shared_files(id) on delete set null;

-- limites da rede
create or replace function public.files_limits() returns jsonb language sql immutable as $$
  select jsonb_build_object('max_file', 52428800, 'per_user', 3, 'pool', 524288000, 'hours', 48, 'downloads', 10, 'month_bytes', 4294967296)
$$;
create or replace function public.files_pool_used() returns bigint language sql stable security definer set search_path = public as $$
  select coalesce((select sum(size) from shared_files where purged_at is null), 0)
       + coalesce((select sum(size) from file_slots where created_at > now() - interval '15 minutes'), 0)
$$;

-- quem pode ver um arquivo
create or replace function public.file_visible(f public.shared_files) returns boolean language sql stable security definer set search_path = public as $$
  select f.owner_id = my_profile_id()
      or f.scope = 'rede' and not is_visitor()
      or exists (select 1 from shared_file_recipients r where r.file_id = f.id and r.profile_id = my_profile_id())
$$;

-- armazenamento: só sobe para uma vaga reservada; só lê quem pode ver e enquanto o arquivo vale
drop policy if exists files_insert_slot on storage.objects;
create policy files_insert_slot on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and (storage.foldername(name))[1] = auth.uid()::text and not public.is_visitor()
    and exists (select 1 from public.file_slots s where s.path = storage.objects.name and s.owner_id = public.my_profile_id() and s.created_at > now() - interval '15 minutes'));
drop policy if exists files_read_allowed on storage.objects;
create policy files_read_allowed on storage.objects for select to authenticated
  using (bucket_id = 'files' and exists (select 1 from public.shared_files f where f.path = storage.objects.name and f.purged_at is null
    and f.status in ('ativo', 'baixado') and f.expires_at > now() and f.downloads <= f.max_downloads and public.file_visible(f)));

-- 1) reservar espaço: devolve o caminho para subir, ou a posição na fila
create or replace function public.files_prepare(p_name text, p_size bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := my_profile_id(); L jsonb := files_limits(); p text; pos int; q uuid; ext text;
begin
  perform require_account();
  if p_size is null or p_size <= 0 then raise exception 'Arquivo vazio.'; end if;
  if p_size > (L->>'max_file')::bigint then raise exception 'O arquivo passa de 50 MB, o limite por arquivo.'; end if;
  if (select count(*) from shared_files where owner_id = me and purged_at is null and status = 'ativo' and expires_at > now()) >= (L->>'per_user')::int then
    raise exception 'Você já tem 3 arquivos ativos. Espere um expirar ou ser baixado.'; end if;
  if (select count(*) from file_slots where owner_id = me and created_at > now() - interval '1 hour') >= 20 then raise exception 'Muitos envios em pouco tempo. Espere um pouco.'; end if;
  -- quem está na frente da fila tem prioridade
  if files_pool_used() + p_size > (L->>'pool')::bigint then
    select id into q from file_queue where owner_id = me and status = 'esperando' and name = left(p_name, 200) limit 1;
    if q is null then insert into file_queue (owner_id, name, size) values (me, left(coalesce(nullif(btrim(p_name), ''), 'arquivo'), 200), p_size) returning id into q; end if;
    select count(*) into pos from file_queue where status = 'esperando' and created_at <= (select created_at from file_queue where id = q);
    return jsonb_build_object('queued', true, 'position', pos, 'queue_id', q);
  end if;
  update file_queue set status = 'liberado' where owner_id = me and status = 'esperando' and name = left(p_name, 200);
  ext := lower(coalesce(substring(p_name from '\.([A-Za-z0-9]{1,8})$'), 'bin'));
  p := auth.uid()::text || '/' || replace(gen_random_uuid()::text, '-', '') || '.' || ext;
  insert into file_slots (path, owner_id, size) values (p, me, p_size);
  return jsonb_build_object('path', p);
end $$;

-- 2) depois de subir: registra o arquivo e para quem vai (pessoas, uma conversa ou a rede toda)
create or replace function public.files_commit(p_path text, p_name text, p_mime text, p_scope text, p_people uuid[], p_conv uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := my_profile_id(); s file_slots; o record; f shared_files; n text := left(coalesce(nullif(btrim(p_name), ''), 'arquivo'), 200);
begin
  perform require_account();
  select * into s from file_slots where path = p_path and owner_id = me;
  if s.path is null then raise exception 'Envio não encontrado. Tente de novo.'; end if;
  select (metadata->>'size')::bigint as size, metadata->>'mimetype' as mime into o from storage.objects where bucket_id = 'files' and name = p_path;
  if o.size is null then raise exception 'O arquivo não chegou. Tente de novo.'; end if;
  if p_scope not in ('pessoas', 'rede') then raise exception 'Escolha para quem enviar.'; end if;
  if p_conv is not null and not exists (select 1 from conversation_members where conversation_id = p_conv and profile_id = me) then raise exception 'Você não participa desta conversa.'; end if;
  if p_scope = 'pessoas' and p_conv is null and coalesce(array_length(p_people, 1), 0) = 0 then raise exception 'Escolha pelo menos uma pessoa, ou abra o arquivo para a rede.'; end if;
  insert into shared_files (owner_id, path, name, size, mime, scope, conversation_id)
  values (me, p_path, n, o.size, left(coalesce(o.mime, p_mime, ''), 120), p_scope, p_conv) returning * into f;
  delete from file_slots where path = p_path;
  insert into shared_file_recipients (file_id, profile_id)
    select f.id, x from (
      select unnest(coalesce(p_people, '{}')) as x
      union select profile_id from conversation_members where conversation_id = p_conv
    ) t where x is not null and x <> me and exists (select 1 from profiles where id = x)
    limit 100
  on conflict do nothing;
  if p_conv is not null then
    insert into messages (conversation_id, sender_id, body, file_id) values (p_conv, me, '📎 ' || n, f.id);
    update conversations set last_message_at = now() where id = p_conv;
  end if;
  return to_jsonb(f);
end $$;

-- lista: o que mandei e o que recebi (ou foi aberto para a rede), ainda valendo
create or replace function public.files_list() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'created_at' desc), '[]'::jsonb) from (
    select jsonb_build_object('id', f.id, 'name', f.name, 'size', f.size, 'mime', f.mime, 'scope', f.scope, 'created_at', f.created_at, 'expires_at', f.expires_at,
      'downloads', f.downloads, 'max_downloads', f.max_downloads, 'status', f.status, 'mine', f.owner_id = my_profile_id(),
      'owner', (select jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url, 'hue', p.hue) from profiles p where p.id = f.owner_id),
      'downloaded', (select r.downloaded_at from shared_file_recipients r where r.file_id = f.id and r.profile_id = my_profile_id()),
      'recipients', case when f.owner_id = my_profile_id() then (select count(*) from shared_file_recipients r where r.file_id = f.id) end,
      'pending', case when f.owner_id = my_profile_id() then (select count(*) from shared_file_recipients r where r.file_id = f.id and r.downloaded_at is null) end) as x
    from shared_files f
    where f.purged_at is null and f.status in ('ativo', 'baixado') and f.expires_at > now() and file_visible(f)
    limit 200
  ) t
$$;
create or replace function public.files_get(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select x from jsonb_array_elements(files_list()) x where x->>'id' = p_id::text
$$;

-- baixar: confere validade e limites, conta o download e devolve o caminho para o link temporário
create or replace function public.files_download(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := my_profile_id(); f shared_files; L jsonb := files_limits(); used bigint;
begin
  perform require_account();
  select * into f from shared_files where id = p_id for update;
  if f.id is null or f.purged_at is not null or f.expires_at <= now() or f.status not in ('ativo', 'baixado') then raise exception 'Este arquivo expirou. Peça para quem enviou mandar de novo.'; end if;
  if not file_visible(f) then raise exception 'Este arquivo não foi enviado para você.'; end if;
  if f.owner_id <> me then
    if f.downloads >= f.max_downloads then raise exception 'Este arquivo já chegou ao limite de downloads.'; end if;
    select coalesce(sum(bytes), 0) into used from file_downloads where at >= date_trunc('month', now());
    if used + f.size > (L->>'month_bytes')::bigint then raise exception 'A cota de downloads da rede acabou este mês. Volta no dia 1º.'; end if;
    if (select count(*) from file_downloads where profile_id = me and at > now() - interval '1 hour') >= 30 then raise exception 'Muitos downloads em pouco tempo. Espere um pouco.'; end if;
    update shared_files set downloads = downloads + 1 where id = f.id;
    insert into file_downloads (file_id, profile_id, bytes) values (f.id, me, f.size);
    update shared_file_recipients set downloaded_at = coalesce(downloaded_at, now()) where file_id = f.id and profile_id = me;
    -- todos que receberam já baixaram: o arquivo sai da rede em 1 hora (dá tempo de terminar o download)
    if f.scope = 'pessoas' and not exists (select 1 from shared_file_recipients where file_id = f.id and downloaded_at is null) then
      update shared_files set status = 'baixado', expires_at = least(expires_at, now() + interval '1 hour') where id = f.id;
    end if;
  end if;
  return jsonb_build_object('path', f.path, 'name', f.name);
end $$;

create or replace function public.files_remove(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_account();
  update shared_files set status = 'removido', expires_at = now() where id = p_id and (owner_id = my_profile_id() or i_am_admin());
  if not found then raise exception 'Só quem enviou pode apagar este arquivo.'; end if;
end $$;
create or replace function public.files_report(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare f shared_files;
begin
  perform require_account();
  select * into f from shared_files where id = p_id; if f.id is null or not file_visible(f) then raise exception 'Arquivo não encontrado.'; end if;
  insert into file_reports (file_id, profile_id) values (p_id, my_profile_id()) on conflict do nothing;
  if found then update shared_files set reports = reports + 1 where id = p_id; end if;
  -- 3 denúncias tiram o arquivo do ar até um administrador olhar
  update shared_files set status = 'removido', expires_at = now() where id = p_id and reports >= 3;
end $$;
create or replace function public.files_queue_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'size', q.size, 'status', q.status,
    'position', (select count(*) from file_queue q2 where q2.status = 'esperando' and q2.created_at <= q.created_at),
    'fits', files_pool_used() + q.size <= (files_limits()->>'pool')::bigint)), '[]'::jsonb)
  from file_queue q where q.owner_id = my_profile_id() and (q.status = 'esperando' or q.status = 'liberado' and q.created_at > now() - interval '1 day')
$$;
create or replace function public.files_queue_cancel(p_id uuid) returns void
language sql security definer set search_path = public as $$
  update file_queue set status = 'cancelado' where id = p_id and owner_id = my_profile_id();
$$;
create or replace function public.files_usage() returns jsonb
language sql stable security definer set search_path = public as $$
  select files_limits() || jsonb_build_object('pool_used', files_pool_used(),
    'month_used', (select coalesce(sum(bytes), 0) from file_downloads where at >= date_trunc('month', now())),
    'mine_active', (select count(*) from shared_files where owner_id = my_profile_id() and purged_at is null and status = 'ativo' and expires_at > now()),
    'queue', (select count(*) from file_queue where status = 'esperando'))
$$;

-- faxina (chamada pela função files-cleanup, que apaga do armazenamento pela API)
create or replace function public.files_due_purge() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  update shared_files set status = 'expirado' where status = 'ativo' and expires_at <= now();
  delete from file_slots where created_at < now() - interval '1 hour';
  update file_queue set status = 'cancelado' where status = 'esperando' and created_at < now() - interval '3 days';
  return (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'path', path)), '[]'::jsonb) from (
    select id, path from shared_files where purged_at is null and expires_at <= now() limit 200) t);
end $$;
create or replace function public.files_mark_purged(p_ids uuid[]) returns void
language sql security definer set search_path = public as $$
  update shared_files set purged_at = now() where id = any(p_ids);
$$;

revoke execute on function public.files_due_purge(), public.files_mark_purged(uuid[]), public.files_pool_used() from public, anon, authenticated;
revoke execute on function public.file_visible(public.shared_files) from public, anon;
grant execute on function public.file_visible(public.shared_files) to authenticated;
grant execute on function public.files_due_purge(), public.files_mark_purged(uuid[]) to service_role;
revoke execute on function public.files_prepare(text, bigint), public.files_commit(text, text, text, text, uuid[], uuid), public.files_list(), public.files_get(uuid),
  public.files_download(uuid), public.files_remove(uuid), public.files_report(uuid), public.files_queue_status(), public.files_queue_cancel(uuid), public.files_usage() from public, anon;
grant execute on function public.files_prepare(text, bigint), public.files_commit(text, text, text, text, uuid[], uuid), public.files_list(), public.files_get(uuid),
  public.files_download(uuid), public.files_remove(uuid), public.files_report(uuid), public.files_queue_status(), public.files_queue_cancel(uuid), public.files_usage() to authenticated;

-- faxina a cada 15 minutos
select cron.unschedule('arquivos-faxina') where exists (select 1 from cron.job where jobname = 'arquivos-faxina');
select cron.schedule('arquivos-faxina', '7,22,37,52 * * * *', $c$
  select net.http_post(url := 'https://lvnwsuwiemengtggujez.supabase.co/functions/v1/files-cleanup', body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', 'sb_publishable_B_AdKhDbTuq0FC9os9Aevw_sPxXXdqv'), timeout_milliseconds := 60000)
$c$);
notify pgrst, 'reload schema';
