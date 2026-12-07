// Funções puras (sem Google): testáveis em Node (tests/parse.test.js).
var DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

function semAcento(s) { return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
function titulo(s) {
  return s.toLowerCase().replace(/(^|\s)([a-zà-ú])/g, function (m, a, b) { return a + b.toUpperCase(); });
}

function extrairCodigo(texto) {
  var up = texto.toUpperCase(), m;
  if ((m = up.match(/\b[A-Z]{2}\s?(?:\d\s?){9}[A-Z]{2}\b/))) return m[0].replace(/\s/g, '');
  if ((m = up.match(/\bBR\d{11,15}[A-Z]?\b/))) return m[0];
  if ((m = up.match(/(?:RASTREI\w*|C[OÓ]DIGO|TRACKING|PEDIDO)\s*[:#]?\s*([A-Z0-9-]{8,})/))) return m[1];
  if ((m = up.match(/\b\d{12,22}\b/))) return m[0];
  return '';
}

function extrairNome(linhas) {
  for (var i = 0; i < linhas.length; i++) {
    var m = linhas[i].match(/^(?:destinat[aá]rio|dest\.?|para|nome)\b\s*[:\-]?\s*(.*)$/i);
    if (!m) continue;
    var cand = [m[1]].concat(linhas.slice(i + 1, i + 3));
    for (var j = 0; j < cand.length; j++) {
      var n = cand[j].replace(/[^A-Za-zÀ-ú\s'.]/g, ' ').replace(/\s+/g, ' ').trim();
      if (n.split(' ').length >= 2 && !/remetente|^rua|^av\b|avenida/i.test(n)) return titulo(n);
    }
  }
  return '';
}

function parseEtiqueta(texto) {
  texto = texto || '';
  var linhas = texto.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
  var bl = texto.match(/\b(?:bloco|bl|torre)\.?[\s:\-–]*([A-Za-z]|\d{1,2}[A-Za-z]?)(?![A-Za-z0-9])/i);
  var ap = texto.match(/\b(?:apartamento|apto|apt|ap)\.?[\s:\-–nº°.]*(\d{1,4}[A-Za-z]?)\b/i);
  var cep = texto.match(/\b\d{5}-?\d{3}\b/);
  return {
    codigo: extrairCodigo(texto),
    nome: extrairNome(linhas),
    bloco: bl ? bl[1].toUpperCase() : '',
    apto: ap ? ap[1].toUpperCase() : '',
    cep: cep ? cep[0].replace(/^(\d{5})-?(\d{3})$/, '$1-$2') : ''
  };
}

function cepIgual(a, b) { return String(a || '').replace(/\D/g, '') === String(b || '').replace(/\D/g, ''); }

// B02-AP304_Nome-Sobrenome_CODIGO_2026-12-07_10h17.jpg
// texto vindo do app: uma linha só (não forja linhas no log), tamanho limitado, e nunca vira fórmula na planilha
function limpa(v, max) { return String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').trim().slice(0, max || 120); }
function semFormula(v) { var s = String(v); return /^[=+\-@]/.test(s) ? "'" + s : s; }

function nomeArquivo(r, dataISO, hhmm, ext) {
  var bl = /^\d$/.test(r.bloco) ? '0' + r.bloco : r.bloco || 'XX';
  var p = semAcento(r.nome || '').split(/\s+/).filter(Boolean);
  var nome = p.length ? (p.length > 1 ? p[0] + '-' + p[p.length - 1] : p[0]) : 'SemNome';
  var limpo = function (s) { return semAcento(s).replace(/[^A-Za-z0-9-]/g, ''); };
  return [(/^[A-Za-z]/.test(bl) ? 'BL' : 'B') + limpo(bl) + '-AP' + limpo(r.apto || 'XX'), limpo(nome), limpo(r.codigo || 'SEMCODIGO'),
    dataISO + '_' + hhmm.replace(':', 'h')].join('_') + '.' + ext;
}

function cabecalhoDia(y, m, d) {
  var dia = DIAS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  var p = function (n) { return (n < 10 ? '0' : '') + n; };
  return 'ENCOMENDAS — ' + dia + ', ' + p(d) + '/' + p(m) + '/' + y;
}

function adicionarLinhaLog(texto, tipo, linha, cabecalho) {
  if (!texto) texto = cabecalho + '\nENTRADAS\n\nSAÍDAS\n';
  var i = texto.indexOf('\nSAÍDAS');
  if (tipo === 'entrada') {
    var ent = texto.slice(0, i).replace(/\s+$/, '');
    return ent + '\n' + linha + '\n' + texto.slice(i);
  }
  return texto.replace(/\s+$/, '') + '\n' + linha + '\n';
}
// dias corridos entre duas datas 'yyyy-MM-dd[ HH:mm]'
function diasEntre(a, b) {
  var t = function (x) { var p = x.slice(0, 10).split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); };
  return Math.round((t(b) - t(a)) / 86400000);
}
function depois(n) { return n <= 0 ? 'no mesmo dia' : n === 1 ? '1 dia depois' : n + ' dias depois'; }
function ha(n) { return n <= 0 ? 'chegou no dia' : n === 1 ? 'há 1 dia' : 'há ' + n + ' dias'; }
// ---- backup ----
function isoMais(iso, n) { var p = iso.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n)).toISOString().slice(0, 10); }
function ddmm(iso) { return iso.slice(8, 10) + '/' + iso.slice(5, 7); }
function periodoSemana(hoje) { return { de: isoMais(hoje, -7), ate: isoMais(hoje, -1) }; } // segunda 7h: segunda a domingo anteriores
function periodoMes(hoje) { var ate = isoMais(hoje.slice(0, 8) + '01', -1); return { de: ate.slice(0, 8) + '01', ate: ate }; } // dia 1º: mês anterior inteiro
function paraCsv(linhas) {
  return '\uFEFF' + linhas.map(function (l) { return l.map(function (c) { var t = String(c); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; }).join(','); }).join('\r\n');
}
function corpoBackup(de, ate, ent, sai, ab) {
  return 'Olá!\n\nEste é o backup automático das encomendas do condomínio, de ' + ddmm(de) + ' a ' + ddmm(ate) + '.\n\n' +
    '• Entradas no período: ' + ent + '\n• Saídas no período: ' + sai + '\n• Aguardando retirada agora: ' + ab + '\n\n' +
    'Em anexo: o log do período (texto) e a planilha completa (CSV, abre no Excel ou no Google Planilhas).';
}
if (typeof module !== 'undefined') module.exports = { limpa: limpa, semFormula: semFormula, parseEtiqueta, cepIgual, nomeArquivo, cabecalhoDia, adicionarLinhaLog, diasEntre, depois, ha, isoMais, ddmm, periodoSemana, periodoMes, paraCsv, corpoBackup };
