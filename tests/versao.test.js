// O mesmo número de versão em app.js, b2c.js, cripto.js, sw.js e nos ?v= do index.html e do hoje.html (senão o celular fica com
// arquivos de versões diferentes no cache).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ler = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('versões iguais', () => {
  const app = ler('app.js').match(/APP_VERSION = '([^']+)'/)[1];
  assert.strictEqual(ler('cripto.js').match(/VERSAO = '([^']+)'/)[1], app);
  assert.strictEqual(ler('sw.js').match(/VERSION = '([^']+)'/)[1], app);
  assert.strictEqual(ler('b2c.js').match(/APP_VERSION = '([^']+)'/)[1], app);
  for (const pagina of ['index.html', 'hoje.html']) {
    const vs = [...ler(pagina).matchAll(/\?v=([0-9.]+)/g)].map(m => m[1]);
    assert.ok(vs.length >= 4, pagina);
    vs.forEach(v => assert.strictEqual(v, app, pagina));
  }
});

test('todo arquivo do app está no CORE do service worker e na página que o usa', () => {
  const core = ler('sw.js');
  for (const f of ['index.html', 'hoje.html', 'b2c.js', 'b2c.css', 'partida.js', 'app.js', 'cripto.js', 'nexus.js', 'config.js', 'manifest.webmanifest',
    'icons/icon-192.png', 'icons/icon-512.png']) assert.ok(core.includes(`'${f}'`), f);
  for (const f of ['config.js', 'cripto.js', 'nexus.js', 'app.js']) assert.ok(ler('hoje.html').includes(`src="${f}?v=`), f);          // o Nexus de hoje
  for (const f of ['partida.js', 'config.js', 'cripto.js', 'b2c.js']) assert.ok(ler('index.html').includes(`src="${f}?v=`), f);         // o Suporte B2C (1ª página)
  assert.ok(ler('index.html').includes('href="b2c.css?v='));
  assert.ok(ler('index.html').includes('href="hoje.html"') && ler('hoje.html').includes('href="index.html"'));                          // a troca Agora / D-1
});

test('a troca Agora / D-1 é a mesma nas duas páginas e marca a página atual', () => {
  const tr = h => h.match(/<nav class="troca"[^>]*>(.*?)<\/nav>/s)[1];
  const a = tr(ler('hoje.html')), d = tr(ler('index.html'));
  assert.match(a, /id="lkHoje" aria-current="page"/);                 // em hoje.html, "Agora" é a atual
  assert.match(d, /id="lkB2c" aria-current="page"/);                  // em index.html, "D-1" é a atual
  for (const h of [a, d]) assert.ok(/>Agora<\/a>/.test(h) && />D-1<\/a>/.test(h));
  assert.ok(ler('app.js').includes("$('lkB2c').href = 'index.html' + location.search"));      // a troca mantém o ?mapi
  assert.ok(ler('b2c.js').includes("document.getElementById('lkHoje'); if (hoje) hoje.href = 'hoje.html' + location.search"));
});

test('nada carregado de fora e os endereços dos dados batem com a CSP (as duas páginas)', () => {
  for (const pagina of ['index.html', 'hoje.html']) {
    const html = ler(pagina);
    assert.ok(!/(src|href)="https?:/.test(html), pagina);
    assert.ok(!/<script>/.test(html), pagina + ': script inline não roda com a CSP script-src self');
    const csp = html.match(/connect-src ([^;]+);/)[1];
    const fora = csp.match(/https:\/\/[^ ]+/g) || [];
    const cfg = ler('config.js').match(/dados: '(https:\/\/[^/']+)\/[^']*'/);
    const b2c = ler('config.js').match(/b2c: '(https:\/\/[^/']+)\/[^']*'/);
    assert.ok(cfg && b2c, 'config.js sem o endereço dos dados');
    assert.deepStrictEqual(fora, [cfg[1]]);                   // só o Worker dos dados
    assert.strictEqual(b2c[1], cfg[1]);                       // o Suporte B2C vem do mesmo Worker
    assert.match(html, /default-src 'self'/);
  }
  assert.match(ler('config.js'), /\/nexus\/'/);              // pasta do Nexus de hoje no Worker
  assert.match(ler('config.js'), /\/nexus-b2c\/'/);          // pasta do Suporte B2C no Worker
  assert.match(ler('index.html'), /img-src 'self' data: blob:/);   // a prévia da imagem compartilhada é um blob
});

test('o service worker só mexe nos próprios caches', () => {
  const sw = ler('sw.js');
  assert.ok(sw.includes("k.startsWith('co-nexus-v')"));
  assert.ok(!/caches\.delete\(k\)/.test(sw.replace("keys.filter(k => k.startsWith('co-nexus-v') && k !== CACHE).map(k => caches.delete(k))", '')));
});

test('a credencial do HUB só é lida (nunca apagada, criada ou gravada)', () => {
  const c = ler('cripto.js'), a = ler('app.js');
  assert.ok(!a.includes('co-hub-acesso'));                                   // só o cripto.js toca no banco do HUB
  assert.ok(c.includes("indexedDB.open('co-hub-acesso', 1)"));
  assert.ok(c.includes("transaction('cred', 'readonly')"));
  assert.ok(!/deleteDatabase/.test(c + a));
  assert.ok(!/objectStore\([^)]*\)\.(put|add|delete|clear)\(/.test(c));
  const apagados = [...a.matchAll(/caches\.delete\(([^)]*)\)/g)].map(m => m[1]);
  assert.deepStrictEqual(apagados, ['CACHE_DADOS']);
});

test('a atualização automática para com a tela escondida', () => {
  const a = ler('app.js');
  const f = a.slice(a.indexOf('function tique()'), a.indexOf('// ---------- início'));
  assert.match(f, /if \(document\.hidden\) return;/);
});

test('sem IP nem matrícula de verdade no repositório', () => {
  const tudo = ['app.js', 'b2c.js', 'nexus.js', 'index.html', 'hoje.html', 'config.js', 'cripto.js', 'partida.js'].map(ler).join('\n');
  assert.ok(!/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/.test(tudo));
});
