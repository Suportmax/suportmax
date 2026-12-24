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

teste('migração põe foto nos exemplos sem sobrescrever edição', () => {
  const produtos = [
    { id: 'a', nome: 'Cerveja lata 350ml (exemplo)', exemplo: true, precoUnidade: 777, estoque: 5 },
    { id: 'b', nome: 'Cerveja long neck (exemplo)', exemplo: false, precoUnidade: 900 },
    { id: 'c', nome: 'Refrigerante 2L (exemplo)', exemplo: true, foto: 'data:image/jpeg;base64,AAAA' },
    { id: 'd', nome: 'Minha cerveja artesanal', exemplo: false },
    { id: 'e', nome: 'Gelo 5kg (exemplo)', exemplo: true, fotoRemovida: true },
  ];
  const { produtos: novos, alterados } = L.aplicarFotosExemplos(produtos);
  assert.equal(alterados, 2);
  assert.equal(novos[0].foto, 'exemplo:cerveja-lata');
  assert.equal(novos[0].precoUnidade, 777); // preço editado preservado
  assert.equal(novos[0].estoque, 5);
  assert.equal(novos[1].foto, 'exemplo:cerveja-long-neck');
  assert.equal(novos[2].foto, 'data:image/jpeg;base64,AAAA'); // foto do dono intacta
  assert.equal(novos[3].foto, undefined); // produto criado por ele fica sem foto
  assert.equal(novos[4].foto, undefined); // remoção de propósito é respeitada
  assert.equal(produtos[0].foto, undefined); // não muta o original
  // segunda passagem não altera nada (idempotente, sem ressuscitar apagados)
  assert.equal(L.aplicarFotosExemplos(novos).alterados, 0);
});

teste('migração troca foto genérica pela foto real da marca, sem tocar na do dono', () => {
  const produtos = [
    { id: 'a', chaveExemplo: 'brahma-lata', nome: 'Brahma lata 350ml', exemplo: true, foto: 'exemplo:cerveja-latas', precoUnidade: 999, estoque: 7 },
    { id: 'b', chaveExemplo: 'coca-2l', nome: 'Coca-Cola 2L', exemplo: true, foto: 'exemplo:refrigerante-2l' },
    { id: 'c', chaveExemplo: 'skol-lata', nome: 'Skol lata 350ml', exemplo: true, foto: 'https://exemplo.com/minha-foto.jpg' },
    { id: 'd', chaveExemplo: 'gelo-5kg', nome: 'Gelo 5kg', exemplo: true, foto: 'exemplo:gelo', fotoRemovida: true },
    { id: 'e', nome: 'Heineken long neck 330ml', exemplo: true, foto: 'exemplo:cerveja-long-neck' },
  ];
  const { produtos: novos, alterados } = L.aplicarFotosExemplos(produtos);
  assert.equal(alterados, 3);
  assert.equal(novos[0].foto, 'exemplo:brahma-lata');
  assert.equal(novos[0].precoUnidade, 999); // preço/estoque editados preservados
  assert.equal(novos[0].estoque, 7);
  assert.equal(novos[1].foto, 'exemplo:coca-2l');
  assert.equal(novos[2].foto, 'https://exemplo.com/minha-foto.jpg'); // foto do dono intacta
  assert.equal(novos[3].foto, 'exemplo:gelo'); // remoção de propósito é respeitada
  assert.equal(novos[4].foto, 'exemplo:heineken-long-neck'); // sem chave, casa pelo nome
  assert.equal(L.aplicarFotosExemplos(novos).alterados, 0); // idempotente
  // cada produto do catálogo tem a foto da própria embalagem, sem repetir
  const fotos = L.CATALOGO_EXEMPLOS.map(p => p.foto);
  assert.equal(new Set(fotos).size, 65);
  for (const p of L.CATALOGO_EXEMPLOS) assert.equal(p.foto, 'exemplo:' + p.chave, p.nome);
});

teste('fotoValida aceita dataURL, URL e arquivo do sistema', () => {
  assert.ok(L.fotoValida('data:image/jpeg;base64,/9j/abc'));
  assert.ok(L.fotoValida('https://exemplo.com/foto.jpg'));
  assert.ok(L.fotoValida('img/gelo.jpg'));
  assert.ok(L.fotoValida('exemplo:gelo'));
  assert.ok(!L.fotoValida('javascript:alert(1)'));
  assert.ok(!L.fotoValida(''));
  assert.ok(!L.fotoValida(null));
});


teste('sincronizar fotos casa por nome, preserva foto própria e resume', () => {
  const produtos = [
    { id: 'a', nome: 'SKOL LATA' },                                  // criado por ele, sem foto
    { id: 'b', nome: 'Coca 2L', foto: 'exemplo:refrigerante-2l' },  // foto genérica antiga
    { id: 'c', nome: 'Carvao 3kg', foto: 'exemplo:quebrada' },      // sem acento + foto quebrada
    { id: 'd', nome: 'Guarana Antarctica 2L' },                      // nome sem acento
    { id: 'e', nome: 'Heineken long neck 330ml', foto: 'exemplo:heineken-long-neck' }, // já certa
    { id: 'f', nome: 'Brahma lata 350ml', foto: 'data:image/jpeg;base64,AAAA' },        // foto dele
    { id: 'g', nome: 'Produto da casa xyz' },                        // sem casamento
    { id: 'h', nome: 'Gelo 5kg', fotoRemovida: true },               // removida: botão traz de volta
  ];
  const { produtos: novos, resumo } = L.sincronizarFotosProdutos(produtos, { agora: '2026-12-20T21:00:00.000Z' });
  assert.equal(novos[0].foto, 'exemplo:skol-lata');
  assert.equal(novos[1].foto, 'exemplo:coca-2l');
  assert.equal(novos[2].foto, 'exemplo:carvao-3kg');
  assert.equal(novos[3].foto, 'exemplo:guarana-2l');
  assert.equal(novos[4].foto, 'exemplo:heineken-long-neck');
  assert.equal(novos[5].foto, 'data:image/jpeg;base64,AAAA'); // foto própria preservada
  assert.equal(novos[6].foto, undefined);
  assert.equal(novos[7].foto, 'exemplo:gelo-5kg');
  assert.equal(novos[7].fotoRemovida, false);
  assert.equal(novos[0].updatedAt, '2026-12-20T21:00:00.000Z');
  assert.deepEqual(
    { total: resumo.total, atualizados: resumo.atualizados, jaCertos: resumo.jaCertos, preservadas: resumo.preservadasProprias },
    { total: 8, atualizados: 5, jaCertos: 1, preservadas: 1 });
  assert.deepEqual(resumo.semFoto, [{ id: 'g', nome: 'Produto da casa xyz' }]);
  assert.equal(produtos[0].foto, undefined); // não muta o original
  // segunda sincronização: tudo certo ou preservado, nada atualiza
  const deNovo = L.sincronizarFotosProdutos(novos);
  assert.equal(deNovo.resumo.atualizados, 0);
  assert.equal(deNovo.resumo.jaCertos, 6);
});

teste('sincronizar fotos forçando troca também as fotos do dono', () => {
  const produtos = [
    { id: 'a', nome: 'Brahma lata 350ml', foto: 'https://exemplo.com/minha.jpg' },
    { id: 'b', nome: 'Produto da casa xyz', foto: 'data:image/jpeg;base64,BBBB' },
  ];
  const padrao = L.sincronizarFotosProdutos(produtos);
  assert.equal(padrao.resumo.atualizados, 0);
  assert.equal(padrao.resumo.preservadasProprias, 2); // sem casamento, mas tem foto própria
  assert.equal(padrao.resumo.semFoto.length, 0);
  const forcado = L.sincronizarFotosProdutos(produtos, { forcarProprias: true });
  assert.equal(forcado.produtos[0].foto, 'exemplo:brahma-lata');
  assert.equal(forcado.produtos[1].foto, 'data:image/jpeg;base64,BBBB'); // sem casamento: fica
  assert.equal(forcado.resumo.atualizados, 1);
});

/* ---- Catálogo novo e sincronização sem perda ---- */
let seqId = 0;
const gerarId = () => 'novo-' + (++seqId);

teste('catálogo tem 65 produtos em 7 categorias, todos com foto e preço', () => {
  assert.equal(L.CATALOGO_EXEMPLOS.length, 65);
  const cats = {};
  for (const p of L.CATALOGO_EXEMPLOS) {
    cats[p.categoria] = (cats[p.categoria] || 0) + 1;
    assert.ok(p.foto && p.foto.startsWith('exemplo:'), p.nome);
    assert.ok(!/\(exemplo\)/i.test(p.nome), 'nome sem sufixo: ' + p.nome);
    assert.ok(p.precoUnidade > 0, p.nome);
    assert.equal(p.estoque, 0, p.nome); // estoque inicial zerado (21/12/2026)
    if (p.precoCaixa) assert.ok(p.precoCaixa < p.precoUnidade * p.unidadesPorCaixa, p.nome);
  }
  assert.deepEqual(cats, {
    'Cervejas': 14, 'Refrigerantes': 9, 'Água e sucos': 7, 'Energéticos': 5,
    'Destilados e vinhos': 8, 'Gelo e churrasco': 11, 'Petiscos': 11,
  });
});

teste('migração do catálogo entra só com os novos, sem duplicar nem ressuscitar', () => {
  const antigos = [
    { id: 'a', nome: 'Cerveja lata 350ml (exemplo)', categoria: 'Cerveja', exemplo: true, precoUnidade: 777, estoque: 5, foto: 'exemplo:cerveja-lata' },
    { id: 'b', nome: 'Gelo 5kg (exemplo)', categoria: 'Gelo', exemplo: true, precoUnidade: 1500, estoque: 30, foto: 'exemplo:gelo' },
    { id: 'c', nome: 'Carvão 3kg', categoria: 'Gelo e churrasco', exemplo: false, precoUnidade: 1800, estoque: 9 },
    // 'Refrigerante 2L (exemplo)' foi apagado de propósito: não pode voltar
  ];
  const r = L.aplicarCatalogoExemplos(antigos, 0, gerarId);
  assert.equal(r.versao, 3);
  const nomes = r.produtos.map(p => L.normalizarNome(p.nome));
  assert.ok(!nomes.includes('refrigerante 2l')); // apagado não ressuscita
  assert.equal(nomes.filter(n => n === 'carvao 3kg').length, 1); // produto próprio não duplica
  assert.equal(r.produtos.find(p => p.id === 'a').precoUnidade, 777); // edição preservada
  assert.equal(r.produtos.find(p => p.id === 'a').categoria, 'Cervejas'); // categoria unificada
  assert.ok(nomes.includes('brahma lata 350ml') && nomes.includes('amendoim japones pacote'));
  assert.equal(r.produtos.length, 3 + 58 - 1); // 58 novos menos o carvão que já existia
  // segunda passagem (versão gravada): nada entra, apagar não ressuscita
  const semBrahma = r.produtos.filter(p => L.normalizarNome(p.nome) !== 'brahma lata 350ml');
  const r2 = L.aplicarCatalogoExemplos(semBrahma, r.versao, gerarId);
  assert.equal(r2.alterados, 0);
  assert.ok(!r2.produtos.some(p => L.normalizarNome(p.nome) === 'brahma lata 350ml'));
});

function estadoBase(extra) {
  return {
    config: { nomeEmpresa: 'Império das Bebidas' }, configAtualizadoEm: '2026-12-20T10:00:00Z',
    catalogoVersao: 2, apagados: { produtos: {}, mesas: {} },
    produtos: [{ id: 'p1', nome: 'Brahma lata', precoUnidade: 550, estoque: 100, updatedAt: '2026-12-20T10:00:00Z' }],
    mesas: {}, vendas: [], atualizadoEm: '2026-12-20T10:00:00Z', ...extra,
  };
}

teste('merge: venda no celular + mesa no computador ficam as duas', () => {
  const celular = estadoBase({
    vendas: [{ id: 'v1', total: 5500, fechadaEm: '2026-12-20T11:00:00Z', updatedAt: '2026-12-20T11:00:00Z', pagamentos: [{ metodo: 'pix', valor: 5500 }] }],
    atualizadoEm: '2026-12-20T11:00:00Z',
  });
  const computador = estadoBase({
    mesas: { 2: { nome: 'João', abertaEm: '2026-12-20T11:05:00Z', atualizadoEm: '2026-12-20T11:05:00Z', itens: [{ produtoId: 'p1', quantidade: 3 }] } },
    atualizadoEm: '2026-12-20T11:05:00Z',
  });
  const m = L.mesclarEstados(celular, computador);
  assert.equal(m.vendas.length, 1);
  assert.equal(m.mesas[2].nome, 'João');
  const m2 = L.mesclarEstados(computador, celular); // ordem não importa
  assert.equal(m2.vendas.length, 1);
  assert.equal(m2.mesas[2].nome, 'João');
});

teste('merge: comandas do balcão separadas, fechar uma não apaga a outra', () => {
  const celular = estadoBase({
    balcoes: {
      1: { nome: 'Ana', abertaEm: '2026-12-20T11:00:00Z', atualizadoEm: '2026-12-20T11:00:00Z', itens: [{ produtoId: 'p1', quantidade: 2 }] },
      2: { nome: 'Beto', abertaEm: '2026-12-20T11:01:00Z', atualizadoEm: '2026-12-20T11:01:00Z', itens: [{ produtoId: 'p2', quantidade: 1 }] },
    },
    atualizadoEm: '2026-12-20T11:01:00Z',
  });
  const computador = estadoBase({
    balcoes: {
      3: { nome: 'Caio', abertaEm: '2026-12-20T11:02:00Z', atualizadoEm: '2026-12-20T11:02:00Z', itens: [{ produtoId: 'p1', quantidade: 5 }] },
    },
    atualizadoEm: '2026-12-20T11:02:00Z',
  });
  const m = L.mesclarEstados(celular, computador);
  assert.equal(m.balcoes[1].nome, 'Ana');
  assert.equal(m.balcoes[2].nome, 'Beto');
  assert.equal(m.balcoes[3].nome, 'Caio');
  // Balcão 1 fechado no computador (apagado depois): não ressuscita, 2 e 3 ficam
  const fechou = estadoBase({
    balcoes: { 2: celular.balcoes[2], 3: computador.balcoes[3] },
    apagados: { produtos: {}, mesas: {}, balcoes: { 1: '2026-12-20T11:10:00Z' } },
    atualizadoEm: '2026-12-20T11:10:00Z',
  });
  const m2 = L.mesclarEstados(celular, fechou);
  assert.equal(m2.balcoes[1], undefined);
  assert.equal(m2.balcoes[2].nome, 'Beto');
  assert.equal(m2.balcoes[3].nome, 'Caio');
  // edição mais nova da mesma comanda vence
  const editou = estadoBase({
    balcoes: { 2: { nome: 'Beto', abertaEm: '2026-12-20T11:01:00Z', atualizadoEm: '2026-12-20T11:20:00Z', itens: [{ produtoId: 'p2', quantidade: 4 }] } },
    atualizadoEm: '2026-12-20T11:20:00Z',
  });
  assert.equal(L.mesclarEstados(celular, editou).balcoes[2].itens[0].quantidade, 4);
});

teste('merge: conta vazia de aparelho ocioso não apaga conta com itens', () => {
  // Regressão 24/12/2026: abrir a tela criava Balcão 1 vazio com
  // carimbo novo num aparelho e a conta da Emily sumia no outro.
  const ocioso = estadoBase({
    balcoes: { 1: { nome: '', abertaEm: '2026-12-24T12:00:00Z', atualizadoEm: '2026-12-24T12:05:00Z', itens: [] } },
    mesas: { 1: { nome: '', abertaEm: '2026-12-24T12:00:00Z', atualizadoEm: '2026-12-24T12:05:00Z', itens: [] } },
    atualizadoEm: '2026-12-24T12:05:00Z',
  });
  const atendendo = estadoBase({
    balcoes: { 1: { nome: 'Cliente', abertaEm: '2026-12-24T12:01:00Z', atualizadoEm: '2026-12-24T12:01:00Z', itens: [{ produtoId: 'p1', quantidade: 2 }] } },
    mesas: { 1: { nome: 'Maria', abertaEm: '2026-12-24T12:01:00Z', atualizadoEm: '2026-12-24T12:01:00Z', itens: [{ produtoId: 'p1', quantidade: 1 }] } },
    atualizadoEm: '2026-12-24T12:01:00Z',
  });
  for (const m of [L.mesclarEstados(ocioso, atendendo), L.mesclarEstados(atendendo, ocioso)]) {
    assert.equal(m.balcoes[1].nome, 'Cliente');
    assert.equal(m.balcoes[1].itens.length, 1);
    assert.equal(m.mesas[1].nome, 'Maria');
  }
});

teste('merge: produto apagado num aparelho não volta; edição mais nova vence', () => {
  const apagou = estadoBase({
    produtos: [], apagados: { produtos: { p1: '2026-12-20T12:00:00Z' }, mesas: {} },
    atualizadoEm: '2026-12-20T12:00:00Z',
  });
  const antigo = estadoBase({});
  assert.equal(L.mesclarEstados(apagou, antigo).produtos.length, 0);
  assert.equal(L.mesclarEstados(antigo, apagou).produtos.length, 0);
  const editadoDepois = estadoBase({
    produtos: [{ id: 'p1', nome: 'Brahma lata', precoUnidade: 600, estoque: 90, updatedAt: '2026-12-20T13:00:00Z' }],
    atualizadoEm: '2026-12-20T13:00:00Z',
  });
  const m = L.mesclarEstados(apagou, editadoDepois); // recriado/editado após apagar: fica, com preço novo
  assert.equal(m.produtos.length, 1);
  assert.equal(m.produtos[0].precoUnidade, 600);
});

teste('merge: mesa fechada não reabre e venda cancelada vence', () => {
  const fechou = estadoBase({
    mesas: {}, apagados: { produtos: {}, mesas: { 1: '2026-12-20T12:00:00Z' } },
    vendas: [{ id: 'v1', total: 1000, fechadaEm: '2026-12-20T11:00:00Z', cancelada: true, canceladaEm: '2026-12-20T12:00:00Z', updatedAt: '2026-12-20T12:00:00Z', pagamentos: [] }],
    atualizadoEm: '2026-12-20T12:00:00Z',
  });
  const atrasado = estadoBase({
    mesas: { 1: { nome: 'Maria', abertaEm: '2026-12-20T10:30:00Z', atualizadoEm: '2026-12-20T11:00:00Z', itens: [] } },
    vendas: [{ id: 'v1', total: 1000, fechadaEm: '2026-12-20T11:00:00Z', updatedAt: '2026-12-20T11:00:00Z', pagamentos: [] }],
    atualizadoEm: '2026-12-20T11:00:00Z',
  });
  const m = L.mesclarEstados(atrasado, fechou);
  assert.equal(m.mesas[1], undefined);
  assert.equal(m.vendas[0].cancelada, true);
});

teste('merge: nuvem vazia ou corrompida não apaga dados locais', () => {
  const local = estadoBase({ vendas: [{ id: 'v1', total: 100, fechadaEm: '2026-12-20T11:00:00Z', pagamentos: [] }] });
  assert.equal(L.mesclarEstados(local, {}), local);
  assert.equal(L.mesclarEstados(local, null), local);
  assert.equal(L.mesclarEstados(local, { produtos: [], vendas: [], mesas: {} }), local);
  assert.equal(L.mesclarEstados({}, local), local);
});

teste('migração tira o sufixo (exemplo) sem tocar em nome editado nem produto próprio', () => {
  const antigos = [
    { id: 'a', chaveExemplo: 'brahma-lata', nome: 'Brahma lata 350ml (exemplo)', exemplo: true, precoUnidade: 777, estoque: 5 },
    { id: 'b', chaveExemplo: 'gelo-5kg', nome: 'Gelo do seu Zé (exemplo)', exemplo: true, precoUnidade: 1500 },
    { id: 'c', nome: 'Cerveja lata 350ml (exemplo)', exemplo: true, precoUnidade: 600 },
    { id: 'd', nome: 'Minha cerveja (exemplo)', exemplo: false, precoUnidade: 900 },
    { id: 'e', chaveExemplo: 'carvao-3kg', nome: 'Carvão 3kg', exemplo: true, precoUnidade: 2000 },
  ];
  const { produtos, alterados } = L.removerSufixoExemplo(antigos);
  assert.equal(alterados, 2);
  assert.equal(produtos[0].nome, 'Brahma lata 350ml');
  assert.equal(produtos[0].precoUnidade, 777); // edição preservada
  assert.equal(produtos[1].nome, 'Gelo do seu Zé (exemplo)'); // nome editado: não mexe
  assert.equal(produtos[2].nome, 'Cerveja lata 350ml');
  assert.equal(produtos[3].nome, 'Minha cerveja (exemplo)'); // produto próprio: não mexe
  assert.equal(produtos[4].nome, 'Carvão 3kg');
  assert.equal(produtos.length, 5); // nada recriado, apagado não volta
});

teste('relatório do dia: totais, ticket, métodos, balcão x mesas, mais vendidos e hora', () => {
  const vendas = [
    { id: 'v1', origem: 'balcao', total: 6600, fechadaEm: '2026-12-20T10:15:00', cancelada: false,
      itens: [{ produtoId: 'p1', nome: 'Brahma lata 350ml', tipo: 'caixa', quantidade: 1, precoUnitario: 6600, unidadesPorCaixa: 12 }],
      pagamentos: [{ metodo: 'pix', valor: 6600 }] },
    { id: 'v2', origem: 'mesa', mesa: 2, total: 3000, fechadaEm: '2026-12-20T19:40:00', cancelada: false,
      itens: [{ produtoId: 'p2', nome: 'Gelo 5kg', tipo: 'unidade', quantidade: 2, precoUnitario: 1500, unidadesPorCaixa: 1 }],
      pagamentos: [{ metodo: 'dinheiro', valor: 1000 }, { metodo: 'credito', valor: 2000 }] },
    { id: 'v3', origem: 'balcao', total: 9999, fechadaEm: '2026-12-20T20:05:00', cancelada: true,
      itens: [{ produtoId: 'p1', nome: 'Brahma lata 350ml', tipo: 'unidade', quantidade: 9, precoUnitario: 1111, unidadesPorCaixa: 12 }],
      pagamentos: [{ metodo: 'pix', valor: 9999 }] },
    { id: 'v0', origem: 'balcao', total: 4800, fechadaEm: '2026-12-19T18:00:00', cancelada: false,
      itens: [], pagamentos: [{ metodo: 'debito', valor: 4800 }] },
  ];
  const rel = L.relatorioDia(vendas, '2026-12-20');
  assert.equal(rel.quantidade, 2);               // cancelada fora
  assert.equal(rel.total, 9600);
  assert.equal(rel.ticketMedio, 4800);
  assert.equal(rel.porMetodo.pix, 6600);
  assert.equal(rel.porMetodo.dinheiro, 1000);
  assert.equal(rel.porMetodo.credito, 2000);
  assert.equal(rel.porMetodo.debito, 0);
  assert.deepEqual(rel.porOrigem.balcao, { quantidade: 1, total: 6600 });
  assert.deepEqual(rel.porOrigem.mesa, { quantidade: 1, total: 3000 });
  assert.equal(rel.maisVendidos[0].nome, 'Brahma lata 350ml');
  assert.equal(rel.maisVendidos[0].unidades, 12); // caixa conta as unidades
  assert.equal(rel.maisVendidos[0].valor, 6600);
  assert.equal(rel.maisVendidos[1].unidades, 2);
  assert.deepEqual(rel.porHora.map(h => h.hora), [10, 19]);
  assert.equal(rel.canceladas.quantidade, 1);
  assert.equal(rel.canceladas.total, 9999);
  assert.equal(rel.vendas[0].id, 'v2'); // mais recente primeiro
});

teste('relatório do dia: comparação com o dia anterior', () => {
  const vendas = [
    { id: 'a', origem: 'balcao', total: 10000, fechadaEm: '2026-12-19T12:00:00', cancelada: false, itens: [], pagamentos: [{ metodo: 'pix', valor: 10000 }] },
    { id: 'b', origem: 'balcao', total: 15000, fechadaEm: '2026-12-20T12:00:00', cancelada: false, itens: [], pagamentos: [{ metodo: 'pix', valor: 15000 }] },
  ];
  const rel = L.relatorioDia(vendas, '2026-12-20');
  assert.equal(rel.diaAnterior.data, '2026-12-19');
  assert.equal(rel.diaAnterior.total, 10000);
  assert.equal(rel.diaAnterior.diferenca, 5000);
  assert.equal(rel.diaAnterior.percentual, 50);
  assert.equal(L.diaAnteriorISO('2027-01-01'), '2026-12-31');
  const semAnterior = L.relatorioDia(vendas, '2026-12-19');
  assert.equal(semAnterior.diaAnterior.percentual, null);
});

teste('relatório do dia vazio e CSV do relatório', () => {
  const vazio = L.relatorioDia([], '2026-12-20');
  assert.equal(vazio.total, 0);
  assert.equal(vazio.ticketMedio, 0);
  assert.deepEqual(vazio.maisVendidos, []);
  const rel = L.relatorioDia([
    { id: 'v1', origem: 'mesa', mesa: 1, cliente: 'João; Silva', total: 2500, fechadaEm: '2026-12-20T21:30:00', cancelada: false,
      itens: [{ produtoId: 'p9', nome: 'Carvão 3kg', tipo: 'unidade', quantidade: 1, precoUnitario: 2500, unidadesPorCaixa: 1 }],
      pagamentos: [{ metodo: 'pix', valor: 2500 }] },
  ], '2026-12-20');
  const csv = L.csvRelatorioDia(rel);
  assert.ok(csv.includes('Total vendido (R$);25,00'));
  assert.ok(csv.includes('Pix;25,00'));
  assert.ok(csv.includes('Carvão 3kg;1;1;25,00'));
  assert.ok(csv.includes('"João; Silva"')); // separador dentro do nome vai entre aspas
  assert.ok(csv.includes('Mesa 1'));
});


teste('limpeza de duplicados: genérico sai, estoque editado soma, mesa remapeia sem mudar total', () => {
  const produtos = L.CATALOGO_EXEMPLOS.map((item, i) => ({
    id: 'p' + i, chaveExemplo: item.chave, nome: item.nome, categoria: item.categoria,
    precoUnidade: item.precoUnidade, precoCaixa: item.precoCaixa, unidadesPorCaixa: item.unidadesPorCaixa,
    estoque: item.estoque, ativo: true, exemplo: true, foto: item.foto,
  }));
  const generica = produtos.find(p => p.chaveExemplo === 'cerveja-lata');
  generica.estoque = 37; // editado: soma na Brahma
  const brahma = produtos.find(p => p.chaveExemplo === 'brahma-lata');
  const estoqueBrahma = brahma.estoque;
  const estado = { config: { controlarEstoque: true }, produtos,
    mesas: { 1: { nome: 'João', itens: [{ produtoId: generica.id, nome: generica.nome, tipo: 'unidade', quantidade: 2, precoUnitario: 600, unidadesPorCaixa: 12 }] } },
    balcoes: {}, vendas: [{ id: 'v1', total: 600, fechadaEm: '2026-12-20T10:00:00Z', itens: [{ produtoId: generica.id, nome: generica.nome, tipo: 'unidade', quantidade: 1, precoUnitario: 600 }] }],
    apagados: { produtos: {}, mesas: {}, balcoes: {} } };
  const r = L.limparDuplicados(estado, '2026-12-20T21:20:00Z');
  assert.equal(r.estado.produtos.length, 60);
  assert.equal(r.removidos.length, 5);
  assert.ok(!r.estado.produtos.some(p => L.DUPLICADOS_CATALOGO[p.chaveExemplo]));
  assert.equal(r.estado.produtos.find(p => p.chaveExemplo === 'brahma-lata').estoque, estoqueBrahma + 37);
  assert.equal(r.estado.mesas[1].itens[0].produtoId, brahma.id);
  assert.equal(L.subtotalItens(r.estado.mesas[1].itens), 1200); // total não muda
  assert.equal(r.estado.vendas[0].itens[0].produtoId, generica.id); // histórico intacto
  assert.ok(r.estado.apagados.produtos[generica.id]);
  assert.ok(r.estado.produtos.some(p => p.nome === 'Cachaça 51 1L'));
  assert.ok(r.estado.produtos.some(p => p.chaveExemplo === 'skol-lata')); // distinto fica
  assert.equal(L.limparDuplicados(r.estado, '2026-12-20T21:21:00Z').removidos.length, 0); // idempotente
});

teste('limpeza de vendas: relatório zera, estoque volta uma vez, antiga não volta no merge, nova entra', () => {
  const base = estadoBase({
    config: { nomeEmpresa: 'Império das Bebidas', controlarEstoque: true },
    produtos: [{ id: 'p1', nome: 'Brahma lata', precoUnidade: 550, estoque: 90, updatedAt: '2026-12-20T10:00:00Z' }],
    vendas: [
      { id: 'v1', origem: 'balcao', total: 5500, fechadaEm: '2026-12-20T11:00:00Z', updatedAt: '2026-12-20T11:00:00Z',
        itens: [{ produtoId: 'p1', nome: 'Brahma lata', tipo: 'unidade', quantidade: 10, precoUnitario: 550, unidadesPorCaixa: 24 }],
        pagamentos: [{ metodo: 'pix', valor: 5500 }] },
      { id: 'v2', origem: 'mesa', mesa: 1, total: 1100, fechadaEm: '2026-12-20T12:00:00Z', cancelada: true, updatedAt: '2026-12-20T12:00:00Z',
        itens: [{ produtoId: 'p1', nome: 'Brahma lata', tipo: 'unidade', quantidade: 2, precoUnitario: 550, unidadesPorCaixa: 24 }],
        pagamentos: [{ metodo: 'pix', valor: 1100 }] },
    ],
    atualizadoEm: '2026-12-20T12:00:00Z',
  });
  const limpo = L.limparVendas(base, '2026-12-20T21:20:00Z');
  assert.equal(limpo.removidas, 2);
  assert.equal(limpo.estado.vendas.length, 0);
  assert.equal(limpo.estado.produtos[0].estoque, 100); // só a não cancelada devolve
  assert.equal(L.relatorioDia(limpo.estado.vendas, '2026-12-20').total, 0);
  // outro aparelho ainda com as vendas antigas: merge não ressuscita
  const mesclado = L.mesclarEstados({ ...limpo.estado, atualizadoEm: '2026-12-20T21:20:00Z' }, base);
  assert.equal(mesclado.vendas.length, 0);
  assert.equal(mesclado.produtos[0].estoque, 100);
  // os dois aparelhos limparam: devolução não dobra
  const limpo2 = L.limparVendas(base, '2026-12-20T21:21:00Z').estado;
  const mesclado2 = L.mesclarEstados({ ...limpo.estado, atualizadoEm: '2026-12-20T21:20:00Z' }, { ...limpo2, atualizadoEm: '2026-12-20T21:21:00Z' });
  assert.equal(mesclado2.produtos[0].estoque, 100);
  // venda nova depois da limpeza aparece
  const comNova = { ...limpo.estado, vendas: [{ id: 'v3', origem: 'balcao', total: 550, fechadaEm: '2026-12-20T21:30:00Z', updatedAt: '2026-12-20T21:30:00Z', itens: [], pagamentos: [{ metodo: 'pix', valor: 550 }] }], atualizadoEm: '2026-12-20T21:30:00Z' };
  const mesclado3 = L.mesclarEstados(comNova, base);
  assert.deepEqual(mesclado3.vendas.map(v => v.id), ['v3']);
});

teste('destilados: dose e garrafa na mesma conta, total e baixa fracionada', () => {
  const whisky = {
    id: 'w1', nome: 'Whisky Johnnie Walker 1L', categoria: 'Destilados e vinhos',
    precoUnidade: 9000, precoGarrafa: 9000, precoDose: 1500, dosesPorGarrafa: 20, estoque: 3,
  };
  const itens = [L.criarItem(whisky, 'dose', 2), L.criarItem(whisky, 'garrafa', 1)];
  assert.equal(itens[0].precoUnitario, 1500);
  assert.equal(itens[1].precoUnitario, 9000);
  assert.equal(L.subtotalItens(itens), 12000); // 2 doses + 1 garrafa
  assert.equal(L.detalheLancado(itens), '2 doses + 1 garrafa');
  assert.equal(L.unidadesDoItem(itens[0]), 0.1);
  const depois = L.movimentarEstoque([whisky], itens, -1);
  assert.equal(depois[0].estoque, 1.9); // 3 - 1 garrafa - 2/20
  assert.equal(L.formatarEstoque(depois[0]), '1 garrafa + 18 doses');
  const restaurado = L.movimentarEstoque(depois, itens, +1); // cancelamento devolve igual
  assert.equal(restaurado[0].estoque, 3);
  assert.equal(L.formatarEstoque({ ...whisky, estoque: 0.35 }), '7 doses');
  assert.equal(L.estoqueBaixoProduto({ ...whisky, estoque: 2 }), true);
  assert.equal(L.estoqueBaixoProduto({ ...whisky, estoque: 3 }), false);
  // estoque insuficiente conta a fração: 1 dose não cabe em 0,04 garrafa (20 doses/garrafa)
  const faltas = L.estoqueInsuficiente([{ ...whisky, estoque: 0.04 }], [L.criarItem(whisky, 'dose', 1)]);
  assert.equal(faltas.length, 1);
  assert.equal(faltas[0].precisa, 0.05);
});

teste('migração dose/garrafa: 8 produtos ganham dose sem sobrescrever garrafa editada', () => {
  const antigos = L.CATALOGO_EXEMPLOS.filter(i => i.categoria === 'Destilados e vinhos').map(item => ({
    id: item.chave, chaveExemplo: item.chave, nome: item.nome, categoria: item.categoria,
    precoUnidade: item.precoUnidade, precoCaixa: item.precoCaixa,
    unidadesPorCaixa: item.unidadesPorCaixa, estoque: item.estoque, exemplo: true, foto: item.foto,
  }));
  assert.equal(antigos.length, 8);
  antigos.find(p => p.chaveExemplo === 'whisky').precoUnidade = 12345; // dono já ajustou a garrafa
  const r = L.aplicarDoseGarrafa(antigos);
  assert.equal(r.alterados, 8);
  const porChave = Object.fromEntries(r.produtos.map(p => [p.chaveExemplo, p]));
  assert.deepEqual(
    Object.fromEntries(r.produtos.map(p => [p.chaveExemplo, [p.precoDose, p.dosesPorGarrafa]])),
    { cachaca: [600, 20], vodka: [1200, 20], whisky: [1800, 20], gin: [2000, 15],
      campari: [1500, 20], aperol: [1500, 15], vinho: [1200, 5], espumante: [1500, 5] });
  assert.equal(porChave.whisky.precoGarrafa, 12345); // preço editado mantido
  assert.equal(porChave.cachaca.precoGarrafa, 2500);
  assert.equal(L.aplicarDoseGarrafa(r.produtos).alterados, 0); // idempotente
  // dose já editada pelo dono não volta ao inicial
  const editado = r.produtos.map(p => p.chaveExemplo === 'vodka' ? { ...p, precoDose: 1777 } : p);
  assert.equal(L.aplicarDoseGarrafa(editado).produtos.find(p => p.chaveExemplo === 'vodka').precoDose, 1777);
  // conta aberta antiga em unidade/caixa vira garrafa sem mudar o total
  const estado = {
    produtos: r.produtos, vendas: [],
    mesas: { 1: { nome: 'João', itens: [
      { produtoId: 'whisky', nome: 'Whisky Johnnie Walker 1L', categoria: 'Destilados e vinhos', tipo: 'unidade', quantidade: 1, precoUnitario: 12345, unidadesPorCaixa: 1 },
      { produtoId: 'vinho', nome: 'Vinho Pérgola tinto suave 750ml', categoria: 'Destilados e vinhos', tipo: 'caixa', quantidade: 1, precoUnitario: 32400, unidadesPorCaixa: 12 },
    ] } },
    balcoes: {},
  };
  const convertido = L.migrarItensDoseGarrafa(estado);
  assert.equal(convertido.alterados, 2);
  assert.deepEqual(convertido.estado.mesas[1].itens.map(i => [i.tipo, i.quantidade]),
    [['garrafa', 1], ['garrafa', 12]]);
  assert.equal(L.subtotalItens(convertido.estado.mesas[1].itens), 12345 + 32400);
});

teste('relatório e merge com dose/garrafa: detalhe claro e campo não se perde', () => {
  const venda = {
    id: 'vd', origem: 'mesa', mesa: 2, total: 12000, fechadaEm: '2026-12-20T20:00:00', cancelada: false,
    itens: [
      { produtoId: 'w1', nome: 'Whisky Johnnie Walker 1L', categoria: 'Destilados e vinhos', tipo: 'dose', quantidade: 2, precoUnitario: 1500, dosesPorGarrafa: 20 },
      { produtoId: 'w1', nome: 'Whisky Johnnie Walker 1L', categoria: 'Destilados e vinhos', tipo: 'garrafa', quantidade: 1, precoUnitario: 9000, dosesPorGarrafa: 20 },
    ],
    pagamentos: [{ metodo: 'pix', valor: 12000 }],
  };
  const rel = L.relatorioDia([venda], '2026-12-20');
  assert.equal(rel.maisVendidos[0].doses, 2);
  assert.equal(rel.maisVendidos[0].garrafas, 1);
  assert.equal(rel.maisVendidos[0].detalhe, '2 doses + 1 garrafa');
  assert.equal(rel.maisVendidos[0].unidades, 1.1);
  assert.ok(L.csvRelatorioDia(rel).includes('Whisky Johnnie Walker 1L (2 doses + 1 garrafa);3;1,1;120,00'));
  assert.ok(L.csvRelatorioDia(rel).includes('2x Whisky Johnnie Walker 1L (dose)'));
  // aparelho antigo vence no merge sem campos de dose: completa da outra versão
  const novo = {
    produtos: [{ id: 'w1', nome: 'Whisky', categoria: 'Destilados e vinhos', precoUnidade: 9000, precoGarrafa: 9000, precoDose: 1777, dosesPorGarrafa: 20, estoque: 3, updatedAt: '2026-12-20T10:00:00Z' }],
    mesas: {}, balcoes: {}, vendas: [], apagados: {}, atualizadoEm: '2026-12-20T10:00:00Z',
  };
  const antigo = {
    produtos: [{ id: 'w1', nome: 'Whisky', categoria: 'Destilados e vinhos', precoUnidade: 9000, estoque: 2, updatedAt: '2026-12-20T11:00:00Z' }],
    mesas: {}, balcoes: {}, vendas: [], apagados: {}, atualizadoEm: '2026-12-20T11:00:00Z',
  };
  const mesclado = L.mesclarEstados(novo, antigo);
  assert.equal(mesclado.produtos[0].estoque, 2); // edição mais nova vence
  assert.equal(mesclado.produtos[0].precoDose, 1777); // dose editada não se perde
  assert.equal(mesclado.produtos[0].dosesPorGarrafa, 20);
});


teste('papéis: quem pode o quê (fechar, relatório, produto, usuários)', () => {
  assert.equal(L.pode('admin', 'usuarios'), true);
  assert.equal(L.pode('admin', 'limparVendas'), true);
  assert.equal(L.pode('caixa', 'fechar'), true);
  assert.equal(L.pode('caixa', 'relatorio'), false); // 24/12: Caixa não vê relatório
  assert.equal(L.pode('caixa', 'produtos'), false);
  assert.equal(L.pode('caixa', 'config'), false);
  assert.equal(L.pode('garcom', 'lancar'), true);
  assert.equal(L.pode('garcom', 'fechar'), false);
  assert.equal(L.pode('garcom', 'relatorio'), false);
  assert.equal(L.pode('estoque', 'produtos'), true);
  assert.equal(L.pode('estoque', 'fechar'), false);
  assert.equal(L.pode('consulta', 'relatorio'), true);
  assert.equal(L.pode('consulta', 'lancar'), false);
  assert.deepEqual(L.abasDoPapel('garcom'), ['balcao', 'mesas', 'config']);
  assert.deepEqual(L.abasDoPapel('consulta'), ['caixa', 'config']);
  assert.deepEqual(L.abasDoPapel('estoque'), ['produtos', 'config']);
  assert.equal(L.nomePapel('garcom'), 'Garçom / Atendente');
});

teste('convite e gestão de usuário: validações espelham o banco', () => {
  assert.equal(L.validarNovoConvite({ email: 'maria@email.com', papel: 'caixa' }), '');
  assert.ok(L.validarNovoConvite({ email: 'maria', papel: 'caixa' }));
  assert.ok(L.validarNovoConvite({ email: '', papel: 'dono' }));
  assert.equal(L.validarNovoConvite({ email: '', papel: 'garcom' }), '');
  assert.ok(L.transicaoUsuarioValida({}, 'caixa', 'ativo', true)); // dono não sai de admin
  assert.equal(L.transicaoUsuarioValida({}, 'admin', 'ativo', true), '');
  assert.equal(L.transicaoUsuarioValida({}, 'garcom', 'desativado', false), '');
  assert.ok(L.transicaoUsuarioValida({}, 'garcom', 'sumido', false));
});

teste('caixa do dia: abertura, sangria, suprimento e conferência', () => {
  const vendas = [
    { id: 'v1', origem: 'balcao', total: 5000, fechadaEm: '2026-12-20T10:00:00', cancelada: false,
      itens: [], pagamentos: [{ metodo: 'dinheiro', valor: 5000 }] },
    { id: 'v2', origem: 'mesa', total: 3000, fechadaEm: '2026-12-20T11:00:00', cancelada: false,
      itens: [], pagamentos: [{ metodo: 'pix', valor: 3000 }] },
    { id: 'v3', origem: 'balcao', total: 2000, fechadaEm: '2026-12-20T12:00:00', cancelada: true,
      itens: [], pagamentos: [{ metodo: 'dinheiro', valor: 2000 }] },
  ];
  const caixaDias = { '2026-12-20': {
    abertura: 10000, contado: 13500, fechadoEm: '2026-12-20T23:00:00',
    movimentos: [
      { id: 'm1', tipo: 'sangria', valor: 2000, obs: 'depósito', em: '2026-12-20T15:00:00' },
      { id: 'm2', tipo: 'suprimento', valor: 1000, obs: 'troco', em: '2026-12-20T16:00:00' },
    ],
  } };
  const cx = L.resumoCaixaDia(vendas, caixaDias, '2026-12-20');
  assert.equal(cx.dinheiroVendas, 5000); // cancelada fora, Pix fora
  assert.equal(cx.esperado, 10000 + 5000 + 1000 - 2000);
  assert.equal(cx.diferenca, 13500 - 14000);
  const vazio = L.resumoCaixaDia([], {}, '2026-12-20');
  assert.equal(vazio.esperado, 0);
  assert.equal(vazio.diferenca, null);
});

teste('mais vendidos e merge do caixa do dia entre aparelhos', () => {
  const agora = '2026-12-20T20:00:00';
  const vendas = [
    { id: 'v1', fechadaEm: '2026-12-19T10:00:00', cancelada: false,
      itens: [{ produtoId: 'a', quantidade: 5 }, { produtoId: 'b', quantidade: 2 }] },
    { id: 'v2', fechadaEm: '2026-12-20T10:00:00', cancelada: false,
      itens: [{ produtoId: 'b', quantidade: 4 }] },
    { id: 'v3', fechadaEm: '2026-10-01T10:00:00', cancelada: false,
      itens: [{ produtoId: 'c', quantidade: 99 }] },
  ];
  assert.deepEqual(L.maisVendidosIds(vendas, 12, agora), ['b', 'a']);
  const local = { produtos: [{ id: 'p1', nome: 'X' }], mesas: {}, balcoes: {}, vendas: [],
    caixaDias: { '2026-12-20': { abertura: 1000, movimentos: [], atualizadoEm: '2026-12-20T08:00:00Z' } },
    atualizadoEm: '2026-12-20T08:00:00Z' };
  const remoto = { produtos: [{ id: 'p1', nome: 'X' }], mesas: {}, balcoes: {}, vendas: [],
    caixaDias: { '2026-12-20': { abertura: 2000, movimentos: [], atualizadoEm: '2026-12-20T09:00:00Z' },
                 '2026-12-19': { abertura: 500, movimentos: [], atualizadoEm: '2026-12-19T08:00:00Z' } },
    atualizadoEm: '2026-12-20T09:00:00Z' };
  const mesclado = L.mesclarEstados(local, remoto);
  assert.equal(mesclado.caixaDias['2026-12-20'].abertura, 2000);
  assert.equal(mesclado.caixaDias['2026-12-19'].abertura, 500);
});

teste('pedido de nome sem lista de clientes conhecidos', () => {
  // O dono pediu para tirar as sugestões: enchia a tela e atrapalhava o clique.
  assert.equal(L.sugerirClientes, undefined);
  assert.equal(L.registrarClienteConhecido, undefined);
  assert.equal(L.clientesConhecidosDe, undefined);
});

teste('merge da seção antiga de clientes entre aparelhos sem duplicar (compatibilidade)', () => {
  const base = { produtos: [{ id: 'p1', nome: 'X' }], mesas: {}, balcoes: {}, vendas: [],
    atualizadoEm: '2026-12-20T10:00:00Z' };
  const local = { ...base, clientes: [
    { nome: 'João', compras: 2, ultimaCompraEm: '2026-12-19T10:00:00Z', atualizadoEm: '2026-12-19T10:00:00Z' },
  ] };
  const remoto = { ...base, atualizadoEm: '2026-12-20T11:00:00Z', clientes: [
    { nome: 'JOAO', compras: 3, ultimaCompraEm: '2026-12-20T09:00:00Z', atualizadoEm: '2026-12-20T09:00:00Z' },
    { nome: 'Maria', compras: 1, ultimaCompraEm: '2026-12-20T09:30:00Z', atualizadoEm: '2026-12-20T09:30:00Z' },
  ] };
  const mesclado = L.mesclarEstados(local, remoto);
  assert.equal(mesclado.clientes.length, 2);
  const joao = mesclado.clientes.find(c => L.chaveCliente(c.nome) === 'joao');
  assert.equal(joao.compras, 3);
  assert.equal(joao.ultimaCompraEm, '2026-12-20T09:00:00Z');
});


teste('seção de usuários nunca some: todo estado tem cartão', () => {
  const base = { logado: true, sqlPendente: false, carregando: false, erro: '', acesso: { modo: 'local' } };
  assert.equal(L.estadoSecaoUsuarios({ ...base, logado: false }), 'login');
  assert.equal(L.estadoSecaoUsuarios({ ...base, sqlPendente: true }), 'sql');
  // O defeito relatado: logado, acesso ainda não resolvido -> sumia.
  assert.equal(L.estadoSecaoUsuarios({ ...base, carregando: true }), 'carregando');
  assert.equal(L.estadoSecaoUsuarios(base), 'erro'); // com tentar de novo
  assert.equal(L.estadoSecaoUsuarios({ ...base, erro: 'falhou' }), 'erro');
  assert.equal(L.estadoSecaoUsuarios({ ...base, acesso: { modo: 'sem-empresa' } }), 'ativar');
  assert.equal(L.estadoSecaoUsuarios({ ...base, acesso: { modo: 'legado' } }), 'ativar');
  assert.equal(L.estadoSecaoUsuarios({ ...base, acesso: { modo: 'equipe', papel: 'admin', status: 'ativo' } }), 'admin');
  assert.equal(L.estadoSecaoUsuarios({ ...base, acesso: { modo: 'equipe', papel: 'caixa', status: 'ativo' } }), 'meu-acesso');
  assert.equal(L.estadoSecaoUsuarios({ ...base, acesso: { modo: 'equipe', papel: 'garcom', status: 'pendente' } }), 'pendente');
  assert.equal(L.estadoSecaoUsuarios({ ...base, acesso: { modo: 'equipe', papel: 'garcom', status: 'desativado' } }), 'desativado');
  assert.equal(L.estadoSecaoUsuarios({ ...base, acesso: { modo: 'equipe', papel: 'x', status: '???' } }), 'erro');
  assert.equal(L.estadoSecaoUsuarios({ ...base, acesso: null }), 'erro');
});

teste('interpretarMeuAcesso valida a resposta do banco', () => {
  assert.deepEqual(L.interpretarMeuAcesso({ temEmpresa: false }), { tipo: 'sem-empresa' });
  const equipe = L.interpretarMeuAcesso({ temEmpresa: true, papel: 'admin', status: 'ativo', empresaId: 'e1', empresaNome: 'Império' });
  assert.equal(equipe.tipo, 'equipe');
  assert.equal(equipe.acesso.modo, 'equipe');
  assert.equal(equipe.acesso.papel, 'admin');
  assert.equal(L.interpretarMeuAcesso([{ temEmpresa: false }]).tipo, 'sem-empresa');
});

teste('interpretarMeuAcesso: vazio logado vira sem-empresa (botão Ativar aparece)', () => {
  // Bug 2026-12-21: dono logado, membros/empresas vazios, função antiga
  // (ou auth.uid() nulo no banco) devolvendo null/lista vazia escondia o
  // botão 👑 Ativar equipe atrás de "resposta inesperada".
  for (const vazio of [null, undefined, [], [null], {}, '', 'null', false]) {
    assert.equal(L.interpretarMeuAcesso(vazio, { logado: true }).tipo, 'sem-empresa', JSON.stringify(vazio));
  }
  // Deslogado continua inválido: sem sessão não se mostra ativar.
  assert.equal(L.interpretarMeuAcesso(null, { logado: false }).tipo, 'invalido');
  assert.equal(L.interpretarMeuAcesso([], { logado: false }).tipo, 'invalido');
});

teste('interpretarMeuAcesso aceita formas antigas da função', () => {
  // snake_case + papel legado 'dono' + empresa_nome
  const snake = L.interpretarMeuAcesso({ tem_empresa: true, papel: 'dono', status: 'ativo', empresa_id: 'e1', empresa_nome: 'Império' });
  assert.equal(snake.tipo, 'equipe');
  assert.equal(snake.acesso.papel, 'admin');
  assert.equal(snake.acesso.empresaId, 'e1');
  assert.equal(snake.acesso.empresaNome, 'Império');
  // Linha de membro sem temEmpresa (empresa_id/papel/status)
  const membro = L.interpretarMeuAcesso({ empresa_id: 'e2', user_id: 'u1', papel: 'garçom', status: 'pendente', email: 'a@b.com' });
  assert.equal(membro.tipo, 'equipe');
  assert.equal(membro.acesso.papel, 'garcom');
  assert.equal(membro.acesso.status, 'pendente');
  // JSON em texto e duplamente codificado
  assert.equal(L.interpretarMeuAcesso('{"temEmpresa":false}').tipo, 'sem-empresa');
  assert.equal(L.interpretarMeuAcesso(JSON.stringify(JSON.stringify({ temEmpresa: false }))).tipo, 'sem-empresa');
  const textoEquipe = L.interpretarMeuAcesso('[{"tem_empresa":"true","papel":"Administrador","ativo":true,"empresa_id":"e3"}]');
  assert.equal(textoEquipe.tipo, 'equipe');
  assert.equal(textoEquipe.acesso.papel, 'admin');
  assert.equal(textoEquipe.acesso.status, 'ativo');
  // temEmpresa como texto/número; status booleano e aliases
  assert.equal(L.interpretarMeuAcesso({ tem_empresa: 'false' }).tipo, 'sem-empresa');
  assert.equal(L.interpretarMeuAcesso({ temEmpresa: 0 }).tipo, 'sem-empresa');
  const inativo = L.interpretarMeuAcesso({ temEmpresa: true, papel: 'caixa', ativo: false, empresaId: 'e1' });
  assert.equal(inativo.acesso.status, 'desativado');
  const statusBool = L.interpretarMeuAcesso({ temEmpresa: true, papel: 'estoque', status: true, empresaId: 'e1' });
  assert.equal(statusBool.acesso.status, 'ativo');
  const aguardando = L.interpretarMeuAcesso({ temEmpresa: true, papel: 'atendente', status: 'aguardando', empresaId: 'e1' });
  assert.equal(aguardando.acesso.papel, 'garcom');
  assert.equal(aguardando.acesso.status, 'pendente');
});

teste('interpretarMeuAcesso continua recusando resposta desconhecida, com diagnóstico seguro', () => {
  for (const estranho of [
    'uuid-antigo', 42, true,
    { temEmpresa: 'talvez' },
    { temEmpresa: true, papel: 'superuser', status: 'ativo', empresaId: 'e1' },
    { temEmpresa: true, papel: 'admin', status: '???', empresaId: 'e1' },
    { temEmpresa: true, papel: 'admin', status: 'ativo' }, // sem empresaId
    { papel: 'admin', status: 'ativo' }, // sem empresa nenhuma
    { foo: 'bar' },
  ]) {
    const r = L.interpretarMeuAcesso(estranho, { logado: true });
    assert.equal(r.tipo, 'invalido', JSON.stringify(estranho));
    assert.ok(r.diagnostico, 'diagnóstico presente');
  }
  // Diagnóstico: só campos + papel/status, nunca e-mail/nome/id.
  const r = L.interpretarMeuAcesso({ temEmpresa: true, papel: 'superuser', status: 'ativo', empresaId: 'e-secreto', email: 'dono@exemplo.com', nome: 'Fulano' });
  assert.ok(r.diagnostico.includes('papel=superuser'));
  assert.ok(r.diagnostico.includes('temEmpresa'));
  assert.ok(!r.diagnostico.includes('dono@exemplo.com'));
  assert.ok(!r.diagnostico.includes('Fulano'));
  assert.ok(!r.diagnostico.includes('e-secreto'));
});

teste('erro de RPC vira mensagem em português com próximo passo', () => {
  assert.ok(L.mensagemErroAcesso(new Error('Could not find the function public.bebidas_meu_acesso in the schema cache')).includes('supabase.sql'));
  assert.ok(L.mensagemErroAcesso(new Error('function bebidas_aceitar_convite(text, text) is not unique')).includes('versão antiga'));
  assert.ok(L.mensagemErroAcesso(new Error('permission denied for function bebidas_meu_acesso')).includes('supabase.sql'));
  assert.ok(L.mensagemErroAcesso(new Error('Failed to fetch')).includes('internet'));
  assert.ok(L.mensagemErroAcesso(new Error('qualquer outra coisa')).includes('tentar de novo'));
});


teste('limpar conta apaga só aquela conta, gera log e não mexe em estoque nem vendas', () => {
  const estado = {
    config: { taxaServicoPercentual: 10 },
    produtos: [{ id: 'p1', nome: 'Cerveja lata', estoque: 100 }],
    balcoes: {
      1: { nome: 'João', itens: [L.criarItem(cerveja, 'unidade', 2)] },
      2: { nome: 'Maria', itens: [L.criarItem(agua, 'unidade', 1)] },
    },
    mesas: { 3: { nome: 'Pedro', itens: [L.criarItem(cerveja, 'caixa', 1)] } },
    vendas: [{ id: 'v1', total: 600 }],
    limpezasContas: [],
  };
  const r = L.limparConta(estado, {
    origem: 'balcao', numero: 1, id: 'log1', agoraISO: '2026-12-21T12:00:00.000Z',
    usuarioNome: 'Ana', usuarioEmail: 'ana@exemplo.com', papel: 'garcom',
  });
  assert.equal(r.estado.balcoes[1], undefined);
  assert.ok(r.estado.balcoes[2], 'outra comanda intacta');
  assert.ok(r.estado.mesas[3], 'mesa intacta');
  assert.equal(r.estado.produtos[0].estoque, 100, 'estoque não muda ao limpar');
  assert.equal(r.estado.vendas.length, 1, 'vendas intactas');
  assert.equal(r.log.cliente, 'João');
  assert.equal(r.log.total, 1200);
  assert.equal(r.log.quantidadeItens, 2);
  assert.equal(r.log.itens.length, 1);
  assert.equal(r.log.usuarioNome, 'Ana');
  assert.equal(r.log.usuarioEmail, 'ana@exemplo.com');
  assert.equal(r.log.papel, 'garcom');
  assert.equal(r.log.em, '2026-12-21T12:00:00.000Z');
  assert.equal(r.estado.limpezasContas.length, 1);
  assert.ok(estado.balcoes[1], 'estado original não é mutado (cancelar mantém tudo)');

  const mesa = L.limparConta(r.estado, { origem: 'mesa', numero: 3, id: 'log2' });
  assert.equal(mesa.estado.mesas[3], undefined);
  assert.equal(mesa.log.total, 7920, 'mesa inclui taxa de serviço no total do log');
  assert.equal(mesa.estado.limpezasContas.length, 2);
  assert.equal(mesa.estado.limpezasContas[0].id, 'log2', 'log mais recente primeiro');

  const nada = L.limparConta(mesa.estado, { origem: 'mesa', numero: 99 });
  assert.equal(nada.log, null);
});

teste('papéis: garçom/caixa/admin limpam conta, consulta e estoque não', () => {
  assert.ok(L.pode('admin', 'limparConta'));
  assert.ok(L.pode('caixa', 'limparConta'));
  assert.ok(L.pode('garcom', 'limparConta'));
  assert.ok(!L.pode('consulta', 'limparConta'));
  assert.ok(!L.pode('estoque', 'limparConta'));
});

teste('merge do log de limpezas une sem duplicar', () => {
  const a = [{ id: 'l1', em: '2026-12-21T10:00:00.000Z' }, { id: 'l2', em: '2026-12-21T11:00:00.000Z' }];
  const b = [{ id: 'l2', em: '2026-12-21T11:00:00.000Z' }, { id: 'l3', em: '2026-12-21T09:00:00.000Z' }];
  const unido = L.mesclarLimpezas(a, b);
  assert.deepEqual(unido.map(x => x.id), ['l2', 'l1', 'l3']);
  const base = {
    config: {}, produtos: [{ id: 'p1' }], mesas: {}, balcoes: {}, vendas: [],
    atualizadoEm: '2026-12-21T10:00:00.000Z', limpezasContas: a,
  };
  const outro = { ...base, atualizadoEm: '2026-12-21T11:00:00.000Z', limpezasContas: b };
  assert.deepEqual(L.mesclarEstados(base, outro).limpezasContas.map(x => x.id), ['l2', 'l1', 'l3']);
});


teste('usuário local: cadastrar valida nome, senha, acesso e duplicado', () => {
  const existentes = [{ id: 'u1', nome: 'Rosa', papel: 'garcom', ativo: true }];
  assert.equal(L.validarNovoUsuarioLocal({ nome: 'Maria', senha: '1234', papel: 'garcom' }, existentes), '');
  assert.match(L.validarNovoUsuarioLocal({ nome: '  ', senha: '1234', papel: 'garcom' }, existentes), /nome/);
  assert.match(L.validarNovoUsuarioLocal({ nome: 'Maria', senha: '123', papel: 'garcom' }, existentes), /4 caracteres/);
  assert.equal(L.validarNovoUsuarioLocal({ nome: 'Maria', senha: '1234', papel: 'admin' }, existentes), '',
    'Administrador local também pode ser cadastrado');
  assert.match(L.validarNovoUsuarioLocal({ nome: 'ROSA', senha: '1234', papel: 'caixa' }, existentes), /Já existe/);
  assert.deepEqual(L.PAPEIS_LOCAIS, ['garcom', 'caixa', 'estoque', 'consulta', 'admin']);
});

teste('usuário local: registro guarda só sal+hash, nunca a senha pura', () => {
  const registro = L.registroUsuarioLocal({
    id: 'u1', nome: ' Rosa ', papel: 'garcom', sal: 'sal123', hash: 'hashabc',
    agoraISO: '2026-12-21T08:00:00.000Z',
  });
  assert.equal(registro.nome, 'Rosa');
  assert.equal(registro.ativo, true);
  assert.ok(!('senha' in registro));
  assert.ok(!JSON.stringify(registro).includes('minhasenha'));
});

teste('usuário local: entrar com senha certa, errada e desativado', () => {
  const usuarios = [
    { id: 'u1', nome: 'Rosa', papel: 'garcom', ativo: true, sal: 's1', hash: 'sha256:' + 'a'.repeat(64) },
    { id: 'u2', nome: 'João', papel: 'caixa', ativo: false, sal: 's2', hash: 'b'.repeat(64) },
  ];
  const certa = L.autenticarUsuarioLocal(usuarios, ' rosa ', 'sha256:' + 'a'.repeat(64));
  assert.equal(certa.ok, true);
  assert.equal(certa.usuario.papel, 'garcom');
  assert.deepEqual(L.autenticarUsuarioLocal(usuarios, 'Rosa', 'h-errada').motivo, 'senha');
  assert.deepEqual(L.autenticarUsuarioLocal(usuarios, 'João', 'h-joao').motivo, 'desativado');
  assert.deepEqual(L.autenticarUsuarioLocal(usuarios, 'Ninguém', 'h').motivo, 'nao-encontrado');
});

teste('usuário local: sem cadastro ativo abre direto, com cadastro pede acesso', () => {
  assert.equal(L.precisaTelaAcessoLocal([]), false);
  assert.equal(L.precisaTelaAcessoLocal(undefined), false);
  assert.equal(L.precisaTelaAcessoLocal([{ id: 'u1', nome: 'Rosa', ativo: false }]), false);
  assert.equal(L.precisaTelaAcessoLocal([{ id: 'u1', nome: 'Rosa', ativo: true }]), true);
});

teste('usuário local: permissões por acesso valem para a sessão local', () => {
  assert.ok(L.pode('garcom', 'lancar') && !L.pode('garcom', 'fechar') && !L.pode('garcom', 'relatorio'));
  assert.ok(L.pode('caixa', 'fechar') && L.pode('caixa', 'avulsa') && !L.pode('caixa', 'relatorio') && !L.pode('caixa', 'config'));
  assert.deepEqual(L.abasDoPapel('caixa'), ['balcao', 'avulsa', 'mesas'], 'Caixa sem Relatório nem Config');
  assert.ok(L.pode('estoque', 'produtos') && !L.pode('estoque', 'lancar'));
  assert.ok(L.pode('consulta', 'relatorio') && !L.pode('consulta', 'lancar'));
  for (const papel of L.PAPEIS_LOCAIS.filter(x => x !== 'admin')) {
    assert.ok(!L.pode(papel, 'usuarios'), papel + ' não cadastra usuários');
    assert.ok(!L.pode(papel, 'backup'), papel + ' não mexe em backup');
  }
  // Administrador local tem acesso total, igual ao dono no uso diário.
  for (const acao of ['balcao', 'mesas', 'lancar', 'fechar', 'relatorio', 'produtos', 'config', 'usuarios', 'backup']) {
    assert.ok(L.pode('admin', acao), 'admin local pode ' + acao);
  }
  assert.deepEqual(L.abasDoPapel('admin'), ['balcao', 'avulsa', 'mesas', 'produtos', 'caixa', 'config']);
});

teste('merge de usuários locais une sem duplicar e excluído não volta', () => {
  const rosa = { id: 'u1', nome: 'Rosa', papel: 'garcom', ativo: true, sal: 's', hash: 'h1', atualizadoEm: '2026-12-21T10:00:00.000Z' };
  const rosaNovaSenha = { ...rosa, hash: 'h2', atualizadoEm: '2026-12-21T12:00:00.000Z' };
  const joao = { id: 'u2', nome: 'João', papel: 'caixa', ativo: true, sal: 's', hash: 'h3', atualizadoEm: '2026-12-21T10:00:00.000Z' };
  const unido = L.mesclarUsuariosLocais([rosa], [rosaNovaSenha, joao], {}, 0, 0);
  assert.equal(unido.length, 2);
  assert.equal(unido.find(u => u.id === 'u1').hash, 'h2', 'troca de senha mais nova vence');
  const semJoao = L.mesclarUsuariosLocais([rosa], [joao],
    { u2: '2026-12-21T13:00:00.000Z' }, 0, 0);
  assert.deepEqual(semJoao.map(u => u.id), ['u1'], 'excluído não ressuscita');
  const base = {
    config: {}, produtos: [{ id: 'p1' }], mesas: {}, balcoes: {}, vendas: [],
    atualizadoEm: '2026-12-21T10:00:00.000Z', usuariosLocais: [rosa],
    apagados: { usuariosLocais: { u2: '2026-12-21T13:00:00.000Z' } },
  };
  const outro = { ...base, atualizadoEm: '2026-12-21T11:00:00.000Z', usuariosLocais: [rosaNovaSenha, joao], apagados: {} };
  const mesclado = L.mesclarEstados(base, outro);
  assert.deepEqual(mesclado.usuariosLocais.map(u => u.id), ['u1']);
  assert.equal(mesclado.usuariosLocais[0].hash, 'h2');
  assert.equal(L.estadoVazio({ usuariosLocais: [rosa] }), false);
});


teste('usuário local: hash incompatível pede redefinir, não erro de senha (foto 21/12 Irlan)', () => {
  const semHash = [{ id: 'u1', nome: 'Irlan', papel: 'garcom', ativo: true, sal: '', hash: '' }];
  assert.equal(L.usuarioLocalPrecisaRedefinir(semHash[0]), true);
  assert.equal(L.autenticarUsuarioLocal(semHash, 'Irlan', 'qualquer').motivo, 'redefinir');
  const formatoVelho = [{ id: 'u1', nome: 'Irlan', papel: 'garcom', ativo: true, sal: 's', hash: 'xyz' }];
  assert.equal(L.autenticarUsuarioLocal(formatoVelho, ' irlan ', 'xyz').motivo, 'redefinir');
  // formatos legítimos continuam entrando: sha256 com/sem prefixo e reserva
  for (const hash of ['sha256:' + 'd'.repeat(64), 'd'.repeat(64), 'reserva-' + 'e'.repeat(16)]) {
    const u = [{ id: 'u1', nome: 'Irlan', papel: 'garcom', ativo: true, sal: 's', hash }];
    assert.equal(L.hashUsuarioLocalValido(u[0]), true, hash);
    assert.equal(L.autenticarUsuarioLocal(u, 'IRLAN', hash).ok, true, 'caixa/espaço não importam');
  }
});

teste('merge de usuários: mesmo nome em dois aparelhos vira um, senha nova vence', () => {
  const antigo = { id: 'uA', nome: 'Irlan', papel: 'garcom', ativo: true, sal: 's1', hash: 'sha256:' + '1'.repeat(64), atualizadoEm: '2026-12-21T09:00:00.000Z' };
  const novo = { id: 'uB', nome: ' irlan ', papel: 'caixa', ativo: true, sal: 's2', hash: 'sha256:' + '2'.repeat(64), atualizadoEm: '2026-12-21T11:00:00.000Z' };
  const unido = L.mesclarUsuariosLocais([antigo], [novo], {}, 0, 0);
  assert.equal(unido.length, 1, 'não duplica o mesmo nome');
  assert.equal(unido[0].id, 'uB');
  assert.equal(unido[0].hash, novo.hash, 'senha mais nova é a que vale');
  // espelho velho com mesma edição não vence hash válido
  const quebrado = { ...antigo, hash: '', sal: '' };
  const empate = L.mesclarUsuariosLocais([antigo], [quebrado], {}, 0, 0);
  assert.equal(empate[0].hash, antigo.hash);
});

teste('assinatura de usuários confirma sincronização e muda com a senha', () => {
  const rosa = { id: 'u1', nome: 'Rosa', papel: 'garcom', ativo: true, sal: 's', hash: 'sha256:' + 'a'.repeat(64), atualizadoEm: '2026-12-21T10:00:00.000Z' };
  const joao = { id: 'u2', nome: 'João', papel: 'caixa', ativo: true, sal: 's', hash: 'sha256:' + 'b'.repeat(64), atualizadoEm: '2026-12-21T10:00:00.000Z' };
  assert.equal(L.assinaturaUsuariosLocais([rosa, joao], {}),
    L.assinaturaUsuariosLocais([joao, rosa], {}), 'ordem da lista não importa');
  assert.notEqual(L.assinaturaUsuariosLocais([rosa], {}),
    L.assinaturaUsuariosLocais([{ ...rosa, hash: 'sha256:' + 'f'.repeat(64) }], {}),
    'troca de senha muda a assinatura');
  assert.notEqual(L.assinaturaUsuariosLocais([rosa], {}),
    L.assinaturaUsuariosLocais([rosa], { u9: '2026-12-21T12:00:00.000Z' }),
    'exclusão muda a assinatura');
  assert.notEqual(L.assinaturaUsuariosLocais([rosa], {}),
    L.assinaturaUsuariosLocais([{ ...rosa, ativo: false }], {}),
    'desativação muda a assinatura');
});

teste('logoff: usuário local volta à tela de acesso sem encerrar o e-mail do dono', () => {
  const usuarios = [{ id: 'u1', nome: 'Rosa', ativo: true }];
  const plano = L.planoLogoff({ sessaoLocal: { id: 'u1', nome: 'Rosa' }, logadoEmail: true, usuariosLocais: usuarios });
  assert.deepEqual(plano, { tipo: 'local', encerraEmail: false, voltaTelaAcesso: true });
});

teste('logoff: administrador com equipe NÃO encerra a sessão que sincroniza', () => {
  // Regressão 24/12/2026: encerrar o e-mail no logoff do dono deixava
  // a equipe (nome+senha) sem sincronizar produtos, vendas e contas.
  const usuarios = [{ id: 'u1', nome: 'Rosa', ativo: true }];
  const comEquipe = L.planoLogoff({ sessaoLocal: null, logadoEmail: true, usuariosLocais: usuarios });
  assert.deepEqual(comEquipe, { tipo: 'email', encerraEmail: false, voltaTelaAcesso: true });
  const semEquipe = L.planoLogoff({ sessaoLocal: null, logadoEmail: true, usuariosLocais: [] });
  assert.deepEqual(semEquipe, { tipo: 'email', encerraEmail: true, voltaTelaAcesso: false },
    'sem usuários locais não tranca o dono fora');
  const semSessao = L.planoLogoff({ sessaoLocal: null, logadoEmail: false, usuariosLocais: [] });
  assert.deepEqual(semSessao, { tipo: 'sem-sessao', encerraEmail: false, voltaTelaAcesso: false });
});

teste('logoff não apaga conta aberta nem mistura quem fez', () => {
  const estado = {
    balcoes: { 1: { nome: 'Cliente A', itens: [{ produtoId: 'p1', nome: 'Cerveja', quantidade: 2, preco: 6, tipo: 'unidade' }] } },
    mesas: { 2: { nome: 'Cliente B', itens: [{ produtoId: 'p1', nome: 'Cerveja', quantidade: 1, preco: 6, tipo: 'unidade' }] } },
    vendas: [], limpezasContas: [],
  };
  // Logoff só troca a sessão: o estado (contas abertas) fica intacto.
  const plano = L.planoLogoff({ sessaoLocal: { id: 'u1', nome: 'Rosa' }, logadoEmail: true,
    usuariosLocais: [{ id: 'u1', nome: 'Rosa', ativo: true }] });
  assert.equal(plano.voltaTelaAcesso, true);
  assert.equal(estado.balcoes[1].itens.length, 1);
  assert.equal(estado.mesas[2].itens.length, 1);
  // Quem limpa depois do logoff é registrado com o próprio nome.
  const resultado = L.limparConta(estado, { origem: 'balcao', numero: 1, id: 'log1',
    usuarioNome: 'João', usuarioEmail: '', papel: 'caixa' });
  assert.equal(resultado.log.usuarioNome, 'João');
  assert.equal(resultado.estado.mesas[2].itens.length, 1, 'mesa do outro continua');
});


teste('administrador local: último admin não é desativado, excluído nem rebaixado', () => {
  const usuarios = [
    { id: 'a1', nome: 'Chefe', papel: 'admin', ativo: true },
    { id: 'u1', nome: 'Rosa', papel: 'garcom', ativo: true },
  ];
  for (const acao of ['desativar', 'excluir']) {
    assert.match(L.protecaoUsuarioLocal(usuarios, 'a1', acao, null).erro, /último Administrador/);
  }
  assert.match(L.protecaoUsuarioLocal(usuarios, 'a1', 'papel', null, 'caixa').erro, /último Administrador/);
  assert.equal(L.protecaoUsuarioLocal(usuarios, 'a1', 'papel', null, 'admin').erro, '');
  assert.equal(L.protecaoUsuarioLocal(usuarios, 'u1', 'excluir', null).erro, '');
  const doisAdmins = [...usuarios, { id: 'a2', nome: 'Sócio', papel: 'admin', ativo: true }];
  assert.equal(L.protecaoUsuarioLocal(doisAdmins, 'a1', 'desativar', null).erro, '',
    'com outro admin ativo, pode desativar');
  const adminInativo = [
    { id: 'a1', nome: 'Chefe', papel: 'admin', ativo: true },
    { id: 'a2', nome: 'Sócio', papel: 'admin', ativo: false },
  ];
  assert.match(L.protecaoUsuarioLocal(adminInativo, 'a1', 'excluir', null).erro, /último Administrador/,
    'admin desativado não conta como caminho de volta');
});

teste('administrador local: mexer no próprio usuário pede confirmação forte', () => {
  const usuarios = [
    { id: 'a1', nome: 'Chefe', papel: 'admin', ativo: true },
    { id: 'a2', nome: 'Sócio', papel: 'admin', ativo: true },
    { id: 'u1', nome: 'Rosa', papel: 'garcom', ativo: true },
  ];
  assert.equal(L.protecaoUsuarioLocal(usuarios, 'a1', 'desativar', 'a1').confirmacaoForte, true);
  assert.equal(L.protecaoUsuarioLocal(usuarios, 'a1', 'excluir', 'a1').confirmacaoForte, true);
  assert.equal(L.protecaoUsuarioLocal(usuarios, 'a1', 'papel', 'a1', 'caixa').confirmacaoForte, true);
  assert.equal(L.protecaoUsuarioLocal(usuarios, 'u1', 'excluir', 'a1').confirmacaoForte, false);
});

teste('trocar senha: valida atual, nova, confirmação e diferença', () => {
  assert.equal(L.validarTrocaSenha({ senhaAtual: '1234', novaSenha: '5678', confirmacao: '5678' }), '');
  assert.match(L.validarTrocaSenha({ senhaAtual: '', novaSenha: '5678', confirmacao: '5678' }), /atual/);
  assert.match(L.validarTrocaSenha({ senhaAtual: '1234', novaSenha: '123', confirmacao: '123' }), /4 caracteres/);
  assert.match(L.validarTrocaSenha({ senhaAtual: '1234', novaSenha: '5678', confirmacao: '9999' }), /confirmação/);
  assert.match(L.validarTrocaSenha({ senhaAtual: '1234', novaSenha: '1234', confirmacao: '1234' }), /diferente/);
  // Senha atual errada não troca: a conferência pelo hash reprova.
  const usuarios = [{ id: 'a1', nome: 'Chefe', papel: 'admin', ativo: true, sal: 's', hash: 'sha256:' + 'c'.repeat(64) }];
  assert.equal(L.autenticarUsuarioLocal(usuarios, 'Chefe', 'h-errada').ok, false);
  assert.equal(L.autenticarUsuarioLocal(usuarios, 'Chefe', 'sha256:' + 'c'.repeat(64)).ok, true);
});


/* ---- Preços reais de Lauro + estoque zerado (21/12/2026) ---- */
teste('migração zera estoque de tudo e põe preço real, sem apagar nada', () => {
  const estado = {
    config: { nomeEmpresa: 'Império das Bebidas', chavePix: '123' },
    produtos: [
      { id: 'p1', chaveExemplo: 'brahma-lata', nome: 'Brahma lata 350ml', categoria: 'Cervejas', exemplo: true, precoUnidade: 550, precoCaixa: 11400, unidadesPorCaixa: 24, estoque: 240 },
      { id: 'p2', chaveExemplo: 'gin', nome: 'Gin Tanqueray 750ml', categoria: 'Destilados e vinhos', exemplo: true, precoUnidade: 5500, precoCaixa: 0, unidadesPorCaixa: 1, precoDose: 1500, precoGarrafa: 5500, dosesPorGarrafa: 15, estoque: 18 },
      { id: 'p3', nome: 'Produto do dono', categoria: 'Petiscos', precoUnidade: 999, precoCaixa: 0, unidadesPorCaixa: 1, estoque: 33 },
    ],
    vendas: [{ id: 'v1', fechadaEm: '2026-12-20T20:00:00Z', total: 5000, itens: [] }],
    mesas: { 1: { nome: 'João', itens: [{ produtoId: 'p1', quantidade: 2 }] } },
    balcoes: { 2: { nome: 'Maria', itens: [] } },
    usuariosLocais: [{ id: 'u1', nome: 'Rosa', papel: 'garcom', ativo: true }],
    atualizadoEm: '2026-12-21T18:00:00Z',
  };
  const r = L.aplicarPrecosReaisEstoqueZero(estado, '2026-12-21T19:00:00Z');
  assert.equal(r.jaAplicada, false);
  assert.ok(r.estado.produtos.every(p => p.estoque === 0), 'estoque todo zerado');
  const brahma = r.estado.produtos.find(p => p.id === 'p1');
  assert.equal(brahma.precoUnidade, 500); // R$ 5,00
  assert.equal(brahma.precoCaixa, 8800); // caixa c/ 24 R$ 88,00
  const gin = r.estado.produtos.find(p => p.id === 'p2');
  assert.equal(gin.precoGarrafa, 12000);
  assert.equal(gin.precoDose, 2000);
  assert.equal(gin.precoUnidade, 12000); // espelha a garrafa
  const dono = r.estado.produtos.find(p => p.id === 'p3');
  assert.equal(dono.precoUnidade, 999); // produto do dono mantém o preço
  assert.equal(r.estado.vendas.length, 1);
  assert.equal(r.estado.mesas[1].nome, 'João');
  assert.equal(r.estado.balcoes[2].nome, 'Maria');
  assert.equal(r.estado.usuariosLocais.length, 1);
  assert.equal(r.estado.config.chavePix, '123');
  assert.equal(r.estado.precosReaisLauro.versao, 1);
  assert.ok(r.estado.produtos.every(p => p.migracaoPrecosEm === '2026-12-21T19:00:00Z'));
});

teste('migração de preços roda uma vez: estoque novo e preço ajustado ficam', () => {
  const migrado = L.aplicarPrecosReaisEstoqueZero({
    produtos: [{ id: 'p1', chaveExemplo: 'gelo-5kg', nome: 'Gelo 5kg', categoria: 'Gelo e churrasco', exemplo: true, precoUnidade: 1500, precoCaixa: 0, unidadesPorCaixa: 1, estoque: 30 }],
  }, '2026-12-21T19:00:00Z').estado;
  assert.equal(migrado.produtos[0].precoUnidade, 1200);
  migrado.produtos[0].estoque = 40; // dono cadastrou estoque depois
  migrado.produtos[0].precoUnidade = 1400; // e ajustou o preço
  const deNovo = L.aplicarPrecosReaisEstoqueZero(migrado, '2026-12-22T19:00:00Z');
  assert.equal(deNovo.jaAplicada, true);
  assert.equal(deNovo.estado.produtos[0].estoque, 40);
  assert.equal(deNovo.estado.produtos[0].precoUnidade, 1400);
});

teste('merge com aparelho desatualizado não ressuscita estoque nem preço antigo', () => {
  const base = {
    config: {}, vendas: [], mesas: {}, balcoes: {}, clientes: [], limpezasContas: [],
    usuariosLocais: [], caixaDias: {}, apagados: { produtos: {}, mesas: {}, balcoes: {}, vendas: {}, usuariosLocais: {} },
    catalogoVersao: 3,
  };
  const produtoAntigo = { id: 'p1', chaveExemplo: 'skol-lata', nome: 'Skol lata 350ml', categoria: 'Cervejas', exemplo: true, precoUnidade: 550, precoCaixa: 11400, unidadesPorCaixa: 24, estoque: 240, updatedAt: '2026-12-21T20:00:00Z' };
  const migrado = L.aplicarPrecosReaisEstoqueZero(
    { ...base, produtos: [{ ...produtoAntigo, updatedAt: '2026-12-20T10:00:00Z' }], atualizadoEm: '2026-12-21T19:00:00Z' },
    '2026-12-21T19:00:00Z').estado;
  // Aparelho velho editou depois (updatedAt maior) mas sem o marco:
  const desatualizado = { ...base, produtos: [produtoAntigo], atualizadoEm: '2026-12-21T20:00:00Z' };
  const mesclado = L.mesclarEstados(migrado, desatualizado);
  assert.equal(mesclado.produtos[0].estoque, 0);
  assert.equal(mesclado.produtos[0].precoUnidade, 500);
  assert.equal(mesclado.produtos[0].precoCaixa, 8800);
  assert.ok(mesclado.precosReaisLauro);
  // Os dois lados migrados: estoque cadastrado depois é mantido.
  const comEstoque = JSON.parse(JSON.stringify(migrado));
  comEstoque.produtos[0].estoque = 96;
  comEstoque.produtos[0].updatedAt = '2026-12-22T10:00:00Z';
  comEstoque.atualizadoEm = '2026-12-22T10:00:00Z';
  const mesclado2 = L.mesclarEstados(comEstoque, migrado);
  assert.equal(mesclado2.produtos[0].estoque, 96);
});

teste('venda avulsa (levar): só quem fecha conta abre; rótulo no relatório', () => {
  assert.ok(L.pode('caixa', 'avulsa') && L.pode('admin', 'avulsa'));
  assert.ok(!L.pode('garcom', 'avulsa') && !L.pode('estoque', 'avulsa') && !L.pode('consulta', 'avulsa'));
  assert.ok(L.abasDoPapel('caixa').includes('avulsa'));
  assert.ok(!L.abasDoPapel('garcom').includes('avulsa'));
  assert.equal(L.rotuloOrigem({ origem: 'avulsa' }), 'Venda avulsa (levar)');
  assert.equal(L.rotuloOrigem({ origem: 'mesa', mesa: 2 }), 'Mesa 2');
  assert.equal(L.rotuloOrigem({ origem: 'balcao', balcao: 3 }), 'Balcão 3');
});

teste('mesmo produto duas vezes: 2 unidades + 1 caixa, linhas separadas', () => {
  const itens = [L.criarItem(cerveja, 'unidade', 2), L.criarItem(cerveja, 'caixa', 1)];
  assert.equal(itens.length, 2);
  assert.equal(L.calcularConta(itens, {}).total, 2 * 600 + 7200);
  const depois = L.movimentarEstoque([{ ...cerveja }], itens, -1);
  assert.equal(depois[0].estoque, 100 - 2 - 12, 'caixa baixa as 12 unidades do cadastro');
});

teste('sync entre usuários: payload do Caixa não leva config/produto divergente (mesas/balcão sobem)', () => {
  // Regressão 24/12/2026: aparelho da Emily (config padrão sem Pix, produto
  // com id próprio) tinha a gravação inteira recusada pelo banco e mesas/
  // balcão não sincronizavam entre usuários.
  const fresco = estadoBase({
    config: { nomeEmpresa: 'Império', chavePix: 'cnpj' },
    configAtualizadoEm: '2026-12-24T10:00:00Z',
    usuariosLocais: [{ id: 'u2', nome: 'Emily', papel: 'caixa' }],
  });
  const local = estadoBase({
    config: { nomeEmpresa: 'Império', chavePix: '' },
    configAtualizadoEm: '2026-12-24T17:48:00Z',
    produtos: [{ id: 'p1', nome: 'Brahma lata', precoUnidade: 999, estoque: 88, foto: 'x' },
               { id: 'novo', nome: 'Duplicado', precoUnidade: 1, estoque: 0 }],
    balcoes: { 1: { nome: 'Cliente', itens: [{ produtoId: 'p1', quantidade: 1 }] } },
    mesas: { 2: { nome: 'Maria', itens: [{ produtoId: 'p1', quantidade: 2 }] } },
    usuariosLocais: [],
  });
  const payload = L.prepararPayloadSync(local, fresco, 'caixa');
  assert.equal(payload.config.chavePix, 'cnpj', 'config vem da nuvem');
  assert.equal(payload.configAtualizadoEm, fresco.configAtualizadoEm);
  assert.deepEqual(payload.usuariosLocais, fresco.usuariosLocais);
  assert.equal(payload.produtos.length, 1, 'produto duplicado do aparelho não sobe');
  assert.equal(payload.produtos[0].precoUnidade, fresco.produtos[0].precoUnidade, 'cadastro da nuvem');
  assert.equal(payload.produtos[0].estoque, 88, 'só a baixa de estoque sobe');
  assert.equal(payload.balcoes[1].nome, 'Cliente', 'balcão da Emily sobe');
  assert.equal(payload.mesas[2].nome, 'Maria', 'mesa sobe');
  const garcom = L.prepararPayloadSync(local, fresco, 'garcom');
  assert.deepEqual(garcom.produtos, fresco.produtos);
  assert.equal(garcom.mesas[2].nome, 'Maria');
  const admin = L.prepararPayloadSync(local, fresco, 'admin');
  assert.equal(admin.config.chavePix, '', 'admin grava tudo');
});

console.log(`\n${passaram} testes passaram.`);
