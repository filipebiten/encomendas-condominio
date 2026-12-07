const $ = id => document.getElementById(id);
// Chaves deste app no navegador sempre com prefixo enc_: não lê nem apaga as de outros apps do mesmo endereço.
const LS = new Proxy({}, {
  get: (_, k) => localStorage.getItem('enc_' + k) ?? undefined,
  set: (_, k, v) => (localStorage.setItem('enc_' + k, v), true),
  deleteProperty: (_, k) => (localStorage.removeItem('enc_' + k), true)
});
if (!LS.migrado) { // uma vez: versões antigas deste app gravaram 'pin', 'quem', 'chave' e 'api' sem prefixo
  for (const k of ['quem', 'chave', 'pin']) { const v = localStorage.getItem(k); if (v !== null && LS[k] === undefined) LS[k] = v; localStorage.removeItem(k); }
  localStorage.removeItem('api'); LS.migrado = '1';
}
const TELAS = ['pin', 'quem', 'inicio', 'conferir', 'feito', 'lista', 'lembrar', 'assinar', 'ver', 'config', 'diag'];
const S = { cfg: null, fotoP: null, rodada: 0, job: null, dados: null, filtro: 'todas', sel: new Set(), pend: [], volta: null, T: null };
let pilha = [];

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
const LINK_OK = /^https:\/\/(drive|docs)\.google\.com\//;

function aviso(t, erro) {
  const m = $('msg'); m.textContent = t; m.className = erro ? 'erro' : ''; m.hidden = false;
  clearTimeout(aviso.t); aviso.t = setTimeout(() => m.hidden = true, erro ? 6000 : 2500);
}
function ir(tela, voltavel = true) {
  TELAS.forEach(t => $(t).hidden = t !== tela);
  const logado = tela !== 'pin';
  $('topo').hidden = !logado;
  $('voltar').hidden = !voltavel || tela === 'quem' || tela === 'inicio';
  $('turno').textContent = LS.quem ? 'Recebendo: ' + LS.quem : '';
  scrollTo(0, 0);
}
async function api(acao, dados = {}) {
  let r;
  try {
    const cred = LS.chave ? { chave: LS.chave } : { pin: S.pin }; // PIN só no registro do aparelho
    r = await fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ ...cred, acao, ...dados }) });
    r = await r.json();
  } catch { throw new Error('Sem conexão com o sistema. Tente de novo.'); }
  if (!r.ok) {
    if (/PIN incorreto|PIN mudou|PIN do sistema/.test(r.erro) && !S.logando) {
      const m = /PIN do sistema/.test(r.erro) ? r.erro : 'O PIN mudou. Digite o novo PIN.';
      delete LS.chave; delete LS.pin; S.pin = null; telaPin(m); throw new Error(m);
    }
    throw new Error(r.erro);
  }
  return r;
}
async function acao(btn, fn) { // trava o botão durante a chamada
  btn.disabled = true;
  try { await fn(); } catch (e) { aviso(e.message, true); } finally { btn.disabled = false; }
}

// ---------- PIN e turno ----------
function telaPin(msg) { $('pinMsg').hidden = !msg; $('pinMsg').textContent = msg || ''; ir('pin'); }
$('pinOk').onclick = async () => {
  const pin = $('pinIn').value.trim(); if (!pin) return telaPin('Digite o PIN.');
  $('pinOk').disabled = true; delete LS.chave; S.pin = pin; S.logando = true;
  try {
    LS.chave = (await api('registrar')).chave; S.pin = null; delete LS.pin;
    S.cfg = await api('config'); $('pinIn').value = ''; $('pinMsg').hidden = true;
    if (LS.quem && S.cfg.nomes.includes(LS.quem)) { ir('inicio'); atualizaResumo(); } else mostrarQuem();
  } catch (e) { S.pin = null; delete LS.chave; telaPin(e.message); }
  finally { S.logando = false; $('pinOk').disabled = false; }
};
function mostrarQuem() {
  $('quemLista').innerHTML = '';
  S.cfg.nomes.forEach(n => {
    const b = document.createElement('button'); b.className = 'opt'; b.innerHTML = '<b></b>'; b.firstChild.textContent = n;
    b.onclick = () => { LS.quem = n; ir('inicio'); }; $('quemLista').append(b);
  });
  const e = document.createElement('button'); e.className = 'link'; e.textContent = 'Editar lista de nomes'; e.onclick = abrirConfig; $('quemLista').append(e);
  ir('quem');
}
$('turno').onclick = $('trocar').onclick = async () => {
  if (!S.cfg) try { S.cfg = await api('config'); } catch (e) { return aviso(e.message, true); }
  mostrarQuem();
};
$('voltar').onclick = () => { const v = S.volta; S.volta = null; v === 'lista' ? desenharLista() : v === 'ver' ? desenharVer() : 0; ir(v || 'inicio'); };

// ---------- entrada ----------
const CAMPOS = ['fBloco', 'fApto', 'fNome', 'fCodigo', 'fCep'];
const MAPA = { fBloco: 'bloco', fApto: 'apto', fNome: 'nome', fCodigo: 'codigo', fCep: 'cep' };
$('bEntrada').onclick = $('proxima').onclick = () => { api('ping').catch(() => {}); $('cam').click(); }; // aquece o Apps Script enquanto a câmera abre
CAMPOS.forEach(id => $(id).addEventListener('input', () => { $(id).dataset.user = '1'; if (id === 'fCep') checaCep(); }));
function checaCep() {
  const c = $('fCep').value, cfg = S.cfg && S.cfg.cep;
  const ok = !c || !cfg || c.replace(/\D/g, '') === cfg.replace(/\D/g, '');
  $('aviso').textContent = ok ? '' : 'CEP diferente do condomínio. Confira a etiqueta.'; $('aviso').hidden = ok;
}
function preencher(campos) { // nunca sobrescreve o que a pessoa digitou
  CAMPOS.forEach(id => { const v = campos[MAPA[id]]; if (v && !$(id).dataset.user) $(id).value = v; });
  checaCep();
}
$('cam').onchange = async e => {
  const arq = e.target.files[0]; e.target.value = ''; if (!arq) return;
  const rodada = ++S.rodada, T = { t0: performance.now() }, atual = () => rodada === S.rodada, ms = () => Math.round(performance.now() - T.t0);
  CAMPOS.forEach(id => { const el = $(id); el.value = ''; el.dataset.user = ''; el.placeholder = 'lendo…'; el.classList.add('lendo'); });
  S.T = T;
  $('aviso').hidden = true; $('foto').src = URL.createObjectURL(arq);
  const d = new Date(); $('meta').textContent = 'Registro: ' + d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + ' · Recebido por: ' + LS.quem;
  ir('conferir'); T.tela = ms();
  try {
    S.fotoP = comprimir(arq); const { pb, canvas } = await S.fotoP; T.comprime = ms();
    codigoDeBarras(canvas).then(c => { if (c && atual()) { preencher({ codigo: c }); T.barras = ms(); T.codBarras = c; } });
    const r = await api('ocr', { imagem: await b64(pb) });
    if (atual()) { T.codOcr = r.campos.codigo; preencher(r.campos); T.ocr = ms(); T.servidor = r.servidorMs; T.etapas = r.tempos; if (r.aviso) aviso(r.aviso, true); }
  } catch (err) { if (atual()) aviso(err.message, true); }
  finally { if (atual()) CAMPOS.forEach(id => { $(id).placeholder = ''; $(id).classList.remove('lendo'); }); }
};
async function comprimir(arq) { // grande colorida (oficial) + pequena cinza (só pro OCR)
  const bmp = await createImageBitmap(arq, { imageOrientation: 'from-image' }), lado = Math.max(bmp.width, bmp.height);
  const desenha = (max, cinza) => {
    const k = Math.min(1, max / lado), c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const x = c.getContext('2d'); if (cinza) x.filter = 'grayscale(1)'; x.drawImage(bmp, 0, 0, c.width, c.height); return c;
  };
  const grande = desenha(1600), pequeno = desenha(1200, true), jpg = (c, q) => new Promise(ok => c.toBlob(ok, 'image/jpeg', q));
  const [cor, pb] = await Promise.all([jpg(grande, 0.7), jpg(pequeno, 0.6)]);
  return { cor, pb, canvas: grande };
}
const b64 = blob => new Promise(ok => { const f = new FileReader(); f.onload = () => ok(f.result.split(',')[1]); f.readAsDataURL(blob); });
async function codigoDeBarras(canvas) { // lê o código de barras no celular; o OCR confirma depois
  try { const r = await new BarcodeDetector().detect(canvas); const v = r.map(x => x.rawValue.trim().toUpperCase()).find(x => /^[A-Z0-9-]{8,30}$/.test(x)); return v || ''; } catch { return ''; }
}

// fila de envio: a foto oficial sobe em segundo plano e o "Próxima" não espera
const fila = [];
let enviando = false;
function renderFila() {
  const f = fila[0], falhou = f && f.estado === 'falhou';
  $('fila').hidden = !falhou; if (falhou) $('fila').firstChild.textContent = `Entrada não enviada (${fila.length} na fila): ${f.erro}`;
}
async function drenar() {
  if (enviando) return; enviando = true;
  while (fila.length) {
    const j = fila[0];
    try {
      const { cor } = await j.fotoP;
      const r = await api('salvarEntrada', { uid: j.uid, registro: j.reg, recebidoPor: j.quem, imagem: await b64(cor) });
      Object.assign(j, { estado: 'ok', chegou: r.chegou, arquivo: r.arquivo, foto: cor }); fila.shift(); pintaFeito(j); atualizaResumo();
    } catch (err) { j.estado = 'falhou'; j.erro = err.message; break; }
  }
  enviando = false; renderFila();
}
$('refila').onclick = () => { if (fila[0]) fila[0].estado = 'enviando'; renderFila(); drenar(); };
addEventListener('beforeunload', e => { if (fila.length) { e.preventDefault(); e.returnValue = ''; } });
function pintaFeito(j) {
  if (j !== S.job) return;
  $('feitoTitulo').textContent = j.estado === 'ok' ? 'Entrada salva' : 'Salvando…';
  $('feitoInfo').textContent = j.estado === 'ok' ? j.arquivo : 'Você já pode seguir para a próxima encomenda.';
  $('zap').disabled = j.estado !== 'ok';
}
$('salvarE').onclick = () => {
  const reg = { bloco: $('fBloco').value.trim(), apto: $('fApto').value.trim(), nome: $('fNome').value.trim(), codigo: $('fCodigo').value.trim(), cep: $('fCep').value.trim() };
  if (!reg.bloco || !reg.apto) return aviso('Preencha bloco e apto.', true);
  S.rodada++; // ignora OCR que ainda esteja chegando
  guardaDiag(reg);
  const j = { uid: crypto.randomUUID().replace(/-/g, '').slice(0, 8), reg, quem: LS.quem, fotoP: S.fotoP, estado: 'enviando' };
  S.job = j; fila.push(j); pintaFeito(j); ir('feito', false); drenar();
};
$('zap').onclick = async () => {
  const u = S.job, [dm, hm] = u.chegou.split(' ');
  const texto = `Olá! Chegou uma encomenda pra você 📦\nBloco ${u.reg.bloco} · Apto ${u.reg.apto}\nCódigo: ${u.reg.codigo}\nChegou em ${dm} às ${hm}\nRecebida por: ${u.quem}\nPode retirar na administração.`;
  const f = new File([u.foto], 'encomenda.jpg', { type: 'image/jpeg' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [f] })) await navigator.share({ files: [f], text: texto });
    else await navigator.share({ text: texto });
  } catch (e) { if (e.name !== 'AbortError') aviso('Não foi possível compartilhar neste aparelho.', true); }
};

// ---------- saída ----------
$('bSaida').onclick = () => acao($('bSaida'), async () => {
  S.pend = (await api('pendentes')).itens; S.sel.clear(); $('busca').value = ''; desenharLista(); ir('lista');
});
function desenharLista() {
  const q = $('busca').value.toLowerCase().trim(), box = $('pend'); box.innerHTML = '';
  const itens = S.pend.filter(p => !q || `bloco ${p.bloco} apto ${p.apto} ${p.bloco}/${p.apto} ${p.nome} ${p.codigo}`.toLowerCase().includes(q));
  if (!itens.length) box.innerHTML = '<p class="mudo">Nenhuma encomenda aguardando retirada. Quando chegar uma, toque em Entrada na tela inicial.</p>';
  itens.forEach(p => {
    const card = document.createElement('div'); card.className = 'pend' + (S.sel.has(p.id) ? ' sel' : '');
    const b = document.createElement('button'), t = document.createElement('b'), sub = document.createElement('span');
    b.className = 'opt'; b.setAttribute('aria-pressed', String(S.sel.has(p.id)));
    t.textContent = `Bloco ${p.bloco} · Apto ${p.apto} — ${p.nome || 'sem nome'}`;
    sub.textContent = `${p.codigo || 'sem código'} · chegou ${p.entrada} · ${diasTxt(p.dias)}`;
    b.append(t, sub); b.onclick = () => { S.sel.has(p.id) ? S.sel.delete(p.id) : S.sel.add(p.id); desenharLista(); };
    card.append(b, linhaLembrar(p, 'lista')); box.append(card);
  });
  $('irAssinar').disabled = !S.sel.size;
  $('irAssinar').textContent = S.sel.size ? `Continuar (${S.sel.size})` : 'Continuar';
}
$('busca').oninput = desenharLista;
$('irAssinar').onclick = () => { $('resumoSaida').textContent = `${S.sel.size} encomenda(s) · Entregue por: ${LS.quem}`; $('retirou').value = ''; ir('assinar'); setTimeout(prepararCanvas, 0); };

const cv = $('ass'), g = cv.getContext('2d'); let desenhando = false, riscou = false;
function prepararCanvas() {
  const r = cv.getBoundingClientRect(); cv.width = r.width * 2; cv.height = r.height * 2; // ficha PNG nítida
  g.scale(2, 2); g.lineWidth = 2.5; g.lineCap = 'round'; g.strokeStyle = '#000'; branco(); riscou = false;
}
const branco = () => { g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); };
const pt = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
cv.onpointerdown = e => { desenhando = true; cv.setPointerCapture(e.pointerId); g.beginPath(); g.moveTo(...pt(e)); };
cv.onpointermove = e => { if (!desenhando) return; g.lineTo(...pt(e)); g.stroke(); riscou = true; };
cv.onpointerup = cv.onpointercancel = () => desenhando = false;
$('limpar').onclick = () => { branco(); riscou = false; };
$('salvarS').onclick = () => acao($('salvarS'), async () => {
  const nome = $('retirou').value.trim();
  if (!nome) throw new Error('Informe quem retirou.');
  if (!riscou) throw new Error('Peça a assinatura na tela.');
  const r = await api('saida', { ids: [...S.sel], retirou: nome, entreguePor: LS.quem, assinatura: cv.toDataURL('image/png').split(',')[1] });
  aviso(`Saída salva (${r.feitos})`); ir('inicio'); atualizaResumo();
});

// ---------- ver encomendas ----------
const hojeISO = () => new Date().toLocaleDateString('sv-SE');
const somaDia = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE'); };
function abrirVer(filtro) { S.filtro = filtro; S.dados = null; $('dia').value = hojeISO(); ir('ver'); carregarDia(); }
$('bVer').onclick = () => abrirVer('todas');
$('aviso7').onclick = () => abrirVer('aguardando');
$('diaAnt').onclick = () => { $('dia').value = somaDia($('dia').value, -1); carregarDia(); };
$('diaPro').onclick = () => { $('dia').value = somaDia($('dia').value, 1); carregarDia(); };
$('dia').onchange = () => $('dia').value && carregarDia();
document.querySelectorAll('.chip').forEach(c => c.onclick = () => {
  S.filtro = c.dataset.f;
  if (S.filtro === 'aguardando' && !(S.dados && S.dados.r.todasAbertas)) carregarDia(); else desenharVer();
});
function cartao(it, cls) {
  const d = document.createElement('div'); d.className = 'item ' + cls;
  const a = document.createElement('b'), b = document.createElement('span'), c = document.createElement('span'), e = document.createElement('span');
  a.textContent = `Bloco ${it.bloco} · Apto ${it.apto} — ${it.nome || 'sem nome'}`;
  b.textContent = `${it.codigo || 'sem código'} · chegou ${it.entrada} · recebida por ${it.recebidoPor}`;
  c.className = 'sit'; c.textContent = it.situacao;
  d.append(a, b, c);
  if (S.filtro === 'aguardando' && !it.saida) d.append(linhaLembrar(it, 'ver'));
  if (it.saida) { e.textContent = `Retirou: ${it.retirou} · entregue por ${it.entreguePor}`; d.append(e); }
  return d;
}
async function carregarDia() {
  const data = $('dia').value, box = $('verLista'); box.textContent = 'Carregando…';
  try {
    const r = await api('dia', { data, todasAbertas: S.filtro === 'aguardando' });
    if ($('dia').value !== data) return; // usuário já mudou de dia
    S.dados = { data, r }; desenharVer();
  } catch (e) { box.textContent = ''; aviso(e.message, true); }
}
function desenharVer() {
  const { r } = S.dados, box = $('verLista'); box.innerHTML = '';
  const cont = { todas: r.chegaram.length + r.retiradas.length + r.aguardando.length, aguardando: r.abertas, retiradas: r.retiradas.length };
  document.querySelectorAll('.chip').forEach(c => {
    c.setAttribute('aria-pressed', String(c.dataset.f === S.filtro));
    c.textContent = `${{ todas: 'Todas', aguardando: 'Aguardando', retiradas: 'Retiradas' }[c.dataset.f]} ${cont[c.dataset.f]}`;
  });
  $('datas').hidden = S.filtro === 'aguardando';
  const blocos = { todas: [['Chegaram neste dia', r.chegaram, it => it.saida ? 'ok' : 'aberta'], ['Retiradas neste dia', r.retiradas, () => 'ok'], ['Aguardando retirada (chegaram antes)', r.aguardando, () => 'aberta']],
    retiradas: [['Retiradas neste dia', r.retiradas, () => 'ok']],
    aguardando: [['Aguardando retirada (as mais antigas primeiro)', r.todasAbertas || [], () => 'aberta']] }[S.filtro];
  blocos.forEach(([t, itens, cor]) => {
    const h = document.createElement('h2'); h.textContent = `${t} (${itens.length})`; box.append(h);
    if (!itens.length) { const p = document.createElement('p'); p.className = 'mudo'; p.textContent = 'Nenhuma.'; box.append(p); }
    itens.forEach(it => box.append(cartao(it, cor(it))));
  });
  for (const [id, url] of [['lPasta', r.pasta], ['lLog', r.log]]) { $(id).hidden = S.filtro === 'aguardando' || !(url && LINK_OK.test(url)); if (!$(id).hidden) $(id).href = url; }
}
async function atualizaResumo() {
  try {
    const r = await api('resumo'); $('aviso7').hidden = !r.maisDe7;
    $('aviso7').textContent = `${r.maisDe7} ${r.maisDe7 === 1 ? 'encomenda aguardando' : 'encomendas aguardando'} há mais de 7 dias · ver quais`;
    $('bVerTxt').textContent = `Ver encomendas · ${r.aguardando} aguardando`;
    $('avisoBackup').hidden = !r.backupErro; if (r.backupErro) $('avisoBackup').textContent = `O backup por e-mail falhou em ${r.backupErro.quando}: ${r.backupErro.msg} Toque para abrir Configurações.`;
  } catch { /* sem aviso */ }
}

// ---------- configurações ----------
let nomesEdit = [];
async function abrirConfig() {
  if (!S.cfg) try { S.cfg = await api('config'); } catch (e) { return aviso(e.message, true); }
  nomesEdit = [...S.cfg.nomes]; $('cCep').value = S.cfg.cep || ''; $('cEmail').textContent = S.cfg.emailBackup || 'conta do app'; $('cNovo').value = ''; desenharNomes(); ir('config');
}
function desenharNomes() {
  const box = $('cNomes'); box.innerHTML = '';
  nomesEdit.forEach((n, i) => {
    const l = document.createElement('div'), t = document.createElement('input'), x = document.createElement('button');
    l.className = 'linha'; t.value = n; t.setAttribute('aria-label', 'Nome ' + (i + 1)); t.oninput = () => nomesEdit[i] = t.value;
    x.className = 'opt x'; x.textContent = '✕'; x.setAttribute('aria-label', 'Remover ' + n); x.onclick = () => { nomesEdit.splice(i, 1); desenharNomes(); };
    l.append(t, x); box.append(l);
  });
}
$('bConfig').onclick = abrirConfig;
$('cAdd').onclick = () => { const n = $('cNovo').value.trim(); if (!n) return; nomesEdit.push(n); $('cNovo').value = ''; desenharNomes(); };
async function salvarCfg() {
  const n = $('cNovo').value.trim(); if (n) { nomesEdit.push(n); $('cNovo').value = ''; desenharNomes(); }
  S.cfg = await api('salvarConfig', { cep: $('cCep').value.trim(), nomes: nomesEdit });
}
$('cSalvar').onclick = () => acao($('cSalvar'), async () => {
  await salvarCfg(); aviso('Configurações salvas');
  if (S.cfg.nomes.includes(LS.quem)) ir('inicio'); else { delete LS.quem; mostrarQuem(); }
});
$('bkAgora').onclick = () => acao($('bkAgora'), async () => {
  aviso('Enviando backup…');
  const r = await api('backupAgora'); aviso(`Backup enviado para ${r.para}`); atualizaResumo();
});
$('avisoBackup').onclick = abrirConfig;
$('bDiag').onclick = () => { desenharDiag(); S.volta = 'config'; ir('diag'); };

// ---------- lembrar morador ----------
const diasTxt = n => n <= 0 ? 'chegou hoje' : n === 1 ? 'há 1 dia' : `há ${n} dias`;
function textoLembrete(p) {
  const [dm, hm] = String(p.entrada).split(' ');
  return `Olá! Sua encomenda ${p.dias <= 0 ? 'chegou hoje e está aguardando na administração' : `está aguardando na administração ${diasTxt(p.dias)}`} 📦\nBloco ${p.bloco} · Apto ${p.apto}\nCódigo: ${p.codigo || 'sem código'}\nChegou em ${dm} às ${hm}\nPode retirar na administração.`;
}
function linhaLembrar(p, origem) {
  const l = document.createElement('div'), info = document.createElement('small'), b = document.createElement('button');
  l.className = 'lembra'; info.textContent = p.lembrado ? `Lembrado em ${p.lembrado}` : 'Ainda não lembrado';
  b.textContent = 'Lembrar morador'; b.onclick = () => abrirLembrete(p, origem);
  l.append(info, b); return l;
}
async function abrirLembrete(p, origem) {
  S.lembra = { p, foto: null }; S.volta = origem;
  $('lTexto').textContent = textoLembrete(p); $('lFoto').hidden = true; $('lZap').disabled = true; $('lZap').textContent = 'Carregando foto…';
  ir('lembrar');
  try {
    const r = await api('foto', { id: p.id }); if (S.lembra.p !== p) return;
    S.lembra.foto = new Blob([Uint8Array.from(atob(r.imagem), c => c.charCodeAt(0))], { type: 'image/jpeg' });
    $('lFoto').src = URL.createObjectURL(S.lembra.foto); $('lFoto').hidden = false;
  } catch (e) { aviso(e.message + ' O lembrete vai sem a foto.', true); }
  $('lZap').disabled = false; $('lZap').textContent = 'Enviar no WhatsApp';
}
$('lZap').onclick = async () => {
  const { p, foto } = S.lembra, texto = textoLembrete(p), f = foto && new File([foto], 'encomenda.jpg', { type: 'image/jpeg' });
  try {
    if (f && navigator.canShare && navigator.canShare({ files: [f] })) await navigator.share({ files: [f], text: texto });
    else await navigator.share({ text: texto });
  } catch (e) { if (e.name !== 'AbortError') aviso('Não foi possível compartilhar neste aparelho.', true); return; }
  try { const r = await api('lembrar', { id: p.id, quem: LS.quem }); p.lembrado = r.lembrado; aviso(`Lembrete registrado em ${r.lembrado}`); }
  catch (e) { aviso(e.message, true); }
};

// ---------- diagnóstico (só neste aparelho; do morador, só bloco e apto) ----------
function guardaDiag(reg) {
  const T = S.T || {}, seg = v => v == null ? null : Math.round(v / 100) / 10, d = new Date();
  const digitou = $('fCodigo').dataset.user, cod = reg.codigo;
  const origem = digitou ? 'digitado' : !cod ? 'sem código' : cod === T.codBarras ? (T.codOcr ? 'código de barras (OCR confirmou)' : 'código de barras')
    : cod === T.codOcr ? (T.codBarras ? 'OCR (corrigiu o código de barras)' : 'OCR') : 'outro';
  const upload = T.ocr != null && T.comprime != null && T.servidor != null ? T.ocr - T.comprime - T.servidor : null;
  const lista = JSON.parse(LS.diag || '[]');
  lista.unshift({ quando: d.toLocaleDateString('pt-BR').slice(0, 5) + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }), bloco: reg.bloco, apto: reg.apto,
    barras: seg(T.barras), comprime: seg(T.comprime), upload: seg(upload), ocr: seg(T.servidor), total: seg(T.ocr), origem });
  LS.diag = JSON.stringify(lista.slice(0, 10));
}
function desenharDiag() {
  const box = $('diagLista'), lista = JSON.parse(LS.diag || '[]'); box.innerHTML = '';
  if (!lista.length) { const p = document.createElement('p'); p.className = 'mudo'; p.textContent = 'Nenhuma entrada registrada neste aparelho ainda.'; box.append(p); return; }
  const n = v => v == null ? '—' : String(v).replace('.', ',') + ' s';
  lista.forEach(x => {
    const c = document.createElement('div'), t = document.createElement('b'), a = document.createElement('span'), b = document.createElement('span');
    c.className = 'item'; t.textContent = `${x.quando} · Bloco ${x.bloco} · Apto ${x.apto}`;
    a.textContent = `Código de barras ${n(x.barras)} · compressão ${n(x.comprime)} · envio ${n(x.upload)} · OCR ${n(x.ocr)}`;
    b.className = 'sit'; b.textContent = `Campos prontos em ${n(x.total)} · código veio de: ${x.origem}`;
    c.append(t, a, b); box.append(c);
  });
}

// ---------- início ----------
if (LS.pin && !LS.chave) S.pin = LS.pin; // versões antigas guardavam o PIN: troca por uma chave do aparelho
if (LS.chave || S.pin) { // abre já na tela inicial; confere a chave em segundo plano
  if (LS.quem) ir('inicio');
  (S.pin ? api('registrar').then(r => { LS.chave = r.chave; S.pin = null; delete LS.pin; }) : Promise.resolve())
    .then(() => api('config')).then(c => { S.cfg = c; if (!LS.quem) mostrarQuem(); atualizaResumo(); })
    .catch(() => { if (!LS.quem && LS.chave) telaPin(); });
} else telaPin();
