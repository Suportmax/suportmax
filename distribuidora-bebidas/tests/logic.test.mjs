import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const L = require('../logic.js');

let passaram = 0;
function teste(nome, fn) { fn(); passaram++; console.log('ok -', nome); }

const cerveja = { id: 'p1', nome: 'Cerveja lata', precoUnidade: 600, precoCaixa: 7200, unidadesPorCaixa: 12, estoque: 100 };
const agua = { id: 'p2', nome: 'Água 500ml', precoUnidade: 300, precoCaixa: 3600, unidadesPorCaixa: 12, estoque: 24 };

teste('paraCentavos aceita pt-BR e número', () => {
  assert.equal(L.paraCentavos('1.234,56'), 123456);
  assert.equal(L.paraCentavos('6,00'), 600);
  assert.equal(L.paraCentavos(6.5), 650);
  assert.equal(L.paraCentavos(''), 0);
});

teste('total unidade e caixa', () => {
  const itens = [L.criarItem(cerveja, 'unidade', 3), L.criarItem(cerveja, 'caixa', 2)];
  assert.equal(L.totalItem(itens[0]), 1800);
  assert.equal(L.totalItem(itens[1]), 14400);
  assert.equal(L.subtotalItens(itens), 16200);
  assert.equal(L.unidadesDoItem(itens[1]), 24);
});

teste('conta com taxa de serviço e desconto', () => {
  const itens = [L.criarItem(cerveja, 'caixa', 1)]; // 7200
  const conta = L.calcularConta(itens, { taxaServicoPercentual: 10, desconto: 200 });
  assert.deepEqual(conta, { subtotal: 7200, taxaServico: 720, desconto: 200, total: 7720 });
  const semNegativo = L.calcularConta(itens, { desconto: 999999 });
  assert.equal(semNegativo.total, 0);
});

teste('divisão igual distribui centavos sem perder', () => {
  assert.deepEqual(L.dividirIgual(10000, 3), [3334, 3333, 3333]);
  assert.deepEqual(L.dividirIgual(7720, 4), [1930, 1930, 1930, 1930]);
  assert.equal(L.dividirIgual(9999, 7).reduce((a, b) => a + b, 0), 9999);
});

teste('pagamentos mistos e saldo', () => {
  const pagamentos = [{ metodo: 'pix', valor: 5000 }, { metodo: 'credito', valor: 2000 }];
  assert.equal(L.totalPagamentos(pagamentos), 7000);
  assert.equal(L.saldoRestante(7720, pagamentos), 720);
  assert.equal(L.saldoRestante(7720, [...pagamentos, { metodo: 'dinheiro', valor: 720 }]), 0);
});

teste('troco', () => {
  assert.equal(L.troco(10000, 7720), 2280);
  assert.equal(L.troco(5000, 7720), 0);
});

teste('baixa e restauração de estoque (caixa baixa unidades)', () => {
  const itens = [L.criarItem(cerveja, 'caixa', 2), L.criarItem(agua, 'unidade', 4)];
  const depois = L.movimentarEstoque([cerveja, agua], itens, -1);
  assert.equal(depois[0].estoque, 76);
  assert.equal(depois[1].estoque, 20);
  const restaurado = L.movimentarEstoque(depois, itens, +1);
  assert.equal(restaurado[0].estoque, 100);
  assert.equal(restaurado[1].estoque, 24);
  assert.equal(cerveja.estoque, 100); // não muta o original
});

teste('estoque insuficiente detectado', () => {
  const faltas = L.estoqueInsuficiente([agua], [L.criarItem(agua, 'caixa', 3)]);
  assert.equal(faltas.length, 1);
  assert.equal(faltas[0].precisa, 36);
});

teste('resumo do dia por forma de pagamento', () => {
  const vendas = [
    { fechadaEm: '2026-12-20T10:00:00', total: 7720, pagamentos: [{ metodo: 'pix', valor: 5000 }, { metodo: 'dinheiro', valor: 2720 }] },
    { fechadaEm: '2026-12-20T11:00:00', total: 1800, pagamentos: [{ metodo: 'debito', valor: 1800 }] },
    { fechadaEm: '2026-12-20T12:00:00', total: 999, cancelada: true, pagamentos: [{ metodo: 'pix', valor: 999 }] },
    { fechadaEm: '2026-12-19T12:00:00', total: 500, pagamentos: [{ metodo: 'pix', valor: 500 }] },
  ];
  const r = L.resumoDia(vendas, '2026-12-20');
  assert.equal(r.quantidade, 2);
  assert.equal(r.total, 9520);
  assert.equal(r.porMetodo.pix, 5000);
  assert.equal(r.porMetodo.dinheiro, 2720);
  assert.equal(r.porMetodo.debito, 1800);
});

teste('payload Pix EMV com CRC válido', () => {
  const payload = L.payloadPix({ chave: '71999998888', nome: 'Distribuidora Exemplo', cidade: 'Lauro de Freitas', valorCentavos: 7720, txid: 'VENDA123' });
  assert.ok(payload.startsWith('000201'));
  assert.ok(payload.includes('br.gov.bcb.pix'));
  assert.ok(payload.includes('71999998888'));
  assert.ok(payload.includes('540577.20'));
  assert.ok(payload.includes('5303986'));
  const semCrc = payload.slice(0, -4);
  assert.equal(payload.slice(-4), L.crc16(semCrc));
  assert.equal(L.payloadPix({ chave: '' }), '');
});

console.log(`\n${passaram} testes passaram.`);
