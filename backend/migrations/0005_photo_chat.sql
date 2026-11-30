-- Foto de perfil: só aceita arquivos do próprio bucket público deste projeto
create or replace function public.set_my_photo(p_url text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := my_profile_id(); u text := nullif(btrim(coalesce(p_url, '')), '');
begin
  if me is null then raise exception 'É preciso estar autenticado.'; end if;
  if u is not null and u !~ ('^https://lvnwsuwiemengtggujez\.supabase\.co/storage/v1/object/public/media/' || auth.uid()::text || '/[A-Za-z0-9._-]+$') then
    raise exception 'Endereço de foto inválido.';
  end if;
  update profiles set avatar_url = u, updated_at = now() where id = me;
  return my_profile();
end $$;
revoke execute on function public.set_my_photo(text) from public, anon;
grant execute on function public.set_my_photo(text) to authenticated;

-- public_profile passa a incluir a foto
create or replace function public.public_profile(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'bio', p.bio, 'hue', p.hue,
    'pronouns', p.pronouns, 'location', p.location, 'website', p.website, 'avatar', p.avatar, 'avatar_url', p.avatar_url, 'created_at', p.created_at,
    'gender_identity', case when p.show_gender then to_jsonb(p.gender_identity) else '[]'::jsonb end,
    'posts', (select count(*) from posts where author_id = p.id and visibility = 'publica' and deleted_at is null))
  from profiles p where p.id = p_id
$$;

-- ===== Chat privado e grupos =====
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('dm', 'grupo')),
  name text check (name is null or char_length(name) between 1 and 60),
  created_by uuid references public.profiles(id) on delete set null,
  dm_key text unique,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);
create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'membro' check (role in ('admin', 'membro')),
  joined_at timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  primary key (conversation_id, profile_id)
);
create index if not exists members_profile_idx on public.conversation_members(profile_id);
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid references public.profiles(id) on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists messages_conv_idx on public.messages(conversation_id, created_at desc);
create index if not exists messages_sender_idx on public.messages(sender_id, created_at desc);

create or replace function public.is_member(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from conversation_members where conversation_id = c and profile_id = my_profile_id())
$$;

alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
-- Só quem participa lê. Escrita apenas pelas funções abaixo.
create policy conv_read on public.conversations for select to authenticated using (public.is_member(id));
create policy members_read on public.conversation_members for select to authenticated using (public.is_member(conversation_id));
create policy messages_read on public.messages for select to authenticated using (public.is_member(conversation_id));
revoke all on public.conversations, public.conversation_members, public.messages from anon, authenticated;
grant select on public.conversations, public.conversation_members, public.messages to authenticated;

create or replace function public.chat_system(c uuid, txt text) returns void
language sql security definer set search_path = public as $$
  insert into messages (conversation_id, sender_id, body) values (c, null, left(txt, 2000));
  update conversations set last_message_at = now() where id = c;
$$;
revoke execute on function public.chat_system(uuid, text) from public, anon, authenticated;

create or replace function public.chat_start_dm(p_other uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := my_profile_id(); k text; c uuid;
begin
  if me is null then raise exception 'É preciso estar autenticado.'; end if;
  if p_other = me then raise exception 'Escolha outra pessoa para conversar.'; end if;
  if not exists (select 1 from profiles where id = p_other) then raise exception 'Pessoa não encontrada.'; end if;
  k := least(me::text, p_other::text) || ':' || greatest(me::text, p_other::text);
  select id into c from conversations where dm_key = k;
  if c is null then
    insert into conversations (kind, created_by, dm_key) values ('dm', me, k) returning id into c;
    insert into conversation_members (conversation_id, profile_id, role) values (c, me, 'admin'), (c, p_other, 'membro');
  elsif not exists (select 1 from conversation_members where conversation_id = c and profile_id = me) then
    insert into conversation_members (conversation_id, profile_id) values (c, me);
  end if;
  return c;
end $$;

create or replace function public.chat_create_group(p_name text, p_members uuid[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := my_profile_id(); n text := btrim(coalesce(p_name, '')); c uuid; cnt int;
begin
  if me is null then raise exception 'É preciso estar autenticado.'; end if;
  if char_length(n) < 1 or char_length(n) > 60 then raise exception 'Dê ao grupo um nome de até 60 caracteres.'; end if;
  insert into conversations (kind, name, created_by) values ('grupo', n, me) returning id into c;
  insert into conversation_members (conversation_id, profile_id, role) values (c, me, 'admin');
  insert into conversation_members (conversation_id, profile_id)
    select distinct c, p.id from profiles p where p.id = any(coalesce(p_members, '{}')) and p.id <> me limit 99
  on conflict do nothing;
  select count(*) into cnt from conversation_members where conversation_id = c;
  perform chat_system(c, (select display_name from profiles where id = me) || ' criou o grupo "' || n || '"');
  return c;
end $$;

create or replace function public.chat_add_members(p_conv uuid, p_members uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := my_profile_id(); names text;
begin
  if not exists (select 1 from conversation_members m join conversations c on c.id = m.conversation_id
                 where m.conversation_id = p_conv and m.profile_id = me and m.role = 'admin' and c.kind = 'grupo') then
    raise exception 'Só quem administra o grupo pode adicionar pessoas.'; end if;
  if (select count(*) from conversation_members where conversation_id = p_conv) + coalesce(array_length(p_members, 1), 0) > 100 then
    raise exception 'Um grupo pode ter até 100 pessoas.'; end if;
  with ins as (
    insert into conversation_members (conversation_id, profile_id)
    select p_conv, p.id from profiles p where p.id = any(coalesce(p_members, '{}'))
    on conflict do nothing returning profile_id)
  select string_agg(p.display_name, ', ') into names from ins join profiles p on p.id = ins.profile_id;
  if names is not null then perform chat_system(p_conv, (select display_name from profiles where id = me) || ' adicionou ' || names); end if;
end $$;

create or replace function public.chat_rename(p_conv uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := my_profile_id(); n text := btrim(coalesce(p_name, ''));
begin
  if char_length(n) < 1 or char_length(n) > 60 then raise exception 'Dê ao grupo um nome de até 60 caracteres.'; end if;
  if not exists (select 1 from conversation_members m join conversations c on c.id = m.conversation_id
                 where m.conversation_id = p_conv and m.profile_id = me and m.role = 'admin' and c.kind = 'grupo') then
    raise exception 'Só quem administra o grupo pode renomear.'; end if;
  update conversations set name = n where id = p_conv;
  perform chat_system(p_conv, (select display_name from profiles where id = me) || ' renomeou o grupo para "' || n || '"');
end $$;

create or replace function public.chat_leave(p_conv uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := my_profile_id(); k text;
begin
  select kind into k from conversations where id = p_conv;
  delete from conversation_members where conversation_id = p_conv and profile_id = me;
  if not found then raise exception 'Você não participa desta conversa.'; end if;
  if not exists (select 1 from conversation_members where conversation_id = p_conv) then delete from conversations where id = p_conv; return; end if;
  if k = 'grupo' then
    if not exists (select 1 from conversation_members where conversation_id = p_conv and role = 'admin') then
      update conversation_members set role = 'admin' where conversation_id = p_conv
        and profile_id = (select profile_id from conversation_members where conversation_id = p_conv order by joined_at limit 1);
    end if;
    perform chat_system(p_conv, (select display_name from profiles where id = me) || ' saiu do grupo');
  end if;
end $$;

create or replace function public.chat_send(p_conv uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := my_profile_id(); b text := btrim(coalesce(p_body, '')); m messages;
begin
  if me is null then raise exception 'É preciso estar autenticado.'; end if;
  if not exists (select 1 from conversation_members where conversation_id = p_conv and profile_id = me) then raise exception 'Você não participa desta conversa.'; end if;
  if char_length(b) < 1 then raise exception 'Escreva uma mensagem.'; end if;
  if char_length(b) > 2000 then raise exception 'A mensagem passa de 2000 caracteres.'; end if;
  if (select count(*) from messages where sender_id = me and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'Você está enviando mensagens rápido demais. Espere um pouco.'; end if;
  insert into messages (conversation_id, sender_id, body) values (p_conv, me, b) returning * into m;
  update conversations set last_message_at = m.created_at where id = p_conv;
  update conversation_members set last_read_at = m.created_at where conversation_id = p_conv and profile_id = me;
  return to_jsonb(m);
end $$;

create or replace function public.chat_mark_read(p_conv uuid) returns void
language sql security definer set search_path = public as $$
  update conversation_members set last_read_at = now() where conversation_id = p_conv and profile_id = my_profile_id();
$$;

create or replace function public.chat_list() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'last_message_at' desc), '[]'::jsonb) from (
    select jsonb_build_object(
      'id', c.id, 'kind', c.kind, 'name', c.name, 'last_message_at', c.last_message_at, 'my_role', me.role,
      'last', (select jsonb_build_object('body', m.body, 'sender_id', m.sender_id, 'created_at', m.created_at) from messages m where m.conversation_id = c.id order by m.created_at desc limit 1),
      'unread', (select count(*) from messages m where m.conversation_id = c.id and m.created_at > me.last_read_at and m.sender_id is distinct from me.profile_id and m.sender_id is not null),
      'member_count', (select count(*) from conversation_members where conversation_id = c.id),
      'members', (select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url, 'hue', p.hue, 'role', cm.role))
                  from (select * from conversation_members where conversation_id = c.id order by joined_at limit 30) cm join profiles p on p.id = cm.profile_id)
    ) as x
    from conversation_members me join conversations c on c.id = me.conversation_id
    where me.profile_id = my_profile_id()
  ) t
$$;

create or replace function public.chat_messages(p_conv uuid, p_before timestamptz default null, p_limit int default 60) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from conversation_members where conversation_id = p_conv and profile_id = my_profile_id()) then raise exception 'Você não participa desta conversa.'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(m) order by m.created_at), '[]'::jsonb) from (
    select * from messages where conversation_id = p_conv and (p_before is null or created_at < p_before)
    order by created_at desc limit least(greatest(p_limit, 1), 100)) m);
end $$;

revoke execute on function public.chat_start_dm(uuid), public.chat_create_group(text, uuid[]), public.chat_add_members(uuid, uuid[]), public.chat_rename(uuid, text),
  public.chat_leave(uuid), public.chat_send(uuid, text), public.chat_mark_read(uuid), public.chat_list(), public.chat_messages(uuid, timestamptz, int), public.is_member(uuid) from public, anon;
grant execute on function public.chat_start_dm(uuid), public.chat_create_group(text, uuid[]), public.chat_add_members(uuid, uuid[]), public.chat_rename(uuid, text),
  public.chat_leave(uuid), public.chat_send(uuid, text), public.chat_mark_read(uuid), public.chat_list(), public.chat_messages(uuid, timestamptz, int), public.is_member(uuid) to authenticated;

-- Mensagens novas chegam em tempo real (o Realtime respeita o RLS acima)
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages') then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;
notify pgrst, 'reload schema';
