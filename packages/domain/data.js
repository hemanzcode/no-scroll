// Dados simulados da Etapa 1. O formato segue o modelo conceitual do brief
// (USERS, POSTS, GRAPH_EDGES, TOPICS) para que um backend real substitua este arquivo.
export const ME = 'voce';

export const TOPICS = {
  mus: { name: 'Música experimental', hue: 268 },
  cin: { name: 'Cinema', hue: 8 },
  ast: { name: 'Astronomia', hue: 215 },
  arq: { name: 'Arquitetura', hue: 35 },
  cod: { name: 'Código criativo', hue: 168 },
  lit: { name: 'Literatura', hue: 320 },
  fot: { name: 'Fotografia', hue: 195 },
  coz: { name: 'Fermentação', hue: 85 },
};

export const USERS = {
  voce: { username: 'voce', display_name: 'Você', hue: 38 },
  lia: { username: 'lia.ruido', display_name: 'Lia Moura', hue: 268 },
  tomas: { username: 'tomas.k', display_name: 'Tomás Klein', hue: 12 },
  marina: { username: 'marina.luz', display_name: 'Marina Luz', hue: 340 },
  okoye: { username: 'okoye', display_name: 'Ada Okoye', hue: 150 },
  bento: { username: 'bento', display_name: 'Bento Reis', hue: 60 },
  yuki: { username: 'yuki.s', display_name: 'Yuki Sato', hue: 205 },
  clara: { username: 'clara.m', display_name: 'Clara Mendes', hue: 300 },
  rafa: { username: 'rafa.dev', display_name: 'Rafa Duarte', hue: 175 },
  helo: { username: 'helo', display_name: 'Heloísa Prado', hue: 95 },
};

// [id, tópico, autor, tipo, título, texto/legenda, palavras-chave, ano, memória, duração]
const A = 'ATIVA', D = 'ADORMECENDO', L = 'LATENTE';
const RAW = [
  ['m1','mus','lia','audio','Drone para sintetizador modular e chuva','Quarenta minutos de gravação reduzidos a quatro. A chuva entrou pela janela aberta e ficou.',['Música experimental','Sintetizadores','Texturas sonoras','Composição'],2026,A,'4:12'],
  ['m2','mus','lia','texto','Por que gravo o erro','Deixei o cabo mal encaixado de propósito. O ruído que entrou virou a parte mais viva da faixa. Compor também é decidir o que não corrigir. Cada vez que limpo demais uma gravação, ela fica correta e morta. Hoje guardo a primeira tomada, com o chiado, a cadeira rangendo e a respiração.',['Ruído','Processo','Composição'],2026,A],
  ['m3','mus','tomas','video','Fita cassete em loop de seis segundos','A fita foi colada em anel. A cada volta ela perde um pouco de agudo.',['Tape loop','Lo-fi','Repetição'],2025,A,'1:40'],
  ['m4','mus','voce','audio','Primeiro patch que soa como mar','Síntese granular em cima de um ruído rosa. Demorei três noites para chegar nesse vai e vem.',['Síntese granular','Mar','Ambient'],2026,A,'2:58'],
  ['m5','mus','yuki','texto','Silêncio é material','Cage não tirou o som da sala, tirou a moldura. Depois daquela peça, toda tosse de plateia virou partitura. Silêncio é o material mais difícil de usar porque nunca chega vazio.',['Silêncio','John Cage','Escuta'],2021,L],
  ['m6','mus','okoye','imagem','Partitura gráfica nº 3','Para três intérpretes. As linhas indicam altura, os círculos indicam pausa.',['Partitura gráfica','Notação','Desenho'],2025,A],
  ['m7','mus','bento','audio','Gravação de campo: feira de domingo','Do pastel até a banca de peixe, sem cortes.',['Field recording','Cidade','Vozes'],2023,D,'6:05'],
  ['m8','mus','tomas','texto','Sintetizador não é teclado','Quem chega pelo piano procura notas. Quem chega pelo botão procura movimento. Um modular é mais parecido com um jardim do que com um instrumento: você planta tensões e espera.',['Síntese','Modular','Instrumento'],2025,A],

  ['c1','cin','marina','video','Plano-sequência na escada','Um único plano, quatro andares, sem estabilizador.',['Plano-sequência','Movimento de câmera','Ensaio'],2026,A,'0:52'],
  ['c2','cin','clara','texto','Tarkovski filma o tempo, não a história','Em Stalker a água parada dura mais que qualquer diálogo. O filme ensina a esperar. Quando o plano finalmente corta, você percebe que estava respirando no ritmo dele.',['Tarkovski','Tempo','Cinema lento'],2025,A],
  ['c3','cin','marina','imagem','Paleta de cores de um filme noir','Cinco tons tirados de um único fotograma.',['Cor','Noir','Direção de arte'],2025,A],
  ['c4','cin','voce','texto','Trilha que conta mais que o roteiro','Revi Blade Runner de olhos fechados. Vangelis explica aquela cidade melhor que qualquer cena: chuva, néon e uma saudade que ninguém no filme sabe nomear.',['Trilha sonora','Vangelis','Ficção científica'],2026,A],
  ['c5','cin','helo','video','Stop motion com massinha e luz de janela','Doze quadros por segundo, uma tarde inteira.',['Stop motion','Animação','Artesanal'],2026,A,'0:34'],
  ['c6','cin','okoye','texto','Montagem é ritmo','Um bom corte se sente no corpo antes de ser entendido. Eisenstein pensava a montagem como música: duração, acento, contraponto.',['Montagem','Ritmo','Eisenstein'],2020,L],
  ['c7','cin','clara','imagem','Storyboard de um sonho','Desenhei antes de esquecer. A ordem dos quadros pode estar errada.',['Storyboard','Sonho','Desenho'],2025,A],

  ['a1','ast','yuki','imagem','Órion do quintal','Quarenta minutos de exposição somados, com a luz do poste do vizinho atrapalhando.',['Astrofotografia','Órion','Longa exposição'],2026,A],
  ['a2','ast','rafa','texto','O céu é um arquivo','Olhar uma estrela é ler uma mensagem antiga. Algumas já não existem e a luz continua chegando. O céu noturno é o maior arquivo aberto que temos, e ninguém precisa de senha.',['Luz','Tempo','Cosmologia'],2026,A],
  ['a3','ast','yuki','video','Trânsito de Io sobre Júpiter','A sombra da lua atravessa o planeta em menos de uma hora.',['Júpiter','Luas','Telescópio'],2025,A,'0:48'],
  ['a4','ast','voce','imagem','Via Láctea em céu escuro','Primeira vez que vi o braço da galáxia a olho nu.',['Via Láctea','Céu escuro','Viagem'],2025,A],
  ['a5','ast','bento','audio','Pulsar convertido em som','Cada pulso de rádio virou um clique. O resultado parece um metrônomo cansado.',['Sonificação','Pulsar','Dados'],2025,A,'1:15'],
  ['a6','ast','rafa','texto','Constelações são interfaces','Ninguém vê um caçador no céu. A gente desenha linhas para conseguir navegar. Toda constelação é um mapa mental compartilhado.',['Constelações','Mapas','Navegação'],2019,L],
  ['a7','ast','marina','texto','Escala','Se o Sol fosse uma laranja, a estrela mais próxima seria outra laranja a milhares de quilômetros. O universo é quase todo intervalo.',['Escala','Distância','Vazio'],2024,A],

  ['q1','arq','helo','imagem','Concreto e sombra','Uma passarela de concreto às quatro da tarde.',['Brutalismo','Concreto','Sombra'],2026,A],
  ['q2','arq','clara','texto','Casa é percurso','Uma boa casa não se entende da porta. Você descobre andando. Corredor também é narrativa, e a escada é o capítulo em que tudo muda de ponto de vista.',['Percurso','Espaço','Moradia'],2025,A],
  ['q3','arq','helo','video','Luz atravessando um cobogó','Um dia inteiro comprimido em um minuto.',['Cobogó','Luz natural','Time-lapse'],2026,A,'1:05'],
  ['q4','arq','tomas','imagem','Escada helicoidal','Vista de baixo ela parece uma concha.',['Escada','Geometria','Espiral'],2025,A],
  ['q5','arq','okoye','texto','Cidades que não se rolam','Você não rola uma cidade. Você vira esquinas. Boa parte do que encontra não estava procurando, e é por isso que volta.',['Cidade','Deriva','Descoberta'],2026,A],
  ['q6','arq','marina','imagem','Maquete de papel','Escala 1:50, feita com caixa de cereal.',['Maquete','Papel','Processo'],2022,D],
  ['q7','arq','bento','audio','Acústica de uma igreja vazia','Uma palma e sete segundos de cauda.',['Acústica','Reverberação','Espaço'],2025,A,'2:20'],

  ['k1','cod','rafa','video','Campo de fluxo com vinte mil partículas','Ruído de Perlin decidindo para onde cada ponto vai.',['Arte generativa','Flow field','Partículas'],2026,A,'0:30'],
  ['k2','cod','voce','texto','Grafo é jeito de pensar','Lista ordena. Grafo relaciona. Quando troquei a tabela por nós e arestas, o problema ficou visível: o que parecia fila era vizinhança.',['Grafos','Estrutura de dados','Modelagem'],2026,A],
  ['k3','cod','rafa','imagem','Shader de aurora','Quarenta linhas de GLSL.',['Shader','GLSL','Cor'],2025,A],
  ['k4','cod','yuki','texto','Live coding é improviso','Escrever código no palco é tocar um instrumento que você constrói enquanto toca. O erro de sintaxe é a nota errada, e a plateia perdoa os dois.',['Live coding','Improviso','Performance'],2025,A],
  ['k5','cod','tomas','imagem','Plotter desenhando por três horas','Uma caneta, um motor de passo e uma espiral que não se repete.',['Plotter','Linha','Máquina'],2025,A],
  ['k6','cod','lia','audio','Algoritmo de Euclides virando ritmo','Cinco batidas distribuídas em oito tempos.',['Ritmo euclidiano','Algoritmo','Percussão'],2026,A,'1:48'],
  ['k7','cod','clara','texto','Aleatório com semente','A semente é o que deixa o acaso repetível. Mesma semente, mesmo universo. Mudou um número, nasce outro.',['Aleatoriedade','Seed','Reprodutibilidade'],2021,L],

  ['l1','lit','clara','texto','Borges e o jardim','O jardim de veredas que se bifurcam é um grafo: cada escolha abre outro caminho e todos continuam existindo. Borges descreveu o hipertexto décadas antes do primeiro link.',['Borges','Labirinto','Bifurcação'],2026,A],
  ['l2','lit','bento','texto','Caderno de frases roubadas','Anoto frase de ônibus, de fila, de bar. Literatura começa no ouvido. Metade do que escrevi de bom foi dito por alguém que nunca vai saber.',['Caderno','Escuta','Oralidade'],2025,A],
  ['l3','lit','helo','imagem','Página riscada','Risquei tudo que não era necessário. Sobrou um poema.',['Poesia visual','Rasura','Apagamento'],2025,A],
  ['l4','lit','voce','texto','Rayuela fora de ordem','Li O Jogo da Amarelinha pelo tabuleiro de Cortázar. Um livro que manda pular capítulos é um livro que confia em quem lê.',['Cortázar','Leitura não linear','Romance'],2025,A],
  ['l5','lit','okoye','audio','Conto lido em voz alta','Três minutos, uma tomada só.',['Conto','Voz','Leitura'],2026,A,'3:02'],
  ['l6','lit','marina','texto','As cidades invisíveis','Cada cidade do livro de Calvino é uma ideia com ruas. Dá para morar em algumas por semanas.',['Calvino','Cidades','Imaginação'],2020,L],
  ['l7','lit','lia','texto','Haicai é compressão','Dezessete sílabas obrigam a escolher. O que sobra depois do corte é o que importava desde o começo.',['Haicai','Síntese','Forma breve'],2024,A],

  ['f1','fot','marina','imagem','Guarda-chuvas na faixa','Sete pessoas, sete círculos, um sinal fechado.',['Fotografia de rua','Chuva','Geometria'],2026,A],
  ['f2','fot','tomas','imagem','Dupla exposição: prédio e árvore','O mesmo fotograma exposto duas vezes, sem saber o resultado.',['Dupla exposição','Analógico','Filme'],2025,A],
  ['f3','fot','helo','texto','Fotografar é recortar','Toda foto é também o que ficou de fora. O enquadramento é uma decisão sobre o que o mundo não vai ver.',['Enquadramento','Escolha','Olhar'],2025,A],
  ['f4','fot','yuki','video','Revelando um negativo no banheiro','Luz vermelha, três bandejas e um cronômetro de cozinha.',['Revelação','Laboratório','Química'],2025,A,'1:22'],
  ['f5','fot','voce','imagem','Sombras do meio-dia','A cidade fica gráfica quando o sol está a pino.',['Sombra','Contraste','Rua'],2026,A],
  ['f6','fot','bento','imagem','Retrato com luz de vela','ISO alto, mão firme e bastante grão.',['Retrato','Luz baixa','Grão'],2022,D],
  ['f7','fot','okoye','texto','Pinhole de lata','Uma lata de leite, um furo de agulha e seis meses de exposição. A foto mostra o caminho do sol, não um instante.',['Pinhole','Faça você mesmo','Tempo'],2024,A],

  ['z1','coz','bento','imagem','Levain no terceiro dia','Já tem bolha, já tem cheiro de iogurte.',['Fermentação natural','Pão','Levain'],2026,A],
  ['z2','coz','helo','texto','Fermentar é esperar junto','Você não faz kombucha. Você cuida de quem faz. A receita é temperatura, limpeza e paciência.',['Kombucha','Paciência','Microbiologia'],2025,A],
  ['z3','coz','lia','video','Missô caseiro, mês a mês','Seis meses de pote em um minuto.',['Missô','Koji','Time-lapse'],2025,A,'0:58'],
  ['z4','coz','voce','texto','Queijo é leite com memória','Cada semana de cura muda o sabor. Um queijo curado guarda o pasto, a estação e a mão de quem virou a peça.',['Queijo','Cura','Tempo'],2026,A],
  ['z5','coz','rafa','audio','O pão estalando ao sair do forno','A crosta canta por uns dois minutos.',['Crosta','Som','Forno'],2026,A,'0:41'],
  ['z6','coz','clara','imagem','Picles de tudo','Cenoura, rabanete, couve-flor e o que mais estava na geladeira.',['Conserva','Picles','Cor'],2021,L],

  // Publicação privada de outra pessoa: existe no banco, nunca sai da API.
  ['x1','mus','lia','texto','Rascunho privado','Notas que ainda não quero publicar.',['Rascunho'],2026,A],
];

const MONTHS = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
export function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

export const POSTS = RAW.map(([id, topic, author_id, content_type, title, content_text, keywords, year, memory_state, duration]) => ({
  id, topic, author_id, content_type, title, content_text, keywords, year,
  date: `${MONTHS[hash(id) % 12]} ${year}`,
  memory_state, duration: duration || null,
  visibility: id === 'x1' ? 'privada' : 'publica',
  deleted_at: null,
}));

export const SAVED = ['m1', 'l1', 'q5', 'k1', 'c2', 'z1', 'a5', 'f1'];

// [origem, destino, tipo de relação, origem da conexão, status, nota, criador, escopo]
const X = [
  ['m1','c4','humana','humana','proposta','Esta música me lembra este filme.','voce'],
  ['a5','m1','semântica','ia','inferida','Som contínuo extraído de um sinal'],
  ['a5','k6','semântica','ia','proposta','Dados convertidos em ritmo'],
  ['k6','m3','interesse','coletiva','corroborada','Repetição como estrutura'],
  ['c6','k6','semântica','ia','inferida','Ritmo como princípio de organização'],
  ['a6','k2','referência','coletiva','confirmada','Linhas desenhadas para conseguir navegar'],
  ['a6','l1','semântica','ia','inferida','Mapas mentais e caminhos'],
  ['l1','k2','humana','humana','corroborada','O jardim de Borges é um grafo.','clara'],
  ['l1','q2','semântica','ia','inferida','Percurso como narrativa'],
  ['l4','l1','referência','coletiva','confirmada','Leitura que se bifurca'],
  ['l4','q5','humana','humana','proposta','Ler pulando capítulos é como virar esquinas.','okoye'],
  ['q5','f1','interesse','coletiva','corroborada','A rua como lugar de encontro'],
  ['q5','l6','semântica','ia','proposta','Cidades como ideias'],
  ['l6','q2','semântica','ia','inferida','Espaços que se descobrem andando'],
  ['q7','m1','humana','humana','corroborada','A sala também é instrumento.','bento'],
  ['q7','m5','semântica','ia','inferida','O que soa quando ninguém toca'],
  ['q3','f5','semântica','ia','proposta','Luz e sombra ao longo do dia'],
  ['q3','z3','semântica','ia','inferida','Tempo comprimido em time-lapse'],
  ['a2','z4','humana','humana','proposta','Tempo como ingrediente.','voce'],
  ['a2','c2','interesse','coletiva','corroborada','O tempo como assunto'],
  ['c2','z2','semântica','ia','inferida','Aprender a esperar'],
  ['k1','a1','semântica','ia','inferida','Milhares de pontos de luz'],
  ['k3','a4','semântica','ia','proposta','Luzes no céu'],
  ['k5','m6','interesse','coletiva','corroborada','Desenho como notação'],
  ['m6','l3','semântica','ia','inferida','A página como imagem'],
  ['f4','z3','semântica','ia','inferida','Química, paciência e bandejas'],
  ['z5','m7','humana','humana','proposta','Gravação de campo dentro da cozinha.','lia'],
  ['k4','m2','referência','coletiva','confirmada','O erro como parte da performance'],
  ['f2','c3','semântica','ia','proposta','Imagem construída por camadas'],
  ['f7','a1','semântica','ia','proposta','Longa exposição'],
  ['k7','a2','semântica','ia','inferida','Universos possíveis'],
  ['c7','l3','semântica','ia','inferida','Desenho e escrita misturados'],
  ['f3','m5','semântica','ia','inferida','O que fica de fora também compõe'],
  ['x1','m1','semântica','ia','inferida','Conexão com publicação privada'],
  // Conexões pessoais: só existem no Meu Universo.
  ['m4','z4','humana','humana','confirmada','Duas coisas que fiz devagar.','voce','pessoal'],
  ['k2','l4','humana','humana','confirmada','Estruturas que mandam pular.','voce','pessoal'],
  ['f5','c4','humana','humana','confirmada','A mesma cidade, de dia e de noite.','voce','pessoal'],
  ['a4','m4','humana','humana','confirmada','Ouvi isso olhando aquilo.','voce','pessoal'],
];

function topicEdges() {
  const out = [];
  const ST = ['inferida', 'proposta', 'corroborada', 'confirmada'];
  for (const t of Object.keys(TOPICS)) {
    const ids = POSTS.filter(p => p.topic === t && p.visibility === 'publica').map(p => p.id);
    const r = rng(hash(t));
    ids.forEach((id, i) => {
      const pairs = [ids[(i + 1) % ids.length]];
      if (i % 2 === 0) pairs.push(ids[(i + 3) % ids.length]);
      for (const other of pairs) {
        const st = ST[Math.floor(r() * 4)];
        out.push([id, other, 'assunto', st === 'inferida' || st === 'proposta' ? 'ia' : 'coletiva', st, `Mesmo assunto: ${TOPICS[t].name}`]);
      }
    });
  }
  return out;
}

export const EDGES = [...X, ...topicEdges()].map(([source, target, relationship_type, origin_type, status, note, creator_id, scope], i) => ({
  id: 'e' + i, source, target, relationship_type, origin_type, status, note: note || '',
  creator_id: creator_id || null, scope: scope || 'publico',
}));

const NOBODY = { username: 'explorador', display_name: 'Explorador', hue: 210 };
export const userOf = (post) => USERS[post.author_id] || NOBODY;
export const topicOf = (post) => TOPICS[post.topic] || { name: 'Sem assunto', hue: 215 };
