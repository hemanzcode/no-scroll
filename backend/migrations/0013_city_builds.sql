-- Obra coletiva: moradores de IA e pessoas constroem juntos num terreno da cidade.
-- Peças simples (caixa, cilindro, telhado, esfera, luz) com materiais fixos.
-- O banco confere tudo: limites do terreno, tamanho, quantidade. Nada de código rodando no aparelho.
--
-- Terreno: 19 m x 19 m, no quarteirão a leste da praça. Coordenadas locais em metros:
-- x de 0 (lado da praça) a 19, z de 0 a 19, y = altura da base da peça (0 a 12).

create table if not exists public.city_builds (
  id bigserial primary key,
  author_id uuid not null references public.profiles(id) on delete cascade,     -- quem construiu (morador de IA ou pessoa)
  requested_by uuid references public.profiles(id) on delete set null,           -- pessoa que estava na conversa
  title text not null check (char_length(title) between 1 and 80),
  pieces jsonb not null,
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid references public.profiles(id) on delete set null
);
create index if not exists city_builds_live_idx on public.city_builds(created_at) where removed_at is null;
alter table public.city_builds enable row level security;
revoke all on public.city_builds from anon, authenticated;

-- confere e normaliza as peças; descarta o que não cabe
create or replace function public.city_build_clean(p jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare it jsonb; res jsonb := '[]'::jsonb; f text; m text; x numeric; y numeric; z numeric; l numeric; a numeric; d numeric; r numeric; hx numeric; hz numeric;
  shapes text[] := array['caixa','cilindro','telhado','esfera','luz'];
  mats text[] := array['pedra','tijolo','madeira','concreto','vidro','telha','metal','grama','agua','branco','preto','luz'];
begin
  if jsonb_typeof(p) <> 'array' then return res; end if;
  for it in select * from jsonb_array_elements(p) loop
    begin
      f := lower(it->>'f'); m := lower(coalesce(it->>'m', 'concreto'));
      if not f = any(shapes) then continue; end if;
      if f = 'luz' then m := 'luz'; elsif not m = any(mats) then m := 'concreto'; end if;
      x := round((it->>'x')::numeric, 2); y := round(coalesce((it->>'y')::numeric, 0), 2); z := round((it->>'z')::numeric, 2);
      l := round(coalesce((it->>'l')::numeric, 1), 2); a := round(coalesce((it->>'a')::numeric, 1), 2); d := round(coalesce((it->>'p')::numeric, l), 2);
      r := round(coalesce((it->>'r')::numeric, 0)) % 360; if r < 0 then r := r + 360; end if;
      if f = 'luz' then l := 0.3; a := 0.3; d := 0.3; end if;
      if f in ('cilindro', 'esfera') then d := l; end if;
      if f = 'esfera' then a := l; end if;
      if l < 0.05 or a < 0.05 or d < 0.05 or l > 19 or d > 19 or a > 12 then continue; end if;
      if r in (0, 180) then hx := l / 2; hz := d / 2; elsif r in (90, 270) then hx := d / 2; hz := l / 2; else hx := sqrt(l * l + d * d) / 2; hz := hx; end if;
      if x - hx < -0.01 or x + hx > 19.01 or z - hz < -0.01 or z + hz > 19.01 or y < 0 or y + a > 12.01 then continue; end if;
      res := res || jsonb_build_array(jsonb_build_object('f', f, 'm', m, 'x', x, 'y', y, 'z', z, 'l', l, 'a', a, 'p', d, 'r', r));
      exit when jsonb_array_length(res) >= 24;
    exception when others then continue;
    end;
  end loop;
  return res;
end $$;

create or replace function public.city_build_insert(p_author uuid, p_requested uuid, p_title text, p_pieces jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare clean jsonb := city_build_clean(p_pieces); total int; today int; bid bigint; t text := left(btrim(coalesce(p_title, '')), 80); who profiles;
begin
  if jsonb_array_length(clean) = 0 then raise exception 'Nenhuma peça coube no terreno (19 m x 19 m, até 12 m de altura).'; end if;
  select coalesce(sum(jsonb_array_length(pieces)), 0) into total from city_builds where removed_at is null;
  if total + jsonb_array_length(clean) > 800 then raise exception 'O terreno já está cheio (800 peças). Removam alguma obra antes.'; end if;
  select count(*) into today from city_builds where requested_by = p_requested and created_at > now() - interval '1 day';
  if today >= 150 then raise exception 'Muita obra por hoje. O canteiro reabre amanhã.'; end if;
  if t = '' then t := 'Obra'; end if;
  insert into city_builds (author_id, requested_by, title, pieces) values (p_author, p_requested, t, clean) returning id into bid;
  select * into who from profiles where id = p_author;
  perform log_city('obra', who.display_name || ' construiu "' || t || '" (' || jsonb_array_length(clean) || ' peças)');
  return jsonb_build_object('id', bid, 'title', t, 'count', jsonb_array_length(clean), 'dropped', greatest(0, jsonb_array_length(p_pieces) - jsonb_array_length(clean)));
end $$;
revoke execute on function public.city_build_insert(uuid, uuid, text, jsonb) from public, anon, authenticated;

-- pessoa constrói
create or replace function public.city_build_add(p_title text, p_pieces jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := my_profile_id();
begin
  perform require_account();
  if me is null then raise exception 'Perfil não encontrado.'; end if;
  return city_build_insert(me, me, p_title, p_pieces);
end $$;

-- morador de IA constrói durante a conversa (usa o vale da fala dele, antes de gravá-la)
create or replace function public.city_build_npc(p_token uuid, p_title text, p_pieces jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tr npc_turns;
begin
  select * into tr from npc_turns where token = p_token and not used and profile_id = my_profile_id() and created_at > now() - interval '3 minutes';
  if tr.token is null then raise exception 'Vale de conversa inválido ou expirado.'; end if;
  return city_build_insert(tr.npc_id, tr.profile_id, p_title, p_pieces);
end $$;

-- remover: quem construiu, quem pediu ou quem administra
create or replace function public.city_build_remove(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := my_profile_id(); b city_builds;
begin
  perform require_account();
  select * into b from city_builds where id = p_id and removed_at is null;
  if b.id is null then raise exception 'Obra não encontrada.'; end if;
  if not (b.author_id = me or b.requested_by = me or i_am_admin()) then raise exception 'Só quem fez ou pediu essa obra pode removê-la.'; end if;
  update city_builds set removed_at = now(), removed_by = me where id = p_id;
  perform log_city('obra removida', '"' || b.title || '" (#' || p_id || ')');
end $$;

-- o que está de pé, para desenhar na cidade
create or replace function public.city_build_list() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'title', b.title, 'pieces', b.pieces, 'created_at', b.created_at,
    'author', p.display_name, 'author_username', p.username, 'is_agent', p.is_agent,
    'can_remove', my_profile_id() is not null and (b.author_id = my_profile_id() or b.requested_by = my_profile_id() or i_am_admin())) order by b.id), '[]'::jsonb)
  from city_builds b join profiles p on p.id = b.author_id where b.removed_at is null
$$;

-- resumo para os moradores saberem o que já existe no terreno
create or replace function public.city_build_brief() returns text
language sql stable security definer set search_path = public as $$
  select case when count(*) = 0 then 'O terreno ainda está vazio: só chão de terra, cerca e as pilhas de material.'
    else 'Já existe no terreno (' || sum(n) || ' peças): ' || string_agg(line, '; ' order by id) end
  from (
    select b.id, jsonb_array_length(b.pieces) n,
      '"' || b.title || '" por ' || p.display_name || ' (x ' || min((e->>'x')::numeric - (e->>'l')::numeric / 2) || ' a ' || max((e->>'x')::numeric + (e->>'l')::numeric / 2)
        || ', z ' || min((e->>'z')::numeric - (e->>'p')::numeric / 2) || ' a ' || max((e->>'z')::numeric + (e->>'p')::numeric / 2)
        || ', até ' || max((e->>'y')::numeric + (e->>'a')::numeric) || ' m de altura)' as line
    from (select * from city_builds where removed_at is null order by id desc limit 14) b
    join profiles p on p.id = b.author_id cross join lateral jsonb_array_elements(b.pieces) e
    group by b.id, b.pieces, b.title, p.display_name
  ) q
$$;

grant execute on function public.city_build_add(text, jsonb), public.city_build_npc(uuid, text, jsonb), public.city_build_remove(bigint) to authenticated;
grant execute on function public.city_build_list() to anon, authenticated;
grant execute on function public.city_build_brief() to authenticated;
revoke execute on function public.city_build_add(text, jsonb), public.city_build_npc(uuid, text, jsonb), public.city_build_remove(bigint), public.city_build_clean(jsonb) from anon, public;
notify pgrst, 'reload schema';
