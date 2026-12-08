// Contas da tela (nexus.js) com o conteúdo do MAPI (tests/fixtures/pacote.json, dados inventados) e com casos pequenos à mão.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const L = require('../nexus.js');
const fx = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'pacote.json'), 'utf8'));
const D = fx.esperado;

// histórico pequeno: 3 dias, dois deles terças (2026-12-01 e 2026-11-24); hoje = terça 2026-12-08
const H = {
  dias: ['2026-11-24', '2026-11-30', '2026-12-01'],
  itens: { 'bl|Abertura TA': { hoje: 9, ate: [4, 50, 6], dia: [10, 70, 14] } },
  semana: { dias: ['2026-12-01', '2026-11-24'], horas: { 'bl|Abertura TA': [[0, 0, 2, 4, ...new Array(20).fill(0)].map((v, i) => (i === 10 ? 8 : v)), [1, ...new Array(23).fill(0)].map((v, i) => (i === 12 ? 9 : v))] } },
  hoje_horas: { 'bl|Abertura TA': [0, 0, 3, 6, ...new Array(20).fill(0)] }
};

test('dia da semana sem depender do fuso', () => {
  assert.strictEqual(L.diaSemana('2026-12-08'), 2);       // terça
  assert.strictEqual(L.DIAS_PL[L.diaSemana('2026-12-06')], 'domingos');
  assert.strictEqual(L.ddmm('2026-12-08'), '08/12');
  assert.strictEqual(L.diaSemana('x'), null);
});

test('comparativo: só os mesmos dias da semana, média e variação', () => {
  const c = L.comparativo(H, 'bl|Abertura TA');
  assert.deepStrictEqual(c.semanas, [{ dia: '2026-12-01', ate: 6, total: 14 }, { dia: '2026-11-24', ate: 4, total: 10 }]);
  assert.strictEqual(c.media_ate, 5);
  assert.strictEqual(c.media_dia, 12);
  assert.strictEqual(c.hoje, 9);
  assert.strictEqual(Math.round(c.variacao), 80);
  assert.strictEqual(c.maximo_ate, 6);
});

test('item sem histórico ou sem conteúdo de histórico não quebra', () => {
  const c = L.comparativo(H, 'voz|Nada');
  assert.deepStrictEqual(c.semanas.map(s => s.ate), [0, 0]);
  assert.strictEqual(c.variacao, null);
  const v = L.comparativo(undefined, 'bl|*');
  assert.deepStrictEqual([v.semanas, v.media_ate, v.variacao], [[], null, null]);
});

test('variação sem base é nula (não divide por zero)', () => {
  assert.strictEqual(L.variacao(5, 0), null);
  assert.strictEqual(L.variacao(5, null), null);
  assert.strictEqual(L.variacao(0, 4), -100);
});

test('curvas acumuladas: hoje para na hora de agora, média dos mesmos dias', () => {
  const cv = L.curvas(H, 'bl|Abertura TA', 3);
  assert.strictEqual(cv.rotulos.length, 24);
  assert.deepStrictEqual(cv.hoje.slice(0, 5), [0, 0, 3, 9, null]);
  assert.strictEqual(cv.dias[0].valores[23], 14);          // 2 + 4 + 8
  assert.strictEqual(cv.dias[1].valores[23], 10);          // 1 + 9
  assert.strictEqual(cv.media[23], 12);
  assert.strictEqual(cv.media[3], 3.5);                    // (6 + 1) / 2
});

test('tendência: dia inteiro de cada dia e marca das terças', () => {
  const t = L.tendencia(H, 'bl|Abertura TA', '2026-12-08');
  assert.deepStrictEqual(t.valores, [10, 70, 14]);
  assert.deepStrictEqual(t.mesmos, [true, false, true]);
  assert.deepStrictEqual(t.rotulos, ['24/11', '30/11', '01/12']);
});

test('lista do produto com o conteúdo do MAPI: soma bate com o total do card', () => {
  const g = L.itensDoGrupo(D, 'bl');
  const card = D.solucao.grupos.find(x => x.id === 'bl');
  assert.strictEqual(g.nome, 'Banda Larga');
  assert.strictEqual(g.itens.filter(i => i.n).reduce((a, i) => a + i.n, 0), card.total);
  assert.strictEqual(g.totalCmp.hoje, card.total);
  assert.ok(g.itens.every(i => i.k.startsWith('bl|')));
  assert.ok(g.itens.every(i => i.semanas.length === D.hist.semana.dias.length));
  assert.strictEqual(L.itensDoGrupo(D, 'xx'), null);
});

test('até o mesmo horário nunca passa do dia inteiro', () => {
  Object.values(D.hist.itens).forEach(it => it.ate.forEach((v, i) => assert.ok(v <= it.dia[i])));
});

test('solução que sumiu hoje ainda aparece com 0 (se existia nos mesmos dias)', () => {
  const d = JSON.parse(JSON.stringify(D));
  const bl = d.solucao.grupos.find(x => x.id === 'bl');
  const tirada = bl.itens.pop();
  const g = L.itensDoGrupo(d, 'bl');
  const it = g.itens.find(i => i.nome === tirada[0]);
  assert.ok(it, 'a solução tirada deveria voltar com zero');
  assert.strictEqual(it.n, 0);
});

test('geometria do gráfico: escala redonda e toque no ponto mais perto', () => {
  assert.strictEqual(L.topoEscala(0), 1);
  assert.strictEqual(L.topoEscala(47), 50);
  assert.strictEqual(L.topoEscala(101), 150);
  const g = L.multi(['a', 'b', 'c'], [{ k: 'x', valores: [0, 10, null] }], {}, 320, 150);
  assert.strictEqual(g.topo, 10);
  assert.strictEqual(g.linhas[0].pontos.split(' ').length, 2);  // o nulo não vira ponto
  assert.strictEqual(L.indiceDoToque(g.x0, g.x0, g.x1, 3), 0);
  assert.strictEqual(L.indiceDoToque(g.x1 + 50, g.x0, g.x1, 3), 2);
});
