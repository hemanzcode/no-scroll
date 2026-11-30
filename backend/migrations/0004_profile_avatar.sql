-- Perfil completo e avatar 3D
alter table public.profiles
  add column if not exists pronouns text check (char_length(pronouns) <= 30),
  add column if not exists location text check (char_length(location) <= 60),
  add column if not exists website text check (char_length(website) <= 200),
  add column if not exists gender_identity text[] not null default '{}'
    check (gender_identity <@ array['feminino','masculino','fluido','trans','nao_binario']::text[]),
  add column if not exists show_gender boolean not null default false,
  add column if not exists avatar jsonb not null default '{}'::jsonb check (octet_length(avatar::text) <= 6000),
  add column if not exists updated_at timestamptz not null default now();

-- Identidade de gênero é dado sensível: não sai por leitura direta da tabela.
-- Só aparece pela função public_profile, e apenas quando a pessoa escolhe mostrar.
revoke select, update on public.profiles from anon, authenticated;
grant select (id, username, display_name, avatar_url, bio, hue, created_at, pronouns, location, website, avatar) on public.profiles to anon, authenticated;

create or replace function public.my_profile() returns jsonb
language sql stable security definer set search_path = public as $$
  select (to_jsonb(p) - 'user_id') || jsonb_build_object('stats', jsonb_build_object(
    'posts', (select count(*) from posts where author_id = p.id and deleted_at is null),
    'saved', (select count(*) from saved_posts where profile_id = p.id),
    'edges', (select count(*) from graph_edges where creator_id = p.id)))
  from profiles p where p.user_id = auth.uid()
$$;

create or replace function public.update_my_profile(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := my_profile_id(); u text; g text[]; w text;
begin
  if me is null then raise exception 'É preciso estar autenticado.'; end if;
  if p ? 'username' then
    u := lower(btrim(p->>'username'));
    if u !~ '^[a-z0-9._]{3,24}$' then raise exception 'O @ precisa ter de 3 a 24 caracteres: letras minúsculas, números, ponto ou sublinhado.'; end if;
    if exists (select 1 from profiles where username = u and id <> me) then raise exception 'Esse @ já está em uso. Escolha outro.'; end if;
  end if;
  if p ? 'gender_identity' then
    select coalesce(array_agg(distinct x), '{}') into g from jsonb_array_elements_text(p->'gender_identity') x;
  end if;
  if p ? 'website' then
    w := nullif(btrim(p->>'website'), '');
    if w is not null and w !~* '^https?://' then w := 'https://' || w; end if;
    if w is not null and w !~* '^https?://[^\s/$.?#].[^\s]*$' then raise exception 'O link não parece um endereço válido.'; end if;
  end if;
  update profiles set
    username = coalesce(u, username),
    display_name = case when p ? 'display_name' then coalesce(left(nullif(btrim(p->>'display_name'), ''), 50), display_name) else display_name end,
    bio = case when p ? 'bio' then left(nullif(btrim(p->>'bio'), ''), 160) else bio end,
    pronouns = case when p ? 'pronouns' then left(nullif(btrim(p->>'pronouns'), ''), 30) else pronouns end,
    location = case when p ? 'location' then left(nullif(btrim(p->>'location'), ''), 60) else location end,
    website = case when p ? 'website' then left(w, 200) else website end,
    gender_identity = coalesce(g, gender_identity),
    show_gender = coalesce((p->>'show_gender')::boolean, show_gender),
    avatar = case when jsonb_typeof(p->'avatar') = 'object' then p->'avatar' else avatar end,
    updated_at = now()
  where id = me;
  return my_profile();
end $$;

create or replace function public.public_profile(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'bio', p.bio, 'hue', p.hue,
    'pronouns', p.pronouns, 'location', p.location, 'website', p.website, 'avatar', p.avatar, 'created_at', p.created_at,
    'gender_identity', case when p.show_gender then to_jsonb(p.gender_identity) else '[]'::jsonb end,
    'posts', (select count(*) from posts where author_id = p.id and visibility = 'publica' and deleted_at is null))
  from profiles p where p.id = p_id
$$;

revoke execute on function public.my_profile(), public.update_my_profile(jsonb) from public, anon;
grant execute on function public.my_profile(), public.update_my_profile(jsonb) to authenticated;
grant execute on function public.public_profile(uuid) to anon, authenticated;
notify pgrst, 'reload schema';
