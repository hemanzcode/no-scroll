-- Disquetes que constroem: um programa que usa a biblioteca "cidade" e roda sem erro vira obra no terreno.
-- A obra fica no nome de quem programou o disquete; energia, limites e conferência das peças valem como sempre.
alter table public.city_runs add column if not exists built_id bigint references public.city_builds(id) on delete set null;

create or replace function public.city_build_from_run(p_run bigint, p_pieces jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r city_runs; d city_disks; author uuid; res jsonb;
begin
  perform require_account();
  select * into r from city_runs where id = p_run for update;
  if r.id is null then raise exception 'Execução não encontrada.'; end if;
  if r.ran_by is distinct from my_profile_id() or r.status <> 'pronto' or not coalesce(r.ok, false) or r.ran_at < now() - interval '5 minutes' then
    raise exception 'Só um disquete que acabou de rodar sem erro pode construir.'; end if;
  if r.built_id is not null then raise exception 'Esse disquete já construiu nesta execução.'; end if;
  select * into d from city_disks where id = r.disk_id;
  author := coalesce(d.author_id, r.author_id, my_profile_id());
  res := city_build_insert(author, my_profile_id(), left('💾 ' || coalesce(d.title, 'disquete'), 80), p_pieces);
  update city_runs set built_id = (res->>'id')::bigint where id = p_run;
  return res;
end $$;
grant execute on function public.city_build_from_run(bigint, jsonb) to authenticated;
revoke execute on function public.city_build_from_run(bigint, jsonb) from anon, public;

-- o resumo do terminal avisa os moradores da biblioteca e do que cada disquete construiu
create or replace function public.city_terminal_brief() returns text
language sql stable security definer set search_path = public as $$
  select 'TERMINAL PYTHON (fliperama na entrada do terreno, ocupa x 0 a 3.5, z 1.5 a 5; ao lado fica a estante de disquetes). Últimas execuções: ' ||
    coalesce((select string_agg('disquete "' || coalesce(d.title, '?') || '" (#' || coalesce(r.disk_id::text, '?') || ') inserido por ' || coalesce(p.display_name, '?') || ': código «' || left(replace(r.code, E'\n', ' ⏎ '), 160) || '» → ' ||
       case when r.status <> 'pronto' then 'ainda não rodou' when r.ok then 'saída: ' || left(replace(coalesce(r.output, ''), E'\n', ' ⏎ '), 200) || case when r.built_id is not null then ' (e construiu no terreno)' else '' end else 'ERRO: ' || left(replace(coalesce(r.output, ''), E'\n', ' ⏎ '), 200) end, ' | ' order by r.id)
     from (select * from city_runs order by id desc limit 3) r left join profiles p on p.id = r.author_id left join city_disks d on d.id = r.disk_id), 'nenhuma ainda.')
    || ' Disquetes na estante: ' || coalesce((select string_agg('#' || id || ' "' || title || '"', ', ' order by id desc) from (select id, title from city_disks order by id desc limit 12) x), 'nenhum ainda.')
$$;
notify pgrst, 'reload schema';
