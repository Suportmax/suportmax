# Império das Bebidas — Distribuidora e Depósito de Bebidas

Sistema web da distribuidora, separado do CRM e do site Suport Max.
Visual preto e amarelo da fachada, com emblema da caneca de cerveja.
Publicado em: https://suportmax.github.io/suportmax/distribuidora-bebidas/

## O que faz

- **🛎️ Balcão (recepção):** venda rápida para levar ou consumir no balcão,
  por unidade ou caixa, com busca, filtro por categoria, quantidade,
  desconto e pagamento Pix / débito / crédito / dinheiro (com troco) ou misto
  (QR Pix no fechamento quando há chave configurada). Item lançado fica
  **marcado em amarelo no card** (✓ com a quantidade e botões −/+ no próprio
  card, também no lançamento da mesa) e a barra de finalizar fica fixa no
  celular. Ao concluir, só uma confirmação curta — **sem cupom automático**;
  imprimir cupom de **80mm** é opcional pelo botão na confirmação ou no
  detalhe da venda.
- **🍻 Mesas:** 4 mesas (configurável), abrir com nome opcional, lançar
  bebidas na conta, transferir de mesa, fechar com taxa de serviço
  opcional, desconto, divisão igual por pessoas e pagamentos
  parciais/mistos até zerar o saldo.
- **📦 Produtos:** catálogo inicial com 65 produtos do que uma
  distribuidora em Lauro de Freitas vende — cervejas (lata, long neck,
  garrafa 600ml, litrão, latão), refrigerantes, água e sucos, energéticos,
  destilados e vinhos, gelo e churrasco (carvão, acendedor, sal grosso,
  descartáveis, limão) e petiscos — todos com foto real, preço de unidade
  e de caixa/fardo iniciais para ajustar. Foto por câmera/galeria do
  celular (reduzida para no máximo 512px) ou URL de imagem; a foto aparece
  grande na grade do Balcão e das Mesas e em miniatura na lista de Produtos.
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
- `img/fotos.js` — fotos reais dos produtos de exemplo (Wikimedia
  Commons, reduzidas e embutidas como dataURL para não depender de
  link externo; fontes abaixo)
- `tests/logic.test.mjs` — testes da lógica, do catálogo e do merge
  (`node tests/logic.test.mjs`)

## Créditos das fotos de exemplo (Wikimedia Commons)

Originais: `cerveja-lata` “Bavaria pilsener beer can” CC BY-SA 4.0 ·
`cerveja-long-neck` “A33” CC BY-SA 3.0 · `refrigerante-lata`
“Coca-cola 50cl can - Italia” CC BY-SA 3.0 · `refrigerante-2l`
“Coca Light 2L Bottle” CC BY 3.0 · `agua-mineral` “Evian Bottle”
CC BY-SA 4.0 · `energetico` “Red Bull in Israel” (recorte) CC0 ·
`gelo` “Ice cube bag 02” CC BY-SA 4.0.

Novas: `cerveja-garrafa` “Beer bottles 2018 G1” domínio público ·
`cerveja-latas` “Beer cans” CC0 · `refrigerante-latas` “Soda Cans
Pexels Breakingpic 3008” CC0 · `guarana-lata` “Lata de Guaraná
Antarctica” CC BY-SA 4.0 · `fanta` “Fanta Orange Bottle” CC BY-SA 4.0 ·
`sprite` “Sprite bottle Shenzhen China” CC0 · `pepsi` garrafa de Pepsi
CC BY-SA 4.0 · `agua-com-gas` “San Pellegrino bottle for sparkling
water” CC BY-SA 4.0 · `agua-coco` “Coconut water at restaurant in Ko
Samui” CC BY-SA 4.0 · `suco` “Orange juice 1 edit1” domínio público ·
`isotonico` “Gatorade Thirst Quencher” CC BY-SA 3.0 · `cachaca`
“Cachaças BH MG” CC BY-SA 4.0 · `vodka` “Smirnoff Vodka bottle rear”
CC BY-SA 4.0 · `whisky` “Bottle of whisky from the Scotch Malt Whisky
Society” CC BY 2.0 · `gin` “Gin and tonic cocktail with wedge of lime”
CC BY-SA 4.0 · `campari` “Bottle of Campari (United States)”
CC BY-SA 4.0 · `aperol` “Aperol Spritz 2014a” CC BY-SA 4.0 · `vinho`
“Bottle and glass of red wine” CC0 · `espumante` “Champagne flute and
bottle” CC BY 2.0 · `carvao` “Wood charcoal” CC BY-SA 4.0 ·
`sal-grosso` “Kosher Salt” CC BY-SA 3.0 · `descartavel` “Disposable
plastic cup” CC BY-SA 4.0 · `limao` “Lemon - whole and split”
CC BY-SA 4.0 · `amendoim` “Roasted peanuts in a bowl” CC0 · `castanha`
“CASHEW NUTS” CC0 · `torresmo` “Torresmo a pururuca” CC BY-SA 4.0 ·
`pipoca` “Popcorn 1” CC BY-SA 4.0 · `chips` “Chips in a bowl at a
party” CC0 · `azeitona` “Jar of olives” CC BY 2.0 · `palmito` “Heart
of palm” CC BY-SA 3.0 · `queijo-coalho` “Grilled Halloumi” CC BY 3.0
(queijo grelhado, foto de categoria) · `linguica` “Sausages on a Grill”
CC BY-SA 2.0 · `espetinho` espetinhos de carne na brasa CC BY-SA 4.0.
