/* Nexus — contas da tela (sem DOM; roda também no Node, para os testes).
 *
 * O MAPI manda tudo contado (nexus_app.py). Aqui só se organiza para mostrar:
 *   comparativo(): hoje até agora × os mesmos dias da semana (até o mesmo horário e no dia inteiro), com a média e a variação;
 *   curvas():      a curva do dia hora a hora (acumulada) de hoje, de cada mesmo dia da semana e a média deles;
 *   tendencia():   o dia inteiro de cada dia do histórico (60 dias), marcando os mesmos dias da semana de hoje;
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

  const api = { DIAS, DIAS_PL, TOTAL, diaSemana, ddmm, chave, media, variacao, comparativo, acumulado, curvas, tendencia, itensDoGrupo,
    topoEscala, multi, indiceDoToque };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NXLogica = api;
})(typeof self !== 'undefined' ? self : globalThis);
