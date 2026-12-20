# Distribuidora de Bebidas

Sistema web da distribuidora de bebidas, separado do CRM e do site Suport Max.
Publicado em: https://suportmax.github.io/suportmax/distribuidora-bebidas/

## O que faz

- **🛎️ Balcão (recepção):** venda rápida para levar ou consumir no balcão,
  por unidade ou caixa, com busca, quantidade, desconto e pagamento
  Pix / débito / crédito / dinheiro (com troco) ou misto.
- **🍻 Mesas:** 4 mesas (configurável), abrir com nome opcional, lançar
  bebidas na conta, transferir de mesa, fechar com taxa de serviço
  opcional, desconto, divisão igual por pessoas e pagamentos
  parciais/mistos até zerar o saldo.
- **📦 Produtos:** nome, categoria, preço da unidade, preço da caixa,
  unidades por caixa, estoque, código de barras, ativo/inativo.
  Os produtos "(exemplo)" são só para testar o fluxo — edite ou apague.
- **🧾 Caixa:** resumo do dia, total por forma de pagamento, histórico,
  recibo (impressão 80mm/A4, QR Pix quando há chave configurada,
  copiar resumo para WhatsApp) e cancelamento com restauração de estoque.
- **⚙️ Configurações:** nome da empresa, logo (upload com redução
  automática), telefone/WhatsApp, endereço, chave Pix, quantidade de
  mesas, taxa de serviço e ligar/desligar controle de estoque.

## Modo local e Supabase

O app funciona de imediato em **modo local** (dados no aparelho).
Para sincronizar entre aparelhos, usando o mesmo projeto Supabase do CRM:

1. Abra o Supabase → **SQL Editor → New query**.
2. Cole o conteúdo de `supabase.sql` (também está em ⚙️ Config, com
   botão para copiar/baixar) e clique em **Run**. É uma vez só.
3. No sistema, em **⚙️ Config**, entre com o mesmo e-mail e senha do
   Supabase/CRM. A sincronização usa a tabela `bebidas_state`
   (uma linha por dono, com RLS: cada usuário só acessa a própria).

Sem rodar o SQL, nada quebra: o app avisa e continua em modo local.

## Arquivos

- `index.html` — estrutura da página
- `styles.css` — visual (celular/tablet, botões grandes, sem rolagem lateral)
- `logic.js` — lógica pura (totais, divisão, pagamentos, estoque, Pix EMV/CRC)
- `app.js` — telas e sincronização
- `supabase.sql` — tabela + RLS
- `tests/logic.test.mjs` — testes da lógica (`node tests/logic.test.mjs`)
