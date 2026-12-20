/* Lógica pura da Distribuidora de Bebidas — valores monetários em centavos (inteiros). */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BebidasLogic = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const METODOS = [
    { id: 'pix', nome: 'Pix' },
    { id: 'debito', nome: 'Cartão débito' },
    { id: 'credito', nome: 'Cartão crédito' },
    { id: 'dinheiro', nome: 'Dinheiro' },
  ];

  function paraCentavos(valor) {
    if (valor === null || valor === undefined || valor === '') return 0;
    if (typeof valor === 'number') return Math.round(valor * 100);
    const texto = String(valor).trim().replace(/\s/g, '').replace(/^R\$/i, '');
    if (!texto) return 0;
    let normalizado;
    if (texto.includes(',')) normalizado = texto.replace(/\./g, '').replace(',', '.');
    else normalizado = texto;
    const numero = Number(normalizado);
    return Number.isFinite(numero) ? Math.round(numero * 100) : 0;
  }

  function formatarReais(centavos) {
    const valor = (Number(centavos) || 0) / 100;
    return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  function precoItem(produto, tipo) {
    if (!produto) return 0;
    return tipo === 'caixa' ? (produto.precoCaixa || 0) : (produto.precoUnidade || 0);
  }

  function criarItem(produto, tipo, quantidade) {
    const t = tipo === 'caixa' ? 'caixa' : 'unidade';
    return {
      produtoId: produto.id,
      nome: produto.nome,
      categoria: produto.categoria || '',
      tipo: t,
      quantidade: Math.max(1, Math.floor(quantidade || 1)),
      precoUnitario: precoItem(produto, t),
      unidadesPorCaixa: Math.max(1, Math.floor(produto.unidadesPorCaixa || 1)),
    };
  }

  function totalItem(item) {
    return (item.precoUnitario || 0) * (item.quantidade || 0);
  }

  function subtotalItens(itens) {
    return (itens || []).reduce((soma, item) => soma + totalItem(item), 0);
  }

  function unidadesDoItem(item) {
    return item.tipo === 'caixa'
      ? (item.quantidade || 0) * Math.max(1, item.unidadesPorCaixa || 1)
      : (item.quantidade || 0);
  }

  function calcularConta(itens, opcoes) {
    const opts = opcoes || {};
    const subtotal = subtotalItens(itens);
    const taxaPercentual = Math.max(0, Number(opts.taxaServicoPercentual) || 0);
    const taxaServico = Math.round(subtotal * taxaPercentual / 100);
    const desconto = Math.min(Math.max(0, opts.desconto || 0), subtotal + taxaServico);
    const total = subtotal + taxaServico - desconto;
    return { subtotal, taxaServico, desconto, total };
  }

  function dividirIgual(totalCentavos, pessoas) {
    const n = Math.max(1, Math.floor(pessoas || 1));
    const base = Math.floor(totalCentavos / n);
    const resto = totalCentavos - base * n;
    const partes = [];
    for (let i = 0; i < n; i++) partes.push(base + (i < resto ? 1 : 0));
    return partes;
  }

  function totalPagamentos(pagamentos) {
    return (pagamentos || []).reduce((soma, p) => soma + (p.valor || 0), 0);
  }

  function saldoRestante(totalCentavos, pagamentos) {
    return totalCentavos - totalPagamentos(pagamentos);
  }

  function troco(recebidoCentavos, valorDevidoCentavos) {
    return Math.max(0, (recebidoCentavos || 0) - (valorDevidoCentavos || 0));
  }

  /* Aplica baixa (sinal=-1) ou restauração (sinal=+1) de estoque. Retorna novos produtos. */
  function movimentarEstoque(produtos, itens, sinal) {
    const porId = new Map((produtos || []).map(p => [p.id, { ...p }]));
    for (const item of itens || []) {
      const produto = porId.get(item.produtoId);
      if (!produto) continue;
      produto.estoque = (produto.estoque || 0) + sinal * unidadesDoItem(item);
    }
    return (produtos || []).map(p => porId.get(p.id));
  }

  function estoqueInsuficiente(produtos, itens) {
    const necessarias = new Map();
    for (const item of itens || []) {
      necessarias.set(item.produtoId, (necessarias.get(item.produtoId) || 0) + unidadesDoItem(item));
    }
    const faltas = [];
    for (const produto of produtos || []) {
      const precisa = necessarias.get(produto.id) || 0;
      if (precisa > (produto.estoque || 0)) {
        faltas.push({ produtoId: produto.id, nome: produto.nome, estoque: produto.estoque || 0, precisa });
      }
    }
    return faltas;
  }

  function resumoDia(vendas, dataISO) {
    const doDia = (vendas || []).filter(v => !v.cancelada && (!dataISO || (v.fechadaEm || '').slice(0, 10) === dataISO));
    const porMetodo = {};
    for (const m of METODOS) porMetodo[m.id] = 0;
    let total = 0;
    for (const venda of doDia) {
      total += venda.total || 0;
      for (const p of venda.pagamentos || []) {
        if (!(p.metodo in porMetodo)) porMetodo[p.metodo] = 0;
        porMetodo[p.metodo] += p.valor || 0;
      }
    }
    return { quantidade: doDia.length, total, porMetodo, vendas: doDia };
  }

  /* ---- Pix copia-e-cola (EMV/BR Code) com CRC16-CCITT ---- */
  function campoEMV(id, valor) {
    const v = String(valor);
    return id + String(v.length).padStart(2, '0') + v;
  }

  function crc16(texto) {
    let crc = 0xFFFF;
    for (let i = 0; i < texto.length; i++) {
      crc ^= texto.charCodeAt(i) << 8;
      for (let bit = 0; bit < 8; bit++) {
        crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
        crc &= 0xFFFF;
      }
    }
    return crc.toString(16).toUpperCase().padStart(4, '0');
  }

  function limparTextoPix(texto, maximo) {
    return String(texto || '')
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9 ]/g, ' ')
      .replace(/\s+/g, ' ').trim().toUpperCase().slice(0, maximo) || 'DISTRIBUIDORA';
  }

  function payloadPix({ chave, nome, cidade, valorCentavos, txid }) {
    if (!chave) return '';
    const conta = campoEMV('00', 'br.gov.bcb.pix') + campoEMV('01', String(chave).trim());
    const adicional = campoEMV('05', (txid || '***').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***');
    let payload = campoEMV('00', '01')
      + campoEMV('26', conta)
      + campoEMV('52', '0000')
      + campoEMV('53', '986');
    if (valorCentavos > 0) payload += campoEMV('54', (valorCentavos / 100).toFixed(2));
    payload += campoEMV('58', 'BR')
      + campoEMV('59', limparTextoPix(nome, 25))
      + campoEMV('60', limparTextoPix(cidade || 'LAURO DE FREITAS', 15))
      + campoEMV('62', adicional)
      + '6304';
    return payload + crc16(payload);
  }

  /* ---- Fotos dos produtos ---- */
  // Fotos reais (Wikimedia Commons) embutidas em img/fotos.js; a chave 'exemplo:<nome>' resolve para a dataURL.
  const FOTOS_EXEMPLOS = [
    { padrao: /long\s*neck/i, foto: 'exemplo:cerveja-long-neck' },
    { padrao: /cerveja/i, foto: 'exemplo:cerveja-lata' },
    { padrao: /refrigerante.*2\s*l/i, foto: 'exemplo:refrigerante-2l' },
    { padrao: /refrigerante/i, foto: 'exemplo:refrigerante-lata' },
    { padrao: /energ/i, foto: 'exemplo:energetico' },
    { padrao: /[aá]gua/i, foto: 'exemplo:agua-mineral' },
    { padrao: /gelo/i, foto: 'exemplo:gelo' },
  ];

  function fotoDoExemplo(nome) {
    const achado = FOTOS_EXEMPLOS.find(f => f.padrao.test(String(nome || '')));
    return achado ? achado.foto : '';
  }

  /* Aceita foto enviada (dataURL de imagem), URL http(s) colada ou arquivo do sistema (img/...). */
  function fotoValida(foto) {
    if (!foto || typeof foto !== 'string') return false;
    const f = foto.trim();
    return /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(f)
      || /^https?:\/\/[^\s"'<>]+$/i.test(f)
      || /^img\/[\w.-]+$/i.test(f)
      || /^exemplo:[\w-]+$/i.test(f);
  }

  /* Migração: produtos de exemplo ainda sem foto ganham a foto da categoria.
     Não sobrescreve foto colocada pelo dono, não mexe em preço/estoque/nome,
     não ressuscita exemplo apagado (só altera quem já está na lista) e respeita
     quem removeu a foto de propósito (fotoRemovida). Retorna { produtos, alterados }. */
  function aplicarFotosExemplos(produtos) {
    let alterados = 0;
    const novos = (produtos || []).map(p => {
      if (!p || p.foto || p.fotoRemovida) return p;
      const ehExemplo = p.exemplo === true || /\(exemplo\)\s*$/i.test(p.nome || '');
      if (!ehExemplo) return p;
      const foto = fotoDoExemplo(p.nome);
      if (!foto) return p;
      alterados++;
      return { ...p, foto };
    });
    return { produtos: novos, alterados };
  }

  return {
    METODOS, paraCentavos, formatarReais, precoItem, criarItem, totalItem,
    FOTOS_EXEMPLOS, fotoDoExemplo, fotoValida, aplicarFotosExemplos,
    subtotalItens, unidadesDoItem, calcularConta, dividirIgual, totalPagamentos,
    saldoRestante, troco, movimentarEstoque, estoqueInsuficiente, resumoDia,
    crc16, payloadPix,
  };
});
