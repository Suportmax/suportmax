import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const pasta = join(dirname(fileURLToPath(import.meta.url)), '..');
const ler = arquivo => readFileSync(join(pasta, arquivo), 'utf8');
let passaram = 0;
function teste(nome, fn) { fn(); passaram++; console.log('ok -', nome); }

teste('manifest do app Império das Bebidas, escopo só desta pasta', () => {
  const manifest = JSON.parse(ler('manifest.webmanifest'));
  assert.equal(manifest.name, 'Império das Bebidas');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.scope, '/suportmax/distribuidora-bebidas/');
  assert.equal(manifest.start_url, '/suportmax/distribuidora-bebidas/');
  assert.equal(manifest.theme_color, '#000000');
  assert.ok(manifest.icons.length >= 3);
  assert.ok(manifest.icons.some(i => i.src === 'img/icone-caneca.svg'), 'ícone do app é a caneca do logo');
  assert.ok(manifest.icons.filter(i => i.type === 'image/png').every(i => i.src.startsWith('data:image/png;base64,')), 'PNG da caneca embutido');
  assert.ok(manifest.icons.some(i => i.sizes === '192x192'));
  assert.ok(manifest.icons.some(i => i.sizes === '512x512' && i.purpose === 'maskable'));
});

teste('versão do versao.js é a mesma do service worker', () => {
  const versao = ler('versao.js').match(/BEBIDAS_VERSAO = '([^']+)'/)[1];
  const sw = ler('sw.js').match(/const VERSAO_APP = '([^']+)'/)[1];
  assert.notEqual(versao, 'dev');
  assert.equal(sw, versao);
});

teste('service worker guarda o app e nunca cacheia Supabase/dados', () => {
  const sw = ler('sw.js');
  for (const arquivo of ['index.html', 'app.js', 'logic.js', 'styles.css', 'versao.js', 'img/fotos.js', 'img/logo.svg', 'img/icone-caneca.svg', 'vendor/supabase.js', 'vendor/qrcode.min.js']) {
    assert.ok(sw.includes("'" + arquivo + "'"), arquivo + ' no cache do app');
  }
  assert.ok(!sw.includes('supabase.co'), 'sem cache de Supabase/Auth/dados');
  assert.ok(sw.includes('skipWaiting') && sw.includes('clients.claim'));
  assert.ok(sw.includes('ESCOPO'), 'só intercepta dentro da pasta do sistema');
});

teste('página liga manifest, versão e faixa de atualização', () => {
  const html = ler('index.html');
  assert.ok(html.includes('rel="manifest"'));
  assert.ok(html.includes('rel="icon" type="image/svg+xml" sizes="any" href="img/icone-caneca.svg"'), 'favicon é a caneca');
  assert.ok(html.includes('rel="apple-touch-icon" sizes="180x180" href="data:image/png;base64,'), 'ícone do iPhone é a caneca em PNG');
  assert.ok(html.includes('src="versao.js"'));
  assert.ok(html.includes('id="avisoAtualizacao"'));
  assert.ok(html.includes('id="btnAtualizarAgora"'));
});

teste('atualizacao obrigatoria bloqueia a tela ate tocar em Atualizar (pedido 24/12)', () => {
  const app = ler('app.js');
  assert.ok(app.includes("serviceWorker.register('sw.js'"));
  assert.ok(app.includes('updateViaCache'));
  assert.ok(app.includes('bebidasRecarregouAtualizacao'), 'trava anti-loop');
  assert.ok(app.includes('mostrarBloqueioAtualizacao'), 'versao nova mostra bloqueio em tela cheia');
  assert.ok(app.includes("document.getElementById('btnAtualizarAgora').addEventListener('click', aplicarAtualizacao)"),
    'so o toque em Atualizar recarrega');
  assert.ok(!app.includes('mostrarFaixaAtualizacao'), 'sem faixa dispensavel de atualizacao');
  assert.ok(app.includes('updatefound') && app.includes('visibilitychange'),
    'detecta pelo service worker, ao voltar pra aba e periodicamente');
  const css = ler('styles.css');
  assert.ok(css.includes('#avisoAtualizacao') && css.includes('inset: 0') && css.includes('z-index: 990'),
    'bloqueio cobre tudo, acima do login');
  const html = ler('index.html');
  assert.ok(html.includes('Tem uma atualização nova') && html.includes('enquanto não atualizar, o sistema fica bloqueado') === false || html.includes('Enquanto não atualizar, o sistema fica bloqueado'),
    'texto simples do bloqueio');
  assert.ok(!html.includes('id="btnFecharAtualizacao"') && !html.includes('Ignorar'),
    'sem fechar nem ignorar a atualizacao');
  assert.ok(app.includes('verificarAtualizacaoAgora'));
  assert.ok(app.includes('VERSAO_SISTEMA'));
});


teste('bibliotecas embutidas no sistema, sem CDN externo', () => {
  const html = ler('index.html');
  assert.ok(html.includes('src="vendor/supabase.js"'));
  assert.ok(html.includes('src="vendor/qrcode.min.js"'));
  assert.ok(!html.includes('cdn.jsdelivr'), 'sem CDN externo na página');
  assert.ok(!ler('sw.js').includes('cdn.jsdelivr'), 'sem CDN externo no service worker');
  assert.ok(ler('vendor/supabase.js').length > 100000, 'supabase-js vendorizado');
  assert.ok(ler('vendor/qrcode.min.js').length > 10000, 'qrcode vendorizado');
});

teste('cadastro de funcionário só com nome e senha, sem convite por e-mail', () => {
  const app = ler('app.js');
  const tela = app.slice(app.indexOf('function htmlUsuariosLocais'));
  assert.ok(!tela.includes('gerarConvite'), 'sem gerar código de convite');
  assert.ok(!tela.includes('conviteCodigo'), 'sem campo de código de convite');
  assert.ok(!tela.includes('novoUsuarioEmail'), 'sem cadastro de funcionário por e-mail');
  assert.ok(tela.includes('Usuários com senha'), 'cadastro com nome e senha continua');
  assert.ok(tela.includes('Trocar senha'), 'botão trocar senha continua');
  assert.ok(!app.includes('Dono: entrar com meu e-mail'), 'sem entrada por e-mail no dia a dia (24/12)');
  assert.ok(!app.includes('Ativar sincronização neste aparelho'), 'sem ativação de sincronização por aparelho (24/12)');
  assert.ok(app.includes("rpc('bebidas_login_usuario'"), 'login usuário+senha direto no banco');
  assert.ok(app.includes('SQL_MIGRACAO_SENHA'), 'migração única do banco preparada');
});

teste('tela de login com logo, cartão central e nada atrás', () => {
  const app = ler('app.js'); const css = ler('styles.css');
  assert.ok(app.includes("c.logo || 'img/logo.svg'"), 'logo sempre visível no login');
  assert.ok(app.includes('gateLogoCaixa') && !app.includes('gateAdminLink'), 'gate sem link de e-mail');
  assert.ok(css.includes('#gateAcesso') && css.includes('z-index: 900'), 'login cobre o sistema todo');
  assert.ok(css.includes('max-width: 390px'), 'cartão central estilo CRM');
});


teste('login não é apagado por renderização de fundo e Entrar sempre responde', () => {
  const app = ler('app.js'); const css = ler('styles.css');
  // Defeito real: sincronização redesenhava a tela de login, apagava
  // usuário/senha digitados e o toque no Entrar não fazia nada.
  assert.ok(app.includes('gateAssinatura'), 'gate só redesenha se algo mudar');
  assert.ok(app.includes("document.getElementById('gateForm').addEventListener('submit'"), 'Entrar e Enter pelo submit do formulário');
  assert.ok(app.includes('id="gateForm"') && app.includes('type="submit"'), 'formulário de login de verdade');
  assert.ok(app.includes('mostrarErroGate'), 'erro aparece na própria tela de login');
  assert.ok(app.includes('conferirSenhaLocal'), 'senha confere nos dois algoritmos de hash');
  assert.ok(css.includes('z-index: 950'), 'toast acima da tela de login');
});

teste('com funcionario cadastrado, login usuario+senha e a unica porta', () => {
  const app = ler('app.js');
  assert.ok(app.includes('let gateArmado = true;'), 'abertura sempre cai na tela de usuário e senha');
  assert.ok(!app.includes('donoEntrarTopo') && !app.includes('Não está sincronizando'),
    'sem botão nem aviso de ativar sincronização no aparelho');
  assert.ok(app.includes('temSincronizacao()'), 'token do login usuário+senha sincroniza sozinho');
  assert.ok(!app.includes('Sessão do dono já ativa neste aparelho: entra direto como admin'),
    'voltar como Administrador pede senha, mesmo com a sessão viva para sincronizar');
  assert.ok(!app.includes('E-mail do dono'), 'nenhum campo de e-mail do dono na tela');
  assert.ok(!app.includes('E-mail de ativação'), 'sem e-mail de ativação em nenhuma tela');
  assert.ok(app.includes('faixaLoginLocal'), 'faixa sem criar conta/entrar por e-mail para funcionario');
});


teste('modal de e-mail aberto nao sobrevive sem login (foto 21/12 06:59)', () => {
  const app = ler('app.js');
  // Defeito real: modal "Dono: entrar com meu e-mail" aberto por cima do
  // sistema aberto, "emily" no campo do dono, sem chegar a tela de login.
  assert.ok(!app.includes('donoLiberado && usuario && !temUsuariosLocais()'),
    'sessao antiga de e-mail nao abre o sistema sem usuario e senha');
  assert.ok(app.includes("document.getElementById('modalFundo').hidden = true;\n  /* Modal de e-mail") ||
    app.includes('Modal de e-mail aberto de antes da atualizacao nao sobrevive'),
    'atualizarGate fecha modal aberto e mostra so o login');
  assert.ok(app.includes('if (precisaGate()) atualizarGate();'),
    'fechar modal no X volta para a tela de login, nao para o sistema');
  assert.ok(!app.includes('gateAdminForm'), 'login sem formulário de e-mail');
  assert.ok(app.includes('mostrarBloqueioAtualizacao'),
    'bloqueio de atualizacao cobre o modal e o login');
});


teste('abrir pelo icone cai no cartao de login no meio da tela', () => {
  const app = ler('app.js'); const css = ler('styles.css');
  assert.ok(app.includes('gatePrimeiraVez'), 'primeira vez cria o Administrador sem travar aparelho novo');
  assert.ok(app.includes("window.addEventListener('pageshow'") && app.includes('evento.persisted'),
    'voltar depois de fechado mostra o login de novo');
  assert.ok(css.includes('#gateAcesso') && css.includes('inset: 0'),
    'login cobre a tela toda, sem sistema aberto atras');
  assert.ok(css.includes('.gateCaixa') && css.includes('margin: 0 auto'),
    'cartao de login centralizado na largura, igual ao CRM');
});

teste('nomes sincronizados visiveis no login do celular (relato 21/12)', () => {
  const app = ler('app.js'); const css = ler('styles.css');
  // Defeito real: nomes sincronizados escondidos/cortados no topo da
  // tela de login no celular. O cartao era centralizado com margin auto
  // dentro de um flex: mais alto que a tela, o topo ficava fora do
  // alcance da rolagem.
  const gate = css.slice(css.indexOf('#gateAcesso {'), css.indexOf('.gateErro'));
  assert.ok(!/margin:\s*auto/.test(gate), 'sem margin auto cortando o topo do cartao');
  assert.ok(gate.includes('overflow-y: auto'), 'cartao rola dentro da tela de login');
  assert.ok(gate.includes('env(safe-area-inset-top)'), 'respiro abaixo do topo do aparelho');
  assert.ok(gate.includes('grid-template-columns: 1fr 1fr'), 'nomes em duas colunas visiveis');
  assert.ok(gate.includes('min-height: 54px'), 'nome grande para tocar');
  const nomes = app.indexOf('class="gateNomes"');
  const campo = app.indexOf('id="gateUsuario"');
  assert.ok(nomes > 0 && campo > nomes, 'nomes logo acima do campo usuario');
});

teste('usuarios com senha espelhados no aparelho e icone sempre pede login (foto 21/12 07:03)', () => {
  const app = ler('app.js');
  // Defeito real: abrir pelo icone caiu em Modo local sem login. O atalho
  // do iPhone tem armazenamento separado do Safari e nao conhecia a emily.
  assert.ok(app.includes("CHAVE_USUARIOS_APARELHO = 'distribuidora-bebidas-usuarios-v1'"),
    'espelho de usuarios em chave propria do aparelho');
  assert.ok(app.includes('aplicarEspelhoUsuarios(dados)') && app.includes('gravarEspelhoUsuarios()'),
    'espelho aplicado ao abrir e gravado ao salvar/sincronizar');
  assert.ok(app.includes('Ninguém logado = tela de usuário e senha, em qualquer aparelho'),
    'aparelho novo sem usuarios conhecidos cai no cartao de login');
  assert.ok(app.includes('Digite seu usuário e sua senha para entrar. Funciona em qualquer aparelho.'),
    'aparelho novo entra só com usuário e senha');
  assert.ok(app.includes('if (precisaGate()) { aviso.hidden = true;'),
    'faixa Modo local/Criar conta nao aparece atras do login');
  assert.ok(app.includes('verificarAtualizacaoAgora(true)'),
    'abrir confere versao nova e bloqueia ate atualizar');
});

teste('usuarios com senha sincronizam com confirmacao, sem falha silenciosa (foto 21/12 Irlan)', () => {
  const app = ler('app.js');
  // Defeito real: usuarios criados davam erro de senha no outro aparelho
  // porque o cadastro nunca confirmou na nuvem e ninguem avisou.
  assert.ok(app.includes('salvarUsuariosEConfirmar'), 'cadastro/troca/desativacao confirmam na nuvem');
  assert.ok(app.includes('assinaturaConferida === assinaturaLocal'),
    'sincronizar relê a nuvem e confere a secao de usuarios');
  assert.ok(app.includes('CHAVE_USUARIOS_CONFIRMADOS'), 'assinatura confirmada guardada no aparelho');
  assert.ok(app.includes('Sincronizando equipe automaticamente'), 'status automatico visivel em Configuracoes');
  assert.ok(!app.includes('Sincronizar usuários agora'), 'sem botão manual de sincronizar usuários');
  assert.ok(app.includes('A equipe sincroniza automaticamente, ninguém precisa fazer nada'), 'sem token, pendencia automatica sem passo manual');
  assert.ok(app.includes('Usuário não encontrado neste aparelho'),
    'login distingue nao sincronizado de senha errada');
  assert.ok(app.includes('Redefinir senha') && app.includes('usuarioLocalPrecisaRedefinir'),
    'hash incompativel tem recuperacao pelo administrador');
  assert.ok(app.includes("'sha256:' +"), 'hash novo com prefixo de formato');
  assert.ok(app.includes("principal.replace(/^sha256:/, '') === guardado"),
    'hash antigo sem prefixo continua entrando');
});

teste('texto dos cards nao sai da caixa (foto 21/12 + Garrafa)', () => {
  const css = ler('styles.css');
  // Defeito real: "+ Garrafa" vazava da caixa do botao no computador.
  // Fonte fixa nao cabia em card estreito (compacto/celular/foto minimo).
  assert.ok(css.includes('.produtoBtn { container-type: inline-size; }'),
    'card e a referencia de largura dos botoes');
  assert.ok(css.includes('font-size: clamp(8.5px, 7cqw, 13px)'),
    'fonte de + Dose/+ Garrafa acompanha a largura do card');
  assert.ok(css.includes('font-size: clamp(9.5px, 7cqw, 14px)'),
    'modo foto tambem reduz em card estreito');
  assert.ok(!/\.doseGarrafaBotoes button \{[^}]*font-size: 12\.5px/.test(css),
    'sem fonte fixa grande nos botoes de dose/garrafa');
  assert.ok(css.includes('.marcadoBarra span { grid-column: 1 / -1;'),
    'detalhe do item marcado ocupa a largura toda, sem espremer');
  assert.ok(css.includes('.produtoBtn .nome, .produtoBtn .precos, .produtoBtn .estoque'),
    'nome, precos e estoque quebram dentro do card');
});


teste('logo oficial completo (caneca + nome) e ícone só da caneca', () => {
  const logo = ler('img/logo.svg');
  const m = logo.match(/viewBox="0 0 (\d+) (\d+)"/);
  assert.ok(m && Number(m[1]) > Number(m[2]), 'logo completo é largo, com o nome embaixo da caneca');
  assert.ok(logo.includes('data:image/jpeg;base64,'), 'logo recortado da foto oficial embutido');
  const icone = ler('img/icone-caneca.svg');
  assert.ok(icone.includes('viewBox="0 0 512 512"'), 'ícone quadrado da caneca');
  const css = ler('styles.css');
  assert.ok(css.includes('.gateLogo { width: min(272px, 82vw)'), 'logo bem visível no login, sem corte circular');
  assert.ok(!css.includes('.gateLogo { height: 92px; width: 92px'), 'sem moldura redonda cortando o nome');
});

teste('preços reais de Lauro e estoque zerado: migração ligada no app', () => {
  const app = ler('app.js');
  assert.ok(app.includes('L.aplicarPrecosReaisEstoqueZero(dados)'), 'migração roda ao abrir');
  assert.ok(app.includes('precosReaisLauro'), 'marco da migração no estado');
  assert.ok(app.includes('estoque: 0,'), 'instalação nova nasce com estoque zerado');
  const logic = ler('logic.js');
  assert.ok(logic.includes('function aplicarPrecosReaisEstoqueZero'), 'migração na lógica');
  const fontes = ler('precos-reais-lauro.md');
  assert.ok(fontes.includes('21/12/2026') && fontes.includes('Lauro de Freitas'),
    'fontes e data da pesquisa registradas');
});

teste('fechamento rapido 1 toque e estoque zerado nao trava a venda (auditoria 22/12)', () => {
  const app = ler('app.js');
  assert.ok(app.includes('data-rapido="debito"') && app.includes('data-rapido="pix"'), 'botoes de fechar rapido');
  assert.ok(!app.includes("confirm('Estoque insuficiente"), 'sem confirm nativo a cada venda com estoque zerado');
  assert.ok(app.includes('A venda fecha normal e o estoque fica negativo'), 'aviso inline no fechamento');
  assert.ok(app.includes('abrirContagemEstoque') && app.includes('data-contagem'), 'contagem de estoque de uma vez');
  const css = ler('styles.css');
  assert.ok(app.includes('Cadastro criado durante o uso (primeira vez'), 'criar funcionario nao tranca o dono na hora');
});


teste('venda avulsa (levar) e unidade+caixa do mesmo produto (24/12)', () => {
  const app = ler('app.js'); const html = ler('index.html');
  assert.ok(app.includes('Venda avulsa (levar)'), 'tela da venda avulsa existe');
  assert.ok(app.includes("origem: 'avulsa'"), 'venda avulsa entra no relatório com origem própria');
  assert.ok(app.includes('data-tipo-add="caixa"') && app.includes('data-tipo-add="unidade"'),
    'card tem + Unidade e + Caixa separados');
  assert.ok(html.includes('data-aba="avulsa">Venda avulsa</button>'), 'aba Venda avulsa no topo, nome inteiro');
  assert.ok(!html.includes('>Avulsa</button>'), 'sem aba só Avulsa');
  assert.ok(app.includes('limparAvulsaBarra') && app.includes('🧹 Limpar venda avulsa'),
    'botão Limpar grande na barra fixa e na conta da venda avulsa');
  assert.ok(app.includes("confirmar('Limpar venda avulsa?'"),
    'limpar pede confirmação e só apaga a venda em andamento');
});

console.log(passaram + '/' + passaram + ' testes do app/cache passaram');

teste('pgcrypto em extensions e importacao de usuarios pelo Administrador (24/12)', () => {
  const app = ler('app.js');
  const mig = ler('migracao-login-usuario-senha.sql');
  const sup = ler('supabase.sql');
  for (const sql of [mig, sup]) {
    assert.ok(sql.includes('bebidas_importar_usuarios_senha'), 'funcao de importar usuarios no SQL');
    const trechoMig = sql.slice(sql.indexOf('-- Império das Bebidas — login só'));
    assert.ok(!trechoMig.includes('set search_path = public as'),
      'nenhuma funcao da migracao so com public: digest() quebra pela API');
    assert.ok((sql.match(/public, extensions/g) || []).length >= 8,
      'search_path public, extensions nas funcoes do login');
  }
  const emb = app.slice(app.indexOf('const SQL_MIGRACAO_SENHA = `') + 28,
    app.indexOf('`;', app.indexOf('const SQL_MIGRACAO_SENHA = `')));
  assert.equal(emb.trim(), mig.trim(), 'SQL embutido identico ao arquivo da migracao');
  const fn = mig.slice(mig.indexOf('bebidas_importar_usuarios_senha(p_usuarios'),
    mig.indexOf('revoke all on function public.bebidas_nome_norm'));
  assert.ok(fn.includes("m.papel <> 'admin'"), 'so Administrador importa');
  assert.ok(!/delete from public\.bebidas_usuarios_senha/i.test(fn),
    'importacao nunca apaga usuario do banco');
  assert.ok(app.includes("rpc('bebidas_importar_usuarios_senha'"),
    'app chama a importacao');
  assert.ok(app.includes('importarUsuariosLocaisParaBanco()') &&
    app.includes('sincronizarEquipeAutomaticamente'),
    'equipe automatica sobe usuarios deste aparelho sem botao');
  assert.ok(app.includes('usuariosImportadosParaBanco'),
    'sincronizar forca envio enquanto usuarios nao estao no banco');
});

teste('bootstrap automatico sem senha de novo, so com banco vazio (25/12)', () => {
  const app = ler('app.js');
  const mig = ler('migracao-login-usuario-senha.sql');
  const sup = ler('supabase.sql');
  for (const sql of [mig, sup]) {
    assert.ok(sql.includes('bebidas_bootstrap_usuarios_senha'), 'funcao bootstrap no SQL');
    assert.ok(sql.includes('pg_advisory_xact_lock'), 'bootstrap com trava de transacao');
    assert.ok(sql.includes('exists (select 1 from public.bebidas_usuarios_senha)'),
      'bootstrap recusa se ja existe usuario');
    assert.ok(sql.includes('Bootstrap já feito'), 'bootstrap fechado depois do primeiro cadastro');
    assert.ok(sql.includes('v_empresas <> 1'), 'bootstrap so com uma unica empresa');
    assert.ok(!sql.includes('p_admin_senha'),
      'bootstrap automatico nao pede senha do admin de novo');
    assert.ok(sql.includes('bebidas_recuperar_sessao_local'),
      'ponte da sessao legada no SQL');
    assert.ok(sql.includes("timestamptz '2027-01-16 03:00:00+00'"),
      'ponte temporaria ate 2027-01-15 America/Bahia');
    assert.ok(sql.includes('bebidas_emitir_token_senha'),
      'bootstrap/ponte devolvem token de sessao');
    assert.ok(sql.includes(
      'grant execute on function public.bebidas_bootstrap_usuarios_senha(jsonb) to anon'),
      'bootstrap chamavel sem sessao antiga');
    assert.ok(sql.includes(
      'revoke all on function public.bebidas_importar_usuarios_senha(jsonb) from public, anon'),
      'importacao normal continua fechada para anon');
  }
  const emb = app.slice(app.indexOf('const SQL_MIGRACAO_SENHA = `') + 28,
    app.indexOf('`;', app.indexOf('const SQL_MIGRACAO_SENHA = `')));
  assert.equal(emb.trim(), mig.trim(), 'SQL embutido identico ao arquivo da migracao');
  assert.ok(app.includes("'bebidas_bootstrap_usuarios_senha'"), 'app chama o bootstrap');
  assert.ok(app.includes('sincronizarEquipeAutomaticamente'),
    'bootstrap automatico ao abrir/entrar/reconectar');
  assert.ok(!app.includes('Confirme a senha do Administrador'),
    'sem prompt de senha do Administrador');
  assert.ok(!app.includes('window.prompt'), 'sem prompt nenhum no envio da equipe');
  assert.ok(app.includes('sessao_nome: cadastroSessao ? cadastroSessao.nome'),
    'bootstrap devolve token de quem ja esta logado no aparelho');
  assert.ok(app.includes("rpc(\n          'bebidas_recuperar_sessao_local'") ||
    app.includes('bebidas_recuperar_sessao_local'),
    'sessao legada de qualquer papel recupera token sozinha');
  for (const sql of [mig, sup]) {
    assert.ok(sql.includes('bebidas_bootstrap_usuarios_senha(p_payload jsonb)'),
      'bootstrap no SQL com assinatura unica (jsonb)');
    assert.ok(sql.includes('drop function if exists public.bebidas_bootstrap_usuarios_senha(jsonb, text, text)'),
      'SQL remove a assinatura antiga de 3 argumentos');
  }
  assert.ok(!app.includes('não achei a sessão antiga do Administrador para enviar'),
    'sem o beco sem saida da sessao antiga');
});

teste('sincronizacao rapida entre aparelhos (24/12)', () => {
  const app = ler('app.js');
  assert.ok(!app.includes('}, 25000)'), 'sem polling fixo de 25s');
  assert.ok(app.includes("sincronizar('periodico');\n  }, 2000);"),
    'regra do Claudio: tela confere e atualiza sozinha a cada 2s');
  assert.ok(app.includes('CHAVE_SESSAO_LOCAL') &&
    app.includes('guardarSessaoLocalPersistida'),
    'sessao persiste no aparelho: recarregar nao pede login de novo');
  assert.ok(app.includes('guardaFoco'),
    'redesenho automatico preserva campo focado/digitado');
  assert.ok(app.includes("sincronizar('alteracao'), 250"),
    'envio 250ms depois de lancar/fechar');
  assert.ok(app.includes("'bebidas-aviso-' + empresaId"),
    'canal de aviso instantaneo por empresa');
  assert.ok(app.includes("event: 'mudou'") && app.includes('avisarOutrosAparelhos()'),
    'quem grava avisa os outros aparelhos na hora');
  assert.ok(app.includes("sincronizar('aviso')"), 'quem recebe o aviso sincroniza');
  assert.ok(app.includes('guardarTokenSenha(data.token, data.usuario.id, data.empresaId)'),
    'token guarda a empresa para assinar o aviso ao reabrir');
  assert.ok(app.includes("tokenSenha && papelAtual() === 'admin'"),
    'confirmacao de usuarios do admin com token, nao trava mesas/balcao do Caixa');
});

teste('botao Atualizar mesas ao lado de Trocar senha (24/12)', () => {
  const app = ler('app.js');
  const css = ler('styles.css');
  const iMesas = app.indexOf('id="atualizarMesasTopo"');
  const iSenha = app.indexOf('id="trocarSenhaTopo"');
  const iLogoff = app.indexOf('id="trocarUsuarioTopo"');
  assert.ok(iMesas > -1 && iSenha > iMesas && iLogoff > iSenha,
    'Atualizar mesas ao lado de Trocar senha, Logoff continua visivel');
  assert.ok(app.includes('🔄 Atualizar mesas'), 'rotulo inteiro do botao');
  assert.ok(app.includes("sincronizar('manual-mesas')"),
    'botao forca sincronizacao imediata');
  assert.ok(app.includes("toast('✅ Mesas e balcão atualizados.')"),
    'feedback curto de que mesas e balcao atualizaram');
  assert.ok(app.includes('bm.onclick = atualizarMesasAgora'),
    'botao ligado na acao, sem recarregar pagina nem pedir login');
  // Foto 24/12 18:40: Emily Caixa, "Nao deu para atualizar agora".
  assert.ok(app.includes('function comPrazo(') && app.includes("rpcSync('bebidas_ler_estado_token'") &&
    app.includes("rpcSync('bebidas_gravar_estado_token'"),
    'leitura/gravacao do Caixa com prazo: ciclo nunca trava pra sempre');
  assert.ok(app.includes('ultimoErroSync') &&
    app.includes("toast('⚠️ Não deu para atualizar agora: '"),
    'toast mostra o erro real pra proxima foto diagnosticar');
  assert.ok(app.includes('textoEquipeAutomatica()'),
    'sessao local sem token sincroniza sozinha, status discreto');
  assert.ok(css.includes('.faixaBotoes.tresBotoes'),
    'tres botoes do topo cabem no celular sem empurrar a tela');
});

teste('atualizar agora nao entra em loop e mesas/balcao de 2 em 2s (24/12 noite)', () => {
  const app = ler('app.js'); const sw = ler('sw.js');
  // Defeito real: "mensagem nao deu certo atualizar agora".
  assert.ok(app.includes("destino.searchParams.set('atualizado'"),
    'Atualizar agora recarrega com endereco anti-cache');
  assert.ok(app.includes("nome.startsWith('imperio-bebidas-')") &&
    app.includes('caches.delete(nome)'),
    'Atualizar agora limpa so o cache de codigo, nunca dados/sessao');
  assert.ok(app.includes('guardarSessaoLocalPersistida();') &&
    app.includes('bebidasSessaoRetomada'),
    'sessao preservada: atualizar nao pede login de novo');
  assert.ok(sw.includes("cache: 'reload'"),
    'service worker fura o cache HTTP ao buscar codigo novo');
  assert.ok(!app.includes("mostrarBloqueioAtualizacao('');\n  });"),
    'controllerchange/updatefound nao bloqueiam sem conferir a versao');
  assert.ok(app.includes('ultimaLeituraMesasBalcaoEm'),
    'botao Atualizar mesas vale pela leitura de mesas e balcao');
  assert.ok(app.includes('pendenteSync = pendenteAntes && !gravouAgoraRef.valor'),
    'falha de leitura nao cria pendencia nem trava o ciclo de 2s');
  assert.ok(app.includes('renderBalcao(); renderAvulsa(); renderMesas();'),
    'ciclo de 2s redesenha balcao e mesas');
});

teste('aviso de atualizacao nao repete na mesma versao (24/12 noite)', () => {
  const app = ler('app.js'); const sw = ler('sw.js');
  // Defeito real: "APARECE ATUALIZAR UM MONTE DE VEZES".
  assert.ok(app.includes('CHAVE_VERSOES_VISTAS') && app.includes('versaoJaVista(publicada)'),
    'versao que o aparelho ja rodou (CDN atrasado) nunca bloqueia');
  assert.ok(app.includes('registrarVersaoVista(VERSAO_SISTEMA)'),
    'versao rodando entra pra lista de vistas ao abrir');
  assert.ok(app.includes('const confirmada = await lerVersaoPublicada()') &&
    app.includes('if (confirmada !== publicada) return;'),
    'versao nova so bloqueia com duas leituras seguidas iguais');
  assert.ok(app.includes('checagemVersaoEmAndamento') &&
    app.includes('Date.now() - ultimaChecagemVersaoEm < 25 * 1000') &&
    app.includes('setInterval(() => { if (!document.hidden) conferir(); }, 30 * 1000)'),
    'checagem silenciosa uma por vez, a cada ~30s com tela visivel');
  assert.ok(app.includes('versaoBloqueioMostrada'),
    'bloqueio mostrado uma vez por versao nova');
  assert.ok(app.includes("alvo === versaoNova && quando && Date.now() - quando < 2 * 60 * 1000"),
    'carencia depois de tocar em Atualizar, sem bloquear de novo na mesma versao');
  assert.ok(!/await self\.skipWaiting\(\);\s*\}\)\(\)\);\s*\}\);\s*\n\s*self\.addEventListener\('activate'/.test(sw),
    'service worker novo nao assume sozinho no install');
  assert.ok(sw.includes("evento.data.tipo === 'pular-espera'"),
    'so assume quando a pessoa toca em Atualizar');
  assert.ok(sw.includes("url.pathname.endsWith('/versao.js') && url.searchParams.has('t')"),
    'checagem de versao so pela rede, nunca versao.js velho do cache');
  assert.ok(app.includes('mostrarBloqueioAtualizacao(publicada)'),
    'atualizacao obrigatoria de verdade continua bloqueando');
});

teste('login da Emily sem token sincroniza sozinho, sem logoff (25/12)', () => {
  const app = ler('app.js');
  const sql = ler('migracao-login-usuario-senha.sql');
  // Foto/relato: logoff+login nao resolveu, caiu no fallback local.
  assert.ok(app.includes('detalheLoginBanco'),
    'motivo real do banco fica guardado para diagnostico');
  assert.ok(!app.includes('Repetir logoff não resolve') &&
    app.includes('equipeAutomaticaEncerrada = false'),
    'fallback local agenda a equipe automatica, sem passo manual');
  assert.ok(app.includes('bruto.access_token') && app.includes('bruto.empresa_id'),
    'aceita formato antigo da funcao no banco e pega o token');
  assert.ok(sql.includes("public.bebidas_nome_norm(nome) = v_norm"),
    'login confere nome normalizado na hora, nome_norm velho nao trava');
  assert.ok(sql.includes("'motivo', 'nao-encontrado'"),
    'banco distingue usuario ausente de senha divergente');
});

teste('migracao adaptada ao schema real uuid (24/12 noite)', () => {
  const sql = ler('migracao-login-usuario-senha.sql');
  // Schema real: id uuid, senha_sal/senha_hash, 0 usuarios, empresa do state.
  assert.ok(sql.includes('id text primary key default gen_random_uuid()::text'));
  assert.ok(sql.includes('senha_sal') && sql.includes('senha_hash'));
  assert.ok(!/\bu\.sal\b|\bu\.hash\b|insert into public\.bebidas_usuarios_senha\n  \(empresa_id, id,/.test(sql),
    'nada de id texto/sal/hash nas colunas do banco');
  assert.ok(sql.includes('bebidas_empresa_unica()') &&
    sql.includes('from public.bebidas_empresa_state'),
    'empresa descoberta do state, nunca inventada');
  assert.ok(sql.includes('drop function if exists public.bebidas_login_usuario(text, text, text)'),
    'remove variante antiga que fazia o app cair no local');
  assert.ok(sql.includes('on conflict (empresa_id, nome_norm)'),
    'casamento por nome_norm, id uuid gerado pelo banco');
  assert.ok(sql.includes('revogada_em is null'), 'sessao revogada nao entra');
});

teste('migracao tolera bebidas_sessoes antiga com token sem token_hash', () => {
  const sql = ler('migracao-login-usuario-senha.sql');
  assert.ok(sql.includes("['bebidas_sessoes','token_hash','text']"),
    'adiciona token_hash na tabela de sessao antiga');
  assert.ok(sql.includes("['bebidas_sessoes_senha','token_hash','text']") &&
    sql.includes("['bebidas_sessoes_senha','usuario_id','text']") &&
    sql.includes("['bebidas_usuarios_senha','empresa_id','text']") &&
    sql.includes("['bebidas_empresa_state','data'"),
    'normaliza colunas que faltam em todas as variantes');
  assert.ok(sql.includes("set token_hash = encode(digest(token, ''sha256''), ''hex'')"),
    'preenche token_hash a partir do token antigo');
  assert.ok(sql.includes('set search_path = public, extensions;'),
    'digest do pgcrypto em extensions nao quebra a normalizacao');
});

teste('migracao tolera usuario_id/empresa_id text vs uuid (sessao_valida)', () => {
  const sql = ler('migracao-login-usuario-senha.sql');
  assert.ok(sql.includes('bebidas_uuid_seguro') &&
    sql.includes("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}"),
    'cast seguro text->uuid, invalido vira null');
  assert.ok(sql.includes("'bebidas_sessao_valida'") &&
    sql.includes('drop function if exists'),
    'remove sobrecargas antigas com retorno divergente');
  assert.ok(sql.includes('returns table (usuario_id text, empresa_id text'),
    'sessao_valida retorna text, casa uuid ou text');
  assert.ok(sql.includes('u.id::text = s.usuario_id::text') &&
    sql.includes('empresa_id::text = u.empresa_id::text') &&
    sql.includes('empresa_id::text = v_empresa::text'),
    'comparacoes de id sempre ::text dos dois lados');
  assert.ok(!/empresa_id = (u\.|m\.|v_empresa)/.test(sql) &&
    !/u\.id = s\.usuario_id/.test(sql),
    'nenhuma comparacao uuid = text sobrando');
  assert.ok(sql.includes('length(token) > 0'),
    'update token_hash sem aspas quebradas');
});

teste('migracao derruba FK antiga antes de converter uuid->text (24/12 noite)', () => {
  const sql = ler('migracao-login-usuario-senha.sql');
  // Erro real: bebidas_usuarios_senha_empresa_id_fkey incompativel
  // com a conversao empresa_id uuid->text.
  const fk = sql.indexOf("con.contype = 'f'");
  const converte = sql.indexOf('alter column %I type text using %I::text');
  assert.ok(fk > 0 && converte > fk,
    'FKs das tabelas de login caem ANTES de converter os tipos');
  assert.ok(sql.includes('drop constraint if exists %I'),
    'so constraints sao derrubadas, nenhum dado apagado');
  assert.ok(!/add constraint[^;]*foreign key/i.test(sql) &&
    !/references public\.bebidas_(empresas|usuarios_senha)/i.test(sql),
    'FK nao e recriada, nao trava de novo');
  assert.ok(sql.includes("['bebidas_usuarios_senha','empresa_id']") &&
    sql.includes("['bebidas_sessoes_senha','usuario_id']") &&
    sql.includes("data_type='uuid'"),
    'converte empresa_id/id/usuario_id que ainda forem uuid');

  assert.ok(sql.includes("rel.relname like 'bebidas!_%' escape '!'") &&
    sql.includes("ref.relname like 'bebidas!_%' escape '!'") &&
    sql.includes('con.conrelid') && sql.includes('con.confrelid'),
    'TODAS FKs bebidas_* dos dois lados caem, sem lista fechada');
  assert.ok(sql.includes('bebidas_sessoes_senha_usuario_id_fkey'),
    'regressao da FK que travou a conversao');
  assert.ok(sql.includes("['bebidas_empresa_state','empresa_id','uuid']"),
    'state fica uuid: caminho do dono compara uuid com uuid');
});

teste('migracao sem bebidas_estado: empresa_state data/state/dados (24/12 noite)', () => {
  const sql = ler('migracao-login-usuario-senha.sql');
  // Erro real: relation public.bebidas_estado does not exist em
  // bebidas_usuarios_estado (funcao legada no banco).
  assert.ok(sql.includes('create table if not exists public.bebidas_empresa_state'),
    'empresa_state criada se faltar, antes de qualquer funcao');
  assert.ok(sql.indexOf('create table if not exists public.bebidas_empresa_state') <
    sql.indexOf('do $fk_antigas$'), 'empresa_state existe desde o inicio');
  assert.ok(sql.includes('bebidas_usuarios_estado(') &&
    sql.includes('drop_legado_estado'),
    'funcao legada que referencia bebidas_estado cai na migracao');
  assert.ok(!/(from|join|into|update)\s+(public\.)?bebidas_estado([^_a-z]|$)/m
    .test(sql.split('\n').filter(l => !l.includes('definicao')).join('\n')),
    'nenhuma referencia direta a tabela bebidas_estado');
  assert.ok(sql.includes("['bebidas_empresa_state','dados'") &&
    sql.includes("nullif(dados, '{}'::jsonb)"),
    'variante com dados tolerada e espelhada em data/state');
  assert.ok(sql.includes('dados = excluded.dados') &&
    sql.includes("dados = jsonb_set(atual, '{usuariosLocais}', novos)"),
    'gravacao espelha data, state e dados');
});

teste('equipe automatica sem botao nem prompt, retry silencioso (25/12)', () => {
  const app = ler('app.js');
  assert.ok(!app.includes('id="enviarUsuariosBanco"') &&
    !app.includes('📤 Enviar usuários para o banco') &&
    !app.includes('enviarUsuariosParaBanco') &&
    !app.includes('precisaEnviarUsuariosParaBanco'),
    'botao Enviar usuarios removido de vez');
  assert.ok(!app.includes('Já rodei, verificar') && !app.includes('copiarMigracaoSenha'),
    'sem passo manual de verificar/copiar codigo na tela');
  assert.ok(app.includes('function precisaEquipeAutomatica()') &&
    app.includes('listaUsuariosParaBanco().length > 0'),
    'so tenta se este aparelho tem o cadastro local');
  assert.ok(app.includes('Sincronizando equipe automaticamente'),
    'status discreto em vez de aviso mandando redefinir senha');
  assert.ok(!app.includes('precisa redefinir a senha dela'),
    'sem aviso jogando o passo para o Administrador/equipe');
  assert.ok(app.includes('const esperas = [2000, 5000, 15000, 30000, 60000]'),
    'retry automatico com espera crescente ate 60s');
  assert.ok(app.includes('agendarEquipeAutomatica(true)') &&
    app.includes("window.addEventListener('online'"),
    'tenta ao abrir, entrar, voltar e reconectar');
  assert.ok(app.includes('equipeAutomaticaEncerrada = true') &&
    app.includes('ponte-expirada'),
    'ponte expirada nao entra em loop');
  const sql = ler('migracao-login-usuario-senha.sql');
  assert.ok(sql.includes('grant execute on function public.bebidas_recuperar_sessao_local(jsonb) to anon'),
    'ponte chamavel sem sessao antiga');
  assert.ok(sql.includes('revoke all on function public.bebidas_emitir_token_senha(text) from public, anon, authenticated'),
    'emissor de token fechado, so funcoes internas');
});
