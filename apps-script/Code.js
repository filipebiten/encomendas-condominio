// Backend das encomendas. Todo request exige PIN (Script Properties: PIN).
var NOME_PLANILHA = 'Encomendas (TESTE)';
var COLS = ['ID', 'Entrada', 'Bloco', 'Apto', 'Destinatário', 'Código', 'CEP', 'Recebido por',
  'Foto (id)', 'Foto (nome)', 'Status', 'Saída', 'Retirou', 'Entregue por', 'Assinatura (id)', 'Lembrado em'];
var C = {}; COLS.forEach(function (n, i) { C[n] = i; });
var PROPS = PropertiesService.getScriptProperties();

function doPost(e) {
  var lock = LockService.getScriptLock(), t0 = Date.now();
  try {
    var req = JSON.parse(e.postData.contents);
    lock.waitLock(30000); // lock antes do PIN: contador de falhas atômico
    var erroPin = autenticar(req);
    if (erroPin) return resp({ ok: false, erro: erroPin });
    var acoes = { registrar: registrar, config: config, ocr: ocr, salvarEntrada: salvarEntrada, pendentes: pendentes, saida: saida, consulta: consulta, dia: dia, salvarConfig: salvarConfig, ping: function () { return {}; }, resumo: resumo, backupAgora: backupAgora, foto: foto, lembrar: lembrar };
    if (!acoes[req.acao]) return resp({ ok: false, erro: 'Ação desconhecida' });
    var r = Object.assign({ ok: true }, acoes[req.acao](req)); r.servidorMs = Date.now() - t0; return resp(r);
  } catch (err) {
    return resp({ ok: false, erro: String(err.message || err) });
  } finally { try { lock.releaseLock(); } catch (x) {} }
}
function doGet() { return resp({ ok: true, app: 'encomendas' }); }
function resp(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// Cada aparelho troca o PIN, uma vez, por uma chave própria. A chave não cai no bloqueio de
// tentativas erradas (quem está de fora não trava a portaria) e deixa de valer quando o PIN muda.
function sha(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
function autenticar(req) {
  var certo = PROPS.getProperty('PIN');
  if (!certo) return 'PIN não configurado no servidor.';
  if (req.chave) {
    var rec = PROPS.getProperty('DEV_' + sha(req.chave).slice(0, 32));
    return rec && JSON.parse(rec).p === sha(certo).slice(0, 16) ? null : 'O PIN mudou. Digite o novo PIN.';
  }
  if (certo.length < 8) return 'O PIN do sistema é curto. Troque por um de 8 ou mais caracteres nas propriedades do script.';
  return checarPin(req.pin);
}
function registrar(req) {
  if (req.chave) throw new Error('Este aparelho já está registrado.');
  var atual = sha(PROPS.getProperty('PIN')).slice(0, 16), todas = PROPS.getProperties();
  var devs = Object.keys(todas).filter(function (k) { return k.indexOf('DEV_') === 0; });
  devs.forEach(function (k) { if (JSON.parse(todas[k]).p !== atual) PROPS.deleteProperty(k); }); // chaves do PIN antigo
  devs = devs.filter(function (k) { return JSON.parse(todas[k]).p === atual; })
    .sort(function (a, b) { return JSON.parse(todas[a]).t - JSON.parse(todas[b]).t; });
  while (devs.length >= 50) PROPS.deleteProperty(devs.shift()); // ponytail: teto de 50 aparelhos, apaga o mais antigo
  var chave = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  PROPS.setProperty('DEV_' + sha(chave).slice(0, 32), JSON.stringify({ p: atual, t: Date.now() }));
  return { chave: chave };
}

function checarPin(pin) {
  var cache = CacheService.getScriptCache();
  var falhas = Number(cache.get('falhas') || 0);
  if (falhas >= 5) return 'Muitas tentativas erradas. Aguarde 5 minutos.';
  var certo = PROPS.getProperty('PIN');
  if (!certo) return 'PIN não configurado no servidor.';
  if (String(pin || '') !== certo) { cache.put('falhas', String(falhas + 1), 300); return 'PIN incorreto.'; }
  cache.remove('falhas');
  return null;
}

// ---------- tempo ----------
function agora() {
  var d = new Date(), tz = Session.getScriptTimeZone(), f = function (p) { return Utilities.formatDate(d, tz, p); };
  return { iso: f('yyyy-MM-dd'), hhmm: f('HH:mm'), y: +f('yyyy'), m: +f('M'), d: +f('d'), dm: f('dd/MM') };
}
function txt(v) { // a planilha pode devolver Date no lugar do texto gravado
  return v instanceof Date ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm') : String(v);
}
function dmDeIso(s) { // 'yyyy-MM-dd HH:mm' -> 'dd/MM HH:mm'
  var m = /^\d{4}-(\d\d)-(\d\d) (\d\d:\d\d)$/.exec(s); return m ? m[2] + '/' + m[1] + ' ' + m[3] : s;
}

// ---------- planilha e pastas (criadas no primeiro uso) ----------
function planilha() {
  var id = PROPS.getProperty('SS_ID'), ss;
  if (id) { try { return SpreadsheetApp.openById(id); } catch (e) { /* ID inválido: cria de novo */ } }
  ss = SpreadsheetApp.create(NOME_PLANILHA);
  PROPS.setProperty('SS_ID', ss.getId()); // guarda já: evita planilha duplicada se parar no meio
  var reg = ss.getSheets()[0].setName('Registros');
  reg.getRange(1, 1, 1, COLS.length).setValues([COLS]).setFontWeight('bold');
  reg.setFrozenRows(1);
  reg.getRange(1, 1, reg.getMaxRows(), COLS.length).setNumberFormat('@'); // texto puro: nada vira fórmula
  var cfg = ss.insertSheet('Config');
  cfg.getRange('A1:B1').setValues([['CEP do condomínio', '']]);
  cfg.getRange('A3').setValue('Quem recebe');
  cfg.getRange('A4').setValue('Nome 1 (edite na aba Config)');
  cfg.getRange('A1').setFontWeight('bold'); cfg.getRange('A3').setFontWeight('bold');
  return ss;
}
function pastaRaiz() {
  var id = PROPS.getProperty('ROOT_ID');
  if (id) return DriveApp.getFolderById(id);
  var f = DriveApp.createFolder('Encomendas (TESTE)'); PROPS.setProperty('ROOT_ID', f.getId()); return f;
}
function sub(pai, nome, criar) {
  var it = pai.getFoldersByName(nome);
  return it.hasNext() ? it.next() : (criar ? pai.createFolder(nome) : null);
}
function pastaDia(t, criar) { return sub(pastaRaiz(), t.iso, criar); }

// ---------- ações ----------
function dono() { try { return String(Session.getEffectiveUser().getEmail() || ''); } catch (e) { return ''; } }
function config() {
  var s = planilha().getSheetByName('Config');
  if (s.getRange('A2').getValue() === 'E-mail de backup') s.getRange('A2:B2').clearContent(); // versão antiga: o backup agora vai para a própria conta
  var nomes = s.getRange(4, 1, Math.max(s.getLastRow() - 3, 1), 1).getValues()
    .map(function (r) { return String(r[0]).trim(); }).filter(Boolean);
  return { cep: String(s.getRange('B1').getValue() || ''), emailBackup: dono(), nomes: nomes };
}

function imagemOk(b64, max) { if (typeof b64 !== 'string' || !b64 || b64.length > max) throw new Error('Imagem inválida ou grande demais.'); return b64; }

function ocr(req) {
  var T = {}, m = Date.now(), lap = function (k) { var n = Date.now(); T[k] = n - m; m = n; };
  var blob = Utilities.newBlob(Utilities.base64Decode(imagemOk(req.imagem, 8e6)), 'image/jpeg', 'ocr.jpg'); lap('decodifica');
  var texto = '', aviso = '';
  try {
    var doc = Drive.Files.create({ name: 'ocr-temp', mimeType: 'application/vnd.google-apps.document' }, blob, { ocrLanguage: 'pt' }); lap('ocrDrive');
    try { texto = DocumentApp.openById(doc.id).getBody().getText(); lap('leDoc'); } finally { Drive.Files.update({ trashed: true }, doc.id); lap('lixeira'); }
  } catch (err) { aviso = 'OCR falhou: ' + err.message; }
  return { campos: parseEtiqueta(texto), aviso: aviso, tempos: T };
}

// Grava foto oficial + linha + log. 'uid' vem do app: reenvio da mesma entrada não duplica.
function salvarEntrada(req) {
  var t = agora(), x = req.registro || {}, s = planilha().getSheetByName('Registros');
  var r = { bloco: limpa(x.bloco, 10), apto: limpa(x.apto, 10), nome: limpa(x.nome, 80), codigo: limpa(x.codigo, 40), cep: limpa(x.cep, 12) };
  var recebidoPor = limpa(req.recebidoPor, 60);
  if (!r.bloco || !r.apto) throw new Error('Preencha bloco e apto.');
  var uid = /^[a-f0-9]{8}$/.test(req.uid || '') ? req.uid : Utilities.getUuid().slice(0, 8);
  var ids = s.getLastRow() > 1 ? s.getRange(2, 1, s.getLastRow() - 1, 1).getValues() : [];
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) !== uid) continue;
    var row = s.getRange(i + 2, 1, 1, COLS.length).getValues()[0];
    return { chegou: dmDeIso(txt(row[C.Entrada])), arquivo: row[C['Foto (nome)']] };
  }
  var dia = pastaDia(t, true), nome = nomeArquivo(r, t.iso, t.hhmm, 'jpg');
  var foto = sub(dia, 'Entradas', true).createFile(Utilities.newBlob(Utilities.base64Decode(imagemOk(req.imagem, 15e6)), 'image/jpeg', nome));
  s.appendRow([uid, t.iso + ' ' + t.hhmm, r.bloco, r.apto, r.nome, r.codigo, r.cep, recebidoPor, foto.getId(), nome, 'Pendente', '', '', '', ''].map(semFormula));
  logar(dia, t, 'entrada', t.hhmm + ' · Bloco ' + r.bloco + ', Apto ' + r.apto + ' · ' + r.nome + ' · ' + r.codigo +
    ' · recebida por ' + recebidoPor);
  return { chegou: t.dm + ' ' + t.hhmm, arquivo: nome };
}

function pendentes() {
  var v = planilha().getSheetByName('Registros').getDataRange().getValues().slice(1);
  return { itens: v.filter(function (r) { return r[C.Status] === 'Pendente'; }).map(function (r) {
    return { id: r[C.ID], entrada: dmDeIso(txt(r[C.Entrada])), bloco: r[C.Bloco], apto: r[C.Apto], nome: r[C.Destinatário], codigo: r[C.Código],
      dias: diasEntre(txt(r[C.Entrada]), agora().iso), lembrado: r[C['Lembrado em']] ? dmDeIso(txt(r[C['Lembrado em']])).slice(0, 5) : '' };
  }) };
}

function saida(req) {
  var t = agora(), dia = pastaDia(t, true), pasta = sub(dia, 'Saídas', true);
  var s = planilha().getSheetByName('Registros'), v = s.getDataRange().getValues();
  if (!Array.isArray(req.ids) || !req.ids.length || req.ids.length > 50) throw new Error('Seleção inválida.');
  var retirou = limpa(req.retirou, 80), entreguePor = limpa(req.entreguePor, 60);
  if (!retirou) throw new Error('Informe quem retirou.');
  var png = Utilities.newBlob(Utilities.base64Decode(imagemOk(req.assinatura, 3e6)), 'image/png');
  var feitos = 0;
  req.ids.forEach(function (id) {
    for (var i = 1; i < v.length; i++) {
      if (v[i][C.ID] !== id || v[i][C.Status] !== 'Pendente') continue;
      var r = { bloco: String(v[i][C.Bloco]), apto: String(v[i][C.Apto]), nome: v[i][C.Destinatário], codigo: v[i][C.Código] };
      var nome = nomeArquivo(r, t.iso, t.hhmm, 'png');
      var arq = pasta.createFile(png.copyBlob().setName(nome));
      s.getRange(i + 1, C.Status + 1, 1, 5).setValues([['Entregue', t.iso + ' ' + t.hhmm, semFormula(retirou), semFormula(entreguePor), arq.getId()]]);
      logar(dia, t, 'saida', t.hhmm + ' · Bloco ' + r.bloco + ', Apto ' + r.apto + ' · ' + r.codigo + ' · chegou ' +
        dmDeIso(txt(v[i][C.Entrada])) + ' · retirada ' + depois(diasEntre(txt(v[i][C.Entrada]), t.iso)) + ' · retirou: ' + retirou + ' (assinou) · entregue por ' + entreguePor);
      feitos++; break;
    }
  });
  return { feitos: feitos };
}

function linhaPendente(id) { // [planilha, aba, número da linha, valores] de uma encomenda ainda aguardando
  var s = planilha().getSheetByName('Registros'), v = s.getDataRange().getValues();
  for (var i = 1; i < v.length; i++) if (v[i][C.ID] === String(id) && v[i][C.Status] === 'Pendente') return { s: s, n: i + 1, r: v[i] };
  throw new Error('Encomenda não encontrada ou já retirada.');
}
function foto(req) { // foto da etiqueta, para o lembrete
  var l = linhaPendente(req.id);
  return { imagem: Utilities.base64Encode(DriveApp.getFileById(l.r[C['Foto (id)']]).getBlob().getBytes()) };
}
function lembrar(req) {
  var t = agora(), l = linhaPendente(req.id), quem = limpa(req.quem, 60);
  if (l.s.getRange(1, C['Lembrado em'] + 1).getValue() !== 'Lembrado em') l.s.getRange(1, C['Lembrado em'] + 1).setValue('Lembrado em').setFontWeight('bold');
  l.s.getRange(l.n, C['Lembrado em'] + 1).setNumberFormat('@').setValue(t.iso + ' ' + t.hhmm);
  logar(pastaDia(t, true), t, 'lembrete', t.hhmm + ' · LEMBRETE · Bloco ' + l.r[C.Bloco] + ', Apto ' + l.r[C.Apto] + ' · ' + l.r[C['Código']] +
    ' · chegou ' + dmDeIso(txt(l.r[C.Entrada])) + ' · aguardando ' + ha(diasEntre(txt(l.r[C.Entrada]), t.iso)) + ' · lembrado por ' + quem);
  return { lembrado: t.dm };
}

function logar(dia, t, tipo, linha) {
  var it = dia.getFilesByName('log.txt'), f = it.hasNext() ? it.next() : null;
  var novo = adicionarLinhaLog(f ? f.getBlob().getDataAsString('UTF-8') : '', tipo, linha, cabecalhoDia(t.y, t.m, t.d));
  if (f) f.setContent(novo); else dia.createFile('log.txt', novo, 'text/plain');
}

function consulta(req) {
  var dia = pastaDia({ iso: req.data || agora().iso }, false);
  if (!dia) return { pasta: null, log: null };
  var it = dia.getFilesByName('log.txt');
  return { pasta: dia.getUrl(), log: it.hasNext() ? it.next().getUrl() : null };
}

// Registros de um dia: chegaram nele, retirados nele e (chegados antes) ainda aguardando no fim dele
function dia(req) {
  var D = req.data;
  if (!/^\d{4}-\d\d-\d\d$/.test(D)) throw new Error('Data inválida.');
  var hoje = agora().iso, out = { chegaram: [], retiradas: [], aguardando: [], abertas: 0 }, todas = [];
  planilha().getSheetByName('Registros').getDataRange().getValues().slice(1).forEach(function (r) {
    if (!r[C.ID]) return;
    var ent = txt(r[C.Entrada]), sai = r[C['Saída']] ? txt(r[C['Saída']]) : '';
    var it = { id: r[C.ID], dias: diasEntre(ent, hoje), lembrado: r[C['Lembrado em']] ? dmDeIso(txt(r[C['Lembrado em']])).slice(0, 5) : '', bloco: r[C.Bloco], apto: r[C.Apto], nome: r[C.Destinatário], codigo: r[C.Código],
      entrada: dmDeIso(ent), saida: sai ? dmDeIso(sai) : '', retirou: r[C.Retirou], entreguePor: r[C['Entregue por']], recebidoPor: r[C['Recebido por']], _e: ent };
    if (!sai) {
      out.abertas++;
      if (req.todasAbertas) {
        var n = diasEntre(ent, hoje);
        todas.push(Object.assign({}, it, { situacao: 'Chegou ' + it.entrada + ' · ' + (n <= 0 ? 'hoje' : ha(n)) }));
      }
    }
    if (ent.slice(0, 10) === D) {
      it.situacao = sai ? 'Retirada em ' + it.saida + ' (' + depois(diasEntre(ent, sai)) + ')' : 'Ainda não retirada · ' + ha(diasEntre(ent, hoje));
      out.chegaram.push(it);
    }
    if (sai && sai.slice(0, 10) === D) {
      out.retiradas.push(Object.assign({}, it, { situacao: 'Chegou ' + it.entrada + ' · retirada ' + depois(diasEntre(ent, sai)) }));
    }
    if (ent.slice(0, 10) < D && (!sai || sai.slice(0, 10) > D)) {
      it.situacao = 'Chegou ' + it.entrada + ' · ' + ha(diasEntre(ent, D));
      out.aguardando.push(it);
    }
  });
  if (req.todasAbertas) out.todasAbertas = todas;
  var l = consulta({ data: D }); out.pasta = l.pasta; out.log = l.log;
  ['chegaram', 'retiradas', 'aguardando', 'todasAbertas'].forEach(function (k) { if (out[k]) out[k].sort(function (a, b) { return a._e < b._e ? -1 : 1; }); });
  return out;
}

function salvarConfig(req) {
  var nomes = (Array.isArray(req.nomes) ? req.nomes : []).map(function (n) { return limpa(n, 60).replace(/^[=+\-@]+/, ''); }).filter(function (n, i, a) { return n && a.map(function (x) { return x.toLowerCase(); }).indexOf(n.toLowerCase()) === i; }).slice(0, 30);
  if (!nomes.length) throw new Error('Informe ao menos um nome.');
  var s = planilha().getSheetByName('Config');
  s.getRange('A4:A200').setNumberFormat('@').clearContent();
  s.getRange(4, 1, nomes.length, 1).setValues(nomes.map(function (n) { return [n]; }));
  s.getRange('B1').setNumberFormat('@').setValue(String(req.cep || '').trim().slice(0, 20));
  return config();
}

function resumo() {
  var hoje = agora().iso, n = 0, velhas = 0;
  planilha().getSheetByName('Registros').getDataRange().getValues().slice(1).forEach(function (r) {
    if (!r[C.ID] || r[C['Saída']]) return;
    n++; if (diasEntre(txt(r[C.Entrada]), hoje) > 7) velhas++;
  });
  var be = PROPS.getProperty('BACKUP_ERRO');
  return { aguardando: n, maisDe7: velhas, backupErro: be ? JSON.parse(be) : null };
}

// ---------- backup por e-mail ----------

function montarBackup(de, ate) {
  var raiz = pastaRaiz(), partes = [];
  for (var iso = de; iso <= ate; iso = isoMais(iso, 1)) {
    var d = sub(raiz, iso, false), it = d && d.getFilesByName('log.txt');
    if (it && it.hasNext()) partes.push(it.next().getBlob().getDataAsString('UTF-8').replace(/\s+$/, ''));
  }
  var v = planilha().getSheetByName('Registros').getDataRange().getValues(), ent = 0, sai = 0, ab = 0;
  v.slice(1).forEach(function (r) {
    if (!r[C.ID]) return;
    var e = txt(r[C.Entrada]).slice(0, 10), s = r[C['Saída']] ? txt(r[C['Saída']]).slice(0, 10) : '';
    if (e >= de && e <= ate) ent++;
    if (s && s >= de && s <= ate) sai++;
    if (!s) ab++;
  });
  var tabela = v.map(function (r) { return r.map(function (c) { return c instanceof Date ? txt(c) : c; }); });
  return { log: partes.join('\n\n'), csv: paraCsv(tabela), ent: ent, sai: sai, ab: ab };
}

function enviarBackup(rotulo, de, ate) {
  var para = dono(); // o backup vai para a própria conta dona do app (teste: Filipe; depois: condomínio)
  if (!para) throw new Error('Não foi possível ler o e-mail da conta do app.');
  var b = montarBackup(de, ate);
  MailApp.sendEmail({
    to: para,
    subject: 'Backup encomendas — ' + rotulo + ' ' + ddmm(de) + ' a ' + ddmm(ate),
    body: corpoBackup(de, ate, b.ent, b.sai, b.ab),
    attachments: [Utilities.newBlob(b.log || 'Sem registros no período.', 'text/plain', 'log-' + de + '_a_' + ate + '.txt'),
      Utilities.newBlob(b.csv, 'text/csv', 'planilha-encomendas-' + ate + '.csv')]
  });
  return para;
}

// roda sozinho (gatilho) ou pelo botão: falha deixa aviso na tela inicial até o próximo envio dar certo
function backupSeguro(rotulo, de, ate) {
  try { var para = enviarBackup(rotulo, de, ate); PROPS.deleteProperty('BACKUP_ERRO'); return para; }
  catch (e) { PROPS.setProperty('BACKUP_ERRO', JSON.stringify({ quando: agora().dm, msg: String(e.message).slice(0, 200) })); throw e; }
}
function backupSemanal() { var p = periodoSemana(agora().iso); try { backupSeguro('semana', p.de, p.ate); } catch (e) { /* já registrado */ } }
function backupMensal() { var p = periodoMes(agora().iso); try { backupSeguro('mês', p.de, p.ate); } catch (e) { /* já registrado */ } }
function backupAgora() { var h = agora().iso; return { para: backupSeguro('semana', isoMais(h, -6), h) }; }

// rodar UMA vez no editor (pede autorização): segunda 7h e dia 1º 7h
function instalarGatilhos() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (['backupSemanal', 'backupMensal'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('backupSemanal').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(7).create();
  ScriptApp.newTrigger('backupMensal').timeBased().onMonthDay(1).atHour(7).create();
}
