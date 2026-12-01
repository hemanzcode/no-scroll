-- Contas de verdade: visitante anônimo só explora; termos aceitos; excluir conta; limpeza de visitantes.

-- Visitante = sessão anônima do Supabase (sem e-mail confirmado nem Google vinculado).
-- Lê direto de auth.users para não depender de um token antigo depois do cadastro.
create or replace function public.is_visitor() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select u.is_anonymous from auth.users u where u.id = auth.uid()), true)
$$;

create or replace function public.require_account() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if public.is_visitor() then raise exception 'Crie sua conta ou entre para fazer isso.' using errcode = 'P0001'; end if;
end $$;
grant execute on function public.is_visitor(), public.require_account() to authenticated;

-- Funções que gravam algo passam a exigir conta. update_my_profile fica de fora:
-- o visitante pode guardar só o avatar (regra logo abaixo).
do $$
declare f regprocedure; def text;
begin
  foreach f in array array[
    'public.ensure_topic(text)', 'public.edge_react(uuid,text)', 'public.set_my_photo(text)',
    'public.chat_start_dm(uuid)', 'public.chat_create_group(text,uuid[])', 'public.chat_add_members(uuid,uuid[])',
    'public.chat_rename(uuid,text)', 'public.chat_send(uuid,text)'
  ]::regprocedure[] loop
    def := pg_get_functiondef(f);
    if position('require_account' in def) = 0 then
      execute regexp_replace(def, '\mbegin\M', 'begin perform public.require_account();', 'i');
    end if;
  end loop;
end $$;

-- Visitante só pode salvar o avatar; nome, @ e demais dados exigem conta.
do $$
declare def text := pg_get_functiondef('public.update_my_profile(jsonb)'::regprocedure);
begin
  if position('is_visitor' in def) = 0 then
    execute regexp_replace(def, '\mbegin\M',
      'begin if public.is_visitor() and (p - ''avatar'') <> ''{}''::jsonb then raise exception ''Crie sua conta para editar nome, @ e dados do perfil.''; end if;', 'i');
  end if;
end $$;

-- Escrita direta nas tabelas também exige conta (políticas restritivas somam às existentes).
drop policy if exists posts_need_account on public.posts;
create policy posts_need_account on public.posts as restrictive for insert to authenticated with check (not public.is_visitor());
drop policy if exists edges_need_account on public.graph_edges;
create policy edges_need_account on public.graph_edges as restrictive for insert to authenticated with check (not public.is_visitor());
drop policy if exists saved_need_account on public.saved_posts;
create policy saved_need_account on public.saved_posts as restrictive for insert to authenticated with check (not public.is_visitor());
drop policy if exists profiles_update_need_account on public.profiles;
create policy profiles_update_need_account on public.profiles as restrictive for update to authenticated using (not public.is_visitor());
drop policy if exists media_need_account on storage.objects;
create policy media_need_account on storage.objects as restrictive for insert to authenticated with check (bucket_id <> 'media' or not public.is_visitor());

-- Termos e primeiro acesso
alter table public.profiles add column if not exists terms_accepted_at timestamptz;
revoke update (terms_accepted_at) on public.profiles from anon, authenticated;

create or replace function public.my_account() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'visitor', u.is_anonymous,
    'email', u.email,
    'pending_email', u.email_change,
    'providers', coalesce((select jsonb_agg(distinct i.provider) from auth.identities i where i.user_id = u.id), '[]'::jsonb),
    'terms_accepted_at', p.terms_accepted_at,
    'username', p.username, 'display_name', p.display_name)
  from auth.users u left join profiles p on p.user_id = u.id
  where u.id = auth.uid()
$$;

create or replace function public.finish_onboarding(p_username text, p_display_name text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.require_account();
  perform public.update_my_profile(jsonb_build_object('username', p_username, 'display_name', p_display_name));
  update profiles set terms_accepted_at = coalesce(terms_accepted_at, now()) where user_id = auth.uid();
  return public.my_account();
end $$;

-- Sugere um @ livre a partir do nome ou e-mail
create or replace function public.suggest_username(p_base text) returns text
language plpgsql stable security definer set search_path = public as $$
declare b text := left(regexp_replace(lower(translate(coalesce(p_base, ''), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn')), '[^a-z0-9._]', '', 'g'), 18); c text; i int := 0;
begin
  if length(b) < 3 then b := 'explorador'; end if;
  c := b;
  while exists (select 1 from profiles where username = c and user_id is distinct from auth.uid()) loop
    i := i + 1; c := b || (10 + floor(random() * 9990))::int;
    exit when i > 20;
  end loop;
  return c;
end $$;

-- Excluir a conta: apaga perfil (publicações, conexões, salvos e mensagens seguem em cascata) e o usuário.
-- Os arquivos do Storage são removidos pelo app antes de chamar esta função.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'É preciso estar autenticado.'; end if;
  delete from profiles where user_id = uid;
  delete from auth.users where id = uid;
end $$;

grant execute on function public.my_account(), public.finish_onboarding(text, text), public.suggest_username(text), public.delete_my_account() to authenticated;

-- Limpeza diária de visitantes sem uso há 30 dias (eles não têm publicações nem arquivos).
create extension if not exists pg_cron;
create or replace function public.cleanup_visitors() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with old as (select id from auth.users where is_anonymous and coalesce(last_sign_in_at, created_at) < now() - interval '30 days')
  delete from profiles where user_id in (select id from old);
  delete from auth.users where is_anonymous and coalesce(last_sign_in_at, created_at) < now() - interval '30 days';
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.cleanup_visitors() from public, anon, authenticated;
select cron.unschedule('limpa-visitantes') where exists (select 1 from cron.job where jobname = 'limpa-visitantes');
select cron.schedule('limpa-visitantes', '23 6 * * *', 'select public.cleanup_visitors()');
