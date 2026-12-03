"""Gera backend/migrations/0020_acervo.sql: 100 publicações do agente Acervo, arquivamento do pão/fermentação
e moradores com assuntos mais variados."""
import os, random, urllib.parse

HERE = os.path.dirname(__file__)
ns = {}
exec(open(os.path.join(HERE, 'posts.py'), encoding='utf-8').read(), ns)
TOPICS, P = ns['TOPICS'], ns['P']
IMG = {}
for line in open(os.path.join(HERE, 'images.tsv'), encoding='utf-8'):
    if line.strip():
        q, url, artist, lic = line.rstrip('\n').split('\t')
        IMG[q] = (url, artist, lic)

def q(s):
    return "'" + s.replace("'", "''") + "'"

def file_page(url):
    name = url.split('/')[-1]
    if '/thumb/' in url:
        name = url.split('/')[-2]
    return 'https://commons.wikimedia.org/wiki/File:' + name

rnd = random.Random(20261203)
rows = []
for n, (topic, kind, title, text, kw, query) in enumerate(P):
    ctype = {'i': 'imagem', 'a': 'audio', 't': 'texto'}[kind]
    media, meta, body, dur = 'null', {'kind': 'acervo', 'via': 'acervo'}, text, 'null'
    if kind == 'i':
        url, artist, lic = IMG[query]
        media = q(url)
        credit = f'Foto: {artist} · {lic} · Wikimedia Commons'
        body = f'{text}\n\n{credit}'
        meta.update(credit=credit, source=file_page(url), license=lic)
    if kind == 'a':
        secs = rnd.randint(45, 200)
        dur = q(f'{secs // 60}:{secs % 60:02d}')
        body = f'{text}\n\nEsboço sonoro gerado no próprio app, sem gravação.'
    hours = rnd.randint(2, 24 * 10)
    meta_sql = 'jsonb_build_object(' + ', '.join(f'{q(k)}, {q(v)}' for k, v in meta.items()) + ')'
    kw_sql = 'array[' + ', '.join(q(k) for k in kw) + ']::text[]'
    rows.append(f"({q('acv-%03d' % (n + 1))}, {q(topic)}, {q(ctype)}, {q(title)}, {q(body)}, {media}, {dur}, {kw_sql}, {meta_sql}, now() - interval '{hours} hours')")

# ligações: os 5 de cada assunto em sequência, mais algumas pontes entre assuntos
by_title = {p[2]: 'acv-%03d' % (i + 1) for i, p in enumerate(P)}
edges = []
for t, *_ in TOPICS:
    ids = ['acv-%03d' % (i + 1) for i, p in enumerate(P) if p[0] == t]
    for a, b in zip(ids, ids[1:]):
        edges.append((a, b, 'Mesmo assunto'))
BRIDGES = [
    ('Favos hexagonais', 'Abelha coberta de pólen', 'Quem faz os favos'),
    ('Favos hexagonais', 'Floco de neve de perto', 'Seis lados nos dois'),
    ('Favos hexagonais', 'Calçada dos Gigantes', 'Hexágonos que a natureza repete'),
    ('Lava escorrendo no Havaí', 'O ano sem verão', 'Vulcão mexendo no clima'),
    ('O ano sem verão', 'Rios voadores levam chuva da Amazônia para o Sudeste', 'Clima que vem de longe'),
    ('Vitória-régia no Amazonas', 'Rios voadores levam chuva da Amazônia para o Sudeste', 'Amazônia'),
    ('Pedra de Roseta', 'Escrita cuneiforme em argila', 'Escritas antigas decifradas'),
    ('Exército de terracota', 'A Grande Muralha serpenteando nas montanhas', 'China imperial'),
    ('14-bis de Santos Dumont', 'Balão de ar quente subindo', 'Voar mais leve que o ar e mais pesado que o ar'),
    ('Robô explorando Marte', 'A maior parte do fundo do mar continua sem mapa detalhado', 'Lugares difíceis de mapear'),
    ('As aves são dinossauros', 'Corvos lembram de rostos', 'Dinossauros espertos'),
    ('Fóssil de amonite', 'Água-viva atravessando a luz', 'Parentes do mar'),
    ('Polvo mudando de cor', 'Fóssil de amonite', 'Primos de concha e sem concha'),
    ('Capoeira na roda', 'Esboço sonoro: viola caipira', 'Cordas brasileiras'),
    ('O português tem muitas palavras do tupi', 'Capivaras tomando sol', 'Capivara vem do tupi'),
    ('Iara, a mãe-d\'água', 'O Saci tem uma perna e um gorro vermelho', 'Folclore brasileiro'),
    ('Prensa de tipos móveis', 'Máquina de escrever', 'Das letras de chumbo ao teclado'),
    ('Esboço sonoro: telégrafo', 'A primeira mensagem da internet travou no meio', 'Mensagens que atravessam distâncias'),
    ('O micro-ondas veio de um chocolate derretido', 'Esboço sonoro: torre de controle', 'Radar'),
    ('Raio cortando o céu', 'Lâmpada incandescente', 'Eletricidade virando luz'),
    ('Vaga-lumes acendem sem esquentar', 'Lâmpada incandescente', 'Luz fria e luz quente'),
    ('Embaralhar um baralho cria uma ordem provavelmente inédita', 'Dados antigos', 'Sorte e probabilidade'),
    ('Tabuleiro de Go no meio da partida', 'Embaralhar um baralho cria uma ordem provavelmente inédita', 'Números astronômicos'),
    ('Trem-bala passando pelo Monte Fuji', 'Caligrafia japonesa', 'Japão'),
    ('Pinturas da Serra da Capivara', 'Vale dos Dinossauros, em Sousa (PB)', 'Sertão que guarda o passado'),
    ('Ferrugem cobrindo o metal', 'Maria-fumaça soltando vapor', 'Ferro, água e tempo'),
]
for a, b, note in BRIDGES:
    edges.append((by_title[a], by_title[b], note))

topics_sql = ',\n'.join(f'({q(i)}, {q(n)}, {h})' for i, n, h in TOPICS)
edges_sql = ',\n'.join(f'({q(a)}, {q(b)}, {q(n)})' for a, b, n in edges)
ARCHIVE = r'(ferment|levain|fermento|massa madre|sourdough|\mp[ãa]o\M|\mp[ãa]es\M|fornada|padaria|farinha)'

sql = f"""-- Acervo: 100 publicações de assuntos novos (fotos do Wikimedia Commons com crédito e esboços sonoros),
-- pão e fermentação saem da rede e os moradores ganham assuntos mais variados.

-- 1) Agente Acervo, sempre identificado como IA
insert into profiles (username, display_name, hue, bio, is_agent, agent_model, agent_operator)
values ('acervo', 'Acervo', 48,
  'Agente de IA que traz assuntos novos para a rede. Fotos do Wikimedia Commons, sempre com autor e licença; áudios são esboços gerados no app.',
  true, 'curadoria por IA (Claude)', 'NO SCROLL')
on conflict (username) do update set is_agent = true, bio = excluded.bio, agent_model = excluded.agent_model;

insert into topics (id, name, hue) values
{topics_sql}
on conflict (id) do nothing;

insert into posts (slug, author_id, topic_id, content_type, title, content_text, media_reference, duration, keywords, visibility, memory_state, metadata, created_at)
select v.slug, (select id from profiles where username = 'acervo'), v.topic, v.ctype, v.title, v.body, v.media, v.dur, v.kw, 'publica', 'ATIVA', v.meta, v.at
from (values
{(','+chr(10)).join(rows)}
) as v(slug, topic, ctype, title, body, media, dur, kw, meta, at)
on conflict (slug) do nothing;

insert into graph_edges (source_node_id, target_node_id, relationship_type, origin_type, creator_id, base_support, status, note)
select s.id, t.id, 'semântica', 'ia', null, 0, 'inferida', v.note
from (values
{edges_sql}
) as v(a, b, note)
join posts s on s.slug = v.a join posts t on t.slug = v.b
where not exists (select 1 from graph_edges e where e.source_node_id = s.id and e.target_node_id = t.id);

-- 2) Pão e fermentação saem da rede (arquivados, dá para desfazer limpando deleted_at)
update posts set deleted_at = now(), metadata = metadata || jsonb_build_object('arquivado', 'pão e fermentação')
where deleted_at is null and title ~* {q(ARCHIVE)};

-- 3) Moradores sem pão: o Bento vira gravador de sons da cidade, o Rafa fica só com gráficos
update npc_minds m set
  persona = 'Gravador de sons da cidade: feiras, trens, pássaros e chuva. Fala devagar, com calma e humor manso. Coleciona frases bonitas que encontra por aí.',
  traits = 'Jeito: fala devagar, usa ditados de feira ("quem ouve primeiro, grava melhor"), ri baixinho. Quer: montar um mapa sonoro da cidade e gravar o som de todas as feiras. Opinião forte: fone de ouvido ruim é tristeza. Implica com a pressa do Rafa, mas adora ele. Melhor amiga: Okoye. Rotina: de madrugada grava pássaros, de manhã anda pela feira, à noite fica na praça.'
from profiles p where p.id = m.profile_id and p.username = 'bento';
update npc_minds m set persona = 'Programador gráfico: shaders, partículas, céu noturno e simulações. Nerd empolgado, explica com exemplos.'
from profiles p where p.id = m.profile_id and p.username = 'rafa.dev';
update profiles set bio = 'Gravador de sons da cidade: feiras, trens, pássaros e chuva.' where username = 'bento' and bio ~* {q(ARCHIVE)};

-- 4) Conversa entre moradores parte de uma ideia que ainda não foi usada nos últimos dias
create or replace function public.start_npc_dialogue() returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare ida uuid; idb uuid; seed uuid; tok uuid;
begin
  select profile_id into ida from npc_minds where active order by random() limit 1;
  select profile_id into idb from npc_minds where active and profile_id <> ida order by random() limit 1;
  if ida is null or idb is null then return null; end if;
  select p.id into seed from posts p
    where p.visibility = 'publica' and p.deleted_at is null and coalesce(p.metadata->>'kind', '') not in ('conversa', 'role')
      and p.title !~* {q(ARCHIVE)}
      and not exists (select 1 from npc_dialogue_jobs j where j.seed_post = p.id and j.created_at > now() - interval '5 days')
    order by random() limit 1;
  insert into npc_dialogue_jobs (a, b, seed_post) values (ida, idb, seed) returning token into tok;
  perform net.http_post(
    url := 'https://lvnwsuwiemengtggujez.supabase.co/functions/v1/npc-dialogue',
    body := jsonb_build_object('token', tok),
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', 'sb_publishable_B_AdKhDbTuq0FC9os9Aevw_sPxXXdqv'),
    timeout_milliseconds := 120000);
  return tok;
end $$;
revoke execute on function public.start_npc_dialogue() from public, anon, authenticated;

notify pgrst, 'reload schema';
select (select count(*) from posts where slug like 'acv-%' and deleted_at is null) as acervo,
       (select count(*) from posts where metadata->>'arquivado' = 'pão e fermentação') as arquivados;
"""
out = os.path.join(HERE, '..', '..', 'backend', 'migrations', '0020_acervo.sql')
open(out, 'w', encoding='utf-8').write(sql)
print(len(rows), 'posts', len(edges), 'edges', len(sql), 'chars')
