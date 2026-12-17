/* Nexus — telas.
 *
 * Fluxo: credencial do HUB neste aparelho -> baixa o dados.json (sempre da rede; cópia cifrada no cache para abrir sem rede) ->
 * abre com cripto.js -> desenha. Confere de novo no intervalo que a pessoa escolher (padrão 5 min) e ao voltar para o app. Nada
 * aberto é guardado no aparelho: só o dados.json cifrado. Os números vêm PRONTOS do MAPI (nexus_app.py): este app só apresenta.
 *
 * Áreas: Visão geral (volume, total por grupo, tipo de atendimento, CRM, rede, MAX 3, Anatel, chamado aberto), Solução (por produto,
 * cada solução com a variação contra os mesmos dias da semana; tocar abre o comparativo), Indevido (devido × indevido por produto e as
 * soluções indevidas; tocar abre o pop-up "por que é indevido"), Locais (OLT, cidade, UF) e Magic (por hora e volume por situação).
 */
(function () {
  'use strict';

  const APP_VERSION = '1.4.0';
  const CHAVE_AUTO = 'co-nexus-auto';            // intervalo escolhido neste aparelho (segundos; 0 = manual)
  const CHAVE_GRUPO = 'co-nexus-grupo';          // produto aberto na área Solução
  const CHAVE_LOCAL = 'co-nexus-local';          // Locais: olt | cidade | estado
  const HUB_URL = new URL('/', location.href).href;
  // aberto dentro do "HUB de Apps" do MAPI (?mapi): sem login do HUB, sem baixar o dados.json, sem service worker; os dados vêm do MAPI por mensagem
  const MODO_MAPI = window.parent !== window && new URLSearchParams(location.search).has('mapi');
  const CACHE_DADOS = 'co-nexus-dados';          // última cópia (CIFRADA) do dados.json, para abrir sem rede
  const ATRASO_MIN = 20;                         // dados mais velhos que isso (com a publicação ligada): faixa de aviso

  const K = window.NXCripto, L = window.NXLogica;
  const BASE = (function () {
    const b = String((window.NEXUS_CONFIG && window.NEXUS_CONFIG.dados) || '').trim();
    if (!b) return '';
    if (!/^https:\/\/[^/?#]+\/[^?#]*$/.test(b)) throw new Error('config.js: endereço dos dados inválido');
    return b.endsWith('/') ? b : b + '/';
  })();

  const $ = id => document.getElementById(id);
  const esc = v => v == null ? '' : String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const n = v => v == null ? '—' : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  const horaDe = iso => (iso || '').slice(11, 16) || '—';
  const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* sem armazenamento: vale só nesta abertura */ } };
  const ler = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };

  let dados = null, cred = null, gerado = null;
  let area = 'geral', grupo = ler(CHAVE_GRUPO) || 'bl', item = null, ultimoCarregar = 0;
  // pesquisa por data na Solução: dataSel = dia fechado escolhido (null = hoje); cal = mês aberto no calendário (null = fechado)
  let dataSel = null, cal = null;
  let pop = null;                                // pop-up da área Indevido: { tipo: 'sobre' } ou { tipo: 'sol', k } (null = fechado)
  let localDim = ['olt', 'cidade', 'estado'].includes(ler(CHAVE_LOCAL)) ? ler(CHAVE_LOCAL) : 'olt', localOrdem = 'dia';
  const rotTotal = () => 'Todas as soluções';
  const ESTADO = { curva: { sel: null, off: {} }, tend: { sel: null, off: {} }, magic: { sel: null, off: {} } };

  // ---------- dados ----------
  async function baixar() {
    const url = BASE + 'dados.json';
    let c = null;
    try { c = 'caches' in window ? await caches.open(CACHE_DADOS) : null; } catch (e) { c = null; }
    let r;
    try { r = await fetch(url, { cache: 'no-store' }); }
    catch (e) {
      r = c ? await c.match(url).catch(() => null) : null;                 // sem rede: a última cópia (cifrada)
      if (!r) { const x = new Error('Sem conexão com o servidor de dados.'); x.code = 'rede'; throw x; }
      const j = await r.json();
      j.__cache = true;
      return j;
    }
    if (r.status === 404) { const e = new Error('Ainda não há dados publicados.'); e.code = 'sem_dados'; throw e; }
    if (!r.ok) throw new Error('Não consegui baixar os dados (HTTP ' + r.status + ').');
    if (c) { try { await c.put(url, r.clone()); } catch (e) { /* sem espaço: segue sem guardar */ } }
    return r.json();
  }

  // acesso perdido: tira do aparelho a cópia (cifrada) dos dados
  async function apagarCopia() {
    if (!('caches' in window)) return;
    try { await caches.delete(CACHE_DADOS); } catch (e) { /* nada a apagar */ }
  }

  // ---------- modo MAPI ----------
  // O app avisa `co-nexus:pronto` (só o aviso, sem dado algum) e o MAPI responde `co-nexus:dados` com o conteúdo já aberto, a quem tem o app
  // liberado para a matrícula. Cada atualização automática repete o pedido. Só vale a mensagem da janela pai.
  let esperaMapi = null;
  function pedirAoMapi() {
    clearTimeout(esperaMapi);
    window.parent.postMessage({ tipo: 'co-nexus:pronto', versao: APP_VERSION }, '*');
    if (!dados) esperaMapi = setTimeout(() => { if (!dados) telaAviso('🔌', 'O MAPI não respondeu', 'Volte e abra o app de novo pelo HUB de Apps do MAPI.', false); }, 30000);
  }
  function receberDoMapi(e) {
    if (e.source !== window.parent || !e.data || e.data.tipo !== 'co-nexus:dados' || e.data.parte === 'suporte') return;
    clearTimeout(esperaMapi);
    const d = e.data.dados;
    if (e.data.erro || !d || d.v !== 1 || typeof d.geral !== 'object') {
      if (!dados) telaAviso('⚠️', 'Não deu para abrir', e.data.erro ? String(e.data.erro) : 'O MAPI mandou dados em formato desconhecido.', false);
      return;
    }
    dados = d; gerado = null; cred = null;
    marcarOffline(false); reiniciarContagem(); desenhar();
  }

  async function carregar() {
    if (MODO_MAPI) return pedirAoMapi();
    cred = await K.lerCredHub();
    if (!cred) {
      dados = null; await apagarCopia();
      return telaAviso('🔐', 'Entre pelo HUB', 'Este app abre com o login do HUB dos apps. Entre no HUB com sua matrícula e chave e toque no atalho do Nexus.', true);
    }
    let pacote;
    try { pacote = await baixar(); }
    catch (e) {
      if (dados) return marcarOffline(true);
      return telaAviso('📡', e.code === 'sem_dados' ? 'Sem dados ainda' : 'Sem conexão', e.message, false);
    }
    reiniciarContagem();
    const doCache = !!pacote.__cache;
    if (pacote.gerado_em && pacote.gerado_em === gerado && dados) { marcarOffline(doCache); return desenhar(); }
    try {
      dados = await K.abrir(pacote, cred);
      gerado = pacote.gerado_em || null;
    } catch (e) {
      if (e.code === 'sem_acesso') { dados = null; await apagarCopia(); return telaAviso('🚫', 'Sem acesso', e.message, true); }
      return telaAviso('⚠️', 'Não deu para abrir', e.message, false);
    }
    marcarOffline(doCache);
    desenhar();
  }

  function marcarOffline(sim) {
    const o = $('offline');
    o.hidden = !sim;
    o.textContent = sim ? 'Sem conexão: mostrando os últimos dados abertos.' : '';
  }

  // ---------- peças ----------
  const sec = (titulo, corpo, sub) => `<section class="sec">${titulo ? `<h3>${esc(titulo)}</h3>` : ''}${sub ? `<p class="sub">${esc(sub)}</p>` : ''}${corpo}</section>`;
  const indisp = () => '<p class="vazio">Indisponível agora: a consulta deste card falhou no MAPI. Os outros seguem normais.</p>';
  const kpi = (nome, valor, legenda, destaque, cor) => `<div class="k${destaque ? ' destaque' : ''}${cor ? ' cor' : ''}"${cor ? ` style="--c:var(${cor})"` : ''}><span>${esc(nome)}</span><b>${esc(valor)}</b>${legenda ? `<small>${esc(legenda)}</small>` : ''}</div>`;

  function barras(lista, total) {
    if (!lista || !lista.length) return '<p class="vazio">Nada hoje até agora.</p>';
    const m = Math.max(1, ...lista.map(x => x[1]));
    return `<div class="barras">${lista.map(([r, v]) => `<div class="barra"><span>${esc(r)}</span><span class="tr"><i style="width:${(100 * v / m).toFixed(1)}%"></i></span>`
      + `<b>${esc(n(v))}${total ? `<small>${esc(Math.round(100 * v / Math.max(1, total)))}%</small>` : ''}</b></div>`).join('')}</div>`;
  }

  function chipVar(v, ref) {
    if (v == null) return '<span class="var igual">sem base</span>';
    const r = Math.round(v);
    const cls = r > 0 ? 'sobe' : r < 0 ? 'desce' : 'igual';
    return `<span class="var ${cls}" title="Média: ${esc(n(ref))}">${r > 0 ? '▲ +' : r < 0 ? '▼ ' : '● '}${esc(r)}%</span>`;
  }

  // gráfico de linhas com mira (toque/arraste) e leitura do ponto
  function linhas(id, rotulos, series, o) {
    const st = ESTADO[id], w = 320, h = o.h || 150;
    if (st.sel != null && st.sel >= rotulos.length) st.sel = null;
    const geo = L.multi(rotulos, series, st.off, w, h);
    const grade = geo.grade.map(l => `<line x1="${geo.x0}" y1="${l.y.toFixed(1)}" x2="${geo.x1}" y2="${l.y.toFixed(1)}" stroke="var(--line)"/><text x="${geo.x0 - 4}" y="${(l.y + 3).toFixed(1)}" text-anchor="end">${esc(n(l.v))}</text>`).join('');
    const passo = o.passo || Math.max(1, Math.ceil(rotulos.length / 6));
    const ult = rotulos.length - 1;
    const rx = rotulos.map((t, i) => {
      const mostra = i === ult || (i % passo === 0 && (ult - i >= passo * 0.6 || i === 0));
      if (!mostra) return '';
      const ancora = i === 0 ? 'start' : i === ult ? 'end' : 'middle';
      return `<text x="${geo.X(i).toFixed(1)}" y="${h - 3}" text-anchor="${ancora}">${esc(t)}</text>`;
    }).join('');
    const vis = series.filter(s => !st.off[s.k]);
    const desenho = vis.slice().reverse().map(s => {      // a primeira série (destaque) fica por cima
      const l = geo.linhas.find(x => x.k === s.k);
      const pts = (o.marcas && s.k === o.marcas.serie) ? s.valores.map((v, i) => (o.marcas.em[i] && v != null ? `<circle cx="${geo.X(i).toFixed(1)}" cy="${geo.Y(v).toFixed(1)}" r="3.4" fill="var(${o.marcas.cor})" stroke="var(--card)" stroke-width="1.5"/>` : '')).join('') : '';
      return `<polyline fill="none" stroke="var(${s.cor})" stroke-width="${s.largura || 2}" stroke-linejoin="round" stroke-linecap="round"${s.opac ? ` opacity="${s.opac}"` : ''} points="${l ? l.pontos : ''}"/>${pts}`;
    }).join('');
    const sel = st.sel == null ? '' : `<line x1="${geo.X(st.sel).toFixed(1)}" y1="${geo.y1}" x2="${geo.X(st.sel).toFixed(1)}" y2="${geo.y0}" stroke="var(--ink3)" stroke-dasharray="2 3"/>`
      + vis.filter(s => !s.semPonto).map(s => (s.valores[st.sel] == null ? '' : `<circle cx="${geo.X(st.sel).toFixed(1)}" cy="${geo.Y(s.valores[st.sel]).toFixed(1)}" r="3.6" fill="var(${s.cor})" stroke="var(--card)" stroke-width="1.5"/>`)).join('');
    const leit = st.sel == null ? (o.dica || 'Toque no gráfico para ver os valores.') : o.leitura(st.sel, vis);
    const leg = o.legenda === false ? '' : `<div class="leg">${series.filter(s => !s.semLeg).map(s => (s.fixa ? `<span class="l"><i style="background:var(${s.cor})${s.opac ? `;opacity:${s.opac}` : ''}"></i>${esc(s.nome)}</span>`
      : `<button type="button" data-serie="${id}:${s.k}" aria-pressed="${!st.off[s.k]}"><i style="background:var(${s.cor})"></i>${esc(s.nome)}</button>`)).join('')}${o.extraLeg || ''}</div>`;
    return `<svg class="graf" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(o.aria)}" data-graf="${id}" data-n="${geo.N}" data-x0="${geo.x0}" data-x1="${geo.x1}" data-w="${w}">${grade}${rx}${desenho}${sel}</svg>
      <div class="leit" aria-live="polite">${leit}</div>${leg}`;
  }

  function faixas(d) {
    const out = [];
    const hoje = new Date(), iso = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
    if (d.referencia && d.referencia !== iso) out.push(`<div class="faixa">Dados de ${esc(L.ddmm(d.referencia))}, até ${esc(d.periodo && d.periodo.ate)}: o MAPI ainda não publicou hoje.</div>`);
    else if (!MODO_MAPI && d.coletado_em && (Date.now() - new Date(d.coletado_em).getTime()) > ATRASO_MIN * 60000)
      out.push(`<div class="faixa">Dados das ${esc(horaDe(d.coletado_em))}: o MAPI não atualiza há mais de ${ATRASO_MIN} min.</div>`);
    return out.join('');
  }

  // ---------- Visão geral ----------
  function telaGeral(d) {
    const g = d.geral || {}, e = d.erros || {}, v = g.volume, t = g.total, p = g.pons;
    const out = [faixas(d)];
    // Volume operacional e total tabulado num bloco só: o "Total" do Grafana é o mesmo número das tabulações, então sai.
    const pctDe = (x) => (t && t.tabulacoes ? `${n(Math.round(100 * x / t.tabulacoes))}% das tabulações` : '');
    const parteV = v ? `<div class="kpis k3">${kpi('Tabulações', n(v.brutas), 'com observação ou produto', true)}${kpi('Atendimentos únicos', n(v.unicos), 'PON distintos')}`
      + `${kpi('Repetidos', n(v.repetidos), 'tabulações a mais')}${kpi('Reprocessamento', v.pct_reprocessamento == null ? '—' : n(v.pct_reprocessamento) + '%', 'repetidos ÷ tabulações')}`
      + `${kpi('Quedas de ligação', n(v.quedas))}${t ? kpi('Média por PON', t.media_por_pon == null ? '—' : n(t.media_por_pon), 'tabulações por atendimento') : ''}</div>` : indisp();
    const parteT = t ? `<hr class="div"><div class="kpis">${kpi('Centro de Operações', n(t.co), pctDe(t.co), false, '--s1')}${kpi('TEL', n(t.tel), pctDe(t.tel), false, '--s3')}</div>` : '';
    out.push(sec('Volume operacional', parteV + parteT));
    out.push(sec('Atenção', (p || t) ? `<div class="kpis k4">${kpi('MAX 3', p ? n(p.max3) : '—', 'PON com status 3+ hoje')}${kpi('MAX 3 agora', p ? n(p.max3_agora) : '—', 'em aberto')}`
      + `${kpi('Cliente Anatel', p ? n(p.anatel) : '—', 'PON hoje')}${kpi('Chamado aberto', t ? n(t.aberto_chamado) : '—')}</div>` : indisp()));
    const somaTipo = g.tipo ? g.tipo.reduce((a, x) => a + x[1], 0) : 0;
    out.push(sec('Tipo de atendimento', g.tipo ? barras(g.tipo, somaTipo) : (e.tipo ? indisp() : '<p class="vazio">Nada hoje até agora.</p>')));
    out.push(sec('CRM', g.crm ? barras(g.crm, g.crm.reduce((a, x) => a + x[1], 0)) : indisp()));
    out.push(sec('Rede', g.rede ? barras(g.rede, t ? t.tabulacoes : 0) : indisp(), t ? '% do total tabulado' : ''));
    return out.join('');
  }

  // ---------- Solução aplicada ----------
  function nomeSemana(d) { const ds = L.diaSemana(d.referencia); return ds == null ? 'mesmos dias' : L.DIAS_PL[ds]; }

  // botão da data (abre o calendário) e, num dia fechado, o atalho de volta para hoje
  // resumo devido × indevido do produto; hoje até agora ou o dia fechado escolhido
  function blocoDI() {
    const d = dados;
    if (!d || !d.solucao || !d.solucao.grupos || d.solucao.grupos[0].indevido === undefined) return '';
    const r = dataSel ? L.devidoIndevidoDia(d, grupo, dataSel) : L.devidoIndevido(d, grupo);
    const gr = d.solucao.grupos.find(x => x.id === grupo);
    if (!r || !gr) return '';
    if (!r.total) return sec(`Devido × indevido · ${gr.nome}`, '<p class="vazio">Sem atendimentos para classificar.</p>');
    const partes = [['Devido', r.devido, '--s2'], ['Indevido', r.indevido, '--s3'], ['Sem classificação', r.sem, '--cinza']].filter(x => x[1] > 0);
    const barra = `<div class="pilha" role="img" aria-label="${esc(partes.map(x => `${x[0]} ${x[1]}`).join(', '))}">${partes.map(x =>
      `<i style="flex:${x[1]};background:var(${x[2]})" title="${esc(x[0])}: ${esc(n(x[1]))}"></i>`).join('')}</div>`;
    const leg = `<div class="leg">${partes.map(x => `<span class="l"><i class="pt" style="background:var(${x[2]})"></i>${esc(x[0])} <b>${esc(n(x[1]))}</b>&nbsp;${esc(n(Math.round(x[1] * 100 / r.total)))}%</span>`).join('')}</div>`;
    const ds = L.diaSemana(dataSel || d.referencia), sem = L.DIAS_PL[ds];
    const quando = dataSel ? 'no dia inteiro' : `até ${d.periodo ? d.periodo.ate : ''}`;
    const pp = r.dif_pp == null ? '' : ` <span class="var ${r.dif_pp >= 0.5 ? 'sobe' : r.dif_pp <= -0.5 ? 'desce' : 'igual'}">${r.dif_pp >= 0.5 ? '▲ +' : r.dif_pp <= -0.5 ? '▼ ' : '● '}${esc(n(Math.round(r.dif_pp * 10) / 10))} p.p.</span>`;
    const txt = r.media_pct == null ? `<p class="vazio">Indevido: <b>${esc(n(Math.round(r.pct)))}%</b> dos atendimentos.</p>`
      : `<p class="vazio">Indevido: <b>${esc(n(Math.round(r.pct * 10) / 10))}%</b> · média das ${esc(r.semanas)} ${esc(sem)} ${dataSel ? 'anteriores' : ''} ${esc(quando)}: ${esc(n(Math.round(r.media_pct * 10) / 10))}%${pp}</p>`;
    return sec(`Devido × indevido · ${gr.nome}${dataSel ? ' · ' + L.ddmm(dataSel) : ''}`, barra + leg + txt
      + `<button type="button" class="info-bt" data-pop="sobre" aria-haspopup="dialog"><span aria-hidden="true">i</span>O que é devido e indevido?</button>`,
      'Classificação da árvore do tabulador, na tabulação que vale (um PON por produto).');
  }

  function barraData(d) {
    if (!d.hist || !(d.hist.dias || []).length) return '';
    const iso = dataSel || d.referencia, ds = L.diaSemana(iso);
    const rot = dataSel ? `${L.DIAS[ds] || ''} ${L.ddmm(iso)} · dia inteiro` : `Hoje · ${L.DIAS[ds] || ''} ${L.ddmm(iso)}`;
    return `<div class="data-bar"><button type="button" class="data-bt" data-cal="1" aria-haspopup="dialog" aria-label="Escolher a data. Agora: ${esc(rot)}">`
      + `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>`
      + `<span>${esc(rot)}</span><svg class="seta" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>`
      + (dataSel ? `<button type="button" class="data-hoje" data-hoje="1">Voltar para hoje</button>` : '') + '</div>';
  }

  // calendário (diálogo no estilo do app): só os dias com dados ficam habilitados
  function telaCalendario(d) {
    if (!cal) return '';
    const disp = L.diasDisponiveis(d);
    const mais = disp[disp.length - 1], menos = disp[0];
    const chaveMes = (a, m) => a * 12 + m;
    const [ai, mi] = mais.split('-').map(Number), [af, mf] = menos.split('-').map(Number);
    const podeAnt = chaveMes(cal.ano, cal.mes) > chaveMes(ai, mi), podeProx = chaveMes(cal.ano, cal.mes) < chaveMes(af, mf);
    const escolhido = dataSel || d.referencia;
    const grade = L.mesCalendario(cal.ano, cal.mes, disp).map(sem => `<div class="cal-l">${sem.map(c => {
      if (!c) return '<span class="cal-v"></span>';
      const ds = L.DIAS[L.diaSemana(c.iso)];
      const nome = `${ds}, ${c.dia} de ${L.MESES[cal.mes - 1]}${c.iso === d.referencia ? ' (hoje)' : ''}`;
      if (!c.ok) return `<span class="cal-d off" aria-hidden="true">${c.dia}</span>`;
      return `<button type="button" class="cal-d${c.iso === escolhido ? ' sel' : ''}${c.iso === d.referencia ? ' hj' : ''}" data-dia="${esc(c.iso)}" aria-label="${esc(nome)}"${c.iso === escolhido ? ' aria-current="date"' : ''}>${c.dia}</button>`;
    }).join('')}</div>`).join('');
    return `<div class="cal-fundo" data-cal-fechar="1"><div class="cal" role="dialog" aria-modal="true" aria-labelledby="calTit">
      <div class="cal-topo"><button type="button" class="cal-nav" data-cal-mes="-1" aria-label="Mês anterior"${podeAnt ? '' : ' disabled'}>‹</button>
        <h2 id="calTit">${esc(L.MESES[cal.mes - 1])} ${cal.ano}</h2>
        <button type="button" class="cal-nav" data-cal-mes="1" aria-label="Próximo mês"${podeProx ? '' : ' disabled'}>›</button></div>
      <div class="cal-l cal-sem" aria-hidden="true">${['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map(x => `<span>${x}</span>`).join('')}</div>
      ${grade}
      <p class="cal-nota">Só os dias com dados podem ser escolhidos: hoje e os ${disp.length - 1} dias carregados no MAPI.</p>
      <div class="cal-acoes"><button type="button" class="cal-bt" data-dia="${esc(d.referencia)}">Hoje</button><button type="button" class="cal-bt sec2" data-cal-fechar="1">Fechar</button></div>
    </div></div>`;
  }

  // Solução num dia fechado: o dia inteiro × os mesmos dias da semana anteriores a ele
  function telaSolucaoDia(d, iso) {
    const tot = L.totaisDoDia(d, iso);
    if (!tot.some(x => x.id === grupo)) grupo = tot[0] ? tot[0].id : 'bl';
    const chips = `<div class="chips-f" role="group" aria-label="Produto">${tot.map(x => `<button type="button" data-grupo="${esc(x.id)}" aria-pressed="${x.id === grupo}">${esc(x.nome)}<b>${esc(n(x.total))}</b></button>`).join('')}</div>`;
    const G = L.itensDoDia(d, grupo, iso);
    const ds = L.diaSemana(iso), sem = L.DIAS_PL[ds];
    const nSem = G ? G.totalCmp.semanas.length : 0;
    const sub = nSem ? `Dia inteiro de ${L.DIAS[ds]} ${L.ddmm(iso)}, um PON por produto. A variação compara com a média das ${nSem} ${sem} anteriores a ele. Toque numa solução para ver o comparativo.`
      : `Dia inteiro de ${L.DIAS[ds]} ${L.ddmm(iso)}, um PON por produto. Não há ${sem} anteriores carregadas para comparar.`;
    const max = Math.max(1, ...(G ? G.itens.map(i => i.n) : [1]));
    const linha = (i, total) => `<button type="button" class="it${total ? ' total' : ''}${i.n ? '' : ' zero'}" data-item="${esc(i.k)}">
        <span class="nm">${esc(i.nome)}</span><b class="n">${esc(n(i.n))}</b>
        <span class="tr">${total ? '' : `<i style="width:${(100 * i.n / max).toFixed(1)}%"></i>`}</span>
        <span class="cmp">${nSem ? `${chipVar(i.variacao, i.media_dia)} vs ${esc(sem)}` : ''}</span></button>`;
    const total = G && Object.assign({ k: L.chave(grupo, L.TOTAL), nome: `${rotTotal()} · ${G.nome}`, n: G.total }, G.totalCmp);
    return chips + sec(`Solução aplicada · ${G ? G.nome : ''} · ${L.ddmm(iso)}`, G && G.itens.length ? `<div class="its">${linha(total, true)}${G.itens.map(i => linha(i, false)).join('')}</div>`
      : '<p class="vazio">Nenhum atendimento deste produto neste dia.</p>', sub);
  }

  function telaSolucao(d) {
    const s = d.solucao || {};
    if (dataSel && !(d.hist && (d.hist.dias || []).includes(dataSel))) dataSel = null; // o dia saiu da janela de 60 dias
    if (dataSel) return faixas(d) + barraData(d) + telaSolucaoDia(d, dataSel);
    if (!s.grupos) return faixas(d) + barraData(d) + sec('Solução aplicada', indisp());
    if (!s.grupos.some(x => x.id === grupo)) grupo = s.grupos[0] ? s.grupos[0].id : 'bl';
    const chips = `<div class="chips-f" role="group" aria-label="Produto">${s.grupos.map(x => `<button type="button" data-grupo="${esc(x.id)}" aria-pressed="${x.id === grupo}">${esc(x.nome)}<b>${esc(n(x.total))}</b></button>`).join('')}</div>`;
    const G = L.itensDoGrupo(d, grupo);
    const temHist = !!(d.hist && d.hist.semana && d.hist.semana.dias.length);
    const sem = nomeSemana(d), ate = d.periodo ? d.periodo.ate : '';
    const sub = temHist ? `Um PON por produto. A variação compara com a média das ${d.hist.semana.dias.length} ${sem} anteriores até ${ate}. Toque numa solução para ver o comparativo.`
      : 'Um PON por produto. O comparativo com os dias anteriores aparece quando o histórico estiver carregado no MAPI.';
    const max = Math.max(1, ...G.itens.map(i => i.n));
    const linha = (i, total) => `<button type="button" class="it${total ? ' total' : ''}${i.n ? '' : ' zero'}" data-item="${esc(i.k)}">
        <span class="nm">${esc(i.nome)}</span><b class="n">${esc(n(i.n))}</b>
        <span class="tr">${total ? '' : `<i style="width:${(100 * i.n / max).toFixed(1)}%"></i>`}</span>
        <span class="cmp">${temHist ? `${chipVar(i.variacao, i.media_ate)} vs ${esc(sem)}` : ''}</span></button>`;
    const total = Object.assign({ k: L.chave(grupo, L.TOTAL), nome: `${rotTotal()} · ${G.nome}`, n: G.total }, G.totalCmp);
    total.variacao = L.variacao(G.total, total.media_ate);
    return faixas(d) + barraData(d) + chips + sec(`Solução aplicada · ${G.nome}`, G.itens.length ? `<div class="its">${linha(total, true)}${G.itens.map(i => linha(i, false)).join('')}</div>`
      : '<p class="vazio">Nenhum atendimento deste produto hoje até agora.</p>', sub);
  }

  // comparativo de um item num dia fechado (dia inteiro × mesmos dias da semana anteriores, e a tendência com o dia marcado)
  function telaItemDia(d, k, iso) {
    const sep = k.indexOf('|'), g = k.slice(0, sep), sol = k.slice(sep + 1);
    const gr = L.totaisDoDia(d, iso).find(x => x.id === g) || { nome: g };
    const nome = sol === L.TOTAL ? rotTotal() : sol;
    const c = L.comparativoDia(d.hist, k, iso);
    const ds = L.diaSemana(iso), sem = L.DIAS_PL[ds], dia = `${L.DIAS[ds]} ${L.ddmm(iso)}`;
    const topo = `<button type="button" class="volta" data-voltar="1">‹ Voltar</button>${faixas(d)}`
      + sec('', `<div class="det-t"><h2>${esc(nome)}</h2><div class="meta">${esc(gr.nome)} · um PON por produto · ${esc(dia)} (dia inteiro)</div></div>
        <div class="kpis k3">${kpi(dia[0].toUpperCase() + dia.slice(1), n(c.total), 'dia inteiro', true)}${kpi(`Média das ${sem} anteriores`, c.media_dia == null ? '—' : n(Math.round(c.media_dia * 10) / 10), c.semanas.length ? `${c.semanas.length} semana(s)` : 'sem histórico')}`
        + `${kpi('Variação', c.variacao == null ? '—' : `${c.variacao > 0 ? '+' : ''}${n(Math.round(c.variacao))}%`, 'sobre a média')}</div>
        ${c.media_dia != null ? `<p class="vazio">Neste dia ficou ${chipVar(c.variacao, c.media_dia)} em relação à média das ${esc(sem)} anteriores.</p>` : ''}`);
    let corpo = '';
    if (c.semanas.length) {
      corpo += sec(`${dia[0].toUpperCase() + dia.slice(1)} × ${sem} anteriores`, `<table class="cmpt"><thead><tr><th>Dia</th><th>Dia inteiro</th></tr></thead><tbody>
        <tr class="hoje"><td>${esc(dia)}</td><td>${esc(n(c.total))}</td></tr>
        ${c.semanas.map(x => `<tr><td>${esc(L.DIAS[ds])} ${esc(L.ddmm(x.dia))}</td><td>${esc(n(x.total))}</td></tr>`).join('')}
        <tr class="med"><td>Média</td><td>${esc(n(Math.round(c.media_dia * 10) / 10))}</td></tr></tbody></table>`, 'A curva hora a hora existe só para hoje.');
    }
    const td = L.tendencia(d.hist, k, iso);
    const tend = linhas('tend', td.rotulos, [{ k: 'dia', nome: 'Dia inteiro', cor: '--s2', largura: 2, valores: td.valores, fixa: true }], {
      h: 140, aria: `Tendência diária de ${td.dias.length} dias, com as ${sem} marcadas`,
      marcas: { serie: 'dia', em: td.mesmos, cor: '--s1' }, extraLeg: `<span class="l"><i class="pt" style="background:var(--s1)"></i>${esc(sem[0].toUpperCase() + sem.slice(1))}</span>`,
      dica: 'Toque ou arraste no gráfico para ver cada dia.',
      leitura: (i) => `<b>${esc(L.DIAS[L.diaSemana(td.dias[i])] || '')} ${esc(td.rotulos[i])}</b> · ${esc(n(td.valores[i]))} no dia inteiro`
    });
    return topo + corpo + sec(`Tendência · ${td.dias.length} dias`, tend, `Total de cada dia inteiro; ${dia} já vem selecionado.`);
  }

  function telaItem(d, k) {
    const sep = k.indexOf('|'), g = k.slice(0, sep), sol = k.slice(sep + 1);
    const gr = ((d.solucao && d.solucao.grupos) || []).find(x => x.id === g) || { nome: g };
    const nome = sol === L.TOTAL ? rotTotal() : sol;
    const hist = d.hist, ate = d.periodo ? d.periodo.ate : '';
    const c = L.comparativo(hist, k);
    const hojeN = sol === L.TOTAL ? gr.total : ((gr.itens || []).find(x => x[0] === sol) || [0, 0])[1];
    const sem = nomeSemana(d), dsHoje = L.diaSemana(d.referencia);
    const topo = `<button type="button" class="volta" data-voltar="1">‹ Voltar</button>${faixas(d)}`
      + sec('', `<div class="det-t"><h2>${esc(nome)}</h2><div class="meta">${esc(gr.nome)} · um PON por produto · hoje até ${esc(ate)}</div></div>
        <div class="kpis k3">${kpi('Hoje até ' + ate, n(hojeN), '', true)}${kpi(`Média das ${sem} até ${ate}`, c.media_ate == null ? '—' : n(Math.round(c.media_ate * 10) / 10), c.semanas.length ? `${c.semanas.length} semana(s)` : 'sem histórico')}`
        + `${kpi(`Média das ${sem} no dia`, c.media_dia == null ? '—' : n(Math.round(c.media_dia * 10) / 10), c.media_ate == null ? '' : 'dia inteiro')}</div>
        ${c.media_ate != null ? `<p class="vazio">Hoje está ${chipVar(L.variacao(hojeN, c.media_ate), c.media_ate)} em relação à média das ${esc(sem)} no mesmo horário.</p>` : ''}`);
    if (!hist || !c.semanas.length) return topo + sec('Comparativo', '<p class="vazio">Ainda não há dias anteriores carregados no MAPI para comparar.</p>');

    const tabela = `<table class="cmpt"><thead><tr><th>Dia</th><th>Até ${esc(ate)}</th><th>Dia inteiro</th></tr></thead><tbody>
      <tr class="hoje"><td>Hoje</td><td>${esc(n(hojeN))}</td><td>—</td></tr>
      ${c.semanas.map(s => `<tr><td>${esc(L.DIAS[dsHoje] || '')} ${esc(L.ddmm(s.dia))}</td><td>${esc(n(s.ate))}</td><td>${esc(n(s.total))}</td></tr>`).join('')}
      <tr class="med"><td>Média</td><td>${esc(n(Math.round(c.media_ate * 10) / 10))}</td><td>${esc(n(Math.round(c.media_dia * 10) / 10))}</td></tr></tbody></table>`;

    const horaAgora = parseInt(String(ate).slice(0, 2), 10);
    const cv = L.curvas(hist, k, isNaN(horaAgora) ? 23 : horaAgora);
    const series = [{ k: 'hoje', nome: 'Hoje', cor: '--s1', largura: 2.6, valores: cv.hoje, fixa: true },
      { k: 'media', nome: `Média das ${sem}`, cor: '--s3', largura: 2, valores: cv.media, fixa: true }]
      .concat(cv.dias.map((x, j) => ({ k: 'd' + j, nome: L.ddmm(x.dia), cor: '--cinza', largura: 1.2, valores: x.valores, semPonto: true, semLeg: true })));
    const curva = linhas('curva', cv.rotulos, series, {
      h: 160, passo: 4, aria: `Curva acumulada do dia: hoje, a média das ${sem} e cada ${L.DIAS[dsHoje] || 'dia'} anterior`,
      extraLeg: `<span class="l"><i style="background:var(--cinza)"></i>${esc(sem[0].toUpperCase() + sem.slice(1))} anteriores</span>`,
      dica: 'Toque ou arraste no gráfico para ver hora a hora.',
      leitura: (i) => `<b>até ${esc(cv.rotulos[i].replace('h', ''))}:59</b> · hoje ${esc(cv.hoje[i] == null ? '—' : n(cv.hoje[i]))} · média ${esc(n(cv.media[i]))}`
        + cv.dias.map(x => ` · ${esc(L.ddmm(x.dia))} ${esc(n(x.valores[i]))}`).join('')
    });

    const td = L.tendencia(hist, k, d.referencia);
    const tend = linhas('tend', td.rotulos, [{ k: 'dia', nome: 'Dia inteiro', cor: '--s2', largura: 2, valores: td.valores, fixa: true }], {
      h: 140, aria: `Tendência diária de ${td.dias.length} dias, com as ${sem} marcadas`,
      marcas: { serie: 'dia', em: td.mesmos, cor: '--s1' }, extraLeg: `<span class="l"><i class="pt" style="background:var(--s1)"></i>${esc(sem[0].toUpperCase() + sem.slice(1))}</span>`,
      dica: 'Toque ou arraste no gráfico para ver cada dia.',
      leitura: (i) => `<b>${esc(L.DIAS[L.diaSemana(td.dias[i])] || '')} ${esc(td.rotulos[i])}</b> · ${esc(n(td.valores[i]))} no dia inteiro`
    });
    return topo + sec(`Hoje × ${sem} anteriores`, tabela, `Até o mesmo horário (${ate}) e no dia inteiro.`)
      + sec('Curva do dia (acumulada)', curva, `Hoje sobre as ${sem} anteriores, hora a hora.`)
      + sec(`Tendência · ${td.dias.length} dias`, tend, 'Total de cada dia inteiro.');
  }

  // ---------- Indevido (separado da Solução) ----------
  const pp = v => `${v >= 0.5 ? '▲ +' : v <= -0.5 ? '▼ ' : '● '}${n(Math.round(v * 10) / 10)} p.p.`;
  const clsPP = v => (v >= 0.5 ? 'sobe' : v <= -0.5 ? 'desce' : 'igual');
  const pc = v => (v == null ? '—' : `${n(Math.round(v * 10) / 10)}%`);

  function telaIndevido(d) {
    const s = d.solucao || {};
    if (!s.grupos || !s.grupos.length) return faixas(d) + sec('Devido × indevido', indisp());
    if (s.grupos[0].indevido === undefined) return faixas(d) + sec('Devido × indevido', '<p class="vazio">O MAPI ainda não manda o devido × indevido (atualize o MAPI).</p>');
    if (dataSel && !(d.hist && (d.hist.dias || []).includes(dataSel))) dataSel = null;
    if (!s.grupos.some(x => x.id === grupo)) grupo = s.grupos[0].id;
    const tots = s.grupos.map(x => {
      const t = L.indevidoItem(d, L.chave(x.id, L.TOTAL), dataSel);
      return { id: x.id, nome: x.nome, ni: t ? t.ni : 0 };
    });
    const chips = `<div class="chips-f" role="group" aria-label="Produto">${tots.map(x => `<button type="button" data-grupo="${esc(x.id)}" aria-pressed="${x.id === grupo}">${esc(x.nome)}<b>${esc(n(x.ni))}</b></button>`).join('')}</div>`;
    const r = L.listaIndevido(d, grupo, dataSel);
    const gr = s.grupos.find(x => x.id === grupo);
    const ds = L.diaSemana(dataSel || d.referencia), sem = L.DIAS_PL[ds];
    let corpo;
    if (!r || !r.itens.length) corpo = `<p class="vazio">Nenhum indevido deste produto ${dataSel ? 'neste dia' : 'hoje até agora'}.</p>`;
    else {
      const max = Math.max(1, ...r.itens.map(i => i.ni));
      corpo = `<div class="its">${r.itens.map(i => `<button type="button" class="it" data-pop="${esc(i.k)}" aria-haspopup="dialog">
        <span class="nm">${esc(i.nome)}</span><b class="n">${esc(n(i.ni))}</b>
        <span class="tr"><i style="width:${(100 * i.ni / max).toFixed(1)}%;background:var(--s3)"></i></span>
        <span class="cmp">${esc(pc(i.pct))} da solução${i.dif_pp == null ? '' : ` · <span class="var ${clsPP(i.dif_pp)}">${esc(pp(i.dif_pp))}</span>`}</span></button>`).join('')}</div>`;
    }
    const sub = `Toque numa solução para ver por que ela é indevida. Ao lado: quanto da solução foi indevido${r && r.total && r.total.semanas ? ` e a diferença para a média das ${r.total.semanas} ${sem} ${dataSel ? 'anteriores' : 'até ' + (d.periodo ? d.periodo.ate : '')}` : ''}.`;
    return faixas(d) + barraData(d) + chips + blocoDI() + sec(`Soluções indevidas · ${gr ? gr.nome : ''}${dataSel ? ' · ' + L.ddmm(dataSel) : ''}`, corpo, sub);
  }

  function telaPop(d) {
    if (!pop) return '';
    const fechar = '<button type="button" class="pop-x" data-pop-fechar="1" aria-label="Fechar">×</button>';
    const casca = (tit, corpo) => `<div class="pop-fundo" data-pop-fechar="1"><div class="pop" role="dialog" aria-modal="true" aria-labelledby="popTit">
      <div class="pop-topo"><h2 id="popTit">${tit}</h2>${fechar}</div><div class="pop-corpo">${corpo}</div>
      <div class="cal-acoes"><button type="button" class="cal-bt" data-pop-fechar="1">Entendi</button></div></div></div>`;
    const nota = '<p class="pop-nota">Fonte: a árvore do tabulador do Nexus (o tipo de cada caminho), na tabulação que vale: um PON por produto, a de maior status. A apuração oficial do Devido/Indevido da Comunicação (Power BI) vem de outra base e separa “Uso Magic” e “Processos Campo”; os números podem não bater com ela.</p>';
    if (pop.tipo === 'sobre') {
      return casca('Devido × indevido', `<dl class="pop-def">
        <dt><i class="pt" style="background:var(--s2)"></i>Devido</dt><dd>O caso precisava do C.O.: o caminho tabulado na árvore (defeito → problema → solução) está marcado como devido.</dd>
        <dt><i class="pt" style="background:var(--s3)"></i>Indevido</dt><dd>O acionamento podia ter sido evitado: o caminho tabulado está marcado como indevido, por exemplo porque o técnico resolveria em campo ou no Magic, ou o caso não era para o C.O.</dd>
        <dt><i class="pt" style="background:var(--cinza)"></i>Sem classificação</dt><dd>O caminho tabulado ainda não tem tipo na árvore.</dd></dl>
        <p class="pop-p">A mesma solução pode aparecer em caminhos devidos e indevidos; por isso cada solução mostra quanto dela foi indevido.</p>
        <p class="pop-p">Hoje compara com os mesmos dias da semana até o mesmo horário; um dia escolhido no calendário compara o dia inteiro com os mesmos dias anteriores a ele.</p>${nota}`);
    }
    const it = L.indevidoItem(d, pop.k, dataSel);
    if (!it) { pop = null; return ''; }
    const gr = ((d.solucao && d.solucao.grupos) || []).find(x => x.id === it.grupo) || { nome: it.grupo };
    const quando = dataSel ? `${L.DIAS[L.diaSemana(dataSel)]} ${L.ddmm(dataSel)} (dia inteiro)` : `hoje até ${d.periodo ? d.periodo.ate : ''}`;
    const sem = L.DIAS_PL[L.diaSemana(dataSel || d.referencia)];
    let h = `<p class="pop-meta">${esc(gr.nome)} · ${esc(quando)}</p>
      <div class="pop-pq"><b>Por que é indevido?</b> Nestes ${esc(n(it.ni))} atendimentos que terminaram em <b>${esc(it.nome)}</b>, o operador tabulou um caminho da árvore (defeito → problema → solução) que está marcado como <b>indevido</b>: o acionamento do C.O. podia ter sido evitado.</div>
      <div class="kpis k3">${kpi('Indevidos', n(it.ni), `de ${n(it.n)} com esta solução`, true)}${kpi('Da solução', pc(it.pct), 'foi indevido')}`
      + `${kpi(`Média das ${sem}`, pc(it.media_pct), it.semanas ? (it.dif_pp == null ? '' : `${pp(it.dif_pp)} ${dataSel ? 'neste dia' : 'hoje'}`) : 'sem histórico')}</div>`;
    if (it.motivos && it.motivos.length) {
      const max = Math.max(1, ...it.motivos.map(m => m.n));
      h += `<h3 class="pop-h">Caminhos tabulados (defeito → problema)</h3><div class="its">${it.motivos.map(m => `<div class="it fixo">
        <span class="nm">${esc(m.defeito)} <span class="seta-c" aria-label="então">→</span> ${esc(m.problema)}</span><b class="n">${esc(n(m.n))}</b>
        <span class="tr"><i style="width:${(100 * m.n / max).toFixed(1)}%;background:var(--s3)"></i></span><span class="cmp">${esc(pc(m.n * 100 / Math.max(1, it.ni)))}</span></div>`).join('')}</div>`;
    } else if (dataSel) h += '<p class="pop-p">Os caminhos tabulados e o Magic aparecem só para hoje.</p>';
    if (it.magic) {
      const mg = [['Usou o Magic', it.magic.usou, '--s1'], ['Não usou o Magic', it.magic.nao, '--s5'], ['Em enriquecimento', it.magic.enriq, '--cinza']].filter(x => x[1] > 0);
      const tm = mg.reduce((a, x) => a + x[1], 0);
      if (tm) {
        h += `<h3 class="pop-h">Magic nestes indevidos</h3><div class="pilha" role="img" aria-label="${esc(mg.map(x => `${x[0]} ${x[1]}`).join(', '))}">${mg.map(x => `<i style="flex:${x[1]};background:var(${x[2]})"></i>`).join('')}</div>
          <div class="leg">${mg.map(x => `<span class="l"><i class="pt" style="background:var(${x[2]})"></i>${esc(x[0])} <b>${esc(n(x[1]))}</b>&nbsp;${esc(n(Math.round(x[1] * 100 / tm)))}%</span>`).join('')}</div>`
          + (it.magic.nao ? `<p class="pop-p">Indevido sem uso do Magic: vale conferir se uma funcionalidade do Magic resolveria antes de acionar o C.O.</p>` : '');
      }
    }
    return casca(esc(it.nome), h + nota);
  }

  // ---------- Locais (OLT, cidade, UF) ----------
  const DIM_LOCAL = [['olt', 'OLT'], ['cidade', 'Cidade'], ['estado', 'UF']];
  function telaLocais(d) {
    if (!d.locais || !d.locais.olt) return faixas(d) + sec('Locais', (d.erros || {}).locais ? indisp() : '<p class="vazio">O MAPI ainda não manda os locais (atualize o MAPI).</p>');
    const dims = `<div class="chips-f" role="group" aria-label="Agrupar por">${DIM_LOCAL.map(([k, r]) => `<button type="button" data-dim="${k}" aria-pressed="${localDim === k}">${r}</button>`).join('')}</div>`;
    const ordem = `<div class="modo" role="group" aria-label="Ordenar">${[['dia', 'Hoje'], ['hora', 'Última hora']].map(([k, r]) =>
      `<button type="button" data-ordem="${k}" aria-pressed="${localOrdem === k}">${r}</button>`).join('')}</div>`;
    const r = L.locais(d, localDim, localOrdem);
    const nomeDim = { olt: 'OLTs', cidade: 'cidades', estado: 'UFs' }[localDim];
    const ate = d.periodo ? d.periodo.ate : '';
    let corpo;
    if (!r || !r.lista.length) corpo = `<p class="vazio">${localOrdem === 'hora' ? 'Nenhum atendimento na última hora.' : 'Nada hoje até agora.'}</p>`;
    else {
      const max = Math.max(1, ...r.lista.map(x => (localOrdem === 'hora' ? x.hora : x.pons)));
      corpo = `<div class="its">${r.lista.map(x => {
        const v = localOrdem === 'hora' ? x.hora : x.pons;
        const det = localOrdem === 'hora' ? `${n(x.pons)} hoje` : `${n(x.hora)} na última hora`;
        return `<div class="it fixo"><span class="nm">${esc(x.nome)}</span><b class="n">${esc(n(v))}</b>
          <span class="tr"><i style="width:${(100 * v / max).toFixed(1)}%"></i></span>
          <span class="cmp">${esc(det)}${x.repetidos_pct == null ? '' : ` · repetidos ${esc(n(Math.round(x.repetidos_pct)))}%`}</span></div>`;
      }).join('')}</div>`;
    }
    const kp = r && r.top5_pct != null ? `<div class="kpis">${kpi(`5 maiores ${nomeDim}`, n(Math.round(r.top5_pct)) + '%', 'dos atendimentos únicos de hoje', true)}${kpi('Atendimentos únicos', n(r.base), `hoje até ${ate}`)}</div>` : '';
    const sub = localOrdem === 'hora' ? `PONs com tabulação nos últimos 60 minutos. Ao lado, o total de hoje.`
      : `PONs distintos de hoje até ${ate} (tabulações com observação ou produto). Ao lado, quantos foram na última hora.`;
    return faixas(d) + dims + ordem + (kp ? sec('Concentração', kp) : '') + sec(`${nomeDim[0].toUpperCase() + nomeDim.slice(1)} com mais atendimentos${localOrdem === 'hora' ? ' na última hora' : ' hoje'}`, corpo, sub);
  }

  // ---------- Magic ----------
  // "Em Enriquecimento" fica de fora da tela (vem no pacote, mas não aparece nem entra no total).
  const COR_MAGIC = { 'Magic Utilizado': '--s1', 'Não Utilizou Magic': '--s3' };
  function telaMagic(d) {
    const m = d.magic || {};
    if (!m.horas) return faixas(d) + sec('Magic', indisp());
    const volume = (m.volume || []).filter(([s]) => COR_MAGIC[s]);
    const total = volume.reduce((a, x) => a + x[1], 0);
    const series = Object.keys(COR_MAGIC).map(s => ({ k: s, nome: s, cor: COR_MAGIC[s], valores: (m.series[s] || []) }));
    const graf = linhas('magic', m.horas, series, {
      h: 160, passo: 3, aria: 'Situação do Magic por hora de hoje', dica: 'Toque no gráfico para ver cada hora.',
      leitura: (i, vis) => `<b>${esc(m.horas[i])}</b> · ` + vis.map(s => `${esc(s.nome)} ${esc(n(s.valores[i]))}`).join(' · ')
    });
    const vol = `<div class="barras">${volume.map(([s, v]) => `<div class="barra"><span>${esc(s)}</span><span class="tr"><i style="width:${(100 * v / Math.max(1, ...volume.map(x => x[1]))).toFixed(1)}%;background:var(${COR_MAGIC[s]})"></i></span><b>${esc(n(v))}<small>${esc(Math.round(100 * v / Math.max(1, total)))}%</small></b></div>`).join('')}</div>`;
    return faixas(d) + sec('Volume por situação', vol, `${n(total)} cadastros de hoje`) + sec('Por hora', graf, 'Cadastros de hoje pela hora de inserção.');
  }

  function telaAviso(icone, titulo, texto, comHub) {
    $('areas').hidden = true; $('auto').hidden = true; $('sub').textContent = '';
    $('conteudo').innerHTML = `<div class="aviso-tela"><div class="ico" aria-hidden="true">${icone}</div><h2>${esc(titulo)}</h2><p>${esc(texto)}</p>
      ${comHub && !MODO_MAPI ? `<a class="bt" href="${esc(HUB_URL)}">Abrir o HUB</a>` : `<button type="button" class="bt" id="btTentar">Tentar de novo</button>`}</div>`;
    const t = $('btTentar'); if (t) t.onclick = () => { ultimoCarregar = Date.now(); carregar(); };
  }

  // ---------- desenho ----------
  // Indevido e Locais só aparecem quando o MAPI manda os dados (os dois nascem desligados no MAPI: NEXUS_APP_INDEVIDO / NEXUS_APP_LOCAIS)
  function areaVisivel(d, a) {
    if (a === 'indevido') { const gs = (d.solucao && d.solucao.grupos) || []; return !!gs.length && gs[0].indevido !== undefined; }
    if (a === 'locais') return !!(d.locais && d.locais.olt);
    return true;
  }
  function desenhar() {
    if (!dados) return;
    const d = dados;
    if (!areaVisivel(d, area)) { area = 'geral'; item = null; }
    $('areas').hidden = false; $('auto').hidden = MODO_MAPI;
    $('areas').querySelectorAll('button').forEach(b => { b.hidden = !areaVisivel(d, b.dataset.area); b.setAttribute('aria-pressed', String(b.dataset.area === area)); });
    const vg = (d.geral && d.geral.volume) || null, tg = (d.geral && d.geral.total) || null;
    const nTab = vg ? vg.brutas : tg ? tg.tabulacoes : null; // o mesmo número do card Tabulações
    $('sub').innerHTML = `<span class="nw"><span class="vivo" aria-hidden="true"></span> hoje até ${esc((d.periodo && d.periodo.ate) || horaDe(d.coletado_em))}</span>`
      + (nTab != null ? `<span class="nw">${esc(n(nTab))} tabulações</span>` : '');
    let html;
    if (item && area === 'solucao') html = dataSel ? telaItemDia(d, item, dataSel) : telaItem(d, item);
    else if (area === 'solucao') html = telaSolucao(d);
    else if (area === 'indevido') html = telaIndevido(d);
    else if (area === 'locais') html = telaLocais(d);
    else if (area === 'magic') html = telaMagic(d);
    else html = telaGeral(d);
    const y = window.scrollY;
    if (area !== 'indevido') pop = null;
    $('conteudo').innerHTML = html + (area === 'solucao' || area === 'indevido' ? telaCalendario(d) : '') + (area === 'indevido' ? telaPop(d) : '');
    window.scrollTo(0, y);
    $('rodape').textContent = `v${APP_VERSION}` + (cred && cred.matricula ? ` · entrou pelo HUB (${cred.matricula})` : '');
  }

  function abrirItem(k) {
    if (!item) { try { history.pushState({ nx: 1 }, ''); } catch (e) { /* sem histórico: o botão Voltar do app basta */ } }
    item = k; ESTADO.curva.sel = null;
    const ix = dataSel && dados && dados.hist ? dados.hist.dias.indexOf(dataSel) : -1;
    ESTADO.tend.sel = ix >= 0 ? ix : null;
    desenhar(); window.scrollTo(0, 0);
  }
  function fecharItem(doHistorico) {
    if (!item) return;
    item = null;
    desenhar(); // desenha já: o popstate do history.back() abaixo chega com o item fechado e não redesenha
    if (!doHistorico && history.state && history.state.nx) { try { history.back(); } catch (e) { /* sem histórico: já voltou */ } }
  }

  let popOrigem = null;   // quem abriu o pop-up (o foco volta para ele ao fechar)
  function abrirPop(p, origem) { pop = p; popOrigem = origem && origem.dataset ? origem.dataset.pop : null; desenhar(); const b = document.querySelector('.pop-x'); if (b) b.focus(); }
  function fecharPop() {
    pop = null; desenhar();
    const b = popOrigem && document.querySelector(`[data-pop="${CSS.escape(popOrigem)}"]`); if (b) b.focus();
  }

  function abrirCal() {
    const iso = dataSel || (dados && dados.referencia);
    if (!iso) return;
    const [a, m] = iso.split('-').map(Number);
    cal = { ano: a, mes: m }; desenhar(); focarCal();
  }
  function fecharCal() { cal = null; desenhar(); const b = document.querySelector('[data-cal]'); if (b) b.focus(); }
  function focarCal() { const b = document.querySelector('.cal-d.sel') || document.querySelector('.cal-d') || document.querySelector('.cal-nav'); if (b) b.focus(); }

  function selecionar(svg, clientX) {
    const r = svg.getBoundingClientRect(), w = +svg.dataset.w;
    const x = (clientX - r.left) * w / r.width;
    const i = L.indiceDoToque(x, +svg.dataset.x0, +svg.dataset.x1, +svg.dataset.n);
    const st = ESTADO[svg.dataset.graf];
    if (st && st.sel !== i) { st.sel = i; desenhar(); }
  }

  function aoTocar(ev) {
    const t = ev.target;
    if (pop) {
      if (t.closest('[data-pop-fechar]') && (t.classList.contains('pop-fundo') || t.closest('.cal-bt') || t.closest('.pop-x'))) return fecharPop();
      if (t.closest('.pop')) return;
    }
    const pb = t.closest('[data-pop]');
    if (pb) return abrirPop(pb.dataset.pop === 'sobre' ? { tipo: 'sobre' } : { tipo: 'sol', k: pb.dataset.pop }, pb);
    if (t.closest('[data-cal]')) return abrirCal();
    if (t.closest('[data-hoje]')) { dataSel = null; return desenhar(); }
    if (cal) {
      const mv = t.closest('[data-cal-mes]');
      if (mv) { if (!mv.disabled) { const m = cal.ano * 12 + (cal.mes - 1) + Number(mv.dataset.calMes); cal = { ano: Math.floor(m / 12), mes: (m % 12) + 1 }; desenhar(); focarCal(); } return; }
      const dd = t.closest('[data-dia]');
      if (dd) { dataSel = dd.dataset.dia === dados.referencia ? null : dd.dataset.dia; cal = null; return desenhar(); }
      if (t.closest('[data-cal-fechar]') && (t.classList.contains('cal-fundo') || t.closest('.cal-bt'))) return fecharCal();
      if (t.closest('.cal')) return;
    }
    const svg = t.closest('svg[data-graf]'); if (svg) return selecionar(svg, ev.clientX);
    const sr = t.closest('[data-serie]');
    if (sr) { const [id, k] = sr.dataset.serie.split(':'); ESTADO[id].off[k] = !ESTADO[id].off[k]; return desenhar(); }
    const dm = t.closest('[data-dim]'); if (dm) { localDim = dm.dataset.dim; guardar(CHAVE_LOCAL, localDim); return desenhar(); }
    const od = t.closest('[data-ordem]'); if (od) { localOrdem = od.dataset.ordem === 'hora' ? 'hora' : 'dia'; return desenhar(); }
    const gb = t.closest('[data-grupo]'); if (gb) { grupo = gb.dataset.grupo; guardar(CHAVE_GRUPO, grupo); return desenhar(); }
    if (t.closest('[data-voltar]')) return fecharItem(false);
    const it = t.closest('[data-item]'); if (it) return abrirItem(it.dataset.item);
  }

  // ---------- atualização automática ----------
  const intervaloAuto = () => { const v = parseInt(ler(CHAVE_AUTO), 10); return [0, 60, 120, 300, 600].includes(v) ? v : 300; };
  function reiniciarContagem() { ultimoCarregar = Date.now(); mostrarContagem(); }
  function mostrarContagem() {
    const s = intervaloAuto(), el = $('prox');
    if (!el) return;
    if (!s) { el.textContent = 'manual'; return; }
    const falta = Math.max(0, s - Math.floor((Date.now() - ultimoCarregar) / 1000));
    el.textContent = `próxima em ${Math.floor(falta / 60)}:${String(falta % 60).padStart(2, '0')}`;
  }
  function tique() {
    if (document.hidden) return;
    mostrarContagem();
    const s = intervaloAuto();
    if (s && dados && Date.now() - ultimoCarregar >= s * 1000) { ultimoCarregar = Date.now(); carregar(); }
  }

  // ---------- início ----------
  function iniciar() {
    if (MODO_MAPI) { $('btHub').hidden = true; window.addEventListener('message', receberDoMapi); }
    $('lkB2c').href = 'index.html' + location.search;          // a troca para o Suporte B2C mantém o ?mapi
    $('areas').addEventListener('click', ev => { const b = ev.target.closest('[data-area]'); if (b) { area = b.dataset.area; if (item) fecharItem(false); else desenhar(); window.scrollTo(0, 0); } });
    $('conteudo').addEventListener('click', aoTocar);
    $('conteudo').addEventListener('pointermove', ev => {
      if (ev.pointerType === 'mouse' && !ev.buttons) { const s = ev.target.closest('svg[data-graf]'); if (s) selecionar(s, ev.clientX); return; }
      const s = ev.target.closest('svg[data-graf]'); if (s && ev.buttons) selecionar(s, ev.clientX);
    });
    $('btAtualizar').addEventListener('click', () => { ultimoCarregar = Date.now(); carregar(); });
    window.addEventListener('popstate', () => { if (item) fecharItem(true); });
    document.addEventListener('keydown', ev => {
      if (ev.key !== 'Escape') return;
      if (pop) fecharPop(); else if (cal) fecharCal();
    });
    const sel = $('selAuto');
    sel.value = String(intervaloAuto());
    sel.addEventListener('change', () => { guardar(CHAVE_AUTO, sel.value); reiniciarContagem(); });
    // o service worker novo assume: recarrega uma vez para não ficar com arquivos de versões diferentes
    if ('serviceWorker' in navigator && !MODO_MAPI && navigator.serviceWorker.controller) {
      navigator.serviceWorker.addEventListener('controllerchange', () => { setTimeout(() => location.reload(), 300); }, { once: true });
    }
    carregar();
    setInterval(tique, 1000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { ultimoCarregar = Date.now(); carregar(); } });
    if (!MODO_MAPI && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  window.NXApp = { APP_VERSION };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();
