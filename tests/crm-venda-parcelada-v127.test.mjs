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
  const linha = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\{[^\\n]*\\}$`, 'm'));
  if (linha) return linha[0];
  const match = app.match(new RegExp(`^(?:async )?function ${nome}\\([^\\n]*\\)\\s*\\{[\\s\\S]*?^\\}`, 'm'));
  assert.ok(match, `Esperava a função ${nome}`);
  return match[0];
}

function montar() {
  let n = 0;
  const os = { id:'os1', numero:'OS-2026-0001', clienteId:'c1', clienteNome:'Empresa Teste',
    status:'aberta', venda:{id:'v1', numero:'PED-1', data:'2026-12-17', valor:2000,
      forma:'Pix', plano:'50-50', qtdParcelas:2} };
  const ctx = { console,
    db:{ clientes:[{id:'c1', nome:'Empresa Teste'}], ordens:[os], boletos:[], lancamentos:[] },
    uid:()=>'uid'+(++n), agoraDT:()=>'2026-12-17T20:00', hojeISO:()=>'2026-12-17',
    auditar:()=>{}, souAdmin:()=>true,
    confirm:()=>true };
  const nomes=['esc','brl','fmtData','hojeISO','somarMesesISO','buscarCli','nomeClienteOrdem',
    'listaOrdens','buscarOrdem','listaLancamentos','listaBoletos','vendaDaOS',
    'parcelasVendaOS','resumoParcelasOS','rotuloPlanoVenda','montarParcelasVenda',
    'criarParcelasVendaOS','aposBaixaParcelaOS','seloBoletoOS','osAguardandoPagamento'];
  runInNewContext([...nomes.map(extrair), `globalThis.__api={${nomes.join(',')}};`].join('\n'), ctx);
  return { api:ctx.__api, db:ctx.db, os };
}

test('cache v127', () => assert.ok(sw.includes('suportmax-crm-v130')));

test('50/50: duas parcelas iguais, entrada hoje e final em 1 mês', () => {
  const { api } = montar();
  const p = api.montarParcelasVenda(2000, '50-50', 2, '2026-12-17');
  assert.equal(JSON.stringify(p.map(x=>x.valor)), '[1000,1000]');
  assert.equal(JSON.stringify(p.map(x=>x.vencimento)), '["2026-12-17","2027-01-17"]');
});

test('3x com centavos: soma fecha e ajuste vai na última', () => {
  const { api } = montar();
  const p = api.montarParcelasVenda(100, 'parcelado', 3, '2026-12-17');
  assert.equal(JSON.stringify(p.map(x=>x.valor)), '[33.33,33.33,33.34]');
  assert.equal(Math.round(p.reduce((s,x)=>s+x.valor,0)*100)/100, 100);
  assert.equal(api.montarParcelasVenda(1200,'parcelado',99,'2026-12-17').length, 12);
});

test('gera parcelas em Faturamentos vinculadas e não duplica', () => {
  const { api, db, os } = montar();
  const parcelas = api.montarParcelasVenda(2000,'50-50',2,'2026-12-17');
  const r1 = api.criarParcelasVendaOS(os, os.venda, parcelas, 'Pix');
  assert.equal(r1.criadas, 2);
  assert.equal(db.boletos.length, 2);
  assert.ok(db.boletos.every(b=>b.osId==='os1' && b.clienteId==='c1' && b.status==='aberto'));
  assert.equal(JSON.stringify(db.boletos.map(b=>b.parcelaNumero).sort()), '[1,2]');
  const r2 = api.criarParcelasVendaOS(os, os.venda, parcelas, 'Pix');
  assert.equal(r2.duplicado, true);
  assert.equal(db.boletos.length, 2, 'converter de novo não duplica parcela');
});

test('baixa manual: receita por parcela, OS aguardando até a última e fecha com confirmação', () => {
  const { api, db, os } = montar();
  api.criarParcelasVendaOS(os, os.venda, api.montarParcelasVenda(2000,'50-50',2,'2026-12-17'), 'Pix');
  os.status='aguardando_pagamento';
  const [p1,p2] = api.parcelasVendaOS(os);
  p1.status='pago'; p1.dataPagamento='2026-12-17';
  let r = api.aposBaixaParcelaOS(p1, ()=>{ throw new Error('não confirma antes da última'); });
  assert.equal(r.restantes, 1); assert.equal(r.saldo, 1000);
  assert.equal(os.status, 'aguardando_pagamento');
  assert.equal(db.lancamentos.length, 1);
  assert.equal(db.lancamentos[0].valor, 1000);
  api.aposBaixaParcelaOS(p1, ()=>true);
  assert.equal(db.lancamentos.length, 1, 'baixa repetida não duplica receita');

  p2.status='pago'; p2.dataPagamento='2027-01-17';
  r = api.aposBaixaParcelaOS(p2, ()=>false);
  assert.equal(r.fechou, false);
  assert.equal(os.status, 'aguardando_pagamento', 'sem confirmar, não fecha sozinho');
  r = api.aposBaixaParcelaOS(p2, ()=>true);
  assert.equal(r.fechou, true);
  assert.equal(os.status, 'concluida');
  assert.equal(db.lancamentos.length, 2);
  assert.equal(api.resumoParcelasOS(os).saldo, 0);
});

test('selo na OS mostra parcelas pagas e saldo (admin)', () => {
  const { api, os } = montar();
  api.criarParcelasVendaOS(os, os.venda, api.montarParcelasVenda(2000,'50-50',2,'2026-12-17'), 'Pix');
  os.status='aguardando_pagamento';
  api.parcelasVendaOS(os)[0].status='pago';
  const html = api.seloBoletoOS(os);
  assert.match(html, /1\/2 parcela\(s\) paga\(s\)/);
  assert.match(html, /aguardando a parcela final/);
  assert.match(html, /saldo R\$/);
});

test('conversão oferece à vista, 50/50 e parcelado 2-12 editável', () => {
  assert.match(app, /value="50-50">50% \+ 50%/);
  assert.match(app, /value="parcelado">Parcelado/);
  assert.match(app, /\[2,3,4,5,6,7,8,9,10,11,12\]/);
  assert.match(app, /parcValor_/);
  assert.match(app, /os\.status = 'aguardando_pagamento'/);
  assert.match(app, /aposBaixaParcelaOS\(b\)/);
  assert.match(css, /\.parcela-venda-linha\{[^}]*minmax\(0,1fr\)/);
});
