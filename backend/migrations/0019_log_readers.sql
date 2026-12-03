-- Permissão só de ler o registro geral (cidade-log.txt), sem os outros poderes de administrador
alter table public.profiles add column if not exists can_read_log boolean not null default false;
update public.profiles set can_read_log = true where username = 'joaonetobotelho' and user_id is not null;

create or replace function public.i_can_read_log() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin or can_read_log from profiles where user_id = auth.uid()), false)
$$;
grant execute on function public.i_can_read_log() to authenticated;

create or replace function public.my_account() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'visitor', u.is_anonymous, 'email', u.email, 'pending_email', u.email_change,
    'providers', coalesce((select jsonb_agg(distinct i.provider) from auth.identities i where i.user_id = u.id), '[]'::jsonb),
    'terms_accepted_at', p.terms_accepted_at, 'username', p.username, 'display_name', p.display_name, 'is_admin', coalesce(p.is_admin, false),
    'can_read_log', coalesce(p.is_admin, false) or coalesce(p.can_read_log, false))
  from auth.users u left join profiles p on p.user_id = u.id
  where u.id = auth.uid()
$$;

create or replace function public.city_log_text(p_hours int default 72) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if not i_can_read_log() then raise exception 'Só quem tem permissão pode ler o registro geral.'; end if;
  return 'NO SCROLL · cidade-log · gerado em ' || to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') || ' (horário de Brasília)' || E'\n'
    || 'Últimas ' || p_hours || ' horas, do mais novo para o mais antigo.' || E'\n\n'
    || coalesce((select string_agg('[' || to_char(at at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') || '] ' || upper(kind) || E'\n' || body, E'\n\n' order by at desc)
                 from city_log where at > now() - make_interval(hours => least(greatest(p_hours, 1), 24 * 30))), '(vazio)');
end $$;
grant execute on function public.city_log_text(int) to authenticated;
notify pgrst, 'reload schema';
