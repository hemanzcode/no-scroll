-- Correção: as regras do armazenamento dos arquivos liam tabelas que o usuário não pode ler diretamente.
-- Como o Postgres avalia todas as regras de leitura do armazenamento juntas, isso quebrava também os áudios
-- ("permission denied for table shared_files"). Agora as regras chamam funções que fazem a conferência por dentro.
create or replace function public.file_slot_ok(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from file_slots s where s.path = p_name and s.owner_id = my_profile_id() and s.created_at > now() - interval '15 minutes')
$$;
create or replace function public.file_readable(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from shared_files f where f.path = p_name and f.purged_at is null
    and f.status in ('ativo', 'baixado') and f.expires_at > now() and f.downloads <= f.max_downloads and file_visible(f))
$$;
revoke execute on function public.file_slot_ok(text), public.file_readable(text) from public, anon;
grant execute on function public.file_slot_ok(text), public.file_readable(text) to authenticated;

drop policy if exists files_insert_slot on storage.objects;
create policy files_insert_slot on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and (storage.foldername(name))[1] = auth.uid()::text and not public.is_visitor() and public.file_slot_ok(name));
drop policy if exists files_read_allowed on storage.objects;
create policy files_read_allowed on storage.objects for select to authenticated
  using (bucket_id = 'files' and public.file_readable(name));
notify pgrst, 'reload schema';
