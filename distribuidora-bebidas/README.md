# Império das Bebidas — Distribuidora e Depósito de Bebidas

Sistema web da distribuidora, separado do CRM e do site Suport Max.
Visual preto e amarelo da fachada, com emblema da caneca de cerveja.
Publicado em: https://suportmax.github.io/suportmax/distribuidora-bebidas/

## O que faz

- **🛎️ Balcão (recepção):** 4 espaços/comandas de cliente (Balcão 1–4,
  quantidade configurável), cada um com a conta separada igual às mesas:
  seletor no topo mostrando livre/ocupado com total, trocar de cliente sem
  perder o lançado, fechar/pagar só aquela comanda. Venda por unidade ou
  caixa — **destilados e vinhos por dose ou garrafa** (botões + Dose /
  + Garrafa no card e alternância Dose/Garrafa na conta, também nas mesas;
  estoque contado em garrafas, dose baixa a fração) — com busca, filtro
  por categoria, quantidade,
  desconto e pagamento Pix / débito / crédito / dinheiro (com troco) ou misto
  (QR Pix no fechamento quando há chave configurada). Item lançado fica
  **marcado em amarelo no card** (✓ com a quantidade e botões −/+ no próprio
  card, também no lançamento da mesa) e a barra de finalizar fica fixa no
  celular. Ao concluir, só uma confirmação curta — **sem cupom automático**;
  imprimir cupom de **80mm** é opcional pelo botão na confirmação ou no
  detalhe da venda.
- **👤 Nome do cliente:** ao abrir conta no balcão (primeiro item) ou na mesa,
  o sistema pede o nome com sugestões dos clientes conhecidos (quantas
  compras e última compra), sem travar a venda ("Sem nome — continuar").
  O nome fica visível no seletor Balcão 1–4, no card da mesa, na tela de
  lançamento e na barra fixa de fechar, dá para trocar tocando nele e vai
  para a venda, relatório e cupom. A lista de conhecidos sincroniza entre
  aparelhos e usuários, sem duplicar por maiúscula/acento.
- **🍻 Mesas:** 4 mesas (configurável), abrir com nome opcional, lançar
  bebidas na conta, transferir de mesa, fechar com taxa de serviço
  opcional, desconto, divisão igual por pessoas e pagamentos
  parciais/mistos até zerar o saldo.
- **🧹 Limpar conta (balcão e mesa):** botão visível na tela da conta
  apaga todos os itens de uma vez (sem clicar no − item a item) e libera
  o balcão/mesa, perguntando **duas vezes** antes (a primeira mostra
  cliente, itens e total; a segunda reforça que não dá para desfazer).
  Cada limpeza fica registrada num **log** (quem limpou, quando, onde,
  cliente, itens e total) sincronizado entre aparelhos; só o
  Administrador vê o histórico, no Relatório. Estoque não muda ao
  limpar: ele só baixa quando a venda fecha.
- **📦 Produtos:** catálogo inicial com 60 produtos (duplicados limpos) do que uma
  distribuidora em Lauro de Freitas vende — cervejas (lata, long neck,
  garrafa 600ml, litrão, latão), refrigerantes, água e sucos, energéticos,
  destilados e vinhos, gelo e churrasco (carvão, acendedor, sal grosso,
  descartáveis, limão) e petiscos — todos com foto real, **estoque inicial
  zerado** e **preços aproximados de Lauro de Freitas/BA** (pesquisa de
  21/12/2026, fontes em `precos-reais-lauro.md`; a migração roda uma vez e
  fica registrada, sem zerar de novo o estoque cadastrado depois nem
  sobrescrever preço ajustado) para ajustar (unidade/caixa; em destilados e vinhos, preço da dose, preço
  da garrafa e doses por garrafa editáveis). Foto por câmera/galeria do
  celular (reduzida para no máximo 512px) ou URL de imagem; a foto aparece
  grande na grade do Balcão e das Mesas e em miniatura na lista de Produtos.
  Botão **🔄 Sincronizar fotos dos produtos** em Produtos: confere todos e
  põe a foto real do catálogo em quem estiver sem foto ou com foto
  genérica/quebrada (casa por nome, com ou sem acento), preservando a foto
  colocada pelo dono — com opção confirmada de trocar também as dele — e
  mostra o resumo (atualizadas, já certas, preservadas, sem foto).
- **📊 Relatório de vendas por dia:** escolher o dia (hoje/ontem/calendário),
  total vendido, número de vendas, ticket médio, comparação com o dia
  anterior, total por forma de pagamento, balcão × mesas, produtos mais
  vendidos, vendas por hora e lista das vendas do dia com detalhe ao tocar
  (cancelar devolve o estoque e sai dos totais). Exporta CSV e imprime o
  relatório do dia. É a peça principal no lugar do cupom.
- **⚙️ Configurações:** nome da empresa (padrão “Império das Bebidas”),
  logo (padrão: emblema recriado a partir da foto da fachada; trocável por
  upload), telefone/WhatsApp, endereço, chave Pix, quantidade de mesas,
  taxa de serviço, ligar/desligar controle de estoque e backup.

- **👥 Usuários e acessos (Configurações):** o dono cadastra funcionários
  por código de convite e escolhe o acesso de cada um —
  **Administrador** (tudo), **Caixa** (balcão, venda avulsa, mesas e fechar conta;
  sem relatório nem configurações), **Garçom/Atendente** (só lança itens), **Estoque**
  (produtos/estoque) e **Consulta** (só relatório). O funcionário cria a
  própria conta, digita o código, fica aguardando aprovação e só usa
  depois que o administrador aprova. Trocar acesso ou desativar vale na
  hora, na tela e no banco. Todos compartilham os mesmos dados.
- **🔑 Usuários com senha, sem e-mail (Configurações):** o Administrador
  cadastra nome + senha básica + acesso (Garçom/Atendente, Caixa,
  Estoque ou Consulta) da pessoa, sem mandar e-mail nem convite. Ao
  abrir o sistema aparece a tela de acesso: a pessoa toca no nome dela,
  digita a senha e entra com as permissões do acesso; o dono entra pelo
  botão de e-mail, como sempre. A senha nunca é guardada em texto puro
  (só sal + hash SHA-256) e os cadastros sincronizam entre celular e
  computador pelo estado da empresa. Trocar senha, desativar/ativar e
  excluir ficam na mesma seção; botão **Trocar usuário / Sair** volta
  para a tela de acesso sem fechar conta aberta. Sem nenhum usuário
  local cadastrado, o sistema abre direto como antes.
- **💵 Caixa do dia (no Relatório):** abertura/fundo, sangria, suprimento
  e conferência da gaveta (esperado × contado, diferença na hora).
  Atalho **⭐ Mais vendidos** na grade, alerta de estoque baixo no balcão,
  canceladas listadas no relatório e atalhos de teclado no computador
  (1–5 trocam de tela, `/` busca, Esc fecha).

## Usuários e papéis: passo único no banco

Para liberar o cadastro de funcionários, rode `supabase.sql` **uma vez**
no SQL Editor do projeto `distribuidora-bebidas` (o sistema mostra o
passo a passo com botão de copiar em Configurações → Usuários enquanto
isso não for feito; até lá continua funcionando só com a conta do dono).
Depois: dono entra, toca em **Ativar equipe** (vira Administrador sem
perder dados), gera o código de cada funcionário escolhendo o acesso,
o funcionário cria a conta dele, digita o código e o dono aprova.

## Conta e sincronização (celular + computador)

O sistema usa um **projeto Supabase próprio da distribuidora**
(`distribuidora-bebidas`, separado do projeto do CRM), com a tabela
`bebidas_state` já criada e protegida por RLS (cada conta só acessa os
próprios dados). `supabase.sql` fica no repositório só como referência.

1. Em **⚙️ Config**, toque em **Criar conta** com e-mail e senha.
2. Confirme o e-mail que chegar (link de confirmação) e depois toque em
   **Entrar e sincronizar**. Tem botão para reenviar a confirmação.
3. Entre com a **mesma conta** no celular e no computador.

Sem conta ou sem internet, o sistema funciona em **modo local**: tudo salva
na hora no aparelho e entra numa fila de pendências que sincroniza sozinha
ao abrir, voltar para o app, recuperar a internet, a cada 25 segundos e
logo após cada alteração (com Realtime quando disponível). O topo mostra
“Sincronizado” com horário, “Salvando…”, “Sem internet — salvo no aparelho”
ou “Entre para sincronizar”.

Para não perder dados entre aparelhos, a sincronização faz **merge por
entidade**: produtos, mesas e vendas dos dois lados são unidos, a edição
mais nova de cada item vence, exclusões ficam registradas para não
ressuscitar e venda nunca some. Estado vazio da nuvem não apaga o local.
Antes de aplicar dados da nuvem, a versão anterior fica guardada no
aparelho; em Config dá para baixar e restaurar backup em JSON.

## Arquivos

- `index.html` — estrutura da página
- `styles.css` — tema preto/amarelo (celular/tablet, botões grandes, sem rolagem lateral)
- `logic.js` — lógica pura (totais, divisão, pagamentos, estoque, Pix EMV/CRC,
  catálogo de exemplos, migração e merge de sincronização)
- `app.js` — telas, conta e sincronização
- `supabase.sql` — tabela + RLS (referência; já rodado no projeto novo)
- `img/logo.svg` — emblema da Império das Bebidas (recriação fiel do
  emblema circular da fachada: caneca dourada com espuma em círculo
  vermelho/preto; o recorte da foto ficava distorcido em tamanho pequeno)
- `img/fotos.js` — foto real da embalagem de cada um dos 65 produtos
  do catálogo (Brahma lata é Brahma, Heineken long neck é Heineken,
  Coca-Cola 2L é Coca-Cola 2L, saco de carvão, saco de gelo etc.),
  reduzidas e embutidas como dataURL para não depender de link externo
- `tests/logic.test.mjs` — testes da lógica, do catálogo e do merge
  (`node tests/logic.test.mjs`)
- `vendor/supabase.js` — biblioteca oficial @supabase/supabase-js
  2.120.1 (UMD) **embutida no sistema**, sem CDN externo (o CDN já
  falhou no aparelho do dono e impedia entrar/sincronizar). Para
  atualizar: baixar `dist/umd/supabase.js` da versão nova do pacote npm
  e substituir o arquivo, depois gerar a versão.
- `vendor/qrcode.min.js` — qrcode 1.5.3 empacotado (bundle do
  `lib/browser`) também embutido; o caminho antigo do CDN retornava 404.

## Fontes das fotos dos produtos

Fotos de embalagem buscadas em catálogos de fabricantes, distribuidoras,
mercados e lojas brasileiras (entre outros: Delivery Direto, Carrefour,
Tenda Atacado, Arena Atacado, GoodBom, Bartender Store, Cesta Nobre,
Cosmos/Bluesoft, Rappi, Pedra D'Água, Carbrica), conferidas visualmente
uma a uma quanto a marca e formato, recortadas com fundo branco e
reduzidas para no máximo 400px. Produtos genéricos sem marca no nome
(cerveja lata, refrigerante lata/2L, energético, água, suco, cachaça,
whisky, gin, vinho, espumante, gelo, carvão, petiscos) mostram uma
embalagem real típica da categoria. O dono pode trocar qualquer foto
pela câmera/galeria no cadastro do produto; a migração de fotos nunca
sobrescreve foto colocada por ele.

## Aplicativo no cache e atualização automática (PWA)

O sistema é um app instalável (`manifest.webmanifest` + `sw.js`, só dentro
desta pasta — não interfere no CRM nem no site). Depois de abrir uma vez,
fica guardado no cache do aparelho: abre rápido e sem internet, continua
vendendo local e sincroniza quando a internet volta. O service worker
nunca cacheia Supabase/autenticação nem dados de venda.

A cada atualização publicada, o aparelho percebe a versão nova (ao abrir,
ao voltar para o app, ao recuperar internet e a cada 5 minutos), baixa e
recarrega sozinho uma vez, preservando dados, conta aberta e sessão. Se
estiver no meio de um fechamento ou formulário, mostra a faixa
"Nova versão pronta" em vez de recarregar por cima. Em Configurações →
Aplicativo e atualizações dá para ver a versão e verificar na hora.

**Antes de publicar qualquer atualização, rode:**

    node distribuidora-bebidas/tools/gerar-versao.mjs

Isso gera a versão nova a partir do hash dos arquivos (`versao.js` +
`sw.js`). Sem esse passo, o aparelho pode não perceber a atualização.
