const $ = id => document.getElementById(id);
const LS = localStorage;
const TELAS = ['pin', 'quem', 'inicio', 'conferir', 'feito', 'lista', 'assinar', 'ver', 'config'];
const S = { cfg: null, fotoP: null, rodada: 0, job: null, dados: null, filtro: 'todas', sel: new Set(), pend: [] };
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
$('voltar').onclick = () => ir('inicio');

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
  CAMPOS.forEach(id => { const el = $(id); el.value = ''; el.dataset.user = ''; el.placeholder = 'lendo…'; });
  $('aviso').hidden = true; $('foto').src = URL.createObjectURL(arq);
  const d = new Date(); $('meta').textContent = 'Registro: ' + d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + ' · Recebido por: ' + LS.quem;
  ir('conferir'); T.tela = ms();
  try {
    S.fotoP = comprimir(arq); const { pb, canvas } = await S.fotoP; T.comprime = ms();
    codigoDeBarras(canvas).then(c => { if (c && atual()) { preencher({ codigo: c }); T.barras = ms(); } });
    const r = await api('ocr', { imagem: await b64(pb) });
    if (atual()) { preencher(r.campos); T.ocr = ms(); T.servidor = r.servidorMs; T.etapas = r.tempos; if (r.aviso) aviso(r.aviso, true); }
  } catch (err) { if (atual()) aviso(err.message, true); }
  finally { if (atual()) CAMPOS.forEach(id => $(id).placeholder = ''); (window.__tempos = window.__tempos || []).push(T); }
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
  $('feitoTitulo').textContent = j.estado === 'ok' ? 'Entrada salva ✓' : 'Salvando…';
  $('feitoInfo').textContent = j.estado === 'ok' ? j.arquivo : 'Você já pode seguir para a próxima encomenda.';
  $('zap').disabled = j.estado !== 'ok';
}
$('salvarE').onclick = () => {
  const reg = { bloco: $('fBloco').value.trim(), apto: $('fApto').value.trim(), nome: $('fNome').value.trim(), codigo: $('fCodigo').value.trim(), cep: $('fCep').value.trim() };
  if (!reg.bloco || !reg.apto) return aviso('Preencha bloco e apto.', true);
  S.rodada++; // ignora OCR que ainda esteja chegando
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
    const b = document.createElement('button'); b.className = 'opt' + (S.sel.has(p.id) ? ' sel' : '');
    b.innerHTML = '<b></b><span></span>'; b.firstChild.textContent = `Bloco ${p.bloco} · Apto ${p.apto} — ${p.nome || 'sem nome'}`;
    b.lastChild.textContent = `${p.codigo || 'sem código'} · chegou ${p.entrada}`;
    b.onclick = () => { S.sel.has(p.id) ? S.sel.delete(p.id) : S.sel.add(p.id); desenharLista(); };
    box.append(b);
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
    const r = await api('resumo'); $('aviso7').hidden = !r.maisDe7; $('aviso7').textContent = `⚠ ${r.maisDe7} aguardando há mais de 7 dias`;
    $('avisoBackup').hidden = !r.backupErro; if (r.backupErro) $('avisoBackup').textContent = `⚠ O backup por e-mail falhou em ${r.backupErro.quando}: ${r.backupErro.msg} Toque para abrir Configurações.`;
  } catch { /* sem aviso */ }
}

// ---------- configurações ----------
let nomesEdit = [];
async function abrirConfig() {
  if (!S.cfg) try { S.cfg = await api('config'); } catch (e) { return aviso(e.message, true); }
  nomesEdit = [...S.cfg.nomes]; $('cCep').value = S.cfg.cep || ''; $('cEmail').value = S.cfg.emailBackup || ''; $('cNovo').value = ''; desenharNomes(); ir('config');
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
  S.cfg = await api('salvarConfig', { cep: $('cCep').value.trim(), emailBackup: $('cEmail').value.trim(), nomes: nomesEdit, quem: LS.quem });
}
$('cSalvar').onclick = () => acao($('cSalvar'), async () => {
  await salvarCfg(); aviso('Configurações salvas');
  if (S.cfg.nomes.includes(LS.quem)) ir('inicio'); else { delete LS.quem; mostrarQuem(); }
});
$('bkAgora').onclick = () => acao($('bkAgora'), async () => {
  await salvarCfg(); aviso('Enviando backup…');
  const r = await api('backupAgora'); aviso(`Backup enviado para ${r.para}`); atualizaResumo();
});
$('avisoBackup').onclick = abrirConfig;

// ---------- início ----------
delete LS.api; // versões antigas guardavam o endereço no aparelho; agora vem de config.js
if (LS.pin && !LS.chave) S.pin = LS.pin; // versões antigas guardavam o PIN: troca por uma chave do aparelho
if (LS.chave || S.pin) { // abre já na tela inicial; confere a chave em segundo plano
  if (LS.quem) ir('inicio');
  (S.pin ? api('registrar').then(r => { LS.chave = r.chave; S.pin = null; delete LS.pin; }) : Promise.resolve())
    .then(() => api('config')).then(c => { S.cfg = c; if (!LS.quem) mostrarQuem(); atualizaResumo(); })
    .catch(() => { if (!LS.quem && LS.chave) telaPin(); });
} else telaPin();
