const assert = require('assert');
const P = require('../apps-script/Parse.js');
const t = `REMETENTE
Loja X Ltda
DESTINATÁRIO
MARIA DE SOUZA
Rua das Flores, 100 - Bloco 2 Apto 304
79002-123 Campo Grande MS
AB 123 456 789 BR`;
const r = P.parseEtiqueta(t);
assert.deepStrictEqual(r, { codigo: 'AB123456789BR', nome: 'Maria De Souza', bloco: '2', apto: '304', cep: '79002-123' });
assert.strictEqual(P.parseEtiqueta('Bl B ap 12').bloco, 'B');
assert.strictEqual(P.parseEtiqueta('AP304').apto, '304');
assert.strictEqual(P.parseEtiqueta('').codigo, '');
assert(P.cepIgual('79002123', '79002-123'));
assert.strictEqual(P.nomeArquivo(r, '2026-12-07', '10:17', 'jpg'), 'B02-AP304_Maria-Souza_AB123456789BR_2026-12-07_10h17.jpg');
const h = P.cabecalhoDia(2026, 12, 7);
assert.strictEqual(h, 'ENCOMENDAS — segunda, 07/12/2026');
let log = P.adicionarLinhaLog('', 'entrada', 'E1', h);
log = P.adicionarLinhaLog(log, 'saida', 'S1', h);
log = P.adicionarLinhaLog(log, 'entrada', 'E2', h);
assert.strictEqual(log, `${h}\nENTRADAS\nE1\nE2\n\nSAÍDAS\nS1\n`);
assert.strictEqual(P.diasEntre('2026-12-07 10:17', '2026-12-10'), 3);
assert.strictEqual(P.diasEntre('2026-11-30', '2026-12-01'), 1);
assert.deepStrictEqual([0, 1, 3].map(P.depois), ['no mesmo dia', '1 dia depois', '3 dias depois']);
assert.deepStrictEqual([0, 1, 7].map(P.ha), ['chegou no dia', 'há 1 dia', 'há 7 dias']);
assert.strictEqual(P.nomeArquivo({ bloco: 'B', apto: '12', nome: 'João Pereira Lima', codigo: 'CD1' }, '2026-12-07', '14:29', 'jpg'), 'BLB-AP12_Joao-Lima_CD1_2026-12-07_14h29.jpg');
assert.deepStrictEqual(P.periodoSemana('2026-12-07'), { de: '2026-11-30', ate: '2026-12-06' });
assert.deepStrictEqual(P.periodoMes('2026-01-01'), { de: '2025-12-01', ate: '2025-12-31' });
assert.deepStrictEqual(P.periodoMes('2026-03-01'), { de: '2026-02-01', ate: '2026-02-28' });
assert.strictEqual(P.ddmm('2026-12-06'), '06/12');
assert.strictEqual(P.paraCsv([['a', 'b"c'], ['1', '2']]), '\uFEFF"a","b""c"\r\n"1","2"');
assert.strictEqual(P.paraCsv([['=1+1', '+x', '-y', '@z', 'ok']]), '\uFEFF"\'=1+1","\'+x","\'-y","\'@z","ok"');
assert(P.corpoBackup('2026-11-30', '2026-12-06', 3, 2, 5).includes('Entradas no período: 3'));
console.log('ok');

assert.strictEqual(P.limpa('  a\n\tb  ', 3), 'a b');
assert.strictEqual(P.limpa(null), '');
assert.strictEqual(P.semFormula('=HYPERLINK("x")'), "'=HYPERLINK(\"x\")");
assert.strictEqual(P.semFormula('Bloco 2'), 'Bloco 2');
console.log('ok seguranca');
