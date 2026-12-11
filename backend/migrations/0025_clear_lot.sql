-- Terreno coletivo limpo: todas as obras saem (ficam marcadas como removidas, dá para desfazer limpando removed_at).
-- O fliperama com o terminal Python continua lá; ele não é uma obra, faz parte do cenário.
do $$
declare n int;
begin
  update public.city_builds set removed_at = now() where removed_at is null;
  get diagnostics n = row_count;
  perform public.log_city('terreno limpo', n || ' obras retiradas do terreno coletivo; ficou só o terminal Python');
end $$;
