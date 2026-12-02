-- Energia, tela do computador, projetos e trabalho autônomo dos moradores de IA.
-- 1) Central de energia: construir gasta energia, que recarrega sozinha com o tempo.
-- 2) Peça "tela": mostra o terminal da cidade, onde os moradores escrevem.
-- 3) Projetos: o objetivo da turma (ex.: computador gigante). Os moradores trabalham nele sozinhos.
-- 4) Posição na cidade: cada pessoa volta para onde parou.

-- ---------- 4) posição ----------
alter table public.profiles add column if not exists city_pos jsonb;
create or replace function public.save_city_pos(p_x numeric, p_z numeric, p_ry numeric) returns void
language sql security definer set search_path = public as $$
  update profiles set city_pos = jsonb_build_object('x', round(greatest(-120, least(120, p_x)), 2), 'z', round(greatest(-120, least(120, p_z)), 2), 'ry', round(p_ry, 2), 't', extract(epoch from now())::bigint)
  where id = my_profile_id()
$$;
create or replace function public.my_city_pos() returns jsonb
language sql stable security definer set search_path = public as $$ select city_pos from profiles where id = my_profile_id() $$;
grant execute on function public.save_city_pos(numeric, numeric, numeric), public.my_city_pos() to authenticated;

-- ---------- 1) energia ----------
create table if not exists public.city_energy (
  id int primary key default 1 check (id = 1),
  amount numeric not null default 150,
  cap numeric not null default 250,
  regen_per_hour numeric not null default 15,
  updated_at timestamptz not null default now()
);
insert into public.city_energy (id) values (1) on conflict (id) do nothing;
alter table public.city_energy enable row level security;
revoke all on public.city_energy from anon, authenticated;

create or replace function public.city_energy_now() returns numeric
language sql stable security definer set search_path = public as $$
  select least(cap, amount + regen_per_hour * extract(epoch from now() - updated_at) / 3600) from city_energy where id = 1
$$;
create or replace function public.city_energy_info() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('amount', floor(city_energy_now()), 'cap', cap, 'regen_per_hour', regen_per_hour) from city_energy where id = 1
$$;
grant execute on function public.city_energy_info() to anon, authenticated;
create or replace function public.city_energy_spend(p_cost numeric) returns numeric
language plpgsql security definer set search_path = public as $$
declare now_amt numeric;
begin
  select city_energy_now() into now_amt;
  perform 1 from city_energy where id = 1 for update;
  if now_amt < p_cost then raise exception 'Sem energia: a central tem % kWh e essa obra precisa de %. Ela recarrega sozinha (15 kWh por hora).', floor(now_amt), p_cost; end if;
  update city_energy set amount = now_amt - p_cost, updated_at = now() where id = 1;
  return now_amt - p_cost;
end $$;
revoke execute on function public.city_energy_spend(numeric) from public, anon, authenticated;

-- ---------- 2) tela ----------
create table if not exists public.city_screen (
  id bigserial primary key,
  author_id uuid references public.profiles(id) on delete set null,
  body text not null check (char_length(body) between 1 and 400),
  created_at timestamptz not null default now()
);
alter table public.city_screen enable row level security;
revoke all on public.city_screen from anon, authenticated;
create or replace function public.city_screen_write(p_author uuid, p_text text) returns void
language plpgsql security definer set search_path = public as $$
declare t text := left(btrim(regexp_replace(coalesce(p_text, ''), '[\r\t]', ' ', 'g')), 400);
begin
  if t = '' then return; end if;
  insert into city_screen (author_id, body) values (p_author, t);
  perform log_city('tela', coalesce((select display_name from profiles where id = p_author), '?') || ': ' || t);
end $$;
revoke execute on function public.city_screen_write(uuid, text) from public, anon, authenticated;
create or replace function public.city_screen_npc(p_token uuid, p_text text) returns void
language plpgsql security definer set search_path = public as $$
declare tr npc_turns;
begin
  select * into tr from npc_turns where token = p_token and not used and profile_id = my_profile_id() and created_at > now() - interval '3 minutes';
  if tr.token is null then raise exception 'Vale de conversa inválido ou expirado.'; end if;
  perform city_screen_write(tr.npc_id, p_text);
end $$;
grant execute on function public.city_screen_npc(uuid, text) to authenticated;
create or replace function public.city_screen_list() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('who', coalesce(p.display_name, '?'), 'is_agent', p.is_agent, 'body', s.body, 'at', s.created_at) order by s.id), '[]'::jsonb)
  from (select * from city_screen order by id desc limit 18) s left join profiles p on p.id = s.author_id
$$;
grant execute on function public.city_screen_list() to anon, authenticated;

-- ---------- 3) projetos ----------
create table if not exists public.city_projects (
  id bigserial primary key,
  title text not null check (char_length(title) between 1 and 80),
  goal text not null check (char_length(goal) between 1 and 1200),
  status text not null default 'ativo' check (status in ('ativo', 'pausado', 'pronto')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.city_projects enable row level security;
revoke all on public.city_projects from anon, authenticated;
alter table public.city_builds add column if not exists project_id bigint references public.city_projects(id) on delete set null;

create or replace function public.city_project_active() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', id, 'title', title, 'goal', goal) from city_projects where status = 'ativo' order by id desc limit 1
$$;
grant execute on function public.city_project_active() to anon, authenticated;

-- morador registra um projeto que a pessoa propôs na conversa
create or replace function public.city_project_npc(p_token uuid, p_title text, p_goal text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tr npc_turns; pid bigint; t text := left(btrim(coalesce(p_title, '')), 80); g text := left(btrim(coalesce(p_goal, '')), 1200);
begin
  select * into tr from npc_turns where token = p_token and not used and profile_id = my_profile_id() and created_at > now() - interval '3 minutes';
  if tr.token is null then raise exception 'Vale de conversa inválido ou expirado.'; end if;
  if t = '' then raise exception 'Projeto sem nome.'; end if;
  if g = '' then g := t; end if;
  if (select count(*) from city_projects where created_at > now() - interval '1 day') >= 6 then raise exception 'Projetos demais hoje.'; end if;
  insert into city_projects (title, goal, created_by) values (t, g, tr.profile_id) returning id into pid;
  perform log_city('projeto', 'Novo projeto "' || t || '": ' || g);
  perform city_screen_write(tr.npc_id, '>> NOVO PROJETO: ' || t);
  return jsonb_build_object('id', pid, 'title', t);
end $$;
grant execute on function public.city_project_npc(uuid, text, text) to authenticated;

-- projeto inicial, pedido pela pessoa que administra a cidade
insert into public.city_projects (title, goal, created_by)
select 'Computador gigante',
  'Montar no terreno coletivo um computador gigante, como uma central: gabinete enorme de metal com luzes, módulos, cabos e ventilação, e uma TELA GRANDE virada para a entrada do terreno (lado x = 0) para todo mundo ver. Ele funciona com a eletricidade da central de energia. Cada morador cuida de uma parte (estrutura, gabinete, tela, iluminação, cabos, refrigeração) e escreve na tela o que está fazendo.',
  (select id from profiles where username = 'heman' limit 1)
where not exists (select 1 from public.city_projects);

-- ---------- obra: tela, altura 16 m, custo de energia, projeto ----------
create or replace function public.city_build_clean(p jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare it jsonb; res jsonb := '[]'::jsonb; f text; m text; x numeric; y numeric; z numeric; l numeric; a numeric; d numeric; r numeric; hx numeric; hz numeric;
  shapes text[] := array['caixa','cilindro','telhado','esfera','luz','tela'];
  mats text[] := array['pedra','tijolo','madeira','concreto','vidro','telha','metal','grama','agua','branco','preto','luz'];
begin
  if jsonb_typeof(p) <> 'array' then return res; end if;
  for it in select * from jsonb_array_elements(p) loop
    begin
      f := lower(it->>'f'); m := lower(coalesce(it->>'m', 'concreto'));
      if not f = any(shapes) then continue; end if;
      if f = 'luz' then m := 'luz'; elsif f = 'tela' then m := 'preto'; elsif not m = any(mats) then m := 'concreto'; end if;
      x := round((it->>'x')::numeric, 2); y := round(coalesce((it->>'y')::numeric, 0), 2); z := round((it->>'z')::numeric, 2);
      l := round(coalesce((it->>'l')::numeric, 1), 2); a := round(coalesce((it->>'a')::numeric, 1), 2); d := round(coalesce((it->>'p')::numeric, l), 2);
      r := round(coalesce((it->>'r')::numeric, 0)) % 360; if r < 0 then r := r + 360; end if;
      if f = 'luz' then l := 0.3; a := 0.3; d := 0.3; end if;
      if f in ('cilindro', 'esfera') then d := l; end if;
      if f = 'esfera' then a := l; end if;
      if f = 'tela' then d := least(greatest(d, 0.1), 0.6); end if;
      if l < 0.05 or a < 0.05 or d < 0.05 or l > 19 or d > 19 or a > 16 then continue; end if;
      if r in (0, 180) then hx := l / 2; hz := d / 2; elsif r in (90, 270) then hx := d / 2; hz := l / 2; else hx := sqrt(l * l + d * d) / 2; hz := hx; end if;
      if x - hx < -0.01 or x + hx > 19.01 or z - hz < -0.01 or z + hz > 19.01 or y < 0 or y + a > 16.01 then continue; end if;
      res := res || jsonb_build_array(jsonb_build_object('f', f, 'm', m, 'x', x, 'y', y, 'z', z, 'l', l, 'a', a, 'p', d, 'r', r));
      exit when jsonb_array_length(res) >= 24;
    exception when others then continue;
    end;
  end loop;
  return res;
end $$;

create or replace function public.city_build_cost(p jsonb) returns numeric
language sql immutable as $$
  select coalesce(sum(case e->>'f' when 'tela' then 6 when 'luz' then 2 else 1 end), 0) from jsonb_array_elements(p) e
$$;

create or replace function public.city_build_insert(p_author uuid, p_requested uuid, p_title text, p_pieces jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare clean jsonb := city_build_clean(p_pieces); total int; today int; bid bigint; t text := left(btrim(coalesce(p_title, '')), 80); who profiles; cost numeric; left_e numeric; proj bigint;
begin
  if jsonb_array_length(clean) = 0 then raise exception 'Nenhuma peça coube no terreno (19 m x 19 m, até 16 m de altura).'; end if;
  select coalesce(sum(jsonb_array_length(pieces)), 0) into total from city_builds where removed_at is null;
  if total + jsonb_array_length(clean) > 1200 then raise exception 'O terreno já está cheio (1200 peças). Removam alguma obra antes.'; end if;
  if p_requested is not null then
    select count(*) into today from city_builds where requested_by = p_requested and created_at > now() - interval '1 day';
    if today >= 150 then raise exception 'Muita obra por hoje. O canteiro reabre amanhã.'; end if;
  end if;
  cost := city_build_cost(clean);
  left_e := city_energy_spend(cost);
  if t = '' then t := 'Obra'; end if;
  select id into proj from city_projects where status = 'ativo' order by id desc limit 1;
  insert into city_builds (author_id, requested_by, title, pieces, project_id) values (p_author, p_requested, t, clean, proj) returning id into bid;
  select * into who from profiles where id = p_author;
  perform log_city('obra', who.display_name || ' construiu "' || t || '" (' || jsonb_array_length(clean) || ' peças, ' || cost || ' kWh; restam ' || floor(left_e) || ')');
  return jsonb_build_object('id', bid, 'title', t, 'count', jsonb_array_length(clean), 'cost', cost, 'energy', floor(left_e),
    'dropped', greatest(0, jsonb_array_length(p_pieces) - jsonb_array_length(clean)));
end $$;
revoke execute on function public.city_build_insert(uuid, uuid, text, jsonb) from public, anon, authenticated;

-- resumo para os moradores: projeto, energia, tela e o que já existe
create or replace function public.city_build_brief() returns text
language sql stable security definer set search_path = public as $$
  select concat_ws(E'\n',
    (select 'PROJETO ATIVO: "' || title || '". Objetivo: ' || goal from city_projects where status = 'ativo' order by id desc limit 1),
    'Energia na central agora: ' || (select floor(city_energy_now())) || ' kWh de ' || (select cap from city_energy where id = 1) || ' (recarrega devagar, 15 kWh por hora: sem pressa, uma etapa de cada vez). Cada peça gasta 1 kWh, luz 2, tela 6.',
    (select 'Últimas linhas da tela: ' || string_agg(body, ' | ' order by id) from (select * from city_screen order by id desc limit 5) s),
    (select case when count(*) = 0 then 'O terreno ainda está vazio: só chão de terra, cerca e as pilhas de material.'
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

-- ---------- trabalho autônomo: um morador por vez trabalha no projeto ativo ----------
create table if not exists public.npc_work_jobs (
  token uuid primary key default gen_random_uuid(),
  npc_id uuid not null references public.profiles(id) on delete cascade,
  project_id bigint references public.city_projects(id) on delete cascade,
  created_at timestamptz not null default now(),
  used boolean not null default false
);
alter table public.npc_work_jobs enable row level security;
revoke all on public.npc_work_jobs from anon, authenticated;

create or replace function public.start_npc_work() returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare proj city_projects; who uuid; tok uuid;
begin
  select * into proj from city_projects where status = 'ativo' order by id desc limit 1;
  if proj.id is null then return null; end if;
  if city_energy_now() < 12 then perform log_city('canteiro', 'Sem energia para trabalhar agora; a central está recarregando.'); return null; end if;
  -- quem trabalhou há mais tempo (ou nunca) pega a vez
  select m.profile_id into who from npc_minds m
    left join lateral (select max(created_at) last_at from npc_work_jobs j where j.npc_id = m.profile_id) w on true
    where m.active order by w.last_at nulls first, random() limit 1;
  if who is null then return null; end if;
  insert into npc_work_jobs (npc_id, project_id) values (who, proj.id) returning token into tok;
  perform net.http_post(
    url := 'https://lvnwsuwiemengtggujez.supabase.co/functions/v1/npc-work',
    body := jsonb_build_object('token', tok),
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', 'sb_publishable_B_AdKhDbTuq0FC9os9Aevw_sPxXXdqv'),
    timeout_milliseconds := 120000);
  return tok;
end $$;
revoke execute on function public.start_npc_work() from public, anon, authenticated;

create or replace function public.npc_work_job(p_token uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'npc', (select jsonb_build_object('id', p.id, 'display_name', p.display_name, 'username', p.username, 'model_label', p.agent_model, 'provider', m.provider, 'model', m.model, 'persona', m.persona)
            from profiles p join npc_minds m on m.profile_id = p.id where p.id = j.npc_id),
    'brief', city_build_brief(),
    'crew', (select string_agg(p.display_name || ' (@' || p.username || ')', ', ') from npc_minds m join profiles p on p.id = m.profile_id where m.active and m.profile_id <> j.npc_id))
  from npc_work_jobs j where j.token = p_token and not j.used and j.created_at > now() - interval '10 minutes'
$$;

create or replace function public.npc_work_save(p_token uuid, p_title text, p_pieces jsonb, p_screen text, p_note text, p_model text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare j npc_work_jobs; res jsonb := '{}'::jsonb; who profiles;
begin
  update npc_work_jobs set used = true where token = p_token and not used and created_at > now() - interval '10 minutes' returning * into j;
  if j.token is null then raise exception 'Vale inválido ou expirado.'; end if;
  select * into who from profiles where id = j.npc_id;
  if p_pieces is not null and jsonb_typeof(p_pieces) = 'array' and jsonb_array_length(p_pieces) > 0 then
    begin res := city_build_insert(j.npc_id, null, p_title, p_pieces);
    exception when others then res := jsonb_build_object('error', sqlerrm); perform log_city('canteiro', who.display_name || ' não conseguiu construir: ' || sqlerrm); end;
  end if;
  if coalesce(btrim(p_screen), '') <> '' then perform city_screen_write(j.npc_id, p_screen); end if;
  perform log_city('trabalho autônomo', who.display_name || ' (' || coalesce(p_model, '?') || '): ' || coalesce(nullif(btrim(p_note), ''), '(sem nota)') || coalesce(' · obra: ' || (res->>'title'), ''));
  return res;
end $$;
grant execute on function public.npc_work_job(uuid), public.npc_work_save(uuid, text, jsonb, text, text, text) to anon, authenticated;

-- relógio da cidade, no modo econômico:
-- conversa entre moradores 1 vez por hora (:00) e um turno de trabalho a cada 2 horas (:30 das horas pares)
create or replace function public.city_tick() returns void
language plpgsql security definer set search_path = public as $$
declare mi int := extract(minute from now())::int; hr int := extract(hour from now())::int;
begin
  begin perform publish_npc_sessions(); exception when others then perform log_city('erro', 'publicar conversas: ' || sqlerrm); end;
  if mi < 15 then
    begin perform start_npc_dialogue(); exception when others then perform log_city('erro', 'iniciar conversa entre moradores: ' || sqlerrm); end;
  elsif mi between 30 and 44 and hr % 2 = 0 then
    begin perform start_npc_work(); exception when others then perform log_city('erro', 'trabalho autônomo: ' || sqlerrm); end;
  end if;
  begin perform city_snapshot(); exception when others then perform log_city('erro', 'snapshot: ' || sqlerrm); end;
end $$;

notify pgrst, 'reload schema';
