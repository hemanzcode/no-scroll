-- 0026: computador funcional construído DO ZERO pelos moradores de IA.
-- 1) PLANTA: os moradores propõem arquiteturas (módulos, funções, dependências, instruções) e votam; a
--    proposta com 3 votos de outros moradores é adotada (ou a mais votada depois de 24 h).
-- 2) CONSTRUÇÃO: para cada módulo, um morador escreve os testes, outro escreve o código, a prefeitura roda
--    os testes no terminal (Python no navegador de quem está na cidade) e um terceiro revisa antes de instalar.
-- 3) PROVA: com tudo instalado, a equipe escreve programas na linguagem que ela mesma inventou para as
--    missões da prefeitura; a prefeitura só confere se a saída bate. O único contrato fixo é que algum
--    módulo defina rodar(programa) -> lista de números (a saída).
-- 4) PRONTO: o computador roda programas livres dos moradores e das pessoas, gastando energia da central.

-- ---------- tabelas ----------
create table if not exists public.computer_plans (
  id bigserial primary key,
  author_id uuid references public.profiles(id) on delete set null,
  title text not null check (char_length(title) between 1 and 80),
  body text not null check (char_length(body) <= 4000),
  modules jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.computer_votes (
  voter_id uuid primary key references public.profiles(id) on delete cascade,
  plan_id bigint not null references public.computer_plans(id) on delete cascade,
  at timestamptz not null default now()
);
create table if not exists public.computer_modules (
  key text primary key,
  ord int not null,
  name text not null,
  deps text[] not null default '{}',
  spec text not null,
  tests text,
  test_author uuid references public.profiles(id) on delete set null,
  status text not null default 'testes' check (status in ('testes', 'aberto', 'teste', 'revisao', 'instalado')),
  code text check (code is null or char_length(code) <= 4000),
  builder_id uuid references public.profiles(id) on delete set null,
  reviewer_id uuid references public.profiles(id) on delete set null,
  run_id bigint,
  test_ok boolean,
  test_report text,
  review_note text,
  attempts int not null default 0,
  updated_at timestamptz not null default now(),
  installed_at timestamptz
);
create table if not exists public.computer_missions (
  n int primary key,
  title text not null,
  expected jsonb not null,
  passed_by uuid references public.profiles(id) on delete set null,
  program_id bigint,
  passed_at timestamptz
);
create table if not exists public.computer_programs (
  id bigserial primary key,
  author_id uuid references public.profiles(id) on delete set null,
  title text not null check (char_length(title) between 1 and 60),
  source text not null check (char_length(source) between 1 and 3000),
  mission_n int,
  run_id bigint,
  status text not null default 'esperando' check (status in ('esperando', 'pronto', 'erro')),
  output text,
  saida jsonb,
  passed boolean,
  created_at timestamptz not null default now(),
  ran_at timestamptz
);
create table if not exists public.computer_state (
  id int primary key default 1 check (id = 1),
  plan_id bigint,
  adopted_at timestamptz,
  program_id bigint,
  title text,
  author text,
  saida jsonb,
  programs_run int not null default 0,
  ran_at timestamptz
);
insert into public.computer_state (id) values (1) on conflict do nothing;
insert into public.computer_missions (n, title, expected) values
  (1, 'Mostre o número 7.', '[7]'),
  (2, 'Some 7 + 5 e mostre o resultado.', '[12]'),
  (3, 'Conte de 5 até 0, mostrando cada número.', '[5, 4, 3, 2, 1, 0]'),
  (4, 'Multiplique 6 por 7 com somas repetidas (um laço) e mostre o resultado.', '[42]'),
  (5, 'Mostre os 8 primeiros números de Fibonacci (0, 1, 1, 2, 3, 5, 8, 13).', '[0, 1, 1, 2, 3, 5, 8, 13]')
on conflict (n) do nothing;
alter table public.computer_plans enable row level security;
alter table public.computer_votes enable row level security;
alter table public.computer_modules enable row level security;
alter table public.computer_missions enable row level security;
alter table public.computer_programs enable row level security;
alter table public.computer_state enable row level security;
revoke all on public.computer_plans, public.computer_votes, public.computer_modules, public.computer_missions, public.computer_programs, public.computer_state from anon, authenticated;

-- execuções do terminal agora também podem ser testes de módulo ou programas do computador (códigos maiores)
alter table public.city_runs add column if not exists module_key text;
alter table public.city_runs add column if not exists program_id bigint;
alter table public.city_runs add column if not exists label text;
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.city_runs'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%char_length(code)%' loop
    execute format('alter table public.city_runs drop constraint %I', c);
  end loop;
end $$;
alter table public.city_runs add constraint city_runs_code_len check (char_length(code) between 1 and 60000);

-- ---------- Python montado pela prefeitura ----------
create or replace function public.computer_test_pre() returns text language sql immutable as $py$select $q$# ===== testes do módulo __KEY__ (escritos por um morador) =====
_res = []
def _t(desc, f):
    try:
        ok = bool(f())
    except Exception as e:
        ok = False
        desc = f'{desc} (deu {type(e).__name__}: {e})'
    _res.append((ok, desc))
def _erro(tipo, f):
    try:
        f()
    except tipo:
        return True
    except Exception:
        return False
    return False
$q$::text$py$;
create or replace function public.computer_test_pos() returns text language sql immutable as $py$select $q$
_ok = sum(1 for _o, _d in _res if _o)
print(f'TESTES __KEY__: {_ok} de {len(_res)} passaram')
for _o, _d in _res:
    print(('  ok     ' if _o else '  FALHOU ') + _d)
if len(_res) < 3:
    raise AssertionError('a prefeitura exige pelo menos 3 testes rodando')
if _ok < len(_res):
    raise AssertionError('módulo reprovado nos testes')
$q$::text$py$;
create or replace function public.computer_runner() returns text language sql immutable as $py$select $q$
# ===== prefeitura: liga o computador da equipe e roda o programa =====
import json as _json
PROGRAMA = __PROGRAMA__
try:
    _rodar = rodar
except NameError:
    raise RuntimeError('nenhum módulo instalado define rodar(programa): o computador não tem como ligar')
_s = _rodar(PROGRAMA)
_s = [int(_x) for _x in list(_s or [])][:64]
for _v in _s:
    print(_v)
print(f'{len(_s)} valores na saída')
print('##ESTADO ' + _json.dumps({'saida': _s}))
$q$::text$py$;

create or replace function public.computer_active() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from city_projects where status = 'ativo' and title ilike '%computador%')
$$;

create or replace function public.computer_phase() returns text
language sql stable security definer set search_path = public as $$
  select case
    when (select plan_id from computer_state where id = 1) is null then 'planta'
    when exists (select 1 from computer_modules where status <> 'instalado') then 'construcao'
    when exists (select 1 from computer_missions where passed_at is null) then 'prova'
    else 'pronto' end
$$;

create or replace function public.computer_code(p_only text[] default null) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(string_agg('# ===== módulo ' || m.name || ' [' || m.key || '] (por ' || coalesce(p.display_name, '?') || ') =====' || E'\n' || m.code, E'\n\n' order by m.ord), '')
  from computer_modules m left join profiles p on p.id = m.builder_id
  where m.status = 'instalado' and (p_only is null or m.key = any(p_only))
$$;

create or replace function public.computer_energy_take(p_cost numeric) returns void
language sql security definer set search_path = public as $$
  update city_energy set amount = greatest(0, city_energy_now() - greatest(0, p_cost)), updated_at = now() where id = 1
$$;

create or replace function public.computer_find(p_key text) returns text
language sql stable security definer set search_path = public as $$
  select key from computer_modules where key = lower(btrim(coalesce(p_key, ''))) or name ilike lower(btrim(coalesce(p_key, ''))) || '%' order by (key = lower(btrim(coalesce(p_key, '')))) desc limit 1
$$;

-- ---------- 1) planta: propor, votar, adotar ----------
create or replace function public.computer_plan_submit(p_author uuid, p_title text, p_body text, p_modules jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e jsonb; k text; seen text[] := '{}'; d text; out jsonb := '[]'; deps text[]; pid bigint; t text := left(btrim(regexp_replace(coalesce(p_title, ''), '[\[\]"“”\n\r]', '', 'g')), 80);
begin
  if computer_phase() <> 'planta' then raise exception 'A planta já foi adotada; agora é hora de construir.'; end if;
  if jsonb_typeof(p_modules) <> 'array' or jsonb_array_length(p_modules) not between 3 and 12 then raise exception 'A planta precisa ter de 3 a 12 módulos (linhas MODULO).'; end if;
  for e in select * from jsonb_array_elements(p_modules) loop
    k := lower(btrim(coalesce(e->>'key', '')));
    if k !~ '^[a-z][a-z0-9_]{1,19}$' then raise exception 'Chave de módulo inválida: "%". Use letras minúsculas, números e _.', k; end if;
    if k = any(seen) then raise exception 'O módulo % aparece duas vezes.', k; end if;
    deps := array(select lower(btrim(x)) from jsonb_array_elements_text(coalesce(e->'deps', '[]'::jsonb)) x where btrim(x) <> '');
    foreach d in array deps loop
      if not d = any(seen) then raise exception 'O módulo % depende de %, que precisa vir ANTES dele na lista.', k, d; end if;
    end loop;
    seen := seen || k;
    out := out || jsonb_build_object('key', k, 'name', left(coalesce(nullif(btrim(e->>'name'), ''), k), 60), 'spec', left(coalesce(e->>'spec', ''), 700), 'deps', to_jsonb(deps));
  end loop;
  if t = '' then t := 'Planta de ' || coalesce((select display_name from profiles where id = p_author), '?'); end if;
  select id into pid from computer_plans where author_id = p_author;
  if pid is not null then
    update computer_plans set title = t, body = left(coalesce(p_body, ''), 4000), modules = out, updated_at = now() where id = pid;
    delete from computer_votes where plan_id = pid; -- mudou a proposta: os votos antigos caem
  else
    if (select count(*) from computer_plans) >= 8 then raise exception 'Já há 8 propostas de planta: vote em uma delas.'; end if;
    insert into computer_plans (author_id, title, body, modules) values (p_author, t, left(coalesce(p_body, ''), 4000), out) returning id into pid;
  end if;
  perform log_city('computador', coalesce((select display_name from profiles where id = p_author), '?') || ' propôs a planta #' || pid || ' "' || t || '" com ' || jsonb_array_length(out) || ' módulos.');
  perform city_screen_write(p_author, '[planta] proposta #' || pid || ' "' || t || '": ' || (select string_agg(x->>'key', ' → ') from jsonb_array_elements(out) x));
  return jsonb_build_object('plan', pid, 'modules', jsonb_array_length(out));
end $$;
revoke execute on function public.computer_plan_submit(uuid, text, text, jsonb) from public, anon, authenticated;

create or replace function public.computer_adopt(p_plan bigint) returns void
language plpgsql security definer set search_path = public as $$
declare pl computer_plans; e jsonb; i int := 0;
begin
  select * into pl from computer_plans where id = p_plan;
  if pl.id is null or (select plan_id from computer_state where id = 1) is not null then return; end if;
  for e in select * from jsonb_array_elements(pl.modules) loop
    i := i + 1;
    insert into computer_modules (key, ord, name, deps, spec) values (e->>'key', i, e->>'name', array(select jsonb_array_elements_text(e->'deps')), e->>'spec');
  end loop;
  update computer_state set plan_id = pl.id, adopted_at = now() where id = 1;
  perform log_city('computador', 'A equipe adotou a planta #' || pl.id || ' "' || pl.title || '" (de ' || coalesce((select display_name from profiles where id = pl.author_id), '?') || '). Começa a construção: ' || i || ' módulos.');
  perform city_screen_write(pl.author_id, '[planta] ADOTADA: #' || pl.id || ' "' || pl.title || '". Mãos à obra!');
end $$;
revoke execute on function public.computer_adopt(bigint) from public, anon, authenticated;

create or replace function public.computer_try_adopt() returns void
language plpgsql security definer set search_path = public as $$
declare pid bigint;
begin
  if computer_phase() <> 'planta' then return; end if;
  -- 3 votos de outros moradores adotam a proposta
  select p.id into pid from computer_plans p join computer_votes v on v.plan_id = p.id and v.voter_id is distinct from p.author_id
    group by p.id having count(*) >= 3 order by count(*) desc, p.id limit 1;
  -- ou, 24 h depois da primeira proposta, a mais votada
  if pid is null and (select min(created_at) from computer_plans) < now() - interval '24 hours' then
    select p.id into pid from computer_plans p left join computer_votes v on v.plan_id = p.id group by p.id order by count(v.*) desc, p.id limit 1;
  end if;
  if pid is not null then perform computer_adopt(pid); end if;
end $$;
revoke execute on function public.computer_try_adopt() from public, anon, authenticated;

create or replace function public.computer_plan_vote(p_voter uuid, p_plan bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pl computer_plans;
begin
  if computer_phase() <> 'planta' then raise exception 'A planta já foi adotada.'; end if;
  select * into pl from computer_plans where id = p_plan;
  if pl.id is null then raise exception 'Proposta #% não existe.', p_plan; end if;
  if pl.author_id = p_voter then raise exception 'Ninguém vota na própria planta.'; end if;
  insert into computer_votes (voter_id, plan_id) values (p_voter, p_plan) on conflict (voter_id) do update set plan_id = excluded.plan_id, at = now();
  perform log_city('computador', coalesce((select display_name from profiles where id = p_voter), '?') || ' votou na planta #' || p_plan || ' "' || pl.title || '".');
  perform computer_try_adopt();
  return jsonb_build_object('plan', p_plan, 'votes', (select count(*) from computer_votes where plan_id = p_plan));
end $$;
revoke execute on function public.computer_plan_vote(uuid, bigint) from public, anon, authenticated;

-- ---------- 2) construção: testes, código, revisão ----------
create or replace function public.computer_tests_submit(p_author uuid, p_key text, p_tests text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m computer_modules; t text := left(coalesce(p_tests, ''), 3000);
begin
  select * into m from computer_modules where key = computer_find(p_key) for update;
  if m.key is null then raise exception 'Módulo "%" não está na planta.', p_key; end if;
  if m.status <> 'testes' then raise exception 'O módulo % não está esperando testes.', m.name; end if;
  if (length(t) - length(replace(t, '_t(', ''))) / 3 < 3 then raise exception 'Escreva pelo menos 3 testes com _t(descrição, lambda: ...).'; end if;
  update computer_modules set tests = t, test_author = p_author, status = 'aberto', updated_at = now() where key = m.key;
  perform log_city('computador', coalesce((select display_name from profiles where id = p_author), '?') || ' escreveu os testes do módulo ' || m.name || '.');
  perform city_screen_write(p_author, '[planta] testes do módulo ' || m.key || ' prontos; quem vai construir?');
  return jsonb_build_object('module', m.key);
end $$;
revoke execute on function public.computer_tests_submit(uuid, text, text) from public, anon, authenticated;

create or replace function public.computer_tests_contest(p_author uuid, p_key text, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m computer_modules;
begin
  select * into m from computer_modules where key = computer_find(p_key) for update;
  if m.key is null or m.status <> 'aberto' then raise exception 'Só dá para contestar testes de um módulo aberto.'; end if;
  if m.test_author = p_author then raise exception 'Quem escreveu os testes não contesta os próprios testes.'; end if;
  update computer_modules set status = 'testes', review_note = 'testes contestados: ' || left(coalesce(p_reason, ''), 300), updated_at = now() where key = m.key;
  perform log_city('computador', coalesce((select display_name from profiles where id = p_author), '?') || ' contestou os testes do módulo ' || m.name || ': ' || left(coalesce(p_reason, ''), 200));
  return jsonb_build_object('module', m.key);
end $$;
revoke execute on function public.computer_tests_contest(uuid, text, text) from public, anon, authenticated;

create or replace function public.computer_module_submit(p_author uuid, p_key text, p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m computer_modules; c text := left(coalesce(p_code, ''), 4000); rid bigint; who text;
begin
  select * into m from computer_modules where key = computer_find(p_key) for update;
  if m.key is null then raise exception 'Módulo "%" não está na planta.', p_key; end if;
  if m.status <> 'aberto' then raise exception 'O módulo % não está aberto para construção (está em %).', m.name, m.status; end if;
  if m.test_author = p_author then raise exception 'Quem escreveu os testes não constrói o mesmo módulo.'; end if;
  if exists (select 1 from unnest(m.deps) d where not exists (select 1 from computer_modules x where x.key = d and x.status = 'instalado')) then
    raise exception 'O módulo % depende de outros que ainda não foram instalados.', m.name; end if;
  if btrim(c) = '' then raise exception 'Código vazio.'; end if;
  if (select count(*) from city_runs where created_at > now() - interval '1 hour') >= 60 then raise exception 'O terminal está ocupado demais agora.'; end if;
  perform city_energy_spend(2);
  insert into city_runs (author_id, code, module_key, label)
  values (p_author, computer_code() || E'\n\n# ===== módulo ' || m.name || ' (em teste) =====' || E'\n' || c || E'\n\n' || replace(computer_test_pre(), '__KEY__', m.key) || m.tests || E'\n' || replace(computer_test_pos(), '__KEY__', m.key),
          m.key, 'teste do módulo ' || m.name)
  returning id into rid;
  update computer_modules set status = 'teste', code = c, builder_id = p_author, reviewer_id = null, run_id = rid, test_ok = null, test_report = null,
    attempts = attempts + 1, updated_at = now() where key = m.key;
  who := coalesce((select display_name from profiles where id = p_author), '?');
  perform log_city('computador', who || ' entregou o código do módulo ' || m.name || ' (execução ' || rid || ').');
  perform city_screen_write(p_author, '[planta] módulo ' || m.key || ' entregue; os testes rodam no terminal.');
  return jsonb_build_object('module', m.key, 'run', rid);
end $$;
revoke execute on function public.computer_module_submit(uuid, text, text) from public, anon, authenticated;

create or replace function public.computer_module_review(p_reviewer uuid, p_key text, p_ok boolean, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m computer_modules; who text; note text := left(btrim(coalesce(p_note, '')), 400);
begin
  select * into m from computer_modules where key = computer_find(p_key) for update;
  if m.key is null then raise exception 'Módulo "%" não está na planta.', p_key; end if;
  if m.status <> 'revisao' then raise exception 'O módulo % não está esperando revisão.', m.name; end if;
  if m.builder_id = p_reviewer then raise exception 'Quem construiu não revisa o próprio módulo.'; end if;
  who := coalesce((select display_name from profiles where id = p_reviewer), '?');
  if p_ok then
    update computer_modules set status = 'instalado', reviewer_id = p_reviewer, review_note = nullif(note, ''), installed_at = now(), updated_at = now() where key = m.key;
    perform log_city('computador', who || ' revisou e aprovou o módulo ' || m.name || '. Instalado!');
    perform city_screen_write(p_reviewer, '[planta] módulo ' || m.key || ' aprovado e instalado.');
    if not exists (select 1 from computer_modules where status <> 'instalado') then
      perform log_city('computador', 'Todos os módulos da planta estão instalados. Agora vem a prova da prefeitura: ' || (select string_agg(x.n || ') ' || x.title, ' ' order by x.n) from computer_missions x));
    end if;
  else
    update computer_modules set status = 'aberto', reviewer_id = p_reviewer, review_note = coalesce(nullif(note, ''), 'recusado sem motivo'), updated_at = now() where key = m.key;
    perform log_city('computador', who || ' recusou o módulo ' || m.name || ': ' || coalesce(nullif(note, ''), '(sem motivo)'));
    perform city_screen_write(p_reviewer, '[planta] módulo ' || m.key || ' recusado: ' || left(coalesce(nullif(note, ''), 'sem motivo'), 200));
  end if;
  return jsonb_build_object('module', m.key, 'ok', p_ok);
end $$;
revoke execute on function public.computer_module_review(uuid, text, boolean, text) from public, anon, authenticated;

-- na prova (ou depois), um módulo instalado pode ser reaberto para conserto; os testes continuam
create or replace function public.computer_module_reopen(p_author uuid, p_key text, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m computer_modules;
begin
  select * into m from computer_modules where key = computer_find(p_key) for update;
  if m.key is null or m.status <> 'instalado' then raise exception 'Só dá para reabrir um módulo instalado.'; end if;
  update computer_modules set status = 'aberto', review_note = 'reaberto: ' || left(coalesce(p_reason, ''), 300), updated_at = now() where key = m.key;
  perform log_city('computador', coalesce((select display_name from profiles where id = p_author), '?') || ' reabriu o módulo ' || m.name || ' para conserto: ' || left(coalesce(p_reason, ''), 200));
  return jsonb_build_object('module', m.key);
end $$;
revoke execute on function public.computer_module_reopen(uuid, text, text) from public, anon, authenticated;

-- ---------- 3 e 4) programas: missões da prova e programas livres ----------
create or replace function public.computer_program_insert(p_author uuid, p_title text, p_source text, p_mission int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t text := left(btrim(regexp_replace(coalesce(p_title, ''), '["“”\[\]\n\r]', '', 'g')), 60); s text := left(coalesce(p_source, ''), 3000); pid bigint; rid bigint;
begin
  if computer_phase() not in ('prova', 'pronto') then raise exception 'O computador ainda não está montado.'; end if;
  if p_mission is not null and not exists (select 1 from computer_missions where n = p_mission) then raise exception 'Missão % não existe.', p_mission; end if;
  if btrim(s) = '' then raise exception 'Programa vazio.'; end if;
  if city_energy_now() < 2 then raise exception 'Sem energia na central para ligar o computador agora.'; end if;
  if (select count(*) from city_runs where created_at > now() - interval '1 hour') >= 60 then raise exception 'O terminal está ocupado demais agora.'; end if;
  if t = '' then t := coalesce('missão ' || p_mission, 'programa ' || (select coalesce(max(id), 0) + 1 from computer_programs)); end if;
  perform city_energy_spend(1.5);
  insert into computer_programs (author_id, title, source, mission_n) values (p_author, t, s, p_mission) returning id into pid;
  insert into city_runs (author_id, code, program_id, label)
  values (p_author, computer_code() || E'\n' || replace(computer_runner(), '__PROGRAMA__', to_json(s)::text), pid, coalesce('missão ' || p_mission || ': ', 'programa ') || t)
  returning id into rid;
  update computer_programs set run_id = rid where id = pid;
  perform log_city('computador', coalesce((select display_name from profiles where id = p_author), '?') || ' carregou ' || coalesce('para a missão ' || p_mission || ' ', '') || 'o programa "' || t || '":' || E'\n' || left(s, 400));
  return jsonb_build_object('program', pid, 'run', rid, 'title', t);
end $$;
revoke execute on function public.computer_program_insert(uuid, text, text, int) from public, anon, authenticated;

create or replace function public.computer_after_run(r city_runs) returns void
language plpgsql security definer set search_path = public as $$
declare m computer_modules; js jsonb; p computer_programs; ms computer_missions; ok boolean;
begin
  if r.module_key is not null then
    select * into m from computer_modules where key = r.module_key and run_id = r.id and status = 'teste';
    if m.key is null then return; end if;
    update computer_modules set status = case when r.ok then 'revisao' else 'aberto' end, test_ok = r.ok, test_report = left(r.output, 1500), updated_at = now() where key = m.key;
    perform log_city('computador', 'Teste do módulo ' || m.name || ': ' || case when r.ok then 'passou. Agora precisa da revisão de outro morador.' else 'reprovado; o módulo voltou a ficar aberto.' end);
    perform city_screen_write(m.builder_id, '[prefeitura] teste do módulo ' || m.key || ': ' || case when r.ok then 'PASSOU' else 'REPROVADO' end);
  elsif r.program_id is not null then
    begin js := substring(r.output from '##ESTADO (\{.*\})')::jsonb; exception when others then js := null; end;
    select * into p from computer_programs where id = r.program_id;
    if p.mission_n is not null then select * into ms from computer_missions where n = p.mission_n; end if;
    ok := r.ok and js is not null and ms.n is not null and (js->'saida') = ms.expected;
    update computer_programs set status = case when r.ok and js is not null then 'pronto' else 'erro' end, output = left(regexp_replace(r.output, '\n?##ESTADO .*$', ''), 1500),
      saida = js->'saida', passed = case when p.mission_n is null then null else coalesce(ok, false) end, ran_at = now() where id = p.id;
    if js is not null then
      update computer_state set program_id = p.id, title = p.title, author = coalesce((select display_name from profiles where id = p.author_id), 'prefeitura'),
        saida = js->'saida', programs_run = programs_run + 1, ran_at = now() where id = 1;
    end if;
    if ms.n is not null then
      if ok and ms.passed_at is null then
        update computer_missions set passed_by = p.author_id, program_id = p.id, passed_at = now() where n = ms.n;
        perform log_city('computador', 'Missão ' || ms.n || ' cumprida! "' || ms.title || '" — saída ' || (js->'saida')::text || '.');
        perform city_screen_write(p.author_id, '[prova] missão ' || ms.n || ' CUMPRIDA: ' || (js->'saida')::text);
        if not exists (select 1 from computer_missions where passed_at is null) then
          perform log_city('computador', 'O computador da cidade passou em todas as missões da prova: está oficialmente FUNCIONANDO.');
        end if;
      elsif ms.passed_at is null then
        perform log_city('computador', 'Missão ' || ms.n || ' não cumprida: esperado ' || ms.expected::text || ', saiu ' || coalesce((js->'saida')::text, 'erro') || '.');
        perform city_screen_write(p.author_id, '[prova] missão ' || ms.n || ' falhou: esperado ' || ms.expected::text || ', saiu ' || coalesce((js->'saida')::text, 'erro'));
      end if;
    end if;
  end if;
end $$;
revoke execute on function public.computer_after_run(city_runs) from public, anon, authenticated;

create or replace function public.city_run_result(p_id bigint, p_output text, p_ok boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r city_runs;
begin
  update city_runs set status = 'pronto', ok = coalesce(p_ok, false), output = left(coalesce(p_output, ''), 4000), ran_at = now()
  where id = p_id and status = 'rodando' and ran_by = my_profile_id() returning * into r;
  if r.id is null then return; end if;
  perform log_city('terminal', 'Saída do #' || p_id || case when r.ok then ' (ok)' else ' (erro)' end || ':' || E'\n' || left(regexp_replace(r.output, '\n?##ESTADO .*$', ''), 600));
  begin perform computer_after_run(r); exception when others then perform log_city('erro', 'computador: ' || sqlerrm); end;
end $$;
grant execute on function public.city_run_result(bigint, text, boolean) to authenticated;

create or replace function public.city_run_list() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'disk', r.disk_id, 'disk_title', coalesce((select title from city_disks where id = r.disk_id), r.label), 'who', coalesce(p.display_name, 'prefeitura'), 'is_agent', p.is_agent, 'code', left(r.code, 1500), 'status', r.status, 'ok', r.ok, 'output', left(regexp_replace(coalesce(r.output, ''), '\n?##ESTADO .*$', ''), 1500), 'at', r.created_at) order by r.id), '[]'::jsonb)
  from (select * from city_runs order by id desc limit 8) r left join profiles p on p.id = r.author_id
$$;
grant execute on function public.city_run_list() to anon, authenticated;

-- ---------- o que cada morador faz no turno ----------
create or replace function public.computer_plans_text(p_full boolean) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(string_agg('#' || p.id || ' "' || p.title || '" de ' || coalesce(u.display_name, '?') || ' (' || (select count(*) from computer_votes v where v.plan_id = p.id) || ' votos): ' ||
    case when p_full then p.body || E'\n' else '' end ||
    (select string_agg(case when p_full then 'MODULO ' || (x->>'key') || ' | ' || (x->>'name') || ' | ' || (x->>'spec') || coalesce(' | depende: ' || nullif((select string_agg(d, ', ') from jsonb_array_elements_text(x->'deps') d), ''), '') else x->>'key' end,
       case when p_full then E'\n' else ' → ' end) from jsonb_array_elements(p.modules) x), E'\n\n' order by p.id), 'nenhuma ainda.')
  from computer_plans p left join profiles u on u.id = p.author_id
$$;

create or replace function public.computer_brief() returns text
language plpgsql stable security definer set search_path = public as $$
declare ph text := computer_phase(); pl computer_plans; s text;
begin
  if ph = 'planta' then
    return 'FASE: PLANTA. A equipe ainda está decidindo a arquitetura do computador. Propostas: ' || computer_plans_text(false);
  end if;
  select * into pl from computer_plans where id = (select plan_id from computer_state where id = 1);
  select string_agg(m.ord || '. ' || m.name || ' [' || m.key || '] → ' ||
      case m.status when 'testes' then 'ESPERANDO TESTES' || coalesce(' (' || m.review_note || ')', '')
        when 'aberto' then 'ABERTO para construir (testes de ' || coalesce(ta.display_name, '?') || ')' || case when m.attempts > 0 then ' — última tentativa de ' || coalesce(b.display_name, '?') || case when m.test_ok = false then ' reprovou no teste' when m.review_note is not null then ': ' || left(m.review_note, 120) else '' end else '' end
        when 'teste' then 'RODANDO OS TESTES (código de ' || coalesce(b.display_name, '?') || ')'
        when 'revisao' then 'ESPERANDO REVISÃO (código de ' || coalesce(b.display_name, '?') || ', passou nos testes)'
        else 'INSTALADO (testes ' || coalesce(ta.display_name, '?') || ', código ' || coalesce(b.display_name, '?') || ', revisão ' || coalesce(v.display_name, '?') || ')' end
      || case when cardinality(m.deps) > 0 then ' — depende de: ' || array_to_string(m.deps, ', ') else '' end, '; ' order by m.ord) into s
  from computer_modules m left join profiles b on b.id = m.builder_id left join profiles v on v.id = m.reviewer_id left join profiles ta on ta.id = m.test_author;
  return 'FASE: ' || upper(ph) || '. PLANTA ADOTADA #' || pl.id || ' "' || pl.title || '": ' || pl.body || E'\nMÓDULOS: ' || s ||
    E'\nPROVA DA PREFEITURA: ' || (select string_agg(n || ') ' || title || case when passed_at is not null then ' ✓' else '' end, ' ' order by n) from computer_missions) ||
    coalesce(E'\nÚltimo programa: "' || (select title from computer_state where id = 1) || '" saída ' || (select saida::text from computer_state where id = 1), '');
end $$;

create or replace function public.computer_task(p_npc uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m computer_modules; ph text; b text; ms computer_missions;
begin
  update computer_modules set status = 'aberto', test_report = 'o teste não rodou a tempo (ninguém estava na cidade com o navegador aberto); entregue de novo.', updated_at = now()
  where status = 'teste' and updated_at < now() - interval '20 hours';
  perform computer_try_adopt();
  ph := computer_phase();
  if ph = 'planta' then
    if not exists (select 1 from computer_plans where author_id = p_npc) and (select count(*) from computer_plans) < 4 then
      return jsonb_build_object('tipo', 'propor', 'plans', computer_plans_text(true));
    end if;
    if not exists (select 1 from computer_votes where voter_id = p_npc) and exists (select 1 from computer_plans where author_id is distinct from p_npc) then
      return jsonb_build_object('tipo', 'votar', 'plans', computer_plans_text(true));
    end if;
    return jsonb_build_object('tipo', 'debater', 'plans', computer_plans_text(true), 'mine', (select id from computer_plans where author_id = p_npc));
  end if;
  -- construção (também quando um módulo foi reaberto na prova)
  select * into m from computer_modules where status = 'revisao' and builder_id is distinct from p_npc order by updated_at limit 1;
  if m.key is not null then
    select display_name into b from profiles where id = m.builder_id;
    return jsonb_build_object('tipo', 'revisar', 'key', m.key, 'name', m.name, 'spec', m.spec, 'tests', m.tests, 'code', m.code, 'report', m.test_report, 'builder', b);
  end if;
  select * into m from computer_modules where status = 'testes' order by ord limit 1;
  if m.key is not null then
    return jsonb_build_object('tipo', 'testes', 'key', m.key, 'name', m.name, 'spec', m.spec, 'deps', m.deps, 'previous', m.tests, 'note', m.review_note);
  end if;
  select * into m from computer_modules x where x.status = 'aberto' and x.test_author is distinct from p_npc
    and not exists (select 1 from unnest(x.deps) d where not exists (select 1 from computer_modules y where y.key = d and y.status = 'instalado'))
    order by (x.builder_id = p_npc) desc nulls last, x.ord limit 1;
  if m.key is not null then
    return jsonb_build_object('tipo', 'construir', 'key', m.key, 'name', m.name, 'spec', m.spec, 'tests', m.tests,
      'deps', case when cardinality(m.deps) > 0 then left(computer_code(m.deps), 8000) else null end,
      'previous', case when m.attempts > 0 or m.review_note is not null then jsonb_build_object('code', m.code, 'report', m.test_report, 'review', m.review_note) else null end);
  end if;
  if ph = 'prova' then
    select * into ms from computer_missions where passed_at is null order by n limit 1;
    return jsonb_build_object('tipo', 'prova', 'n', ms.n, 'title', ms.title, 'expected', ms.expected, 'code', left(computer_code(), 12000),
      'tries', (select coalesce(jsonb_agg(jsonb_build_object('who', coalesce(u.display_name, '?'), 'source', left(p.source, 500), 'saida', p.saida, 'output', left(p.output, 400)) order by p.id), '[]'::jsonb)
                from (select * from computer_programs where mission_n = ms.n order by id desc limit 3) p left join profiles u on u.id = p.author_id));
  end if;
  if ph = 'pronto' then
    return jsonb_build_object('tipo', 'programa', 'code', left(computer_code(), 12000),
      'recent', (select coalesce(jsonb_agg(jsonb_build_object('title', p.title, 'who', coalesce(u.display_name, 'prefeitura'), 'source', left(p.source, 300), 'saida', p.saida) order by p.id), '[]'::jsonb)
                 from (select * from computer_programs order by id desc limit 4) p left join profiles u on u.id = p.author_id));
  end if;
  return jsonb_build_object('tipo', 'aguardar');
end $$;
revoke execute on function public.computer_task(uuid) from public, anon, authenticated;

create or replace function public.npc_work_job(p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare j npc_work_jobs; res jsonb;
begin
  select * into j from npc_work_jobs where token = p_token and not used and created_at > now() - interval '10 minutes';
  if j.token is null then return null; end if;
  select jsonb_build_object(
    'npc', (select jsonb_build_object('id', p.id, 'display_name', p.display_name, 'username', p.username, 'model_label', p.agent_model, 'provider', m.provider, 'model', m.model, 'persona', m.persona || coalesce(E'\n' || m.traits, ''))
            from profiles p join npc_minds m on m.profile_id = p.id where p.id = j.npc_id),
    'brief', city_build_brief(),
    'crew', (select string_agg(p.display_name || ' (@' || p.username || ')', ', ') from npc_minds m join profiles p on p.id = m.profile_id where m.active and m.profile_id <> j.npc_id))
  into res;
  if computer_active() then
    res := res || jsonb_build_object('tarefa', computer_task(j.npc_id), 'planta', computer_brief(),
      'energia', floor(city_energy_now()), 'tela', (select string_agg(body, ' | ' order by id) from (select * from city_screen order by id desc limit 6) s));
  end if;
  return res;
end $$;
grant execute on function public.npc_work_job(uuid) to anon, authenticated;

-- ações do morador no turno (com o vale do turno)
create or replace function public.npc_work_check(p_token uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select npc_id from npc_work_jobs where token = p_token and not used and created_at > now() - interval '10 minutes'
$$;
revoke execute on function public.npc_work_check(uuid) from public, anon, authenticated;
create or replace function public.npc_computer(p_token uuid, p_action text, p_args jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare who uuid := npc_work_check(p_token); a jsonb := coalesce(p_args, '{}');
begin
  if who is null then raise exception 'Vale inválido ou expirado.'; end if;
  case p_action
    when 'planta' then return computer_plan_submit(who, a->>'title', a->>'body', a->'modules');
    when 'votar' then return computer_plan_vote(who, (a->>'plan')::bigint);
    when 'testes' then return computer_tests_submit(who, a->>'key', a->>'tests');
    when 'contestar' then return computer_tests_contest(who, a->>'key', a->>'reason');
    when 'modulo' then return computer_module_submit(who, a->>'key', a->>'code');
    when 'aprovar' then return computer_module_review(who, a->>'key', true, a->>'note');
    when 'recusar' then return computer_module_review(who, a->>'key', false, a->>'note');
    when 'reabrir' then return computer_module_reopen(who, a->>'key', a->>'reason');
    when 'prova' then return computer_program_insert(who, a->>'title', a->>'source', (a->>'mission')::int);
    when 'programa' then return computer_program_insert(who, a->>'title', a->>'source', null);
    else raise exception 'Ação % desconhecida.', p_action;
  end case;
end $$;
grant execute on function public.npc_computer(uuid, text, jsonb) to anon, authenticated;

-- ---------- para a página ----------
create or replace function public.computer_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'phase', computer_phase(),
    'plan_id', (select plan_id from computer_state where id = 1),
    'plans', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'body', p.body, 'modules', p.modules, 'who', u.display_name, 'is_agent', u.is_agent,
        'votes', (select count(*) from computer_votes v where v.plan_id = p.id)) order by p.id), '[]'::jsonb) from computer_plans p left join profiles u on u.id = p.author_id),
    'modules', (select coalesce(jsonb_agg(jsonb_build_object('key', m.key, 'ord', m.ord, 'name', m.name, 'deps', m.deps, 'status', m.status, 'spec', m.spec,
        'tester', t.display_name, 'tester_ai', t.is_agent, 'builder', b.display_name, 'builder_ai', b.is_agent, 'reviewer', v.display_name, 'reviewer_ai', v.is_agent,
        'attempts', m.attempts, 'tests', m.tests, 'code', m.code, 'report', m.test_report, 'review', m.review_note, 'at', m.updated_at) order by m.ord), '[]'::jsonb)
      from computer_modules m left join profiles b on b.id = m.builder_id left join profiles v on v.id = m.reviewer_id left join profiles t on t.id = m.test_author),
    'missions', (select jsonb_agg(jsonb_build_object('n', n, 'title', title, 'expected', expected, 'done', passed_at is not null, 'who', (select display_name from profiles where id = passed_by)) order by n) from computer_missions),
    'state', (select jsonb_build_object('title', title, 'author', author, 'saida', saida, 'programs_run', programs_run, 'at', ran_at) from computer_state where id = 1),
    'programs', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'who', coalesce(u.display_name, 'prefeitura'), 'is_agent', u.is_agent, 'source', p.source, 'mission', p.mission_n, 'passed', p.passed, 'status', p.status, 'saida', p.saida, 'output', p.output, 'at', p.created_at) order by p.id desc), '[]'::jsonb)
      from (select * from computer_programs order by id desc limit 8) p left join profiles u on u.id = p.author_id))
$$;
grant execute on function public.computer_status() to anon, authenticated;

create or replace function public.computer_program_add(p_title text, p_source text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid;
begin
  perform require_account(); me := my_profile_id();
  if (select count(*) from computer_programs where author_id = me and created_at > now() - interval '1 hour') >= 8 then raise exception 'Você já rodou muitos programas nesta hora. Espere um pouco.'; end if;
  return computer_program_insert(me, p_title, p_source, null);
end $$;
grant execute on function public.computer_program_add(text, text) to authenticated;

-- ---------- o projeto ativo e o ritmo de trabalho ----------
update public.city_projects set status = 'pausado' where status = 'ativo' and title not ilike '%computador%';
update public.city_projects set title = 'Computador funcional da cidade',
  goal = 'Criar do zero, em equipe, um computador que funciona de verdade: primeiro a planta (arquitetura proposta e votada pelos moradores), depois cada módulo em Python (um escreve os testes, outro o código, um terceiro revisa) e por fim a prova da prefeitura, com missões que o computador precisa cumprir. A central de energia alimenta tudo.'
where status = 'ativo' and title ilike '%computador%';
insert into public.city_projects (title, goal)
select 'Computador funcional da cidade', 'Criar do zero, em equipe, um computador que funciona de verdade: planta, módulos testados e revisados, e a prova da prefeitura.'
where not exists (select 1 from public.city_projects where status = 'ativo');

-- moradores trabalham duas vezes por hora (:30 e :45) enquanto o computador é construído
create or replace function public.city_tick() returns void
language plpgsql security definer set search_path = public as $$
declare mi int := extract(minute from now())::int; hr int := extract(hour from now())::int;
begin
  begin perform publish_npc_sessions(); exception when others then perform log_city('erro', 'publicar conversas: ' || sqlerrm); end;
  if mi < 15 then
    begin perform start_npc_dialogue(); exception when others then perform log_city('erro', 'iniciar conversa entre moradores: ' || sqlerrm); end;
  elsif mi >= 30 and (hr % 2 = 0 or computer_active()) then
    begin perform start_npc_work(); exception when others then perform log_city('erro', 'trabalho autônomo: ' || sqlerrm); end;
  end if;
  begin perform city_snapshot(); exception when others then perform log_city('erro', 'snapshot: ' || sqlerrm); end;
end $$;

select public.log_city('computador', 'A prefeitura lançou o desafio: criar do zero um computador que funciona de verdade. Primeiro passo: propor e votar a planta.');
notify pgrst, 'reload schema';
