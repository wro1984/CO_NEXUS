"""Gera b2c.js (CO_NEXUS) a partir do app.js do modelo (suporte-b2c_nexus): troca só a ENTRADA de dados (data.zip -> pacote do MAPI aberto com a chave do HUB)."""
import re, sys
modelo = open(sys.argv[2] if len(sys.argv) > 2 else "../suporte-b2c_nexus/app.js", encoding="utf-8").read()
L = modelo.split("\n")

def idx(marca, ini=0):
    for i in range(ini, len(L)):
        if marca in L[i]:
            return i
    raise SystemExit("marca não encontrada: " + marca)

i_zip = idx("// ---------------- Leitura do data.zip")
i_proc = idx("// ---------------- Processamento do texto")
i_cod = idx("// códigos usados nas contas")
i_conf = idx("// conferências que só geram aviso")
i_copia = idx("// ---------------- Cópia no aparelho")
i_estado = idx("// ---------------- Estado")
i_ini = idx("// ---------------- Início ----------------")
i_test = idx("// testes automáticos e conferência")
i_sw = idx("serviceWorker.register")

# trecho verbatim das contas (códigos de tipo/uso/resolução e fluxos), sem os dois avisos (o MAPI já manda os avisos)
miolo = L[i_cod:i_conf]
miolo = [l for l in miolo if "avisos.push" not in l]
miolo_txt = "\n".join(miolo)

novo_dados = r'''// ---------------- Dados do MAPI (pacote compacto, ver nexus_b2c.py) ----------------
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

    ''' + miolo_txt.replace("\n    ", "\n    ").lstrip() + r'''

    return { n, C, RT, RP, Q, CGQ, temCG, TC, UC, RS, FLW, FD, FP, FS, V, dias, meses, ref: c.ref, avisos: (c.avisos || []).slice(), linhas: c.linhas, totMes: c.total_mes, formatoData: 'AAAA-MM-DD (já conferido pelo MAPI)' };
  }
'''

cab = r'''/* Suporte B2C Nexus (D-1) — 1ª área do app Nexus: Painel · MagicTool · Fluxos
 *
 * Código do modelo (repositório vivo61991-tech/suporte-b2c_nexus, app.js) com UMA mudança: de onde vêm os dados. O modelo lia o data.zip; aqui o
 * MAPI (nexus_b2c.py) roda o SELECT no IPTBM, confere (as mesmas regras do `processar` do modelo) e publica cifrado no Worker, na pasta
 * `nexus-b2c`; o app abre com a credencial do HUB (cripto.js) e `montar()` refaz as listas do modelo. Dentro do MAPI (?mapi) os dados vêm
 * por mensagem (`co-nexus:pronto` com parte "suporte" -> `co-nexus:dados`). Atualizar o modelo = rodar de novo o gerador (CLAUDE.md).
 * Nada aberto é guardado no aparelho: só a cópia CIFRADA do dados.json (para abrir sem rede) e a página em que a pessoa estava. */
(function () {
  'use strict';
  const APP_VERSION = '@@VERSAO@@';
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
'''

# corpo: do começo das regras (depois do `const $`) até o fim das constantes/formatação (antes de "Leitura do data.zip")
i_regras = idx("// ---------------- Regras (ajustáveis)")
corpo_regras = "\n".join(L[i_regras:i_zip])

# estado e tudo até "Início"
corpo_estado = "\n".join(L[i_estado:i_ini])

# volta do celular dentro do MAPI: não prende a pessoa no quadro (o histórico do navegador é do MAPI)
corpo_estado = corpo_estado.replace("  window.addEventListener('popstate', () => {", "  if (!MODO_MAPI) window.addEventListener('popstate', () => {", 1)
corpo_estado = corpo_estado.replace("  try { history.replaceState({ sn: 'base' }, ''); } catch (e) { /* ignora */ }\n  guarda();",
                                    "  if (!MODO_MAPI) { try { history.replaceState({ sn: 'base' }, ''); } catch (e) { /* ignora */ } guarda(); }", 1)
# faixa "Dados atualizados": a origem agora é o MAPI
corpo_estado = corpo_estado.replace("<div class=\"lin\"><span>Linhas do arquivo</span>", "<div class=\"lin\"><span>Linhas</span>")
corpo_estado = corpo_estado.replace("<div class=\"lin\"><span>Formato da data no arquivo</span><b>${D.formatoData}</b></div>\n", "")
corpo_estado = corpo_estado.replace("'cópia salva no aparelho' : 'arquivo publicado'", "'cópia salva no aparelho (cifrada)' : 'publicado pelo MAPI'")
# o clique só some o "info" do estado de dados: `info`/`prob` continuam como no modelo
assert "unzip" not in corpo_estado and "processar" not in corpo_estado

inicio = r'''  // ---------------- Início ----------------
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
'''

saida = cab.replace("@@VERSAO@@", sys.argv[1] if len(sys.argv) > 1 else "1.4.0") + "\n" + corpo_regras + "\n" + novo_dados + "\n  " + corpo_estado.lstrip() + "\n" + inicio
open(__import__("os").path.join(__import__("os").path.dirname(__import__("os").path.abspath(__file__)), "..", "b2c.js"), "w", encoding="utf-8").write(saida)
print("b2c.js:", len(saida.splitlines()), "linhas")
