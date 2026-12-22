import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(join(root, 'CRM-basico.js'), 'utf8');
const css = readFileSync(join(root, 'CRM-basico.css'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');

function extrair(nome) {
  const match = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
  assert.ok(match, `Esperava a função ${nome}`);
  return match[0];
}
function contexto(extra = {}) {
  const hoje = new Date(); const iso = (d) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  const ctx = {
    esc: (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])),
    brl: (v) => 'R$ ' + (Number(v)||0).toFixed(2).replace('.', ','),
    fmtData: (s) => s ? s.split('-').reverse().join('/') : '—',
    hojeISO: () => iso(hoje),
    diasAte: (s) => { if (!s) return null;
      const a = new Date(iso(hoje)+'T12:00:00'), b = new Date(s+'T12:00:00');
      return Math.round((b-a)/86400000); },
    semAcento: (s) => String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase(),
    soDig: (s) => String(s||'').replace(/\D/g,''),
    rotuloVinculoBoleto: () => '',
    db: { boletos: [], clientes: [] },
    ...extra,
  };
  ctx.globalThis = ctx;
  return ctx;
}
const desloca = (dias) => { const d = new Date(); d.setDate(d.getDate()+dias);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };

test('faturamentos continua admin-only em todos os pontos', () => {
  assert.ok(app.includes("const VIEWS_ADMIN = ['dados','catalogo','faturamentos','estoque','bi']"));
  for (const fn of ['htmlFaturamentos','ligarFaturamentos','formBoleto','formPagarBoleto','cancelarBoleto','excluirBoleto','copiarLinhaBoleto','cobrarBoletoZap','exportarBoletosCSV'])
    assert.ok(extrair(fn).includes('souAdmin()'), `${fn} confere admin`);
});

test('resumo, grupos e filtro usam a mesma fonte (resumoBoletos/grupoBoleto)', () => {
  const ctx = contexto();
  const bols = [
    {id:'1', cliente:'A', valor:100, vencimento:desloca(-3), status:'aberto'},
    {id:'2', cliente:'B', valor:200, vencimento:desloca(0), status:'aberto'},
    {id:'3', cliente:'C', valor:300, vencimento:desloca(5), status:'aberto'},
    {id:'4', cliente:'D', valor:400, vencimento:desloca(40), status:'aberto'},
    {id:'5', cliente:'E', valor:500, vencimento:desloca(-10), status:'pago', dataPagamento:desloca(0)},
    {id:'6', cliente:'F', valor:600, vencimento:desloca(-1), status:'cancelado'},
  ];
  ctx.db.boletos = bols;
  runInNewContext(['listaBoletos','statusBoleto','grupoBoleto','somaBoletos','resumoBoletos'].map(extrair).join('\n')
    + '\nglobalThis.__r = resumoBoletos(); globalThis.__g = ' + JSON.stringify(bols.map(b=>b.id)) + '.map(id=>grupoBoleto(db.boletos.find(b=>b.id===id)));', ctx);
  assert.deepEqual([...ctx.__g], ['vencido','hoje','proximos7','futuros','pago','cancelado']);
  assert.equal(ctx.__r.vencidos.valor, 100); assert.equal(ctx.__r.hoje.qtd, 1);
  assert.equal(ctx.__r.proximos7.valor, 300); assert.equal(ctx.__r.abertos.valor, 1000);
  assert.equal(ctx.__r.pagosMes.valor, 500);
  assert.ok(app.includes('data-bol-filtro'), 'resumo clicável filtra');
});

test('busca sem acento e por dígitos; filtros hoje/7 dias/cliente; ordenação', () => {
  const ctx = contexto();
  ctx.db.boletos = [
    {id:'1', cliente:'Condomínio Alphaville', descricao:'Monitoramento', valor:900, vencimento:desloca(-2), status:'aberto', nossoNumero:'12345678', linhaDigitavel:'00190.00009 01234.567008 91234.567008 1 10000000090000'},
    {id:'2', cliente:'Loja Central', descricao:'CFTV', valor:300, vencimento:desloca(3), status:'aberto', nossoNumero:'999'},
    {id:'3', cliente:'Loja Central', descricao:'Rede', valor:700, vencimento:desloca(0), status:'aberto'},
  ];
  const codigo = ['listaBoletos','statusBoleto','grupoBoleto','ordenarBoletos','listaBoletosFiltrada'].map(extrair).join('\n');
  const rodar = (filtro) => { const c = contexto(); c.db = ctx.db; c.filtroBol = filtro;
    runInNewContext(codigo + '\nglobalThis.__l = listaBoletosFiltrada().map(b=>b.id);', c); return [...c.__l]; };
  const base = {busca:'', status:'todos', mes:'', cliente:'', ordem:'urgencia'};
  assert.deepEqual(rodar({...base, busca:'condominio'}), ['1'], 'sem acento');
  assert.deepEqual(rodar({...base, busca:'12345678'}), ['1'], 'por nosso número');
  assert.deepEqual(rodar({...base, busca:'0019000009'}), ['1'], 'por linha digitável');
  assert.deepEqual(rodar({...base, status:'hoje'}), ['3']);
  assert.deepEqual(rodar({...base, status:'proximos7'}), ['2']);
  assert.deepEqual(rodar({...base, cliente:'loja central'}), ['3','2'], 'cliente + urgência');
  assert.deepEqual(rodar({...base, ordem:'valor-desc'}), ['1','3','2']);
  assert.deepEqual(rodar(base), ['1','3','2'], 'urgência: vencido, hoje, próximos');
});

test('cards mobile e tabela desktop com ações em texto e grupos', () => {
  assert.ok(app.includes('id="cardsBol"') && app.includes('class="tabela-wrap bol-wrap"'));
  const card = extrair('cardBoletoHTML'), acoes = extrair('acoesBoletoHTML');
  for (const t of ['💬 Cobrar','💵 Pago','✏️ Editar','📋 Copiar linha','📨 Régua','⚡ Pix QR','🗑️ Excluir','⋯ Mais ações'])
    assert.ok(acoes.includes(t), `ação com texto: ${t}`);
  for (const act of ['bol-zap','bol-pagar','bol-editar','bol-copiar','bol-regua','bol-modelo','bol-pix','bol-cancelar','bol-excluir'])
    assert.ok(acoes.includes(`data-act="${act}"`), `data-act preservado: ${act}`);
  assert.ok(card.includes('bol-card-valor') && card.includes('seloBoleto(b)'));
  assert.ok(/@media\(max-width:760px\)\{[\s\S]*?\.bol-wrap\{display:none\}[\s\S]*?\.bol-cards\{display:flex/.test(css),
    'mobile: tabela some, cards aparecem');
  assert.ok(css.includes('.bol-card-acoes .bol-acao{min-height:46px'), 'alvo de toque >=46px');
  assert.ok(css.includes('.bol-stat-ativo') && css.includes('body.tema-escuro .bol-grupo-linha'), 'claro/escuro');
});

test('linha digitável: valida DV, formata, extrai valor/vencimento e aceita código de barras', () => {
  const ctx = contexto();
  runInNewContext(['dvMod10Bol','formatarLinhaDigitavel','codigoBarrasParaLinha','analisarLinhaDigitavel'].map(extrair).join('\n')
    + '\nglobalThis.__a = analisarLinhaDigitavel; globalThis.__cb = codigoBarrasParaLinha;', ctx);
  /* Monta uma linha válida: banco 001, vencimento fator do ciclo novo, R$ 350,00 */
  const venc = desloca(10);
  const fator = Math.round((Date.parse(venc+'T00:00:00Z') - Date.UTC(1997,9,7))/86400000) - 9000;
  const campoLivre = '1234567890123456789012345';
  const c1 = '0019' + campoLivre.slice(0,5), c2 = campoLivre.slice(5,15), c3 = campoLivre.slice(15,25);
  const dv = (s) => { let soma=0,p=2; for(let i=s.length-1;i>=0;i--){let v=Number(s[i])*p; if(v>9)v=Math.floor(v/10)+v%10; soma+=v; p=p===2?1:2;} return String((10-soma%10)%10); };
  const linha = c1+dv(c1)+c2+dv(c2)+c3+dv(c3)+'1'+String(fator).padStart(4,'0')+'0000035000';
  const a = ctx.__a(linha);
  assert.equal(a.ok, true); assert.equal(a.valor, 350); assert.equal(a.vencimento, venc);
  assert.ok(a.formatada.includes('.') && a.formatada.includes(' '), 'formatada em grupos');
  const barras = '0019' + '1' + String(fator).padStart(4,'0') + '0000035000' + campoLivre;
  assert.equal(ctx.__a(barras).digitos, linha, 'código de barras 44 vira linha digitável');
  const errada = linha.slice(0,9) + (linha[9]==='0'?'1':'0') + linha.slice(10);
  assert.equal(ctx.__a(errada).ok, false, 'DV errado é detectado');
  assert.equal(ctx.__a('123').ok, false, 'curta demais é detectada');
  assert.equal(ctx.__a('').ok, true, 'vazia é opcional');
});

test('cadastro em blocos, duplicidade, repetir mensal e vínculo preservado', () => {
  const form = extrair('formBoleto');
  for (const t of ['👤 Cliente','💰 Valor e vencimento','🧾 Dados do boleto (Inter)','📝 Observações',
      'bolBuscaCliente','inputmode="decimal"','data-bol-venc','bolRepetir','bolSalvarOutro','bolErro','bolLinhaInfo'])
    assert.ok(form.includes(t), `form tem ${t}`);
  assert.ok(!form.includes("contratoId:d.contratoId||''"), 'editar não apaga vínculo (bug antigo)');
  assert.ok(form.includes('duplicidadeBoleto(dados'), 'avisa duplicidade');
  assert.ok(form.includes('somarMesesISO(dados.vencimento,i)'), 'repetir mensal sem duplicar');
  const ctx = contexto();
  ctx.db.boletos = [{id:'x', cliente:'Loja Central', valor:300, vencimento:'2026-12-20', status:'aberto', nossoNumero:'555'}];
  runInNewContext(extrair('listaBoletos') + '\n' + extrair('duplicidadeBoleto') + extrair('somarMesesISO') + extrair('somarDiasISO')
    + `\nglobalThis.__d1 = duplicidadeBoleto({cliente:'outro', valor:1, vencimento:'2027-01-01', nossoNumero:'555'},'');
       globalThis.__d2 = duplicidadeBoleto({cliente:'LOJA CENTRAL', valor:300, vencimento:'2026-12-20', nossoNumero:''},'');
       globalThis.__d3 = duplicidadeBoleto({cliente:'Loja Central', valor:300, vencimento:'2026-12-20', nossoNumero:'555'},'x');
       globalThis.__m = somarMesesISO('2026-01-31',1);`, ctx);
  assert.ok(ctx.__d1 && ctx.__d2, 'duplicado por nosso número e por cliente+valor+vencimento');
  assert.equal(ctx.__d3, null, 'o próprio boleto não é duplicidade dele mesmo');
  assert.equal(ctx.__m, '2026-02-28', '31/01 + 1 mês cai no último dia de fevereiro');
});

test('cache v105 e importação/conciliação intactas', () => {
  assert.ok(sw.includes('suportmax-crm-v140'));
  for (const fn of ['importarBoletosInter','conciliarExtrato','exportarBoletosCSV','reguaCobrancaZap','mostrarPixBoleto'])
    assert.ok(app.includes(`function ${fn}`), `${fn} continua existindo`);
});

test('arquivamento de pagos: sai da lista, fica em Arquivados, desarquiva, nada apaga', () => {
  const ctx = contexto();
  ctx.db.boletos = [
    {id:'1', cliente:'Pago Antigo', valor:100, vencimento:desloca(-20), status:'pago', dataPagamento:desloca(0), arquivadoEm:'2026-12-17T10:00:00'},
    {id:'2', cliente:'Pago Novo', valor:200, vencimento:desloca(-5), status:'pago', dataPagamento:desloca(0)},
    {id:'3', cliente:'Aberto', valor:300, vencimento:desloca(3), status:'aberto'},
    {id:'4', cliente:'Cancelado Arq', valor:50, vencimento:desloca(-9), status:'cancelado', arquivadoEm:'2026-12-17T10:00:00'},
  ];
  const codigo = ['listaBoletos','boletoArquivado','statusBoleto','grupoBoleto','somaBoletos','resumoBoletos','ordenarBoletos','listaBoletosFiltrada'].map(extrair).join('\n');
  const rodar = (filtro, expr) => { const c = contexto(); c.db = ctx.db; c.filtroBol = filtro;
    runInNewContext(codigo + '\nglobalThis.__l = ' + expr + ';', c); return c.__l; };
  const base = {busca:'', status:'todos', mes:'', cliente:'', ordem:'urgencia', incluirArquivados:false};
  assert.deepEqual([...rodar(base, 'listaBoletosFiltrada().map(b=>b.id)')], ['3','2'], 'arquivados fora da lista principal');
  assert.deepEqual([...rodar({...base, status:'arquivados'}, 'listaBoletosFiltrada().map(b=>b.id)')].sort(), ['1','4'], 'filtro Arquivados');
  assert.deepEqual([...rodar({...base, status:'arquivados', busca:'pago antigo'}, 'listaBoletosFiltrada().map(b=>b.id)')], ['1'], 'busca acha arquivado no filtro');
  assert.deepEqual([...rodar({...base, status:'pago'}, 'listaBoletosFiltrada().map(b=>b.id)')], ['2'], 'pagos sem arquivados');
  const r = rodar(base, 'resumoBoletos()');
  assert.equal(r.pagosMes.valor, 300, 'pagos no mês conta arquivado (dinheiro entrou)');
  assert.equal(r.arquivados.qtd, 2); assert.equal(r.pagosArquivaveis.qtd, 1);
  assert.equal(r.abertos.valor, 300);
  for (const fn of ['arquivarBoleto','desarquivarBoleto','arquivarPagosBoletos'])
    assert.ok(extrair(fn).includes('souAdmin()'), `${fn} admin-only`);
  assert.ok(extrair('arquivarPagosBoletos').includes('confirm('), 'lote pede confirmação com qtd/total');
  assert.ok(extrair('arquivarBoleto').includes("['pago','cancelado']"), 'só pago/cancelado arquiva');
  assert.ok(extrair('desarquivarBoleto').includes('delete b.arquivadoEm'), 'desarquivar volta pra lista');
  const acoes = extrair('acoesBoletoHTML');
  for (const act of ['bol-arquivar','bol-desarquivar']) assert.ok(acoes.includes(`data-act="${act}"`), act);
  assert.ok(app.includes('data-act="bol-arquivar-pagos"') && app.includes('data-act="bol-ver-arquivados"'), 'botões no topo');
  assert.ok(app.includes("'arquivado_em'"), 'CSV leva coluna arquivado_em');
  assert.ok(extrair('formBoleto').includes("if(novo.status==='aberto') delete novo.arquivadoEm"), 'editar p/ aberto desarquiva');
});

test('X dos modais sempre fecha (ligarFecharModal em abrirModal/abrirModal2)', () => {
  assert.ok(extrair('abrirModal').includes('ligarFecharModal(modal, fecharModal)'), 'modal principal liga data-fechar');
  assert.ok(extrair('abrirModal2').includes('ligarFecharModal(modal2'), 'modal2 liga data-fechar');
  /* menuMensagens era o bug relatado: X sem ligação própria, agora coberto pelo global */
  assert.ok(extrair('menuMensagens').includes('data-fechar'), 'mensagens tem X');
  /* comportamento: ligarFecharModal atribui onclick que chama fechar */
  const ctx = contexto();
  let fechou = 0;
  const botoes = [{}, {}];
  const raiz = { querySelectorAll: (sel) => sel === '[data-fechar]' ? botoes : [] };
  ctx.raiz = raiz; ctx.fechar = () => { fechou++; };
  runInNewContext(extrair('ligarFecharModal') + '\nligarFecharModal(raiz, fechar);', ctx);
  botoes.forEach(b => { assert.equal(typeof b.onclick, 'function'); b.onclick(); });
  assert.equal(fechou, 2, 'X e Cancelar fecham');
  /* Esc e tocar fora continuam padrão do app */
  assert.ok(app.includes("if(e.key==='Escape')"), 'Esc fecha');
  assert.ok(app.includes('if(e.target===overlay) fecharModal()'), 'tocar fora fecha');
});

test('Pix do boleto: payload EMV com valor, chave CNPJ, txid e CRC16 válido', () => {
  const ctx = contexto();
  ctx.db.emissor = { chavePix:'64103177000104', nomePix:'', nome:'SUPORT MAX', cidadePix:'', cidade:'Lauro de Freitas' };
  const codigo = ['pixCRC16','pixCampo','pixLimpar','normalizarChavePix','gerarPixCopiaCola','txidPixBoleto','pixCopiaColaBoleto','chavePixFormatada'].map(extrair).join('\n');
  runInNewContext(codigo + `
    globalThis.__bol = {id:'abc123', cliente:'Loja Central', valor:350.5, vencimento:'2026-12-20', status:'aberto', nossoNumero:'12345678'};
    globalThis.__pix = pixCopiaColaBoleto(globalThis.__bol);
    globalThis.__txid = txidPixBoleto(globalThis.__bol);
    globalThis.__chave = chavePixFormatada();
    globalThis.__semNosso = txidPixBoleto({id:'xyz-789', valor:10});`, ctx);
  const pix = ctx.__pix;
  /* parse EMV campo a campo */
  const campos = {}; let i = 0;
  while (i < pix.length) { const id = pix.slice(i,i+2), len = Number(pix.slice(i+2,i+4));
    campos[id] = pix.slice(i+4, i+4+len); i += 4+len; }
  assert.equal(i, pix.length, 'payload EMV bem formado');
  assert.equal(campos['00'], '01');
  assert.ok(campos['26'].includes('br.gov.bcb.pix') && campos['26'].includes('64103177000104'), 'GUI + chave CNPJ');
  assert.equal(campos['53'], '986', 'moeda BRL');
  assert.equal(campos['54'], '350.50', 'valor preenchido');
  assert.equal(campos['58'], 'BR');
  assert.ok(campos['62'].includes('BOL12345678'), 'txid identifica o boleto');
  assert.equal(ctx.__txid, 'BOL12345678');
  assert.ok(/^[A-Za-z0-9]{1,25}$/.test(ctx.__semNosso), 'txid sem nosso número usa o id, alfanumérico <=25');
  /* CRC16-CCITT recalculado de forma independente */
  let crc = 0xFFFF; const corpo = pix.slice(0,-4);
  for (let k=0;k<corpo.length;k++){ crc ^= corpo.charCodeAt(k)<<8;
    for (let j=0;j<8;j++) crc = (crc&0x8000) ? ((crc<<1)^0x1021) : (crc<<1); crc &= 0xFFFF; }
  assert.equal(pix.slice(-4), crc.toString(16).toUpperCase().padStart(4,'0'), 'CRC16 confere');
  assert.ok(pix.endsWith('6304'+pix.slice(-4)), 'campo 63 do CRC');
  assert.equal(ctx.__chave, '64.103.177/0001-04', 'CNPJ formatado para exibição');
});

test('cobrança destaca Pix e linha vira secundária; sem linha funciona igual', () => {
  const ctx = contexto();
  ctx.db.emissor = { chavePix:'64103177000104', nome:'SUPORT MAX', cidade:'Lauro de Freitas' };
  const codigo = ['listaBoletos','statusBoleto','pixCRC16','pixCampo','pixLimpar','normalizarChavePix','gerarPixCopiaCola',
    'txidPixBoleto','pixCopiaColaBoleto','chavePixFormatada','textoCobrancaBoleto'].map(extrair).join('\n');
  runInNewContext(codigo + `
    globalThis.__comLinha = textoCobrancaBoleto({id:'1', cliente:'Loja Central', descricao:'Contrato', valor:300,
      vencimento:'2026-12-20', status:'aberto', nossoNumero:'555', linhaDigitavel:'00190.00009 01234.567008 91234.567008 1 10000000030000'}, 'cobrar');
    globalThis.__semLinha = textoCobrancaBoleto({id:'2', cliente:'Maria Silva', valor:150,
      vencimento:'2026-12-20', status:'aberto'}, 'depois');
    globalThis.__antes = textoCobrancaBoleto({id:'3', cliente:'João', valor:99.9,
      vencimento:'2026-12-20', status:'aberto'}, 'antes');`, ctx);
  const com = ctx.__comLinha;
  assert.ok(com.includes('⚡ Pague pelo Pix (valor já preenchido)'), 'Pix em destaque');
  assert.ok(com.includes('Pix copia-e-cola:\n000201'), 'copia-e-cola no texto');
  assert.ok(com.includes('Chave Pix (CNPJ): 64.103.177/0001-04'));
  assert.ok(com.indexOf('Pix copia-e-cola') < com.indexOf('linha digitável'), 'linha depois do Pix');
  assert.ok(com.includes('Se preferir boleto do Inter, linha digitável:'), 'linha secundária');
  assert.ok(com.includes('me manda o comprovante'), 'baixa manual pelo comprovante');
  const sem = ctx.__semLinha;
  assert.ok(sem.includes('Pix copia-e-cola:\n000201') && !sem.includes('linha digitável'), 'sem linha, cobrança Pix completa');
  assert.ok(ctx.__antes.includes('Pix copia-e-cola'), 'régua antes também leva Pix');
  /* cobrar e régua usam o mesmo construtor */
  assert.ok(extrair('cobrarBoletoZap').includes("textoCobrancaBoleto(b,'cobrar')"));
  const regua = extrair('reguaCobrancaZap');
  for (const e of ['antes','dia','depois']) assert.ok(regua.includes(`textoCobrancaBoleto(b,'${e}')`), 'régua '+e);
  assert.ok(!regua.includes('Linha digitável:\\n'), 'régua não destaca mais a linha');
});

test('modal Pix QR grande, compartilhar/baixar, baixa rápida e admin-only', () => {
  const modal = extrair('mostrarPixBoleto');
  assert.ok(modal.includes('souAdmin()'), 'comum não vê Pix do boleto');
  for (const t of ['pix-qr-img','btnCopiarPixBol','btnQrZapBol','btnCobrarBol','btnBaixaBol','btnBaixarQrBol',
      'navigator.share','canShare','formPagarBoleto(b.id)','cobrarBoletoZap(b.id)','txidPixBoleto(b)','pix-linha-sec'])
    assert.ok(modal.includes(t), 'modal tem '+t);
  assert.ok(css.includes('.pix-qr-img{width:min(260px,78vw)'), 'QR grande e responsivo');
  assert.ok(css.includes('background:#fff'), 'QR legível no tema escuro');
  for (const fn of ['cobrarBoletoZap','reguaCobrancaZap','modelosBoleto','formPagarBoleto'])
    assert.ok(extrair(fn).includes('souAdmin()'), fn+' admin-only');
  const pagar = extrair('formPagarBoleto');
  assert.ok(pagar.includes('value="${hojeISO()}"'), 'baixa com hoje pré-preenchido');
  assert.ok(pagar.includes('name="arquivar" checked'), 'arquivar opcional em um toque');
  assert.ok(pagar.includes('if(d.arquivar) b.arquivadoEm'), 'arquiva ao dar baixa se marcado');
  /* Pix QR virou ação principal; copiar linha continua em Mais ações */
  const acoes = extrair('acoesBoletoHTML');
  assert.ok(acoes.indexOf('bol-pix') < acoes.indexOf('bol-pagar'), 'Pix QR entre as principais');
  assert.ok(acoes.includes('📋 Copiar linha'), 'copiar linha preservado');
});

test('modelos: {pix} do boleto é copia-e-cola, {linha} intacto, sugerido novo sem duplicar', () => {
  const ctx = contexto();
  ctx.db.emissor = { chavePix:'64103177000104', nome:'SUPORT MAX', cidade:'Lauro de Freitas' };
  ctx.MARCA_NOME = 'Suport Max';
  const codigo = ['pixCRC16','pixCampo','pixLimpar','normalizarChavePix','gerarPixCopiaCola','txidPixBoleto','pixCopiaColaBoleto','aplicarVariaveis'].map(extrair).join('\n');
  runInNewContext(codigo + `
    globalThis.__pix = pixCopiaColaBoleto({id:'9', valor:200, nossoNumero:'777'});
    globalThis.__txt = aplicarVariaveis('Pix copia-e-cola: {pix}\\nLinha digitável: {linha}',
      {pix: globalThis.__pix, linha:'00190.00009'});
    globalThis.__semLinha = aplicarVariaveis('Pix copia-e-cola: {pix}\\nSe preferir boleto, linha digitável: {linha}',
      {pix: globalThis.__pix, linha:''});`, ctx);
  assert.ok(ctx.__txt.includes('Pix copia-e-cola: 000201'), '{pix} com código completo');
  assert.ok(ctx.__txt.includes('Linha digitável: 00190.00009'), '{linha} continua funcionando');
  assert.ok(!ctx.__semLinha.includes('linha digitável:'), 'linha vazia some do modelo');
  assert.ok(extrair('modelosBoleto').includes('pix: pixCopiaColaBoleto(b)'), 'contexto do boleto passa copia-e-cola');
  assert.ok(app.includes("nome:'Cobrança Pix do boleto'"), 'modelo sugerido novo');
  assert.ok(app.includes('modelosSugeridosFaltantes'), 'sugeridos só entram se faltarem, sem alterar editado');
});

test('documento de cobrança Pix: QR, CNPJ abaixo, copia-e-cola, valor/vencimento, sem linha funciona', () => {
  const ctx = contexto();
  ctx.db.emissor = { nome:'SUPORT MAX | Tecnologia da Informação', doc:'CNPJ 64.103.177/0001-04',
    telefone:'(71) 98158-9773', email:'suportmaxba@gmail.com', chavePix:'64103177000104', cidade:'Lauro de Freitas' };
  ctx.MARCA_NOME = 'SUPORT MAX | Tecnologia da Informação';
  ctx.LOGO_DATA_URI = 'data:image/jpeg;base64,LOGO';
  ctx.qrDataURL = (t) => 'data:image/png;base64,QR:' + t.slice(0, 6);
  ctx.qrDataURI = () => 'data:image/svg+xml,QR';
  ctx.buscarCli = () => null;
  const codigo = ['pixCRC16','pixCampo','pixLimpar','normalizarChavePix','gerarPixCopiaCola','txidPixBoleto','pixCopiaColaBoleto',
    'textoCabecalho','chavePixFormatada','identificacaoBoleto','semAcento','pagadorBoleto','nomeArquivoCobrancaBoleto','docCobrancaBoletoHTML'].map(extrair).join('\n');
  runInNewContext(codigo + `
    globalThis.__com = docCobrancaBoletoHTML({id:'b1', cliente:'Condomínio Alphaville', descricao:'Monitoramento mensal',
      valor:1234.56, vencimento:'2026-12-20', emissao:'2026-12-01', nossoNumero:'12345678',
      linhaDigitavel:'00190.00009 01234.567008 91234.567008 1 10000000090000', status:'aberto'});
    globalThis.__sem = docCobrancaBoletoHTML({id:'b2', cliente:'Loja Central', descricao:'CFTV',
      valor:350, vencimento:'2026-12-20', emissao:'2026-12-01', status:'aberto'});
    globalThis.__nome = nomeArquivoCobrancaBoleto({cliente:'Condomínio Alphaville Litoral', vencimento:'2026-12-20'});`, ctx);
  const com = ctx.__com;
  assert.ok(com.includes('BOLETO DE COBRANÇA') && com.includes('PAGAMENTO VIA PIX') && com.includes('orc-logo'), 'título boleto Pix e logo inteira');
  for (const t of ['Beneficiário / Cedente','Pagador / Sacado','Vencimento','Valor do documento','Data de emissão','Nº do documento','Espécie','Aceite','Identificação Pix','Referente a','Instruções','corte aqui','Ficha de pagamento via Pix','bol-grade'])
    assert.ok(com.includes(t), 'campo de boleto: '+t);
  assert.ok(com.indexOf('bol-corte') < com.indexOf('Ficha de pagamento via Pix'), 'ficha depois do corte');
  assert.ok(com.indexOf('Ficha de pagamento via Pix') < com.indexOf('cobr-qr'), 'QR na ficha, onde ficaria o código de barras');
  assert.ok((com.match(/Valor do documento/g)||[]).length===2, 'valor repetido na ficha destacável');
  assert.ok(com.includes('Condomínio Alphaville') && com.includes('Monitoramento mensal'), 'cliente e descrição');
  assert.ok(com.includes('R$ 1234,56') && com.includes('20/12/2026'), 'valor em destaque e vencimento');
  assert.ok(com.includes('cobr-qr') && com.includes('data:image/png;base64,QR:000201'), 'QR Pix grande com payload');
  /* CNPJ logo abaixo do QR, para digitar */
  assert.ok(com.indexOf('cobr-qr') < com.indexOf('cobr-cnpj">64.103.177/0001-04'), 'CNPJ escrito abaixo do QR');
  assert.ok(com.includes('Se não conseguir ler o QR Code, digite a chave Pix (CNPJ):'));
  assert.ok(com.includes('cobr-copia') && com.includes('000201') && com.includes('1234.56') && com.includes('BOL12345678'),
    'copia-e-cola completo com valor e txid');
  assert.ok(com.includes('Pix &gt; Ler QR Code ou Pix copia e cola') && com.includes('(71) 98158-9773'), 'instruções e WhatsApp');
  assert.ok(!com.includes('Não é boleto bancário registrado'), 'sem aviso que assusta o cliente');
  assert.ok(com.includes('Documento de cobrança emitido pela Suport Max - Tecnologia da Informação. Em caso de dúvida, fale no WhatsApp (71) 98158-9773.'), 'rodapé neutro de confiança');
  assert.ok(!/código de barras/i.test(com), 'sem código de barras falso');
  assert.ok(com.indexOf('cobr-copia') < com.indexOf('cobr-linha-sec'), 'linha do Inter secundária, depois do Pix');
  const sem = ctx.__sem;
  assert.ok(sem.includes('cobr-qr') && sem.includes('cobr-cnpj">64.103.177/0001-04') && sem.includes('350.00'),
    'sem linha digitável o documento funciona igual');
  assert.ok(!sem.includes('cobr-linha-sec') && !sem.includes('linha digitável'), 'sem bloco de linha');
  assert.equal(ctx.__nome, 'Cobranca-condominio-alphaville-litoral-2026-12-20.pdf', 'nome de arquivo claro');
  assert.ok(css.includes('.orc-doc .cobr-doc .cobr-cnpj{font-size:19px'), 'CNPJ grande para digitar');
  assert.ok(css.includes('word-break:break-all'), 'copia-e-cola quebrável dentro da margem');
});

test('PDF/imprimir da cobrança: botões, jsPDF com QR e CNPJ, comum bloqueado, cache v110', () => {
  const acoes = extrair('acoesBoletoHTML');
  for (const t of ['bol-imprimir','🖨️ Imprimir','bol-pdf-zap','📄 Enviar PDF no WhatsApp','bol-pdf-baixar','⬇ Baixar PDF'])
    assert.ok(acoes.includes(t), 'ação no card/tabela: '+t);
  const modal = extrair('mostrarPixBoleto');
  assert.ok(modal.includes('btnPdfZapBol') && modal.includes('btnImprimirBol'), 'botões também no modal Pix QR');
  assert.ok(modal.includes('enviarPdfBoletoZap(b.id)') && modal.includes('imprimirBoleto(b.id)'));
  for (const fn of ['boletoParaDocumento','imprimirBoleto','baixarPdfBoleto','enviarPdfBoletoZap'])
    assert.ok(extrair(fn).includes('souAdmin()') || extrair(fn).includes('boletoParaDocumento'), fn+' admin-only');
  assert.ok(extrair('boletoParaDocumento').includes('souAdmin()'), 'comum não gera documento');
  assert.ok(extrair('imprimirBoleto').includes('imprimirDoc(docCobrancaBoletoHTML(b))'), 'impressão HTML equivalente');
  const pdf = extrair('gerarPdfBoleto');
  for (const t of ['window.jspdf','const margem = 15','LOGO_DATA_URI','qrDataURL(codigo,7)','addImage(qr',
      'Se não conseguir ler o QR Code,','digite a chave Pix (CNPJ):','textoEm(cnpj','Pix copia e cola:',
      'Documento de cobrança emitido pela Suport Max - Tecnologia da Informação. Em caso de dúvida, fale no WhatsApp (71) 98158-9773.','identificacaoBoleto(b)','txidPixBoleto(b)','BOLETO DE COBRANÇA','PAGAMENTO VIA PIX','Beneficiário / Cedente','Pagador / Sacado','Valor do documento','FICHA DE PAGAMENTO VIA PIX','corte aqui','Espécie','Aceite'])
    assert.ok(pdf.includes(t), 'PDF tem '+t);
  assert.ok(pdf.indexOf('addImage(qr') < pdf.indexOf('textoEm(cnpj'), 'no PDF o CNPJ vai abaixo do QR');
  assert.ok(pdf.indexOf('FICHA DE PAGAMENTO VIA PIX') < pdf.indexOf('addImage(qr'), 'QR dentro da ficha destacável');
  const zap = extrair('enviarPdfBoletoZap');
  assert.ok(zap.includes('navigator.share') && zap.includes('canShare') && zap.includes('baixarBlob(blob,nome)'),
    'compartilha PDF ou baixa e abre conversa');
  assert.ok(zap.includes('me mandar o comprovante que dou baixa'), 'baixa manual pelo comprovante');
  assert.ok(app.includes("btn.dataset.act==='bol-imprimir'") && app.includes("btn.dataset.act==='bol-pdf-zap'"),
    'ações ligadas no dispatch');
  assert.ok(sw.includes('suportmax-crm-v140'), 'cache v110');
});

test('boleto Pix compacto v108: QR menor, ficha em duas colunas, impressão 1 página', () => {
  const pdf = extrair('gerarPdfBoleto');
  assert.ok(pdf.includes('const tamQr = 38'), 'QR do PDF reduzido para 38mm');
  assert.ok(pdf.includes('largColQr') && pdf.includes('xDados'), 'PDF em duas colunas');
  assert.ok(!pdf.includes(',13,'), 'campos do PDF compactados (11mm)');
  const doc = extrair('docCobrancaBoletoHTML');
  assert.ok(doc.includes('cobr-pix-cols') && doc.includes('cobr-pix-qr') && doc.includes('cobr-pix-dados'),
    'HTML em duas colunas');
  assert.ok(doc.indexOf('cobr-qr') < doc.indexOf('cobr-cnpj'), 'CNPJ continua abaixo do QR');
  assert.ok(css.includes('.orc-doc .cobr-doc .cobr-qr{width:36mm}'), 'QR de impressão 36mm');
  assert.ok(css.includes('.orc-doc .bol-doc{break-inside:avoid'), 'documento sem quebra na impressão');
  assert.ok(css.includes('.orc-doc .cobr-doc .cobr-pix-cols{display:flex'), 'colunas no CSS');
});
