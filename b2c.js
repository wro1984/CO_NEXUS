/* Suporte B2C Nexus (D-1) — 1ª área do app Nexus: Painel · MagicTool · Fluxos
 *
 * Código do modelo (repositório vivo61991-tech/suporte-b2c_nexus, app.js) com UMA mudança: de onde vêm os dados. O modelo lia o data.zip; aqui o
 * MAPI (nexus_b2c.py) roda o SELECT no IPTBM, confere (as mesmas regras do `processar` do modelo) e publica cifrado no Worker, na pasta
 * `nexus-b2c`; o app abre com a credencial do HUB (cripto.js) e `montar()` refaz as listas do modelo. Dentro do MAPI (?mapi) os dados vêm
 * por mensagem (`co-nexus:pronto` com parte "suporte" -> `co-nexus:dados`). Atualizar o modelo = rodar de novo o gerador (CLAUDE.md).
 * Nada aberto é guardado no aparelho: só a cópia CIFRADA do dados.json (para abrir sem rede) e a página em que a pessoa estava. */
(function () {
  'use strict';
  const APP_VERSION = '1.4.1';
  window.SNexus = { versao: APP_VERSION };
  const $ = s => document.querySelector(s);
  // aberto dentro do "HUB de Apps" do MAPI (?mapi): sem login do HUB, sem baixar o dados.json, sem service worker; os dados vêm do MAPI por mensagem
  const MODO_MAPI = window.parent !== window && new URLSearchParams(location.search).has('mapi');
  const CACHE_DADOS = 'co-nexus-b2c-dados';          // última cópia (CIFRADA) do dados.json, para abrir sem rede
  const K = window.NXCripto;
  const BASE = (function () {
    const b = String((window.NEXUS_CONFIG && window.NEXUS_CONFIG.b2c) || '').trim();
    if (!b) return '';
    if (!/^https:\/\/[^/?#]+\/[^?#]*$/.test(b)) throw new Error('config.js: endereço dos dados do Suporte B2C inválido');
    return b.endsWith('/') ? b : b + '/';
  })();

  // ---------------- Regras (ajustáveis) ----------------
  const JANELA = 7;          // colunas nos gráficos: 7 dias / semanas / meses
  const ATENCAO = 0.10;      // até 10% pior que a mediana = Em atenção; além disso = Crítico
  const POUCO = 20;          // abaixo disso o fluxo tem pouco volume e não entra nos desvios
  const DESVIO = 0.20;       // participação 20% acima (ou abaixo) da mediana = desvio
  const NI = 'Não identificado';
  const ehNI = nome => nome === NI ? 1 : 0;   // "Não identificado" fica sempre por último nas listas
  const OBRIG = ['PERIODO', 'DATA', 'QUANTIDADE_DIAS', 'DEFEITO', 'PROBLEMA', 'SOLUCAO', 'FUNCIONALIDADE', 'FUNCIONALIDADE_MAGIC', 'TIPO', 'RESOLUCAO', 'QTD_ATENDIMENTOS'];
  const CAMPOS = ['PRODUTO', 'DEFEITO', 'PROBLEMA', 'SOLUCAO', 'API', 'FUNCIONALIDADE', 'FUNCIONALIDADE_MAGIC', 'TIPO_OS', 'TIPO', 'CATEGORIA', 'CATEGORIA_DETALHE', 'REDE', 'RESOLUCAO', 'CO'];
  const UNIFICA = ['PRODUTO', 'TIPO_OS', 'REDE', 'CO', 'FUNCIONALIDADE'];   // mesma palavra em maiúsculas/minúsculas = um valor só

  // acionamento (campo TIPO)
  const TIPOS = ['DEVIDO', 'INDEVIDO', 'IMPRODUTIVO', 'INDEFINIDO'];
  const TIPO_NOME = ['Devido', 'Indevido', 'Improdutivo', 'Indefinido'];
  const TIPO_COR = ['#642A90', '#EC357D', '#FF9901', '#b9b0c6'];
  // uso do MagicTool (campo FUNCIONALIDADE_MAGIC); '-' = fluxo sem funcionalidade (não elegível)
  const USOS = ['SIM', 'NÃO AGUARDOU TEMPO MÍNIMO', 'UTILIZADO DEPOIS', 'USO INCORRETO', 'NÃO'];
  const USO_NOME = ['Usou antes de ligar', 'Não aguardou o tempo mínimo', 'Usou só depois da ligação', 'Usou outra funcionalidade', 'Não usou o MagicTool'];
  const USO_COR = ['#99CC33', '#FF9901', '#f58fb8', '#EC357D', '#642A90'];
  const SEM_FUNC = 'SEM FUNCIONALIDADE';

  // ---------------- Formatação ----------------
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtInt = v => Math.round(v).toLocaleString('pt-BR');
  const pct = (x, c = 1) => x == null || !isFinite(x) ? '—' : (x * 100).toLocaleString('pt-BR', { minimumFractionDigits: c, maximumFractionDigits: c }) + '%';
  const pp = x => Math.abs(x * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' p.p.';
  const ppc = x => (x * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const MESES_NOME = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const WD = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const WDP = ['domingos', 'segundas', 'terças', 'quartas', 'quintas', 'sextas', 'sábados'];
  const ymd = s => s.split('-').map(Number);
  const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const diasNoMes = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const wdDe = s => { const [y, m, d] = ymd(s); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
  const somaDias = (s, n) => { const [y, m, d] = ymd(s); const t = new Date(Date.UTC(y, m - 1, d + n)); return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()); };
  const ddmm = s => { const [, m, d] = ymd(s); return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`; };
  const fmtData = s => { const [y, m, d] = ymd(s); return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${String(y).slice(2)}`; };
  const fmtDT = ms => new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  const hojeIso = (n = 0) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d.getFullYear(), d.getMonth() + 1, d.getDate()); };
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();
  const IC = {
    l: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>',
    r: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
    dd: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
    tg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
    ok: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="M7.5 12.5l3 3 6-6.5" stroke="#fff"/></svg>',
    al: '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="M12 7v6M12 16.8v.2" stroke="#fff"/></svg>',
    ck: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    chev: '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>'
  };
  let tt;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2600); }

// ---------------- Dados do MAPI (pacote compacto, ver nexus_b2c.py) ----------------
  // O MAPI roda o SELECT, confere (as mesmas regras do `processar` do modelo) e manda os valores em colunas: dicionário de cada campo,
  // um código por campo e linha, a quantidade em varint e os períodos em "runs". Aqui só remontamos as listas e fazemos as contas do modelo.
  const FORMATO = 1;                                  // igual ao FORMATO do nexus_b2c.py
  const bytesDe = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  function montar(c) {
    if (!c || c.formato !== FORMATO || !Array.isArray(c.campos) || !c.dic || !Array.isArray(c.runs)) return { erros: ['Os dados vieram em um formato que este app não entende. Atualize o app.'] };
    const n = c.n, w = c.w === 2 ? 2 : 1, campos = c.campos;
    const cols = bytesDe(c.cols), qb = bytesDe(c.q);
    if (!Number.isInteger(n) || n < 1 || cols.length !== n * campos.length * w) return { erros: ['Os dados vieram incompletos (tamanho das colunas).'] };
    const C = {}, V = {};
    campos.forEach((nome, k) => {
      const a = new Uint16Array(n), o = k * n * w;
      for (let i = 0; i < n; i++) a[i] = w === 1 ? cols[o + i] : cols[o + 2 * i] | (cols[o + 2 * i + 1] << 8);
      C[nome] = a; V[nome] = c.dic[nome].slice();
    });
    for (const nome of CAMPOS) if (!C[nome]) return { erros: ['Faltam campos nos dados: ' + nome] };
    const Q = new Uint32Array(n);
    for (let i = 0, p = 0; i < n; i++) { let v = 0, s = 0, b; do { b = qb[p++]; v += (b & 127) * Math.pow(2, s); s += 7; } while (b & 128); Q[i] = v; }
    // coluna opcional CG (acionaram o Centro de Gerência): sem ela o cartão do CG não aparece, como no modelo
    const temCG = !!c.tem_cg, CGQ = new Uint32Array(n);
    if (temCG) { const gb = bytesDe(c.cg); for (let i = 0, p = 0; i < n; i++) { let v = 0, s = 0, b; do { b = gb[p++]; v += (b & 127) * Math.pow(2, s); s += 7; } while (b & 128); CGQ[i] = v; } }
    const dias = c.dias.map(s => ({ tipo: 'DIA', ini: s, fim: s, dias: 1, parcial: false }));
    const meses = c.meses.map(([s, q]) => { const [y, m] = ymd(s); return { tipo: 'MES', ini: s, fim: iso(y, m, q), dias: q, parcial: q < diasNoMes(y, m) }; });
    const RT = new Uint8Array(n), RP = new Uint16Array(n);
    let r = 0;
    for (const [t, ix, cnt] of c.runs) for (let k = 0; k < cnt && r < n; k++, r++) { RT[r] = t; RP[r] = ix; }
    if (r !== n || !dias.length && !meses.length) return { erros: ['Os dados vieram incompletos (períodos).'] };

    // códigos usados nas contas
    const tipoK = V.TIPO.map(v => TIPOS.indexOf(norm(v)));
    const USOS_N = USOS.map(norm);
    const usoK = V.FUNCIONALIDADE_MAGIC.map(v => norm(v) === '-' ? -1 : USOS_N.indexOf(norm(v)));
    const resK = V.RESOLUCAO.map(v => norm(v) === 'RESOLVIDO' ? 1 : 0);
    const semF = V.FUNCIONALIDADE.map(v => norm(v) === SEM_FUNC);
    const TC = new Uint8Array(n), UC = new Int8Array(n), RS = new Uint8Array(n);
    let tipoOutro = 0, usoOutro = 0;
    for (let i = 0; i < n; i++) {
      const t = tipoK[C.TIPO[i]]; TC[i] = t < 0 ? 4 : t; if (t < 0) tipoOutro += Q[i];
      let u = usoK[C.FUNCIONALIDADE_MAGIC[i]];
      if (semF[C.FUNCIONALIDADE[i]]) u = -1;                       // sem funcionalidade = não elegível
      else if (u < 0 && norm(V.FUNCIONALIDADE_MAGIC[C.FUNCIONALIDADE_MAGIC[i]]) !== '-') { u = 4; usoOutro += Q[i]; }
      UC[i] = u; RS[i] = resK[C.RESOLUCAO[i]];
    }

    // fluxos: Defeito › Problema › Solução
    const fmap = new Map(), FD = [], FP = [], FS = [], FLW = new Uint16Array(n);
    for (let i = 0; i < n; i++) {
      const k = C.DEFEITO[i] * 4194304 + C.PROBLEMA[i] * 2048 + C.SOLUCAO[i];
      let f = fmap.get(k); if (f === undefined) { f = FD.length; fmap.set(k, f); FD.push(C.DEFEITO[i]); FP.push(C.PROBLEMA[i]); FS.push(C.SOLUCAO[i]); }
      FLW[i] = f;
    }


    return { n, C, RT, RP, Q, CGQ, temCG, TC, UC, RS, FLW, FD, FP, FS, V, dias, meses, ref: c.ref, avisos: (c.avisos || []).slice(), linhas: c.linhas, totMes: c.total_mes, formatoData: 'AAAA-MM-DD (já conferido pelo MAPI)' };
  }

  // ---------------- Estado ----------------
  // o app sempre abre na visão por Mês (o foco é o resultado mensal; os dias variam muito)
  let D = null, info = null, prob = null;
  const FIL0 = { CO: -1, REDE: -1, PRODUTO: -1, TIPO_OS: -1 };
  const FIL_NOME = { CO: 'CO', REDE: 'Rede', PRODUTO: 'Produto', TIPO_OS: 'Tipo OS' };
  const S = { pg: 'painel', per: 'MES', idx: { DIA: -1, SEMANA: -1, MES: -1 }, fil: { ...FIL0 }, wd: -1, menu: null, info: new Set(), gTab: 'CO', gMet: 'vol', fxTab: 'DEFEITO', fxMet: 'vol', fxOutros: false, aberto: new Set(), dTab: 'up', fOrd: 'vol', faixa: false, tabTodos: false };
  // o app sempre abre no Painel, na visão por Mês: nada da sessão anterior é lembrado
  try { localStorage.removeItem('sn-estado'); } catch (e) { /* sem armazenamento */ }

  // grupos com conta própria (lista "por grupo" e por funcionalidade)
  const GRUPOS = ['CO', 'PRODUTO', 'REDE', 'TIPO_OS', 'FUNCIONALIDADE'];
  const GS = 6;               // por valor: total, devido, indevido, resolvidos, elegíveis, usou a tempo
  let GOFF = {}, VL = 0, SEMANAS = null, CACHE = new Map(), TOT = null;
  // vetor de cada período: 0 total · 1-4 tipos · 5 resolvidos · 6 elegíveis · 7-11 usos · 12-15 tipos dos elegíveis · 16-19 tipos dos sem funcionalidade
  const NB = 21;             // 20 = acionaram o Centro de Gerência
  const FS = 4;              // por fluxo e período: total, resolvidos, indevidos, devidos
  function setD(d) {
    D = d; CACHE = new Map(); SEMANAS = null;
    let o = NB; GOFF = {}; for (const g of GRUPOS) { GOFF[g] = o; o += D.V[g].length * GS; } VL = o;
    TOT = {}; for (const g of Object.keys(FIL0)) { const t = new Float64Array(D.V[g].length); for (let i = 0; i < D.n; i++) if (D.RT[i] === 1) t[D.C[g][i]] += D.Q[i]; TOT[g] = t; }
    for (const k of ['DIA', 'SEMANA', 'MES']) { const L = lista(k); if (S.idx[k] < 0 || S.idx[k] >= L.length) S.idx[k] = L.length - 1; }
  }
  function semanas() {
    const out = [];
    D.dias.forEach((d, k) => {
      const w = wdDe(d.ini), seg = somaDias(d.ini, -((w + 6) % 7));
      let s = out[out.length - 1];
      if (!s || s.ini !== seg) { s = { tipo: 'SEMANA', ini: seg, fim: somaDias(seg, 6), dias: 0, idx: [] }; out.push(s); }
      s.dias++; s.idx.push(k);
    });
    out.forEach(s => { s.parcial = s.dias < 7; s.de = D.dias[s.idx[0]].ini; s.ate = D.dias[s.idx[s.idx.length - 1]].ini; });
    return out;
  }
  function lista(t) { if (!D) return []; if (t === 'SEMANA') return SEMANAS || (SEMANAS = semanas()); if (t === 'MES') return D.meses; return S.wd >= 0 ? diasWd(S.wd).L : D.dias; }
  // filtro "Só segundas…" (visão por dia): só os dias daquele dia da semana
  const WDC = new Map();
  function diasWd(w) { if (!WDC.has(w)) { const ix = []; D.dias.forEach((p, k) => { if (wdDe(p.ini) === w) ix.push(k); }); WDC.set(w, { ix, L: ix.map(k => D.dias[k]) }); } return WDC.get(w); }
  const filKey = f => Object.keys(FIL0).map(k => f[k]).join(',');
  const semFiltro = f => Object.keys(FIL0).every(k => f[k] < 0);

  // contas de todos os períodos de um tipo, com o filtro aplicado
  function calc(per, f = S.fil) {
    if (per !== 'DIA' || S.wd < 0) return calcBase(per, f);
    const key = 'WD' + S.wd + '|' + filKey(f);
    if (CACHE.has(key)) return CACHE.get(key);
    const b = calcBase('DIA', f), { ix, L } = diasWd(S.wd), nP = L.length, nF = D.FD.length;
    const V = new Float64Array(nP * VL), FL = new Float64Array(nF * nP * FS);
    ix.forEach((k, j) => V.set(b.V.subarray(k * VL, (k + 1) * VL), j * VL));
    for (let fl = 0; fl < nF; fl++) ix.forEach((k, j) => { const o = (fl * b.nP + k) * FS, o2 = (fl * nP + j) * FS; for (let x = 0; x < FS; x++) FL[o2 + x] = b.FL[o + x]; });
    const r = { L, V, FL, nP }; CACHE.set(key, r); return r;
  }
  function calcBase(per, f) {
    const key = per + '|' + filKey(f);
    if (CACHE.has(key)) return CACHE.get(key);
    let r;
    if (per === 'SEMANA') {
      const b = calcBase('DIA', f), W = lista('SEMANA'), nP = W.length, nF = D.FD.length;
      const V = new Float64Array(nP * VL), FL = new Float64Array(nF * nP * FS);
      W.forEach((w, j) => {
        for (const d of w.idx) {
          for (let x = 0; x < VL; x++) V[j * VL + x] += b.V[d * VL + x];
        }
      });
      const nPd = b.L.length;
      for (let fl = 0; fl < nF; fl++) W.forEach((w, j) => { for (const d of w.idx) { const o = (fl * nPd + d) * FS, o2 = (fl * nP + j) * FS; for (let x = 0; x < FS; x++) FL[o2 + x] += b.FL[o + x]; } });
      r = { L: W, V, FL, nP };
    } else {
      const L = per === 'MES' ? D.meses : D.dias, nP = L.length, tipo = per === 'MES' ? 1 : 0, nF = D.FD.length;
      const V = new Float64Array(nP * VL), FL = new Float64Array(nF * nP * FS);
      const { C, RT, RP, Q, CGQ, TC, UC, RS, FLW } = D;
      const fc = Object.keys(FIL0).filter(k => f[k] >= 0).map(k => [C[k], f[k]]);
      const gc = GRUPOS.map(g => [C[g], GOFF[g]]);
      for (let i = 0; i < D.n; i++) {
        if (RT[i] !== tipo) continue;
        let ok = true; for (const [col, v] of fc) if (col[i] !== v) { ok = false; break; }
        if (!ok) continue;
        const p = RP[i], q = Q[i], b = p * VL, t = TC[i], u = UC[i], rs = RS[i];
        V[b] += q; if (t < 4) V[b + 1 + t] += q; V[b + 20] += CGQ[i];
        if (rs) V[b + 5] += q;
        if (u >= 0) { V[b + 6] += q; V[b + 7 + u] += q; if (t < 4) V[b + 12 + t] += q; } else if (t < 4) V[b + 16 + t] += q;
        for (const [col, off] of gc) {
          const o = b + off + col[i] * GS; V[o] += q;
          if (t === 0) V[o + 1] += q; else if (t === 1) V[o + 2] += q;
          if (rs) V[o + 3] += q;
          if (u >= 0) { V[o + 4] += q; if (u === 0) V[o + 5] += q; }
        }
        const o = (FLW[i] * nP + p) * FS; FL[o] += q; if (rs) FL[o + 1] += q; if (t === 1) FL[o + 2] += q; else if (t === 0) FL[o + 3] += q;
      }
      r = { L, V, FL, nP };
    }
    CACHE.set(key, r);
    return r;
  }
  const vet = (r, j) => r.V.subarray(j * VL, (j + 1) * VL);

  // ---------------- Indicadores ----------------
  // maior: true = quanto maior, pior (ex.: % indevido)
  const IND = {
    indev: { nome: '% Indevido', curto: 'Indevido', maior: true, f: v => v[1] + v[2] > 0 ? v[2] / (v[1] + v[2]) : null, base: v => v[2], baseNome: 'acionamentos indevidos' },
    resol: { nome: 'Resolutividade', curto: 'Resolutiv.', maior: false, f: v => v[0] > 0 ? v[5] / v[0] : null, base: v => v[5], baseNome: 'acionamentos resolvidos' },
    usab: { nome: 'Usabilidade do MagicTool', curto: 'Usabilidade', maior: false, f: v => v[6] > 0 ? v[7] / v[6] : null, base: v => v[7], baseNome: 'usaram antes de ligar' },
    cg: { nome: 'Acionamento do Centro de Gerência', curto: 'CG', maior: true, f: v => D && D.temCG && v[0] > 0 ? v[20] / v[0] : null, base: v => v[20], baseNome: 'acionaram o Centro de Gerência' }
  };
  function mediana(a) { const s = a.filter(x => x != null && isFinite(x)).sort((x, y) => x - y); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
  // mediana dos demais períodos (sem o próprio e, se houver o bastante, sem os parciais)
  function medDemais(vals, L, j) {
    let o = vals.filter((x, k) => k !== j && x != null && !L[k].parcial);
    if (o.length < 3) o = vals.filter((x, k) => k !== j && x != null);
    return mediana(o);
  }
  function sta(v, med, maior) {
    if (v == null || med == null) return 'na';
    if (med === 0) return v === 0 ? 'ok' : maior ? 'bad' : 'ok';
    const pior = maior ? (v - med) / med : (med - v) / med;
    return pior <= 0 ? 'ok' : pior <= ATENCAO ? 'warn' : 'bad';
  }
  const STXT = { ok: 'Normal', warn: 'Em atenção', bad: 'Crítico', na: 'Sem dados' };
  const COR = { ok: '#99CC33', warn: '#FF9901', bad: '#EC357D', na: '#cfc6da' };
  const serie = (r, ind) => r.L.map((p, j) => IND[ind].f(vet(r, j)));

  // ---------------- Rótulos de período ----------------
  const unid = () => S.per === 'DIA' ? 'dia' : S.per === 'SEMANA' ? 'semana' : 'mês';
  const porUnid = () => S.per === 'DIA' && S.wd >= 0 ? `· só ${WDP[S.wd]}` : `por ${unid()}`;
  const demais = () => S.per === 'DIA' ? (S.wd >= 0 ? `das demais ${WDP[S.wd]}` : 'dos demais dias') : S.per === 'SEMANA' ? 'das demais semanas' : 'dos demais meses';
  const diaCurto = s => `${WD[wdDe(s)]}, ${+s.slice(8, 10)}/${MES[+s.slice(5, 7) - 1]}`;
  const rotulo = p => p.tipo === 'DIA' ? diaCurto(p.ini) : p.tipo === 'SEMANA' ? `${ddmm(p.ini)} a ${ddmm(p.fim)}` : `${MESES_NOME[+p.ini.slice(5, 7) - 1]}/${p.ini.slice(2, 4)}`;
  const rotuloCurto = p => p.tipo === 'DIA' ? `${+p.ini.slice(8, 10)}/${MES[+p.ini.slice(5, 7) - 1]}` : p.tipo === 'SEMANA' ? `${ddmm(p.ini)} a ${ddmm(p.fim)}` : `${MES[+p.ini.slice(5, 7) - 1]}/${p.ini.slice(2, 4)}`;
  const linhasX = p => p.tipo === 'DIA' ? [S.wd >= 0 ? ddmm(p.ini) : String(+p.ini.slice(8, 10)), WD[wdDe(p.ini)].toUpperCase()] : p.tipo === 'SEMANA' ? [ddmm(p.ini), 'a ' + ddmm(p.fim)] : [MES[+p.ini.slice(5, 7) - 1].toUpperCase(), p.ini.slice(0, 4)];
  const parcialTxt = p => !p.parcial ? '' : p.tipo === 'SEMANA' ? `parcial: ${p.dias} de 7 dias` : `parcial: ${p.dias} de ${diasNoMes(...ymd(p.ini).slice(0, 2))} dias`;
  const antTxt = () => S.per === 'DIA' ? (S.wd >= 0 ? 'mesmo dia da semana anterior' : 'dia anterior') : S.per === 'SEMANA' ? 'semana anterior' : 'mês anterior';

  // ---------------- Gráficos (SVG) ----------------
  const W = 338, PW = 300;
  function janela() { const L = lista(S.per), j = S.idx[S.per], k = Math.min(JANELA, L.length); let ini = Math.max(0, j - k + 1); if (ini + k > L.length) ini = L.length - k; return { ini, k, j }; }
  function geo(k) { const cw = PW / JANELA, larg = cw * k, x0 = (PW - larg) / 2; return { cw, bw: Math.min(30, cw * .56), cx: c => x0 + c * cw + cw / 2 }; }
  const halo = 'stroke="#fff" stroke-width="3" paint-order="stroke" stroke-linejoin="round"';
  const hach = id => `<defs><pattern id="${id}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2.6" height="6" fill="#fff" opacity=".55"/></pattern></defs>`;
  function eixoX(L, ini, k, g, H, j, off = 0) {
    let s = '';
    for (let c = 0; c < k; c++) {
      const p = L[ini + c], [a, b] = linhasX(p), sel = ini + c === j, dom = p.tipo === 'DIA' && wdDe(p.ini) === 0;
      const cor = sel ? '#642A90' : dom ? '#c41a60' : '#5b5068';
      s += `<text x="${g.cx(c)}" y="${H + 15 + off}" text-anchor="middle" font-size="${p.tipo === 'SEMANA' ? 9.5 : 11.5}" font-weight="${sel ? 800 : 650}" fill="${cor}">${esc(a)}</text><text x="${g.cx(c)}" y="${H + 28 + off}" text-anchor="middle" font-size="9.5" font-weight="${sel ? 800 : 600}" fill="${sel ? '#642A90' : dom ? '#c41a60' : '#9a90a8'}">${esc(b)}</text>`;
    }
    return s;
  }
  function fundoSel(ini, k, g, H, j, off = 0) { const c = j - ini; if (c < 0 || c >= k) return ''; return `<rect x="${g.cx(c) - g.cw / 2 + 2}" y="0" width="${g.cw - 4}" height="${H + 34 + off}" rx="12" fill="#f3ecf9" stroke="#d5bfe7"/>`; }
  function toques(ini, k, g, H, off = 0) { let s = ''; for (let c = 0; c < k; c++) s += `<rect class="col" data-act="per" data-i="${ini + c}" x="${g.cx(c) - g.cw / 2}" y="0" width="${g.cw}" height="${H + 34 + off}" fill="transparent"/>`; return s; }
  const compacto = v => v >= 100000 ? (v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 0 }) + ' mil' : fmtInt(v);
  function passo(max, alvo) { const bruto = max / alvo || 1, p = Math.pow(10, Math.floor(Math.log10(bruto))), n = bruto / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; }

  // barras empilhadas: devido · indevido · improdutivo · indefinido
  function chartTipos(r) {
    const { ini, k, j } = janela(), g = geo(k), H = 150, T = 20;
    const vals = []; for (let c = 0; c < k; c++) vals.push(vet(r, ini + c));
    const max = Math.max(1, ...vals.map(v => v[0]));
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H + 36}" role="img" aria-label="Acionamentos por ${unid()}">${hach('hT')}${fundoSel(ini, k, g, H, j)}`;
    vals.forEach((v, c) => {
      const p = r.L[ini + c]; let y = H; const x = g.cx(c) - g.bw / 2;
      [0, 1, 2, 3, 4].forEach(t => {
        const q = t < 4 ? v[1 + t] : v[0] - v[1] - v[2] - v[3] - v[4]; if (q <= 0) return;
        const h = q / max * (H - T); y -= h;
        s += `<rect class="bar" x="${x}" y="${y}" width="${g.bw}" height="${h}" fill="${t < 4 ? TIPO_COR[t] : '#e6e0ee'}"/>`;
        if (p.parcial) s += `<rect x="${x}" y="${y}" width="${g.bw}" height="${h}" fill="url(#hT)"/>`;
      });
      s += `<text x="${g.cx(c)}" y="${y - 5}" text-anchor="middle" font-size="9.5" font-weight="${ini + c === j ? 800 : 650}" fill="#1f1530" ${halo}>${compacto(v[0])}</text>`;
    });
    return s + eixoX(r.L, ini, k, g, H, j) + toques(ini, k, g, H) + '</svg>';
  }
  // barras de um percentual, coloridas pela situação, com a mediana tracejada
  function chartPct(r, ind, med) {
    const { ini, k, j } = janela(), g = geo(k), H = 140, T = 18, I = IND[ind];
    const vals = []; for (let c = 0; c < k; c++) vals.push(I.f(vet(r, ini + c)));
    const okv = vals.filter(v => v != null); const top = Math.max(med || 0, ...okv, 0.01);
    let lo = 0; const mn = Math.min(...okv, med == null ? 1 : med);
    if (!I.maior && mn > .35) lo = Math.max(0, Math.floor((mn - .12) * 10) / 10);   // percentuais altos: eixo começa mais perto
    const hi = Math.min(1, top + (top - lo) * .12), Y = v => H - (v - lo) / (hi - lo || 1) * (H - T);
    const OFF = 15;            // linha do volume na base das barras
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H + 36 + OFF}" role="img" aria-label="${esc(I.nome)} por ${unid()}">${hach('hP' + ind)}${fundoSel(ini, k, g, H, j, OFF)}`;
    const st = passo(hi - lo, 4);
    for (let v = Math.ceil(lo / st) * st; v <= hi + 1e-9; v += st) { const y = Y(v); s += `<line x1="0" x2="${PW}" y1="${y}" y2="${y}" stroke="#eee8f4"/><text x="${PW + 6}" y="${y + 3.5}" font-size="9.5" fill="#9a90a8">${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: st < 0.01 ? 1 : 0 })}%</text>`; }
    vals.forEach((v, c) => {
      if (v == null) return;
      const p = r.L[ini + c], cor = COR[sta(v, med, I.maior)], y = Y(Math.max(lo, v)), x = g.cx(c) - g.bw / 2;
      s += `<rect class="bar" x="${x}" y="${y}" width="${g.bw}" height="${Math.max(1, H - y)}" rx="4" fill="${cor}"/>`;
      if (p.parcial) s += `<rect x="${x}" y="${y}" width="${g.bw}" height="${Math.max(1, H - y)}" rx="4" fill="url(#hP${ind})"/>`;
      s += `<text x="${g.cx(c)}" y="${y - 5}" text-anchor="middle" font-size="10" font-weight="${ini + c === j ? 800 : 700}" fill="#1f1530" ${halo}>${ppc(v)}</text>`;
    });
    if (med != null) { const y = Y(med); s += `<line x1="0" x2="${PW}" y1="${y}" y2="${y}" stroke="#3a2d4a" stroke-width="1.4" stroke-dasharray="5 4"/>`; }
    // quantidade do próprio indicador (o numerador do %) embaixo de cada barra
    for (let c = 0; c < k; c++) { const b = I.base(vet(r, ini + c)); s += `<text x="${g.cx(c)}" y="${H + 13}" text-anchor="middle" font-size="9.5" font-weight="${ini + c === j ? 800 : 650}" fill="#1f1530">${fmtInt(b)}</text>`; }
    return s + eixoX(r.L, ini, k, g, H, j, OFF) + toques(ini, k, g, H, OFF) + '</svg>';
  }
  // linha da participação de um fluxo (detalhe)
  function chartPart(vals, L, med) {
    const { ini, k, j } = janela(), g = geo(k), H = 120, T = 18;
    const w = vals.slice(ini, ini + k), top = Math.max(med || 0, ...w.filter(v => v != null), 0.001) * 1.18, Y = v => H - v / top * (H - T);
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H + 36}" role="img" aria-label="Participação do fluxo por ${unid()}">${hach('hF')}${fundoSel(ini, k, g, H, j)}`;
    w.forEach((v, c) => {
      if (v == null) return; const y = Y(v), x = g.cx(c) - g.bw / 2, p = L[ini + c];
      const rel = med ? (v - med) / med : 0, cor = rel > DESVIO ? '#EC357D' : rel < -DESVIO ? '#99CC33' : '#b48fd3';
      s += `<rect class="bar" x="${x}" y="${y}" width="${g.bw}" height="${Math.max(1, H - y)}" rx="4" fill="${cor}"/>`;
      if (p.parcial) s += `<rect x="${x}" y="${y}" width="${g.bw}" height="${Math.max(1, H - y)}" rx="4" fill="url(#hF)"/>`;
      s += `<text x="${g.cx(c)}" y="${y - 5}" text-anchor="middle" font-size="10" font-weight="700" fill="#1f1530" ${halo}>${ppc(v)}</text>`;
    });
    if (med != null) { const y = Y(med); s += `<line x1="0" x2="${PW}" y1="${y}" y2="${y}" stroke="#3a2d4a" stroke-width="1.4" stroke-dasharray="5 4"/>`; }
    return s + eixoX(L, ini, k, g, H, j) + '</svg>';
  }

  // ---------------- Partes comuns ----------------
  const infoBtn = (k, html) => `<div class="info"><button class="bi${S.info.has(k) ? ' on' : ''}" data-act="info" data-k="${k}" aria-label="Como ler este cartão">i</button>${S.info.has(k) ? `<div class="hint dobra">${html}</div>` : ''}</div>`;
  function faixa() {
    const atual = D.ref >= hojeIso(-1);
    let cls = atual ? '' : 'warn', ic = atual ? IC.ok : IC.al, tx = atual ? 'Dados atualizados' : 'Base atrasada';
    if (info && info.origem === 'cópia') { cls = 'warn'; ic = IC.al; tx = 'Sem conexão: últimos dados salvos'; }
    if (prob) { cls = prob.tipo; ic = IC.al; tx = prob.titulo; }
    else if (D.avisos.length && !cls) { cls = 'warn'; ic = IC.al; tx = 'Dados com avisos'; }
    let det = '';
    if (S.faixa) {
      const d0 = D.dias[0], d1 = D.dias[D.dias.length - 1], m0 = D.meses[0], m1 = D.meses[D.meses.length - 1];
      det = `<div class="det">
        <div class="lin"><span>Dados até</span><b>${fmtData(D.ref)}</b></div>
        <div class="lin"><span>Visão por dia</span><b>${d0 ? `${fmtData(d0.ini)} a ${fmtData(d1.ini)} (${D.dias.length} dias)` : '—'}</b></div>
        <div class="lin"><span>Visão por mês</span><b>${m0 ? `${MES[+m0.ini.slice(5, 7) - 1]}/${m0.ini.slice(2, 4)} a ${MES[+m1.ini.slice(5, 7) - 1]}/${m1.ini.slice(2, 4)} (${D.meses.length} meses)` : '—'}</b></div>
        <div class="lin"><span>Acionamentos (visão por mês)</span><b>${fmtInt(D.totMes)}</b></div>
        <div class="lin"><span>Linhas</span><b>${fmtInt(D.linhas)}</b></div>
                <div class="lin"><span>Origem</span><b>${info && info.origem === 'cópia' ? 'cópia salva no aparelho (cifrada)' : 'publicado pelo MAPI'}${info && info.quando ? '<br><small>' + fmtDT(info.quando) + '</small>' : ''}</b></div>
        ${prob ? `<div class="lin"><span>${esc(prob.titulo)}</span></div><ul>${prob.itens.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        ${D.avisos.length ? `<div class="lin"><span>Avisos</span></div><ul>${D.avisos.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      </div>`;
    }
    return `<div class="bstrip ${cls}"><button data-act="faixa" aria-expanded="${S.faixa}">${ic}<span class="tx">${esc(tx)}</span><span class="ate">dados até ${ddmm(D.ref)}</span>${IC.chev}</button>${det}</div>`;
  }
  function navBar() {
    const L = lista(S.per), j = S.idx[S.per], p = L[j], dom = p.tipo === 'DIA' && wdDe(p.ini) === 0;
    return `<div class="navrow"><div class="nav">
      <button class="a" data-act="ant" ${j <= 0 ? 'disabled' : ''} aria-label="${esc(antTxt())}">${IC.l}</button>
      <button class="dbt${dom ? ' dom' : ''}" data-act="cal" aria-label="Escolher o período"><span>${esc(rotulo(p))}</span>${p.parcial ? `<small>${esc(parcialTxt(p))}</small>` : ''}</button>
      <button class="a" data-act="prox" ${j >= L.length - 1 ? 'disabled' : ''} aria-label="Próximo período">${IC.r}</button>
    </div>${S.per === 'DIA' ? wdMenu() : ''}</div>`;
  }
  function wdMenu() {
    const tem = new Set(D.dias.map(p => wdDe(p.ini)));
    return `<div class="wdbox"><button class="chip${S.wd >= 0 ? ' on' : ''}" data-act="menu" data-k="WD" aria-haspopup="menu" aria-expanded="${S.menu === 'WD'}">${S.wd < 0 ? 'Todos os dias' : 'Só ' + WDP[S.wd]} ${IC.dd}</button>
      ${S.menu === 'WD' ? `<div class="menu" role="menu"><button data-act="wd" data-v="-1" class="${S.wd < 0 ? 'on' : ''}">Todos os dias${S.wd < 0 ? IC.ck : ''}</button><hr>${[1, 2, 3, 4, 5, 6, 0].filter(w => tem.has(w)).map(w => `<button data-act="wd" data-v="${w}" class="${S.wd === w ? 'on' : ''}">Só ${WDP[w]}${S.wd === w ? IC.ck : ''}</button>`).join('')}</div>` : ''}</div>`;
  }
  function capsulas() {
    const caps = Object.keys(FIL0).map(k => {
      const v = S.fil[k], on = v >= 0, txt = on ? D.V[k][v] : FIL_NOME[k];
      let menu = '';
      if (S.menu === k) {
        const ord = D.V[k].map((nome, i) => ({ nome, i, t: TOT[k][i] })).sort((a, b) => ehNI(a.nome) - ehNI(b.nome) || b.t - a.t);
        menu = `<div class="menu" role="menu"><button data-act="fil" data-k="${k}" data-v="-1" class="${on ? '' : 'on'}">Todos</button><hr>${ord.map(o => `<button data-act="fil" data-k="${k}" data-v="${o.i}" class="${o.i === v ? 'on' : ''}">${esc(o.nome)}<small>${compacto(o.t)}</small></button>`).join('')}</div>`;
      }
      return `<div class="fcap"><button class="cap${on ? ' on' : ''}" data-act="menu" data-k="${k}" aria-expanded="${S.menu === k}" aria-label="Filtro ${FIL_NOME[k]}"><span>${esc(txt)}</span>${IC.dd}</button>${menu}</div>`;
    }).join('');
    const ativos = Object.keys(FIL0).filter(k => S.fil[k] >= 0);
    const fx = ativos.length ? `<button class="filtro" data-act="semfil"><span class="ft"><small>Filtro aplicado em todas as páginas</small><b>${ativos.map(k => esc(D.V[k][S.fil[k]])).join(' · ')}</b></span><span class="fx" aria-label="Tirar filtros">✕</span></button>` : '';
    return `<div class="fcaps">${caps}</div>${fx}`;
  }
  function trilho(v, med, maior, lo = 0, hi = 1) {
    if (v == null) return '';
    const pos = x => Math.max(0, Math.min(100, (x - lo) / (hi - lo) * 100));
    return `<div class="mtrack"><div class="mfill" style="width:${pos(v)}%;background:${COR[sta(v, med, maior)]}"></div>${med != null ? `<div class="mmark" style="left:${pos(med)}%"></div>` : ''}</div>
      <div class="mleg"><span style="left:0">${Math.round(lo * 100)}%</span>${med != null ? `<span style="left:${pos(med)}%;transform:translateX(-50%)">mediana ${pct(med)}</span>` : ''}<span style="right:0">${Math.round(hi * 100)}%</span></div>`;
  }
  function comparacao(v, ant, med, maior) {
    const sv = (a, b) => { const d = a - b; if (Math.abs(d) < 0.0005) return '<span class="neu">= </span>'; const pior = maior ? d > 0 : d < 0; return `<b class="${pior ? 'dn' : 'up'}">${d > 0 ? '▲' : '▼'} ${pp(d)}</b>`; };
    const partes = [];
    if (ant != null && v != null) partes.push(`${sv(v, ant)} vs ${antTxt()}`);
    if (med != null && v != null) { const d = v - med; partes.push(Math.abs(d) < 0.0005 ? 'na mediana' : `<b class="${(maior ? d > 0 : d < 0) ? 'dn' : 'up'}">${pp(d)} ${d > 0 ? 'acima' : 'abaixo'}</b> da mediana`); }
    return partes.length ? `<div class="vs">${partes.join(' · ')}</div>` : '';
  }
  // variação de volume: em períodos parciais compara a média por dia
  function varVol(r, j) {
    if (j <= 0) return '';
    const a = vet(r, j)[0], b = vet(r, j - 1)[0], pa = r.L[j], pb = r.L[j - 1];
    const porDia = pa.parcial || pb.parcial || pa.dias !== pb.dias;
    const x = porDia ? a / pa.dias : a, y = porDia ? b / pb.dias : b;
    if (!y) return '';
    const d = x / y - 1;
    return `<b>${d > 0.0005 ? '▲' : d < -0.0005 ? '▼' : '='} ${pct(Math.abs(d))}</b> ${porDia ? 'na média por dia ' : ''}vs ${antTxt()}`;
  }

  // ---------------- Página: Painel ----------------
  function cardAcionamentos(r) {
    const j = S.idx[S.per], v = vet(r, j), tot = v[0];
    const partes = TIPOS.map((t, k) => ({ k, q: v[1 + k] }));
    const pb = tot > 0 ? partes.map(x => `<i style="width:${x.q / tot * 100}%;background:${TIPO_COR[x.k]}"></i>`).join('') : '';
    return `<div class="card" id="cAcion">
      ${navBar()}${capsulas()}
      <div class="divi" style="margin-top:10px"><div class="lbl2"><span class="lbl">Acionamentos do CO</span><span class="lbl lsum">${S.per === 'DIA' ? '' : fmtInt(tot / r.L[j].dias) + ' por dia'}</span></div>
      <div class="hero"><span class="big num">${fmtInt(tot)}</span></div>
      <div class="vs" style="margin:2px 0 0">${varVol(r, j)}</div>
      <div class="comp">${pb}</div>
      <div class="tipos4">${partes.map(x => `<div style="border-top-color:${TIPO_COR[x.k]}"><span>${TIPO_NOME[x.k]}</span><b>${fmtInt(x.q)}</b><em style="color:${x.k === 3 ? '#5b5068' : TIPO_COR[x.k]}">${pct(tot ? x.q / tot : null)}</em></div>`).join('')}</div></div>
      <div class="divi"><div class="lbl2"><span class="lbl">Acionamentos ${porUnid()}</span></div>
      ${chartTipos(r)}
      <div class="leg">${TIPOS.map((t, k) => `<span><i style="background:${TIPO_COR[k]}"></i>${TIPO_NOME[k]}</span>`).join('')}</div></div>
      ${infoBtn('acion', `<p><b>Devido:</b> o técnico precisava do CO. <b>Indevido:</b> o técnico poderia ter resolvido sem ligar (não usou o MagicTool quando devia, ou foi um processo de campo). <b>Improdutivo:</b> queda de ligação sem funcionalidade. <b>Indefinido:</b> o atendente não concluiu o registro.</p><p>Nos fluxos com funcionalidade no MagicTool, devido ou indevido vem da regra do MagicTool. Nos fluxos <b>Sem Funcionalidade</b>, vale a classificação do próprio atendente.</p><p>${S.per === 'DIA' ? '' : 'Períodos parciais aparecem hachurados; a variação usa a média por dia. '}Toque numa coluna para ir àquele ${unid()}.</p>`)}
    </div>`;
  }
  function cardIndicador(r, ind, id, titulo, extra, infoHtml, hi = 1) {
    const I = IND[ind], j = S.idx[S.per], vals = serie(r, ind), v = vals[j], med = medDemais(vals, r.L, j), st = sta(v, med, I.maior);
    return `<div class="card" id="${id}">
      <div class="ch"><h2>${titulo} <small>· ${esc(rotuloCurto(r.L[j]))}</small></h2></div>
      <div class="hero"><span class="big md num">${pct(v)}</span><span class="pill ${st}">${STXT[st]}</span></div>
      ${comparacao(v, j > 0 ? vals[j - 1] : null, med, I.maior)}
      ${trilho(v, med, I.maior, 0, hi)}
      ${extra || ''}
      <div class="divi"><div class="lbl2"><span class="lbl">${esc(I.nome)} ${porUnid()}</span></div>
      ${chartPct(r, ind, med)}
      <div class="leg"><span><i style="background:#99CC33"></i>Normal</span><span><i style="background:#FF9901"></i>Em atenção</span><span><i style="background:#EC357D"></i>Crítico</span><span><i class="tr"></i>mediana ${demais()}</span></div>
      <div class="hint" style="margin-top:4px">Número embaixo da barra: quantidade (${esc(I.baseNome)}).</div></div>
      ${infoBtn(id, infoHtml)}
    </div>`;
  }
  function cardIndevido(r) {
    const v = vet(r, S.idx[S.per]);
    const extra = `<div class="stats"><div class="st"><div class="k">Devido</div><div class="v">${fmtInt(v[1])}</div></div><div class="st"><div class="k">Indevido</div><div class="v">${fmtInt(v[2])}</div></div><div class="st"><div class="k">Fora da conta</div><div class="v">${fmtInt(v[3] + v[4])}</div><div class="x" style="color:var(--ink3)">improd. + indef.</div></div></div>`;
    return cardIndicador(r, 'indev', 'cIndev', 'Acionamento indevido', extra,
      `<p><b>% Indevido = indevidos ÷ (devidos + indevidos).</b> Improdutivos e indefinidos ficam fora da conta, porque não dizem se o técnico precisava ligar.</p><p>Quanto <b>menor</b>, melhor. A cor compara com a mediana ${demais()}: até 10% acima é <b>Em atenção</b>; mais que isso, <b>Crítico</b>.</p>`);
  }
  function cardResol(r) {
    const v = vet(r, S.idx[S.per]);
    const extra = `<div class="stats"><div class="st"><div class="k">Resolvidos</div><div class="v">${fmtInt(v[5])}</div></div><div class="st"><div class="k">Rechamou</div><div class="v">${fmtInt(v[0] - v[5])}</div></div><div class="st"><div class="k">Acionamentos</div><div class="v">${fmtInt(v[0])}</div></div></div>`;
    return cardIndicador(r, 'resol', 'cResol', 'Resolutividade', extra,
      `<p><b>Resolutividade = atendimentos resolvidos ÷ total de acionamentos</b> (campo RESOLUÇÃO: Resolvido ou Rechamou).</p><p>Quanto <b>maior</b>, melhor. A cor compara com a mediana ${demais()}: até 10% abaixo é <b>Em atenção</b>; mais que isso, <b>Crítico</b>.</p>`);
  }
  function cardCG(r) {
    const j = S.idx[S.per], v = vet(r, j), vals = serie(r, 'cg'), med = medDemais(vals, r.L, j);
    const topo = Math.max(med || 0, ...vals.filter(x => x != null), 0.01) * 1.25;
    const hi = Math.min(1, Math.ceil(topo * 100) / 100);       // escala da barra: percentuais baixos ficam visíveis
    const extra = `<div class="stats"><div class="st"><div class="k">Acionaram o CG</div><div class="v">${fmtInt(v[20])}</div></div><div class="st"><div class="k">Sem CG</div><div class="v">${fmtInt(v[0] - v[20])}</div></div><div class="st"><div class="k">Acionamentos</div><div class="v">${fmtInt(v[0])}</div></div></div>`;
    return cardIndicador(r, 'cg', 'cCG', 'Acionamento Centro de Gerência', extra,
      `<p><b>% CG = atendimentos em que o operador acionou o Centro de Gerência ÷ total de acionamentos.</b> Conta como acionamento do CG quando o ID_GPS foi preenchido.</p><p>Quanto <b>menor</b>, melhor. A cor compara com a mediana ${demais()}: até 10% acima é <b>Em atenção</b>; mais que isso (muito acima da mediana), <b>Crítico</b>.</p>`, hi);
  }
  const GTAB = [['CO', 'CO'], ['PRODUTO', 'Produto'], ['REDE', 'Rede'], ['TIPO_OS', 'Tipo de OS']];
  const GMET = [['vol', 'Acionamentos'], ['resol', 'Resolutividade'], ['indev', '% Indevido']];
  function cardGrupos(r) {
    const j = S.idx[S.per], g = S.gTab, off = GOFF[g], v = vet(r, j), I = IND[S.gMet];
    const metr = o => S.gMet === 'vol' ? v[o] : S.gMet === 'indev' ? (v[o + 1] + v[o + 2] > 0 ? v[o + 2] / (v[o + 1] + v[o + 2]) : null) : (v[o] > 0 ? v[o + 3] / v[o] : null);
    const geral = S.gMet === 'vol' ? null : I.f(v);
    const itens = D.V[g].map((nome, i) => ({ nome, i, o: off + i * GS })).filter(x => v[x.o] > 0).map(x => ({ ...x, n: v[x.o], m: metr(x.o) }));
    itens.sort((a, b) => ehNI(a.nome) - ehNI(b.nome) || (S.gMet === 'vol' ? b.n - a.n : (b.m ?? -1) - (a.m ?? -1) || b.n - a.n));   // % indevido e resolutividade: do maior para o menor
    const max = Math.max(1, ...itens.map(x => S.gMet === 'vol' ? x.n : x.m || 0));
    const escala = S.gMet === 'vol' ? max : Math.min(1, Math.max(max, geral || 0) * 1.1);
    const lin = itens.map(x => {
      const sel = S.fil[g] === x.i, pouco = x.n < POUCO;
      const st = S.gMet === 'vol' ? 'na' : pouco ? 'na' : sta(x.m, geral, I.maior);
      const val = S.gMet === 'vol' ? fmtInt(x.n) : pct(x.m);
      const larg = S.gMet === 'vol' ? x.n / escala : (x.m || 0) / escala;
      return `<button class="gi${sel ? ' sel' : ''}" data-act="gsel" data-k="${g}" data-v="${x.i}"><span class="gt"><span class="gn"><b>${esc(x.nome)}</b><small>${S.gMet === 'vol' ? pct(v[0] ? x.n / v[0] : null) + ' do total' : fmtInt(x.n) + ' acion.'}</small></span><span class="gv c-${S.gMet === 'vol' ? 'na' : st}" style="${S.gMet === 'vol' ? 'color:var(--ink)' : ''}">${val}</span></span>
        <span class="gtr"><i style="width:${larg * 100}%;background:${S.gMet === 'vol' ? '#b48fd3' : COR[st]}"></i>${geral != null ? `<em class="gref" style="left:${geral / escala * 100}%"></em>` : ''}</span></button>`;
    }).join('');
    return `<div class="card" id="cGrupos">
      <div class="ch"><h2>Por grupo <small>· ${esc(rotuloCurto(r.L[j]))}</small></h2></div>
      <div class="seg abas">${GTAB.map(([k, n]) => `<button data-act="gtab" data-k="${k}" class="${S.gTab === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      <div class="met"><div class="seg mini">${GMET.map(([k, n]) => `<button data-act="gmet" data-k="${k}" class="${S.gMet === k ? 'on' : ''}">${n}</button>`).join('')}</div></div>
      <div class="gl">${lin || '<div class="vazio2">Sem acionamentos neste período.</div>'}</div>
      ${geral != null ? `<div class="gleg"><i></i>${esc(I.nome)} geral: ${pct(geral)}</div>` : ''}
      ${infoBtn('grupos', `<p>Compara os grupos no mesmo período. A linha preta é o valor geral (com os filtros aplicados). A cor compara cada grupo com o geral; grupos com menos de ${POUCO} acionamentos ficam cinza.</p><p>Toque num grupo para filtrar o app inteiro por ele.</p>`)}
    </div>`;
  }
  // ---- Por fluxo: Defeito, Problema ou Solução (cada um somado em todos os fluxos) ----
  const FXTAB = [['DEFEITO', 'Defeito'], ['PROBLEMA', 'Problema'], ['SOLUCAO', 'Solução']];
  const FXNOME = { DEFEITO: 'Defeito', PROBLEMA: 'Problema', SOLUCAO: 'Solução' };
  const FXTOP = 7;           // mostra os 7 primeiros; o resto fica em "Outros"
  function porDim(r, dim) {  // valor -> [total, resolvidos, indevidos, devidos] por período
    r.dims = r.dims || {};
    if (r.dims[dim]) return r.dims[dim];
    const arr = dim === 'DEFEITO' ? D.FD : dim === 'PROBLEMA' ? D.FP : D.FS, m = new Map(), len = r.nP * FS;
    for (let f = 0; f < arr.length; f++) {
      let a = m.get(arr[f]); if (!a) { a = new Float64Array(len); m.set(arr[f], a); }
      const o = f * len; for (let x = 0; x < len; x++) a[x] += r.FL[o + x];
    }
    return (r.dims[dim] = m);
  }
  function cardFluxo(r) {
    const j = S.idx[S.per], dim = S.fxTab, met = S.fxMet, v = vet(r, j), I = IND[met];
    const conta = x => met === 'vol' ? x.n : met === 'indev' ? (x.dev + x.ind > 0 ? x.ind / (x.dev + x.ind) : null) : (x.n > 0 ? x.res / x.n : null);
    const itens = [...porDim(r, dim).entries()].map(([k, a]) => { const o = j * FS; return { k, n: a[o], res: a[o + 1], ind: a[o + 2], dev: a[o + 3] }; })
      .filter(x => x.n > 0).map(x => ({ ...x, m: conta(x) }));
    // nos percentuais, quem tem pouco volume vai para o fim (evita 100% de 1 acionamento no topo)
    itens.sort((a, b) => {
      const ni = ehNI(D.V[dim][a.k]) - ehNI(D.V[dim][b.k]); if (ni) return ni;   // vai para o fim (cai em Outros)
      if (met === 'vol') return b.n - a.n;
      const ra = a.n >= POUCO, rb = b.n >= POUCO; if (ra !== rb) return ra ? -1 : 1;
      if (a.m == null || b.m == null) return a.m == null ? 1 : -1;
      return (b.m - a.m) || b.n - a.n;   // do maior para o menor
    });
    const geral = met === 'vol' ? null : I.f(v);
    const top = itens.slice(0, FXTOP), resto = itens.slice(FXTOP);
    const out = resto.reduce((s, x) => ({ n: s.n + x.n, res: s.res + x.res, ind: s.ind + x.ind, dev: s.dev + x.dev }), { n: 0, res: 0, ind: 0, dev: 0 });
    out.m = conta(out);
    const vis = top.concat(S.fxOutros ? resto : []);
    const escala = met === 'vol' ? Math.max(1, ...vis.map(x => x.n), out.n) : Math.min(1, Math.max(geral || 0, ...vis.map(x => x.m || 0), out.m || 0) * 1.1) || 1;
    const linha = (x, attrs, nome, extra = '') => {
      const st = met === 'vol' || x.n < POUCO ? 'na' : sta(x.m, geral, I.maior);
      const larg = met === 'vol' ? x.n / escala : (x.m || 0) / escala;
      return `<button class="gi${extra}" ${attrs}><span class="gt"><span class="gn"><b>${nome}</b><small>${met === 'vol' ? pct(v[0] ? x.n / v[0] : null) + ' do total' : fmtInt(x.n) + ' acion.'}</small></span><span class="gv c-${st}" style="${met === 'vol' ? 'color:var(--ink)' : ''}">${met === 'vol' ? fmtInt(x.n) : pct(x.m)}</span></span>
        <span class="gtr"><i style="width:${larg * 100}%;background:${met === 'vol' ? '#b48fd3' : COR[st]}"></i>${geral != null ? `<em class="gref" style="left:${geral / escala * 100}%"></em>` : ''}</span></button>`;
    };
    let h = top.map(x => linha(x, `data-act="fluxo" data-n="x:${dim}:${x.k}"`, esc(D.V[dim][x.k]))).join('');
    if (resto.length) {
      h += linha(out, `data-act="fxoutros" aria-expanded="${S.fxOutros}"`, `<span class="oc">${IC.tg}</span>Outros <span class="oq">(${resto.length})</span>`, ' outros' + (S.fxOutros ? ' aberto' : ''));
      if (S.fxOutros) h += resto.map(x => linha(x, `data-act="fluxo" data-n="x:${dim}:${x.k}"`, esc(D.V[dim][x.k]), ' sub')).join('') + `<button class="chip recolhe" data-act="fxoutros">Recolher os outros</button>`;
    }
    return `<div class="card" id="cFluxo">
      <div class="ch"><h2>Por fluxo <small>· ${esc(rotuloCurto(r.L[j]))}</small></h2></div>
      <div class="seg abas">${FXTAB.map(([k, n]) => `<button data-act="fxtab" data-k="${k}" class="${S.fxTab === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      <div class="met"><div class="seg mini">${GMET.map(([k, n]) => `<button data-act="fxmet" data-k="${k}" class="${S.fxMet === k ? 'on' : ''}">${n}</button>`).join('')}</div></div>
      <div class="gl">${h || '<div class="vazio2">Sem acionamentos neste período.</div>'}</div>
      ${geral != null ? `<div class="gleg"><i></i>${esc(I.nome)} geral: ${pct(geral)}</div>` : ''}
      ${infoBtn('fluxo', `<p>Cada ${FXNOME[dim].toLowerCase()} somado em todos os fluxos de atendimento do ${unid()}. Aparecem os ${FXTOP} primeiros${met === 'vol' ? ' em volume' : met === 'indev' ? ' com maior % indevido' : ' com maior resolutividade'}; o restante fica somado em <b>Outros</b> (sempre por último), que abre a lista completa. Os itens abertos de Outros aparecem mais claros: eles são a composição do Outros.</p><p>${met === 'vol' ? '' : `Quem tem menos de ${POUCO} acionamentos fica no fim da lista e cinza. `}A linha preta é o valor geral. Toque num item para ver a evolução.</p>`)}
    </div>`;
  }
  function cardTabela(r) {
    const L = r.L, j = S.idx[S.per];
    const ids = L.map((p, i) => i).reverse(), mostra = S.tabTodos ? ids : ids.filter(i => Math.abs(i - j) < 4 || i >= L.length - 7).slice(0, 10);
    const sI = serie(r, 'indev'), sR = serie(r, 'resol'), sU = serie(r, 'usab');
    const mI = medDemais(sI, L, -1), mR = medDemais(sR, L, -1), mU = medDemais(sU, L, -1);
    const cel = (v, m, maior) => `<span class="pill ${sta(v, m, maior)}">${pct(v)}</span>`;
    const nome = S.per === 'DIA' ? 'Dias' : S.per === 'SEMANA' ? 'Semanas' : 'Meses';
    return `<div class="card" id="cTab">
      <div class="ch"><h2>${nome}</h2><button class="chip" data-act="todos">${S.tabTodos ? 'Ver menos' : `Ver todos (${L.length})`}</button></div>
      <table><thead><tr><th>${S.per === 'DIA' ? 'Dia' : S.per === 'SEMANA' ? 'Semana' : 'Mês'}</th><th>Acion.</th><th>Indev.</th><th>Resol.</th><th>Usab.</th></tr></thead><tbody>
      ${mostra.map(i => { const p = L[i]; return `<tr data-act="per" data-i="${i}" class="${i === j ? 'sel' : ''}"><td>${esc(rotuloCurto(p))}${p.tipo === 'DIA' ? ` <small>${WD[wdDe(p.ini)]}</small>` : p.parcial ? ' <small class="parc">parcial</small>' : ''}</td><td>${fmtInt(vet(r, i)[0])}</td><td>${cel(sI[i], mI, true)}</td><td>${cel(sR[i], mR, false)}</td><td>${cel(sU[i], mU, false)}</td></tr>`; }).join('')}
      </tbody></table>
      ${infoBtn('tab', `<p><b>Indev.</b> = % de acionamento indevido · <b>Resol.</b> = resolutividade · <b>Usab.</b> = uso do MagicTool nos fluxos elegíveis. As cores comparam com a mediana de todos os ${S.per === 'DIA' ? 'dias' : S.per === 'SEMANA' ? 'semanas' : 'meses'} da tabela. Toque numa linha para ir àquele período.</p>`)}
    </div>`;
  }
  function pgPainel() {
    const r = calc(S.per);
    return faixa() + cardAcionamentos(r) + cardIndevido(r) + cardResol(r) + (D.temCG ? cardCG(r) : '') + cardGrupos(r) + cardFluxo(r) + cardTabela(r);
  }

  // ---------------- Página: MagicTool ----------------
  function cardUsab(r) {
    const I = IND.usab, j = S.idx[S.per], v = vet(r, j), vals = serie(r, 'usab'), u = vals[j], med = medDemais(vals, r.L, j), st = sta(u, med, false);
    const eleg = v[6];
    const usos = USOS.map((x, k) => ({ k, q: v[7 + k] })).sort((a, b) => b.q - a.q || a.k - b.k);   // do maior volume para o menor
    const linhas = usos.map(x => `<div class="uso"><div class="gt"><b><i style="background:${USO_COR[x.k]}"></i>${USO_NOME[x.k]}</b><span class="gv">${fmtInt(x.q)} <small style="display:inline;color:var(--ink3)">· ${pct(eleg ? x.q / eleg : null)}</small></span></div><div class="gtr"><i style="width:${eleg ? x.q / eleg * 100 : 0}%;background:${USO_COR[x.k]}"></i></div></div>`).join('');
    return `<div class="card" id="cUsab">
      ${navBar()}${capsulas()}
      <div class="divi" style="margin-top:10px"><div class="lbl2"><span class="lbl">Usabilidade do MagicTool</span><span class="lbl lsum">${fmtInt(eleg)} elegíveis</span></div>
      <div class="hero"><span class="big num">${pct(u)}</span><span class="pill ${st}">${STXT[st]}</span></div>
      ${comparacao(u, j > 0 ? vals[j - 1] : null, med, false)}
      ${trilho(u, med, false, 0, 1)}
      <div class="vs" style="margin-top:4px">${fmtInt(v[7])} de ${fmtInt(eleg)} acionamentos elegíveis usaram a funcionalidade antes de ligar · ${pct(v[0] ? eleg / v[0] : null)} dos acionamentos são elegíveis</div></div>
      <div class="divi"><div class="lbl2"><span class="lbl">Como o técnico usou</span><span class="lbl lsum">% dos elegíveis</span></div><div class="usos">${linhas}</div></div>
      <div class="divi"><div class="lbl2"><span class="lbl">Usabilidade ${porUnid()}</span></div>
      ${chartPct(r, 'usab', med)}
      <div class="leg"><span><i style="background:#99CC33"></i>Normal</span><span><i style="background:#FF9901"></i>Em atenção</span><span><i style="background:#EC357D"></i>Crítico</span><span><i class="tr"></i>mediana ${demais()}</span></div>
      <div class="hint" style="margin-top:4px">Número embaixo da barra: quantidade (usaram antes de ligar).</div></div>
      ${infoBtn('usab', `<p>A regra: nos fluxos <b>elegíveis</b> (que têm funcionalidade no MagicTool), o técnico deve usar a ferramenta <b>antes</b> de acionar o CO. Só depois de tentar ele liga.</p><p><b>Usabilidade = usou antes de ligar ÷ acionamentos elegíveis.</b> "Usou antes" inclui a funcionalidade que travou, se ele esperou 10 minutos ou mais. Os fluxos Sem Funcionalidade não entram nesta conta.</p><p>Quanto <b>maior</b>, melhor. A cor compara com a mediana ${demais()}.</p>`)}
    </div>`;
  }
  function ladoHtml(titulo, sub, v4, nota, parte) {
    const tot = v4.reduce((a, b) => a + b, 0), den = v4[0] + v4[1], ind = den ? v4[1] / den : null;
    return `<div class="lado"><h3><span>${titulo}</span><em title="Quanto representa do total de acionamentos">${pct(parte)}</em></h3><p>${sub}</p><span class="big num">${pct(ind)}</span><div style="font-size:11px;color:var(--ink3);font-weight:650">indevido</div>
      <div class="comp">${tot ? v4.map((q, k) => `<i style="width:${q / tot * 100}%;background:${TIPO_COR[k]}"></i>`).join('') : ''}</div>
      ${v4.map((q, k) => `<div class="ln"><span><i style="background:${TIPO_COR[k]}"></i>${TIPO_NOME[k]}</span><b>${fmtInt(q)}</b></div>`).join('')}
      <div class="ln" style="border-top:1px solid var(--line);margin-top:3px;padding-top:4px"><span>Total</span><b>${fmtInt(tot)}</b></div>${nota ? `<p style="margin:6px 0 0">${nota}</p>` : ''}</div>`;
  }
  function cardQuemDefine(r) {
    const j = S.idx[S.per], v = vet(r, j);
    return `<div class="card" id="cQuem">
      <div class="ch"><h2>Quem define o acionamento <small>· ${esc(rotuloCurto(r.L[j]))}</small></h2></div>
      <div class="duas">${ladoHtml('Fluxos elegíveis', 'Regra do MagicTool: usou a tempo = devido', [v[12], v[13], v[14], v[15]], '', v[0] ? v[6] / v[0] : null)}${ladoHtml('Sem Funcionalidade', 'Definido pelo próprio atendente', [v[16], v[17], v[18], v[19]], '', v[0] ? (v[0] - v[6]) / v[0] : null)}</div>
      ${infoBtn('quem', `<p>Nos <b>fluxos elegíveis</b>, o acionamento é devido quando o técnico usou a funcionalidade antes de ligar; quando não usou, é indevido (Indevido Uso MagicTool), salvo queda de ligação ou registro não concluído.</p><p>Nos fluxos <b>Sem Funcionalidade</b> não há ferramenta para exigir: devido ou indevido é a classificação feita pelo atendente na tabulação.</p><p>O percentual ao lado de cada nome é quanto aquele grupo representa do total de acionamentos do período; os dois somam 100%.</p>`)}
    </div>`;
  }
  function cardFuncs(r) {
    const j = S.idx[S.per], v = vet(r, j), off = GOFF.FUNCIONALIDADE;
    const L = r.L, geral = IND.usab.f(v);
    const itens = D.V.FUNCIONALIDADE.map((nome, i) => ({ nome, i, o: off + i * GS })).filter(x => norm(x.nome) !== SEM_FUNC && v[x.o + 4] > 0)
      .map(x => {
        const u = v[x.o + 5] / v[x.o + 4];
        const hist = L.map((p, k) => { const w = vet(r, k); return w[x.o + 4] > 0 ? w[x.o + 5] / w[x.o + 4] : null; });
        const med = medDemais(hist, L, j), ant = j > 0 ? hist[j - 1] : null;
        return { ...x, n: v[x.o + 4], u, med, ant };
      }).sort((a, b) => ehNI(a.nome) - ehNI(b.nome) || b.n - a.n);
    const lin = itens.map(x => {
      const st = x.n < POUCO ? 'na' : sta(x.u, x.med, false);
      const dv = x.ant != null ? x.u - x.ant : null;
      return `<div class="gi"><span class="gt"><span class="gn"><b>${esc(x.nome)}</b><small>${fmtInt(x.n)} elegíveis</small></span><span class="gv c-${st}">${pct(x.u)}${dv != null ? `<small class="${Math.abs(dv) < .0005 ? 'neu' : dv > 0 ? 'up' : 'dn'}">${dv > 0 ? '▲' : dv < 0 ? '▼' : '='} ${pp(dv)}</small>` : ''}</span></span>
        <span class="gtr"><i style="width:${x.u * 100}%;background:${COR[st]}"></i>${x.med != null ? `<em class="gref" style="left:${x.med * 100}%"></em>` : ''}</span></div>`;
    }).join('');
    return `<div class="card" id="cFuncs">
      <div class="ch"><h2>Por funcionalidade <small>· ${esc(rotuloCurto(L[j]))}</small></h2></div>
      <div class="gl">${lin || '<div class="vazio2">Sem acionamentos elegíveis neste período.</div>'}</div>
      ${geral != null ? `<div class="gleg"><i></i>mediana ${demais()} de cada funcionalidade</div>` : ''}
      ${infoBtn('funcs', `<p>Usabilidade de cada funcionalidade do MagicTool: quantos dos acionamentos que exigiam aquela funcionalidade usaram antes de ligar. A variação é contra o ${antTxt()}; a linha preta e a cor comparam com a mediana ${demais()}.</p>`)}
    </div>`;
  }
  function pgMagic() {
    const r = calc(S.per);
    return faixa() + cardUsab(r) + cardQuemDefine(r) + cardFuncs(r);
  }

  // ---------------- Página: Fluxos ----------------
  // séries por nó da árvore (defeito, defeito+problema, fluxo completo) — [qtd, resolvidos, indevidos] por período
  function arvore(r) {
    if (r.arv) return r.arv;
    const nP = r.nP, nF = D.FD.length, def = new Map(), dp = new Map();
    for (let f = 0; f < nF; f++) {
      const kd = D.FD[f], kp = kd + ',' + D.FP[f];
      if (!def.has(kd)) def.set(kd, new Float64Array(nP * FS));
      if (!dp.has(kp)) dp.set(kp, new Float64Array(nP * FS));
      const a = def.get(kd), b = dp.get(kp), o = f * nP * FS;
      for (let x = 0; x < nP * FS; x++) { const q = r.FL[o + x]; a[x] += q; b[x] += q; }
    }
    r.arv = { def, dp, flw: f => r.FL.subarray(f * nP * FS, (f + 1) * nP * FS) };
    return r.arv;
  }
  // participação de um nó em cada período e a comparação com a mediana dos demais
  function analisa(r, s, j) {
    const L = r.L, part = L.map((p, k) => { const t = vet(r, k)[0]; return t > 0 ? s[k * FS] / t : null; });
    const med = medDemais(part, L, j), n = s[j * FS], tot = vet(r, j)[0], di = s[j * FS + 3] + s[j * FS + 2];
    const at = part[j], dif = at != null && med != null ? at - med : null, rel = dif != null && med > 0 ? dif / med : (at > 0 && med === 0 ? Infinity : null);
    const relev = Math.max(n, (med || 0) * tot) >= POUCO;
    const tend = !relev || rel == null ? 'eq' : rel > DESVIO ? 'up' : rel < -DESVIO ? 'dn' : 'eq';
    return { part, med, n, at, dif, rel, tend, res: n ? s[j * FS + 1] / n : null, ind: di ? s[j * FS + 2] / di : null, tot };
  }
  const nomeDef = k => D.V.DEFEITO[k], nomeProb = k => D.V.PROBLEMA[k], nomeSol = k => D.V.SOLUCAO[k];
  function cardDesvios(r) {
    const j = S.idx[S.per], A = arvore(r), L = r.L;
    const todos = [];
    for (let f = 0; f < D.FD.length; f++) { const a = analisa(r, A.flw(f), j); if (a.tend !== 'eq') todos.push({ f, a }); }
    const up = todos.filter(x => x.a.tend === 'up').sort((x, y) => y.a.dif - x.a.dif), dn = todos.filter(x => x.a.tend === 'dn').sort((x, y) => x.a.dif - y.a.dif);
    const l = (S.dTab === 'up' ? up : dn).slice(0, 12);
    const itens = l.map(({ f, a }) => `<button class="dv ${a.tend}" data-act="fluxo" data-n="f:${f}">
        <span class="cm">${esc(nomeDef(D.FD[f]))} › ${esc(nomeProb(D.FP[f]))}</span><b>${esc(nomeSol(D.FS[f]))}</b>
        <span class="ds">${fmtInt(a.n)} acionamentos · ${pct(a.at)} do total (mediana ${pct(a.med)})</span>
        <span class="vl"><strong>${a.dif > 0 ? '▲' : '▼'} ${pp(a.dif)}</strong><small>${a.rel === Infinity ? 'novo' : (a.rel > 0 ? '+' : '') + Math.round(a.rel * 100) + '% vs mediana'}</small></span></button>`).join('');
    return `<div class="card" id="cDesv">
      ${navBar()}${capsulas()}
      <div class="divi" style="margin-top:10px"><div class="lbl2"><span class="lbl">Desvios nos fluxos de atendimento</span><span class="lbl lsum">${fmtInt(vet(r, j)[0])} acion.</span></div>
      <div class="seg abas"><button data-act="dtab" data-k="up" class="${S.dTab === 'up' ? 'on' : ''}">Subiram (${up.length})</button><button data-act="dtab" data-k="dn" class="${S.dTab === 'dn' ? 'on' : ''}">Caíram (${dn.length})</button></div>
      <div class="dsv">${itens || `<div class="vazio2">Nenhum fluxo ${S.dTab === 'up' ? 'subiu' : 'caiu'} mais de ${Math.round(DESVIO * 100)}% em relação à mediana ${demais()}.</div>`}</div>
      ${(S.dTab === 'up' ? up : dn).length > 12 ? `<div class="hint">Mostrando os 12 maiores de ${(S.dTab === 'up' ? up : dn).length}.</div>` : ''}</div>
      ${infoBtn('desv', `<p>Cada fluxo é a combinação <b>Defeito › Problema › Solução</b>. Para cada um, comparamos a <b>participação</b> no total de acionamentos do ${unid()} com a mediana ${demais()}.</p><p>Aparece aqui quando a participação ficou mais de ${Math.round(DESVIO * 100)}% acima (subiu) ou abaixo (caiu) da mediana, e o fluxo tem pelo menos ${POUCO} acionamentos. A ordem é pela diferença em pontos percentuais. Toque num fluxo para ver a evolução.</p>`)}
    </div>`;
  }
  function linhaFluxo(nivel, chave, nome, a, aberto, maxPart, temFilhos) {
    const tg = temFilhos ? `<button class="tg" data-act="abre" data-n="${chave}" aria-expanded="${aberto}" aria-label="Abrir">${IC.tg}</button>` : '<span class="tgv"></span>';
    const pill = a.tend === 'eq' ? 'p-eq' : 'p-' + a.tend;
    const difTxt = a.dif == null ? '' : `<small class="${a.tend === 'up' ? 'c-up' : a.tend === 'dn' ? 'c-dn' : 'neu'}">${Math.abs(a.dif) < .0005 ? '= mediana' : (a.dif > 0 ? '▲' : '▼') + ' ' + pp(a.dif)}</small>`;
    return `<div class="fr n${nivel}">${tg}<button class="bd" data-act="fluxo" data-n="${chave}">
        <span class="nm"><b>${esc(nome)}</b><small>${fmtInt(a.n)}</small></span>
        <span class="sb">resol. ${pct(a.res, 0)} · indev. ${pct(a.ind, 0)}${a.med != null ? ` · mediana ${pct(a.med)}` : ''}</span>
        <span class="hb"><i style="width:${maxPart ? (a.at || 0) / maxPart * 100 : 0}%"></i>${a.med != null && maxPart ? `<em style="left:${Math.min(100, a.med / maxPart * 100)}%"></em>` : ''}</span></button>
      <span class="dc"><span class="pill ${pill}">${pct(a.at)}</span>${difTxt}</span></div>`;
  }
  function cardArvore(r) {
    const j = S.idx[S.per], A = arvore(r);
    const ord = (l, nm) => l.sort((x, y) => ehNI(nm(x)) - ehNI(nm(y)) || (S.fOrd === 'vol' ? y.a.n - x.a.n : Math.abs(y.a.dif || 0) - Math.abs(x.a.dif || 0)));
    const defs = ord([...A.def.entries()].map(([k, s]) => ({ k, a: analisa(r, s, j) })).filter(x => x.a.n > 0 || (x.a.med || 0) > 0), x => nomeDef(x.k));
    const maxPart = Math.max(0.0001, ...defs.map(x => Math.max(x.a.at || 0, x.a.med || 0)));
    let h = '';
    for (const d of defs) {
      const cd = 'd:' + d.k, ab = S.aberto.has(cd);
      h += linhaFluxo(1, cd, nomeDef(d.k), d.a, ab, maxPart, true);
      if (!ab) continue;
      const probs = ord([...A.dp.entries()].filter(([k]) => +k.split(',')[0] === d.k).map(([k, s]) => ({ k, p: +k.split(',')[1], a: analisa(r, s, j) })).filter(x => x.a.n > 0 || (x.a.med || 0) > 0), x => nomeProb(x.p));
      for (const p of probs) {
        const cp = 'p:' + p.k, abp = S.aberto.has(cp);
        h += linhaFluxo(2, cp, nomeProb(p.p), p.a, abp, maxPart, true);
        if (!abp) continue;
        const sols = [];
        for (let f = 0; f < D.FD.length; f++) if (D.FD[f] === d.k && D.FP[f] === p.p) { const a = analisa(r, A.flw(f), j); if (a.n > 0 || (a.med || 0) > 0) sols.push({ f, a }); }
        for (const s of ord(sols, x => nomeSol(D.FS[x.f]))) h += linhaFluxo(3, 'f:' + s.f, nomeSol(D.FS[s.f]), s.a, false, maxPart, false);
      }
    }
    return `<div class="card" id="cArv">
      <div class="ch"><h2>Fluxos de atendimento <small>· ${esc(rotuloCurto(r.L[j]))}</small></h2></div>
      <div class="ford"><div class="seg mini"><button data-act="ford" data-k="vol" class="${S.fOrd === 'vol' ? 'on' : ''}">Maior volume</button><button data-act="ford" data-k="var" class="${S.fOrd === 'var' ? 'on' : ''}">Maior variação</button></div></div>
      <div class="fcab"><span></span><span>Defeito › Problema › Solução</span><span>% do total</span></div>
      ${h || '<div class="vazio2">Sem acionamentos neste período.</div>'}
      ${infoBtn('arv', `<p>Abra cada <b>defeito</b> para ver os <b>problemas</b> e, dentro deles, as <b>soluções</b>. O número ao lado do nome é a quantidade de acionamentos; à direita, a participação no total do ${unid()} e a diferença para a mediana ${demais()}.</p><p><b class="c-up">Rosa</b>: subiu mais de ${Math.round(DESVIO * 100)}% · <b class="c-dn">Verde</b>: caiu mais de ${Math.round(DESVIO * 100)}% (só com ${POUCO} acionamentos ou mais). A barra mostra a participação e o traço preto, a mediana. Toque no nome para ver a evolução.</p>`)}
    </div>`;
  }
  function pgFluxos() {
    const r = calc(S.per);
    return faixa() + cardDesvios(r) + cardArvore(r);
  }
  // detalhe de um nó (janela)
  function abrirFluxo(chave) {
    const r = calc(S.per), A = arvore(r), j = S.idx[S.per];
    const [t, k] = [chave.slice(0, 1), chave.slice(2)];
    let s, titulo, cam;
    if (t === 'd') { s = A.def.get(+k); titulo = nomeDef(+k); cam = 'Defeito'; }
    else if (t === 'p') { s = A.dp.get(k); const [d, p] = k.split(',').map(Number); titulo = nomeProb(p); cam = 'Defeito ' + nomeDef(d) + ' › Problema'; }
    else if (t === 'x') { const [dim, ix] = k.split(':'); s = porDim(r, dim).get(+ix); titulo = D.V[dim][+ix]; cam = FXNOME[dim] + ' · todos os fluxos'; }
    else { const f = +k; s = A.flw(f); titulo = nomeSol(D.FS[f]); cam = nomeDef(D.FD[f]) + ' › ' + nomeProb(D.FP[f]) + ' › Solução'; }
    if (!s) return;
    const a = analisa(r, s, j);
    const bg = document.createElement('div'); bg.className = 'sheet-bg';
    bg.innerHTML = `<div class="sheet" role="dialog" aria-label="Evolução do fluxo"><div class="stop"><h3><small>${esc(cam)}</small>${esc(titulo)}</h3><button class="sx" data-x>Fechar</button></div>
      <div class="dres"><div><b>${fmtInt(a.n)}</b><span>acionamentos</span></div><div><b>${pct(a.at)}</b><span>do total</span></div><div><b class="${a.tend === 'up' ? 'c-up' : a.tend === 'dn' ? 'c-dn' : ''}">${a.dif == null ? '—' : (a.dif > 0 ? '▲' : a.dif < 0 ? '▼' : '') + ' ' + pp(a.dif)}</b><span>vs mediana</span></div></div>
      <div class="dres" style="margin-top:0"><div><b>${pct(a.res)}</b><span>resolutividade</span></div><div><b>${pct(a.ind)}</b><span>indevido</span></div><div><b>${pct(a.med)}</b><span>mediana</span></div></div>
      <div class="lbl" style="margin:10px 0 6px">Participação no total ${porUnid()} · ${esc(rotuloCurto(r.L[j]))}</div>
      ${chartPart(a.part, r.L, a.med)}
      <div class="leg"><span><i style="background:#EC357D"></i>subiu</span><span><i style="background:#99CC33"></i>caiu</span><span><i style="background:#b48fd3"></i>perto da mediana</span><span><i class="tr"></i>mediana ${demais()}</span></div>
      <table style="margin-top:10px"><thead><tr><th>${S.per === 'DIA' ? 'Dia' : S.per === 'SEMANA' ? 'Semana' : 'Mês'}</th><th>Acion.</th><th>% total</th><th>Resol.</th></tr></thead><tbody>
      ${r.L.map((p, i) => i).reverse().slice(0, 14).map(i => `<tr class="${i === j ? 'sel' : ''}" style="cursor:default"><td>${esc(rotuloCurto(r.L[i]))}</td><td>${fmtInt(s[i * FS])}</td><td>${pct(a.part[i])}</td><td>${s[i * FS] ? pct(s[i * FS + 1] / s[i * FS]) : '—'}</td></tr>`).join('')}
      </tbody></table></div>`;
    bg.addEventListener('click', e => { if (e.target === bg || e.target.closest('[data-x]')) bg.remove(); });
    document.body.appendChild(bg);
  }

  // ---------------- Escolha do período ----------------
  function abrirPeriodo() {
    const L = lista(S.per), j = S.idx[S.per];
    const bg = document.createElement('div'); bg.className = 'sheet-bg';
    const fechar = () => bg.remove();
    if (S.per !== 'DIA') {
      bg.innerHTML = `<div class="sheet" role="dialog"><div class="stop"><h3>Escolha ${S.per === 'MES' ? 'o mês' : 'a semana'}</h3><button class="sx" data-x>Fechar</button></div><div class="plist">${L.map((p, i) => i).reverse().map(i => `<button data-i="${i}" class="${i === j ? 'on' : ''}">${esc(rotulo(L[i]))}<small>${L[i].parcial ? esc(parcialTxt(L[i])) : ''}</small></button>`).join('')}</div></div>`;
    } else {
      const meses = [...new Set(L.map(p => p.ini.slice(0, 7)))];
      let mi = meses.indexOf(L[j].ini.slice(0, 7));
      const desenha = () => {
        const mk = meses[mi], [y, m] = mk.split('-').map(Number), pri = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), nd = diasNoMes(y, m);
        const tem = new Map(L.map((p, i) => [p.ini, i]));
        let cel = WD.map((w, k) => `<i class="${k === 0 ? 'dom' : ''}">${w}</i>`).join('');
        for (let k = 0; k < pri; k++) cel += '<span></span>';
        for (let d = 1; d <= nd; d++) {
          const s = iso(y, m, d), i = tem.get(s), dom = new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 0;
          cel += i == null ? `<span class="cd off">${d}</span>` : `<button class="cd${dom ? ' dom' : ''}${i === j ? ' on' : ''}" data-i="${i}">${d}</button>`;
        }
        bg.innerHTML = `<div class="sheet" role="dialog"><div class="stop"><h3>Escolha o dia</h3><button class="sx" data-x>Fechar</button></div>
          <div class="calnav"><button class="a" data-m="-1" ${mi <= 0 ? 'disabled' : ''} aria-label="Mês anterior">${IC.l}</button><b>${MESES_NOME[m - 1]} de ${y}</b><button class="a" data-m="1" ${mi >= meses.length - 1 ? 'disabled' : ''} aria-label="Próximo mês">${IC.r}</button></div>
          <div class="calg">${cel}</div><div class="hint">${S.wd >= 0 ? `Filtro "Só ${WDP[S.wd]}" ligado: só esses dias podem ser escolhidos.` : 'Só os dias que existem no arquivo podem ser escolhidos.'}</div></div>`;
      };
      desenha();
      bg.addEventListener('click', e => { const b = e.target.closest('[data-m]'); if (b) { mi += +b.dataset.m; desenha(); e.stopPropagation(); } }, true);
    }
    bg.addEventListener('click', e => {
      if (e.target === bg || e.target.closest('[data-x]')) return fechar();
      const b = e.target.closest('[data-i]'); if (b) { S.idx[S.per] = +b.dataset.i; fechar(); render(); }
    });
    document.body.appendChild(bg);
  }

  // ---------------- Desenho e eventos ----------------
  let primeira = true;
  function render(anima) {
    if (!D) return;
    document.body.className = 'pg-' + S.pg;
    document.querySelectorAll('#segPer button').forEach(b => b.classList.toggle('on', b.dataset.per === S.per));
    document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.pg === S.pg));
    const L = lista(S.per);
    $('#bLimpar').disabled = semFiltro(S.fil) && S.wd < 0 && S.idx[S.per] === L.length - 1;
    const m = $('#main');
    const html = (S.pg === 'magic' ? pgMagic() : S.pg === 'fluxos' ? pgFluxos() : pgPainel()) + `<div class="footer">Suporte B2C Nexus v${APP_VERSION} · dados até ${fmtData(D.ref)}</div>`;
    m.classList.toggle('anima', !!anima || primeira); primeira = false;
    m.innerHTML = html;
  }
  function trocaWd(w) {
    S.menu = null;
    if (w === S.wd) { render(); return; }
    const atual = lista('DIA')[S.idx.DIA];
    S.wd = w;
    const L = lista('DIA'); let k = -1;
    L.forEach((p, i) => { if (!atual || p.ini <= atual.ini) k = i; });
    if (k < 0) k = L.length - 1;
    S.idx.DIA = k; render(true);
    if (w >= 0) toast(`Só ${WDP[w]}: comparando com as demais ${WDP[w]}`);
  }
  function irPer(i) { const L = lista(S.per); S.idx[S.per] = Math.max(0, Math.min(L.length - 1, i)); render(); }
  // mantém o mesmo momento ao trocar Dia/Semana/Mês
  function trocaPer(novo) {
    if (novo === S.per) return;
    if (S.wd >= 0) { const d = lista('DIA')[S.idx.DIA]; S.wd = -1; S.idx.DIA = Math.max(0, D.dias.findIndex(x => d && x.ini === d.ini)); }
    const p = lista(S.per)[S.idx[S.per]], ref = p ? p.fim < D.ref ? p.fim : D.ref : D.ref, L = lista(novo);
    let k = -1; L.forEach((x, i) => { if (x.ini <= ref) k = i; });
    if (k < 0) k = 0;
    S.per = novo; S.idx[novo] = k; S.menu = null; render(true);
  }
  $('#segPer').addEventListener('click', e => { const b = e.target.closest('[data-per]'); if (b && D) trocaPer(b.dataset.per); });
  $('#nav').addEventListener('click', e => { const b = e.target.closest('[data-pg]'); if (!b || !D) return; S.pg = b.dataset.pg; S.menu = null; render(true); window.scrollTo(0, 0); });
  $('#bLimpar').addEventListener('click', () => { S.fil = { ...FIL0 }; S.wd = -1; S.menu = null; for (const k of ['DIA', 'SEMANA', 'MES']) S.idx[k] = lista(k).length - 1; render(true); toast('Filtros limpos: data mais recente'); });
  $('#main').addEventListener('click', e => {
    e.stopPropagation();       // o clique já foi tratado aqui (o redesenho tira o alvo da página)
    const b = e.target.closest('[data-act]'); if (!b) { if (S.menu) { S.menu = null; render(); } return; }
    const a = b.dataset.act, k = b.dataset.k;
    if (a !== 'menu' && a !== 'fil' && S.menu) S.menu = null;
    switch (a) {
      case 'ant': irPer(S.idx[S.per] - 1); break;
      case 'prox': irPer(S.idx[S.per] + 1); break;
      case 'per': irPer(+b.dataset.i); break;
      case 'cal': abrirPeriodo(); break;
      case 'faixa': S.faixa = !S.faixa; render(); break;
      case 'menu': S.menu = S.menu === k ? null : k; render(); break;
      case 'fil': S.fil[k] = +b.dataset.v; S.menu = null; render(); break;
      case 'wd': trocaWd(+b.dataset.v); break;
      case 'semfil': S.fil = { ...FIL0 }; render(); break;
      case 'gsel': S.fil[k] = S.fil[k] === +b.dataset.v ? -1 : +b.dataset.v; render(); toast(S.fil[k] >= 0 ? `Filtro: ${D.V[k][S.fil[k]]}` : 'Filtro retirado'); break;
      case 'gtab': S.gTab = k; render(); break;
      case 'gmet': S.gMet = k; render(); break;
      case 'fxtab': S.fxTab = k; S.fxOutros = false; render(); break;
      case 'fxmet': S.fxMet = k; S.fxOutros = false; render(); break;
      case 'fxoutros': S.fxOutros = !S.fxOutros; render(); if (!S.fxOutros) { const c = document.getElementById('cFluxo'); if (c && c.getBoundingClientRect().top < 0) c.scrollIntoView({ block: 'start' }); } break;
      case 'info': S.info.has(k) ? S.info.delete(k) : S.info.add(k); render(); break;
      case 'todos': S.tabTodos = !S.tabTodos; render(); break;
      case 'dtab': S.dTab = k; render(); break;
      case 'ford': S.fOrd = k; render(); break;
      case 'abre': { const n = b.dataset.n; S.aberto.has(n) ? S.aberto.delete(n) : S.aberto.add(n); render(); break; }
      case 'fluxo': abrirFluxo(b.dataset.n); break;
    }
  });
  document.addEventListener('click', e => { if (S.menu && !e.target.closest('#main')) { S.menu = null; render(); } });
  document.addEventListener('keydown', e => {
    if (!D || document.querySelector('.sheet-bg,.prev-bg') || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
    if (e.key === 'ArrowLeft') irPer(S.idx[S.per] - 1); else if (e.key === 'ArrowRight') irPer(S.idx[S.per] + 1);
    else if (e.key === 'Escape' && S.menu) { S.menu = null; render(); }
  });
  // arrastar o primeiro cartão para o lado troca o período
  let tx0 = null, ty0 = 0;
  $('#main').addEventListener('touchstart', e => { const c = e.target.closest('#cAcion,#cUsab,#cDesv'); if (!c || e.target.closest('.menu')) { tx0 = null; return; } tx0 = e.touches[0].clientX; ty0 = e.touches[0].clientY; }, { passive: true });
  $('#main').addEventListener('touchend', e => { if (tx0 == null) return; const dx = e.changedTouches[0].clientX - tx0, dy = e.changedTouches[0].clientY - ty0; tx0 = null; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) irPer(S.idx[S.per] + (dx < 0 ? 1 : -1)); }, { passive: true });

  // ---------------- Botão voltar do celular ----------------
  // O voltar não fecha o app: primeiro fecha o que estiver aberto (janela, imagem, lista de opções),
  // depois volta para o Painel e, no último caso, pergunta se quer sair.
  let saindo = false;
  function guarda() { try { history.pushState({ sn: 'guarda' }, ''); } catch (e) { /* sem histórico */ } }
  function perguntaSair() {
    const bg = document.createElement('div'); bg.className = 'sheet-bg'; bg.dataset.sair = '1';
    bg.innerHTML = `<div class="sheet sair" role="alertdialog" aria-label="Sair do app"><h3>Sair do Suporte B2C Nexus?</h3><p>Você está na tela inicial. Deseja fechar o app?</p><div class="acoes"><button class="btn sec" data-fica>Ficar</button><button class="btn" data-sai>Sair</button></div></div>`;
    bg.addEventListener('click', e => {
      if (e.target.closest('[data-sai]')) { saindo = true; bg.remove(); history.go(-2); setTimeout(() => { try { window.close(); } catch (er) { /* ignora */ } }, 400); }
      else if (e.target === bg || e.target.closest('[data-fica]')) bg.remove();
    });
    document.body.appendChild(bg);
  }
  if (!MODO_MAPI) window.addEventListener('popstate', () => {
    if (saindo) return;
    guarda();                                                   // continua dentro do app
    const aberto = document.querySelector('.prev-bg, .sheet-bg');
    if (aberto) { aberto.remove(); return; }                    // janela, calendário, imagem ou a própria pergunta
    if (S.menu) { S.menu = null; render(); return; }            // lista de opções aberta
    if (!D) { perguntaSair(); return; }
    if (S.pg !== 'painel') { S.pg = 'painel'; render(true); window.scrollTo(0, 0); return; }
    perguntaSair();
  });
  if (!MODO_MAPI) { try { history.replaceState({ sn: 'base' }, ''); } catch (e) { /* ignora */ } guarda(); }

  // ---------------- Compartilhar a imagem da página ----------------
  function carregaScript(src) { return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('não carregou ' + src)); document.head.appendChild(s); }); }
  $('#fabShare').addEventListener('click', async () => {
    if (!D) return;
    const fab = $('#fabShare'); fab.classList.add('ocupado');
    try {
      if (!window.html2canvas) await carregaScript('html2canvas.min.js?v=1.4.1');
      S.menu = null; render();
      const cv = await window.html2canvas($('#main'), { backgroundColor: '#f5f3f8', scale: Math.min(2, window.devicePixelRatio || 1.5), useCORS: true, logging: false, ignoreElements: el => el.classList && (el.classList.contains('info') || el.classList.contains('footer')) });
      const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
      const nome = `suporte-nexus-${S.pg}-${lista(S.per)[S.idx[S.per]].ini}.png`;
      const file = new File([blob], nome, { type: 'image/png' }), url = URL.createObjectURL(blob);
      const bg = document.createElement('div'); bg.className = 'prev-bg';
      const podeShare = navigator.canShare && navigator.canShare({ files: [file] });
      bg.innerHTML = `<div class="prev"><div class="im"><img src="${url}" alt="Prévia da imagem"></div><div class="acoes"><button class="btn sec" data-x>Fechar</button>${podeShare ? '<button class="btn" data-sh>Compartilhar</button>' : ''}<a class="btn" href="${url}" download="${nome}" style="text-decoration:none">Baixar</a></div></div>`;
      bg.addEventListener('click', async e => {
        if (e.target === bg || e.target.closest('[data-x]')) { bg.remove(); URL.revokeObjectURL(url); }
        else if (e.target.closest('[data-sh]')) { try { await navigator.share({ files: [file], title: 'Suporte B2C Nexus' }); } catch (er) { /* cancelado */ } }
      });
      document.body.appendChild(bg);
    } catch (er) { toast('Não foi possível gerar a imagem: ' + er.message); }
    fab.classList.remove('ocupado');
  });

  // ---------------- Início ----------------
  function mostraErro(titulo, itens, acao) {
    $('#main').innerHTML = `<div class="card vazio"><p><b>${esc(titulo)}</b></p>${itens.length ? `<ul style="text-align:left">${itens.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${acao || '<button class="btn" onclick="location.reload()">Tentar de novo</button>'}</div>`;
  }
  const irHub = '<a class="btn" href="' + new URL('/', location.href).href + '">Abrir o HUB dos apps</a>';

  // dados.json cifrado do Worker (sempre da rede; sem rede, a última cópia, ainda cifrada)
  async function baixar() {
    const url = BASE + 'dados.json';
    let c = null;
    try { c = 'caches' in window ? await caches.open(CACHE_DADOS) : null; } catch (e) { c = null; }
    let r;
    try { r = await fetch(url, { cache: 'no-store' }); }
    catch (e) {
      r = c ? await c.match(url).catch(() => null) : null;
      if (!r) { const x = new Error('Sem conexão com o servidor de dados.'); x.code = 'rede'; throw x; }
      const j = await r.json(); j.__cache = true; return j;
    }
    if (r.status === 404) { const e = new Error('Ainda não há dados do Suporte B2C Nexus publicados.'); e.code = 'sem_dados'; throw e; }
    if (!r.ok) throw new Error('Não consegui baixar os dados (HTTP ' + r.status + ').');
    if (c) { try { await c.put(url, r.clone()); } catch (e) { /* sem espaço: segue sem guardar */ } }
    return r.json();
  }
  async function apagarCopia() { if ('caches' in window) { try { await caches.delete(CACHE_DADOS); } catch (e) { /* nada a apagar */ } } }

  let gerado = null, ultimoCarregar = 0, esperaMapi = null;
  function aplicar(compacto, origem, quando) {
    const d = montar(compacto);
    if (d.erros) { mostraErro('Dados com problema', d.erros); return false; }
    prob = null; info = { origem, quando };
    const velho = D;
    setD(d);
    if (velho) for (const k of ['DIA', 'SEMANA', 'MES']) S.idx[k] = Math.min(S.idx[k], lista(k).length - 1);
    render(!velho);
    return true;
  }

  // dentro do MAPI: o app avisa `co-nexus:pronto` (parte "suporte", sem dado algum) e o MAPI responde `co-nexus:dados` só a quem tem o app liberado
  function pedirAoMapi() {
    clearTimeout(esperaMapi);
    window.parent.postMessage({ tipo: 'co-nexus:pronto', versao: APP_VERSION, parte: 'suporte' }, '*');
    if (!D) esperaMapi = setTimeout(() => { if (!D) mostraErro('O MAPI não respondeu', ['Volte e abra o app de novo pelo HUB de Apps do MAPI.'], ''); }, 30000);
  }
  function receberDoMapi(e) {
    if (e.source !== window.parent || !e.data || e.data.tipo !== 'co-nexus:dados' || e.data.parte !== 'suporte') return;
    clearTimeout(esperaMapi);
    if (e.data.erro || !e.data.dados) { if (!D) mostraErro('Não deu para abrir', [e.data.erro ? String(e.data.erro) : 'O MAPI mandou dados em formato desconhecido.'], ''); return; }
    aplicar(e.data.dados, 'publicado', Date.parse(e.data.gerado_em) || Date.now());
  }

  async function carregar() {
    if (MODO_MAPI) return pedirAoMapi();
    const cred = await K.lerCredHub();
    if (!cred) { await apagarCopia(); return mostraErro('Entre pelo HUB', ['Este app abre com o login do HUB dos apps. Entre no HUB com sua matrícula e chave e toque no atalho do Nexus.'], irHub); }
    let pacote;
    try { pacote = await baixar(); }
    catch (e) { if (D) return; return mostraErro(e.code === 'sem_dados' ? 'Sem dados ainda' : 'Sem conexão', [e.message]); }
    ultimoCarregar = Date.now();
    if (pacote.gerado_em && pacote.gerado_em === gerado && D) return;
    let conteudo;
    try { conteudo = await K.abrir(pacote, cred, 'co-nexus-b2c'); }
    catch (e) {
      if (e.code === 'sem_acesso') { await apagarCopia(); return mostraErro('Sem acesso', [e.message], irHub); }
      return mostraErro('Não deu para abrir', [e.message]);
    }
    gerado = pacote.gerado_em || null;
    aplicar(conteudo.dados, pacote.__cache ? 'cópia' : 'publicado', Date.parse(conteudo.gerado_em) || Date.now());
  }

  function iniciar() {
    $('#main').innerHTML = '<div class="card vazio carregando"><i></i>Carregando os dados…</div>';
    // a troca para o "Hoje" mantém o ?mapi (o quadro do HUB de Apps é o mesmo)
    const hoje = document.getElementById('lkHoje'); if (hoje) hoje.href = 'hoje.html' + location.search;
    const hub = document.getElementById('lkHub'); if (hub) hub.hidden = MODO_MAPI;
    if (MODO_MAPI) window.addEventListener('message', receberDoMapi);
    carregar().catch(e => mostraErro('Não deu para abrir', [e && e.message ? e.message : 'erro desconhecido']));
    // os dados mudam no máximo duas vezes por dia: ao voltar para o app depois de um tempo, confere se saiu coisa nova
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || MODO_MAPI) return;
      if (Date.now() - ultimoCarregar > 30 * 60 * 1000) carregar().catch(() => { /* segue com o que está na tela */ });
    });
  }
  iniciar();
  window.SNexus.interno = { montar, calc: (per, f) => calc(per, f || S.fil), IND, vet, S, get D() { return D; }, render, lista, aplicar };
  if (!MODO_MAPI && 'serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
