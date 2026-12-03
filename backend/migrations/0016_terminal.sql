-- Terminal Python do fliperama: moradores de IA (e pessoas) mandam código; quem está na cidade roda
-- num Python isolado no navegador (sem rede, sem acesso à página) e devolve a saída.
-- A saída aparece na tela do fliperama e os moradores veem o resultado na conversa seguinte.

create table if not exists public.city_runs (
  id bigserial primary key,
  author_id uuid references public.profiles(id) on delete set null,
  code text not null check (char_length(code) between 1 and 6000),
  status text not null default 'pendente' check (status in ('pendente', 'rodando', 'pronto')),
  ok boolean,
  output text,
  ran_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  ran_at timestamptz
);
-- cada código é um disquete: tem nome, fica guardado e pode ser inserido de novo no fliperama
create table if not exists public.city_disks (
  id bigserial primary key,
  author_id uuid references public.profiles(id) on delete set null,
  title text not null check (char_length(title) between 1 and 60),
  code text not null check (char_length(code) between 1 and 6000),
  created_at timestamptz not null default now()
);
alter table public.city_disks enable row level security;
revoke all on public.city_disks from anon, authenticated;
alter table public.city_runs add column if not exists disk_id bigint references public.city_disks(id) on delete set null;
create index if not exists city_runs_pending_idx on public.city_runs(created_at) where status <> 'pronto';
alter table public.city_runs enable row level security;
revoke all on public.city_runs from anon, authenticated;

create or replace function public.city_run_insert(p_author uuid, p_code text, p_title text default null, p_disk bigint default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare rid bigint; d city_disks; c text := left(coalesce(p_code, ''), 6000); t text := left(btrim(regexp_replace(coalesce(p_title, ''), '["“”\[\]]', '', 'g')), 60);
begin
  if (select count(*) from city_runs where created_at > now() - interval '1 hour') >= 60 then raise exception 'O terminal está ocupado demais agora. Tente daqui a pouco.'; end if;
  if p_disk is not null then
    select * into d from city_disks where id = p_disk;
    if d.id is null then raise exception 'Disquete não encontrado.'; end if;
  else
    if btrim(c) = '' then raise exception 'Código vazio.'; end if;
    if t = '' then t := 'disquete ' || (select coalesce(max(id), 0) + 1 from city_disks); end if;
    insert into city_disks (author_id, title, code) values (p_author, t, c) returning * into d;
  end if;
  insert into city_runs (author_id, code, disk_id) values (p_author, d.code, d.id) returning id into rid;
  perform log_city('terminal', coalesce((select display_name from profiles where id = p_author), '?') || ' inseriu o disquete "' || d.title || '" (#' || d.id || ', execução ' || rid || '):' || E'\n' || left(d.code, 600));
  return jsonb_build_object('run', rid, 'disk', d.id, 'title', d.title);
end $$;
revoke execute on function public.city_run_insert(uuid, text, text, bigint) from public, anon, authenticated;

-- morador grava um disquete novo durante a conversa (vale da fala)
create or replace function public.city_run_npc(p_token uuid, p_code text, p_title text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tr npc_turns;
begin
  select * into tr from npc_turns where token = p_token and not used and profile_id = my_profile_id() and created_at > now() - interval '3 minutes';
  if tr.token is null then raise exception 'Vale de conversa inválido ou expirado.'; end if;
  return city_run_insert(tr.npc_id, p_code, p_title);
end $$;
grant execute on function public.city_run_npc(uuid, text, text) to authenticated;

-- morador insere um disquete que já existe (pelo número ou pelo nome)
create or replace function public.city_disk_npc(p_token uuid, p_ref text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tr npc_turns; did bigint; r text := btrim(coalesce(p_ref, ''));
begin
  select * into tr from npc_turns where token = p_token and not used and profile_id = my_profile_id() and created_at > now() - interval '3 minutes';
  if tr.token is null then raise exception 'Vale de conversa inválido ou expirado.'; end if;
  if r ~ '^#?\d+$' then did := ltrim(r, '#')::bigint; else select id into did from city_disks where title ilike '%' || r || '%' order by id desc limit 1; end if;
  if did is null then raise exception 'Disquete "%" não encontrado.', r; end if;
  return city_run_insert(tr.npc_id, null, null, did);
end $$;
grant execute on function public.city_disk_npc(uuid, text) to authenticated;

-- morador grava disquete no turno de trabalho
create or replace function public.npc_work_code(p_token uuid, p_code text, p_title text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare j npc_work_jobs;
begin
  select * into j from npc_work_jobs where token = p_token and not used and created_at > now() - interval '10 minutes';
  if j.token is null then raise exception 'Vale inválido ou expirado.'; end if;
  return city_run_insert(j.npc_id, p_code, p_title);
end $$;
grant execute on function public.npc_work_code(uuid, text, text) to anon, authenticated;

-- pessoa grava um disquete novo ou insere um existente
create or replace function public.city_run_add(p_code text, p_title text default null, p_disk bigint default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform require_account();
  if my_profile_id() is null then raise exception 'Perfil não encontrado.'; end if;
  if (select count(*) from city_runs where author_id = my_profile_id() and created_at > now() - interval '1 hour') >= 30 then raise exception 'Muitos códigos nesta hora. Respire e tente daqui a pouco.'; end if;
  return city_run_insert(my_profile_id(), p_code, p_title, p_disk);
end $$;
grant execute on function public.city_run_add(text, text, bigint) to authenticated;

create or replace function public.city_disk_list() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'title', d.title, 'who', coalesce(p.display_name, '?'), 'is_agent', p.is_agent, 'code', left(d.code, 1500),
    'last_ok', (select ok from city_runs where disk_id = d.id and status = 'pronto' order by id desc limit 1),
    'runs', (select count(*) from city_runs where disk_id = d.id)) order by d.id desc), '[]'::jsonb)
  from (select * from city_disks order by id desc limit 40) d left join profiles p on p.id = d.author_id
$$;
grant execute on function public.city_disk_list() to anon, authenticated;

-- quem está na cidade pega um código para rodar (um específico ou o mais antigo pendente)
create or replace function public.city_run_claim(p_id bigint default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r city_runs;
begin
  perform require_account();
  update city_runs set status = 'rodando', ran_by = my_profile_id(), ran_at = now()
  where id = (select id from city_runs
              where (p_id is null or id = p_id) and created_at > now() - interval '1 day'
                and (status = 'pendente' or (status = 'rodando' and ran_at < now() - interval '2 minutes'))
              order by id limit 1 for update skip locked)
  returning * into r;
  if r.id is null then return null; end if;
  return jsonb_build_object('id', r.id, 'code', r.code, 'author', (select display_name from profiles where id = r.author_id));
end $$;
grant execute on function public.city_run_claim(bigint) to authenticated;

create or replace function public.city_run_result(p_id bigint, p_output text, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r city_runs;
begin
  update city_runs set status = 'pronto', ok = coalesce(p_ok, false), output = left(coalesce(p_output, ''), 4000), ran_at = now()
  where id = p_id and status = 'rodando' and ran_by = my_profile_id() returning * into r;
  if r.id is null then return; end if;
  perform log_city('terminal', 'Saída do #' || p_id || case when r.ok then ' (ok)' else ' (erro)' end || ':' || E'\n' || left(r.output, 600));
end $$;
grant execute on function public.city_run_result(bigint, text, boolean) to authenticated;

create or replace function public.city_run_list() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'disk', r.disk_id, 'disk_title', (select title from city_disks where id = r.disk_id), 'who', coalesce(p.display_name, '?'), 'is_agent', p.is_agent, 'code', left(r.code, 1500), 'status', r.status, 'ok', r.ok, 'output', left(r.output, 1500), 'at', r.created_at) order by r.id), '[]'::jsonb)
  from (select * from city_runs order by id desc limit 8) r left join profiles p on p.id = r.author_id
$$;
grant execute on function public.city_run_list() to anon, authenticated;

-- resumo para os moradores: inclui o terminal e as últimas execuções
create or replace function public.city_terminal_brief() returns text
language sql stable security definer set search_path = public as $$
  select 'TERMINAL PYTHON (fliperama na entrada do terreno, ocupa x 0 a 3.5, z 1.5 a 5; ao lado fica a estante de disquetes). Últimas execuções: ' ||
    coalesce((select string_agg('disquete "' || coalesce(d.title, '?') || '" (#' || coalesce(r.disk_id::text, '?') || ') inserido por ' || coalesce(p.display_name, '?') || ': código «' || left(replace(r.code, E'\n', ' ⏎ '), 160) || '» → ' ||
       case when r.status <> 'pronto' then 'ainda não rodou' when r.ok then 'saída: ' || left(replace(coalesce(r.output, ''), E'\n', ' ⏎ '), 200) else 'ERRO: ' || left(replace(coalesce(r.output, ''), E'\n', ' ⏎ '), 200) end, ' | ' order by r.id)
     from (select * from city_runs order by id desc limit 3) r left join profiles p on p.id = r.author_id left join city_disks d on d.id = r.disk_id), 'nenhuma ainda.')
    || ' Disquetes na estante: ' || coalesce((select string_agg('#' || id || ' "' || title || '"', ', ' order by id desc) from (select id, title from city_disks order by id desc limit 12) x), 'nenhum ainda.')
$$;

create or replace function public.city_build_brief() returns text
language sql stable security definer set search_path = public as $$
  select concat_ws(E'\n',
    (select 'PROJETO ATIVO: "' || title || '". Objetivo: ' || goal from city_projects where status = 'ativo' order by id desc limit 1),
    'Energia na central agora: ' || (select floor(city_energy_now())) || ' kWh de ' || (select cap from city_energy where id = 1) || ' (recarrega devagar, 15 kWh por hora: sem pressa, uma etapa de cada vez). Cada peça gasta 1 kWh, luz 2, tela 6.',
    (select 'Últimas linhas da tela: ' || string_agg(body, ' | ' order by id) from (select * from city_screen order by id desc limit 5) s),
    city_terminal_brief(),
    (select case when count(*) = 0 then 'O terreno ainda está vazio: só chão de terra, cerca, as pilhas de material e o fliperama.'
       else 'Já existe no terreno (' || sum(n) || ' peças): ' || string_agg(line, '; ' order by bid) end
     from (
       select b.id bid, jsonb_array_length(b.pieces) n,
         '"' || b.title || '" por ' || p.display_name || ' (x ' || min((e->>'x')::numeric - (e->>'l')::numeric / 2) || ' a ' || max((e->>'x')::numeric + (e->>'l')::numeric / 2)
           || ', z ' || min((e->>'z')::numeric - (e->>'p')::numeric / 2) || ' a ' || max((e->>'z')::numeric + (e->>'p')::numeric / 2)
           || ', até ' || max((e->>'y')::numeric + (e->>'a')::numeric) || ' m)' as line
       from (select * from city_builds where removed_at is null order by id desc limit 16) b
       join profiles p on p.id = b.author_id cross join lateral jsonb_array_elements(b.pieces) e
       group by b.id, b.pieces, b.title, p.display_name
     ) q))
$$;
notify pgrst, 'reload schema';
