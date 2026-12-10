/* Nexus — contas da tela (sem DOM; roda também no Node, para os testes).
 *
 * O MAPI manda tudo contado (nexus_app.py). Aqui só se organiza para mostrar:
 *   comparativo(): hoje até agora × os mesmos dias da semana (até o mesmo horário e no dia inteiro), com a média e a variação;
 *   curvas():      a curva do dia hora a hora (acumulada) de hoje, de cada mesmo dia da semana e a média deles;
 *   tendencia():   o dia inteiro de cada dia do histórico (60 dias), marcando os mesmos dias da semana de hoje;
 *   itensDoDia(), comparativoDia(), totaisDoDia(): a tela Solução num dia fechado (pesquisa por data), × os mesmos dias da semana
 *                  anteriores a ele no dia inteiro; diasDisponiveis() e mesCalendario(): o calendário (só os dias que existem);
 *   modoIndevido(): os mesmos dados contando só os indevidos; devidoIndevido(), devidoIndevidoDia(): o resumo devido × indevido;
 *   listaIndevido(), indevidoItem(): a área Indevido (cada solução: indevidos, % da solução, média dos mesmos dias, caminhos e Magic);
 *   locais(): concentração por OLT, cidade e UF (hoje, com a última hora);
 *   multi(), indiceDoToque(), topoEscala(): geometria dos gráficos de linha.
 * Chave de um item: "<produto>|<solução>" (ex.: "bl|Abertura TA"); "<produto>|*" = todas as soluções do produto.
 */
(function (root) {
  'use strict';

  const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  const DIAS_PL = ['domingos', 'segundas', 'terças', 'quartas', 'quintas', 'sextas', 'sábados'];
  const TOTAL = '*';

  // dia da semana de "AAAA-MM-DD" sem depender do fuso do aparelho
  function diaSemana(iso) {
    const [a, m, d] = String(iso || '').split('-').map(Number);
    if (!a || !m || !d) return null;
    return new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  }
  const ddmm = iso => { const p = String(iso || '').split('-'); return p.length === 3 ? `${p[2]}/${p[1]}` : '—'; };

  const chave = (g, solucao) => `${g}|${solucao}`;
  const media = l => { const v = l.filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const variacao = (hoje, ref) => (ref == null || !(ref > 0) || hoje == null) ? null : (hoje - ref) * 100 / ref;

  // hoje × mesmos dias da semana. hist = conteúdo.hist do MAPI (ou nada).
  function comparativo(hist, k) {
    const it = hist && hist.itens ? hist.itens[k] : null;
    const pos = {};
    ((hist && hist.dias) || []).forEach((d, i) => { pos[d] = i; });
    const semanas = ((hist && hist.semana && hist.semana.dias) || []).filter(d => d in pos).map(d => ({
      dia: d, ate: it ? (it.ate[pos[d]] || 0) : 0, total: it ? (it.dia[pos[d]] || 0) : 0
    }));
    const hoje = it ? (it.hoje || 0) : null;
    const mAte = semanas.length ? media(semanas.map(s => s.ate)) : null;
    const mDia = semanas.length ? media(semanas.map(s => s.total)) : null;
    return { hoje, semanas, media_ate: mAte, media_dia: mDia, variacao: variacao(hoje, mAte), maximo_ate: semanas.length ? Math.max(...semanas.map(s => s.ate)) : null };
  }

  const acumulado = v => { let s = 0; return (v || []).map(x => (x == null ? null : (s += x))); };

  // curvas acumuladas (24 horas). Hoje para na hora de agora; média dos mesmos dias da semana.
  function curvas(hist, k, horaAgora) {
    const sem = (hist && hist.semana) || {};
    const horas = (sem.horas && sem.horas[k]) || [];
    const dias = (sem.dias || []).map((d, j) => ({ dia: d, valores: acumulado(horas[j] || new Array(24).fill(0)) }));
    const hojeH = (hist && hist.hoje_horas && hist.hoje_horas[k]) || new Array(24).fill(0);
    const hoje = acumulado(hojeH).map((v, h) => (h > horaAgora ? null : v));
    const med = dias.length ? new Array(24).fill(0).map((_, h) => Math.round(media(dias.map(x => x.valores[h])) * 10) / 10) : null;
    return { rotulos: new Array(24).fill(0).map((_, h) => String(h).padStart(2, '0') + 'h'), hoje, dias, media: med };
  }

  // tendência: dia inteiro de cada dia carregado (60) e se é o mesmo dia da semana de hoje
  function tendencia(hist, k, hojeIso) {
    const it = hist && hist.itens ? hist.itens[k] : null;
    const ds = (hist && hist.dias) || [];
    const dsHoje = diaSemana(hojeIso);
    return { dias: ds, rotulos: ds.map(ddmm), valores: ds.map((_, i) => (it ? it.dia[i] || 0 : 0)), mesmos: ds.map(d => diaSemana(d) === dsHoje) };
  }

  // itens de um produto, com o comparativo de cada um (lista da tela)
  function itensDoGrupo(dados, g) {
    const gr = ((dados.solucao && dados.solucao.grupos) || []).find(x => x.id === g);
    if (!gr) return null;
    const hist = dados.hist;
    const vistos = new Set(gr.itens.map(i => i[0]));
    // solução que apareceu nos mesmos dias da semana e ainda não hoje: entra com 0 (dá para ver o que sumiu)
    const extras = [];
    if (hist && hist.itens) {
      Object.keys(hist.itens).forEach(kk => {
        const [gg, s] = [kk.slice(0, kk.indexOf('|')), kk.slice(kk.indexOf('|') + 1)];
        if (gg !== g || s === TOTAL || vistos.has(s)) return;
        const c = comparativo(hist, kk);
        if (c.media_ate > 0) extras.push([s, 0]);
      });
    }
    const itens = gr.itens.concat(extras).map(([s, n]) => Object.assign({ k: chave(g, s), nome: s, n }, comparativo(hist, chave(g, s))));
    itens.forEach(i => { i.hoje = i.n; i.variacao = variacao(i.n, i.media_ate); });
    return { id: gr.id, nome: gr.nome, total: gr.total, totalCmp: comparativo(hist, chave(g, TOTAL)), itens };
  }

  // ---------- pesquisa por data (dias fechados do histórico) ----------
  // datas que dá para escolher: hoje (referencia) + os dias carregados no MAPI, do mais recente ao mais antigo
  function diasDisponiveis(dados) {
    const ds = ((dados && dados.hist && dados.hist.dias) || []).slice();
    if (dados && dados.referencia && !ds.includes(dados.referencia)) ds.push(dados.referencia);
    return ds.sort().reverse();
  }

  // um dia fechado × os mesmos dias da semana ANTERIORES a ele (até 8), no dia inteiro
  function comparativoDia(hist, k, iso, max) {
    const it = hist && hist.itens ? hist.itens[k] : null;
    const ds = (hist && hist.dias) || [];
    const i = ds.indexOf(iso);
    const ws = diaSemana(iso);
    const total = it && i >= 0 ? (it.dia[i] || 0) : 0;
    const semanas = [];
    for (let j = i - 1; j >= 0 && semanas.length < (max || 8); j--) {
      if (diaSemana(ds[j]) === ws) semanas.push({ dia: ds[j], total: it ? (it.dia[j] || 0) : 0 });
    }
    const m = semanas.length ? media(semanas.map(s => s.total)) : null;
    return { dia: iso, total, semanas, media_dia: m, variacao: variacao(total, m) };
  }

  // a lista da tela Solução para um dia fechado: soluções do produto com valor no dia (ou na média dos mesmos dias anteriores)
  function itensDoDia(dados, g, iso) {
    const hist = dados && dados.hist;
    const gr = ((dados && dados.solucao && dados.solucao.grupos) || []).find(x => x.id === g) || { id: g, nome: g };
    if (!hist || !hist.itens || !(hist.dias || []).includes(iso)) return null;
    const itens = [];
    Object.keys(hist.itens).forEach(kk => {
      const sep = kk.indexOf('|'), gg = kk.slice(0, sep), s = kk.slice(sep + 1);
      if (gg !== g || s === TOTAL) return;
      const c = comparativoDia(hist, kk, iso);
      if (c.total > 0 || c.media_dia > 0) itens.push(Object.assign({ k: kk, nome: s, n: c.total }, c));
    });
    itens.sort((a, b) => b.n - a.n || (b.media_dia || 0) - (a.media_dia || 0) || a.nome.localeCompare(b.nome));
    const tc = comparativoDia(hist, chave(g, TOTAL), iso);
    return { id: g, nome: gr.nome, total: tc.total, totalCmp: tc, itens };
  }

  // total de cada produto num dia fechado (chips)
  function totaisDoDia(dados, iso) {
    const hist = dados && dados.hist;
    const i = hist && hist.dias ? hist.dias.indexOf(iso) : -1;
    return ((dados && dados.solucao && dados.solucao.grupos) || []).map(gr => {
      const it = hist && hist.itens ? hist.itens[chave(gr.id, TOTAL)] : null;
      return { id: gr.id, nome: gr.nome, total: it && i >= 0 ? (it.dia[i] || 0) : 0 };
    });
  }

  // grade do mês (semanas de domingo a sábado) para o calendário; null = casa vazia
  function mesCalendario(ano, mes, disponiveis) {
    const disp = new Set(disponiveis || []);
    const primeiro = new Date(Date.UTC(ano, mes - 1, 1)).getUTCDay();
    const ndias = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
    const casas = new Array(primeiro).fill(null);
    for (let d = 1; d <= ndias; d++) {
      const iso = `${ano}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      casas.push({ iso, dia: d, ok: disp.has(iso) });
    }
    while (casas.length % 7) casas.push(null);
    const semanas = [];
    for (let i = 0; i < casas.length; i += 7) semanas.push(casas.slice(i, i + 7));
    return semanas;
  }
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

  // ---------- devido × indevido ----------
  // os mesmos dados contando só os INDEVIDOS: a tela Solução, a pesquisa por data e o comparativo funcionam igual em cima deles
  function modoIndevido(dados) {
    if (!dados) return dados;
    const s = dados.solucao || {};
    const grupos = (s.grupos || []).map(g => Object.assign({}, g, {
      total: g.indevido || 0,
      itens: (g.itens || []).filter(i => (i[2] || 0) > 0).map(i => [i[0], i[2]]).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    }));
    const h = dados.hist;
    const hist = h ? Object.assign({}, h, {
      itens: h.itens_ind || {},
      hoje_horas: h.hoje_horas_ind || {},
      semana: Object.assign({}, h.semana || {}, { horas: (h.semana && h.semana.horas_ind) || {} })
    }) : h;
    return Object.assign({}, dados, { solucao: Object.assign({}, s, s.grupos ? { grupos } : {}), hist });
  }

  const pct = (p, t) => (t > 0 ? p * 100 / t : null);

  // hoje até agora: devido / indevido / sem classificação do produto, e o % de indevido × os mesmos dias da semana até o mesmo horário
  function devidoIndevido(dados, g) {
    const gr = ((dados && dados.solucao && dados.solucao.grupos) || []).find(x => x.id === g);
    if (!gr) return null;
    const total = gr.total || 0, ind = gr.indevido || 0, dev = gr.devido || 0;
    const h = dados.hist, k = chave(g, TOTAL);
    let media = null, n = 0;
    if (h && h.itens && h.itens[k] && h.semana) {
      const pos = {};
      (h.dias || []).forEach((d, i) => { pos[d] = i; });
      const ds = (h.semana.dias || []).filter(d => d in pos);
      const ti = h.itens[k], ii = (h.itens_ind || {})[k];
      const st = ds.reduce((a, d) => a + (ti.ate[pos[d]] || 0), 0);
      const si = ds.reduce((a, d) => a + (ii ? ii.ate[pos[d]] || 0 : 0), 0);
      n = ds.length;
      media = n ? pct(si, st) : null;
    }
    const p = pct(ind, total);
    return { total, devido: dev, indevido: ind, sem: Math.max(0, total - dev - ind), pct: p, media_pct: media, semanas: n,
      dif_pp: p == null || media == null ? null : p - media };
  }

  // o mesmo num dia fechado (dia inteiro × os mesmos dias da semana anteriores a ele)
  // ---------- área Indevido ----------
  // uma solução (ou o total "g|*") vista pelo indevido: quantos dos atendimentos com ela caíram num caminho da árvore marcado como indevido.
  // iso = null: hoje até agora × os mesmos dias da semana até o mesmo horário; iso = dia fechado: dia inteiro × os mesmos dias anteriores.
  // motivos (defeito → problema) e Magic só existem para hoje (campo "indevido" do pacote).
  function indevidoItem(dados, k, iso) {
    const sep = k.indexOf('|'), g = k.slice(0, sep), sol = k.slice(sep + 1);
    const h = dados && dados.hist;
    const ti = h && h.itens ? h.itens[k] : null, ii = h && h.itens_ind ? h.itens_ind[k] : null;
    let n = 0, ni = 0, ds = [], campo = 'ate';
    const pos = {};
    ((h && h.dias) || []).forEach((d, i) => { pos[d] = i; });
    if (iso) {
      const i = iso in pos ? pos[iso] : -1;
      if (i < 0) return null;
      n = ti ? ti.dia[i] || 0 : 0; ni = ii ? ii.dia[i] || 0 : 0; campo = 'dia';
      const ws = diaSemana(iso);
      for (let j = i - 1; j >= 0 && ds.length < 8; j--) if (diaSemana(h.dias[j]) === ws) ds.push(h.dias[j]);
    } else {
      const gr = ((dados && dados.solucao && dados.solucao.grupos) || []).find(x => x.id === g);
      if (!gr) return null;
      if (sol === TOTAL) { n = gr.total || 0; ni = gr.indevido || 0; }
      else { const it = (gr.itens || []).find(x => x[0] === sol); n = it ? it[1] : 0; ni = it ? it[2] || 0 : 0; }
      ds = ((h && h.semana && h.semana.dias) || []).filter(d => d in pos);
    }
    const st = ds.reduce((a, d) => a + (ti ? ti[campo][pos[d]] || 0 : 0), 0);
    const si = ds.reduce((a, d) => a + (ii ? ii[campo][pos[d]] || 0 : 0), 0);
    const p = pct(ni, n), m = ds.length && st ? pct(si, st) : null;
    const det = !iso && sol !== TOTAL ? ((dados.indevido || {})[g] || []).find(x => x[0] === sol) : null;
    return { k, grupo: g, nome: sol, n, ni, pct: p, media_pct: m, semanas: ds.length, media_ni: ds.length ? si / ds.length : null,
      dif_pp: p == null || m == null ? null : p - m,
      motivos: det ? det[2].map(([defeito, problema, q]) => ({ defeito, problema, n: q })) : null,
      magic: det ? { usou: det[3][0], nao: det[3][1], enriq: det[3][2] } : null };
  }
  // a lista da área Indevido: as soluções do produto com indevido (hoje ou no dia), das que mais têm indevido para as que menos
  function listaIndevido(dados, g, iso) {
    const h = dados && dados.hist;
    let sols = [];
    if (iso) {
      const i = h && h.dias ? h.dias.indexOf(iso) : -1;
      if (i < 0) return null;
      sols = Object.keys((h && h.itens_ind) || {}).filter(kk => kk.startsWith(g + '|') && kk !== chave(g, TOTAL) && (h.itens_ind[kk].dia[i] || 0) > 0)
        .map(kk => kk.slice(g.length + 1));
    } else {
      const gr = ((dados && dados.solucao && dados.solucao.grupos) || []).find(x => x.id === g);
      if (!gr) return null;
      sols = (gr.itens || []).filter(x => (x[2] || 0) > 0).map(x => x[0]);
    }
    const itens = sols.map(s => indevidoItem(dados, chave(g, s), iso)).filter(Boolean)
      .sort((a, b) => b.ni - a.ni || a.nome.localeCompare(b.nome));
    return { total: indevidoItem(dados, chave(g, TOTAL), iso), itens };
  }
  function devidoIndevidoDia(dados, g, iso) {
    const h = dados && dados.hist;
    const i = h && h.dias ? h.dias.indexOf(iso) : -1;
    if (i < 0) return null;
    const k = chave(g, TOTAL);
    const tot = j => ((h.itens || {})[k] ? h.itens[k].dia[j] || 0 : 0);
    const ind = j => ((h.itens_ind || {})[k] ? h.itens_ind[k].dia[j] || 0 : 0);
    const dev = j => ((h.dev_dia || {})[k] ? h.dev_dia[k][j] || 0 : 0);
    const ws = diaSemana(iso), ant = [];
    for (let j = i - 1; j >= 0 && ant.length < 8; j--) if (diaSemana(h.dias[j]) === ws) ant.push(j);
    const st = ant.reduce((a, j) => a + tot(j), 0), si = ant.reduce((a, j) => a + ind(j), 0);
    const p = pct(ind(i), tot(i)), media = ant.length ? pct(si, st) : null;
    return { total: tot(i), devido: dev(i), indevido: ind(i), sem: Math.max(0, tot(i) - dev(i) - ind(i)), pct: p, media_pct: media,
      semanas: ant.length, dif_pp: p == null || media == null ? null : p - media };
  }

  // ---------- locais (OLT, cidade, UF), só hoje ----------
  // linhas do MAPI: [nome, pons, última hora, tabulações]. ordem 'dia' ou 'hora'; base = atendimentos únicos de hoje (participação)
  function locais(dados, dim, ordem, max) {
    const l = ((dados && dados.locais) || {})[dim];
    if (!l) return null;
    const base = dados.geral && dados.geral.volume ? dados.geral.volume.unicos : null;
    const col = ordem === 'hora' ? 2 : 1;
    const lista = l.map(x => ({ nome: x[0], pons: x[1] || 0, hora: x[2] || 0, tab: x[3] || 0,
      repetidos_pct: x[3] > 0 ? Math.max(0, x[3] - x[1]) * 100 / x[3] : null, part: base ? (x[1] || 0) * 100 / base : null }))
      .filter(x => (col === 2 ? x.hora : x.pons) > 0)
      .sort((a, b) => (col === 2 ? b.hora - a.hora || b.pons - a.pons : b.pons - a.pons || b.hora - a.hora) || a.nome.localeCompare(b.nome))
      .slice(0, max || 15);
    const top5 = l.slice().sort((a, b) => b[1] - a[1]).slice(0, 5).reduce((a, x) => a + (x[1] || 0), 0);
    return { lista, base, top5_pct: base ? top5 * 100 / base : null };
  }

  // ---------- gráficos ----------
  function topoEscala(max) {
    if (!(max > 0)) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(max)));
    for (const f of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (f * p >= max - 1e-9) return f * p;
    return max;
  }

  // geometria de linhas. series: [{k, valores}], off: {k:true} escondidas
  function multi(rotulos, series, off, w, h) {
    const vis = series.filter(s => !(off && off[s.k]));
    const max = Math.max(0, ...vis.flatMap(s => s.valores.filter(v => v != null)));
    const topo = topoEscala(max);
    const x0 = 34, x1 = w - 8, y0 = h - 16, y1 = 6, N = rotulos.length;
    const X = i => (N > 1 ? x0 + (x1 - x0) * i / (N - 1) : (x0 + x1) / 2);
    const Y = v => y0 - (y0 - y1) * v / topo;
    const pts = d => d.map((v, i) => (v == null ? null : `${X(i).toFixed(1)},${Y(v).toFixed(1)}`)).filter(Boolean).join(' ');
    return { x0, x1, y0, y1, N, topo, X, Y, grade: [0, 0.5, 1].map(f => ({ y: Y(topo * f), v: Math.round(topo * f * 10) / 10 })),
      linhas: vis.map(s => ({ k: s.k, pontos: pts(s.valores) })) };
  }

  function indiceDoToque(x, x0, x1, N) {
    if (N <= 1) return 0;
    return Math.max(0, Math.min(N - 1, Math.round((x - x0) / (x1 - x0) * (N - 1))));
  }

  const api = { DIAS, DIAS_PL, MESES, TOTAL, diaSemana, ddmm, chave, media, variacao, comparativo, acumulado, curvas, tendencia, itensDoGrupo,
    diasDisponiveis, comparativoDia, itensDoDia, totaisDoDia, mesCalendario, modoIndevido, devidoIndevido, devidoIndevidoDia, indevidoItem, listaIndevido, locais,
    topoEscala, multi, indiceDoToque };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NXLogica = api;
})(typeof self !== 'undefined' ? self : globalThis);
