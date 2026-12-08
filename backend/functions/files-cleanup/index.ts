// files-cleanup: apaga do armazenamento os arquivos compartilhados que expiraram, foram removidos
// ou já foram baixados por todos. Chamada pelo banco a cada 15 minutos (cron "arquivos-faxina").
// Só apaga o que o banco marcou como vencido, então chamar à toa não causa estrago.
import { createClient } from 'npm:@supabase/supabase-js@2';

Deno.serve(async () => {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data, error } = await db.rpc('files_due_purge');
  if (error) return Response.json({ error: error.message }, { status: 500 });
  const due = (data || []) as { id: string; path: string }[];
  let purged = 0;
  for (let i = 0; i < due.length; i += 100) {
    const part = due.slice(i, i + 100);
    const rm = await db.storage.from('files').remove(part.map((f) => f.path));
    if (rm.error) return Response.json({ error: rm.error.message, purged }, { status: 500 });
    const mk = await db.rpc('files_mark_purged', { p_ids: part.map((f) => f.id) });
    if (mk.error) return Response.json({ error: mk.error.message, purged }, { status: 500 });
    purged += part.length;
  }
  return Response.json({ purged });
});
