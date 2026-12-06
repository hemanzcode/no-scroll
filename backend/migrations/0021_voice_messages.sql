-- Mensagens de voz no chat: o áudio fica num bucket privado ("voice") e só quem participa da conversa consegue ouvir.
alter table public.messages add column if not exists audio_path text, add column if not exists audio_ms int;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('voice', 'voice', false, 3145728, array['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/aac', 'audio/x-m4a'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists voice_insert_own on storage.objects;
create policy voice_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'voice' and (storage.foldername(name))[1] = auth.uid()::text and not public.is_visitor());
drop policy if exists voice_delete_own on storage.objects;
create policy voice_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'voice' and (storage.foldername(name))[1] = auth.uid()::text);
-- ouvir: quem enviou, ou quem participa de uma conversa onde esse áudio foi mandado
drop policy if exists voice_read_members on storage.objects;
create policy voice_read_members on storage.objects for select to authenticated
  using (bucket_id = 'voice' and ((storage.foldername(name))[1] = auth.uid()::text
    or exists (select 1 from public.messages m where m.audio_path = storage.objects.name and public.is_member(m.conversation_id))));

create or replace function public.chat_send_audio(p_conv uuid, p_path text, p_ms int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := my_profile_id(); m messages; secs int := greatest(1, round(coalesce(p_ms, 0) / 1000.0));
begin
  perform public.require_account();
  if me is null then raise exception 'É preciso estar autenticado.'; end if;
  if not exists (select 1 from conversation_members where conversation_id = p_conv and profile_id = me) then raise exception 'Você não participa desta conversa.'; end if;
  if p_path is null or p_path !~ ('^' || auth.uid()::text || '/[A-Za-z0-9._-]+\.(webm|ogg|m4a|mp4|mp3|aac)$') then raise exception 'Áudio inválido.'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'voice' and name = p_path) then raise exception 'O áudio não chegou. Tente de novo.'; end if;
  if coalesce(p_ms, 0) < 400 or p_ms > 125000 then raise exception 'A mensagem de voz pode ter até 2 minutos.'; end if;
  if (select count(*) from messages where sender_id = me and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'Você está enviando mensagens rápido demais. Espere um pouco.'; end if;
  insert into messages (conversation_id, sender_id, body, audio_path, audio_ms)
  values (p_conv, me, '🎤 Mensagem de voz (' || (secs / 60) || ':' || lpad((secs % 60)::text, 2, '0') || ')', p_path, p_ms) returning * into m;
  update conversations set last_message_at = m.created_at where id = p_conv;
  update conversation_members set last_read_at = m.created_at where conversation_id = p_conv and profile_id = me;
  return to_jsonb(m);
end $$;
revoke execute on function public.chat_send_audio(uuid, text, int) from public, anon;
grant execute on function public.chat_send_audio(uuid, text, int) to authenticated;
notify pgrst, 'reload schema';
