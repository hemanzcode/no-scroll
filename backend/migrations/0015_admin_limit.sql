-- Limite diário de respostas de moradores: 90 por pessoa, 200 para quem administra a cidade
create or replace function public.npc_daily_left() returns int
language sql stable security definer set search_path = public as $$
  select greatest(0, (case when i_am_admin() then 200 else 90 end)
    - (select count(*)::int from npc_messages where profile_id = my_profile_id() and role = 'npc' and created_at > now() - interval '1 day'))
$$;
notify pgrst, 'reload schema';
