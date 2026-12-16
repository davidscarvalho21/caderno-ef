'use strict';
/* Caderno EF: app de registo do professor de Educação Física.
   Os dados ficam só neste dispositivo (IndexedDB). Cópias de segurança em ficheiro JSON. */

const VERSAO_APP = '0.19.5';
const DIAS_AUTO = 14; // aulas com mais de 2 semanas ficam registadas automaticamente
const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const ESTADOS = ['P', 'F', 'FJ', 'D'];
const NOME_ESTADO = { P: 'Presente', F: 'Falta', FJ: 'Falta justificada', D: 'Dispensa' };
const OCORRENCIAS = ['Sem equipamento', 'Atraso', 'Comportamento', 'Lesão / indisposição', 'Não participou', 'Destaque positivo'];
const TESTES = [
  { k: 'vaivem', nome: 'Vaivém', un: 'perc.' },
  { k: 'abdominais', nome: 'Abdominais', un: 'rep.' },
  { k: 'impulsao', nome: 'Impulsão', un: 'cm' },
  { k: 'velocidade', nome: 'Velocidade 40 m', un: 's', menor: true },
  { k: 'flex', nome: 'Flexibilidade', un: 'cm' },
];

let D = null; // estado completo

/* ---------- armazenamento ---------- */
const BD = {
  _db: null,
  abrir() {
    return this._db ||= new Promise((ok, erro) => {
      // v4: loja 'docs' (ficheiros do menu Docs). O sw.js abre a mesma base de dados com a mesma versão.
      const r = indexedDB.open('caderno-ef', 4);
      r.onupgradeneeded = () => {
        const db = r.result;
        for (const loja of ['estado', 'copias', 'videos', 'docs']) if (!db.objectStoreNames.contains(loja)) db.createObjectStore(loja);
      };
      r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); this._db = null; }; ok(r.result); };
      r.onerror = () => { this._db = null; erro(r.error); };
    });
  },
  async pedido(loja, modo, f) {
    const db = await this.abrir();
    return new Promise((ok, erro) => {
      const tx = db.transaction(loja, modo);
      const r = f(tx.objectStore(loja));
      tx.oncomplete = () => ok(r?.result);
      tx.onerror = () => erro(tx.error);
      tx.onabort = () => erro(tx.error || new Error('operação cancelada'));
    });
  },
  async ler() {
    const db = await this.abrir();
    return new Promise((ok, erro) => {
      const r = db.transaction('estado').objectStore('estado').get('dados');
      r.onsuccess = () => ok(r.result || null);
      r.onerror = () => erro(r.error);
    });
  },
  async escrever(v) {
    const db = await this.abrir();
    return new Promise((ok, erro) => {
      const tx = db.transaction('estado', 'readwrite');
      tx.objectStore('estado').put(v, 'dados');
      tx.oncomplete = ok;
      tx.onerror = () => erro(tx.error);
    });
  },
};
let temporizador = null;
function guardar() {
  const el = document.getElementById('estado-gravacao');
  el.textContent = 'a guardar…';
  clearTimeout(temporizador);
  temporizador = setTimeout(async () => {
    try { await BD.escrever(D); el.textContent = 'guardado'; }
    catch (e) { el.textContent = 'erro ao guardar'; console.error(e); }
  }, 250);
}
/* Marca a hora de cada alteração, para juntar dados de dois aparelhos sem perder registos. */
function marca(...partes) { (D.mt ||= {})[partes.join('|')] = Date.now(); }

/* ---------- cópias automáticas (dentro do dispositivo) ---------- */
const COPIAS_DIARIAS = 14, COPIAS_PONTUAIS = 6;
const Copias = {
  async listar() {
    const chaves = await BD.pedido('copias', 'readonly', s => s.getAllKeys());
    const vals = await BD.pedido('copias', 'readonly', s => s.getAll());
    return chaves.map((k, i) => ({ chave: k, ...vals[i] })).sort((a, b) => b.quando.localeCompare(a.quando));
  },
  async ler(chave) { return BD.pedido('copias', 'readonly', s => s.get(chave)); },
  async guardar(chave, motivo) {
    if (!D) return;
    await BD.pedido('copias', 'readwrite', s => s.put({ quando: new Date().toISOString(), motivo, resumo: resumoDados(D), dados: D }, chave));
    await this.limpar();
  },
  async limpar() {
    const todas = await this.listar();
    const apagar = [
      ...todas.filter(c => c.chave.startsWith('d:')).slice(COPIAS_DIARIAS),
      ...todas.filter(c => c.chave.startsWith('x:')).slice(COPIAS_PONTUAIS),
    ];
    if (apagar.length) await BD.pedido('copias', 'readwrite', s => apagar.forEach(c => s.delete(c.chave)));
  },
  // Uma cópia por dia, feita na primeira vez que a app abre nesse dia (guarda o estado com que o dia começou).
  async diaria() {
    const chave = 'd:' + hojeISO();
    if (D && !(await BD.pedido('copias', 'readonly', s => s.getKey(chave)))) await this.guardar(chave, 'Cópia diária automática');
  },
  // Antes de importar, juntar ou restaurar.
  async pontual(motivo) { await this.guardar('x:' + new Date().toISOString(), motivo); },
};
function resumoDados(X) {
  let pres = 0, fit = 0, aval = 0;
  for (const t of X.turmas || []) {
    for (const p of Object.values(t.presencas || {})) pres += Object.values(p).filter(r => r.e).length;
    for (const s of Object.values(t.fit || {})) fit += Object.keys(s).length;
    for (const s of Object.values(t.aval || {})) aval += Object.values(s.mod || {}).reduce((n, m) => n + Object.keys(m).length, 0);
  }
  return { pres, fit, aval };
}
async function protegerArmazenamento() {
  try { if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch (e) { console.warn(e); }
}

/* ---------- utilitários ---------- */
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function hojeISO() { const d = new Date(); return iso(d); }
function iso(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function data(isoStr) { const [a, m, d] = isoStr.split('-').map(Number); return new Date(a, m - 1, d); }
function somaDias(isoStr, n) { const d = data(isoStr); d.setDate(d.getDate() + n); return iso(d); }
function dataLonga(isoStr) { const d = data(isoStr); return `${DIAS[d.getDay()]}, ${d.getDate()} ${MESES[d.getMonth()]}`; }
function dataCurta(isoStr) { const d = data(isoStr); return `${d.getDate()} ${MESES[d.getMonth()]}`; }
function idade(nasc, ref) {
  if (!nasc) return null;
  const n = data(nasc), r = data(ref);
  let i = r.getFullYear() - n.getFullYear();
  if (r.getMonth() < n.getMonth() || (r.getMonth() === n.getMonth() && r.getDate() < n.getDate())) i--;
  return i;
}
function nomeCurto(nome) { const p = (nome || '').split(/\s+/).filter(Boolean); return p.length > 1 ? `${p[0]} ${p[p.length - 1]}` : (p[0] || ''); }
const turma = id => D.turmas.find(t => t.id === id);
function aluno(aid) { for (const t of D.turmas) { const a = t.alunos.find(x => x.id === aid); if (a) return [t, a]; } return [null, null]; }
function aulasOrdenadas(t) { t.aulas.sort((a, b) => a.data.localeCompare(b.data)); let i = 0; t.aulas.forEach(a => { a.n = a.faltaProf ? null : ++i; }); return t.aulas; }
const numAula = a => a.faltaProf ? 'FP' : a.n;
function slotDe(t, isoStr) { const wd = data(isoStr).getDay(); return t.horario.find(h => h.dia === wd) || null; }
/* ---------- anos letivos ----------
   Cada turma pertence a um ano letivo (t.ano, ex. '2026/27'). D.anos guarda o calendário de cada ano:
   início, início do 2.º semestre, fim das aulas (e do 9.º ano), aferição da idade FIT e dias sem aulas.
   Turmas arquivadas (t.arquivada) não aparecem em Hoje nem na lista, mas nada se apaga. */
function idAno(s) { const m = String(s || '').match(/(\d{4})\s*[\/-]\s*(\d{2,4})/); return m ? `${m[1]}/${m[2].slice(-2)}` : null; }
const nomeAnoSeguinte = id => { const y = +id.slice(0, 4) + 1; return `${y}/${String(y + 1).slice(-2)}`; };
function anoDaData(isoStr, X = D) {
  const [y, m] = isoStr.split('-').map(Number); const a = m >= 9 ? y : y - 1;
  return X.anos[`${a}/${String(a + 1).slice(-2)}`] || null;
}
const anoDe = t => (t && D.anos[t.ano]) || D.anos[D.config.anoAtivo];
function semestreDe(isoStr, t) {
  const a = (t && D.anos[t.ano]) || anoDaData(isoStr) || D.anos[D.config.anoAtivo];
  return a && a.inicioSem2 && isoStr >= a.inicioSem2 ? 2 : 1;
}
const semAulasEm = (isoStr, a) => (a?.semAulas || []).some(([i, f]) => isoStr >= i && isoStr <= f);
const afericaoDe = t => anoDe(t)?.afericao || D.config.afericao;
const turmasEmUso = () => D.turmas.filter(t => !t.arquivada);
const turmasDoAno = (ano, arquivadas = false) => D.turmas.filter(t => t.ano === ano && !!t.arquivada === arquivadas);
const listaAnos = () => Object.keys(D.anos).sort();
const fimDaTurma = t => { const a = anoDe(t); return (/^\s*9/.test(t.nome) && a?.fim9) || a?.fim; };
const SIGLA = { 'Educação Física': 'EF', 'Oficina': 'Oficina', 'Cidadania e Desenvolvimento': 'Cidadania' };
const sigla = t => SIGLA[t.disciplina] || t.disciplina;
// Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher)
function pascoa(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(new Date(y, mes - 1, dia));
}
const diaSemanaAte = (isoStr, wd, passo) => { let d = isoStr; while (data(d).getDay() !== wd) d = somaDias(d, passo); return d; };
/* Proposta de calendário para um ano novo: feriados nacionais certos e interrupções e datas estimadas,
   marcadas "(previsto)" para confirmar no despacho do calendário escolar e no calendário do agrupamento. */
function anoSugerido(id) {
  const y = +id.slice(0, 4), y2 = y + 1, P = pascoa(y2);
  let inicio = `${y}-09-11`; while ([0, 6].includes(data(inicio).getDay())) inicio = somaDias(inicio, 1);
  const um = (d, m) => [d, d, m];
  const natal = diaSemanaAte(`${y}-12-21`, 1, data(`${y}-12-21`).getDay() <= 3 ? -1 : 1);
  return {
    id, inicio, inicioSem2: diaSemanaAte(`${y2}-02-01`, 1, 1),
    fim9: diaSemanaAte(`${y2}-06-01`, 5, 1), fim: somaDias(diaSemanaAte(`${y2}-06-01`, 5, 1), 7), afericao: `${y}-10-01`,
    semAulas: [
      um(`${y}-10-05`, 'Implantação da República'), um(`${y}-11-01`, 'Todos os Santos'), um(`${y}-12-01`, 'Restauração da Independência'),
      um(`${y}-12-08`, 'Imaculada Conceição'), [natal, `${y2}-01-01`, 'Interrupção do Natal (previsto)'],
      [somaDias(P, -48), somaDias(P, -46), 'Interrupção do Carnaval (previsto)'], [somaDias(P, -6), somaDias(P, 5), 'Interrupção da Páscoa (previsto)'],
      um(`${y2}-04-25`, 'Dia da Liberdade'), um(`${y2}-05-01`, 'Dia do Trabalhador'), um(somaDias(P, 60), 'Corpo de Deus'), um(`${y2}-06-10`, 'Dia de Portugal'),
    ].sort((a, b) => a[0].localeCompare(b[0])),
    previsto: true,
  };
}
function anoPadrao(id, afericao) {
  if (id === ANO_INICIAL.id) return { ...ANO_INICIAL, afericao: afericao || ANO_INICIAL.afericao, semAulas: SEM_AULAS.map(x => [...x]) };
  return anoSugerido(id);
}
function alunosAtivos(t) { return t.alunos.filter(a => a.ativo !== false).sort((a, b) => a.n - b.n); }

/* ---------- FITescola ---------- */
function referencia(sexo, id) {
  const lista = D.referenciasFIT.filter(r => r.sexo === sexo);
  if (!lista.length || id == null) return null;
  const idades = lista.map(r => r.idade);
  const alvo = Math.min(Math.max(id, Math.min(...idades)), Math.max(...idades));
  return lista.find(r => r.idade === alvo);
}
function valorTeste(reg, k) {
  if (!reg) return null;
  if (k === 'flex') {
    const v = [reg.flexD, reg.flexE].filter(x => x != null && x !== '');
    return v.length ? Math.min(...v) : null;
  }
  return reg[k] ?? null;
}
function zona(k, v, sexo, id) {
  if (v == null || v === '') return null;
  const r = referencia(sexo, id); if (!r) return null;
  const zs = r.zs[k], pa = r.pa[k];
  if (TESTES.find(t => t.k === k).menor) return v <= pa ? 'pa' : v <= zs ? 'zs' : 'fora';
  return v >= pa ? 'pa' : v >= zs ? 'zs' : 'fora';
}
const NOME_ZONA = { fora: 'Fora da ZS', zs: 'Zona saudável', pa: 'Perfil atlético' };
function resumoFIT(t, a, sem) {
  const reg = t.fit[sem]?.[a.id];
  const id = idade(a.nascimento, afericaoDe(t));
  let feitos = 0, naZS = 0;
  for (const te of TESTES) {
    const z = zona(te.k, valorTeste(reg, te.k), a.sexo, id);
    if (z) { feitos++; if (z !== 'fora') naZS++; }
  }
  // Critérios 7.º ano: n.º de testes na Zona Saudável (5 → nível 5 … 1 → nível 1)
  return { feitos, naZS, nivel: feitos ? Math.max(1, naZS) : null };
}

/* ---------- presenças ---------- */
function registo(t, dataAula, aid) { return t.presencas[dataAula]?.[aid] || null; }
function estatAluno(t, aid, sem) {
  const c = { P: 0, F: 0, FJ: 0, D: 0, oc: 0, total: 0 };
  for (const a of t.aulas) {
    if (sem && a.sem !== sem) continue;
    if (a.faltaProf) continue;
    const r = registo(t, a.data, aid);
    if (!r) continue;
    if (r.e) { c[r.e]++; c.total++; }
    if (r.oc?.length || r.nota) c.oc++;
  }
  c.taxa = c.total ? (c.P + c.D) / c.total : null;
  return c;
}
function aulaRegistada(t, dataAula) { if (t.aulas.find(a => a.data === dataAula)?.faltaProf) return Infinity; const p = t.presencas[dataAula]; return p ? Object.values(p).filter(r => r.e).length : 0; }
const pct = x => x == null ? '—' : `${Math.round(x * 100)}%`;

/* ---------- navegação ---------- */
function definirTopo(titulo, comVoltar) {
  $('#titulo').textContent = titulo;
  $('#voltar').hidden = !comVoltar;
}
function marcarMenu(r) { document.querySelectorAll('#menu a').forEach(a => a.classList.toggle('ativo', a.dataset.r === r)); marcarGaveta(null); }

/* ---------- menu lateral (definições), aberto pelo botão ☰ no canto superior esquerdo ---------- */
const SECOES_DEF = [
  ['topo', '⚙️', 'Definições'],
  ['copia', '💾', 'Cópia de segurança'],
  ['automaticas', '🕘', 'Cópias automáticas'],
  ['ano', '📆', 'Ano letivo'],
  ['anos', '🗂️', 'Gerir anos letivos', '#/anos'],
  ['excel', '📊', 'Exportar para Excel'],
  ['presencas', '✅', 'Presenças e gestos'],
  ['avaliacao', '🎯', 'Avaliação'],
  ['instalar', '📲', 'Instalar a app'],
  ['sobre', 'ℹ️', 'Sobre'],
];
let registoSW = null;
function desenharGaveta() {
  const p = $('#gaveta .gaveta-painel');
  p.innerHTML = `<div class="gaveta-topo"><img src="icon-192.png" alt="" width="40" height="40"><div><div class="forte">Caderno EF</div><div class="peq">Versão ${esc(VERSAO_APP)}</div></div>
      <button class="icone" id="fechar-gaveta" aria-label="Fechar o menu">✕</button></div>
    ${D ? SECOES_DEF.map(([k, ic, nome, href]) => `<a href="${href || (k === 'topo' ? '#/definicoes' : '#/definicoes/' + k)}" data-s="${k}" class="${k === 'topo' ? 'principal' : ''}"><span>${ic}</span>${esc(nome)}</a>`).join('')
      : '<p class="peq" style="padding:0 16px">Importa primeiro o ficheiro de dados das turmas.</p>'}
    <div class="gaveta-atualizar"><button id="procurar-versao">🔄 Procurar atualização</button><p class="peq" id="msg-versao"></p></div>`;
  $('#procurar-versao', p).onclick = procurarAtualizacao;
  $('#fechar-gaveta', p).onclick = fecharGaveta;
}
function abrirGaveta() {
  desenharGaveta(); marcarGaveta(abrirGaveta.atual);
  const g = $('#gaveta'); g.hidden = false; void g.offsetWidth; g.classList.add('aberta');
  $('#abrir-gaveta').setAttribute('aria-expanded', 'true');
  setTimeout(() => $('#gaveta a, #fechar-gaveta')?.focus(), 50);
}
function fecharGaveta() {
  const g = $('#gaveta'); if (g.hidden) return;
  g.classList.remove('aberta'); $('#abrir-gaveta').setAttribute('aria-expanded', 'false');
  setTimeout(() => { if (!g.classList.contains('aberta')) g.hidden = true; }, 220);
}
function marcarGaveta(k) { abrirGaveta.atual = k; document.querySelectorAll('#gaveta a').forEach(a => a.classList.toggle('ativo', a.dataset.s === k)); }
$('#abrir-gaveta').addEventListener('click', () => ($('#gaveta').hidden ? abrirGaveta() : fecharGaveta()));
$('#gaveta').addEventListener('click', e => {
  if (e.target.id === 'gaveta') return fecharGaveta();
  const a = e.target.closest('a[href]');
  // tocar na secção onde já estás: fecha o menu e volta a mostrar essa secção
  if (a && a.getAttribute('href') === location.hash) { e.preventDefault(); fecharGaveta(); encaminhar(); }
});
document.addEventListener('keydown', e => { if (e.key !== 'Escape') return; if ($('#visor')) fecharVisor(); else if (!$('#gaveta').hidden) fecharGaveta(); });
$('#voltar').addEventListener('click', () => history.length > 1 ? history.back() : (location.hash = '#/'));

function encaminhar() {
  fecharFolha();
  const partes = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const ecra = $('#ecra');
  ecra.onclick = ecra.onchange = ecra.onkeydown = null; // cada ecrã liga os seus
  window.scrollTo(0, 0);
  fecharGaveta(); fecharVisor();
  if (!D) { marcarMenu(''); definirTopo('Caderno EF', false); ecra.innerHTML = ecraBoasVindas(); return ligarImportacao(); }
  const [r, a1, a2] = partes;
  if (r === 'turmas') { marcarMenu('turmas'); return ecraTurmas(ecra); }
  if (r === 'turma') { marcarMenu('turmas'); return ecraTurma(ecra, a1, a2 || 'aulas'); }
  if (r === 'aula') { marcarMenu('hoje'); return ecraAula(ecra, a1, a2); }
  if (r === 'aluno') { marcarMenu('turmas'); return ecraAluno(ecra, a1); }
  if (r === 'fit') { marcarMenu('turmas'); return ecraFIT(ecra, a1, a2 || '1'); }
  if (r === 'aval') { marcarMenu('turmas'); return ecraAvaliacao(ecra, a1, a2 || String(semestreDe(hojeISO(), turma(a1)))); }
  if (r === 'mod') { marcarMenu('turmas'); return ecraModalidade(ecra, a1, a2, partes[3]); }
  if (r === 'testes') { marcarMenu('testes'); return ecraTestes(ecra); }
  if (r === 'videos') { marcarMenu('videos'); return ecraVideos(ecra, a1); }
  if (r === 'docs') { marcarMenu('docs'); return ecraDocs(ecra, a1); }
  if (r === 'definicoes') { marcarMenu(''); marcarGaveta(a1 || 'topo'); ecraDefinicoes(ecra); if (a1) { const ir = () => document.getElementById('def-' + a1)?.scrollIntoView(); ir(); setTimeout(ir, 200); } return; }
  if (r === 'anos') { marcarMenu(''); marcarGaveta('anos'); return ecraAnos(ecra); }
  marcarMenu('hoje');
  ecraHoje(ecra, r === 'dia' ? a1 : hojeISO());
}
window.addEventListener('hashchange', encaminhar);

/* ---------- deslizar o dedo para mudar de menu ----------
   Dentro de um ecrã com separadores (turma, FITescola, Avaliação), passa ao separador ao lado.
   Nos outros ecrãs, passa ao menu de baixo ao lado (Hoje, Turmas, Testes, Vídeos, Docs).
   Ignora gestos que começam em campos de escrita, em zonas com deslocação horizontal própria
   (tabelas largas, barra de separadores), junto às margens (gesto "voltar" do iPhone) ou com a folha aberta. */
function destinoDeslizar(dir) {
  const sep = [...document.querySelectorAll('#ecra .separadores a')];
  const iSep = sep.findIndex(a => a.classList.contains('ativo'));
  // fora dos separadores, só nos ecrãs principais (não numa aula, aluno ou modalidade abertos)
  if (iSep < 0 && !['', 'dia', 'turmas', 'testes', 'videos', 'docs'].includes(location.hash.replace(/^#\/?/, '').split('/')[0])) return null;
  const lista = iSep >= 0 ? sep : [...document.querySelectorAll('#menu a')];
  const i = iSep >= 0 ? iSep : lista.findIndex(a => a.classList.contains('ativo'));
  if (i < 0) return null;
  const alvo = lista[i + dir];
  return alvo ? alvo.getAttribute('href') : null;
}
function rolaNaHorizontal(el, dx) {
  for (; el && el !== document.body; el = el.parentElement) {
    if (el.scrollWidth <= el.clientWidth + 1) continue;
    const ox = getComputedStyle(el).overflowX;
    if (ox !== 'auto' && ox !== 'scroll') continue;
    if (dx < 0 ? el.scrollLeft + el.clientWidth < el.scrollWidth - 1 : el.scrollLeft > 0) return true;
  }
  return false;
}
(() => {
  const ecra = $('#ecra'); const MARGEM = 24, MINIMO = 70;
  let ini = null, horizontal = null;
  const repor = () => { ecra.style.transition = 'transform .18s ease, opacity .18s ease'; ecra.style.transform = ''; ecra.style.opacity = ''; };
  document.addEventListener('touchstart', e => {
    ini = null; horizontal = null;
    if (!D || !D.config.deslizar || e.touches.length !== 1 || !$('#folha').hidden || !$('#gaveta').hidden || $('#visor')) return;
    const t = e.touches[0];
    if (t.clientX < MARGEM || t.clientX > innerWidth - MARGEM) return;
    if (e.target.closest('input, textarea, select, [contenteditable], #folha, #nova-versao')) return;
    ini = { x: t.clientX, y: t.clientY, alvo: e.target, ms: Date.now() };
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!ini) return;
    const t = e.touches[0]; const dx = t.clientX - ini.x, dy = t.clientY - ini.y;
    if (horizontal === null) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      horizontal = Math.abs(dx) > Math.abs(dy) * 1.5 && !rolaNaHorizontal(ini.alvo, dx) && !!destinoDeslizar(dx < 0 ? 1 : -1);
      if (!horizontal) { ini = null; return; }
    }
    ecra.style.transition = 'none';
    ecra.style.transform = `translateX(${dx * 0.35}px)`;
    ecra.style.opacity = String(1 - Math.min(Math.abs(dx) / 600, 0.35));
  }, { passive: true });
  const fim = e => {
    if (!ini || !horizontal) { ini = null; return; }
    const t = e.changedTouches[0]; const dx = t.clientX - ini.x, dy = t.clientY - ini.y;
    const rapido = Date.now() - ini.ms < 300 && Math.abs(dx) > 40;
    ini = null;
    const destino = (Math.abs(dx) >= MINIMO || rapido) && Math.abs(dx) > Math.abs(dy) ? destinoDeslizar(dx < 0 ? 1 : -1) : null;
    if (!destino) return repor();
    ecra.style.transition = 'none'; ecra.style.transform = ''; ecra.style.opacity = '';
    location.replace(destino);
    ecra.classList.remove('entra-dir', 'entra-esq'); void ecra.offsetWidth;
    ecra.classList.add(dx < 0 ? 'entra-dir' : 'entra-esq');
  };
  document.addEventListener('touchend', fim);
  document.addEventListener('touchcancel', () => { if (ini && horizontal) repor(); ini = null; });
  ecra.addEventListener('animationend', () => ecra.classList.remove('entra-dir', 'entra-esq'));
})();

/* ---------- ecrã: boas-vindas ---------- */
function ecraBoasVindas() {
  return `<div class="cartao">
    <p class="forte">Bem-vindo ao Caderno EF</p>
    <p class="peq">Para começar, importa o ficheiro de dados das turmas (<b>dados-turmas.json</b>). Os dados ficam guardados apenas neste dispositivo.</p>
    <label class="botao prim" style="display:inline-block;color:#fff;background:var(--verde)">Importar ficheiro de dados
      <input type="file" id="importar" accept=".json,application/json" hidden></label>
    <p class="peq" id="msg-importar"></p>
    <div id="restaurar-ultima"></div>
  </div>`;
}
function ligarImportacao() {
  const inp = $('#importar'); if (!inp) return;
  Copias.listar().then(lista => {
    const c = lista[0]; const el = $('#restaurar-ultima'); if (!c || !el) return;
    el.innerHTML = `<p class="peq">Há uma cópia automática neste aparelho, de ${esc(new Date(c.quando).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' }))}.</p><button id="rest-ultima">Restaurar essa cópia</button>`;
    $('#rest-ultima').onclick = async () => { D = normalizar(c.dados); await BD.escrever(D); location.hash = '#/'; encaminhar(); };
  }).catch(console.error);
  inp.addEventListener('change', async () => {
    const f = inp.files[0]; if (!f) return;
    try {
      const novo = JSON.parse(await f.text());
      if (!Array.isArray(novo.turmas)) throw new Error('Ficheiro sem turmas');
      D = normalizar(novo);
      preencherAulasPassadas();
      await BD.escrever(D);
      protegerArmazenamento();
      location.hash = '#/'; encaminhar();
    } catch (e) { $('#msg-importar').textContent = 'Não foi possível ler o ficheiro: ' + e.message; }
  });
}
function normalizar(x) {
  x.config = Object.assign({ afericao: '2026-10-01', ultimaCopia: null, presencaAuto: true, registoExcecao: true, deslizar: true }, x.config || {});
  x.meusVideos ||= []; x.meusDocs ||= [];
  // anos letivos: os dados antigos (sem ano) passam a ser do ano do ficheiro (2026/27); nada é apagado
  x.anos ||= {};
  const ano0 = idAno(x.anoLetivo) || ANO_INICIAL.id;
  for (const id of [ano0, ...x.turmas.map(t => t.ano).filter(Boolean), x.config.anoAtivo].filter(Boolean))
    if (!x.anos[id]) x.anos[id] = anoPadrao(id, x.config.afericao);
  if (!x.anos[x.config.anoAtivo]) x.config.anoAtivo = ano0;
  // correção única (v0.17.1): no 2026/27 as aulas do 9.º ano acabam a 4 de junho; saem as aulas seguintes sem registos
  if (!x.config.fim9corrigido) {
    x.config.fim9corrigido = true; x.mt ||= {};
    for (const t of x.turmas) {
      if ((t.ano || ano0) !== ANO_INICIAL.id || !/^\s*9/.test(t.nome)) continue;
      const sai = (t.aulas || []).filter(a => a.data > ANO_INICIAL.fim9 && !Object.values(t.presencas?.[a.data] || {}).some(r => r.e || r.oc || r.nota)).map(a => a.data);
      t.aulas = t.aulas.filter(a => !sai.includes(a.data));
      for (const d of sai) { delete t.presencas?.[d]; x.mt[`a|${t.id}|${d}`] = Date.now(); }
    }
  }
  /* correção única (v0.18.1): as grelhas Excel de algumas turmas tinham o Natal a começar a 16/12 e aulas em dias sem aulas
     (1 de janeiro, conselhos de turma de 27 a 29/01). Pelo calendário escolar 2026/27 o Natal começa a 21/12:
     entram as aulas do horário de 16 a 18/12 que faltam e saem as aulas sem registos em dias sem aulas. */
  if (!x.config.natal2026corrigido) {
    x.config.natal2026corrigido = true; x.mt ||= {};
    const semA = x.anos[ANO_INICIAL.id]?.semAulas || SEM_AULAS;
    const livre = d => semA.some(([i, f]) => d >= i && d <= f);
    for (const t of x.turmas) {
      if ((t.ano || ano0) !== ANO_INICIAL.id) continue;
      t.aulas ||= [];
      const sai = t.aulas.filter(a => livre(a.data) && !Object.values(t.presencas?.[a.data] || {}).some(r => r.e || r.oc || r.nota)).map(a => a.data);
      t.aulas = t.aulas.filter(a => !sai.includes(a.data));
      for (const d of sai) { delete t.presencas?.[d]; x.mt[`a|${t.id}|${d}`] = Date.now(); }
      const dias = new Set((t.horario || []).map(h => h.dia));
      for (const d of ['2026-12-16', '2026-12-17', '2026-12-18'])
        if (dias.has(data(d).getDay()) && !t.aulas.some(a => a.data === d) && !livre(d)) { t.aulas.push({ data: d, sem: 1 }); x.mt[`a|${t.id}|${d}`] = Date.now(); }
    }
  }
  for (const t of x.turmas) {
    t.ano ||= ano0; t.arquivada = !!t.arquivada;
    t.aval ||= {}; t.aval['1'] ||= {}; t.aval['2'] ||= {};
    for (const k of ['1', '2']) { const v = t.aval[k]; v.mod ||= {}; v.emp ||= {}; v.conh ||= {}; v.final ||= {}; }
    t.presencas ||= {}; t.fit ||= { 1: {}, 2: {} }; t.fit['1'] ||= {}; t.fit['2'] ||= {};
    aulasOrdenadas(t);
  }
  return x;
}

/* ---------- juntar dados de dois aparelhos ----------
   Cada registo (aula, presença, valor FIT, critério de matéria, empenho, conhecimentos, nível final) é comparado
   um a um. Fica a versão alterada mais recentemente; registos sem data de alteração ficam com a versão deste
   aparelho, e o que só existe na cópia é acrescentado. Aulas removidas num aparelho são removidas no outro. */
function planoDados(X) {
  const m = new Map();
  const pôr = (partes, v) => m.set(partes.join('|'), { partes, v });
  for (const t of X.turmas) {
    pôr(['t', t.id], { nome: t.nome, disciplina: t.disciplina, ano: t.ano, arquivada: !!t.arquivada });
    for (const a of t.alunos) pôr(['al', t.id, a.id], a);
    pôr(['h', t.id], t.horario || []);
    for (const a of t.aulas) { const { n, ...resto } = a; pôr(['a', t.id, a.data], resto); }
    for (const [dia, p] of Object.entries(t.presencas || {})) for (const [aid, r] of Object.entries(p)) pôr(['p', t.id, dia, aid], r);
    for (const [sem, s] of Object.entries(t.fit || {})) for (const [aid, reg] of Object.entries(s)) for (const [k, v] of Object.entries(reg)) if (v != null) pôr(['f', t.id, sem, aid, k], v);
    for (const [sem, av] of Object.entries(t.aval || {})) {
      for (const [mod, porAluno] of Object.entries(av.mod || {})) for (const [aid, arr] of Object.entries(porAluno)) (arr || []).forEach((v, i) => { if (v) pôr(['m', t.id, sem, mod, aid, i], v); });
      for (const k of ['emp', 'conh', 'final']) for (const [aid, v] of Object.entries(av[k] || {})) if (v != null) pôr(['v', t.id, sem, k, aid], v);
    }
  }
  return m;
}
function juntarDados(L, R) {
  L.mt ||= {}; R.mt ||= {};
  // turmas e alunos que só existem na cópia
  for (const tr of R.turmas) {
    const tl = L.turmas.find(t => t.id === tr.id);
    if (!tl) { L.turmas.push(Object.assign(structuredClone(tr), { aulas: [], presencas: {} })); continue; }
    for (const a of tr.alunos) if (!tl.alunos.some(x => x.id === a.id)) tl.alunos.push(structuredClone(a));
  }
  const pl = planoDados(L), pr = planoDados(R);
  const chaves = new Set([...pl.keys(), ...pr.keys(), ...Object.keys(R.mt).filter(k => pl.has(k))]);
  const final = new Map(); const c = { novos: 0, atualizados: 0, removidos: 0 };
  for (const k of chaves) {
    const lt = L.mt[k] || 0, rt = R.mt[k] || 0;
    const el = pl.get(k), er = pr.get(k);
    const ganha = rt > lt ? er : lt > rt ? el : (el || er);
    if (rt > lt) L.mt[k] = rt;
    if (ganha) final.set(k, ganha);
    if (!el && ganha) c.novos++;
    else if (el && !ganha) c.removidos++;
    else if (el && ganha && JSON.stringify(el.v) !== JSON.stringify(ganha.v)) c.atualizados++;
  }
  // reconstruir os dados deste aparelho a partir do resultado
  const porTurma = new Map(L.turmas.map(t => [t.id, t]));
  for (const t of L.turmas) {
    t.aulas = []; t.alunos = []; t.presencas = {}; t.fit = { 1: {}, 2: {} };
    for (const s of ['1', '2']) Object.assign(t.aval[s] ||= {}, { mod: {}, emp: {}, conh: {}, final: {} });
  }
  for (const { partes: [tipo, tid, ...p], v } of final.values()) {
    const t = porTurma.get(tid); if (!t) continue;
    if (tipo === 't') Object.assign(t, structuredClone(v));
    else if (tipo === 'a') t.aulas.push(structuredClone(v));
    else if (tipo === 'al') t.alunos.push(structuredClone(v));
    else if (tipo === 'h') t.horario = structuredClone(v);
    else if (tipo === 'p') (t.presencas[p[0]] ||= {})[p[1]] = structuredClone(v);
    else if (tipo === 'f') ((t.fit[p[0]] ||= {})[p[1]] ||= {})[p[2]] = v;
    else if (tipo === 'm') (((t.aval[p[0]] ||= { mod: {}, emp: {}, conh: {}, final: {} }).mod[p[1]] ||= {})[p[2]] ||= [])[+p[3]] = v;
    else if (tipo === 'v') ((t.aval[p[0]] ||= { mod: {}, emp: {}, conh: {}, final: {} })[p[1]] ||= {})[p[2]] = v;
  }
  for (const t of L.turmas) {
    const validas = new Set(t.aulas.filter(a => !a.faltaProf).map(a => a.data));
    for (const dia of Object.keys(t.presencas)) if (!validas.has(dia)) delete t.presencas[dia];
    aulasOrdenadas(t);
  }
  // anos letivos: fica o calendário alterado mais recentemente
  for (const [id, a] of Object.entries(R.anos || {})) if (!L.anos[id] || (a.alterado || 0) > (L.anos[id].alterado || 0)) L.anos[id] = structuredClone(a);
  // links de vídeos: junta os que só existem na cópia (menos os apagados neste aparelho)
  L.meusVideos ||= []; L.videosApagados ||= [];
  for (const id of R.videosApagados || []) if (!L.videosApagados.includes(id)) L.videosApagados.push(id);
  for (const v of R.meusVideos || []) if (!L.meusVideos.some(x => x.id === v.id)) { L.meusVideos.push(structuredClone(v)); c.novos++; }
  L.meusVideos = L.meusVideos.filter(v => !L.videosApagados.includes(v.id));
  // links de documentos: a mesma regra
  L.meusDocs ||= []; L.docsApagados ||= [];
  for (const id of R.docsApagados || []) if (!L.docsApagados.includes(id)) L.docsApagados.push(id);
  for (const d of R.meusDocs || []) if (!L.meusDocs.some(x => x.id === d.id)) { L.meusDocs.push(structuredClone(d)); c.novos++; }
  L.meusDocs = L.meusDocs.filter(d => !L.docsApagados.includes(d.id));
  if (R.config?.ultimaCopia && (!L.config.ultimaCopia || R.config.ultimaCopia > L.config.ultimaCopia)) L.config.ultimaCopia = R.config.ultimaCopia;
  return c;
}

/* ---------- ecrã: hoje ---------- */
function aulasDoDia(dia) {
  const lista = [];
  for (const t of turmasEmUso()) {
    const a = t.aulas.find(x => x.data === dia);
    if (a) lista.push({ t, a, slot: slotDe(t, dia) });
  }
  return lista.sort((x, y) => (x.slot?.inicio || '').localeCompare(y.slot?.inicio || ''));
}
function proximoDiaComAulas(dia) {
  for (let i = 1; i < 120; i++) { const d = somaDias(dia, i); if (aulasDoDia(d).length) return d; }
  return null;
}
/* Calendário da semana (segunda a sexta) no ecrã Hoje: a semana do dia escolhido (ao fim de semana, a seguinte).
   Tocar no dia mostra esse dia; tocar numa aula abre-a. Dias sem aulas mostram o motivo (feriado, interrupção).
   A grelha cabe sempre na largura do ecrã, por isso o gesto de deslizar entre menus continua a funcionar. */
function motivoSemAulas(dia) {
  const a = anoDaData(dia) || D.anos[D.config.anoAtivo];
  const p = (a?.semAulas || []).find(([i, f]) => dia >= i && dia <= f);
  if (p) return p[2] || 'Sem aulas';
  if (a && (dia < a.inicio || dia > a.fim)) return 'Fora do ano letivo';
  return '';
}
function calendarioSemana(dia) {
  const wd = data(dia).getDay();
  const seg = somaDias(dia, wd === 6 ? 2 : wd === 0 ? 1 : 1 - wd), sex = somaDias(seg, 4), hoje = hojeISO();
  const titulo = data(seg).getMonth() === data(sex).getMonth() ? `${data(seg).getDate()} a ${dataCurta(sex)}` : `${dataCurta(seg)} a ${dataCurta(sex)}`;
  let h = `<section class="semana cartao"><div class="linha sem-topo">
    <a class="botao" href="#/dia/${somaDias(seg, -7)}" aria-label="Semana anterior">‹</a>
    <div class="cresce forte">Semana de ${esc(titulo)}</div>
    <a class="botao" href="#/dia/${somaDias(seg, 7)}" aria-label="Semana seguinte">›</a></div><div class="sem-grelha">`;
  for (let i = 0; i < 5; i++) {
    const d = somaDias(seg, i), lista = aulasDoDia(d);
    const motivo = lista.length ? '' : motivoSemAulas(d);
    h += `<div class="sem-dia${d === hoje ? ' hoje' : ''}${d === dia ? ' escolhido' : ''}${motivo ? ' livre' : ''}">
      <a class="sem-cab" href="#/dia/${d}"><span>${DIAS[data(d).getDay()].slice(0, 3)}</span><b>${data(d).getDate()}</b></a>`;
    for (const { t, a, slot } of lista) {
      const n = aulaRegistada(t, a.data), tot = alunosAtivos(t).length;
      const est = a.faltaProf ? 'fp' : n ? (n >= tot ? 'ok' : 'parc') : (d < hoje ? 'falta' : '');
      h += `<a class="sem-aula ${est}" href="#/aula/${t.id}/${a.data}" title="${esc(`${t.nome} · ${t.disciplina}${slot?.sala ? ' · ' + slot.sala : ''}`)}">
        <span class="sem-hora">${esc(slot?.inicio || '')}</span><span class="sem-turma">${esc(t.nome)}</span>${sigla(t) !== 'EF' ? `<span class="sem-disc">${esc(sigla(t))}</span>` : ''}</a>`;
    }
    if (!lista.length) h += `<div class="sem-motivo">${esc(motivo || 'Sem aulas')}</div>`;
    h += '</div>';
  }
  return h + `</div><div class="sem-legenda peq"><i class="ok"></i>registada <i class="parc"></i>incompleta <i class="falta"></i>por registar <i class="fp"></i>falta do prof.</div></section>`;
}
function ecraHoje(ecra, dia) {
  definirTopo(dia === hojeISO() ? 'Hoje' : dataLonga(dia), false);
  const lista = aulasDoDia(dia);
  let h = `<div class="linha" style="margin-bottom:8px">
    <a class="botao" href="#/dia/${somaDias(dia, -1)}">‹</a>
    <input type="date" id="escolher-dia" value="${dia}" class="cresce">
    <a class="botao" href="#/dia/${somaDias(dia, 1)}">›</a></div>`;
  h += `<h2 class="dia-titulo">${esc(dataLonga(dia))}</h2>`;
  const dias = D.config.ultimaCopia ? Math.floor((Date.now() - new Date(D.config.ultimaCopia)) / 864e5) : null;
  if (dias == null || dias >= 7) h += `<a class="cartao" href="#/definicoes"><span class="etiqueta aviso">Cópia de segurança</span> <span class="peq">${dias == null ? 'Ainda não fizeste nenhuma cópia.' : `Última cópia há ${dias} dias.`} Toca para exportar.</span></a>`;
  if (!lista.length) {
    const prox = proximoDiaComAulas(dia);
    h += `<div class="vazio">Sem aulas neste dia.${prox ? `<br><br><a class="botao" href="#/dia/${prox}">Próximas aulas: ${esc(dataLonga(prox))}</a>` : ''}</div>`;
  }
  for (const { t, a, slot } of lista) {
    const n = aulaRegistada(t, a.data), tot = alunosAtivos(t).length;
    h += `<a class="cartao" href="#/aula/${t.id}/${a.data}"><div class="linha">
      <div class="hora">${esc(slot?.inicio || '')}</div>
      <div class="cresce"><div class="forte">${esc(t.nome)} · ${esc(t.disciplina)}</div>
      <div class="peq">${a.faltaProf ? 'Falta do professor' : `Aula ${a.n}`} · ${esc(slot?.sala || '')} · ${esc(a.sumario || 'sem sumário')}${a.progressao ? ' — ' + esc(a.progressao) : ''}</div></div>
      ${a.faltaProf ? '<span class="etiqueta mau">falta do prof.</span>' : n ? (n >= tot ? '<span class="etiqueta bom">registada</span>' : `<span class="etiqueta aviso">${n}/${tot}</span>`) : '<span class="etiqueta">por registar</span>'}
    </div></a>`;
  }
  h += calendarioSemana(dia);
  ecra.innerHTML = h;
  $('#escolher-dia').addEventListener('change', e => { if (e.target.value) location.hash = '#/dia/' + e.target.value; });
}

/* ---------- ecrã: turmas ---------- */
function cartaoTurma(t) {
  const al = alunosAtivos(t);
  let P = 0, T = 0;
  for (const a of al) { const s = estatAluno(t, a.id); P += s.P + s.D; T += s.total; }
  const dadas = t.aulas.filter(a => a.data <= hojeISO() && !a.faltaProf).length;
  return `<a class="cartao" href="#/turma/${t.id}"><div class="linha"><div class="cresce">
    <div class="forte">${esc(t.nome)}${t.arquivada ? ' <span class="etiqueta">arquivada</span>' : ''}</div><div class="peq">${esc(t.disciplina)} · ${al.length} alunos · ${dadas}/${t.aulas.length} aulas</div></div>
    <div style="text-align:right"><div class="num-grande">${pct(T ? P / T : null)}</div><div class="peq">presença</div></div></div>
    <div class="barra"><i style="width:${t.aulas.length ? Math.round(dadas / t.aulas.length * 100) : 0}%"></i></div></a>`;
}
function seletorAno(id) {
  return `<div class="linha" style="margin-bottom:8px"><label for="${id}" style="margin:0">Ano letivo</label>
    <select id="${id}" class="cresce">${listaAnos().map(a => `<option ${a === D.config.anoAtivo ? 'selected' : ''}>${a}</option>`).join('')}</select>
    <a class="botao" href="#/anos">Gerir anos</a></div>`;
}
function ligarSeletorAno(id, depois) {
  $('#' + id).onchange = e => { D.config.anoAtivo = e.target.value; guardar(); depois(); };
}
function ecraTurmas(ecra) {
  definirTopo('Turmas', false);
  const ano = D.config.anoAtivo;
  const ativas = turmasDoAno(ano), arq = turmasDoAno(ano, true);
  let h = seletorAno('ano-turmas') + '<div class="grelha-turmas">' + ativas.map(cartaoTurma).join('') + '</div>';
  if (!ativas.length) h += `<div class="vazio">Ainda não há turmas em ${esc(ano)}.</div>`;
  h += `<div class="botoes"><button class="prim" id="nova-turma">Nova turma</button></div>`;
  if (arq.length) h += `<details class="arquivadas"><summary>Turmas arquivadas de ${esc(ano)} (${arq.length})</summary>
    <p class="peq">Os registos ficam guardados. Abre uma turma para a consultar, exportar ou repor.</p>
    <div class="grelha-turmas">${arq.map(cartaoTurma).join('')}</div></details>`;
  ecra.innerHTML = h;
  ligarSeletorAno('ano-turmas', () => ecraTurmas(ecra));
  $('#nova-turma').onclick = () => novaTurma(ano);
}

/* ---------- nova turma ---------- */
const DISCIPLINAS = ['Educação Física', 'Oficina', 'Cidadania e Desenvolvimento'];
function gerarAulas(t, desde, ate) {
  const ano = anoDe(t), dias = new Set((t.horario || []).map(h => h.dia)), existentes = new Set(t.aulas.map(a => a.data)), novas = [];
  for (let d = desde; d && ate && d <= ate; d = somaDias(d, 1))
    if (dias.has(data(d).getDay()) && !existentes.has(d) && !semAulasEm(d, ano)) novas.push(d);
  return novas;
}
// Lista colada (do Excel ou do Inovar): n.º; nome; sexo; data de nascimento; n.º de processo. Separadores: tab, ; ou |.
function lerListaAlunos(txt) {
  const out = [], erros = [];
  txt.split(/\r?\n/).map(l => l.trim()).filter(Boolean).forEach((l, i) => {
    const c = l.split(/\t|;|\|/).map(x => x.trim());
    let n = parseInt(c[0], 10), resto = c.slice(1);
    if (!(n > 0)) { n = out.length + 1; resto = c; } // sem número: numera pela ordem
    const nome = (resto[0] || '').replace(/\s+/g, ' ');
    if (!nome || /^nome$/i.test(nome)) { if (i) erros.push(i + 1); return; }
    const sexo = resto.slice(1).find(x => /^(m|f|masc|fem)/i.test(x) && x.length <= 9);
    const nasc = resto.slice(1).map(x => x.match(/^(\d{4})-(\d{2})-(\d{2})$/) ? x : (x.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/) ? x.replace(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/, (_, d, m, a) => `${a}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`) : null)).find(Boolean);
    const proc = resto.slice(1).find(x => /^\d{3,}$/.test(x));
    out.push({ n, nome, sexo: sexo && /^f/i.test(sexo) ? 'F' : 'M', nascimento: nasc || null, processo: proc || null });
  });
  return { alunos: out, erros };
}
function novaTurma(anoInicial) {
  const ano = D.anos[anoInicial] || anoDe(null);
  const hoje = hojeISO();
  const origens = D.turmas.slice().sort((a, b) => b.ano.localeCompare(a.ano) || a.nome.localeCompare(b.nome));
  const f = abrirFolha(`<div class="forte">Nova turma</div>
    <div class="linha"><div class="cresce"><label for="nt-ano">Ano letivo</label><select id="nt-ano">${listaAnos().map(a => `<option ${a === ano.id ? 'selected' : ''}>${a}</option>`).join('')}</select></div>
      <div class="cresce"><label for="nt-nome">Turma</label><input id="nt-nome" placeholder="ex.: 8.º E" autocomplete="off"></div></div>
    <label for="nt-disc">Disciplina</label><select id="nt-disc">${DISCIPLINAS.map(d => `<option>${d}</option>`).join('')}<option value="">Outra…</option></select>
    <input id="nt-outra" placeholder="Nome da disciplina" hidden>
    <label>Horário semanal</label><div id="nt-slots">${linhaSlot({ dia: 1 })}</div>
    <template id="nt-slot-novo">${linhaSlot({ dia: 1 })}</template><div class="botoes"><button id="nt-add-slot">Acrescentar tempo</button></div>
    <div class="linha"><div class="cresce"><label for="nt-de">Aulas a partir de</label><input type="date" id="nt-de"></div>
      <div class="cresce"><label for="nt-ate">até</label><input type="date" id="nt-ate"></div></div>
    <p class="peq">As aulas são criadas nos dias do horário, sem os dias sem aulas do calendário do ano letivo.</p>
    <label for="nt-alunos">Alunos</label><select id="nt-alunos"><option value="">Sem alunos por agora</option><option value="colar">Colar uma lista</option>
      <optgroup label="Copiar os alunos de">${origens.map(t => `<option value="${t.id}">${esc(t.ano)} · ${esc(t.nome)} · ${esc(sigla(t))}${t.arquivada ? ' (arquivada)' : ''}</option>`).join('')}</optgroup></select>
    <textarea id="nt-lista" rows="6" hidden placeholder="Um aluno por linha: n.º; nome; sexo; data de nascimento; n.º de processo&#10;1; Ana Maria Silva; F; 12/03/2013; 15330&#10;(pode colar diretamente as colunas do Excel)"></textarea>
    <p class="peq" id="nt-prev"></p>
    <p class="peq" id="nt-msg"></p>
    <div class="botoes"><button id="cancelar">Cancelar</button><button class="prim" id="ok">Criar turma</button></div>`);
  const datas = () => {
    const a = D.anos[$('#nt-ano', f).value];
    $('#nt-de', f).value = hoje > a.inicio && hoje <= a.fim ? hoje : a.inicio;
    $('#nt-ate', f).value = (/^\s*9/.test($('#nt-nome', f).value) && a.fim9) || a.fim;
  };
  datas();
  $('#nt-ano', f).onchange = datas; $('#nt-nome', f).onchange = datas;
  $('#nt-disc', f).onchange = e => { $('#nt-outra', f).hidden = !!e.target.value; };
  $('#nt-add-slot', f).onclick = () => $('#nt-slots', f).insertAdjacentHTML('beforeend', $('#nt-slot-novo', f).innerHTML);
  $('#nt-slots', f).onclick = e => { if (e.target.matches('.icone-x')) e.target.closest('.slot').remove(); };
  const previa = () => {
    const v = $('#nt-alunos', f).value; $('#nt-lista', f).hidden = v !== 'colar';
    if (v === 'colar') { const r = lerListaAlunos($('#nt-lista', f).value); $('#nt-prev', f).textContent = `${r.alunos.length} alunos reconhecidos${r.erros.length ? `; linhas ignoradas: ${r.erros.join(', ')}` : ''}.`; }
    else if (v) { const t = turma(v); $('#nt-prev', f).textContent = `Copia ${alunosAtivos(t).length} alunos (número, nome, sexo, nascimento, NEE e contactos). Os registos da turma antiga não são copiados.`; }
    else $('#nt-prev', f).textContent = 'Podes acrescentar alunos depois, em Alunos.';
  };
  previa(); $('#nt-alunos', f).onchange = previa; $('#nt-lista', f).oninput = previa;
  $('#cancelar', f).onclick = fecharFolha;
  $('#ok', f).onclick = () => {
    const msg = x => { $('#nt-msg', f).textContent = x; };
    const anoId = $('#nt-ano', f).value, nome = $('#nt-nome', f).value.trim().replace(/\s+/g, ' ');
    const disciplina = $('#nt-disc', f).value || $('#nt-outra', f).value.trim();
    const horario = lerSlots($('#nt-slots', f));
    if (!nome) return msg('Falta o nome da turma.');
    if (!disciplina) return msg('Falta a disciplina.');
    if (horario.some(h => !h.inicio || !h.fim)) return msg('Preenche a hora de início e de fim de cada tempo (ou retira-o).');
    if (turmasDoAno(anoId).some(t => t.nome === nome && t.disciplina === disciplina)) return msg(`Já existe ${nome} · ${disciplina} em ${anoId}.`);
    const de = $('#nt-de', f).value, ate = $('#nt-ate', f).value;
    if (horario.length && (!de || !ate || ate < de)) return msg('Escolhe as datas da primeira e da última aula.');
    const id = novoId('t');
    let base = [];
    const origem = $('#nt-alunos', f).value;
    if (origem === 'colar') base = lerListaAlunos($('#nt-lista', f).value).alunos;
    else if (origem) base = alunosAtivos(turma(origem)).map(({ id, ativo, ...resto }) => structuredClone(resto));
    if (new Set(base.map(a => a.n)).size !== base.length) return msg('Há números de aluno repetidos na lista.');
    const sufixo = Date.now().toString(36);
    const t = { id, nome, disciplina, ano: anoId, arquivada: false, horario, aulas: [], presencas: {}, fit: { 1: {}, 2: {} }, aval: {},
      alunos: base.map(a => ({ nee: false, ee: null, contacto: null, email: null, processo: null, ...a, id: `${id}-${a.n}-${sufixo}`, ativo: true })) };
    t.aulas = horario.length ? gerarAulas(t, de, ate).map(d => ({ data: d, sem: semestreDe(d, t) })) : [];
    normalizar({ config: D.config, anos: D.anos, turmas: [t] });
    D.turmas.push(t);
    marca('t', id); marca('h', id);
    for (const a of t.alunos) marca('al', id, a.id);
    for (const a of t.aulas) marca('a', id, a.data);
    if (D.config.anoAtivo !== anoId) D.config.anoAtivo = anoId;
    guardar(); fecharFolha();
    location.hash = `#/turma/${id}/alunos`;
  };
}

/* ---------- gerir turma: nome, disciplina, arquivar e repor ---------- */
function gerirTurma(t) {
  const f = abrirFolha(`<div class="forte">Turma ${esc(t.nome)} · ${esc(t.disciplina)} · ${esc(t.ano)}</div>
    <label for="gt-nome">Turma</label><input id="gt-nome" value="${esc(t.nome)}" autocomplete="off">
    <label for="gt-disc">Disciplina</label><input id="gt-disc" value="${esc(t.disciplina)}" list="gt-discs"><datalist id="gt-discs">${DISCIPLINAS.map(d => `<option>${d}</option>`).join('')}</datalist>
    <p class="peq" id="gt-msg"></p>
    <div class="botoes"><button id="cancelar">Cancelar</button><button class="prim" id="ok">Guardar</button></div>
    <hr>
    ${t.arquivada
      ? `<p class="peq">Esta turma está arquivada. Repor volta a mostrá-la em Hoje e na lista de turmas de ${esc(t.ano)}.</p><div class="botoes"><button class="prim" id="gt-arq">Repor turma</button></div>`
      : `<p class="peq">Arquivar tira a turma de Hoje e da lista de turmas. Não se apaga nada: presenças, FITescola e avaliação ficam guardados e entram nas cópias. Podes consultar, exportar para Excel e repor quando quiseres.</p><div class="botoes"><button id="gt-arq">Arquivar turma</button></div>`}`);
  $('#cancelar', f).onclick = fecharFolha;
  $('#ok', f).onclick = () => {
    const nome = $('#gt-nome', f).value.trim().replace(/\s+/g, ' '), disc = $('#gt-disc', f).value.trim();
    if (!nome || !disc) { $('#gt-msg', f).textContent = 'Preenche a turma e a disciplina.'; return; }
    t.nome = nome; t.disciplina = disc; marca('t', t.id); guardar(); fecharFolha(); encaminhar();
  };
  $('#gt-arq', f).onclick = () => {
    t.arquivada = !t.arquivada; t.arquivadaEm = t.arquivada ? hojeISO() : undefined;
    marca('t', t.id); guardar(); fecharFolha(); encaminhar();
  };
}

/* ---------- anos letivos ---------- */
const dataPTc = isoStr => isoStr ? isoStr.split('-').reverse().join('/') : '';
const textoSemAulas = lista => (lista || []).map(([i, f, m]) => `${dataPTc(i)}${f && f !== i ? ' a ' + dataPTc(f) : ''}${m ? ' · ' + m : ''}`).join('\n');
function lerSemAulas(txt) {
  const out = [], erros = [];
  const RE = /(\d{4})-(\d{1,2})-(\d{1,2})|(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})/g;
  txt.split(/\r?\n/).map(l => l.trim()).filter(Boolean).forEach((l, i) => {
    const ds = [...l.matchAll(RE)].map(m => m[1] ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : `${m[6]}-${m[5].padStart(2, '0')}-${m[4].padStart(2, '0')}`);
    if (!ds.length || ds.some(d => isNaN(data(d)))) { erros.push(i + 1); return; }
    const motivo = l.replace(RE, '').replace(/^[\s\-–·a]*(?=\S)/, '').replace(/^a\s+/, '').replace(/^[\s\-–·:]+/, '').trim();
    const [a, b] = [ds[0], ds[1] || ds[0]].sort();
    out.push([a, b, motivo]);
  });
  return { lista: out.sort((x, y) => x[0].localeCompare(y[0])), erros };
}
function ecraAnos(ecra) {
  definirTopo('Anos letivos', true);
  let h = `<p class="peq">Cada turma pertence a um ano letivo. O calendário de cada ano (início, semestres, fim e dias sem aulas) serve para criar as aulas das turmas novas e das mudanças de horário. O ano escolhido é o que aparece em Turmas; o ecrã Hoje mostra sempre as aulas do dia.</p>`;
  for (const id of listaAnos().reverse()) {
    const a = D.anos[id], at = turmasDoAno(id), ar = turmasDoAno(id, true);
    h += `<div class="cartao"><div class="linha"><div class="cresce"><div class="forte">${esc(id)}${id === D.config.anoAtivo ? ' <span class="etiqueta bom">escolhido</span>' : ''}${a.previsto ? ' <span class="etiqueta aviso">calendário por confirmar</span>' : ''}</div>
      <div class="peq">${dataPTc(a.inicio)} a ${dataPTc(a.fim)}${a.fim9 ? ` (9.º ano: ${dataPTc(a.fim9)})` : ''} · 2.º semestre a ${dataPTc(a.inicioSem2)} · ${(a.semAulas || []).length} períodos sem aulas</div>
      <div class="peq">${at.length === 1 ? '1 turma em uso' : `${at.length} turmas em uso`}${ar.length ? `, ${ar.length === 1 ? '1 arquivada' : ar.length + ' arquivadas'}` : ''}</div></div></div>
      <div class="botoes">${id !== D.config.anoAtivo ? `<button data-usar="${id}">Escolher</button>` : ''}<button data-editar="${id}">Calendário</button>
      ${at.length ? `<button data-arquivar="${id}">${at.length === 1 ? 'Arquivar a turma' : `Arquivar as ${at.length} turmas`}</button>` : ''}${ar.length ? `<button data-repor="${id}">${ar.length === 1 ? 'Repor a arquivada' : `Repor as ${ar.length} arquivadas`}</button>` : ''}</div></div>`;
  }
  h += `<div class="botoes"><button class="prim" id="novo-ano">Novo ano letivo (${esc(nomeAnoSeguinte(listaAnos().slice(-1)[0]))})</button></div><p class="peq" id="anos-msg"></p>`;
  ecra.innerHTML = `<div id="anos">${h}</div>`;
  $('#novo-ano').onclick = () => editarAno(anoSugerido(nomeAnoSeguinte(listaAnos().slice(-1)[0])), true);
  $('#anos').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.usar) { D.config.anoAtivo = b.dataset.usar; guardar(); ecraAnos(ecra); }
    if (b.dataset.editar) editarAno(D.anos[b.dataset.editar], false);
    const arq = b.dataset.arquivar, rep = b.dataset.repor;
    if (arq || rep) {
      const lista = turmasDoAno(arq || rep, !arq);
      confirmar(arq ? `Arquivar ${lista.length === 1 ? 'a turma' : `as ${lista.length} turmas`} de ${arq}? Não se apaga nada: ficam em Turmas › Arquivadas, para consultar, exportar ou repor.` : `Repor ${lista.length === 1 ? 'a turma arquivada' : `as ${lista.length} turmas arquivadas`} de ${rep}?`, () => {
        for (const t of lista) { t.arquivada = !!arq; t.arquivadaEm = arq ? hojeISO() : undefined; marca('t', t.id); }
        guardar(); ecraAnos(ecra);
      });
    }
  };
}
function editarAno(a, novo) {
  const f = abrirFolha(`<div class="forte">${novo ? 'Novo ano letivo' : 'Calendário de ' + esc(a.id)}</div>
    ${novo ? `<label for="an-id">Ano letivo</label><input id="an-id" value="${esc(a.id)}" placeholder="2027/28">
      <p class="peq">As datas e as interrupções vêm preenchidas com uma estimativa (feriados nacionais certos; interrupções marcadas "previsto"). Confirma-as no despacho do calendário escolar e no calendário do agrupamento.</p>` : ''}
    <div class="linha"><div class="cresce"><label for="an-ini">Início das aulas</label><input type="date" id="an-ini" value="${esc(a.inicio || '')}"></div>
      <div class="cresce"><label for="an-s2">Início do 2.º semestre</label><input type="date" id="an-s2" value="${esc(a.inicioSem2 || '')}"></div></div>
    <div class="linha"><div class="cresce"><label for="an-fim">Fim das aulas</label><input type="date" id="an-fim" value="${esc(a.fim || '')}"></div>
      <div class="cresce"><label for="an-fim9">Fim do 9.º ano</label><input type="date" id="an-fim9" value="${esc(a.fim9 || '')}"></div></div>
    <label for="an-afe">Data de aferição da idade (FITescola)</label><input type="date" id="an-afe" value="${esc(a.afericao || '')}">
    <label for="an-sem">Dias sem aulas (um por linha: data ou "data a data", e o motivo)</label>
    <textarea id="an-sem" rows="10">${esc(textoSemAulas(a.semAulas))}</textarea>
    <label style="display:flex;gap:10px;align-items:center;color:var(--texto)"><input type="checkbox" id="an-conf" style="width:auto" ${a.previsto ? '' : 'checked'}> Calendário confirmado</label>
    ${novo ? '' : '<p class="peq">Ao guardar, as aulas futuras das turmas deste ano acompanham as mudanças nos dias sem aulas: saem as que calham em dias novos sem aulas (se não tiverem registos) e entram as dos dias que deixaram de o ser.</p>'}
    <p class="peq" id="an-msg"></p>
    <div class="botoes"><button id="cancelar">Cancelar</button><button class="prim" id="ok">Guardar</button></div>`);
  $('#cancelar', f).onclick = fecharFolha;
  $('#ok', f).onclick = () => {
    const msg = x => { $('#an-msg', f).textContent = x; };
    const id = novo ? idAno($('#an-id', f).value) : a.id;
    if (!id) return msg('Escreve o ano letivo como 2027/28.');
    if (novo && D.anos[id]) return msg(`O ano ${id} já existe.`);
    const v = { inicio: $('#an-ini', f).value, inicioSem2: $('#an-s2', f).value, fim: $('#an-fim', f).value, fim9: $('#an-fim9', f).value || null, afericao: $('#an-afe', f).value };
    if (!v.inicio || !v.inicioSem2 || !v.fim || !v.afericao) return msg('Preenche as datas de início, 2.º semestre, fim e aferição.');
    if (!(v.inicio < v.inicioSem2 && v.inicioSem2 < v.fim)) return msg('As datas têm de seguir a ordem: início, 2.º semestre, fim.');
    const sem = lerSemAulas($('#an-sem', f).value);
    if (sem.erros.length) return msg(`Não percebi as linhas ${sem.erros.join(', ')} dos dias sem aulas. Usa por exemplo 21/12/2027 a 31/12/2027 · Natal.`);
    const depois = { ...a, ...v, id, semAulas: sem.lista, previsto: !$('#an-conf', f).checked, alterado: Date.now() };
    const aplicar = mudancas => {
      D.anos[id] = depois;
      for (const { t, sai, entra } of mudancas || []) {
        t.aulas = t.aulas.filter(x => !sai.includes(x.data));
        for (const d of sai) { delete t.presencas[d]; marca('a', t.id, d); }
        for (const d of entra) { t.aulas.push({ data: d, sem: semestreDe(d, t) }); marca('a', t.id, d); }
        aulasOrdenadas(t);
      }
      if (novo) D.config.anoAtivo = id;
      guardar(); fecharFolha(); encaminhar();
    };
    if (novo) return aplicar();
    // turmas em uso: acompanhar as mudanças nos dias sem aulas, só daqui para a frente
    const amanha = somaDias(hojeISO(), 1), mud = [];
    for (const t of turmasDoAno(id)) {
      const dias = new Set((t.horario || []).map(h => h.dia)), ult = t.aulas.length ? t.aulas[t.aulas.length - 1].data : fimDaTurma(t);
      const sai = t.aulas.filter(x => x.data >= amanha && semAulasEm(x.data, depois) && !semAulasEm(x.data, a) && !(aulaRegistada(t, x.data) && !x.faltaProf)).map(x => x.data);
      const tem = new Set(t.aulas.map(x => x.data)), entra = [];
      for (let d = amanha > depois.inicio ? amanha : depois.inicio; d <= ult; d = somaDias(d, 1))
        if (dias.has(data(d).getDay()) && !tem.has(d) && semAulasEm(d, a) && !semAulasEm(d, depois)) entra.push(d);
      if (sai.length || entra.length) mud.push({ t, sai, entra });
    }
    if (!mud.length) return aplicar();
    const n = k => mud.reduce((s, m) => s + m[k].length, 0);
    confirmar(`Nas turmas de ${id}: ${n('sai')} aulas futuras saem e ${n('entra')} entram, por causa dos dias sem aulas. Continuar?`, () => aplicar(mud));
  };
}

/* ---------- ecrã: turma ---------- */
function ecraTurma(ecra, tid, sep) {
  const t = turma(tid); if (!t) { location.hash = '#/turmas'; return; }
  definirTopo(`${t.nome} · ${t.disciplina}`, true);
  const ehEF = t.disciplina === 'Educação Física';
  let h = `<div class="separadores">
    <a href="#/turma/${t.id}/aulas" class="${sep === 'aulas' ? 'ativo' : ''}">Aulas</a>
    <a href="#/turma/${t.id}/alunos" class="${sep === 'alunos' ? 'ativo' : ''}">Alunos</a>
    <a href="#/turma/${t.id}/horario" class="${sep === 'horario' ? 'ativo' : ''}">Horário</a>
    ${ehEF ? `<a href="#/fit/${t.id}/1">FITescola</a><a href="#/aval/${t.id}">Avaliação</a>` : ''}</div>`;
  if (t.arquivada) h += `<div class="cartao aviso-arq"><span class="etiqueta">arquivada</span> <span class="peq">Turma de ${esc(t.ano)} arquivada${t.arquivadaEm ? ' a ' + esc(dataCurta(t.arquivadaEm)) : ''}. Os registos estão todos aqui para consultar e exportar.</span>
    <div class="botoes"><button class="prim" id="repor-turma">Repor turma</button></div></div>`;
  else if (t.ano !== anoDaData(hojeISO())?.id) h += `<p class="peq">Turma do ano letivo ${esc(t.ano)}.</p>`;
  if (sep === 'alunos') {
    h += '<div class="cartao">';
    for (const a of alunosAtivos(t)) {
      const s = estatAluno(t, a.id);
      h += `<div class="aluno"><span class="num">${a.n}</span><div class="nome"><a href="#/aluno/${a.id}">${esc(nomeCurto(a.nome))}</a>
        ${a.nee ? '<small>NEE</small>' : ''}</div>
        <span class="peq">${s.F ? `<span class="etiqueta mau">${s.F} F</span> ` : ''}${s.FJ ? `<span class="etiqueta aviso">${s.FJ} FJ</span> ` : ''}${s.oc ? `<span class="etiqueta aviso">⚑ ${s.oc}</span> ` : ''}</span>
        <span class="forte" style="width:44px;text-align:right">${pct(s.taxa)}</span></div>`;
    }
    h += '</div><div class="botoes"><button class="prim" id="novo-aluno">Acrescentar aluno</button></div>';
    const saiu = t.alunos.filter(a => a.ativo === false).sort((a, b) => a.n - b.n);
    if (saiu.length) h += `<h2>Saíram da turma</h2><div class="cartao">${saiu.map(a => `<div class="aluno"><span class="num">${a.n}</span><div class="nome"><a href="#/aluno/${a.id}">${esc(nomeCurto(a.nome))}</a></div>
      <button data-reativar="${a.id}">Voltou à turma</button></div>`).join('')}</div>`;
  } else if (sep === 'horario') {
    h += formHorario(t);
  } else {
    const hoje = hojeISO();
    for (const sem of [1, 2]) {
      const lista = t.aulas.filter(a => a.sem === sem);
      h += `<h2>${sem}.º semestre · ${lista.length} aulas</h2><div class="cartao">`;
      for (const a of lista) {
        const n = aulaRegistada(t, a.data);
        h += `<a class="aluno" href="#/aula/${t.id}/${a.data}" style="color:inherit;text-decoration:none">
          <span class="num">${numAula(a)}</span><div class="nome"><span class="${a.data === hoje ? 'forte' : ''}">${esc(dataCurta(a.data))}</span>
          <span class="peq"> · ${esc(a.sumario || '—')}</span></div>
          ${a.faltaProf ? '<span class="etiqueta mau">falta do prof.</span>' : n ? '<span class="etiqueta bom">✓</span>' : a.data < hoje ? '<span class="etiqueta aviso">por registar</span>' : ''}</a>`;
      }
      h += '</div>';
    }
    h += `<div class="cartao"><label for="nova-aula">Acrescentar uma aula fora do calendário</label>
      <div class="linha"><input type="date" id="nova-aula" class="cresce"><button class="prim" id="add-aula">Acrescentar</button></div></div>`;
  }
  h += `<div class="botoes"><button id="exp-xlsx">Exportar turma para Excel</button><button id="gerir-turma">${t.arquivada ? 'Gerir turma' : 'Gerir turma (nome, arquivar)'}</button></div><p class="peq" id="msg-exp"></p>`;
  ecra.innerHTML = h;
  $('#gerir-turma').onclick = () => gerirTurma(t);
  $('#repor-turma')?.addEventListener('click', () => { t.arquivada = false; t.arquivadaEm = undefined; marca('t', t.id); guardar(); ecraTurma(ecra, tid, sep); });
  if (sep === 'horario') ligarHorario(t);
  $('#novo-aluno')?.addEventListener('click', () => editarAluno(t, null));
  ecra.querySelectorAll('[data-reativar]').forEach(b => b.onclick = () => {
    const a = t.alunos.find(x => x.id === b.dataset.reativar); a.ativo = true; marca('al', t.id, a.id); guardar(); ecraTurma(ecra, tid, sep);
  });
  $('#exp-xlsx').onclick = async () => { $('#msg-exp').textContent = 'A preparar o ficheiro…'; try { await exportarExcel(t); $('#msg-exp').textContent = 'Ficheiro exportado.'; } catch (e) { $('#msg-exp').textContent = 'Erro: ' + e.message; } };
  $('#add-aula')?.addEventListener('click', () => {
    const v = $('#nova-aula').value; if (!v) return;
    if (!t.aulas.some(a => a.data === v)) { t.aulas.push({ data: v, sem: semestreDe(v, t) }); marca('a', t.id, v); aulasOrdenadas(t); guardar(); }
    location.hash = `#/aula/${t.id}/${v}`;
  });
}

/* ---------- ecrã: aula (registo) ---------- */
function ecraAula(ecra, tid, dia) {
  const t = turma(tid); if (!t) { location.hash = '#/'; return; }
  const a = t.aulas.find(x => x.data === dia);
  if (!a) { ecra.innerHTML = '<div class="vazio">Esta aula não existe no calendário da turma.</div>'; return; }
  const slot = slotDe(t, dia);
  definirTopo(`${t.nome} · ${a.faltaProf ? 'falta do professor' : 'aula ' + a.n}`, true);
  const mods = Object.keys(D.modalidades || {});
  const progs = a.sumario ? (D.modalidades[a.sumario] || []) : [];
  let h = `<div class="cartao"><div class="forte">${esc(t.nome)} · ${esc(t.disciplina)}</div>
    <div class="peq">${esc(dataLonga(dia))}${slot ? ` · ${slot.inicio}–${slot.fim} · ${esc(slot.sala)}` : ''} · ${a.sem}.º semestre · ${a.faltaProf ? 'falta do professor (não conta como aula dada)' : 'aula n.º ' + a.n}</div>
    ${a.auto ? '<p><span class="etiqueta aviso">Presenças preenchidas automaticamente (todos presentes)</span></p>' : ''}
    <label for="sumario">Sumário</label>
    <select id="sumario"><option value="">—</option>${[...new Set([...mods, a.sumario].filter(Boolean))].map(m => `<option ${m === a.sumario ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>
    ${progs.length || a.progressao ? `<label for="progressao">Progressão</label><select id="progressao"><option value="">—</option>${[...new Set([...progs, a.progressao].filter(Boolean))].map(p => `<option ${p === a.progressao ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select>` : ''}
    <label for="obs-aula">Observações da aula</label><textarea id="obs-aula" rows="2">${esc(a.obs || '')}</textarea></div>`;
  if (a.faltaProf) {
    h += `<div class="cartao"><span class="etiqueta mau">Falta do professor</span><p class="peq">Esta aula não conta como dada nem para a assiduidade dos alunos.</p>
      <button id="falta-prof">Anular falta do professor</button></div>
      <div class="botoes"><button class="perigo" id="remover-aula">Remover esta aula do calendário</button></div>`;
  } else {
    h += `<div class="botoes"><button class="prim" id="todos-p">${D.config.registoExcecao ? 'Guardar: todos presentes' : 'Marcar restantes como presentes'}</button><button id="falta-prof">Falta do professor</button></div>
    <div id="aviso-excecao"></div>
    <div class="peq" id="contagem" style="margin:0 4px 6px"></div><div class="cartao ${D.config.registoExcecao ? 'lista-aula' : ''}" id="lista"></div>
    <div class="botoes"><button class="perigo" id="remover-aula">Remover esta aula do calendário</button></div>`;
  }
  ecra.innerHTML = h;
  const mudarFP = () => {
    a.faltaProf = !a.faltaProf || undefined; delete a.auto;
    if (a.faltaProf) delete t.presencas[dia];
    marca('a', t.id, dia); aulasOrdenadas(t); guardar(); ecraAula(ecra, tid, dia);
  };
  $('#falta-prof').onclick = () => {
    if (!a.faltaProf && aulaRegistada(t, dia)) confirmar('Marcar falta do professor? As presenças já registadas nesta aula são apagadas.', mudarFP);
    else mudarFP();
  };
  $('#sumario').addEventListener('change', e => { a.sumario = e.target.value || undefined; a.progressao = undefined; marca('a', t.id, dia); guardar(); ecraAula(ecra, tid, dia); });
  $('#progressao')?.addEventListener('change', e => { a.progressao = e.target.value || undefined; marca('a', t.id, dia); guardar(); });
  $('#obs-aula').addEventListener('input', e => { a.obs = e.target.value || undefined; marca('a', t.id, dia); guardar(); });
  $('#remover-aula').addEventListener('click', () => confirmar(`Remover a aula de ${dataLonga(dia)}? Os registos desta aula também são apagados.`, () => {
    t.aulas = t.aulas.filter(x => x.data !== dia); delete t.presencas[dia]; marca('a', t.id, dia); aulasOrdenadas(t); guardar();
    location.hash = `#/turma/${t.id}`;
  }));
  if (a.faltaProf) return;

  // Registo por exceção: quem não tem registo conta como presente; só se marca F, FJ ou D.
  const excecao = !!D.config.registoExcecao;
  const botoesEstado = excecao ? ['F', 'FJ', 'D'] : ESTADOS;
  const porRegistar = () => alunosAtivos(t).filter(al => !registo(t, dia, al.id)?.e);
  const presentesRestantes = () => {
    const p = (t.presencas[dia] ||= {});
    for (const al of alunosAtivos(t)) { const r = (p[al.id] ||= {}); if (!r.e) { r.e = 'P'; marca('p', t.id, dia, al.id); } }
  };
  const desenharLista = () => {
    let l = '';
    const c = { P: 0, F: 0, FJ: 0, D: 0, sem: 0 };
    for (const al of alunosAtivos(t)) {
      const r = registo(t, dia, al.id) || {};
      if (r.e) c[r.e]++; else c.sem++;
      const ocTxt = [...(r.oc || []), r.nota].filter(Boolean).join(' · ');
      const estado = r.e || (excecao ? 'P' : '');
      l += `<div class="aluno ${excecao ? 'est-' + estado : ''}" data-aid="${al.id}"><span class="num">${al.n}</span>
        <div class="nome"><a href="#/aluno/${al.id}">${esc(nomeCurto(al.nome))}</a>${al.nee ? ' <span class="etiqueta aviso">NEE</span>' : ''}${ocTxt ? `<small>${esc(ocTxt)}</small>` : ''}</div>
        <div class="estados">${botoesEstado.map(e => `<button data-e="${e}" class="${r.e === e ? 'on' : ''}" aria-label="${NOME_ESTADO[e]}">${e}</button>`).join('')}</div>
        <button class="oc ${ocTxt ? 'tem' : ''}" aria-label="Ocorrência">⚑</button></div>`;
    }
    $('#lista').innerHTML = l || '<div class="vazio">Sem alunos.</div>';
    if (excecao) {
      const falta = c.sem;
      $('#todos-p').hidden = !falta;
      $('#aviso-excecao').innerHTML = falta ? `<div class="cartao peq aviso-excecao">Aula ainda não registada. Todos contam como presentes: toca só em quem faltou ou está dispensado. Ao marcar o primeiro, os restantes ficam guardados como presentes.</div>` : '';
      $('#contagem').textContent = `${c.P + c.sem} presentes · ${c.F} faltas · ${c.FJ} justificadas · ${c.D} dispensas${falta ? ' (por guardar)' : ''}`;
    } else {
      $('#contagem').textContent = `${c.P} presentes · ${c.F} faltas · ${c.FJ} justificadas · ${c.D} dispensas${c.sem ? ` · ${c.sem} por marcar` : ''}`;
    }
  };
  desenharLista();

  $('#lista').addEventListener('click', e => {
    const linha = e.target.closest('.aluno'); if (!linha) return;
    const aid = linha.dataset.aid;
    if (e.target.matches('.estados button')) {
      const p = (t.presencas[dia] ||= {});
      const r = (p[aid] ||= {});
      if (excecao) {
        r.e = r.e === e.target.dataset.e ? 'P' : e.target.dataset.e;
        marca('p', t.id, dia, aid);
        if (porRegistar().length) presentesRestantes();
      } else {
        r.e = r.e === e.target.dataset.e ? undefined : e.target.dataset.e;
        if (!r.e && !r.oc?.length && !r.nota) delete p[aid];
        marca('p', t.id, dia, aid);
      }
      delete a.auto;
      guardar(); desenharLista();
    } else if (e.target.matches('.oc')) {
      abrirOcorrencia(t, dia, aid, desenharLista);
    }
  });
  $('#todos-p').addEventListener('click', () => { presentesRestantes(); guardar(); desenharLista(); });
}

/* ---------- folha inferior ---------- */
function abrirFolha(html) { const f = $('#folha'); f.innerHTML = `<div class="painel">${html}</div>`; f.hidden = false; return f; }
function fecharFolha() { const f = $('#folha'); f.hidden = true; f.innerHTML = ''; }
$('#folha').addEventListener('click', e => { if (e.target.id === 'folha') fecharFolha(); });
function confirmar(texto, sim) {
  const f = abrirFolha(`<p>${esc(texto)}</p><div class="botoes"><button id="nao">Cancelar</button><button class="perigo" id="sim">Confirmar</button></div>`);
  $('#nao', f).onclick = fecharFolha;
  $('#sim', f).onclick = () => { fecharFolha(); sim(); };
}
function abrirOcorrencia(t, dia, aid, depois) {
  const [, al] = aluno(aid);
  const r = t.presencas[dia]?.[aid] || {};
  const sel = new Set(r.oc || []);
  const f = abrirFolha(`<div class="forte">${esc(al.nome)}</div><div class="peq">${esc(dataLonga(dia))}</div>
    <label>Ocorrências</label><div class="chips">${OCORRENCIAS.map(o => `<button data-o="${esc(o)}" class="${sel.has(o) ? 'on' : ''}">${esc(o)}</button>`).join('')}</div>
    <label for="nota">Nota</label><textarea id="nota" rows="3">${esc(r.nota || '')}</textarea>
    <div class="botoes"><button id="cancelar">Cancelar</button><button class="prim" id="ok">Guardar</button></div>`);
  f.querySelector('.chips').addEventListener('click', e => {
    const o = e.target.dataset.o; if (!o) return;
    sel.has(o) ? sel.delete(o) : sel.add(o); e.target.classList.toggle('on');
  });
  $('#cancelar', f).onclick = fecharFolha;
  $('#ok', f).onclick = () => {
    const p = (t.presencas[dia] ||= {});
    const reg = (p[aid] ||= {});
    reg.oc = [...sel]; reg.nota = $('#nota', f).value.trim() || undefined;
    if (!reg.oc.length) delete reg.oc;
    if (!reg.e && !reg.oc && !reg.nota) delete p[aid];
    marca('p', t.id, dia, aid); guardar(); fecharFolha(); depois();
  };
}

/* ---------- ecrã: aluno ---------- */
function ecraAluno(ecra, aid) {
  const [t, a] = aluno(aid); if (!a) { location.hash = '#/turmas'; return; }
  definirTopo(nomeCurto(a.nome), true);
  const id = idade(a.nascimento, hojeISO());
  let h = `<div class="cartao"><div class="forte">${esc(a.nome)}</div>
    <div class="peq">${esc(t.nome)} · n.º ${a.n}${a.processo ? ` · processo ${esc(a.processo)}` : ''} · ${a.sexo === 'F' ? 'Feminino' : 'Masculino'}${id != null ? ` · ${id} anos` : ''}</div>
    ${a.nee ? '<p><span class="etiqueta aviso">NEE</span></p>' : ''}
    ${a.ee ? `<div class="peq">EE: ${esc(a.ee)}</div>` : ''}
    ${a.contacto ? `<div class="peq">Contacto: <a href="tel:${esc(a.contacto)}">${esc(a.contacto)}</a></div>` : ''}
    ${a.email ? `<div class="peq">E-mail: <a href="mailto:${esc(a.email)}">${esc(a.email)}</a></div>` : ''}
    ${a.ativo === false ? '<p><span class="etiqueta mau">Saiu da turma</span></p>' : ''}
    <div class="botoes"><button id="editar-aluno">Editar dados</button><button id="ativo-aluno" class="${a.ativo === false ? '' : 'perigo'}">${a.ativo === false ? 'Voltou à turma' : 'Saiu da turma'}</button></div></div>`;
  h += '<h2>Assiduidade</h2><div class="grelha2">';
  for (const sem of [1, 2]) {
    const s = estatAluno(t, a.id, sem);
    h += `<div class="cartao"><div class="peq">${sem}.º semestre</div><div class="num-grande">${pct(s.taxa)}</div>
      <div class="peq">${s.P} P · ${s.F} F · ${s.FJ} FJ · ${s.D} D</div></div>`;
  }
  h += '</div>';
  const eventos = t.aulas.map(x => ({ x, r: registo(t, x.data, a.id) })).filter(({ r }) => r && (r.e && r.e !== 'P' || r.oc?.length || r.nota));
  h += `<h2>Faltas e ocorrências</h2><div class="cartao">${eventos.length ? eventos.map(({ x, r }) => `<a class="aluno" href="#/aula/${t.id}/${x.data}" style="color:inherit;text-decoration:none">
    <span class="num">${x.n}</span><div class="nome">${esc(dataCurta(x.data))}<small>${esc([...(r.oc || []), r.nota].filter(Boolean).join(' · '))}</small></div>
    ${r.e && r.e !== 'P' ? `<span class="etiqueta ${r.e === 'F' ? 'mau' : 'aviso'}">${NOME_ESTADO[r.e]}</span>` : ''}</a>`).join('') : '<div class="peq">Nada registado.</div>'}</div>`;
  if (t.disciplina === 'Educação Física') {
    const idA = idade(a.nascimento, afericaoDe(t));
    h += '<h2>FITescola</h2>';
    for (const sem of ['1', '2']) {
      const reg = t.fit[sem]?.[a.id];
      const rs = resumoFIT(t, a, sem);
      h += `<div class="cartao"><div class="linha"><div class="cresce forte">${sem}.º semestre</div>
        ${rs.feitos ? `<span class="etiqueta">${rs.naZS}/${rs.feitos} na ZS · nível ${rs.nivel}</span>` : '<span class="peq">sem registos</span>'}</div>`;
      if (reg) h += TESTES.map(te => {
        const v = valorTeste(reg, te.k), z = zona(te.k, v, a.sexo, idA);
        return `<div class="aluno"><div class="nome">${te.nome}</div><span>${v ?? '—'} ${v != null ? te.un : ''}</span>
          ${z ? `<span class="etiqueta ${z === 'fora' ? 'mau' : z === 'pa' ? 'atl' : 'bom'}">${NOME_ZONA[z]}</span>` : ''}</div>`;
      }).join('');
      h += '</div>';
    }
  }
  ecra.innerHTML = h;
  $('#editar-aluno').onclick = () => editarAluno(t, a);
  $('#ativo-aluno').onclick = () => {
    const mudar = () => { a.ativo = a.ativo === false; marca('al', t.id, a.id); guardar(); ecraAluno(ecra, aid); };
    if (a.ativo === false) mudar();
    else confirmar(`${nomeCurto(a.nome)} saiu da turma? Deixa de aparecer nas aulas e na avaliação, mas os registos antigos ficam guardados e podes reativar depois.`, mudar);
  };
}

/* ---------- editar alunos ---------- */
function editarAluno(t, a) {
  const novo = !a;
  const v = a || { n: Math.max(0, ...t.alunos.map(x => x.n || 0)) + 1, sexo: 'M' };
  const irmas = novo ? D.turmas.filter(x => x !== t && x.nome === t.nome && x.ano === t.ano && !x.arquivada) : [];
  const f = abrirFolha(`<div class="forte">${novo ? 'Novo aluno' : 'Editar aluno'} · ${esc(t.nome)} ${esc(t.disciplina)}</div>
    <div class="linha"><div style="width:80px"><label for="al-n">N.º</label><input id="al-n" inputmode="numeric" value="${esc(v.n ?? '')}"></div>
      <div class="cresce"><label for="al-proc">N.º de processo</label><input id="al-proc" value="${esc(v.processo || '')}"></div></div>
    <label for="al-nome">Nome completo</label><input id="al-nome" value="${esc(v.nome || '')}" autocomplete="off">
    <div class="linha"><div class="cresce"><label for="al-sexo">Sexo</label><select id="al-sexo"><option value="M" ${v.sexo !== 'F' ? 'selected' : ''}>Masculino</option><option value="F" ${v.sexo === 'F' ? 'selected' : ''}>Feminino</option></select></div>
      <div class="cresce"><label for="al-nasc">Data de nascimento</label><input id="al-nasc" type="date" value="${esc(v.nascimento || '')}"></div></div>
    <label style="display:flex;gap:10px;align-items:center;color:var(--texto)"><input type="checkbox" id="al-nee" style="width:auto" ${v.nee ? 'checked' : ''}> NEE (medidas de suporte)</label>
    <label for="al-ee">Encarregado de educação</label><input id="al-ee" value="${esc(v.ee || '')}">
    <div class="linha"><div class="cresce"><label for="al-tel">Contacto</label><input id="al-tel" type="tel" value="${esc(v.contacto || '')}"></div>
      <div class="cresce"><label for="al-mail">E-mail</label><input id="al-mail" type="email" value="${esc(v.email || '')}"></div></div>
    ${irmas.length ? `<label>Acrescentar também a</label>${irmas.map(x => `<label style="display:flex;gap:10px;align-items:center;color:var(--texto)"><input type="checkbox" data-irma="${x.id}" style="width:auto" checked> ${esc(x.nome)} · ${esc(x.disciplina)}</label>`).join('')}` : ''}
    <p class="peq" id="al-msg"></p>
    <div class="botoes"><button id="cancelar">Cancelar</button><button class="prim" id="ok">Guardar</button></div>`);
  $('#cancelar', f).onclick = fecharFolha;
  $('#ok', f).onclick = () => {
    const nome = $('#al-nome', f).value.trim().replace(/\s+/g, ' ');
    const n = parseInt($('#al-n', f).value, 10);
    if (!nome) { $('#al-msg', f).textContent = 'Falta o nome.'; return; }
    if (!(n > 0)) { $('#al-msg', f).textContent = 'O n.º tem de ser um número.'; return; }
    const dados = {
      n, nome, processo: $('#al-proc', f).value.trim() || null, sexo: $('#al-sexo', f).value,
      nascimento: $('#al-nasc', f).value || null, nee: $('#al-nee', f).checked,
      ee: $('#al-ee', f).value.trim() || null, contacto: $('#al-tel', f).value.trim() || null, email: $('#al-mail', f).value.trim() || null,
    };
    const destinos = novo ? [t, ...irmas.filter(x => $(`[data-irma="${x.id}"]`, f).checked)] : [t];
    for (const tt of destinos) {
      if (tt.alunos.some(x => x !== a && x.ativo !== false && x.n === n)) { $('#al-msg', f).textContent = `Já existe o n.º ${n} em ${tt.nome} ${tt.disciplina}.`; return; }
    }
    if (novo) {
      const sufixo = Date.now().toString(36);
      for (const tt of destinos) { const al = { id: `${tt.id}-${sufixo}`, ...dados, ativo: true }; tt.alunos.push(al); marca('al', tt.id, al.id); }
    } else { Object.assign(a, dados); marca('al', t.id, a.id); }
    guardar(); fecharFolha(); encaminhar();
  };
}

/* ---------- editar horário ---------- */
const DIAS_SEMANA = [1, 2, 3, 4, 5];
const linhaSlot = (h = {}) => `<div class="slot">
    <select data-c="dia" aria-label="Dia">${DIAS_SEMANA.map(d => `<option value="${d}" ${h.dia === d ? 'selected' : ''}>${DIAS[d]}</option>`).join('')}</select>
    <input data-c="sala" placeholder="Sala" aria-label="Sala" value="${esc(h.sala || '')}"><button class="icone-x" aria-label="Retirar">✕</button>
    <input data-c="inicio" type="time" aria-label="Início" value="${esc(h.inicio || '')}"><input data-c="fim" type="time" aria-label="Fim" value="${esc(h.fim || '')}"></div>`;
const lerSlots = el => [...el.querySelectorAll('.slot')].map(x => ({
  dia: +x.querySelector('[data-c="dia"]').value, inicio: x.querySelector('[data-c="inicio"]').value,
  fim: x.querySelector('[data-c="fim"]').value, sala: x.querySelector('[data-c="sala"]').value.trim(),
}));
function formHorario(t) {
  const linhas = (t.horario || []).slice().sort((a, b) => a.dia - b.dia || a.inicio.localeCompare(b.inicio));
  const linha = linhaSlot;
  return `<div class="cartao"><p class="peq">Tempos semanais da turma. Mudar só a hora ou a sala não altera as aulas. Se mudares os dias, as aulas a partir da data escolhida são atualizadas: acrescentam-se as dos dias novos (sem feriados nem interrupções letivas) e retiram-se as dos dias que saem, se ainda não tiverem registos.</p>
    <div id="slots">${linhas.map(linha).join('')}</div>
    <template id="slot-novo">${linha({ dia: 1 })}</template>
    <div class="botoes"><button id="add-slot">Acrescentar tempo</button></div>
    <label for="hor-desde">As mudanças de dias valem a partir de</label><input type="date" id="hor-desde" value="${somaDias(hojeISO(), 1)}">
    <div class="botoes"><button class="prim" id="guardar-horario">Guardar horário</button></div><p class="peq" id="hor-msg"></p></div>`;
}
function ligarHorario(t) {
  $('#add-slot').onclick = () => $('#slots').insertAdjacentHTML('beforeend', $('#slot-novo').innerHTML);
  $('#slots').onclick = e => { if (e.target.matches('.icone-x')) e.target.closest('.slot').remove(); };
  $('#guardar-horario').onclick = () => {
    const novo = lerSlots($('#slots'));
    if (novo.some(h => !h.inicio || !h.fim)) { $('#hor-msg').textContent = 'Preenche a hora de início e de fim de cada tempo.'; return; }
    const desde = $('#hor-desde').value || somaDias(hojeISO(), 1);
    const plano = planoHorario(t, novo, desde);
    const aplicar = () => {
      t.horario = novo; marca('h', t.id);
      t.aulas = t.aulas.filter(a => !plano.remover.includes(a.data));
      for (const d of plano.remover) { delete t.presencas[d]; marca('a', t.id, d); }
      for (const d of plano.acrescentar) { t.aulas.push({ data: d, sem: semestreDe(d, t) }); marca('a', t.id, d); }
      aulasOrdenadas(t); guardar();
      $('#hor-msg').textContent = `Horário guardado. ${plano.acrescentar.length} aulas acrescentadas, ${plano.remover.length} retiradas.${plano.ficam.length ? ` ${plano.ficam.length} aulas com registos nos dias retirados ficaram (podes removê-las na aula).` : ''}`;
    };
    if (!plano.acrescentar.length && !plano.remover.length) return aplicar();
    confirmar(`A partir de ${dataLonga(desde)}: ${plano.acrescentar.length} aulas novas e ${plano.remover.length} aulas retiradas${plano.ficam.length ? ` (${plano.ficam.length} com registos ficam)` : ''}. Continuar?`, aplicar);
  };
}
function planoHorario(t, novo, desde) {
  const antes = new Set(t.horario.map(h => h.dia)), depois = new Set(novo.map(h => h.dia));
  const existentes = new Set(t.aulas.map(a => a.data));
  const fim = t.aulas.length ? t.aulas[t.aulas.length - 1].data : fimDaTurma(t);
  const remover = [], ficam = [], acrescentar = [];
  for (const a of t.aulas) {
    if (a.data < desde || depois.has(data(a.data).getDay()) || !antes.has(data(a.data).getDay())) continue;
    (aulaRegistada(t, a.data) && !a.faltaProf ? ficam : remover).push(a.data);
  }
  for (let d = desde; d <= fim; d = somaDias(d, 1)) {
    const wd = data(d).getDay();
    if (depois.has(wd) && !antes.has(wd) && !existentes.has(d) && !semAulasEm(d, anoDe(t))) acrescentar.push(d);
  }
  return { remover, ficam, acrescentar };
}

/* ---------- ecrã: FITescola ---------- */
function ecraFIT(ecra, tid, sem) {
  const t = turma(tid); if (!t) { location.hash = '#/turmas'; return; }
  definirTopo(`${t.nome} · FITescola`, true);
  const campos = [['vaivem', 'Vaivém'], ['abdominais', 'Abdom.'], ['impulsao', 'Impulsão'], ['velocidade', 'Vel. 40 m'], ['flexD', 'Flex. D'], ['flexE', 'Flex. E']];
  let h = `<div class="separadores"><a href="#/turma/${t.id}/aulas">Aulas</a><a href="#/turma/${t.id}/alunos">Alunos</a>
    <a href="#/fit/${t.id}/1" class="${sem === '1' ? 'ativo' : ''}">FIT 1.º sem.</a><a href="#/fit/${t.id}/2" class="${sem === '2' ? 'ativo' : ''}">FIT 2.º sem.</a><a href="#/aval/${t.id}">Avaliação</a></div>
    <p class="peq">Idade calculada a ${esc(dataCurta(afericaoDe(t)))} ${data(afericaoDe(t)).getFullYear()}. O nível segue os critérios: n.º de testes na Zona Saudável. A flexibilidade conta o pior dos dois lados.</p>
    <div class="tabela"><table><thead><tr><th>N.º</th><th>Aluno</th>${campos.map(c => `<th>${c[1]}</th>`).join('')}<th>Nível</th></tr></thead><tbody>`;
  for (const a of alunosAtivos(t)) {
    h += `<tr data-aid="${a.id}"><td>${a.n}</td><td class="nomecel">${esc(nomeCurto(a.nome))}<div class="peq">${a.sexo} · ${idade(a.nascimento, afericaoDe(t)) ?? '—'} anos</div></td>`;
    h += campos.map(([k]) => `<td><input inputmode="decimal" data-k="${k}" value="${t.fit[sem]?.[a.id]?.[k] ?? ''}"><span class="z" data-z="${k}"></span></td>`).join('');
    h += `<td class="forte" data-nivel></td></tr>`;
  }
  h += '</tbody></table></div>';
  ecra.innerHTML = h;
  const atualizar = tr => {
    const [, a] = aluno(tr.dataset.aid);
    const reg = t.fit[sem]?.[a.id];
    const idA = idade(a.nascimento, afericaoDe(t));
    for (const [k] of campos) {
      const tk = k.startsWith('flex') ? 'flex' : k;
      const z = zona(tk, reg?.[k], a.sexo, idA);
      const el = tr.querySelector(`[data-z="${k}"]`);
      el.className = 'z ' + (z || ''); el.textContent = z ? { fora: 'fora', zs: 'ZS', pa: 'PA' }[z] : '';
    }
    const rs = resumoFIT(t, a, sem);
    tr.querySelector('[data-nivel]').textContent = rs.feitos ? `${rs.nivel} (${rs.naZS}/${rs.feitos})` : '';
  };
  ecra.querySelectorAll('tbody tr').forEach(atualizar);
  ecra.querySelector('tbody').addEventListener('input', e => {
    const k = e.target.dataset.k; if (!k) return;
    const tr = e.target.closest('tr'); const aid = tr.dataset.aid;
    const v = e.target.value.replace(',', '.').trim();
    const reg = ((t.fit[sem] ||= {})[aid] ||= {});
    if (v === '' || isNaN(+v)) delete reg[k]; else reg[k] = +v;
    if (!Object.keys(reg).length) delete t.fit[sem][aid];
    marca('f', t.id, sem, aid, k); guardar(); atualizar(tr);
  });
}

/* ---------- ecrã: definições ---------- */
let pedidoInstalacao = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); pedidoInstalacao = e; });
function ecraDefinicoes(ecra) {
  definirTopo('Definições', false);
  const ult = D.config.ultimaCopia ? new Date(D.config.ultimaCopia).toLocaleString('pt-PT') : 'nunca';
  ecra.innerHTML = `
    <h2 id="def-copia">Cópia de segurança</h2>
    <div class="cartao"><p class="peq">Os dados estão guardados só neste dispositivo. Exporta uma cópia todas as semanas e guarda-a na tua Drive ou no computador. Para passar os dados do telemóvel para o computador (ou o contrário), exporta num e escolhe "Juntar com uma cópia" no outro.</p>
      <div class="peq">Última cópia: <b>${esc(ult)}</b></div>
      <div class="botoes"><button class="prim" id="exportar">Exportar cópia</button>
      <label class="botao">Juntar com uma cópia<input type="file" id="juntar-copia" accept=".json,application/json" hidden></label>
      <label class="botao">Substituir por uma cópia<input type="file" id="importar-copia" accept=".json,application/json" hidden></label></div>
      <p class="peq"><b>Juntar</b> acrescenta o que foi registado no outro aparelho e, quando o mesmo registo foi alterado nos dois, fica a alteração mais recente. <b>Substituir</b> apaga os dados deste aparelho e põe os do ficheiro.</p>
      <p class="peq" id="msg"></p></div>
    <h2 id="def-automaticas">Cópias automáticas</h2>
    <div class="cartao"><p class="peq">A app guarda sozinha uma cópia por dia (últimas ${COPIAS_DIARIAS} dias) e outra antes de cada importação ou restauro. Ficam neste aparelho: protegem contra enganos, mas não contra a perda do telemóvel, por isso continua a exportar a cópia semanal.</p>
      <div class="peq" id="persistente"></div>
      <div id="lista-copias" class="peq">A carregar…</div></div>
    <h2 id="def-ano">Ano letivo</h2>
    <div class="cartao">${seletorAno('ano-def')}<p class="peq">Em Gerir anos: calendário de cada ano (dias sem aulas, semestres, aferição FIT), criar o ano seguinte e arquivar as turmas de um ano.</p></div>
    <h2 id="def-excel">Excel</h2>
    <div class="cartao"><p class="peq">Um ficheiro Excel por turma de ${esc(D.config.anoAtivo)}, com presenças, ocorrências, FITescola, avaliação e alunos. As turmas arquivadas exportam-se dentro da própria turma.</p>
      <div class="botoes">${turmasDoAno(D.config.anoAtivo).map(t => `<button data-exp="${t.id}">${esc(t.nome)} · ${esc(sigla(t))}</button>`).join('')}</div></div>
    <h2 id="def-presencas">Presenças</h2>
    <div class="cartao"><label style="display:flex;gap:10px;align-items:center;color:var(--texto)"><input type="checkbox" id="pres-auto" style="width:auto" ${D.config.presencaAuto ? 'checked' : ''}>
      Aulas com mais de 2 semanas ficam registadas automaticamente</label>
      <p class="peq">Passadas 2 semanas, os alunos sem registo ficam como presentes e a aula deixa de aparecer como por registar. Podes corrigir depois na aula. Aulas com falta do professor não são alteradas.</p>
      <label style="display:flex;gap:10px;align-items:center;color:var(--texto)"><input type="checkbox" id="reg-excecao" style="width:auto" ${D.config.registoExcecao ? 'checked' : ''}>
      Registo por exceção (marcar só faltas e dispensas)</label>
      <p class="peq">Na aula, todos contam como presentes e só tocas em quem faltou (F), tem falta justificada (FJ) ou está dispensado (D). Tocar outra vez volta a presente. Desliga para usar os quatro botões P, F, FJ e D.</p>
      <label style="display:flex;gap:10px;align-items:center;color:var(--texto)"><input type="checkbox" id="deslizar" style="width:auto" ${D.config.deslizar ? 'checked' : ''}>
      Mudar de menu a deslizar o dedo</label>
      <p class="peq">Desliza para a esquerda ou para a direita para passar ao menu seguinte ou anterior. Dentro de uma turma, passa entre Aulas, Alunos, Horário, FITescola e Avaliação. Tabelas largas e campos de escrita não são afetados.</p></div>
    <h2 id="def-avaliacao">Avaliação</h2>
    <div class="cartao"><label for="afericao">Data de aferição da idade (FITescola) em ${esc(D.config.anoAtivo)}</label><input type="date" id="afericao" value="${esc(D.anos[D.config.anoAtivo].afericao || '')}"></div>
    <h2 id="def-instalar">Instalar</h2>
    <div class="cartao"><p class="peq">No Android ou no computador (Chrome/Edge): botão abaixo ou menu do browser › Instalar app. No iPhone (Safari): Partilhar › Adicionar ao ecrã principal.</p>
      <button id="instalar" ${pedidoInstalacao ? '' : 'disabled'}>Instalar no dispositivo</button></div>
    <h2 id="def-sobre">Sobre</h2>
    <div class="cartao peq">Caderno EF ${VERSAO_APP} · ${esc(D.escola || '')} · ${esc(D.config.anoAtivo)} · ${esc(D.professor || '')}
      <div class="botoes"><button class="perigo" id="apagar">Apagar todos os dados deste dispositivo</button></div></div>`;
  $('#exportar').onclick = () => {
    D.config.ultimaCopia = new Date().toISOString(); guardar();
    entregarFicheiro(new Blob([JSON.stringify(D)], { type: 'application/json' }), `caderno-ef-copia-${hojeISO()}.json`);
    $('#msg').textContent = 'Cópia exportada.';
  };
  $('#importar-copia').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const novo = JSON.parse(await f.text());
      if (!Array.isArray(novo.turmas)) throw new Error('ficheiro sem turmas');
      confirmar('Substituir os dados deste dispositivo pelos do ficheiro? Fica uma cópia automática do estado atual.', async () => {
        await Copias.pontual('Antes de substituir por um ficheiro');
        D = normalizar(novo); await BD.escrever(D); location.hash = '#/';
      });
    } catch (err) { $('#msg').textContent = 'Não foi possível ler o ficheiro: ' + err.message; }
    e.target.value = '';
  };
  $('#juntar-copia').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const novo = JSON.parse(await f.text());
      if (!Array.isArray(novo.turmas)) throw new Error('ficheiro sem turmas');
      await Copias.pontual('Antes de juntar com um ficheiro');
      const c = juntarDados(D, normalizar(novo));
      await BD.escrever(D);
      $('#msg').textContent = `Dados juntos: ${c.novos} registos novos, ${c.atualizados} atualizados, ${c.removidos} removidos. Se algo correr mal, restaura a cópia "Antes de juntar" em baixo.`;
      desenharCopias();
    } catch (err) { $('#msg').textContent = 'Não foi possível juntar: ' + err.message; }
    e.target.value = '';
  };
  const desenharCopias = async () => {
    const el = $('#lista-copias'); if (!el) return;
    try {
      const lista = await Copias.listar();
      el.innerHTML = lista.length ? lista.map(c => `<div class="aluno"><div class="nome"><b>${esc(new Date(c.quando).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' }))}</b>
        <small style="color:var(--suave)">${esc(c.motivo)} · ${c.resumo?.pres ?? 0} presenças · ${c.resumo?.fit ?? 0} FIT · ${c.resumo?.aval ?? 0} avaliações</small></div>
        <button data-desc="${esc(c.chave)}" aria-label="Descarregar">⤓</button><button data-rest="${esc(c.chave)}">Restaurar</button></div>`).join('') : 'Ainda não há cópias automáticas.';
    } catch (e) { el.textContent = 'Não foi possível ler as cópias automáticas: ' + e.message; }
  };
  $('#lista-copias').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    const c = await Copias.ler(b.dataset.rest || b.dataset.desc); if (!c) return;
    const quando = new Date(c.quando).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' });
    if (b.dataset.desc) return entregarFicheiro(new Blob([JSON.stringify(c.dados)], { type: 'application/json' }), `caderno-ef-copia-auto-${c.quando.slice(0, 10)}.json`);
    confirmar(`Voltar aos dados de ${quando}? O que foi registado depois perde-se, mas fica uma cópia automática do estado atual.`, async () => {
      await Copias.pontual('Antes de restaurar');
      D = normalizar(c.dados); await BD.escrever(D);
      $('#msg').textContent = `Dados restaurados para ${quando}.`; desenharCopias();
    });
  };
  desenharCopias();
  (async () => {
    const el = $('#persistente'); if (!el || !navigator.storage?.persisted) return;
    const ok = await navigator.storage.persisted();
    el.innerHTML = ok ? '✓ O browser não apaga estes dados sozinho.' : '⚠ O browser pode apagar estes dados se faltar espaço. Instala a app no ecrã principal para os proteger.';
  })();
  ecra.querySelectorAll('[data-exp]').forEach(b => b.onclick = async () => { b.disabled = true; try { await exportarExcel(turma(b.dataset.exp)); } catch (e) { $('#msg').textContent = 'Erro: ' + e.message; } b.disabled = false; });
  $('#reg-excecao').onchange = e => { D.config.registoExcecao = e.target.checked; guardar(); };
  $('#deslizar').onchange = e => { D.config.deslizar = e.target.checked; guardar(); };
  $('#pres-auto').onchange = e => { D.config.presencaAuto = e.target.checked; if (e.target.checked) preencherAulasPassadas(); guardar(); };
  $('#afericao').onchange = e => { if (e.target.value) { Object.assign(D.anos[D.config.anoAtivo], { afericao: e.target.value, alterado: Date.now() }); guardar(); } };
  ligarSeletorAno('ano-def', () => ecraDefinicoes(ecra));
  $('#instalar').onclick = async () => { if (pedidoInstalacao) { pedidoInstalacao.prompt(); pedidoInstalacao = null; } };
  $('#apagar').onclick = () => confirmar('Apagar todos os dados deste dispositivo? Exporta primeiro uma cópia.', async () => {
    await Copias.pontual('Antes de apagar todos os dados');
    await BD.escrever(null); D = null; location.hash = '#/'; encaminhar();
  });
}

/* ---------- avaliação (critérios 7.º ano: AF 70%, FIT 15%, empenho AptF 10%, conhecimentos 5%) ---------- */
const PESOS = { af: 0.70, fit: 0.15, emp: 0.10, conh: 0.05 };
function nivelDePct(p) { if (p == null || p === '') return null; return p >= 90 ? 5 : p >= 70 ? 4 : p >= 50 ? 3 : p >= 20 ? 2 : 1; }
function mediaMod(v) { const n = (v || []).filter(x => x); return n.length ? n.reduce((a, b) => a + b, 0) / n.length : null; }
function resumoAval(t, a, sem) {
  const av = t.aval[sem];
  const medias = Object.entries(av.mod).map(([m, porAluno]) => [m, mediaMod(porAluno[a.id])]).filter(([, x]) => x != null);
  const af = medias.length ? medias.reduce((s, [, x]) => s + x, 0) / medias.length : null;
  const materias = medias.filter(([, x]) => x >= 3).length;
  const fit = resumoFIT(t, a, sem).nivel;
  const emp = av.emp[a.id] ?? null;
  const conh = nivelDePct(av.conh[a.id]);
  const partes = [[af, PESOS.af], [fit, PESOS.fit], [emp, PESOS.emp], [conh, PESOS.conh]].filter(([v]) => v != null);
  const peso = partes.reduce((s, [, w]) => s + w, 0);
  const valor = peso ? partes.reduce((s, [v, w]) => s + v * w, 0) / peso : null;
  return { af, materias, fit, emp, conh, valor, completa: partes.length === 4, proposta: valor == null ? null : Math.min(5, Math.max(1, Math.floor(valor + 0.5))), final: av.final[a.id] ?? null };
}
const f1 = x => x == null ? '—' : x.toFixed(1).replace('.', ',');

function ecraAvaliacao(ecra, tid, sem) {
  const t = turma(tid); if (!t) { location.hash = '#/turmas'; return; }
  definirTopo(`${t.nome} · Avaliação`, true);
  const av = t.aval[sem];
  const alunos = alunosAtivos(t);
  let h = `<div class="separadores"><a href="#/turma/${t.id}/aulas">Aulas</a><a href="#/turma/${t.id}/alunos">Alunos</a><a href="#/fit/${t.id}/${sem}">FITescola</a>
    <a href="#/aval/${t.id}/1" class="${sem === '1' ? 'ativo' : ''}">Avaliação 1.º sem.</a><a href="#/aval/${t.id}/2" class="${sem === '2' ? 'ativo' : ''}">Avaliação 2.º sem.</a></div>`;
  h += `<h2>Atividades físicas (70%)</h2><div class="grelha2">`;
  for (const m of Object.keys(CRITERIOS_MOD)) {
    const n = alunos.filter(a => mediaMod(av.mod[m]?.[a.id]) != null).length;
    h += `<a class="cartao" href="#/mod/${t.id}/${sem}/${encodeURIComponent(m)}"><div class="linha"><div class="cresce forte">${esc(m)}</div>
      ${n ? `<span class="etiqueta ${n >= alunos.length ? 'bom' : 'aviso'}">${n}/${alunos.length}</span>` : '<span class="peq">por avaliar</span>'}</div></a>`;
  }
  h += `</div><h2>Proposta de nível</h2>
    <p class="peq">AF: média das matérias avaliadas (1–5). FIT: n.º de testes na Zona Saudável. Empenho: exercícios de aptidão física (10%). Conhecimentos: % do teste convertida em nível. Sem todos os dados, a proposta usa só as partes já avaliadas (marcada com *).</p>
    <div class="tabela"><table><thead><tr><th>N.º</th><th>Aluno</th><th>AF</th><th>Matérias ≥3</th><th>FIT</th><th>Empenho</th><th>Conh. %</th><th>Proposta</th><th>Final</th></tr></thead><tbody>`;
  for (const a of alunos) {
    h += `<tr data-aid="${a.id}"><td>${a.n}</td><td class="nomecel"><a href="#/aluno/${a.id}" style="color:inherit">${esc(nomeCurto(a.nome))}</a></td>
      <td data-c="af"></td><td data-c="mat"></td><td data-c="fit"></td>
      <td><select data-k="emp" style="width:64px"><option value=""></option>${[1, 2, 3, 4, 5].map(n => `<option ${av.emp[a.id] === n ? 'selected' : ''}>${n}</option>`).join('')}</select></td>
      <td><input data-k="conh" inputmode="decimal" value="${av.conh[a.id] ?? ''}"><span class="z" data-c="conhn"></span></td>
      <td class="forte" data-c="prop"></td>
      <td><select data-k="final" style="width:64px"><option value=""></option>${[1, 2, 3, 4, 5].map(n => `<option ${av.final[a.id] === n ? 'selected' : ''}>${n}</option>`).join('')}</select></td></tr>`;
  }
  h += `</tbody></table></div>
    <div class="cartao"><div class="forte">Resultados de um teste no Google Forms</div>
      <p class="peq">No formulário: Respostas › ⋮ › Transferir respostas (.csv). Escolhe aqui esse ficheiro (ou o Excel da folha de respostas). A percentagem de cada aluno da turma ${esc(t.nome)} entra em Conhecimentos do ${sem}.º semestre.</p>
      <label class="botao" style="display:inline-block">Importar resultados<input type="file" id="imp-forms" accept=".csv,.xlsx,.xls,text/csv" hidden></label>
      <p class="peq" id="msg-forms"></p></div>`;
  ecra.innerHTML = h;
  $('#imp-forms').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    $('#msg-forms').textContent = 'A ler o ficheiro…';
    try {
      const linhas = await lerResultadosForms(f);
      $('#msg-forms').textContent = '';
      previsaoResultados(t, sem, linhas, () => ecraAvaliacao(ecra, tid, sem));
    } catch (err) { $('#msg-forms').textContent = 'Não foi possível ler o ficheiro: ' + err.message; }
  };
  const atualizar = tr => {
    const [, a] = aluno(tr.dataset.aid);
    const r = resumoAval(t, a, sem);
    tr.querySelector('[data-c="af"]').textContent = f1(r.af);
    tr.querySelector('[data-c="mat"]').textContent = r.af == null ? '—' : r.materias;
    tr.querySelector('[data-c="fit"]').textContent = r.fit ?? '—';
    tr.querySelector('[data-c="conhn"]').textContent = r.conh ? `nível ${r.conh}` : '';
    tr.querySelector('[data-c="prop"]').textContent = r.proposta == null ? '—' : `${r.proposta}${r.completa ? '' : '*'} (${f1(r.valor)})`;
  };
  ecra.querySelectorAll('tbody tr').forEach(atualizar);
  const mudar = e => {
    const k = e.target.dataset.k; if (!k) return;
    const tr = e.target.closest('tr'), aid = tr.dataset.aid;
    const v = e.target.value.replace(',', '.').trim();
    if (v === '' || isNaN(+v)) delete av[k][aid]; else av[k][aid] = Math.max(0, Math.min(k === 'conh' ? 100 : 5, +v));
    marca('v', t.id, sem, k, aid); guardar(); atualizar(tr);
  };
  ecra.querySelector('tbody').addEventListener('input', mudar);
  ecra.querySelector('tbody').addEventListener('change', mudar);
}

/* ---------- importar resultados de testes do Google Forms ---------- */
const normTurma = x => String(x || '').toLowerCase().normalize('NFD').replace(/[^0-9a-z]/g, '');
async function lerResultadosForms(ficheiro) {
  await carregarXLSX();
  const csv = /\.csv$/i.test(ficheiro.name) || ficheiro.type === 'text/csv';
  const wb = csv ? XLSX.read(await ficheiro.text(), { type: 'string', raw: true }) : XLSX.read(await ficheiro.arrayBuffer(), { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const tab = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' });
  if (tab.length < 2) throw new Error('o ficheiro não tem respostas');
  const cab = tab[0].map(c => String(c).trim());
  const achar = re => cab.findIndex(c => re.test(c));
  const cN = cab.findIndex(c => ['n', 'no', 'nº', 'n°', 'numero', 'número'].includes(c.toLowerCase().replace(/[\s.:]/g, '')));
  const col = { pont: achar(/pontua|score|classifica/i), turma: achar(/^turma/i), nome: achar(/^nome/i), email: achar(/e-?mail/i), n: cN };
  if (col.pont < 0) throw new Error('não encontrei a coluna "Pontuação". Confirma que é um questionário com correção automática.');
  if (col.n < 0) throw new Error('não encontrei a coluna "N.º" do aluno');
  const linhas = [];
  for (const l of tab.slice(1)) {
    if (!l.some(x => String(x).trim())) continue;
    const ptxt = String(l[col.pont]).trim();
    let pct = null;
    const m = ptxt.match(/^([\d.,]+)\s*\/\s*([\d.,]+)/);
    if (m) { const a = +m[1].replace(',', '.'), b = +m[2].replace(',', '.'); if (b > 0) pct = a / b * 100; }
    else if (/%\s*$/.test(ptxt)) pct = +ptxt.replace('%', '').replace(',', '.');
    linhas.push({ n: parseInt(String(l[col.n]).replace(/\D/g, ''), 10), turma: col.turma >= 0 ? String(l[col.turma]) : '', nome: col.nome >= 0 ? String(l[col.nome]).trim() : '', email: col.email >= 0 ? String(l[col.email]).trim() : '', pontuacao: ptxt, pct: pct == null || isNaN(pct) ? null : Math.round(pct * 10) / 10 });
  }
  return linhas;
}
function previsaoResultados(t, sem, linhas, depois) {
  const av = t.aval[sem];
  const daTurma = linhas.filter(l => !l.turma || normTurma(l.turma) === normTurma(t.nome));
  const outras = linhas.length - daTurma.length;
  const porAluno = new Map(), semAluno = [];
  for (const l of daTurma) {
    const a = alunosAtivos(t).find(x => x.n === l.n);
    if (!a || l.pct == null) { semAluno.push(l); continue; }
    porAluno.set(a.id, l); // fica a resposta mais recente (as linhas vêm por ordem de envio)
  }
  const faltam = alunosAtivos(t).filter(a => !porAluno.has(a.id));
  const linhasHtml = alunosAtivos(t).filter(a => porAluno.has(a.id)).map(a => {
    const l = porAluno.get(a.id), atual = av.conh[a.id];
    return `<tr><td>${a.n}</td><td>${esc(nomeCurto(a.nome))}${l.nome && normTurma(l.nome).slice(0, 4) !== normTurma(a.nome).slice(0, 4) ? `<div class="peq" style="color:var(--fj)">no Forms: ${esc(l.nome)}</div>` : ''}</td>
      <td class="forte">${f1(l.pct)}%</td><td class="peq">${atual == null ? '—' : f1(atual) + '%'}</td></tr>`;
  }).join('');
  const f = abrirFolha(`<div class="forte">Resultados para ${esc(t.nome)} · ${sem}.º semestre</div>
    <p class="peq">${porAluno.size} alunos com resultado${outras ? ` · ${outras} respostas de outras turmas ignoradas` : ''}. Os nomes a laranja não coincidem com o aluno desse n.º: confirma antes de registar.</p>
    ${porAluno.size ? `<div class="tabela"><table><thead><tr><th>N.º</th><th>Aluno</th><th>Teste</th><th>Atual</th></tr></thead><tbody>${linhasHtml}</tbody></table></div>` : ''}
    ${semAluno.length ? `<p class="peq"><b>Respostas sem aluno correspondente (${semAluno.length}):</b> ${semAluno.map(l => esc(`${l.nome || l.email || '?'} (n.º ${isNaN(l.n) ? '?' : l.n}${l.pct == null ? ', sem pontuação' : ''})`)).join('; ')}</p>` : ''}
    ${faltam.length ? `<p class="peq"><b>Não responderam (${faltam.length}):</b> ${faltam.map(a => `${a.n} ${esc(nomeCurto(a.nome))}`).join(', ')}</p>` : ''}
    <label style="display:flex;gap:10px;align-items:center;color:var(--texto)"><input type="checkbox" id="subst" style="width:auto" checked> Substituir valores de Conhecimentos que já existem</label>
    <div class="botoes"><button id="cancelar">Cancelar</button><button class="prim" id="ok" ${porAluno.size ? '' : 'disabled'}>Registar ${porAluno.size} resultados</button></div>`);
  $('#cancelar', f).onclick = fecharFolha;
  $('#ok', f).onclick = () => {
    const subst = $('#subst', f).checked; let n = 0;
    for (const [aid, l] of porAluno) {
      if (!subst && av.conh[aid] != null) continue;
      av.conh[aid] = Math.max(0, Math.min(100, l.pct)); marca('v', t.id, sem, 'conh', aid); n++;
    }
    guardar(); fecharFolha(); depois();
    const msg = $('#msg-forms'); if (msg) msg.textContent = `${n} resultados registados em Conhecimentos.`;
  };
}

function ecraModalidade(ecra, tid, sem, mod) {
  const t = turma(tid); const crit = CRITERIOS_MOD[mod];
  if (!t || !crit) { location.hash = '#/turmas'; return; }
  definirTopo(`${t.nome} · ${mod}`, true);
  const av = t.aval[sem]; const porAluno = (av.mod[mod] ||= {});
  let ci = 0;
  const desenhar = () => {
    let h = `<p class="peq">${sem}.º semestre. Escolhe um critério e avalia cada aluno de 1 a 5. Toca outra vez no mesmo número para limpar.</p>
      <div class="chips" id="crits">${crit.map((c, i) => `<button data-i="${i}" class="${i === ci ? 'on' : ''}">${i + 1}. ${esc(c)}</button>`).join('')}</div>
      <div class="cartao" style="margin-top:10px" id="lista-mod">`;
    for (const a of alunosAtivos(t)) {
      const v = porAluno[a.id] || [];
      h += `<div class="aluno" data-aid="${a.id}"><span class="num">${a.n}</span><div class="nome">${esc(nomeCurto(a.nome))}<small style="color:var(--suave)">média ${f1(mediaMod(v))}</small></div>
        <div class="estados">${[1, 2, 3, 4, 5].map(n => `<button data-n="${n}" class="${v[ci] === n ? 'on' : ''}" data-e="P">${n}</button>`).join('')}</div></div>`;
    }
    h += `</div><details class="cartao"><summary class="peq">Rubrica da escala 1 a 5</summary><div class="peq">
      1 Muito Insuficiente: não executa nem decide adequadamente.<br>2 Insuficiente: executa parcialmente, com erros frequentes.<br>3 Suficiente: executa e decide nas situações simples.<br>4 Bom: executa com correção e decide oportunamente.<br>5 Muito Bom: executa com elevada correção e adapta decisões.</div></details>
      ${VIDEOS[mod] ? `<a class="cartao linha" href="#/videos/${encodeURIComponent(mod)}"><span class="cresce">🎬 Vídeos dos gestos técnicos de ${esc(mod)}</span><span class="peq">›</span></a>` : ''}`;
    ecra.innerHTML = h;
  };
  desenhar();
  ecra.onclick = e => {
    if (e.target.closest('#crits button')) { ci = +e.target.closest('button').dataset.i; desenhar(); return; }
    const b = e.target.closest('.estados button'); if (!b) return;
    const aid = b.closest('.aluno').dataset.aid; const n = +b.dataset.n;
    const v = (porAluno[aid] ||= []);
    v[ci] = v[ci] === n ? null : n;
    if (!v.some(x => x)) delete porAluno[aid];
    marca('m', t.id, sem, mod, aid, ci); guardar(); desenhar();
  };
}

/* ---------- vídeos dos gestos técnicos ----------
   Vídeos sugeridos: leitor oficial do YouTube incorporado (youtube-nocookie), precisam de internet.
   Os meus vídeos: ligações (guardadas nos dados, vão nas cópias) ou ficheiros do aparelho
   (guardados só neste aparelho, na loja 'videos' do IndexedDB, funcionam sem internet). */
const MOD_VIDEOS = () => [...Object.keys(VIDEOS), 'Outros'];
// símbolo de cada modalidade (menu Vídeos e pastas do menu Docs)
const ICONE_MOD = { Futsal: '⚽', Futebol: '⚽', Basquetebol: '🏀', Andebol: '🤾', Voleibol: '🏐', Badminton: '🏸', 'Ginástica': '🤸', Atletismo: '🏃', 'Orientação': '🧭', Outros: '🎬' };
const iconeMod = m => ICONE_MOD[m] || (/^Dan/.test(m) ? '💃' : /Gin/.test(m) ? '🤸' : null);
function idYouTube(url) {
  const m = String(url || '').trim().match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/i);
  return m ? m[1] : null;
}
const FicheirosVideo = {
  listar() { return BD.pedido('videos', 'readonly', s => s.getAll()).then(l => l || []); },
  ler(id) { return BD.pedido('videos', 'readonly', s => s.get(id)); },
  pôr(v) { return BD.pedido('videos', 'readwrite', s => s.put(v, v.id)); },
  apagar(id) { return BD.pedido('videos', 'readwrite', s => s.delete(id)); },
};
const tamanho = b => b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`;
const miniatura = id => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
/* Partilhar no Google Classroom: botão oficial por URL (classroom.google.com/share).
   Abre o Classroom no browser com a conta do professor, que escolhe a turma e o tipo de publicação.
   A app não usa a API do Classroom nem guarda nenhuma conta. */
const ICONE_CLASSROOM = 'https://www.gstatic.com/classroom/logo_square_48.svg';
// Só o parâmetro url está documentado para o link direto; title/body faziam o Classroom perder o anexo.
const urlClassroom = url => `https://classroom.google.com/share?url=${encodeURIComponent(url)}`;
const dadosClassroom = (url, titulo, texto) => `href="${esc(urlClassroom(url))}" target="_blank" rel="noopener" data-cr-url="${esc(url)}" data-cr-tit="${esc(titulo || '')}" data-cr-txt="${esc(texto || '')}"`;
const botaoClassroom = (url, titulo, texto, rotulo = 'Partilhar no Classroom') =>
  `<a class="botao btn-classroom" ${dadosClassroom(url, titulo, texto)} title="Partilhar no Google Classroom"><img src="${ICONE_CLASSROOM}" alt="" onerror="this.remove()">${rotulo ? `<span>${esc(rotulo)}</span>` : ''}</a>`;
const iconeClassroom = (url, titulo, texto) =>
  `<a class="btn-classroom so-icone" ${dadosClassroom(url, titulo, texto)} aria-label="Partilhar no Google Classroom" title="Partilhar no Google Classroom"><img src="${ICONE_CLASSROOM}" alt="Classroom" onerror="this.replaceWith('Classroom')"></a>`;
/* No telemóvel o link classroom.google.com abre a app do Classroom, que ignora o link partilhado.
   Por isso, em ecrãs táteis com folha de partilha, enviamos o link pela folha de partilha do sistema
   (escolher "Classroom"); no computador abre o diálogo oficial no browser. */
const ehIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const ehTelemovel = () => !!navigator.share && matchMedia('(pointer: coarse)').matches;
document.addEventListener('click', e => {
  const a = e.target.closest('a.btn-classroom'); if (!a) return;
  const { crUrl: url, crTit: titulo, crTxt: texto } = a.dataset;
  e.preventDefault(); e.stopPropagation();
  const f = abrirFolha(`<div class="forte">Partilhar no Classroom</div>
    <p class="peq"><b>${esc(titulo || url)}</b></p>
    ${ehTelemovel() ? `<button class="prim" id="cr-app" style="width:100%">Partilhar com a app Classroom…</button>
      <p class="peq">Abre a folha de partilha: escolhe <b>Classroom</b>, depois a turma. O link vai como anexo.</p>` : ''}
    <a class="botao ${ehTelemovel() ? '' : 'prim'}" id="cr-web" href="${esc(urlClassroom(url))}" target="_blank" rel="noopener" style="display:block;text-align:center">Abrir o Classroom no browser</a>
    <p class="peq">No browser: escolhe a turma e o tipo (material, trabalho, aviso). O link aparece como anexo; o texto escreves lá.</p>
    ${texto ? `<label for="cr-txt">Texto sugerido</label><textarea id="cr-txt" rows="3" readonly>${esc(texto)}</textarea>` : ''}
    <div class="botoes"><button id="cr-copiar">Copiar link e texto</button><button id="cr-fechar">Fechar</button></div><p class="peq" id="cr-msg"></p>`);
  $('#cr-fechar', f).onclick = fecharFolha;
  $('#cr-web', f).addEventListener('click', () => setTimeout(fecharFolha, 300));
  $('#cr-copiar', f).onclick = () => navigator.clipboard?.writeText([texto, url].filter(Boolean).join('\n'))
    .then(() => { $('#cr-msg', f).textContent = 'Copiado. Cola no Classroom.'; }, () => { $('#cr-msg', f).textContent = url; });
  const ba = $('#cr-app', f);
  if (ba) ba.onclick = () => navigator.share({ url, title: titulo || undefined }).then(fecharFolha).catch(() => {});
}, true);
const hostDe = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
function tipoDoc(url) {
  const h = hostDe(url), u = String(url);
  if (/docs\.google\.com\/document/.test(u)) return 'Google Docs';
  if (/docs\.google\.com\/presentation/.test(u)) return 'Google Slides';
  if (/docs\.google\.com\/spreadsheets/.test(u)) return 'Google Sheets';
  if (/docs\.google\.com\/forms|forms\.gle/.test(u)) return 'Google Forms';
  if (/drive\.google\.com/.test(u)) return 'Google Drive';
  if (/\.pdf(\?|#|$)/i.test(u)) return 'PDF';
  return h;
}
const novoId = l => l + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
let urlObjetoVideo = null;
function libertarVideo() { if (urlObjetoVideo) { URL.revokeObjectURL(urlObjetoVideo); urlObjetoVideo = null; } }

function ecraVideos(ecra, mod) {
  if (!mod) {
    definirTopo('Vídeos e documentos', false);
    const meus = D.meusVideos || [], docs = D.meusDocs || [];
    let h = `<p class="peq">Vídeos dos gestos técnicos para mostrar aos alunos. Os sugeridos são do YouTube e precisam de internet. Os teus vídeos guardados no aparelho funcionam sem internet. Em cada modalidade podes também guardar links de documentos (Drive, Docs, PDF…). Vídeos e documentos com link podem ser partilhados no Google Classroom.</p>`;
    h += MOD_VIDEOS().map(m => {
      const n = (VIDEOS[m] || []).length, nm = meus.filter(v => v.mod === m).length, nd = docs.filter(d => d.mod === m).length;
      return `<a class="cartao linha" href="#/videos/${encodeURIComponent(m)}"><span class="mod-icone" aria-hidden="true">${iconeMod(m) || '🎬'}</span><div class="cresce"><div class="forte">${esc(m)}</div>
        <div class="peq"><span class="vid-n">${n ? `${n} vídeos sugeridos` : 'Sem sugestões'}${nm ? ` · ${nm} teus` : ''}</span>${nd ? ` · ${nd} ${nd === 1 ? 'documento' : 'documentos'}` : ''}</div></div><span class="peq">›</span></a>`;
    }).join('');
    ecra.innerHTML = h;
    // contar também os ficheiros guardados no aparelho
    FicheirosVideo.listar().then(fs => {
      if (!fs.length || !location.hash.match(/^#\/videos\/?$/)) return;
      ecra.querySelectorAll('a.cartao').forEach(a => {
        const m = decodeURIComponent(a.getAttribute('href').split('/')[2]);
        const n = meus.filter(v => v.mod === m).length + fs.filter(f => f.mod === m).length;
        const nm = (VIDEOS[m] || []).length;
        if (n) a.querySelector('.vid-n').textContent = `${nm ? `${nm} vídeos sugeridos` : 'Sem sugestões'} · ${n} teus`;
      });
    }).catch(() => {});
    return;
  }
  definirTopo(`${iconeMod(mod) ? iconeMod(mod) + ' ' : ''}${mod}`, true);
  const sug = VIDEOS[mod] || [];
  const desenhar = async () => {
    let ficheiros = [];
    try { ficheiros = (await FicheirosVideo.listar()).filter(f => f.mod === mod); } catch { }
    const links = (D.meusVideos || []).filter(v => v.mod === mod);
    let h = `<h2>Os meus vídeos</h2><div class="cartao">`;
    if (!links.length && !ficheiros.length) h += `<p class="peq">Ainda não tens vídeos teus nesta modalidade. Podes juntar um link (YouTube, Drive…) ou um vídeo do telemóvel, por exemplo uma demonstração gravada por ti.</p>`;
    for (const v of links) h += `<div class="aluno"><button class="vid-mini" data-link="${esc(v.id)}" aria-label="Ver">${idYouTube(v.url) ? `<img src="${miniatura(idYouTube(v.url))}" alt="" loading="lazy" onerror="this.remove()">` : ''}<span>▶</span></button>
      <div class="nome"><b>${esc(v.titulo)}</b><small style="color:var(--suave)">Link · ${esc(idYouTube(v.url) ? 'YouTube' : (() => { try { return new URL(v.url).hostname; } catch { return v.url; } })())}</small></div>
      ${iconeClassroom(v.url, v.titulo, `${mod}: ${v.titulo}`)}<button data-apagar-link="${esc(v.id)}" aria-label="Apagar">✕</button></div>`;
    for (const f of ficheiros) h += `<div class="aluno"><button class="vid-mini" data-fich="${esc(f.id)}" aria-label="Ver"><span>▶</span></button>
      <div class="nome"><b>${esc(f.titulo)}</b><small style="color:var(--suave)">Neste aparelho · ${tamanho(f.tam || 0)} · funciona sem internet · sem link para o Classroom</small></div>
      <button data-apagar-fich="${esc(f.id)}" aria-label="Apagar">✕</button></div>`;
    h += `<div class="botoes" style="align-items:center"><button id="add-link">+ Link</button><label class="botao">+ Vídeo do aparelho<input type="file" id="add-fich" accept="video/*" hidden></label></div></div>`;
    const docs = (D.meusDocs || []).filter(d => d.mod === mod);
    let docsF = [];
    try { docsF = (await FicheirosDoc.listar()).filter(x => !x.link && pastaDe(x) === mod); } catch { }
    h += `<h2>Documentos</h2><div class="cartao">`;
    for (const x of docsF) h += `<div class="aluno"><button class="vid-mini doc-mini" data-docf="${esc(x.id)}" aria-label="Abrir"><span>${iconeDoc(x.tipo, x.nome)}</span></button>
      <div class="nome"><b>${esc(x.titulo)}</b><small style="color:var(--suave)">${esc(nomeTipoFich(x))} · ${tamanho(x.tam || 0)} · neste aparelho</small></div></div>`;
    if (!docs.length && !docsF.length) h += `<p class="peq">Guarda aqui os links dos teus documentos desta modalidade (fichas, regulamentos, apresentações no Drive…) para os abrires ou partilhares no Classroom com um toque.</p>`;
    for (const d of docs) h += `<div class="aluno"><button class="vid-mini doc-mini" data-doc="${esc(d.id)}" aria-label="Abrir"><span>📄</span></button>
      <div class="nome"><b>${esc(d.titulo)}</b><small style="color:var(--suave)">${esc(tipoDoc(d.url))}${d.nota ? ` · ${esc(d.nota)}` : ''}</small></div>
      ${iconeClassroom(d.url, d.titulo, d.nota || `${mod}: ${d.titulo}`)}<button data-apagar-doc="${esc(d.id)}" aria-label="Apagar">✕</button></div>`;
    h += `<div class="botoes"><button id="add-doc">+ Link</button><label class="botao">+ Ficheiro<input type="file" id="add-docf" multiple hidden></label><a class="botao" href="#/docs/${encodeURIComponent(mod)}">Ver em Docs ›</a></div>
      <p class="peq">No Classroom escolhes a turma e se é material, trabalho ou aviso. Confirma que o documento está partilhado com os alunos (ex.: "Qualquer pessoa da aevm.pt com o link").</p></div>`;
    if (sug.length) {
      h += `<h2>Sugeridos</h2><p class="peq">Vídeos públicos do YouTube, vistos no leitor oficial. A fonte aparece em cada vídeo.${navigator.onLine ? '' : ' <b>Sem internet: os vídeos sugeridos não abrem.</b>'}</p>`;
      let sec = null;
      for (const [i, v] of sug.entries()) {
        if (v.s && v.s !== sec) { sec = v.s; h += `<div class="peq forte" style="margin:12px 4px 6px">${esc(sec)}</div>`; }
        h += `<div class="cartao vid-cartao" data-sug="${i}" role="button" tabindex="0"><div class="vid-mini grande"><img src="${miniatura(v.v)}" alt="" loading="lazy" onerror="this.remove()"><span>▶</span></div>
          <div class="cresce"><div class="forte">${esc(v.g)}</div><div class="peq">${esc(v.p)}</div><div class="peq vid-fonte">Fonte: ${esc(v.c)} (YouTube)</div></div></div>`;
      }
    }
    ecra.innerHTML = h;
  };
  desenhar();
  ecra.onclick = async e => {
    if (e.target.closest('a')) return;
    const b = e.target.closest('[data-sug], [data-link], [data-fich], [data-apagar-link], [data-apagar-fich], #add-link, [data-doc], [data-docf], [data-apagar-doc], #add-doc');
    if (!b) return;
    if (b.dataset.docf) return abrirDocFicheiro(b.dataset.docf);
    if (b.dataset.sug != null) { const v = sug[+b.dataset.sug]; return abrirVideoYT(v.v, v.g, `${v.c} (YouTube)`, v.p, mod); }
    if (b.dataset.doc) { const d = (D.meusDocs || []).find(x => x.id === b.dataset.doc); if (d) window.open(d.url, '_blank', 'noopener'); return; }
    if (b.dataset.apagarDoc) return confirmar('Apagar este documento da lista? (O ficheiro no Drive não é apagado.)', () => {
      D.meusDocs = D.meusDocs.filter(x => x.id !== b.dataset.apagarDoc);
      (D.docsApagados ||= []).push(b.dataset.apagarDoc); guardar(); desenhar();
    });
    if (b.id === 'add-doc') {
      const f = abrirFolha(`<div class="forte">Juntar um documento</div>
        <label for="dc-url">Link do documento</label><input id="dc-url" type="url" placeholder="https://docs.google.com/…" autocomplete="off">
        <label for="dc-tit">Título</label><input id="dc-tit" type="text" placeholder="Ex.: Ficha de regras do Voleibol">
        <label for="dc-nota">Texto para os alunos (opcional)</label><input id="dc-nota" type="text" placeholder="Ex.: Lê antes da próxima aula">
        <label for="dc-mod">Modalidade</label><select id="dc-mod">${MOD_VIDEOS().map(m => `<option ${m === mod ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>
        <p class="peq">No Drive: Partilhar › Copiar link. Os links vão nas cópias de segurança; o documento continua no Drive.</p>
        <p class="peq" id="dc-msg"></p><div class="botoes"><button id="nao">Cancelar</button><button class="prim" id="sim">Guardar</button></div>`);
      $('#nao', f).onclick = fecharFolha;
      $('#sim', f).onclick = () => {
        const url = $('#dc-url', f).value.trim();
        if (!/^https?:\/\/\S+$/i.test(url)) { $('#dc-msg', f).textContent = 'Escreve um endereço completo, começado por https://'; return; }
        (D.meusDocs ||= []).push({ id: novoId('d'), mod: $('#dc-mod', f).value, titulo: $('#dc-tit', f).value.trim() || tipoDoc(url), nota: $('#dc-nota', f).value.trim(), url, criado: new Date().toISOString() });
        guardar(); fecharFolha(); desenhar();
      };
      setTimeout(() => $('#dc-url', f)?.focus(), 50);
      return;
    }
    if (b.dataset.link) {
      const v = D.meusVideos.find(x => x.id === b.dataset.link); if (!v) return;
      const yt = idYouTube(v.url);
      return yt ? abrirVideoYT(yt, v.titulo, 'O teu link (YouTube)', null, mod) : window.open(v.url, '_blank', 'noopener');
    }
    if (b.dataset.fich) {
      const f = await FicheirosVideo.ler(b.dataset.fich); if (!f) return;
      libertarVideo(); urlObjetoVideo = URL.createObjectURL(f.blob);
      const fl = abrirFolha(`<div class="forte">${esc(f.titulo)}</div><video class="vid-leitor" src="${urlObjetoVideo}" controls playsinline autoplay></video>
        <div class="botoes"><button id="vid-ecra">Ecrã inteiro</button><button id="vid-enviar" hidden>Enviar…</button><button id="vid-fechar">Fechar</button></div>
        <p class="peq">Este vídeo está só neste aparelho e não tem link, por isso não há botão do Classroom. Para o partilhar: ${navigator.canShare ? 'usa "Enviar…" e escolhe a app Classroom (ou o Drive), ou ' : ''}põe-no no Drive e junta o link em "+ Link".</p>`);
      fl.firstElementChild.classList.add('painel-video');
      const vid = $('video', fl);
      try {
        const fx = new File([f.blob], (f.titulo || 'video').replace(/[\\/:*?"<>|]/g, '') + '.' + ((f.tipo || 'video/mp4').split('/')[1] || 'mp4').replace('quicktime', 'mov'), { type: f.tipo || 'video/mp4' });
        if (navigator.canShare?.({ files: [fx] })) {
          const be = $('#vid-enviar', fl); be.hidden = false;
          be.onclick = () => navigator.share({ files: [fx], title: f.titulo }).catch(() => {});
        }
      } catch { }
      $('#vid-ecra', fl).onclick = () => (vid.requestFullscreen ? vid.requestFullscreen() : vid.webkitEnterFullscreen?.());
      $('#vid-fechar', fl).onclick = () => { fecharFolha(); libertarVideo(); };
      return;
    }
    if (b.dataset.apagarLink) return confirmar('Apagar este link da lista?', () => {
      D.meusVideos = D.meusVideos.filter(x => x.id !== b.dataset.apagarLink);
      (D.videosApagados ||= []).push(b.dataset.apagarLink); guardar(); desenhar();
    });
    if (b.dataset.apagarFich) return confirmar('Apagar este vídeo do aparelho? Não pode ser recuperado.', async () => { await FicheirosVideo.apagar(b.dataset.apagarFich); desenhar(); });
    if (b.id === 'add-link') {
      const f = abrirFolha(`<div class="forte">Juntar um link</div>
        <label for="lk-url">Endereço do vídeo</label><input id="lk-url" type="url" placeholder="https://youtu.be/…" autocomplete="off">
        <label for="lk-tit">Título (gesto técnico)</label><input id="lk-tit" type="text" placeholder="Ex.: Lançamento na passada">
        <label for="lk-mod">Modalidade</label><select id="lk-mod">${MOD_VIDEOS().map(m => `<option ${m === mod ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>
        <p class="peq">Links do YouTube abrem dentro da app. Outros (Drive, Vimeo…) abrem numa nova janela. Os links vão nas cópias de segurança.</p>
        <p class="peq" id="lk-msg"></p><div class="botoes"><button id="nao">Cancelar</button><button class="prim" id="sim">Guardar</button></div>`);
      $('#nao', f).onclick = fecharFolha;
      $('#sim', f).onclick = () => {
        const url = $('#lk-url', f).value.trim();
        if (!/^https?:\/\/\S+$/i.test(url)) { $('#lk-msg', f).textContent = 'Escreve um endereço completo, começado por https://'; return; }
        const titulo = $('#lk-tit', f).value.trim() || (idYouTube(url) ? 'Vídeo do YouTube' : 'Vídeo');
        (D.meusVideos ||= []).push({ id: 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), mod: $('#lk-mod', f).value, titulo, url, criado: new Date().toISOString() });
        guardar(); fecharFolha(); desenhar();
      };
      setTimeout(() => $('#lk-url', f)?.focus(), 50);
    }
  };
  ecra.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-sug]')) { e.preventDefault(); e.target.click(); } };
  ecra.onchange = async e => {
    if (e.target.id === 'add-docf') { const l = [...e.target.files]; e.target.value = ''; return adicionarFicheirosDoc(l, mod, desenhar); }
    if (e.target.id !== 'add-fich') return;
    const fich = e.target.files[0]; e.target.value = ''; if (!fich) return;
    const tit = fich.name.replace(/\.[^.]+$/, '');
    const f = abrirFolha(`<div class="forte">Guardar vídeo no aparelho</div>
      <p class="peq">${esc(fich.name)} · ${tamanho(fich.size)}. Fica guardado só neste aparelho e funciona sem internet. Não vai nas cópias de segurança.${fich.size > 300e6 ? ' <b>É um vídeo grande: pode ocupar muito espaço.</b>' : ''}</p>
      <label for="fc-tit">Título (gesto técnico)</label><input id="fc-tit" type="text" value="${esc(tit)}">
      <label for="fc-mod">Modalidade</label><select id="fc-mod">${MOD_VIDEOS().map(m => `<option ${m === mod ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>
      <p class="peq" id="fc-msg"></p><div class="botoes"><button id="nao">Cancelar</button><button class="prim" id="sim">Guardar</button></div>`);
    $('#nao', f).onclick = fecharFolha;
    $('#sim', f).onclick = async () => {
      $('#sim', f).disabled = true; $('#fc-msg', f).textContent = 'A guardar…';
      try {
        await FicheirosVideo.pôr({ id: 'f' + Date.now().toString(36), mod: $('#fc-mod', f).value, titulo: $('#fc-tit', f).value.trim() || tit, tam: fich.size, tipo: fich.type, blob: fich, criado: new Date().toISOString() });
        protegerArmazenamento(); fecharFolha(); desenhar();
      } catch (err) { $('#sim', f).disabled = false; $('#fc-msg', f).textContent = 'Não foi possível guardar (falta de espaço?): ' + err.message; }
    };
  };
}
function abrirVideoYT(id, titulo, fonte, pontos, mod) {
  const url = `https://www.youtube.com/watch?v=${id}`;
  const corpo = navigator.onLine
    ? `<div class="vid-moldura"><iframe src="https://www.youtube-nocookie.com/embed/${id}?rel=0&playsinline=1&modestbranding=1" title="${esc(titulo)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`
    : `<p class="cartao peq">Sem ligação à internet. Este vídeo só abre com internet. Para usar no pavilhão sem rede, grava ou guarda o teu próprio vídeo em "Os meus vídeos".</p>`;
  const f = abrirFolha(`<div class="forte">${esc(titulo)}</div>${corpo}
    ${pontos ? `<p class="peq"><b>Pontos-chave:</b> ${esc(pontos)}</p>` : ''}
    <p class="peq vid-fonte">Fonte: ${esc(fonte)}</p>
    <div class="botoes">${botaoClassroom(url, titulo, [mod ? `${mod}: ${titulo}` : titulo, pontos ? `Pontos-chave: ${pontos}` : '', `Fonte: ${fonte}`].filter(Boolean).join('\n'))}<a class="botao" href="${url}" target="_blank" rel="noopener">Abrir no YouTube</a><button id="vid-fechar">Fechar</button></div>`);
  f.firstElementChild.classList.add('painel-video');
  $('#vid-fechar', f).onclick = fecharFolha;
}

/* ---------- Docs: documentos e fotos do professor ----------
   Ficheiros (fotos, PDF, Word, Excel… vindos das Fotos, da app Ficheiros, do Google Drive ou de anexos
   de emails guardados em Ficheiros): ficam só neste aparelho, na loja 'docs' do IndexedDB, e abrem sem
   internet. Não vão na cópia de segurança (JSON); "Guardar todos" envia-os de uma vez para Ficheiros/Drive.
   Links (Drive, Docs, Sheets…): ficam em D.meusDocs e vão nas cópias. O campo mod é a pasta: quando a pasta
   é uma modalidade, o documento aparece também em Vídeos › modalidade › Documentos.
   No Android, a app instalada recebe ficheiros e links partilhados por outras apps (share_target no
   manifesto, tratado no sw.js): ficam na pasta "Recebidos". O iPhone não permite isso a apps web. */
const FicheirosDoc = {
  listar() { return BD.pedido('docs', 'readonly', s => s.getAll()).then(l => l || []); },
  ler(id) { return BD.pedido('docs', 'readonly', s => s.get(id)); },
  pôr(v) { return BD.pedido('docs', 'readwrite', s => s.put(v, v.id)); },
  apagar(id) { return BD.pedido('docs', 'readwrite', s => s.delete(id)); },
};
const PASTA_RECEBIDOS = 'Recebidos';
const pastaDe = x => x.pasta || x.mod || 'Geral';
const semExt = n => String(n || '').replace(/\.[^.]+$/, '');
function pastasSugeridas(extra = []) {
  const turmas = D ? turmasDoAno(D.config.anoAtivo).map(t => t.nome) : [];
  return [...new Set(['Geral', ...turmas, ...MOD_VIDEOS().filter(m => m !== 'Outros'), 'Critérios e planificações', ...extra.filter(Boolean)])];
}
function iconeDoc(tipo = '', nome = '') {
  if (/^image\//.test(tipo) || /\.(jpe?g|png|heic|gif|webp)$/i.test(nome)) return '🖼️';
  if (/^video\//.test(tipo)) return '🎞️';
  if (/pdf/.test(tipo) || /\.pdf$/i.test(nome)) return '📕';
  if (/sheet|excel|csv/.test(tipo) || /\.(xlsx?|xlsm|csv|ods|numbers)$/i.test(nome)) return '📊';
  if (/presentation|powerpoint/.test(tipo) || /\.(pptx?|odp|key)$/i.test(nome)) return '📽️';
  if (/word|document|text/.test(tipo) || /\.(docx?|odt|txt|rtf|pages)$/i.test(nome)) return '📝';
  return '📄';
}
function iconeLink(url) {
  const u = String(url);
  if (/docs\.google\.com\/spreadsheets/.test(u)) return '📊';
  if (/docs\.google\.com\/presentation/.test(u)) return '📽️';
  if (/docs\.google\.com\/forms|forms\.gle/.test(u)) return '📋';
  if (/docs\.google\.com\/document/.test(u)) return '📝';
  if (/\.pdf(\?|#|$)/i.test(u)) return '📕';
  return '🔗';
}
function nomeTipoFich(f) {
  const ext = (String(f.nome || '').match(/\.([^.]+)$/) || [])[1];
  if (/^image\//.test(f.tipo || '')) return 'Foto';
  if (/^video\//.test(f.tipo || '')) return 'Vídeo';
  return ext ? ext.toUpperCase() : 'Ficheiro';
}
function ficheiroDe(f) {
  const nome = f.nome || ((f.titulo || 'documento').replace(/[\\/:*?"<>|]/g, '') + '.' + ((f.tipo || '').split('/')[1] || 'bin'));
  return new File([f.blob], nome, { type: f.tipo || 'application/octet-stream' });
}
function descarregar(blob, nome) {
  const url = URL.createObjectURL(blob);
  const ln = document.createElement('a'); ln.href = url; ln.download = nome;
  document.body.appendChild(ln); ln.click(); ln.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
}
// Links partilhados no Android chegam pelo sw.js à loja 'docs' (com link: true); passam para D.meusDocs.
async function recolherLinksRecebidos() {
  if (!D) return 0;
  let n = 0;
  try {
    for (const x of await FicheirosDoc.listar()) {
      if (!x.link) continue;
      if (!(D.meusDocs ||= []).some(d => d.url === x.url && d.mod === PASTA_RECEBIDOS))
        D.meusDocs.push({ id: novoId('d'), mod: PASTA_RECEBIDOS, titulo: x.titulo || tipoDoc(x.url), nota: '', url: x.url, criado: x.criado || new Date().toISOString() });
      await FicheirosDoc.apagar(x.id); n++;
    }
  } catch (e) { console.error(e); }
  if (n) guardar();
  return n;
}
function campoPasta(pref, valor, extra = []) {
  const ops = pastasSugeridas([valor, ...extra]);
  return `<label for="${pref}-pasta">Pasta</label><select id="${pref}-pasta">${ops.map(o => `<option ${o === valor ? 'selected' : ''}>${esc(o)}</option>`).join('')}<option value="__nova">＋ Nova pasta…</option></select>
    <input id="${pref}-nova" type="text" placeholder="Nome da nova pasta" hidden>`;
}
function ligarCampoPasta(f, pref) {
  const s = $(`#${pref}-pasta`, f), n = $(`#${pref}-nova`, f);
  s.onchange = () => { n.hidden = s.value !== '__nova'; if (!n.hidden) n.focus(); };
  return () => s.value === '__nova' ? (n.value.trim() || 'Geral') : s.value;
}
/* Visualizador dentro da app para Word (.docx), Excel (.xlsx/.xls/.ods/.csv) e texto.
   No iPhone, a app instalada não consegue abrir ficheiros numa janela nova nem descarregá-los,
   por isso estes documentos são mostrados aqui (só o texto e as tabelas, sem a formatação toda). */
const ehDocx = f => /wordprocessingml/.test(f.tipo || '') || /\.docx$/i.test(f.nome || '');
const ehFolha = f => /sheet|excel|ms-excel|opendocument\.spreadsheet/.test(f.tipo || '') || /\.(xlsx|xlsm|xls|ods)$/i.test(f.nome || '');
const ehTexto = f => /^text\//.test(f.tipo || '') || /\.(txt|csv)$/i.test(f.nome || '');
const podeVerNaApp = f => ehDocx(f) || ehFolha(f) || ehTexto(f);
function docxParaHtml(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const filhos = (el, nome) => [...el.childNodes].filter(n => n.localName === nome);
  const attr = (el, nome) => el?.getAttributeNS?.('http://schemas.openxmlformats.org/wordprocessingml/2006/main', nome) ?? el?.getAttribute?.('w:' + nome);
  const ligado = el => el && !['0', 'false', 'none'].includes(attr(el, 'val') || '');
  const run = r => {
    const pr = filhos(r, 'rPr')[0];
    let t = '';
    for (const n of r.childNodes) {
      if (n.localName === 't') t += esc(n.textContent);
      else if (n.localName === 'tab') t += ' ';
      else if (n.localName === 'br' || n.localName === 'cr') t += '<br>';
    }
    if (!t) return '';
    if (pr && ligado(filhos(pr, 'b')[0])) t = `<b>${t}</b>`;
    if (pr && ligado(filhos(pr, 'i')[0])) t = `<i>${t}</i>`;
    if (pr && ligado(filhos(pr, 'u')[0])) t = `<u>${t}</u>`;
    return t;
  };
  const runs = el => [...el.childNodes].map(n => n.localName === 'r' ? run(n) : ['hyperlink', 'ins', 'smartTag', 'sdt', 'sdtContent', 'fldSimple'].includes(n.localName) ? runs(n) : '').join('');
  const par = p => {
    const est = attr(filhos(filhos(p, 'pPr')[0] || p, 'pStyle')[0], 'val') || '';
    const h = runs(p);
    if (/^(Heading|Ttulo|Title|Titulo)/i.test(est)) return `<h3>${h}</h3>`;
    return `<p>${h || '&nbsp;'}</p>`;
  };
  const tabela = tb => `<div class="doc-tabela"><table>${filhos(tb, 'tr').map(tr => `<tr>${filhos(tr, 'tc').map(tc => {
    const pr = filhos(tc, 'tcPr')[0], span = +attr(filhos(pr || tc, 'gridSpan')[0], 'val') || 1;
    return `<td${span > 1 ? ` colspan="${span}"` : ''}>${bloco(tc)}</td>`;
  }).join('')}</tr>`).join('')}</table></div>`;
  const bloco = el => [...el.childNodes].map(n => n.localName === 'p' ? par(n) : n.localName === 'tbl' ? tabela(n) : n.localName === 'sdt' ? bloco(filhos(n, 'sdtContent')[0] || n) : '').join('');
  const corpo = doc.getElementsByTagNameNS('*', 'body')[0];
  return corpo ? bloco(corpo) : '';
}
async function htmlDoFicheiro(f) {
  if (ehTexto(f) && !/\.csv$/i.test(f.nome || '')) return `<pre>${esc(await f.blob.text())}</pre>`;
  await carregarXLSX();
  const dados = new Uint8Array(await f.blob.arrayBuffer());
  if (ehDocx(f)) {
    const zip = XLSX.CFB.read(dados, { type: 'array' });
    const e = XLSX.CFB.find(zip, '/word/document.xml');
    if (!e) throw new Error('não encontrei o texto do documento');
    return docxParaHtml(new TextDecoder().decode(e.content));
  }
  const wb = XLSX.read(dados, { type: 'array' });
  return wb.SheetNames.map((n, i) => `<section class="folha-xl" data-folha="${i}" data-nome="${esc(n)}">${wb.SheetNames.length > 1 ? `<h3>${esc(n)}</h3>` : ''}<div class="doc-tabela">${XLSX.utils.sheet_to_html(wb.Sheets[n], { header: '', footer: '' })}</div></section>`).join('');
}
let urlObjetoDoc = null;
function libertarDoc() { if (urlObjetoDoc) { URL.revokeObjectURL(urlObjetoDoc); urlObjetoDoc = null; } }
/* Visor de ecrã inteiro (fotos, PDF, Word, Excel, texto): mostra o documento todo, ajustado à largura
   do ecrã, com botões para aumentar/diminuir. Os PDF são desenhados página a página com o pdf.js
   (pasta pdfjs/, só carregado quando é preciso), porque no iPhone um PDF dentro da app só mostra a 1.ª página. */
const ehPdfF = f => /pdf/.test(f.tipo || '') || /\.pdf$/i.test(f.nome || '');
const ehImagemF = f => /^image\//.test(f.tipo || '') || /\.(jpe?g|png|gif|webp)$/i.test(f.nome || '');
const abreNoVisor = f => ehPdfF(f) || ehImagemF(f) || podeVerNaApp(f);
let pdfjs = null;
async function carregarPdfjs() {
  if (pdfjs) return pdfjs;
  pdfjs = await import('./pdfjs/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs/pdf.worker.min.mjs', location.href).href;
  return pdfjs;
}
function fecharVisor() { const v = $('#visor'); if (!v) return; v.remove(); document.body.classList.remove('com-visor'); libertarDoc(); }
async function abrirVisor(f) {
  fecharFolha(); fecharVisor();
  libertarDoc(); urlObjetoDoc = URL.createObjectURL(f.blob);
  const fx = ficheiroDe(f);
  let podeEnviar = false; try { podeEnviar = !!navigator.canShare?.({ files: [fx] }); } catch { }
  const v = document.createElement('div'); v.id = 'visor'; v.setAttribute('role', 'dialog'); v.setAttribute('aria-label', f.titulo);
  v.innerHTML = `<div class="visor-topo"><button id="vs-fechar" aria-label="Fechar">✕</button><div class="visor-tit">${esc(f.titulo)}</div>
      <button id="vs-menos" aria-label="Diminuir">−</button><button id="vs-mais" aria-label="Aumentar">+</button>
      ${podeEnviar ? '<button id="vs-enviar">Enviar…</button>' : '<button id="vs-desc">Descarregar</button>'}</div>
    <div class="visor-corpo"><div class="visor-conteudo"><p class="peq" style="padding:16px">A abrir…</p></div></div>`;
  document.body.appendChild(v); document.body.classList.add('com-visor');
  const corpo = $('.visor-corpo', v), cont = $('.visor-conteudo', v);
  $('#vs-fechar', v).onclick = fecharVisor;
  const be = $('#vs-enviar', v); if (be) be.onclick = () => navigator.share({ files: [fx], title: f.titulo }).catch(() => {});
  const bd = $('#vs-desc', v); if (bd) bd.onclick = () => descarregar(f.blob, fx.name);
  let zoom = 1, base = 1;
  const aplicar = () => { cont.style.zoom = String(base * zoom); };
  $('#vs-menos', v).onclick = () => { zoom = Math.max(0.5, zoom / 1.25); aplicar(); };
  $('#vs-mais', v).onclick = () => { zoom = Math.min(5, zoom * 1.25); aplicar(); };
  const largura = () => corpo.clientWidth - 16;
  try {
    if (ehImagemF(f)) {
      cont.innerHTML = `<img src="${urlObjetoDoc}" alt="${esc(f.titulo)}" style="display:block;width:${largura()}px;height:auto">`;
    } else if (ehPdfF(f)) {
      const lib = await carregarPdfjs();
      const pdf = await lib.getDocument({ data: new Uint8Array(await f.blob.arrayBuffer()), isEvalSupported: false }).promise;
      cont.innerHTML = '';
      const w = largura(), dpr = Math.min(3, (window.devicePixelRatio || 1) * 1.5);
      for (let n = 1; n <= pdf.numPages; n++) {
        if (!document.body.contains(v)) return;
        const pg = await pdf.getPage(n);
        const vp1 = pg.getViewport({ scale: 1 }), escala = w / vp1.width, vp = pg.getViewport({ scale: escala * dpr });
        const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
        c.style.width = `${w}px`; c.style.height = `${vp.height / dpr}px`; c.className = 'visor-pagina';
        cont.appendChild(c);
        await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      }
    } else {
      const w = largura();
      cont.innerHTML = `<div class="doc-html visor-html">${await htmlDoFicheiro(f) || '<p class="peq">O documento parece vazio.</p>'}</div>`;
      // ajustar à largura do ecrã: tabelas largas (ex.: calendário com 12 meses) ficam todas visíveis;
      // folhas de Excel muito largas ficam no mínimo a 40% (desliza para o lado para ver o resto)
      const ajustar = () => {
        cont.style.width = `${w}px`; zoom = 1;
        const larg = Math.max(cont.scrollWidth, ...[...cont.querySelectorAll('table')].filter(t => t.offsetParent).map(t => t.offsetWidth + 30));
        if (larg > w) cont.style.width = `${larg}px`;
        base = larg > w ? Math.max(0.4, w / larg) : 1; aplicar(); corpo.scrollTo(0, 0);
      };
      const folhas = [...cont.querySelectorAll('.folha-xl')];
      if (folhas.length > 1) {
        const sep = document.createElement('div'); sep.className = 'visor-folhas chips';
        sep.innerHTML = folhas.map((s, i) => `<button data-i="${i}" class="${i ? '' : 'on'}">${esc(s.dataset.nome)}</button>`).join('');
        corpo.before(sep);
        const mostrar = i => { folhas.forEach((s, j) => { s.hidden = j !== i; }); sep.querySelectorAll('button').forEach((b, j) => b.classList.toggle('on', j === i)); ajustar(); };
        sep.onclick = e => { const b = e.target.closest('button'); if (b) mostrar(+b.dataset.i); };
        mostrar(0);
      } else ajustar();
    }
  } catch (err) {
    console.error(err);
    const perdido = /NotReadable|NotFound|can ?not be found|could not be read/i.test(`${err.name} ${err.message}`);
    cont.innerHTML = perdido
      ? `<p class="peq" style="padding:16px"><b>O iPhone já não deixa ler este ficheiro</b> (ficou guardado só como referência a uma cópia temporária, que o sistema apagou). Apaga-o em Docs (⋯ › Apagar) e volta a carregá-lo: a partir da versão 0.19.4 fica guardado o conteúdo e isto deixa de acontecer.</p>`
      : `<p class="peq" style="padding:16px">Não foi possível mostrar este documento (${esc(err.message)}).${podeEnviar ? ' Toca em "Enviar…" para o abrir no Word ou noutra app.' : ''}</p>`;
  }
}
async function abrirDocFicheiro(id) {
  const f = await FicheirosDoc.ler(id); if (!f) return;
  if (abreNoVisor(f)) return abrirVisor(f);
  libertarDoc(); urlObjetoDoc = URL.createObjectURL(f.blob);
  const tipo = f.tipo || '', ehPdf = /pdf/.test(tipo) || /\.pdf$/i.test(f.nome || '');
  const prev = /^image\//.test(tipo) ? `<img class="doc-prev" src="${urlObjetoDoc}" alt="${esc(f.titulo)}">`
    : /^video\//.test(tipo) ? `<video class="vid-leitor" src="${urlObjetoDoc}" controls playsinline></video>`
    : ehPdf ? `<iframe class="doc-pdf" src="${urlObjetoDoc}" title="${esc(f.titulo)}"></iframe>`
    : podeVerNaApp(f) ? '<div class="doc-html" id="dc-html"><p class="peq">A abrir…</p></div>' : '';
  const fx = ficheiroDe(f);
  let podeEnviar = false; try { podeEnviar = !!navigator.canShare?.({ files: [fx] }); } catch { }
  const fl = abrirFolha(`<div class="forte">${esc(f.titulo)}</div><div class="peq">${esc(f.nome || '')} · ${tamanho(f.tam || 0)} · pasta ${esc(pastaDe(f))}</div>${prev}
    ${prev ? '' : `<p class="peq">Este tipo de ficheiro não se mostra dentro da app. ${podeEnviar ? 'Toca em "Abrir noutra app…" e escolhe, por exemplo, Word, PowerPoint, Drive ou "Guardar em Ficheiros".' : 'Usa "Abrir" ou "Descarregar".'}</p>`}
    <div class="botoes">${podeEnviar ? `<button class="${prev ? '' : 'prim'}" id="dc-enviar">${prev ? 'Enviar…' : 'Abrir noutra app…'}</button>` : ''}<a class="botao ${podeEnviar ? '' : 'prim'}" href="${urlObjetoDoc}" target="_blank" rel="noopener" ${ehIOS() && podeEnviar ? 'hidden' : ''}>Abrir</a>
      <button id="dc-desc">Descarregar</button><button id="dc-fechar">Fechar</button></div>
    ${podeEnviar ? '<p class="peq">"Enviar…" abre a folha de partilha: Classroom, Gmail, Drive, Guardar em Ficheiros, ou abrir noutra app.</p>' : ''}`);
  if (prev) fl.firstElementChild.classList.add('painel-video');
  if (podeVerNaApp(f)) htmlDoFicheiro(f).then(h => { const el = $('#dc-html', fl); if (el) el.innerHTML = h || '<p class="peq">O documento parece vazio.</p>'; })
    .catch(err => { const el = $('#dc-html', fl); if (el) el.innerHTML = `<p class="peq">Não foi possível mostrar o documento aqui (${esc(err.message)}). ${podeEnviar ? 'Usa "Enviar…" para o abrir no Word ou noutra app.' : ''}</p>`; });
  const be = $('#dc-enviar', fl); if (be) be.onclick = () => navigator.share({ files: [fx], title: f.titulo }).catch(() => {});
  $('#dc-desc', fl).onclick = () => descarregar(f.blob, fx.name);
  $('#dc-fechar', fl).onclick = () => { fecharFolha(); libertarDoc(); };
}
/* No iPhone, um ficheiro escolhido guardado tal como vem do seletor pode deixar de se conseguir ler
   mais tarde (o Safari guarda só uma referência a uma cópia temporária). Até 150 MB guardamos o conteúdo. */
async function copiaSegura(x) {
  if (x.size > 150e6) return x;
  try { return new Blob([await x.arrayBuffer()], { type: x.type || '' }); } catch { return x; }
}
// Guarda ficheiros escolhidos (input type=file) na loja 'docs'. depois() redesenha o ecrã.
function adicionarFicheirosDoc(lista, pastaInicial, depois) {
  lista = [...lista]; if (!lista.length) return;
  const total = lista.reduce((n, x) => n + x.size, 0), um = lista.length === 1;
  const agora = new Date().toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' });
  const tituloDe = x => /^(image|img_|pxl_|photo|foto|dsc)/i.test(x.name) && /^image\//.test(x.type) ? `Foto ${agora}` : semExt(x.name);
  const f = abrirFolha(`<div class="forte">Guardar ${um ? 'documento' : lista.length + ' documentos'} no aparelho</div>
    <p class="peq">${lista.slice(0, 8).map(x => `${esc(x.name)} · ${tamanho(x.size)}`).join('<br>')}${lista.length > 8 ? `<br>… e mais ${lista.length - 8}` : ''}</p>
    ${um ? `<label for="ad-tit">Título</label><input id="ad-tit" type="text" value="${esc(tituloDe(lista[0]))}">` : ''}
    ${campoPasta('ad', pastaInicial || 'Geral')}
    <p class="peq">Ficam guardados só neste aparelho e abrem sem internet. Não vão na cópia de segurança dos dados: em Docs, "Guardar todos" copia-os para a Drive ou para Ficheiros.${total > 200e6 ? ' <b>São ficheiros grandes: podem ocupar muito espaço.</b>' : ''}</p>
    <p class="peq" id="ad-msg"></p><div class="botoes"><button id="nao">Cancelar</button><button class="prim" id="sim">Guardar</button></div>`);
  const pasta = ligarCampoPasta(f, 'ad');
  $('#nao', f).onclick = fecharFolha;
  $('#sim', f).onclick = async () => {
    $('#sim', f).disabled = true; $('#ad-msg', f).textContent = 'A guardar…';
    try {
      const p = pasta(), criado = new Date().toISOString();
      for (const [i, x] of lista.entries())
        await FicheirosDoc.pôr({ id: novoId('x'), pasta: p, titulo: (um && $('#ad-tit', f).value.trim()) || tituloDe(x), nome: x.name, tipo: x.type || '', tam: x.size, blob: await copiaSegura(x), criado: new Date(Date.parse(criado) + i).toISOString() });
      protegerArmazenamento(); fecharFolha(); depois?.();
    } catch (err) { $('#sim', f).disabled = false; $('#ad-msg', f).textContent = 'Não foi possível guardar (falta de espaço?): ' + err.message; }
  };
}
function juntarLinkDoc(pastaInicial, depois) {
  const f = abrirFolha(`<div class="forte">Guardar o link de um documento</div>
    <label for="lkd-url">Link</label><input id="lkd-url" type="url" placeholder="https://drive.google.com/…" autocomplete="off">
    <label for="lkd-tit">Título</label><input id="lkd-tit" type="text" placeholder="Ex.: Regulamento do Corta-Mato">
    <label for="lkd-nota">Texto para os alunos (opcional)</label><input id="lkd-nota" type="text" placeholder="Ex.: Lê antes da próxima aula">
    ${campoPasta('lkd', pastaInicial || 'Geral')}
    <p class="peq">No Drive: Partilhar › Copiar link. O documento continua no Drive (sempre atualizado) e precisa de internet para abrir. Os links vão nas cópias de segurança.</p>
    <p class="peq" id="lkd-msg"></p><div class="botoes"><button id="nao">Cancelar</button><button class="prim" id="sim">Guardar</button></div>`);
  const pasta = ligarCampoPasta(f, 'lkd');
  $('#nao', f).onclick = fecharFolha;
  $('#sim', f).onclick = () => {
    const url = $('#lkd-url', f).value.trim();
    if (!/^https?:\/\/\S+$/i.test(url)) { $('#lkd-msg', f).textContent = 'Escreve um endereço completo, começado por https://'; return; }
    (D.meusDocs ||= []).push({ id: novoId('d'), mod: pasta(), titulo: $('#lkd-tit', f).value.trim() || tipoDoc(url), nota: $('#lkd-nota', f).value.trim(), url, criado: new Date().toISOString() });
    guardar(); fecharFolha(); depois?.();
  };
  setTimeout(() => $('#lkd-url', f)?.focus(), 50);
}
async function opcoesDoc(k, id, depois, extraPastas) {
  const ehF = k === 'f';
  const x = ehF ? await FicheirosDoc.ler(id) : (D.meusDocs || []).find(d => d.id === id); if (!x) return;
  const f = abrirFolha(`<div class="forte">Editar</div>
    <label for="op-tit">Título</label><input id="op-tit" type="text" value="${esc(x.titulo)}">
    ${ehF ? '' : `<label for="op-url">Link</label><input id="op-url" type="url" value="${esc(x.url)}">
      <label for="op-nota">Texto para os alunos (opcional)</label><input id="op-nota" type="text" value="${esc(x.nota || '')}">`}
    ${campoPasta('op', pastaDe(x), extraPastas)}
    <p class="peq" id="op-msg"></p>
    <div class="botoes"><button class="perigo" id="op-apagar">Apagar</button><button id="nao">Cancelar</button><button class="prim" id="sim">Guardar</button></div>`);
  const pasta = ligarCampoPasta(f, 'op');
  $('#nao', f).onclick = fecharFolha;
  $('#sim', f).onclick = async () => {
    const titulo = $('#op-tit', f).value.trim() || x.titulo;
    if (ehF) { await FicheirosDoc.pôr({ ...x, titulo, pasta: pasta() }); }
    else {
      const url = $('#op-url', f).value.trim();
      if (!/^https?:\/\/\S+$/i.test(url)) { $('#op-msg', f).textContent = 'Escreve um endereço completo, começado por https://'; return; }
      Object.assign(x, { titulo, url, nota: $('#op-nota', f).value.trim(), mod: pasta() }); guardar();
    }
    fecharFolha(); depois?.();
  };
  $('#op-apagar', f).onclick = () => confirmar(ehF ? 'Apagar este ficheiro do aparelho? Não pode ser recuperado (a não ser que o tenhas guardado noutro sítio).' : 'Apagar este link da lista? (O documento no Drive não é apagado.)', async () => {
    if (ehF) await FicheirosDoc.apagar(id);
    else { D.meusDocs = D.meusDocs.filter(d => d.id !== id); (D.docsApagados ||= []).push(id); guardar(); }
    depois?.();
  });
}
async function guardarTodosDocs(fich, msg) {
  if (!fich.length) return;
  const files = fich.map(ficheiroDe);
  try {
    if (navigator.canShare?.({ files })) { await navigator.share({ files, title: 'Docs do Caderno EF' }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  msg.textContent = `A descarregar ${files.length} ficheiros…`;
  files.forEach((fx, i) => setTimeout(() => descarregar(fx, fx.name), i * 500));
}
function ecraDocs(ecra, pasta) {
  definirTopo(pasta ? `Docs · ${pasta}` : 'Docs', !!pasta);
  const entrada = `<div class="cartao"><div class="botoes doc-acoes">
      <label class="botao">📷 Fotos<input type="file" id="docs-fotos" accept="image/*,video/*" multiple hidden></label>
      <label class="botao">📄 Ficheiros<input type="file" id="docs-fich" multiple hidden></label>
      <button id="docs-link">🔗 Link do Drive</button></div>
    <p class="peq">"Ficheiros" abre a app Ficheiros do telemóvel, onde estão o Google Drive e os anexos de emails que guardaste. Fica uma cópia no aparelho, que abre sem internet. Com "Link" o documento fica no Drive.</p></div>`;
  ecra.innerHTML = pasta ? `${entrada}<div id="docs-lista"><p class="peq">A carregar…</p></div>`
    : `${entrada}
    <details class="cartao ajuda"><summary class="forte">Como trazer documentos do Drive, das fotos e dos emails</summary>
      <p class="peq"><b>Fotos:</b> toca em "Fotos" e escolhe uma ou várias (ou tira uma foto na hora).</p>
      <p class="peq"><b>Google Drive:</b> toca em "Ficheiros" › Procurar › Drive. No iPhone, se o Drive não aparecer: Procurar › ⋯ › Editar e ativa o Drive (precisa da app Google Drive instalada). Se preferires que o documento fique só no Drive, sempre atualizado, usa "Link do Drive" (no Drive: Partilhar › Copiar link).</p>
      <p class="peq"><b>Anexos de emails no iPhone:</b> na app Mail, toca sem largar no anexo › Guardar em Ficheiros. Na app Gmail, abre o anexo › botão Partilhar › Guardar em Ficheiros (ou "Guardar na Drive"). Depois, aqui, toca em "Ficheiros" e escolhe-o.</p>
      <p class="peq"><b>No Android</b>, com a app instalada, podes partilhar diretamente: no Gmail, Drive ou Galeria toca em Partilhar › Caderno EF, e o ficheiro entra na pasta "${PASTA_RECEBIDOS}". O iPhone não deixa as apps web aparecerem na folha de partilha, por isso aí usa "Guardar em Ficheiros".</p>
      <p class="peq"><b>Cópias:</b> os ficheiros ficam só neste aparelho e não vão na cópia de segurança dos dados. De vez em quando usa "Guardar todos" (em baixo) para os copiar para a Drive ou para Ficheiros. Os links vão nas cópias.</p>
    </details>
    <input id="docs-procura" type="search" placeholder="Procurar nos documentos" value="${esc(ecraDocs.filtro || '')}" autocomplete="off">
    <div id="docs-lista"><p class="peq">A carregar…</p></div>`;
  let ficheiros = [], pastasUsadas = [];
  const linhaHtml = (it, comPasta) => `<div class="aluno"><button class="vid-mini doc-mini" data-abrir="${it.k}:${esc(it.id)}" aria-label="Abrir"><span>${it.ic}</span></button>
    <div class="nome doc-nome" data-abrir="${it.k}:${esc(it.id)}" role="button" tabindex="0"><b>${esc(it.titulo)}</b><small style="color:var(--suave)">${esc(it.sub)}${comPasta ? ` · 📁 ${esc(it.pasta)}` : ''}</small></div>
    ${it.k === 'l' ? iconeClassroom(it.url, it.titulo, it.nota || it.titulo) : ''}<button data-mais="${it.k}:${esc(it.id)}" aria-label="Editar ou apagar">⋯</button></div>`;
  const desenhar = async () => {
    await recolherLinksRecebidos();
    try { ficheiros = (await FicheirosDoc.listar()).filter(x => !x.link); } catch (e) { ficheiros = []; console.error(e); }
    const itens = [
      ...ficheiros.map(x => ({ k: 'f', id: x.id, pasta: pastaDe(x), titulo: x.titulo, sub: `${nomeTipoFich(x)} · ${tamanho(x.tam || 0)} · no aparelho`, ic: iconeDoc(x.tipo, x.nome), quando: x.criado || '' })),
      ...(D.meusDocs || []).map(d => ({ k: 'l', id: d.id, pasta: pastaDe(d), titulo: d.titulo, sub: `${tipoDoc(d.url)}${d.nota ? ` · ${d.nota}` : ''}`, ic: iconeLink(d.url), quando: d.criado || '', url: d.url, nota: d.nota })),
    ].sort((a, b) => b.quando.localeCompare(a.quando));
    pastasUsadas = [...new Set(itens.map(i => i.pasta))];
    const el = $('#docs-lista'); if (!el) return;
    if (pasta) {
      const l = itens.filter(i => i.pasta === pasta);
      el.innerHTML = `<div class="cartao">${l.length ? l.map(i => linhaHtml(i, false)).join('') : '<p class="peq">Esta pasta está vazia. Junta fotos, ficheiros ou links com os botões de cima.</p>'}</div>`;
      return;
    }
    const filtro = (ecraDocs.filtro || '').trim().toLowerCase();
    if (filtro) {
      const l = itens.filter(i => `${i.titulo} ${i.sub} ${i.pasta}`.toLowerCase().includes(filtro));
      el.innerHTML = `<div class="cartao">${l.length ? l.map(i => linhaHtml(i, true)).join('') : '<p class="peq">Nada encontrado.</p>'}</div>`;
      return;
    }
    if (!itens.length) { el.innerHTML = '<div class="cartao peq">Ainda não tens documentos. Começa por juntar uma foto, um ficheiro ou um link do Drive.</div>'; return; }
    const ordem = [PASTA_RECEBIDOS, ...pastasSugeridas()];
    const pastas = [...pastasUsadas].sort((a, b) => ((ordem.indexOf(a) + 1 || 999) - (ordem.indexOf(b) + 1 || 999)) || a.localeCompare(b, 'pt'));
    let h = '<h2>Pastas</h2>' + pastas.map(p => {
      const l = itens.filter(i => i.pasta === p), nf = l.filter(i => i.k === 'f').length, nl = l.length - nf;
      return `<a class="cartao linha" href="#/docs/${encodeURIComponent(p)}"><span class="doc-pasta">${iconeMod(p) || '📁'}</span><div class="cresce"><div class="forte">${esc(p)}</div>
        <div class="peq">${[nf ? `${nf} ${nf === 1 ? 'ficheiro' : 'ficheiros'}` : '', nl ? `${nl} ${nl === 1 ? 'link' : 'links'}` : ''].filter(Boolean).join(' · ')}</div></div><span class="peq">›</span></a>`;
    }).join('');
    h += `<h2>Recentes</h2><div class="cartao">${itens.slice(0, 5).map(i => linhaHtml(i, true)).join('')}</div>`;
    const ocupado = ficheiros.reduce((n, x) => n + (x.tam || 0), 0);
    h += `<h2>Espaço e cópias</h2><div class="cartao"><p class="peq">${ficheiros.length} ${ficheiros.length === 1 ? 'ficheiro ocupa' : 'ficheiros ocupam'} ${ficheiros.length ? tamanho(ocupado) : '0 MB'} neste aparelho.<span id="docs-quota"></span></p>
      ${ficheiros.length ? `<div class="botoes"><button id="docs-todos">Guardar todos…</button></div><p class="peq">Envia todos os ficheiros de uma vez para a Drive ou para Ficheiros (no computador, descarrega-os). Faz isto de vez em quando: se o telemóvel se perder, a cópia de segurança dos dados não leva os ficheiros.</p>` : ''}
      <p class="peq" id="docs-msg"></p></div>`;
    el.innerHTML = h;
    navigator.storage?.estimate?.().then(e => { const q = $('#docs-quota'); if (q && e.quota) q.textContent = ` Espaço livre para a app: cerca de ${tamanho(Math.max(0, e.quota - e.usage))}.`; }).catch(() => {});
  };
  desenhar();
  const procura = $('#docs-procura');
  if (procura) procura.oninput = () => { ecraDocs.filtro = procura.value; desenhar(); };
  ecra.onchange = e => {
    if (!['docs-fotos', 'docs-fich'].includes(e.target.id)) return;
    const l = [...e.target.files]; e.target.value = '';
    adicionarFicheirosDoc(l, pasta || 'Geral', desenhar);
  };
  ecra.onclick = async e => {
    if (e.target.closest('a')) return;
    const b = e.target.closest('[data-abrir], [data-mais], #docs-link, #docs-todos'); if (!b) return;
    if (b.id === 'docs-link') return juntarLinkDoc(pasta || 'Geral', desenhar);
    if (b.id === 'docs-todos') return guardarTodosDocs(ficheiros, $('#docs-msg'));
    const [k, id] = (b.dataset.abrir || b.dataset.mais).split(/:(.*)/s);
    if (b.dataset.mais) return opcoesDoc(k, id, desenhar, pastasUsadas);
    if (k === 'f') return abrirDocFicheiro(id);
    const d = (D.meusDocs || []).find(x => x.id === id); if (d) window.open(d.url, '_blank', 'noopener');
  };
  ecra.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-abrir]')) { e.preventDefault(); e.target.click(); } };
}

/* ---------- testes de conhecimentos ---------- */
let testeAtual = null;
function ecraTestes(ecra) {
  definirTopo('Testes', false);
  const anoSel = ecraTestes.ano || '';
  const banco = QUESTOES.filter(q => !anoSel || !q.anos || q.anos.includes(+anoSel));
  const temas = [...new Set(banco.map(q => q.tema))];
  const escolhidos = (ecraTestes.temas ||= new Set()); // nenhum tema escolhido por omissão
  let h = `<div class="cartao nao-imprimir"><div class="forte">Gerar teste a partir do banco de questões</div>
    <div class="peq">${QUESTOES.length} perguntas no banco. Para testes no telemóvel com correção automática, usa a folha "Banco de Questões EF" na Drive (menu Caderno EF › Gerar teste).</div>
    <label for="ano-teste">Ano</label><select id="ano-teste"><option value="">Todos</option><option value="7" ${anoSel === '7' ? 'selected' : ''}>7.º ano</option><option value="9" ${anoSel === '9' ? 'selected' : ''}>9.º ano</option></select>
    <label>Temas <span class="peq">(toca para escolher)</span></label><div class="chips" id="temas">${temas.map(tm => `<button class="${escolhidos.has(tm) ? 'on' : ''}" data-t="${esc(tm)}">${esc(tm)} (${banco.filter(q => q.tema === tm).length})</button>`).join('')}</div>
    <label for="nq">N.º de perguntas</label><input id="nq" type="number" min="1" max="${banco.length}" value="${Math.min(20, banco.length)}">
    <label><input type="checkbox" id="baralhar" checked style="width:auto"> Baralhar a ordem das opções</label>
    <div class="botoes"><button class="prim" id="gerar">Gerar teste</button></div></div><div id="teste"></div>`;
  ecra.innerHTML = h;
  $('#ano-teste').onchange = e => { ecraTestes.ano = e.target.value; ecraTestes(ecra); };
  $('#temas').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    b.classList.toggle('on');
    if (b.classList.contains('on')) escolhidos.add(b.dataset.t); else escolhidos.delete(b.dataset.t);
  };
  $('#gerar').onclick = () => {
    const sel = [...document.querySelectorAll('#temas button.on')].map(b => b.dataset.t);
    if (!sel.length) { testeAtual = null; $('#teste').innerHTML = '<div class="cartao peq">Escolhe pelo menos um tema.</div>'; return; }
    let pool = banco.filter(q => sel.includes(q.tema));
    pool = pool.map(q => [Math.random(), q]).sort((a, b) => a[0] - b[0]).map(x => x[1]).slice(0, Math.max(1, +$('#nq').value || 10));
    const baralhar = $('#baralhar').checked;
    testeAtual = pool.map(q => {
      const ordem = [0, 1, 2, 3]; if (baralhar) ordem.sort(() => Math.random() - 0.5);
      return { p: q.p, tema: q.tema, o: ordem.map(i => q.o[i]), r: ordem.indexOf(q.r) };
    });
    desenharTeste(false);
  };
  if (testeAtual) desenharTeste(false);
}
function desenharTeste(sol) {
  const L = 'ABCD';
  let h = `<div class="botoes nao-imprimir"><button id="sol">${sol ? 'Esconder' : 'Mostrar'} soluções</button><button id="imprimir">Imprimir</button><button id="copiar">Copiar texto</button></div>
    <div class="cartao folha-teste"><div class="forte">Teste de Educação Física · ${esc(D.escola || '')} · ${esc(D.config.anoAtivo)}</div>
    <div class="peq">Nome: ____________________________ N.º ____ Turma ____ Data ___/___/______</div><ol>`;
  for (const q of testeAtual) h += `<li style="margin:10px 0"><div>${esc(q.p)}</div>${q.o.map((o, i) => `<div class="peq" style="${sol && i === q.r ? 'color:var(--p);font-weight:700' : ''}">${L[i]}) ${esc(o)}</div>`).join('')}</li>`;
  h += `</ol>${sol ? `<div class="peq">Chave: ${testeAtual.map((q, i) => `${i + 1}-${L[q.r]}`).join('  ')}</div>` : ''}</div>`;
  $('#teste').innerHTML = h;
  $('#sol').onclick = () => desenharTeste(!sol);
  $('#imprimir').onclick = () => window.print();
  $('#copiar').onclick = async () => {
    const txt = testeAtual.map((q, i) => `${i + 1}. ${q.p}\n${q.o.map((o, j) => `   ${L[j]}) ${o}`).join('\n')}`).join('\n\n') + `\n\nChave: ${testeAtual.map((q, i) => `${i + 1}-${L[q.r]}`).join(' ')}`;
    try { await navigator.clipboard.writeText(txt); $('#copiar').textContent = 'Copiado'; } catch { $('#copiar').textContent = 'Não foi possível copiar'; }
  };
}

/* ---------- exportar ficheiros (Excel e cópias) ---------- */
async function entregarFicheiro(blob, nome) {
  const ficheiro = new File([blob], nome, { type: blob.type });
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone && navigator.canShare?.({ files: [ficheiro] })) {
    try { await navigator.share({ files: [ficheiro], title: nome }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(blob);
  const ln = document.createElement('a'); ln.href = url; ln.download = nome;
  document.body.appendChild(ln); ln.click(); ln.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
}
function carregarXLSX() {
  if (window.XLSX) return Promise.resolve();
  return new Promise((ok, erro) => { const s = document.createElement('script'); s.src = 'xlsx.full.min.js'; s.onload = ok; s.onerror = () => erro(new Error('não foi possível carregar o módulo Excel')); document.head.appendChild(s); });
}
const dataPT = isoStr => isoStr ? isoStr.split('-').reverse().join('/') : '';
function folhasTurma(t) {
  const al = alunosAtivos(t);
  const aulas = aulasOrdenadas(t);
  const folhas = [];
  // Presenças (mesma disposição do caderno: uma coluna por aula)
  const pres = [
    ['MAPA DE PRESENÇAS', `${t.nome} · ${t.disciplina} · ${t.ano}`],
    ['Legenda', 'P = Presente | F = Falta | FJ = Falta justificada | D = Dispensa | FP = Falta do professor'],
    ['N.º da aula', '', ...aulas.map(a => numAula(a)), '', '1.º S P', '1.º S F', '1.º S FJ', '1.º S D', '2.º S P', '2.º S F', '2.º S FJ', '2.º S D', 'Taxa global'],
    ['Nº', 'Nome completo', ...aulas.map(a => dataPT(a.data))],
  ];
  for (const a of al) {
    const s1 = estatAluno(t, a.id, 1), s2 = estatAluno(t, a.id, 2), g = estatAluno(t, a.id);
    pres.push([a.n, a.nome, ...aulas.map(x => x.faltaProf ? 'FP' : registo(t, x.data, a.id)?.e || ''), '', s1.P, s1.F, s1.FJ, s1.D, s2.P, s2.F, s2.FJ, s2.D, g.taxa == null ? '' : Math.round(g.taxa * 1000) / 10 + '%']);
  }
  pres.push([], ['SUMÁRIO DA AULA', '', ...aulas.map(a => a.faltaProf ? 'Falta do professor' : a.sumario || '')], ['PROGRESSÃO DA AULA', '', ...aulas.map(a => a.progressao || '')], ['Observações', '', ...aulas.map(a => a.obs || '')]);
  folhas.push(['Presenças', pres]);
  // Ocorrências
  const oc = [['Data', 'Aula', 'Nº', 'Nome', 'Registo', 'Ocorrências', 'Nota']];
  for (const x of aulas) for (const a of al) {
    const r = registo(t, x.data, a.id);
    if (r && (r.e && r.e !== 'P' || r.oc?.length || r.nota)) oc.push([dataPT(x.data), x.n, a.n, a.nome, r.e ? NOME_ESTADO[r.e] : '', (r.oc || []).join('; '), r.nota || '']);
  }
  folhas.push(['Faltas e ocorrências', oc]);
  if (t.disciplina === 'Educação Física') {
    // FITescola
    const fit = [];
    for (const sem of ['1', '2']) {
      fit.push([`${sem}.º SEMESTRE`], ['Nº', 'Nome', 'Sexo', 'Idade', 'Vaivém (percursos)', 'Zona Vaivém', 'Abdominais (rep)', 'Zona Abdominais', 'Impulsão horizontal (cm)', 'Zona Impulsão', 'Velocidade 40 m (s)', 'Zona Velocidade', 'Flexibilidade MI D (cm)', 'Flexibilidade MI E (cm)', 'Zona Flexibilidade', 'Testes na ZS', 'Nível FIT']);
      for (const a of al) {
        const reg = t.fit[sem]?.[a.id] || {}; const id = idade(a.nascimento, afericaoDe(t));
        const z = k => NOME_ZONA[zona(k, valorTeste(reg, k), a.sexo, id)] || '';
        const rs = resumoFIT(t, a, sem);
        fit.push([a.n, a.nome, a.sexo === 'F' ? 'Feminino' : 'Masculino', id ?? '', reg.vaivem ?? '', z('vaivem'), reg.abdominais ?? '', z('abdominais'), reg.impulsao ?? '', z('impulsao'), reg.velocidade ?? '', z('velocidade'), reg.flexD ?? '', reg.flexE ?? '', z('flex'), rs.feitos ? `${rs.naZS}/${rs.feitos}` : '', rs.nivel ?? '']);
      }
      fit.push([]);
    }
    folhas.push(['FITescola', fit]);
    // Avaliação
    const av = [];
    for (const sem of ['1', '2']) {
      av.push([`${sem}.º SEMESTRE — PROPOSTA DE NÍVEL`], ['Nº', 'Nome', 'AF (70%)', 'Matérias ≥3', 'FIT (15%)', 'Empenho AptF (10%)', 'Conhecimentos %', 'Conhecimentos nível (5%)', 'Valor', 'Proposta', 'Nível final']);
      for (const a of al) {
        const r = resumoAval(t, a, sem);
        av.push([a.n, a.nome, r.af == null ? '' : Math.round(r.af * 100) / 100, r.af == null ? '' : r.materias, r.fit ?? '', r.emp ?? '', t.aval[sem].conh[a.id] ?? '', r.conh ?? '', r.valor == null ? '' : Math.round(r.valor * 100) / 100, r.proposta ?? '', r.final ?? '']);
      }
      av.push([]);
    }
    folhas.push(['Avaliação', av]);
    // Matérias
    const mt = [];
    for (const sem of ['1', '2']) for (const [m, crit] of Object.entries(CRITERIOS_MOD)) {
      const porAluno = t.aval[sem].mod[m]; if (!porAluno || !Object.keys(porAluno).length) continue;
      mt.push([`${m.toUpperCase()} — ${sem}.º semestre`], ['Nº', 'Nome', ...crit, 'Média 1–5']);
      for (const a of al) { const v = porAluno[a.id] || []; const md = mediaMod(v); mt.push([a.n, a.nome, ...crit.map((_, i) => v[i] ?? ''), md == null ? '' : Math.round(md * 100) / 100]); }
      mt.push([]);
    }
    folhas.push(['Matérias', mt.length ? mt : [['Sem matérias avaliadas.']]]);
  }
  folhas.push(['Alunos', [['Nº', 'N.º processo', 'Nome completo', 'Sexo', 'Data de nascimento', 'NEE', 'E-mail', 'Encarregado de educação', 'Contacto'],
    ...al.map(a => [a.n, a.processo || '', a.nome, a.sexo === 'F' ? 'Feminino' : 'Masculino', dataPT(a.nascimento), a.nee ? 'Sim' : 'Não', a.email || '', a.ee || '', a.contacto || ''])]]);
  return folhas;
}
async function exportarExcel(t) {
  await carregarXLSX();
  const wb = XLSX.utils.book_new();
  for (const [nome, linhas] of folhasTurma(t)) {
    const ws = XLSX.utils.aoa_to_sheet(linhas);
    ws['!cols'] = [{ wch: 6 }, { wch: 28 }];
    XLSX.utils.book_append_sheet(wb, ws, nome.slice(0, 31));
  }
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const curto = (SIGLA[t.disciplina] || t.disciplina || 'Turma').replace(/[^0-9A-Za-z]/g, '');
  await entregarFicheiro(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${curto}_${t.nome.replace(/[^0-9A-Za-z]/g, '')}_${t.ano.replace('/', '-')}_${hojeISO()}.xlsx`);
}

/* ---------- aulas passadas sem registo: todos presentes ---------- */
function preencherAulasPassadas() {
  if (!D || !D.config.presencaAuto) return 0;
  const limite = somaDias(hojeISO(), -DIAS_AUTO); let n = 0;
  for (const t of turmasEmUso()) for (const a of t.aulas) {
    if (a.faltaProf || a.data > limite) continue;
    const reg = (t.presencas[a.data] ||= {});
    const vazia = !Object.values(reg).some(r => r.e);
    let mudou = false;
    for (const al of alunosAtivos(t)) { const r = (reg[al.id] ||= {}); if (!r.e) { r.e = 'P'; mudou = true; } }
    if (mudou) { if (vazia) a.auto = true; n++; }
  }
  return n;
}

/* ---------- atualizações da app ----------
   Procura uma versão nova sempre que a app abre ou volta ao ecrã. Quando a encontra, mostra um aviso para recarregar. */
async function ligarAtualizacoes() {
  const tinhaControlador = !!navigator.serviceWorker.controller;
  let reg;
  try { reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }); } catch (e) { console.error(e); return; }
  registoSW = reg;
  const procurar = () => reg.update().catch(() => {});
  document.addEventListener('visibilitychange', () => { if (!document.hidden) procurar(); });
  setInterval(procurar, 30 * 60 * 1000);
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (tinhaControlador) avisoNovaVersao(); });
}
/* Botão do menu lateral: vai ao servidor ver se há versão nova (sem depender da cache do iPhone)
   e, se houver, instala-a e recarrega a app. */
async function procurarAtualizacao() {
  const msg = $('#msg-versao'), b = $('#procurar-versao'); if (!msg) return;
  b.disabled = true; msg.textContent = 'A procurar…';
  try {
    const txt = await (await fetch('app.js?v=' + Date.now(), { cache: 'no-store' })).text();
    const nova = (txt.match(/VERSAO_APP = '([^']+)'/) || [])[1];
    if (!nova || nova === VERSAO_APP) { msg.textContent = `Já tens a versão mais recente (${VERSAO_APP}).`; b.disabled = false; return; }
    msg.textContent = `A instalar a versão ${nova}…`;
    try { await BD.escrever(D); } catch (e) { console.error(e); }
    if (registoSW) { try { await registoSW.update(); } catch { } }
    // se o service worker ainda não trouxe a versão nova, limpa a cache da app e recarrega do servidor
    setTimeout(async () => {
      try { for (const k of await caches.keys()) await caches.delete(k); } catch { }
      location.reload();
    }, 2500);
  } catch (e) { msg.textContent = 'Sem ligação à internet: não foi possível procurar.'; b.disabled = false; }
}
function avisoNovaVersao() {
  if ($('#nova-versao')) return;
  const b = document.createElement('button');
  b.id = 'nova-versao'; b.className = 'prim';
  b.textContent = 'Há uma versão nova da app. Toca para atualizar.';
  b.onclick = async () => { b.disabled = true; try { await BD.escrever(D); } catch (e) { console.error(e); } location.reload(); };
  document.body.appendChild(b);
}

/* ---------- ecrã de abertura: logótipo, versão e autoria; some ao fim de 1,5 s ou ao tocar ---------- */
function abertura() {
  const el = $('#abertura'); if (!el) return () => {};
  $('#ab-versao').textContent = 'Versão ' + VERSAO_APP;
  const inicio = Date.now(); let pronto = false, fechado = false;
  const fechar = () => { if (fechado) return; fechado = true; el.classList.add('sai'); setTimeout(() => el.remove(), 450); };
  el.addEventListener('click', fechar);
  setTimeout(() => { if (pronto) fechar(); }, 1500);
  return () => { pronto = true; if (Date.now() - inicio >= 1500) fechar(); };
}
const fimAbertura = abertura();

/* ---------- arranque ---------- */
(async () => {
  try { const v = await BD.ler(); D = v ? normalizar(v) : null; } catch (e) { console.error(e); }
  protegerArmazenamento();
  try { await Copias.diaria(); } catch (e) { console.error(e); }
  if (preencherAulasPassadas()) guardar();
  await recolherLinksRecebidos();
  encaminhar();
  fimAbertura();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    Copias.diaria().catch(console.error);
    if (preencherAulasPassadas()) { guardar(); encaminhar(); }
  });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') ligarAtualizacoes();
})();
