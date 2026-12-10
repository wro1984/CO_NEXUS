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

// ---------- pesquisa por data ----------
// 4 dias: 3 terças (17/11, 24/11, 01/12) e uma segunda; hoje = 08/12
const HD = {
  dias: ['2026-11-17', '2026-11-24', '2026-11-30', '2026-12-01'],
  itens: {
    'bl|Abertura TA': { hoje: 9, ate: [0, 0, 0, 0], dia: [8, 12, 70, 14] },
    'bl|Reset': { hoje: 0, ate: [0, 0, 0, 0], dia: [4, 0, 5, 0] },
    'bl|*': { hoje: 9, ate: [0, 0, 0, 0], dia: [12, 12, 75, 14] },
    'voz|*': { hoje: 1, ate: [0, 0, 0, 0], dia: [3, 2, 1, 7] }
  },
  semana: { dias: [], horas: {} }
};
const DD = { referencia: '2026-12-08', hist: HD, solucao: { grupos: [{ id: 'bl', nome: 'Banda Larga', total: 9, itens: [['Abertura TA', 9]] }, { id: 'voz', nome: 'Voz', total: 1, itens: [] }] } };

test('datas disponíveis: hoje + dias carregados, do mais recente', () => {
  assert.deepStrictEqual(L.diasDisponiveis(DD), ['2026-12-08', '2026-12-01', '2026-11-30', '2026-11-24', '2026-11-17']);
  assert.deepStrictEqual(L.diasDisponiveis({ referencia: '2026-12-08' }), ['2026-12-08']);
});

test('dia fechado: só os mesmos dias da semana anteriores a ele, dia inteiro', () => {
  const c = L.comparativoDia(HD, 'bl|Abertura TA', '2026-12-01');
  assert.deepStrictEqual(c.semanas, [{ dia: '2026-11-24', total: 12 }, { dia: '2026-11-17', total: 8 }]);
  assert.strictEqual(c.total, 14);
  assert.strictEqual(c.media_dia, 10);
  assert.strictEqual(Math.round(c.variacao), 40);
  const primeiro = L.comparativoDia(HD, 'bl|Abertura TA', '2026-11-17');
  assert.deepStrictEqual([primeiro.semanas, primeiro.media_dia, primeiro.variacao], [[], null, null]);
  assert.strictEqual(L.comparativoDia(HD, 'bl|Abertura TA', '2026-10-01').total, 0);
});

test('lista do dia: soluções do dia (e as que sumiram) em ordem, total do produto', () => {
  const G = L.itensDoDia(DD, 'bl', '2026-12-01');
  assert.strictEqual(G.total, 14);
  assert.deepStrictEqual(G.itens.map(i => [i.nome, i.n]), [['Abertura TA', 14], ['Reset', 0]]); // Reset teve 4 na terça 17/11
  assert.strictEqual(L.itensDoDia(DD, 'bl', '2026-12-08'), null); // hoje não é dia fechado
  assert.deepStrictEqual(L.totaisDoDia(DD, '2026-12-01').map(x => [x.id, x.total]), [['bl', 14], ['voz', 7]]);
});

test('calendário: semanas de domingo a sábado, só os dias disponíveis habilitados', () => {
  const m = L.mesCalendario(2026, 12, ['2026-12-01', '2026-12-08']);
  assert.strictEqual(m[0][0], null);            // 01/12/2026 é terça: domingo e segunda vazios
  assert.strictEqual(m[0][1], null);
  assert.deepStrictEqual(m[0][2], { iso: '2026-12-01', dia: 1, ok: true });
  assert.strictEqual(m[0][3].ok, false);
  assert.ok(m.every(s => s.length === 7));
  assert.strictEqual(m.flat().filter(Boolean).length, 31);
  assert.strictEqual(L.MESES[11], 'dezembro');
});

// ---------- devido × indevido e locais ----------
const DI = {
  referencia: '2026-12-08',
  solucao: { grupos: [{ id: 'bl', nome: 'Banda Larga', total: 20, indevido: 5, devido: 12, itens: [['Abertura TA', 12, 4], ['Reset', 8, 1], ['Troca', 0, 0]] }] },
  geral: { volume: { unicos: 200 } },
  indevido: { bl: [['Abertura TA', 4, [['Sem sinal', 'Skill errado', 3], ['Lentidão', 'Boot', 1]], [1, 2, 1]]] },
  locais: { olt: [['OLT-A', 50, 1, 60], ['OLT-B', 10, 6, 10], ['OLT-C', 30, 0, 40]] },
  hist: {
    dias: ['2026-11-24', '2026-11-30', '2026-12-01'],
    itens: { 'bl|*': { hoje: 20, ate: [10, 99, 30], dia: [20, 99, 40] }, 'bl|Abertura TA': { hoje: 12, ate: [5, 0, 9], dia: [9, 0, 20] } },
    itens_ind: { 'bl|*': { hoje: 5, ate: [1, 50, 3], dia: [2, 50, 10] }, 'bl|Abertura TA': { hoje: 4, ate: [1, 0, 2], dia: [2, 0, 6] } },
    dev_dia: { 'bl|*': [15, 40, 25] },
    semana: { dias: ['2026-12-01', '2026-11-24'], horas: { 'bl|*': [] }, horas_ind: { 'bl|Abertura TA': [[1], [2]] } },
    hoje_horas: { 'bl|*': [20] }, hoje_horas_ind: { 'bl|Abertura TA': [4] }
  }
};

test('modo indevido: as mesmas telas contando só os indevidos', () => {
  const m = L.modoIndevido(DI);
  assert.deepStrictEqual(m.solucao.grupos[0].itens, [['Abertura TA', 4], ['Reset', 1]]);
  const m2 = L.modoIndevido({ solucao: { grupos: [{ id: 'bl', indevido: 9, itens: [['A', 50, 2], ['B', 10, 7]] }] } });
  assert.deepStrictEqual(m2.solucao.grupos[0].itens, [['B', 7], ['A', 2]]);          // do maior indevido para o menor
  assert.strictEqual(m.solucao.grupos[0].total, 5);
  assert.strictEqual(m.hist.itens['bl|Abertura TA'].hoje, 4);
  assert.deepStrictEqual(m.hist.semana.horas['bl|Abertura TA'], [[1], [2]]);
  assert.deepStrictEqual(m.hist.hoje_horas, { 'bl|Abertura TA': [4] });
  assert.strictEqual(DI.solucao.grupos[0].total, 20);          // não mexe no original
  const c = L.comparativo(m.hist, 'bl|Abertura TA');
  assert.strictEqual(c.media_ate, 1.5);
});

test('devido × indevido: hoje e % × mesmos dias da semana (soma, não média de %)', () => {
  const r = L.devidoIndevido(DI, 'bl');
  assert.deepStrictEqual([r.total, r.devido, r.indevido, r.sem], [20, 12, 5, 3]);
  assert.strictEqual(r.pct, 25);
  assert.strictEqual(r.media_pct, 10);       // (3 + 1) / (30 + 10)
  assert.strictEqual(r.dif_pp, 15);
  assert.strictEqual(r.semanas, 2);
  const d = L.devidoIndevidoDia(DI, 'bl', '2026-12-01');
  assert.deepStrictEqual([d.total, d.devido, d.indevido, d.sem], [40, 25, 10, 5]);
  assert.strictEqual(d.pct, 25);
  assert.strictEqual(d.media_pct, 10);       // terça 24/11: 2 de 20
  assert.strictEqual(L.devidoIndevidoDia(DI, 'bl', '2026-10-01'), null);
});

test('área Indevido: hoje, % da solução, média dos mesmos dias (soma), caminhos e Magic', () => {
  const r = L.listaIndevido(DI, 'bl', null);
  assert.deepStrictEqual(r.itens.map(i => [i.nome, i.ni, i.n]), [['Abertura TA', 4, 12], ['Reset', 1, 8]]);   // sem indevido não entra
  const a = r.itens[0];
  assert.strictEqual(Math.round(a.pct * 10) / 10, 33.3);
  assert.strictEqual(a.media_pct, 3 / 14 * 100);          // (2 + 1) / (9 + 5): terças até o mesmo horário
  assert.strictEqual(a.semanas, 2);
  assert.deepStrictEqual(a.motivos[0], { defeito: 'Sem sinal', problema: 'Skill errado', n: 3 });
  assert.deepStrictEqual(a.magic, { usou: 1, nao: 2, enriq: 1 });
  assert.strictEqual(r.itens[1].motivos, null);           // solução sem detalhe no pacote: o pop-up mostra só os números
  assert.deepStrictEqual([r.total.ni, r.total.n, r.total.pct], [5, 20, 25]);
  assert.strictEqual(L.listaIndevido(DI, 'xx', null), null);
});

test('área Indevido num dia fechado: dia inteiro × mesmos dias anteriores, sem caminhos', () => {
  const r = L.listaIndevido(DI, 'bl', '2026-12-01');
  assert.deepStrictEqual(r.itens.map(i => [i.nome, i.ni, i.n]), [['Abertura TA', 6, 20]]);
  assert.strictEqual(r.itens[0].pct, 30);
  assert.strictEqual(Math.round(r.itens[0].media_pct * 10) / 10, 22.2);   // terça 24/11: 2 de 9
  assert.strictEqual(r.itens[0].motivos, null);
  assert.strictEqual(r.total.ni, 10);
  assert.strictEqual(L.listaIndevido(DI, 'bl', '2026-10-01'), null);
});

test('área Indevido com o pacote do MAPI: fecha com o card de solução', () => {
  D.solucao.grupos.forEach(g => {
    const r = L.listaIndevido(D, g.id, null);
    assert.strictEqual(r.itens.reduce((a, i) => a + i.ni, 0), g.indevido);
    r.itens.forEach(i => {
      assert.ok(i.motivos && i.motivos.length, i.nome);
      assert.strictEqual(i.motivos.reduce((a, m) => a + m.n, 0), i.ni);
      assert.strictEqual(i.magic.usou + i.magic.nao + i.magic.enriq, i.ni);
    });
  });
});

test('locais: ordem por dia ou pela última hora, repetidos e participação', () => {
  const dia = L.locais(DI, 'olt', 'dia');
  assert.deepStrictEqual(dia.lista.map(x => x.nome), ['OLT-A', 'OLT-C', 'OLT-B']);
  assert.strictEqual(Math.round(dia.lista[0].repetidos_pct), 17);    // (60 − 50) / 60
  assert.strictEqual(dia.lista[0].part, 25);
  assert.strictEqual(dia.top5_pct, 45);
  const hora = L.locais(DI, 'olt', 'hora');
  assert.deepStrictEqual(hora.lista.map(x => x.nome), ['OLT-B', 'OLT-A']);   // sem nada na última hora não entra
  assert.strictEqual(L.locais(DI, 'cidade', 'dia'), null);
});
