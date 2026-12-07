const $ = id => document.getElementById(id);
const LS = localStorage;
const TELAS = ['pin', 'quem', 'inicio', 'conferir', 'feito', 'lista', 'assinar', 'ver', 'config'];
const S = { cfg: null, foto: null, fotoId: null, ultimo: null, sel: new Set(), pend: [] };
let pilha = [];

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
const API_OK = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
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
    r = await fetch(LS.api, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ pin: LS.pin, acao, ...dados }) });
    r = await r.json();
  } catch { throw new Error('Sem conexão com o sistema. Tente de novo.'); }
  if (!r.ok) { if (/PIN/.test(r.erro)) { delete LS.pin; ir('pin'); } throw new Error(r.erro); }
  return r;
}
async function acao(btn, fn) { // trava o botão durante a chamada
  btn.disabled = true;
  try { await fn(); } catch (e) { aviso(e.message, true); } finally { btn.disabled = false; }
}

// ---------- PIN e turno ----------
function telaPin() {
  $('apiBox').hidden = !!LS.api; ir('pin');
}
$('pinOk').onclick = () => acao($('pinOk'), async () => {
  if (!LS.api) { const u = $('api').value.trim(); if (!API_OK.test(u)) throw new Error('Endereço inválido.'); LS.api = u; }
  LS.pin = $('pinIn').value.trim(); $('pinIn').value = '';
  S.cfg = await api('config'); mostrarQuem();
});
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
$('bEntrada').onclick = () => $('cam').click();
$('proxima').onclick = () => $('cam').click();
$('cam').onchange = async e => {
  const arq = e.target.files[0]; e.target.value = ''; if (!arq) return;
  aviso('Lendo etiqueta…');
  try {
    const t0 = performance.now();
    const { blob, canvas } = await comprimir(arq); const t1 = performance.now();
    S.foto = blob;
    const img = await b64(blob); const t2 = performance.now();
    const r = await api('ocr', { imagem: img }); const t3 = performance.now();
    (window.__tempos = window.__tempos || []).push({ kb: Math.round(blob.size / 1024), comprime: Math.round(t1 - t0), base64: Math.round(t2 - t1), rede_total: Math.round(t3 - t2), ...r.tempos, servidorMs: r.servidorMs });
    S.fotoId = r.fotoId;
    if (!r.campos.codigo) r.campos.codigo = await codigoDeBarras(canvas);
    $('foto').src = URL.createObjectURL(blob);
    $('fBloco').value = r.campos.bloco; $('fApto').value = r.campos.apto; $('fNome').value = r.campos.nome;
    $('fCodigo').value = r.campos.codigo; $('fCep').value = r.campos.cep;
    const av = $('aviso'); const txt = [];
    if (r.aviso) txt.push(r.aviso);
    if (!r.cepConfere) txt.push('CEP diferente do condomínio. Confira a etiqueta.');
    av.textContent = txt.join(' '); av.hidden = !txt.length;
    const d = new Date(); $('meta').textContent = 'Registro: ' + d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + ' · Recebido por: ' + LS.quem;
    ir('conferir');
  } catch (err) { aviso(err.message, true); }
};
async function comprimir(arq) {
  const bmp = await createImageBitmap(arq, { imageOrientation: 'from-image' });
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return { canvas: c, blob: await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.7)) };
}
const b64 = blob => new Promise(ok => { const f = new FileReader(); f.onload = () => ok(f.result.split(',')[1]); f.readAsDataURL(blob); });
async function codigoDeBarras(canvas) { // reserva silenciosa
  try { const r = await new BarcodeDetector().detect(canvas); return r[0] ? r[0].rawValue : ''; } catch { return ''; }
}
$('salvarE').onclick = () => acao($('salvarE'), async () => {
  const reg = { bloco: $('fBloco').value.trim(), apto: $('fApto').value.trim(), nome: $('fNome').value.trim(), codigo: $('fCodigo').value.trim(), cep: $('fCep').value.trim() };
  if (!reg.bloco || !reg.apto) throw new Error('Preencha bloco e apto.');
  const r = await api('salvarEntrada', { fotoId: S.fotoId, registro: reg, recebidoPor: LS.quem });
  S.ultimo = { ...reg, chegou: r.chegou };
  $('feitoInfo').textContent = r.arquivo; ir('feito', false);
});
$('zap').onclick = async () => {
  const u = S.ultimo, [dm, hm] = u.chegou.split(' ');
  const texto = `Olá! Chegou uma encomenda pra você 📦\nBloco ${u.bloco} · Apto ${u.apto}\nCódigo: ${u.codigo}\nChegou em ${dm} às ${hm}\nRecebida por: ${LS.quem}\nPode retirar na administração.`;
  const f = new File([S.foto], 'encomenda.jpg', { type: 'image/jpeg' });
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
  if (!itens.length) box.innerHTML = '<p class="mudo">Nenhuma encomenda pendente.</p>';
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
  aviso(`Saída salva (${r.feitos})`); ir('inicio');
});

// ---------- ver encomendas ----------
const hojeISO = () => new Date().toLocaleDateString('sv-SE');
const somaDia = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('sv-SE'); };
$('bVer').onclick = () => { $('dia').value = hojeISO(); ir('ver'); carregarDia(); };
$('diaAnt').onclick = () => { $('dia').value = somaDia($('dia').value, -1); carregarDia(); };
$('diaPro').onclick = () => { $('dia').value = somaDia($('dia').value, 1); carregarDia(); };
$('dia').onchange = () => $('dia').value && carregarDia();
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
    const [r, l] = await Promise.all([api('dia', { data }), api('consulta', { data })]);
    if ($('dia').value !== data) return; // usuário já mudou de dia
    box.innerHTML = '';
    [['Chegaram neste dia', r.chegaram, it => it.saida ? 'ok' : 'aberta'], ['Retiradas neste dia', r.retiradas, () => 'ok'], ['Aguardando retirada (chegaram antes)', r.aguardando, () => 'aberta']].forEach(([t, itens, cor]) => {
      const h = document.createElement('h2'); h.textContent = `${t} (${itens.length})`; box.append(h);
      if (!itens.length) { const p = document.createElement('p'); p.className = 'mudo'; p.textContent = 'Nenhuma.'; box.append(p); }
      itens.forEach(it => box.append(cartao(it, cor(it))));
    });
    for (const [id, url] of [['lPasta', l.pasta], ['lLog', l.log]]) { $(id).hidden = !(url && LINK_OK.test(url)); if (!$(id).hidden) $(id).href = url; }
  } catch (e) { box.textContent = ''; aviso(e.message, true); }
}

// ---------- configurações ----------
let nomesEdit = [];
async function abrirConfig() {
  if (!S.cfg) try { S.cfg = await api('config'); } catch (e) { return aviso(e.message, true); }
  nomesEdit = [...S.cfg.nomes]; $('cCep').value = S.cfg.cep || ''; $('cNovo').value = ''; desenharNomes(); ir('config');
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
$('cSalvar').onclick = () => acao($('cSalvar'), async () => {
  const n = $('cNovo').value.trim(); if (n) { nomesEdit.push(n); $('cNovo').value = ''; }
  S.cfg = await api('salvarConfig', { cep: $('cCep').value.trim(), nomes: nomesEdit });
  aviso('Configurações salvas');
  if (S.cfg.nomes.includes(LS.quem)) ir('inicio'); else { delete LS.quem; mostrarQuem(); }
});

// ---------- início ----------
if (LS.pin && LS.api) { // abre já na tela inicial; confere o PIN em segundo plano
  if (LS.quem) ir('inicio');
  api('config').then(c => { S.cfg = c; if (!LS.quem) mostrarQuem(); }).catch(() => { if (!LS.quem) telaPin(); }); // PIN errado já leva à tela de PIN dentro de api()
} else telaPin();
