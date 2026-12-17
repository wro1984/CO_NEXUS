// Suporte B2C Nexus (D-1), 1ª área do app: abre o pacote cifrado e comprimido pelo MAPI (nexus_b2c.py, tests/fixtures/pacote_b2c.json, dados
// inventados), refaz as listas do modelo (`montar`) e confere as contas contra os totais da fonte inventada (calculados à parte, em Python).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { webcrypto } = require('crypto');
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const K = require('../cripto.js');
const { carregarB2C } = require('./dom_falso.js');
const fx = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'pacote_b2c.json'), 'utf8'));
const S = crypto.subtle, enc = new TextEncoder();
const norm = c => String(c || '').normalize('NFD').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
const b2c = fs.readFileSync(path.join(__dirname, '..', 'b2c.js'), 'utf8');

async function credDoHub(mat = fx.hub.matricula, salt = fx.hub.salt) {
  const base = await S.importKey('raw', enc.encode(norm(fx.hub.chave)), 'PBKDF2', false, ['deriveKey']);
  const k = await S.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: Buffer.from(fx.hub.salt, 'base64'), iterations: fx.hub.iter },
    base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const id = Buffer.from(await S.digest('SHA-256', enc.encode('hub:' + mat))).toString('hex');
  return { id, matricula: mat, chave: k, salt };
}

test('abre o pacote comprimido e cifrado com a credencial do HUB', async () => {
  assert.strictEqual(fx.pacote.app, 'co-nexus-b2c');
  assert.strictEqual(fx.pacote.dados.z, 'gzip');
  const r = await K.abrir(fx.pacote, await credDoHub(), 'co-nexus-b2c');
  assert.deepStrictEqual(r, fx.esperado);
  assert.strictEqual(r.referencia, '2026-12-14');
});

test('o pacote do Suporte B2C não abre como o do Nexus de hoje (e vice-versa), nem para quem não tem o app', async () => {
  const sem = await K.abrir(fx.pacote, await credDoHub(), 'co-nexus').catch(e => e);
  assert.strictEqual(sem.code, 'formato');
  const outra = await K.abrir(fx.pacote, await credDoHub('B0002'), 'co-nexus-b2c').catch(e => e);
  assert.strictEqual(outra.code, 'sem_acesso');
  const z = JSON.parse(JSON.stringify(fx.pacote)); z.dados.z = 'zip';
  assert.strictEqual((await K.abrir(z, await credDoHub(), 'co-nexus-b2c').catch(e => e)).code, 'formato');
});

test('montar refaz as listas do modelo e as contas batem com a fonte inventada', () => {
  const w = carregarB2C();
  const I = w.SNexus.interno;
  const d = I.montar(fx.esperado.dados);
  assert.ok(!d.erros, JSON.stringify(d.erros));
  assert.strictEqual(d.n, fx.esperado.dados.n);
  assert.strictEqual(d.dias.length, fx.totais.dias);
  assert.strictEqual(d.ref, '2026-12-14');
  let tDias = 0, tMeses = 0;
  for (let i = 0; i < d.n; i++) { if (d.RT[i] === 0) tDias += d.Q[i]; else tMeses += d.Q[i]; }
  assert.strictEqual(tDias, fx.totais.total_dias);
  assert.strictEqual(tMeses, fx.totais.total_meses);
  assert.strictEqual(d.totMes, fx.totais.total_meses);
  assert.strictEqual(d.meses[d.meses.length - 1].ini, fx.totais.ultimo_mes);
  assert.strictEqual(d.meses[d.meses.length - 1].parcial, true);           // dezembro está aberto (14 dias)
  // as contas do modelo (calc) no último mês: total, devido, indevido e resolvidos
  I.aplicar(fx.esperado.dados, 'publicado', Date.now());
  const r = I.calc('MES', { CO: -1, REDE: -1, PRODUTO: -1, TIPO_OS: -1 });
  const v = I.vet(r, r.nP - 1);
  assert.strictEqual(v[0], fx.totais.mes.total);
  assert.strictEqual(v[1], fx.totais.mes.devido);
  assert.strictEqual(v[2], fx.totais.mes.indevido);
  assert.strictEqual(v[5], fx.totais.mes.resolvido);
  assert.strictEqual(I.D.temCG, true);
  assert.strictEqual(v[20], fx.totais.mes.cg);                              // acionaram o Centro de Gerência (coluna CG)
});

test('sem a coluna CG o app abre normal e só não tem o cartão do Centro de Gerência', () => {
  const I = carregarB2C().SNexus.interno;
  const { cg, tem_cg, ...semCG } = fx.esperado.dados;
  assert.ok(cg && tem_cg);
  const d = I.montar(semCG);
  assert.ok(!d.erros, JSON.stringify(d.erros));
  assert.strictEqual(d.temCG, false);
  assert.ok(d.CGQ.every(x => x === 0));
});

test('formato desconhecido ou pacote incompleto: recusa em vez de desenhar errado', () => {
  const I = carregarB2C().SNexus.interno;
  assert.ok(I.montar(Object.assign({}, fx.esperado.dados, { formato: 2 })).erros);
  assert.ok(I.montar(Object.assign({}, fx.esperado.dados, { cols: fx.esperado.dados.cols.slice(0, 40) })).erros);
  assert.ok(I.montar(Object.assign({}, fx.esperado.dados, { runs: fx.esperado.dados.runs.slice(1) })).erros);
  assert.ok(I.montar(null).erros);
});

test('dois bytes por código e quantidades grandes (varint)', () => {
  const I = carregarB2C().SNexus.interno;
  const campos = ['PRODUTO', 'DEFEITO', 'PROBLEMA', 'SOLUCAO', 'API', 'FUNCIONALIDADE', 'FUNCIONALIDADE_MAGIC', 'TIPO_OS', 'TIPO', 'CATEGORIA', 'CATEGORIA_DETALHE', 'REDE', 'RESOLUCAO', 'CO'];
  const dic = {}; campos.forEach(c => { dic[c] = ['a', 'b']; });
  dic.TIPO = ['DEVIDO', 'INDEVIDO']; dic.RESOLUCAO = ['Resolvido', 'Rechamou']; dic.FUNCIONALIDADE_MAGIC = ['SIM', '-']; dic.FUNCIONALIDADE = ['x', 'Sem Funcionalidade'];
  const n = 2, cols = Buffer.alloc(n * campos.length * 2);
  campos.forEach((c, k) => { cols.writeUInt16LE(0, (k * n) * 2); cols.writeUInt16LE(1, (k * n + 1) * 2); });
  const varint = x => { const o = []; do { let b = x & 127; x = Math.floor(x / 128); if (x) b |= 128; o.push(b); } while (x); return o; };
  const q = Buffer.from([...varint(300000), ...varint(7)]);
  const c = { formato: 1, campos, dic, dias: ['2026-12-01'], meses: [['2026-12-01', 1]], runs: [[0, 0, 1], [1, 0, 1]], w: 2, n,
    cols: cols.toString('base64'), q: q.toString('base64'), ref: '2026-12-01', avisos: ['aviso do MAPI'], linhas: n, total_mes: 7 };
  const d = I.montar(c);
  assert.ok(!d.erros, JSON.stringify(d.erros));
  assert.deepStrictEqual([d.Q[0], d.Q[1]], [300000, 7]);
  assert.deepStrictEqual([d.RT[0], d.RT[1]], [0, 1]);
  assert.deepStrictEqual(d.avisos, ['aviso do MAPI']);
  assert.strictEqual(d.V.TIPO[d.C.TIPO[1]], 'INDEVIDO');
});

test('modo MAPI: só a janela pai, só a parte "suporte", aviso sem dado e sem guardar nada', () => {
  assert.match(b2c, /const MODO_MAPI = window\.parent !== window && new URLSearchParams\(location\.search\)\.has\('mapi'\)/);
  const f = b2c.slice(b2c.indexOf('function pedirAoMapi'), b2c.indexOf('async function carregar()'));
  assert.match(f, /postMessage\(\{ tipo: 'co-nexus:pronto', versao: APP_VERSION, parte: 'suporte' \}, '\*'\)/);
  assert.match(f, /e\.source !== window\.parent/);
  assert.match(f, /e\.data\.tipo !== 'co-nexus:dados' \|\| e\.data\.parte !== 'suporte'/);
  assert.ok(!/caches|localStorage|indexedDB|\.put\(/.test(f));
  const carregar = b2c.slice(b2c.indexOf('async function carregar()'));
  assert.match(carregar.slice(0, carregar.indexOf('K.lerCredHub()')), /if \(MODO_MAPI\) return pedirAoMapi\(\)/);
  assert.match(b2c, /if \(!MODO_MAPI && 'serviceWorker' in navigator/);
});

test('dentro do MAPI o botão voltar do celular não prende a pessoa no quadro', () => {
  assert.match(b2c, /if \(!MODO_MAPI\) window\.addEventListener\('popstate'/);
  assert.match(b2c, /if \(!MODO_MAPI\) \{ try \{ history\.replaceState/);
});

test('a credencial do HUB só é lida e a cópia guardada é só a cifrada (cache próprio)', () => {
  assert.ok(!b2c.includes('co-hub-acesso'));
  const apagados = [...b2c.matchAll(/caches\.delete\(([^)]*)\)/g)].map(m => m[1]);
  assert.deepStrictEqual(apagados, ['CACHE_DADOS']);
  assert.ok(b2c.includes("const CACHE_DADOS = 'co-nexus-b2c-dados'"));
  const gravados = [...b2c.matchAll(/localStorage\.setItem\('([^']+)'/g)].map(m => m[1]);
  assert.deepStrictEqual(gravados, []);                                          // o modelo 1.3.1+ não lembra nada: abre sempre no Painel, por mês
  assert.ok(b2c.includes("localStorage.removeItem('sn-estado')"));                // e apaga o que as versões anteriores guardaram
});

test('o endereço dos dados vem do config.js e é só https', () => {
  const w = carregarB2C();
  assert.match(w.NEXUS_CONFIG.b2c, /^https:\/\/[^/]+\/nexus-b2c\/$/);
});
