# NO SCROLL — Etapa 1 (núcleo exploratório 3D)

Protótipo funcional com dados simulados. Custo: zero. Nenhum serviço externo.

## Rodar
    npm install
    node build.mjs        # gera dist/index.html + dist/app.js
    npx serve dist        # ou qualquer servidor estático

## Estrutura
- `packages/domain` — entidades e dados simulados (USERS, POSTS, GRAPH_EDGES, TOPICS)
- `packages/api-client` — cliente de API simulado; aplica visibilidade e escopo (papel do backend)
- `packages/graph-engine` — motor de grafos: nós, arestas, expansão por vizinhança, layout, densidade, sessão. Não conhece three.js
- `packages/graph-renderer` — three.js: nós como cartões, conexões por nível de confiança, câmera, LOD
- `apps/web` — interface (tela inicial, prévia, publicação completa, busca, criação de conexões)

## Próximas etapas (todas possíveis em planos gratuitos)
1. Backend real: Supabase (PostgreSQL + pgvector + Auth + Storage) no lugar de `mockApi.js`
2. Hospedagem web: Vercel ou Cloudflare Pages
3. IA: embeddings e palavras-chave em worker (modelo local/gratuito para começar)
4. Mobile: Expo + expo-gl reutilizando `graph-engine` e `domain`

## Avatar realista (MakeHuman)
- `tools/makehuman/build_human.py` converte os dados CC0 do MakeHuman (repositório MPFB2) em `apps/web/assets/human.{bin,json}` e `human-regioes.png`.
- Para regenerar: `git clone --depth 1 https://github.com/makehumancommunity/mpfb2 /tmp/mpfb2 && python3 tools/makehuman/build_human.py /tmp/mpfb2/src/mpfb/data apps/web/assets/human`
- Só os dados (CC0) são usados; nenhum código do MPFB (GPL) entra no projeto.
