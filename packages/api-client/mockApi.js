const DEMO_PC = {"phase": "pronto", "plans": [{"id": 1, "who": "Nina", "body": "8 bits, 16 bytes de RAM...", "title": "8 bits SAP", "votes": 3, "modules": [{"key": "ula", "deps": [], "name": "ULA (unidade lógica e aritmética)", "spec": "def ula(a, b, op): a e b são inteiros de 0 a 255; op é 'soma' ou 'sub'. Retorna a tupla (resultado, zero, carry). soma: "}, {"key": "registrador", "deps": [], "name": "Registradores A e B", "spec": "def registrador(atual, carregar, valor): um registrador de 8 bits. Se carregar for True, retorna valor % 256 (guarda o v"}, {"key": "contador", "deps": [], "name": "Contador de programa (PC)", "spec": "def contador(pc, pular, destino): contador de programa de 4 bits (endereços 0 a 15). Se pular for True, retorna destino "}, {"key": "memoria", "deps": [], "name": "Memória RAM (16 bytes)", "spec": "A RAM é uma lista de 16 inteiros (0 a 255). def ram_ler(ram, endereco): retorna ram[endereco % 16]. def ram_escrever(ram"}, {"key": "instrucao", "deps": [], "name": "Registrador de instrução", "spec": "Cada instrução ocupa 1 byte: os 4 bits altos são o opcode e os 4 bits baixos são o argumento (0 a 15). def separar(byte)"}, {"key": "decodificador", "deps": [], "name": "Decodificador de instruções", "spec": "def decodificar(opcode): retorna o nome da instrução (em maiúsculas) pela tabela: 0 NOP, 1 LDA, 2 ADD, 3 SUB, 4 STA, 5 L"}, {"key": "controle", "deps": [], "name": "Unidade de controle de desvios", "spec": "def deve_pular(nome, zero, carry): retorna True se nome == 'JMP'; se nome == 'JC' retorna carry; se nome == 'JZ' retorna"}, {"key": "saida", "deps": [], "name": "Painel de saída", "spec": "def mostrar(valor): formata o valor do registrador de saída (use valor % 256): o número em decimal alinhado à direita em"}, {"key": "montador", "deps": [], "name": "Montador (assembler)", "spec": "def montar(texto): recebe o programa em texto, uma instrução por linha, e retorna uma lista de 16 inteiros (a RAM inicia"}, {"key": "cpu", "deps": ["ula", "registrador", "contador", "memoria", "instrucao", "decodificador", "controle"], "name": "CPU (ciclo busca-decodifica-executa)", "spec": "def passo(estado): executa UM ciclo completo do computador usando os módulos já instalados (ram_ler, ram_escrever, separ"}, {"key": "maquina", "deps": ["montador", "cpu"], "name": "Máquina (liga tudo)", "spec": "def rodar(programa): monta e roda até HLT, devolve a saída"}], "is_agent": true}, {"id": 2, "who": "Kai", "body": "4 bits", "title": "alternativa", "votes": 0, "modules": [{"key": "ula", "deps": [], "name": "ULA (unidade lógica e aritmética)", "spec": "def ula(a, b, op): a e b são inteiros de 0 a 255; op é 'soma' ou 'sub'. Retorna a tupla (resultado, zero, carry). soma: "}, {"key": "registrador", "deps": [], "name": "Registradores A e B", "spec": "def registrador(atual, carregar, valor): um registrador de 8 bits. Se carregar for True, retorna valor % 256 (guarda o v"}, {"key": "contador", "deps": [], "name": "Contador de programa (PC)", "spec": "def contador(pc, pular, destino): contador de programa de 4 bits (endereços 0 a 15). Se pular for True, retorna destino "}], "is_agent": true}], "state": {"at": "2026-12-11T10:00:00Z", "saida": [9], "title": "livre", "author": "Igor", "programs_run": 5}, "modules": [{"at": "2026-12-11T11:50:33.165663-03:00", "key": "ula", "ord": 1, "code": "def ula(a, b, op):\n    if op == 'soma':\n        s = a + b; r = s % 256; return (r, r == 0, s > 255)\n    if op == 'sub':\n        r = (a - b) % 256; return (r, r == 0, a >= b)\n    raise ValueError(op)", "deps": [], "name": "ULA (unidade lógica e aritmética)", "spec": "def ula(a, b, op): a e b são inteiros de 0 a 255; op é 'soma' ou 'sub'. Retorna a tupla (resultado, zero, carry). soma: resultado = (a + b) % 256 e carry = True se a + b > 255. sub: resultado = (a - b", "tests": "_t(\"ula(2, 3, 'soma') == (5, False, False)\", lambda: ula(2, 3, 'soma') == (5, False, False))\n_t(\"ula(200, 100, 'soma') == (44, False, True)\", lambda: ula(200, 100, 'soma') == (44, False, True))\n_t(\"ula(128, 128, 'soma') == (0, True, True)\", lambda: ula(128, 128, 'soma') == (0, True, True))\n_t(\"ula(9", "report": "TESTES ula: 7 de 7 passaram\n  ok     ula(2, 3, 'soma') == (5, False, False)\n  ok     ula(200, 100, 'soma') == (44, False, True)\n  ok     ula(128, 128, 'soma') == (0, True, True)\n  ok     ula(9, 4, 'sub') == (5, False, True)\n  ok     ula(4, 9, 'sub') == (251, False, False)\n  ok     ula(7, 7, 'sub') =", "review": null, "status": "instalado", "tester": "Nina", "builder": "Kai", "attempts": 1, "reviewer": "Bia", "tester_ai": true, "builder_ai": true, "reviewer_ai": true}, {"at": "2026-12-11T11:50:33.498804-03:00", "key": "registrador", "ord": 2, "code": "def registrador(atual, carregar, valor):\n    return valor % 256 if carregar else atual", "deps": [], "name": "Registradores A e B", "spec": "def registrador(atual, carregar, valor): um registrador de 8 bits. Se carregar for True, retorna valor % 256 (guarda o valor novo); senão retorna atual, sem mudar.", "tests": "_t(\"registrador(5, False, 9) == 5\", lambda: registrador(5, False, 9) == 5)\n_t(\"registrador(5, True, 9) == 9\", lambda: registrador(5, True, 9) == 9)\n_t(\"registrador(0, True, 300) == 44\", lambda: registrador(0, True, 300) == 44)\n_t(\"registrador(0, True, -1) == 255\", lambda: registrador(0, True, -1) ==", "report": "TESTES registrador: 4 de 4 passaram\n  ok     registrador(5, False, 9) == 5\n  ok     registrador(5, True, 9) == 9\n  ok     registrador(0, True, 300) == 44\n  ok     registrador(0, True, -1) == 255\n", "review": null, "status": "instalado", "tester": "Kai", "builder": "Leo", "attempts": 1, "reviewer": "Davi", "tester_ai": true, "builder_ai": true, "reviewer_ai": true}, {"at": "2026-12-11T11:50:33.814327-03:00", "key": "contador", "ord": 3, "code": "def contador(pc, pular, destino):\n    return destino % 16 if pular else (pc + 1) % 16", "deps": [], "name": "Contador de programa (PC)", "spec": "def contador(pc, pular, destino): contador de programa de 4 bits (endereços 0 a 15). Se pular for True, retorna destino % 16; senão retorna (pc + 1) % 16.", "tests": "_t(\"contador(0, False, 0) == 1\", lambda: contador(0, False, 0) == 1)\n_t(\"contador(15, False, 3) == 0 (dá a volta)\", lambda: contador(15, False, 3) == 0)\n_t(\"contador(4, True, 9) == 9\", lambda: contador(4, True, 9) == 9)\n_t(\"contador(4, True, 18) == 2\", lambda: contador(4, True, 18) == 2)", "report": "TESTES contador: 4 de 4 passaram\n  ok     contador(0, False, 0) == 1\n  ok     contador(15, False, 3) == 0 (dá a volta)\n  ok     contador(4, True, 9) == 9\n  ok     contador(4, True, 18) == 2\n", "review": null, "status": "instalado", "tester": "Bia", "builder": "Nina", "attempts": 1, "reviewer": "Kai", "tester_ai": true, "builder_ai": true, "reviewer_ai": true}, {"at": "2026-12-11T11:50:34.12738-03:00", "key": "memoria", "ord": 4, "code": "def ram_ler(ram, endereco):\n    return ram[endereco % 16]\ndef ram_escrever(ram, endereco, valor):\n    n = list(ram); n[endereco % 16] = valor % 256; return n", "deps": [], "name": "Memória RAM (16 bytes)", "spec": "A RAM é uma lista de 16 inteiros (0 a 255). def ram_ler(ram, endereco): retorna ram[endereco % 16]. def ram_escrever(ram, endereco, valor): retorna uma NOVA lista igual à ram, mas com a posição endere", "tests": "_r = list(range(16))\n_t(\"ram_ler(ram, 3) == 3\", lambda: ram_ler(_r, 3) == 3)\n_t(\"ram_ler(ram, 19) == 3 (endereço dá a volta)\", lambda: ram_ler(_r, 19) == 3)\n_t(\"ram_escrever(ram, 2, 300) grava 44 na posição 2\", lambda: ram_escrever(_r, 2, 300)[2] == 44)\n_t(\"ram_escrever não altera a lista original\",", "report": "TESTES memoria: 5 de 5 passaram\n  ok     ram_ler(ram, 3) == 3\n  ok     ram_ler(ram, 19) == 3 (endereço dá a volta)\n  ok     ram_escrever(ram, 2, 300) grava 44 na posição 2\n  ok     ram_escrever não altera a lista original\n  ok     ram_escrever devolve 16 posições\n", "review": null, "status": "instalado", "tester": "Leo", "builder": "Bia", "attempts": 1, "reviewer": "Leo", "tester_ai": true, "builder_ai": true, "reviewer_ai": true}, {"at": "2026-12-11T11:50:34.729727-03:00", "key": "instrucao", "ord": 5, "code": "def separar(byte):\n    return (byte >> 4) & 15, byte & 15\ndef juntar(opcode, argumento):\n    return (opcode % 16) * 16 + argumento % 16", "deps": [], "name": "Registrador de instrução", "spec": "Cada instrução ocupa 1 byte: os 4 bits altos são o opcode e os 4 bits baixos são o argumento (0 a 15). def separar(byte): retorna a tupla (opcode, argumento). def juntar(opcode, argumento): o inverso,", "tests": "_t(\"separar(0x1E) == (1, 14)\", lambda: separar(0x1E) == (1, 14))\n_t(\"separar(0xF0) == (15, 0)\", lambda: separar(0xF0) == (15, 0))\n_t(\"separar(0) == (0, 0)\", lambda: separar(0) == (0, 0))\n_t(\"juntar(2, 15) == 0x2F\", lambda: juntar(2, 15) == 0x2F)\n_t(\"juntar(*separar(b)) == b para todo byte\", lambda: ", "report": "TESTES instrucao: 5 de 5 passaram\n  ok     separar(0x1E) == (1, 14)\n  ok     separar(0xF0) == (15, 0)\n  ok     separar(0) == (0, 0)\n  ok     juntar(2, 15) == 0x2F\n  ok     juntar(*separar(b)) == b para todo byte\n", "review": null, "status": "instalado", "tester": "Davi", "builder": "Kai", "attempts": 1, "reviewer": "Bia", "tester_ai": true, "builder_ai": true, "reviewer_ai": true}, {"at": "2026-12-11T11:50:34.433161-03:00", "key": "decodificador", "ord": 6, "code": "_TAB = {0: 'NOP', 1: 'LDA', 2: 'ADD', 3: 'SUB', 4: 'STA', 5: 'LDI', 6: 'JMP', 7: 'JC', 8: 'JZ', 14: 'OUT', 15: 'HLT'}\ndef decodificar(opcode):\n    return _TAB.get(opcode, 'NOP')\ndef codificar(nome):\n    for k, v in _TAB.items():\n        if v == str(nome).upper(): return k\n    raise ValueError(nome)", "deps": [], "name": "Decodificador de instruções", "spec": "def decodificar(opcode): retorna o nome da instrução (em maiúsculas) pela tabela: 0 NOP, 1 LDA, 2 ADD, 3 SUB, 4 STA, 5 LDI, 6 JMP, 7 JC, 8 JZ, 14 OUT, 15 HLT; opcodes fora da tabela (9 a 13) são 'NOP'", "tests": "_t(\"decodificar(1) == 'LDA'\", lambda: decodificar(1) == 'LDA')\n_t(\"decodificar(14) == 'OUT' e decodificar(15) == 'HLT'\", lambda: decodificar(14) == 'OUT' and decodificar(15) == 'HLT')\n_t(\"decodificar(10) == 'NOP'\", lambda: decodificar(10) == 'NOP')\n_t(\"codificar('add') == 2 e codificar('JZ') == 8\", ", "report": "TESTES decodificador: 6 de 6 passaram\n  ok     decodificar(1) == 'LDA'\n  ok     decodificar(14) == 'OUT' e decodificar(15) == 'HLT'\n  ok     decodificar(10) == 'NOP'\n  ok     codificar('add') == 2 e codificar('JZ') == 8\n  ok     codificar(decodificar(o)) == o para toda a tabela\n  ok     codificar('X", "review": null, "status": "instalado", "tester": "Nina", "builder": "Davi", "attempts": 1, "reviewer": "Nina", "tester_ai": true, "builder_ai": true, "reviewer_ai": true}, {"at": "2026-12-11T11:50:35.042722-03:00", "key": "controle", "ord": 7, "code": "def deve_pular(nome, zero, carry):\n    return True if nome == 'JMP' else bool(carry) if nome == 'JC' else bool(zero) if nome == 'JZ' else False", "deps": [], "name": "Unidade de controle de desvios", "spec": "def deve_pular(nome, zero, carry): retorna True se nome == 'JMP'; se nome == 'JC' retorna carry; se nome == 'JZ' retorna zero; para qualquer outra instrução retorna False.", "tests": "_t(\"deve_pular('JMP', False, False) é verdadeiro\", lambda: deve_pular('JMP', False, False) == True)\n_t(\"deve_pular('JC', False, True) é verdadeiro\", lambda: deve_pular('JC', False, True) == True)\n_t(\"deve_pular('JC', True, False) é falso\", lambda: deve_pular('JC', True, False) == False)\n_t(\"deve_pul", "report": "TESTES controle: 6 de 6 passaram\n  ok     deve_pular('JMP', False, False) é verdadeiro\n  ok     deve_pular('JC', False, True) é verdadeiro\n  ok     deve_pular('JC', True, False) é falso\n  ok     deve_pular('JZ', True, False) é verdadeiro\n  ok     deve_pular('JZ', False, True) é falso\n  ok     deve_p", "review": null, "status": "instalado", "tester": "Kai", "builder": "Leo", "attempts": 1, "reviewer": "Davi", "tester_ai": true, "builder_ai": true, "reviewer_ai": true}, {"at": "2026-12-11T11:50:35.370731-03:00", "key": "saida", "ord": 8, "code": "def mostrar(valor):\n    v = valor % 256\n    return f\"{v:3d} | {v:08b}\"", "deps": [], "name": "Painel de saída", "spec": "def mostrar(valor): formata o valor do registrador de saída (use valor % 256): o número em decimal alinhado à direita em 3 casas, um espaço, uma barra vertical, um espaço e os 8 bits. Exemplo: mostrar", "tests": "_t(\"mostrar(5) == '  5 | 00000101'\", lambda: mostrar(5) == '  5 | 00000101')\n_t(\"mostrar(255) == '255 | 11111111'\", lambda: mostrar(255) == '255 | 11111111')\n_t(\"mostrar(0) == '  0 | 00000000'\", lambda: mostrar(0) == '  0 | 00000000')\n_t(\"mostrar(256) == '  0 | 00000000'\", lambda: mostrar(256) == ' ", "report": "TESTES saida: 4 de 4 passaram\n  ok     mostrar(5) == '  5 | 00000101'\n  ok     mostrar(255) == '255 | 11111111'\n  ok     mostrar(0) == '  0 | 00000000'\n  ok     mostrar(256) == '  0 | 00000000'\n", "review": null, "status": "instalado", "tester": "Bia", "builder": "Nina", "attempts": 1, "reviewer": "Kai", "tester_ai": true, "builder_ai": true, "reviewer_ai": true}, {"at": "2026-12-11T11:50:35.719251-03:00", "key": "montador", "ord": 9, "code": "_OPS = {'NOP': 0, 'LDA': 1, 'ADD': 2, 'SUB': 3, 'STA': 4, 'LDI': 5, 'JMP': 6, 'JC': 7, 'JZ': 8, 'OUT': 14, 'HLT': 15}\ndef montar(texto):\n    ram = [0] * 16; end = 0\n    for linha in texto.split('\\n'):\n        linha = linha.split(';')[0].strip()\n        if not linha: continue\n        if ':' in linha:", "deps": [], "name": "Montador (assembler)", "spec": "def montar(texto): recebe o programa em texto, uma instrução por linha, e retorna uma lista de 16 inteiros (a RAM inicial). Tudo depois de ';' é comentário; linhas vazias são ignoradas; cada linha ocu", "tests": "_t(\"montar('LDI 3\\\\nOUT\\\\nHLT') começa com [0x53, 0xE0, 0xF0] e tem 16 bytes\", lambda: montar('LDI 3\\nOUT\\nHLT') == [0x53, 0xE0, 0xF0] + [0] * 13)\n_t(\"comentários, minúsculas, 'N:' e dados\", lambda: montar('lda 14 ; carrega\\n\\nadd 15\\nout\\nhlt\\n14: 28\\n14') == [0x1E, 0x2F, 0xE0, 0xF0] + [0] * 10 + [", "report": "TESTES montador: 7 de 7 passaram\n  ok     montar('LDI 3\\nOUT\\nHLT') começa com [0x53, 0xE0, 0xF0] e tem 16 bytes\n  ok     comentários, minúsculas, 'N:' e dados\n  ok     montar('') == 16 zeros\n  ok     montar('5: 200')[5] == 200\n  ok     montar('JMP 0')[0] == 0x60\n  ok     mnemônico desconhecido leva", "review": null, "status": "instalado", "tester": "Leo", "builder": "Bia", "attempts": 1, "reviewer": "Leo", "tester_ai": true, "builder_ai": true, "reviewer_ai": true}, {"at": "2026-12-11T11:50:36.126408-03:00", "key": "cpu", "ord": 10, "code": "def passo(estado):\n    e = dict(estado)\n    if e['parado']: return e\n    byte = ram_ler(e['ram'], e['pc']); op, arg = separar(byte); nome = decodificar(op)\n    e['pc'] = contador(e['pc'], False, 0)\n    if nome == 'LDA': e['a'] = registrador(e['a'], True, ram_ler(e['ram'], arg))\n    elif nome in ('AD", "deps": ["ula", "registrador", "contador", "memoria", "instrucao", "decodificador", "controle"], "name": "CPU (ciclo busca-decodifica-executa)", "spec": "def passo(estado): executa UM ciclo completo do computador usando os módulos já instalados (ram_ler, ram_escrever, separar, decodificar, ula, registrador, contador, deve_pular). estado é um dicionário", "tests": "def _novo(prog, dados=None):\n    ram = list(prog) + [0] * (16 - len(prog))\n    for k, v in (dados or {}).items(): ram[k] = v\n    return {'pc': 0, 'a': 0, 'b': 0, 'ram': ram, 'zero': False, 'carry': False, 'saida': [], 'parado': False}\ndef _rodar(e, n=100):\n    for _ in range(n):\n        if e['parado", "report": "TESTES cpu: 8 de 8 passaram\n  ok     LDI 3; OUT; HLT mostra [3] e para no endereço 3\n  ok     LDA 14; ADD 15; OUT; HLT com 28 e 14 mostra [42]\n  ok     SUB que dá zero liga a flag e JZ desvia (mostra [9])\n  ok     STA grava na RAM: LDI 7; STA 13; LDA 13; OUT mostra [7]\n  ok     laço com JMP conta 3,", "review": null, "status": "instalado", "tester": "Davi", "builder": "Nina", "attempts": 1, "reviewer": "Kai", "tester_ai": true, "builder_ai": true, "reviewer_ai": true}, {"at": "2026-12-11T11:50:36.504608-03:00", "key": "maquina", "ord": 11, "code": "def rodar(programa):\n    e = {'pc': 0, 'a': 0, 'b': 0, 'ram': montar(programa), 'zero': False, 'carry': False, 'saida': [], 'parado': False}\n    for _ in range(256):\n        if e['parado']: break\n        e = passo(e)\n    return e['saida']", "deps": ["montador", "cpu"], "name": "Máquina (liga tudo)", "spec": "def rodar(programa): monta e roda até HLT, devolve a saída", "tests": "_t('a', lambda: rodar('LDI 3\\nOUT\\nHLT') == [3])\n_t('b', lambda: rodar('') == [])\n_t('c', lambda: rodar('LDI 1\\nOUT\\nOUT\\nHLT') == [1, 1])", "report": "TESTES maquina: 3 de 3 passaram\n  ok     a\n  ok     b\n  ok     c\n", "review": null, "status": "instalado", "tester": "Nina", "builder": "Bia", "attempts": 1, "reviewer": "Leo", "tester_ai": true, "builder_ai": true, "reviewer_ai": true}], "plan_id": 1, "missions": [{"n": 1, "who": "Kai", "done": true, "title": "Mostre o número 7.", "expected": [7]}, {"n": 2, "who": "Bia", "done": true, "title": "Some 7 + 5 e mostre o resultado.", "expected": [12]}, {"n": 3, "who": "Leo", "done": true, "title": "Conte de 5 até 0, mostrando cada número.", "expected": [5, 4, 3, 2, 1, 0]}, {"n": 4, "who": null, "done": true, "title": "Multiplique 6 por 7 com somas repetidas (um laço) e mostre o resultado.", "expected": [42]}, {"n": 5, "who": null, "done": true, "title": "Mostre os 8 primeiros números de Fibonacci (0, 1, 1, 2, 3, 5, 8, 13).", "expected": [0, 1, 1, 2, 3, 5, 8, 13]}], "programs": [{"at": "2026-12-11T11:50:38.145716-03:00", "id": 5, "who": "Igor", "saida": [9], "title": "livre", "output": "9\n1 valores na saída", "passed": null, "source": "LDI 9\nOUT\nHLT", "status": "pronto", "mission": null, "is_agent": false}, {"at": "2026-12-11T11:50:37.75081-03:00", "id": 4, "who": "Davi", "saida": [1], "title": "m", "output": "1\n1 valores na saída", "passed": false, "source": "LDI 1\nOUT\nHLT", "status": "pronto", "mission": 4, "is_agent": true}, {"at": "2026-12-11T11:50:37.43933-03:00", "id": 3, "who": "Leo", "saida": [5, 4, 3, 2, 1, 0], "title": "m", "output": "5\n4\n3\n2\n1\n0\n6 valores na saída", "passed": true, "source": "LDA 15\nOUT\nSUB 14\nJZ 5\nJMP 1\n5: OUT\nHLT\n14: 1\n15: 5", "status": "pronto", "mission": 3, "is_agent": true}]};
// Cliente de API simulado. Faz o papel do backend: toda regra de visibilidade
// é aplicada aqui, nunca no renderer. Trocar por chamadas REST mantém o contrato.
import { POSTS, EDGES, SAVED, ME, USERS, TOPICS } from '../domain/data.js';

const posts = new Map(POSTS.map(p => [p.id, p]));
const edges = EDGES.map(e => ({ ...e }));
const saved = new Set(SAVED);
const rejected = new Set();
let seq = 0;
const wait = (v) => new Promise(r => setTimeout(() => r(v), 90 + Math.random() * 120));

const canSee = (p) => p && !p.deleted_at && (p.visibility === 'publica' || p.author_id === ME);
const inPersonal = (p) => p.author_id === ME || saved.has(p.id);
const edgeOk = (e, scope) => !rejected.has(e.id) && canSee(posts.get(e.source)) && canSee(posts.get(e.target)) && (e.scope !== 'pessoal' || scope === 'pessoal');
const dormant = (p) => p.memory_state === 'LATENTE' || p.memory_state === 'ADORMECENDO';
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

function edgesAmongSync(ids, scope) {
  const set = new Set(ids);
  return edges.filter(e => set.has(e.source) && set.has(e.target) && edgeOk(e, scope)).map(e => ({ ...e }));
}

export const api = {
  member: true,
  isFollowing: () => false,
  async follow() { throw new Error('Seguir fica disponível na versão conectada ao banco.'); },
  followInfo: async () => ({ followers: 0, following: 0, i_follow: false }),
  followList: async () => [],
  searchPeople: async () => [],
  npcList: async () => new Map(),
  npcThread: async () => [],
  cityBuilds: async () => [],
  runList: async () => [],
  async npcFresh() { return this.npcList(); },
  async terminalSay() { throw new Error('O assistente funciona na versão conectada ao banco.'); },
  terminalHistory: async () => [],
  forgetMe: async () => 0,
  diskList: async () => [],
  async runBuild() { throw new Error('A obra funciona na versão conectada ao banco.'); },
  async runAdd() { throw new Error('O terminal funciona na versão conectada ao banco.'); },
  runClaim: async () => null,
  runResult: async () => {},
  cityEnergy: async () => ({ amount: 300, cap: 400, regen_per_hour: 45 }),
  cityScreen: async () => [],
  computerStatus: async () => {
    const d = JSON.parse(JSON.stringify(DEMO_PC)), q = typeof location !== 'undefined' ? location.search : '';
    if (q.includes('pcplanta')) { d.phase = 'planta'; d.plan_id = null; d.modules = []; d.programs = []; d.state = { programs_run: 0 }; d.plans.forEach((p, i) => { p.votes = [2, 1, 0][i] ?? 0; }); }
    if (q.includes('pcparcial')) { d.phase = 'construcao'; const st = ['instalado', 'instalado', 'revisao', 'instalado', 'teste', 'aberto', 'instalado', 'testes', 'teste', 'aberto', 'testes']; d.modules.forEach((m, i) => { m.status = st[i] || 'testes'; if (m.status === 'testes') { m.builder = null; m.tester = null; } if (m.status === 'aberto') m.builder = null; }); d.missions.forEach(x => { x.done = false; }); d.programs = []; d.state = { programs_run: 0 }; }
    return d;
  },
  async programAdd() { throw new Error('O computador funciona na versão conectada ao banco.'); },
  cityProject: async () => null,
  myCityPos: async () => null,
  saveCityPos: async () => {},
  async buildAdd() { throw new Error('A obra coletiva funciona na versão conectada ao banco.'); },
  async buildRemove() {},
  npcGroupThread: async () => [],
  async npcGroupSay() { throw new Error('Os moradores conversam na versão conectada ao banco.'); },
  async npcSay() { throw new Error('Os moradores conversam na versão conectada ao banco.'); },
  me: ME, users: USERS, topics: TOPICS,
  isSaved: (id) => saved.has(id),
  toggleSaved(id) { saved.has(id) ? saved.delete(id) : saved.add(id); return saved.has(id); },

  stats() {
    const pub = POSTS.filter(canSee);
    return { global: pub.length, personal: pub.filter(inPersonal).length, topics: Object.keys(TOPICS).length };
  },

  seed(scope, perTopic = 3) {
    let list;
    if (scope === 'pessoal') list = POSTS.filter(p => canSee(p) && inPersonal(p));
    else {
      list = [];
      for (const t of Object.keys(TOPICS)) list.push(...POSTS.filter(p => p.topic === t && canSee(p) && !dormant(p)).slice(0, perTopic));
    }
    return wait({ nodes: list, edges: edgesAmongSync(list.map(p => p.id), scope) });
  },

  // Paginação por vizinhança: devolve até `limit` vizinhos ainda não carregados.
  neighborhood(id, scope, loaded, limit = 5) {
    const cand = [];
    for (const e of edges) {
      if (!edgeOk(e, scope)) continue;
      const other = e.source === id ? e.target : e.target === id ? e.source : null;
      if (other && !loaded.includes(other) && !cand.includes(other)) cand.push(other);
    }
    cand.sort((a, b) => dormant(posts.get(a)) - dormant(posts.get(b)));
    const pick = cand.slice(0, limit).map(i => posts.get(i));
    return wait({ nodes: pick, edges: edgesAmongSync([...loaded, ...pick.map(p => p.id)], scope), remaining: cand.length - pick.length });
  },

  byIds(ids, scope) {
    const list = ids.map(i => posts.get(i)).filter(canSee);
    return wait({ nodes: list, edges: edgesAmongSync(list.map(p => p.id), scope) });
  },
  edgesAmong: (ids, scope) => wait(edgesAmongSync(ids, scope)),

  search(q) {
    const n = norm(q.trim());
    if (!n) return wait([]);
    const hits = POSTS.filter(canSee).map(p => {
      const hay = norm([p.title, p.content_text, p.keywords.join(' '), TOPICS[p.topic].name, USERS[p.author_id].username].join(' '));
      let s = 0; for (const w of n.split(/\s+/)) if (hay.includes(w)) s++;
      return { p, s };
    }).filter(h => h.s > 0).sort((a, b) => b.s - a.s).slice(0, 6).map(h => h.p);
    return wait(hits);
  },

  myProfile() {
    let saved = {}; try { saved = JSON.parse(localStorage.getItem('noscroll.mock.profile') || '{}'); } catch (e) {}
    return wait({ id: ME, username: 'voce', display_name: 'Você', bio: '', pronouns: '', location: '', website: '', gender_identity: [], show_gender: false, avatar: {}, created_at: '2026-11-30T12:00:00Z', stats: { posts: POSTS.filter(p => p.author_id === ME).length, saved: saved.length || SAVED.length, edges: 4 }, ...saved });
  },
  async updateProfile(f) {
    if (f.username && !/^[a-z0-9._]{3,24}$/.test(f.username)) throw new Error('O @ precisa ter de 3 a 24 caracteres: letras minúsculas, números, ponto ou sublinhado.');
    try { localStorage.setItem('noscroll.mock.profile', JSON.stringify(f)); } catch (e) {}
    return api.myProfile();
  },
  async uploadPhoto(blob) { const url = URL.createObjectURL(blob); let s = {}; try { s = JSON.parse(localStorage.getItem('noscroll.mock.profile') || '{}'); } catch (e) {} s.avatar_url = url; try { localStorage.setItem('noscroll.mock.profile', JSON.stringify(s)); } catch (e) {} return api.myProfile(); },
  async removePhoto() { let s = {}; try { s = JSON.parse(localStorage.getItem('noscroll.mock.profile') || '{}'); } catch (e) {} s.avatar_url = null; try { localStorage.setItem('noscroll.mock.profile', JSON.stringify(s)); } catch (e) {} return api.myProfile(); },
  publicProfile(id) { const u = USERS[id] || USERS.voce; return wait({ id, username: u.username, display_name: u.display_name, bio: 'Perfil de demonstração', pronouns: '', gender_identity: [], posts: POSTS.filter(p => p.author_id === id).length, avatar: {} }); },
  cityPeople() { let mine = {}; try { mine = JSON.parse(localStorage.getItem('noscroll.mock.profile') || '{}').avatar || {}; } catch (e) {} return wait(Object.entries(USERS).map(([id, u]) => ({ id, username: u.username, display_name: u.display_name, avatar: id === ME ? mine : {} }))); },
  createPost() { throw new Error('Publicar fica disponível na versão conectada ao banco.'); },
  advanceEdge(id) {
    const e = edges.find(x => x.id === id); if (!e) return null;
    if (e.status === 'inferida') e.status = 'proposta';
    else if (e.status === 'proposta' || e.status === 'contestada') e.status = 'corroborada';
    return { ...e };
  },
  contestEdge(id) { const e = edges.find(x => x.id === id); if (e) e.status = 'contestada'; return e && { ...e }; },
  rejectEdge(id) { rejected.add(id); },
  createEdge(source, target, note, scope) {
    const e = { id: 'n' + (seq++), source, target, relationship_type: 'humana', origin_type: 'humana', status: 'proposta', note, creator_id: ME, scope: scope === 'pessoal' ? 'pessoal' : 'publico' };
    edges.push(e); return { ...e };
  },
};
