-- Assuntos escritos pela pessoa: reaproveita o existente (ignorando acentos e maiúsculas) ou cria um novo.
create or replace function public.ensure_topic(p_name text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')); k text; t topics;
begin
  if auth.uid() is null then raise exception 'É preciso estar autenticado.'; end if;
  if char_length(n) < 2 or char_length(n) > 40 then raise exception 'O assunto precisa ter entre 2 e 40 caracteres.'; end if;
  select * into t from topics where lower(extensions.unaccent(name)) = lower(extensions.unaccent(n)) limit 1;
  if found then return to_jsonb(t); end if;
  k := btrim(left(regexp_replace(lower(extensions.unaccent(n)), '[^a-z0-9]+', '-', 'g'), 40), '-');
  if k = '' then k := 'assunto'; end if;
  if exists (select 1 from topics where id = k) then k := k || '-' || substr(md5(random()::text), 1, 4); end if;
  insert into topics (id, name, hue) values (k, n, abs(hashtext(n)) % 360) returning * into t;
  return to_jsonb(t);
end $$;
revoke execute on function public.ensure_topic(text) from public, anon;
grant execute on function public.ensure_topic(text) to authenticated;

-- Formatos comuns de celular (vídeo do iPhone, áudio m4a/aac) e limite de 25 MB por arquivo.
update storage.buckets set file_size_limit = 26214400,
  allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif','image/heic',
    'audio/mpeg','audio/mp4','audio/x-m4a','audio/aac','audio/ogg','audio/wav','audio/x-wav','audio/webm',
    'video/mp4','video/webm','video/quicktime']
where id = 'media';
