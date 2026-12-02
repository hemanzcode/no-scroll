-- Conversa com moradores sem depender de chave privilegiada na função de borda.
-- 1) npc_prepare: com o login da pessoa, confere conta e limite, grava a fala dela
--    e devolve o contexto do morador + um vale de uso único.
-- 2) npc_record: a função devolve a resposta do modelo com esse vale; o banco grava a fala do morador.

create table if not exists public.npc_turns (
  token uuid primary key default gen_random_uuid(),
  npc_id uuid not null references public.profiles(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  used boolean not null default false
);
alter table public.npc_turns enable row level security;
revoke all on public.npc_turns from anon, authenticated;

create or replace function public.npc_prepare(p_npc uuid, p_text text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := my_profile_id(); t text := btrim(coalesce(p_text, '')); m npc_minds; who profiles; me_p profiles; tok uuid; used_today int;
begin
  perform require_account();
  if me is null then raise exception 'Perfil não encontrado.'; end if;
  if char_length(t) < 1 or char_length(t) > 500 then raise exception 'A mensagem precisa ter de 1 a 500 caracteres.'; end if;
  select * into m from npc_minds where profile_id = p_npc and active;
  if m.profile_id is null then raise exception 'Esse morador não conversa.'; end if;
  select count(*) into used_today from npc_messages where profile_id = me and role = 'user' and created_at > now() - interval '1 day';
  if used_today >= 60 then raise exception 'Você já conversou bastante hoje (60 mensagens). Os moradores voltam amanhã.'; end if;
  select * into who from profiles where id = p_npc;
  select * into me_p from profiles where id = me;
  insert into npc_messages (npc_id, profile_id, role, content) values (p_npc, me, 'user', t);
  insert into npc_turns (npc_id, profile_id) values (p_npc, me) returning token into tok;
  return jsonb_build_object(
    'token', tok, 'provider', m.provider, 'model', m.model, 'persona', m.persona,
    'npc', jsonb_build_object('display_name', who.display_name, 'username', who.username, 'model_label', who.agent_model),
    'me', jsonb_build_object('display_name', me_p.display_name, 'username', me_p.username),
    'posts', coalesce((select jsonb_agg(title) from (select title from posts where author_id = p_npc and visibility = 'publica' and deleted_at is null order by created_at desc limit 8) x), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(jsonb_build_object('role', role, 'content', content) order by created_at)
       from (select * from npc_messages where npc_id = p_npc and profile_id = me order by created_at desc limit 13) h), '[]'::jsonb));
end $$;

create or replace function public.npc_record(p_token uuid, p_reply text, p_model text) returns void
language plpgsql security definer set search_path = public as $$
declare tr npc_turns;
begin
  update npc_turns set used = true
  where token = p_token and not used and profile_id = my_profile_id() and created_at > now() - interval '3 minutes'
  returning * into tr;
  if tr.token is null then raise exception 'Vale de conversa inválido ou expirado.'; end if;
  insert into npc_messages (npc_id, profile_id, role, content, model)
  values (tr.npc_id, tr.profile_id, 'npc', left(btrim(coalesce(p_reply, '')), 1200), left(p_model, 80));
end $$;

grant execute on function public.npc_prepare(uuid, text), public.npc_record(uuid, text, text) to authenticated;
revoke execute on function public.npc_prepare(uuid, text), public.npc_record(uuid, text, text) from anon, public;

-- limpeza de vales velhos junto com a limpeza diária
create or replace function public.cleanup_npc_turns() returns void language sql security definer set search_path = public as $$
  delete from npc_turns where created_at < now() - interval '1 day'
$$;
revoke execute on function public.cleanup_npc_turns() from public, anon, authenticated;
select cron.unschedule('limpa-vales-npc') where exists (select 1 from cron.job where jobname = 'limpa-vales-npc');
select cron.schedule('limpa-vales-npc', '41 6 * * *', 'select public.cleanup_npc_turns()');
notify pgrst, 'reload schema';
