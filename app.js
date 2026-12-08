/* Nexus — telas.
 *
 * Fluxo: credencial do HUB neste aparelho -> baixa o dados.json (sempre da rede; cópia cifrada no cache para abrir sem rede) ->
 * abre com cripto.js -> desenha. Confere de novo no intervalo que a pessoa escolher (padrão 5 min) e ao voltar para o app. Nada
 * aberto é guardado no aparelho: só o dados.json cifrado. Os números vêm PRONTOS do MAPI (nexus_app.py): este app só apresenta.
 *
 * Três áreas: Visão geral (volume, total por grupo, tipo de atendimento, CRM, rede, MAX 3, Anatel, chamado aberto), Solução (por produto,
 * cada solução com a variação contra os mesmos dias da semana; tocar abre o comparativo) e Magic (por hora e volume por situação).
 */
(function () {
  'use strict';

  const APP_VERSION = '1.1.0';
  const CHAVE_AUTO = 'co-nexus-auto';            // intervalo escolhido neste aparelho (segundos; 0 = manual)
  const CHAVE_GRUPO = 'co-nexus-grupo';          // produto aberto na área Solução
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
    if (e.source !== window.parent || !e.data || e.data.tipo !== 'co-nexus:dados') return;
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

  function telaSolucao(d) {
    const s = d.solucao || {};
    if (!s.grupos) return faixas(d) + sec('Solução aplicada', indisp());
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
    const total = Object.assign({ k: L.chave(grupo, L.TOTAL), nome: `Todas as soluções · ${G.nome}`, n: G.total }, G.totalCmp);
    total.variacao = L.variacao(G.total, total.media_ate);
    return faixas(d) + chips + sec(`Solução aplicada · ${G.nome}`, G.itens.length ? `<div class="its">${linha(total, true)}${G.itens.map(i => linha(i, false)).join('')}</div>`
      : '<p class="vazio">Nenhum atendimento deste produto hoje até agora.</p>', sub);
  }

  function telaItem(d, k) {
    const sep = k.indexOf('|'), g = k.slice(0, sep), sol = k.slice(sep + 1);
    const gr = ((d.solucao && d.solucao.grupos) || []).find(x => x.id === g) || { nome: g };
    const nome = sol === L.TOTAL ? 'Todas as soluções' : sol;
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
  function desenhar() {
    if (!dados) return;
    const d = dados;
    $('areas').hidden = false; $('auto').hidden = MODO_MAPI;
    $('areas').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.area === area)));
    const vg = (d.geral && d.geral.volume) || null, tg = (d.geral && d.geral.total) || null;
    const nTab = vg ? vg.brutas : tg ? tg.tabulacoes : null; // o mesmo número do card Tabulações
    $('sub').innerHTML = `<span class="nw"><span class="vivo" aria-hidden="true"></span> hoje até ${esc((d.periodo && d.periodo.ate) || horaDe(d.coletado_em))}</span>`
      + (nTab != null ? `<span class="nw">${esc(n(nTab))} tabulações</span>` : '');
    let html;
    if (item && area === 'solucao') html = telaItem(d, item);
    else if (area === 'solucao') html = telaSolucao(d);
    else if (area === 'magic') html = telaMagic(d);
    else html = telaGeral(d);
    const y = window.scrollY;
    $('conteudo').innerHTML = html;
    window.scrollTo(0, y);
    $('rodape').textContent = `v${APP_VERSION}` + (cred && cred.matricula ? ` · entrou pelo HUB (${cred.matricula})` : '');
  }

  function abrirItem(k) {
    if (!item) { try { history.pushState({ nx: 1 }, ''); } catch (e) { /* sem histórico: o botão Voltar do app basta */ } }
    item = k; ESTADO.curva.sel = null; ESTADO.tend.sel = null; desenhar(); window.scrollTo(0, 0);
  }
  function fecharItem(doHistorico) {
    if (!item) return;
    item = null;
    desenhar(); // desenha já: o popstate do history.back() abaixo chega com o item fechado e não redesenha
    if (!doHistorico && history.state && history.state.nx) { try { history.back(); } catch (e) { /* sem histórico: já voltou */ } }
  }

  function selecionar(svg, clientX) {
    const r = svg.getBoundingClientRect(), w = +svg.dataset.w;
    const x = (clientX - r.left) * w / r.width;
    const i = L.indiceDoToque(x, +svg.dataset.x0, +svg.dataset.x1, +svg.dataset.n);
    const st = ESTADO[svg.dataset.graf];
    if (st && st.sel !== i) { st.sel = i; desenhar(); }
  }

  function aoTocar(ev) {
    const t = ev.target;
    const svg = t.closest('svg[data-graf]'); if (svg) return selecionar(svg, ev.clientX);
    const sr = t.closest('[data-serie]');
    if (sr) { const [id, k] = sr.dataset.serie.split(':'); ESTADO[id].off[k] = !ESTADO[id].off[k]; return desenhar(); }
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
    $('areas').addEventListener('click', ev => { const b = ev.target.closest('[data-area]'); if (b) { area = b.dataset.area; if (item) fecharItem(false); else desenhar(); window.scrollTo(0, 0); } });
    $('conteudo').addEventListener('click', aoTocar);
    $('conteudo').addEventListener('pointermove', ev => {
      if (ev.pointerType === 'mouse' && !ev.buttons) { const s = ev.target.closest('svg[data-graf]'); if (s) selecionar(s, ev.clientX); return; }
      const s = ev.target.closest('svg[data-graf]'); if (s && ev.buttons) selecionar(s, ev.clientX);
    });
    $('btAtualizar').addEventListener('click', () => { ultimoCarregar = Date.now(); carregar(); });
    window.addEventListener('popstate', () => { if (item) fecharItem(true); });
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
