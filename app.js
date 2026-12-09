'use strict';
// Endereço do Google Script (não é segredo: sem a chave de acesso ele não responde).
const URL_PADRAO = 'https://script.google.com/macros/s/AKfycbz7YIFaw0sMZ-Yrwdep45e5dnTzPMtfUlcsYZLEFPUbqNvbvkhP5fS8ZwuxCzl3XTII/exec';

const UFS = 'AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO'.split(' ');
const $ = id => document.getElementById(id);
const ler = (k, p) => { try { return JSON.parse(localStorage.getItem(k)) ?? p; } catch { return p; } };
const gravar = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function el(tag, props, ...filhos) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...filhos);
  return e;
}

// Item: {id, nome, tel, obs, cidades:["Campinas/SP"], u: data da alteração, x: excluído}
let itens = ler('qa_itens', {});
let pendentes = ler('qa_pend', {});
let cfg = ler('qa_cfg', { url: '', chave: '' });
let municipios = ler('qa_mun', []);
let regiaoDe = ler('qa_meso', {}); // "Blumenau/SC" -> "Vale do Itajaí"
let editando = null, cidadesForm = [];

const ativos = () => Object.values(itens).filter(d => !d.x).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
const nomeCidade = c => c.slice(0, -3);
const guardar = () => { gravar('qa_itens', itens); gravar('qa_pend', pendentes); };

/* ---------- Consulta ---------- */
function cartao(d, editar, dups = [], consulta = null) {
  const c = el('div', { className: 'card' }, el('h3', { textContent: d.nome },
    consulta && consulta.prox ? el('span', { className: 'selo vez', textContent: 'Próximo da vez' }) : '',
    d.aviso ? el('span', { className: 'selo', textContent: d.aviso }) : '',
    dups.length ? el('span', { className: 'selo dup', textContent: 'Possível duplicado' }) : ''));
  c.append(resumoCidades(d.cidades));
  if (d.ind) c.append(el('div', { className: 'mut', textContent: `Indicado ${d.ind === 1 ? '1 vez' : d.ind + ' vezes'} · última em ${dataCurta(d.ui)}` }));
  if (d.obs) c.append(el('div', { textContent: d.obs }));
  const row = el('div', { className: 'row' });
  let n = d.tel.replace(/\D/g, '');
  if (n.length >= 10) {
    if (n.length <= 11) n = '55' + n;
    row.append(el('a', { className: 'wa', href: 'https://wa.me/' + n, target: '_blank', rel: 'noopener', textContent: 'WhatsApp' }));
    if (consulta) row.append(el('button', { className: 'sec', textContent: 'Indicar este', onclick: () => indicar(d, consulta.cidade) }));
  }
  if (editar) row.append(el('button', { className: 'sec', textContent: 'Editar', onclick: () => abrirForm(d) }));
  if (editar && d.aviso) row.append(el('button', { className: 'sec', textContent: 'Marcar como visto', onclick: () => { const v = { ...d }; delete v.aviso; salvarItem(v); } }));
  if (dups.length) {
    c.append(el('div', { className: 'mut', textContent: 'Mesmo nome ou WhatsApp de: ' + dups.map(o => o.nome).join(', ') }));
    dups.forEach(o => row.append(el('button', { className: 'sec', textContent: dups.length > 1 ? 'Juntar com ' + o.nome : 'Juntar', onclick: () => juntar(d, o) })));
  }
  c.append(row);
  return c;
}

// Cidades agrupadas pela região do IBGE: "Vale do Itajaí — 53 de 54 · não atende: Doutor Pedrinho".
// A lista completa continua a um clique, em "Ver todas as cidades".
const ordenarNomes = l => [...l].sort((a, b) => a.localeCompare(b, 'pt-BR'));
function resumoCidades(cs) {
  const caixa = el('div', { className: 'mut' });
  if (!Object.keys(regiaoDe).length) { caixa.textContent = cs.join(', '); return caixa; }
  const ufs = new Set(cs.map(c => c.slice(-2)));
  const nomes = l => l.length > 8 ? l.slice(0, 8).map(nomeCidade).join(', ') + ` e mais ${l.length - 8}` : l.map(nomeCidade).join(', ');
  const grupos = {};
  for (const c of cs) { const k = (regiaoDe[c] || 'Outras') + '|' + c.slice(-2); (grupos[k] = grupos[k] || []).push(c); }
  const linhas = Object.keys(grupos).sort((a, b) => grupos[b].length - grupos[a].length || a.localeCompare(b, 'pt-BR')).map(k => {
    const [reg, uf] = k.split('|'), tem = grupos[k];
    const todas = reg === 'Outras' ? tem : municipios.filter(c => c.endsWith('/' + uf) && regiaoDe[c] === reg);
    const fora = todas.filter(c => !tem.includes(c));
    const titulo = reg + (ufs.size > 1 ? '/' + uf : '');
    let txt, jaListou = false;
    if (!fora.length && reg === 'Outras') { txt = nomes(tem); jaListou = tem.length <= 8; }
    else if (!fora.length) txt = `todas as ${todas.length}`;
    else if (tem.length * 2 >= todas.length) txt = `${tem.length} de ${todas.length} · não atende: ${nomes(fora)}`;
    else { txt = `${tem.length} de ${todas.length}: ${nomes(tem)}`; jaListou = tem.length <= 8; }
    // Cada região tem o seu "Ver as cidades", para saber de qual região é cada uma.
    return el('div', { className: 'reg' }, el('strong', { textContent: titulo }), ' — ' + txt,
      jaListou ? '' : el('details', {}, el('summary', { textContent: `Ver as ${tem.length} cidades` }),
        ordenarNomes(tem).map(nomeCidade).join(', ')));
  });
  caixa.append(...linhas);
  return caixa;
}

/* ---------- Duplicados (só no admin) ---------- */
// Mesmo WhatsApp (últimos 8 dígitos) ou mesmo nome = possível duplicado.
function duplicados(ds) {
  const porChave = {}, res = {};
  for (const d of ds) {
    const t = d.tel.replace(/\D/g, '');
    const chaves = ['n' + norm(d.nome)];
    if (t.length >= 10) chaves.push('t' + t.slice(-8));
    for (const k of chaves) (porChave[k] = porChave[k] || []).push(d);
  }
  for (const grupo of Object.values(porChave)) for (const d of grupo)
    for (const o of grupo) if (o !== d) (res[d.id] = res[d.id] || new Set()).add(o);
  return id => [...(res[id] || [])];
}
// Fica o cadastro alterado por último (o do aparelho que o distribuidor usa hoje), com as cidades dos dois.
function juntar(a, b) {
  const [fica, sai] = a.u >= b.u ? [a, b] : [b, a];
  if (!confirm(`Juntar os dois cadastros de "${fica.nome}"?\n\nAs cidades dos dois ficam num cadastro só e o outro é apagado.`)) return;
  const junto = { ...fica,
    cidades: [...new Set([...fica.cidades, ...sai.cidades])].sort((x, y) => x.localeCompare(y, 'pt-BR')),
    tel: fica.tel || sai.tel,
    ind: (fica.ind || 0) + (sai.ind || 0), ui: Math.max(fica.ui || 0, sai.ui || 0) || undefined,
    obs: [...new Set([fica.obs, sai.obs].filter(Boolean))].join(' / ') };
  delete junto.aviso;
  salvarItem({ ...sai, x: true });
  salvarItem(junto);
}

// Mensagem pronta para o varejo: só entra quem tem WhatsApp, senão a indicação não serve para ele.
function telBonito(t) {
  let n = t.replace(/\D/g, '');
  if (n.length >= 12 && n.startsWith('55')) n = n.slice(2);
  return n.length === 10 || n.length === 11 ? `(${n.slice(0, 2)}) ${n.slice(2, -4)}-${n.slice(-4)}` : '';
}
const textoVarejo = (cidade, ds) => `Olá! Em ${nomeCidade(cidade)} quem atende ${ds.length > 1 ? 'são estes distribuidores' : 'é este distribuidor'}:\n\n` +
  ds.map(d => `*${d.nome}*\nWhatsApp: ${telBonito(d.tel)}`).join('\n\n');

/* ---------- Rodízio ---------- */
// Cada indicação fica no próprio cadastro (ind = quantas vezes, ui = quando foi a última) e sincroniza.
// Próximo da vez = quem tem WhatsApp e está há mais tempo sem indicação (nunca indicado vem primeiro).
const naFila = ds => ds.filter(d => telBonito(d.tel))
  .sort((a, b) => (a.ui || 0) - (b.ui || 0) || (a.ind || 0) - (b.ind || 0) || a.nome.localeCompare(b.nome, 'pt-BR'));
function indicar(d, cidade) {
  window.open('https://wa.me/?text=' + encodeURIComponent(textoVarejo(cidade, [d])), '_blank', 'noopener');
  salvarItem({ ...d, ind: (d.ind || 0) + 1, ui: Date.now() });
}
const dataCurta = t => new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

function paraVarejo(cidade, ds) {
  const com = ds.filter(d => telBonito(d.tel)), sem = ds.length - com.length;
  const caixa = el('div', { className: 'row', style: 'margin-top:4px' });
  if (!com.length) {
    caixa.append(el('span', { className: 'mut', textContent: 'Ninguém aqui tem WhatsApp cadastrado para mandar ao varejo.' }));
    return caixa;
  }
  const texto = textoVarejo(cidade, com);
  if (com.length > 1) {
    const prox = naFila(com)[0];
    caixa.append(el('button', { textContent: 'Indicar o próximo da vez: ' + prox.nome, onclick: () => indicar(prox, cidade) }));
  }
  caixa.append(
    el('a', { className: com.length > 1 ? 'wa sec' : 'wa', href: 'https://wa.me/?text=' + encodeURIComponent(texto), target: '_blank', rel: 'noopener',
      textContent: com.length > 1 ? 'Mandar todos' : 'Mandar para o varejo' }),
    el('button', { className: 'sec', textContent: 'Copiar texto', onclick: async e => {
      try { await navigator.clipboard.writeText(texto); e.target.textContent = 'Copiado!'; setTimeout(() => e.target.textContent = 'Copiar texto', 2000); } catch { /* sem permissão */ }
    } }));
  if (sem) caixa.append(el('span', { className: 'mut', textContent: `${sem} sem WhatsApp fica${sem > 1 ? 'm' : ''} de fora.` }));
  return caixa;
}

function consultar() {
  const out = $('resultado'), q = norm($('busca').value);
  out.replaceChildren();
  if (q.length < 2) {
    if (!ativos().length) out.append(el('p', { className: 'mut', textContent: 'Comece cadastrando seus distribuidores na aba Distribuidores.' }));
    return;
  }
  const todas = [...new Set([...municipios, ...ativos().flatMap(d => d.cidades)])];
  let achadas = todas.filter(c => norm(nomeCidade(c)) === q || norm(c) === q);
  if (achadas.length === 1) {
    const cidade = achadas[0], ds = ativos().filter(d => d.cidades.includes(cidade));
    out.append(el('p', {}, ds.length
      ? `${ds.length === 1 ? '1 distribuidor atende' : ds.length + ' distribuidores atendem'} ${cidade}:`
      : `Nenhum distribuidor cadastrado atende ${cidade}.`));
    if (ds.length) out.append(paraVarejo(cidade, ds));
    // Na consulta, a fila do rodízio dita a ordem; quem não tem WhatsApp vai para o fim.
    const fila = naFila(ds), prox = fila.length > 1 ? fila[0] : null;
    [...fila, ...ds.filter(d => !fila.includes(d))].forEach(d => out.append(cartao(d, false, [], { cidade, prox: d === prox })));
  }
  const exata = achadas.length === 1 ? achadas[0] : null;
  const conta = c => ativos().filter(d => d.cidades.includes(c)).length;
  const outras = todas.filter(c => c !== exata && norm(c).includes(q))
    .sort((a, b) => achadas.includes(b) - achadas.includes(a) || conta(b) - conta(a) || norm(a).indexOf(q) - norm(b).indexOf(q) || a.localeCompare(b, 'pt-BR')).slice(0, 12);
  if (outras.length) {
    out.append(el('p', { className: 'mut', textContent: exata ? 'Outras cidades parecidas:' : 'Escolha a cidade:' }));
    outras.forEach(c => out.append(el('button', { className: 'op', onclick: () => { $('busca').value = c; consultar(); } },
      el('span', { textContent: c }), el('span', { className: 'mut', textContent: conta(c) ? conta(c) + ' atende' + (conta(c) > 1 ? 'm' : '') : 'ninguém' }))));
  } else if (!exata) out.append(el('p', { textContent: 'Cidade não encontrada. Confira a escrita.' }));
}

/* ---------- Distribuidores ---------- */
function listar() {
  const q = norm($('filtro').value), ds = ativos();
  const dups = duplicados(ds);
  const avisos = ds.filter(d => d.aviso || dups(d.id).length).length;
  const pesa = d => (dups(d.id).length ? 2 : 0) + (d.aviso ? 1 : 0);
  $('total').textContent = ds.length + (ds.length === 1 ? ' cadastrado' : ' cadastrados');
  $('nLista').textContent = 'Distribuidores' + (avisos ? ` (${avisos} ${avisos === 1 ? 'aviso' : 'avisos'})` : '');
  $('itens').replaceChildren(...ds.filter(d => norm(d.nome).includes(q)).sort((a, b) => pesa(b) - pesa(a)).map(d => cartao(d, true, dups(d.id))));
}
/* ---------- Sem atendimento ---------- */
function faltando() {
  const uf = $('sUF').value, doUF = municipios.filter(c => c.endsWith('/' + uf));
  if (!doUF.length) { $('fResumo').textContent = 'A lista de cidades ainda não carregou. Confira a internet.'; $('fGrupos').replaceChildren(); return; }
  const atendidas = new Set(ativos().flatMap(d => d.cidades));
  const sem = doUF.filter(c => !atendidas.has(c));
  $('fResumo').textContent = `${doUF.length - sem.length} de ${doUF.length} cidades de ${uf} têm distribuidor. Faltam ${sem.length}.`;
  const grupos = {};
  for (const c of doUF) (grupos[regiaoDe[c] || 'Outras'] = grupos[regiaoDe[c] || 'Outras'] || []).push(c);
  $('fGrupos').replaceChildren(...Object.keys(grupos).sort((a, b) => a.localeCompare(b, 'pt-BR')).map(r => {
    const todas = grupos[r], falta = todas.filter(c => !atendidas.has(c)).map(nomeCidade).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    return el('div', { className: 'card' }, el('h3', { textContent: r }),
      el('div', { className: 'mut', textContent: falta.length ? `${falta.length} de ${todas.length} sem distribuidor` : `Todas as ${todas.length} cidades atendidas` }),
      falta.length ? el('div', { style: 'margin-top:6px', textContent: falta.join(', ') }) : '');
  }));
}
const desenhar = () => { consultar(); listar(); faltando(); };

function abrirForm(d) {
  editando = d || null;
  cidadesForm = d ? [...d.cidades] : [];
  $('formTitulo').textContent = d ? 'Editar distribuidor' : 'Novo distribuidor';
  $('fNome').value = d ? d.nome : '';
  $('fTel').value = d ? d.tel : '';
  $('fObs').value = d ? d.obs : '';
  $('fCidade').value = '';
  $('fErro').textContent = '';
  $('bExcluir').hidden = !d;
  chips();
  $('dForm').showModal();
}
function chips() {
  $('chips').replaceChildren(...cidadesForm.map(c => el('span', { className: 'chip' }, c,
    el('button', { type: 'button', textContent: '×', ariaLabel: 'Remover ' + c, onclick: () => { cidadesForm = cidadesForm.filter(x => x !== c); chips(); } }))));
}
function incluirCidades() {
  const ruins = [];
  for (const bruto of $('fCidade').value.split(/[,;\n]+/)) {
    let t = bruto.trim(), uf = $('fUF').value;
    if (!t) continue;
    const m = t.match(/^(.*?)\s*(?:\/|\s-\s)\s*([a-z]{2})$/i);
    if (m && UFS.includes(m[2].toUpperCase())) { t = m[1]; uf = m[2].toUpperCase(); }
    let cidade = t + '/' + uf;
    if (municipios.length) {
      cidade = municipios.find(x => x.endsWith('/' + uf) && norm(nomeCidade(x)) === norm(t));
      if (!cidade) { ruins.push(t); continue; }
    }
    if (!cidadesForm.includes(cidade)) cidadesForm.push(cidade);
  }
  $('fCidade').value = ruins.join(', ');
  $('fErro').textContent = ruins.length ? `Não encontrei em ${$('fUF').value}: ${ruins.join(', ')}. Confira a escrita e o estado.` : '';
  chips();
  return !ruins.length;
}
function sugestoes() {
  const uf = '/' + $('fUF').value;
  $('dl').replaceChildren(...municipios.filter(c => c.endsWith(uf)).map(c => el('option', { value: nomeCidade(c) })));
}
function salvarItem(d) {
  d.u = Math.max(Date.now(), ((itens[d.id] || {}).u || 0) + 1);
  itens[d.id] = d;
  pendentes[d.id] = d.u;
  guardar();
  desenhar();
  sincronizar();
}

/* ---------- Sincronização ---------- */
let rodando = false, denovo = false;
async function sincronizar() {
  const url = cfg.url || URL_PADRAO;
  if (!url || !cfg.chave) { $('estado').textContent = 'Só neste aparelho'; return false; }
  if (rodando) { denovo = true; return false; }
  rodando = true;
  $('estado').textContent = 'Sincronizando…';
  let ok = false;
  try {
    const enviados = { ...pendentes };
    const r = await fetch(url, { method: 'POST', body: JSON.stringify({ chave: cfg.chave, itens: Object.keys(enviados).map(id => itens[id]) }) });
    const j = await r.json();
    if (!j.ok) throw new Error(j.erro || 'Erro no Google Script');
    for (const id in enviados) if (pendentes[id] === enviados[id]) delete pendentes[id];
    for (const d of j.itens) if (!pendentes[d.id]) itens[d.id] = d;
    guardar();
    desenhar();
    $('estado').textContent = 'Sincronizado';
    $('cErro').textContent = '';
    ok = true;
  } catch (e) {
    $('estado').textContent = navigator.onLine ? 'Falha ao sincronizar' : 'Sem internet';
    $('cErro').textContent = e.message === 'Chave incorreta' ? 'Chave de acesso incorreta.' : 'Não consegui sincronizar. Confira o endereço, a chave e a internet.';
  }
  rodando = false;
  if (denovo) { denovo = false; sincronizar(); }
  return ok;
}

async function carregarMunicipios() {
  if (municipios.length && Object.keys(regiaoDe).length) return;
  try {
    const r = await fetch('https://servicodados.ibge.gov.br/api/v1/localidades/municipios?view=nivelado');
    const l = await r.json();
    municipios = l.map(m => m['municipio-nome'] + '/' + m['UF-sigla']);
    regiaoDe = Object.fromEntries(l.map((m, i) => [municipios[i], m['mesorregiao-nome']]));
    gravar('qa_mun', municipios);
    gravar('qa_meso', regiaoDe);
    sugestoes();
    desenhar();
  } catch { /* sem a lista do IBGE, o app aceita a cidade como foi digitada */ }
}

/* ---------- Eventos ---------- */
function aba(nome) {
  for (const n of ['consultar', 'lista', 'falta']) $(n).hidden = n !== nome;
  $('nConsultar').classList.toggle('on', nome === 'consultar');
  $('nLista').classList.toggle('on', nome === 'lista');
  $('nFalta').classList.toggle('on', nome === 'falta');
}
$('nConsultar').onclick = () => aba('consultar');
$('nLista').onclick = () => aba('lista');
$('nFalta').onclick = () => aba('falta');
$('sUF').append(...UFS.map(u => el('option', { textContent: u })));
$('sUF').value = ler('qa_uf_falta', 'SC');
$('sUF').onchange = () => { gravar('qa_uf_falta', $('sUF').value); faltando(); };
$('busca').oninput = consultar;
$('filtro').oninput = listar;
$('bNovo').onclick = () => abrirForm();
$('bLink').onclick = async () => {
  const link = 'https://clickfacilbr.github.io/lista-de-cidades/';
  try {
    if (navigator.share) await navigator.share({ title: 'Cidades que você atende', url: link });
    else { await navigator.clipboard.writeText(link); $('bLink').textContent = 'Link copiado!'; setTimeout(() => $('bLink').textContent = 'Link do formulário', 2500); }
  } catch { /* compartilhamento cancelado */ }
};
$('bAdd').onclick = incluirCidades;
$('fCidade').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); incluirCidades(); } };
$('fUF').append(...UFS.map(u => el('option', { textContent: u })));
$('fUF').value = ler('qa_uf', 'SP');
$('fUF').onchange = () => { gravar('qa_uf', $('fUF').value); sugestoes(); };
document.querySelectorAll('[data-fecha]').forEach(b => b.onclick = () => b.closest('dialog').close());
$('form').onsubmit = e => {
  e.preventDefault();
  if (!incluirCidades()) return;
  if (!cidadesForm.length) { $('fErro').textContent = 'Inclua pelo menos uma cidade.'; return; }
  const nome = $('fNome').value.trim();
  if (!nome) return;
  $('dForm').close();
  salvarItem({ id: editando ? editando.id : crypto.randomUUID(), nome, tel: $('fTel').value.trim(), obs: $('fObs').value.trim(),
    cidades: cidadesForm.sort((a, b) => a.localeCompare(b, 'pt-BR')) });
};
$('bExcluir').onclick = () => {
  if (!confirm(`Excluir ${editando.nome}?`)) return;
  $('dForm').close();
  salvarItem({ ...editando, x: true });
};
$('bConfig').onclick = () => { $('cUrl').value = cfg.url || URL_PADRAO; $('cChave').value = cfg.chave; $('cErro').textContent = ''; $('dConfig').showModal(); };
$('config').onsubmit = async e => {
  e.preventDefault();
  cfg = { url: $('cUrl').value.trim(), chave: $('cChave').value.trim() };
  gravar('qa_cfg', cfg);
  // Reenvia tudo: ao conectar (ou trocar) a planilha, nada deste aparelho fica para trás.
  for (const id in itens) pendentes[id] = itens[id].u;
  guardar();
  if (await sincronizar()) {
    $('dConfig').close();
    if (location.hash === '#entrar') history.replaceState(null, '', location.pathname);
  }
};
let convite;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); convite = e; $('bInstalar').hidden = false; });
$('bInstalar').onclick = () => { convite.prompt(); $('bInstalar').hidden = true; };
addEventListener('online', sincronizar);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');

sugestoes();
desenhar();
sincronizar();
carregarMunicipios();
if (location.hash === '#entrar' && !cfg.chave) $('bConfig').click();
