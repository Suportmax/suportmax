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


  /* ---- Usuários e papéis de acesso ----
     admin: tudo. caixa: balcão, venda avulsa, mesas e fechar conta
     (24/12, pedido do Cláudio: Caixa NÃO vê relatório nem
     configurações). garcom: só lança no balcão e nas mesas.
     estoque: produtos/estoque. consulta: só relatório. */
  const PAPEIS = [
    { id: 'admin', nome: 'Administrador', descricao: 'Tudo: vende, fecha, relatório, produtos, configurações e usuários.' },
    { id: 'caixa', nome: 'Caixa', descricao: 'Balcão, venda avulsa, mesas e fechar conta. Não vê relatório nem configurações, e não mexe em produtos.' },
    { id: 'garcom', nome: 'Garçom / Atendente', descricao: 'Só lança itens no balcão e nas mesas. Não fecha conta nem vê relatório.' },
    { id: 'estoque', nome: 'Estoque', descricao: 'Produtos, preços e estoque. Não vende nem vê relatório.' },
    { id: 'consulta', nome: 'Consulta', descricao: 'Só vê o relatório de vendas. Não altera nada.' },
  ];
  const PERMISSOES = {
    admin: ['balcao','avulsa','mesas','lancar','fechar','relatorio','produtos','estoque','config','usuarios','backup','cancelarVenda','limparVendas','caixaDia','limparConta'],
    caixa: ['balcao','avulsa','mesas','lancar','fechar','cancelarVenda','caixaDia','limparConta'],
    garcom: ['balcao','mesas','lancar','limparConta'],
    estoque: ['produtos','estoque'],
    consulta: ['relatorio'],
  };
  function pode(papel, acao) {
    return (PERMISSOES[papel] || []).includes(acao);
  }
  function nomePapel(papel) {
    const p = PAPEIS.find(x => x.id === papel);
    return p ? p.nome : (papel || '');
  }
  /* Nome da origem da venda no relatório/cupom: mesa, balcão ou
     venda avulsa (cliente pega e leva pra casa, fecha na hora). */
  function rotuloOrigem(venda) {
    if (!venda) return '';
    if (venda.origem === 'avulsa') return 'Venda avulsa (levar)';
    if (venda.origem === 'mesa') return 'Mesa ' + venda.mesa;
    return 'Balcão' + (venda.balcao ? ' ' + venda.balcao : '');
  }
  function abasDoPapel(papel) {
    const abas = [];
    if (pode(papel, 'balcao')) abas.push('balcao');
    if (pode(papel, 'avulsa')) abas.push('avulsa');
    if (pode(papel, 'mesas')) abas.push('mesas');
    if (pode(papel, 'produtos')) abas.push('produtos');
    if (pode(papel, 'relatorio')) abas.push('caixa');
    // Caixa não vê Configurações (24/12); os outros papéis mantêm a aba
    // para a conta própria (trocar senha/logoff), conteúdo filtrado.
    if (papel !== 'caixa') abas.push('config');
    return abas;
  }
  /* Convite: código gerado pelo administrador, funcionário entra pendente
     e só usa depois de aprovado. Estas regras espelham o banco. */
  function validarNovoConvite({ email, papel }) {
    if (!PAPEIS.some(p => p.id === papel)) return 'Escolha o acesso do funcionário.';
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim())) {
      return 'Esse e-mail não parece válido.';
    }
    return '';
  }
  /* ---- Usuários locais com senha (sem e-mail) ----
     O Administrador cadastra nome + senha básica + acesso em
     Configurações. Nada de e-mail/convite: ao abrir o sistema aparece a
     tela de acesso e a pessoa entra com nome e senha. A senha NUNCA é
     guardada em texto puro: só sal + hash (calculado no app via
     WebCrypto). Os cadastros viajam no estado sincronizado da empresa,
     então o mesmo usuário vale no celular e no computador.
     Também pode cadastrar Administrador local (acesso total no uso
     diário, inclusive configurações e usuários); o dono por e-mail
     continua existindo como caminho de volta. */
  const PAPEIS_LOCAIS = ['garcom', 'caixa', 'estoque', 'consulta', 'admin'];
  function chaveUsuarioLocal(nome) { return normalizarNome(nome); }
  function validarNovoUsuarioLocal({ nome, senha, papel }, existentes) {
    const limpo = String(nome || '').replace(/\s+/g, ' ').trim();
    if (!limpo) return 'Informe o nome do usuário.';
    if (!PAPEIS_LOCAIS.includes(papel)) return 'Escolha o acesso do usuário.';
    if (!senha || String(senha).length < 4) return 'A senha precisa ter pelo menos 4 caracteres.';
    const chave = chaveUsuarioLocal(limpo);
    if ((existentes || []).some(u => u && chaveUsuarioLocal(u.nome) === chave)) {
      return 'Já existe um usuário com esse nome. Use outro nome ou troque a senha do existente.';
    }
    return '';
  }
  function registroUsuarioLocal({ id, nome, papel, sal, hash, agoraISO }) {
    const agora = agoraISO || new Date().toISOString();
    return {
      id, nome: String(nome || '').replace(/\s+/g, ' ').trim(), papel,
      ativo: true, sal: String(sal || ''), hash: String(hash || ''),
      criadoEm: agora, atualizadoEm: agora,
    };
  }
  function encontrarUsuarioLocal(usuarios, nome) {
    const chave = chaveUsuarioLocal(nome);
    if (!chave) return null;
    return (usuarios || []).find(u => u && chaveUsuarioLocal(u.nome) === chave) || null;
  }
  /* Confere a entrada: o app calcula o hash da senha digitada com o sal
     do cadastro e passa aqui. Motivo interno só para o app decidir a
     mensagem; a tela mostra aviso genérico, sem dizer o que errou. */
  /* Hash reconhecido: 'sha256:<64 hex>' (atual), '<64 hex>' (cadastros
     de 21/12 antes do prefixo) e 'reserva-<16 hex>' (aparelho sem
     WebCrypto). Sem sal, sem hash ou formato desconhecido = cadastro
     incompatível: não é senha errada, o administrador redefine uma vez
     em Configurações em vez de a pessoa levar erro genérico para sempre. */
  function hashUsuarioLocalValido(usuario) {
    if (!usuario || !String(usuario.sal || '')) return false;
    const hash = String(usuario.hash || '');
    return /^sha256:[0-9a-f]{64}$/i.test(hash) || /^[0-9a-f]{64}$/i.test(hash) ||
      /^reserva-[0-9a-f]{16}$/i.test(hash);
  }
  function usuarioLocalPrecisaRedefinir(usuario) {
    return !!usuario && !hashUsuarioLocalValido(usuario);
  }
  function autenticarUsuarioLocal(usuarios, nome, hashCalculado) {
    const usuario = encontrarUsuarioLocal(usuarios, nome);
    if (!usuario) return { ok: false, motivo: 'nao-encontrado' };
    if (usuario.ativo === false) return { ok: false, motivo: 'desativado', usuario };
    if (usuarioLocalPrecisaRedefinir(usuario)) return { ok: false, motivo: 'redefinir', usuario };
    if (!hashCalculado || String(hashCalculado) !== String(usuario.hash || '')) {
      return { ok: false, motivo: 'senha', usuario };
    }
    return { ok: true, usuario };
  }
  /* Assinatura estável da seção de usuários (ids, nome, papel, ativo,
     sal, hash, edição e exclusões): serve para CONFIRMAR que o que foi
     gravado na nuvem é exatamente o cadastro deste aparelho. Sem essa
     conferência, cadastro feito sem sessão do dono ficava só num
     aparelho e nos outros a senha "não conferia" (foto 21/12, Irlan). */
  function assinaturaUsuariosLocais(usuarios, apagados) {
    const lista = (usuarios || []).filter(u => u && u.id).map(u => [
      u.id, chaveUsuarioLocal(u.nome), u.papel || '', u.ativo === false ? '0' : '1',
      u.sal || '', u.hash || '', u.atualizadoEm || u.criadoEm || '',
    ].join('|')).sort();
    const excluidos = Object.entries(apagados || {}).map(([id, ts]) => id + '|' + ts).sort();
    return lista.join('\n') + '§' + excluidos.join('\n');
  }
  function precisaTelaAcessoLocal(usuarios) {
    return (usuarios || []).some(u => u && u.ativo !== false);
  }
  /* Proteção para não se trancar fora: o último Administrador local
     ativo não pode ser desativado, excluído nem rebaixado. Mexer no
     próprio usuário logado pede confirmação forte no app. */
  function protecaoUsuarioLocal(usuarios, alvoId, acao, sessaoId, novoPapel) {
    const lista = usuarios || [];
    const alvo = lista.find(u => u && u.id === alvoId);
    if (!alvo) return { erro: 'Usuário não encontrado.', confirmacaoForte: false };
    const adminsAtivos = lista.filter(u => u && u.papel === 'admin' && u.ativo !== false);
    const ehUltimoAdmin = alvo.papel === 'admin' && alvo.ativo !== false && adminsAtivos.length <= 1;
    const perdeAdmin = acao === 'desativar' || acao === 'excluir' ||
      (acao === 'papel' && novoPapel !== 'admin');
    if (ehUltimoAdmin && perdeAdmin) {
      return { erro: 'Este é o último Administrador local ativo. Cadastre outro Administrador antes de desativar, excluir ou trocar o acesso dele. O dono por e-mail continua podendo entrar.', confirmacaoForte: false };
    }
    const ehProprio = !!sessaoId && sessaoId === alvoId;
    return { erro: '', confirmacaoForte: ehProprio && perdeAdmin };
  }
  /* Troca da própria senha: valida nova + confirmação. A senha atual é
     conferida no app pelo hash (autenticarUsuarioLocal) ou, para o
     dono por e-mail, reautenticando na conta antes de atualizar. */
  function validarTrocaSenha({ senhaAtual, novaSenha, confirmacao }) {
    if (!senhaAtual) return 'Informe a senha atual.';
    if (!novaSenha || String(novaSenha).length < 4) return 'A nova senha precisa ter pelo menos 4 caracteres.';
    if (String(novaSenha) !== String(confirmacao || '')) return 'A confirmação não confere com a nova senha.';
    if (String(novaSenha) === String(senhaAtual)) return 'A nova senha precisa ser diferente da atual.';
    return '';
  }
  /* Logoff: quem sai e para onde volta. Usuário local sai só da sessão
     dele (a do dono continua por trás sincronizando) e volta para a
     tela de usuário e senha. O Administrador que sai num aparelho com
     equipe cadastrada também NÃO encerra a sessão de e-mail: é ela que
     sincroniza produtos, vendas e contas da equipe (nome+senha sozinho
     não fala com a nuvem). Encerrar aqui foi o que parou a
     sincronização entre aparelhos em 24/12/2026 — a Emily entrava, mas
     nada subia nem descia. Voltar como Administrador pede a senha de
     novo na tela de login. Sem equipe cadastrada, sair encerra o
     e-mail e volta ao modo local de sempre. */
  function planoLogoff({ sessaoLocal, logadoEmail, usuariosLocais } = {}) {
    const temUsuarios = precisaTelaAcessoLocal(usuariosLocais);
    if (sessaoLocal) return { tipo: 'local', encerraEmail: false, voltaTelaAcesso: temUsuarios };
    if (logadoEmail) return { tipo: 'email', encerraEmail: !temUsuarios, voltaTelaAcesso: temUsuarios };
    return { tipo: 'sem-sessao', encerraEmail: false, voltaTelaAcesso: temUsuarios };
  }
  /* Merge dos cadastros entre aparelhos: por id, edição mais nova vence,
     excluído (tombstone) não ressuscita. Mesmo nome cadastrado em dois
     aparelhos (ids diferentes) vira um só: fica a edição mais nova, para
     a senha antiga de um cadastro duplicado não sombrear a nova.
     Empate de edição: hash válido e usuário ativo vencem o espelho velho. */
  function mesclarUsuariosLocais(local, remoto, apagados, tsLocal, tsRemoto) {
    const unidos = mesclarLista(local, remoto, tsLocal, tsRemoto, apagados || {},
      ['atualizadoEm', 'criadoEm'],
      (novo, atual) => (hashUsuarioLocalValido(novo) && !hashUsuarioLocalValido(atual)) ||
        (novo.ativo !== false && atual.ativo === false));
    const porNome = new Map();
    for (const u of unidos) {
      const chave = chaveUsuarioLocal(u.nome) || ('id:' + u.id);
      const atual = porNome.get(chave);
      if (!atual) { porNome.set(chave, u); continue; }
      const tsU = Date.parse(u.atualizadoEm || u.criadoEm || '') || 0;
      const tsA = Date.parse(atual.atualizadoEm || atual.criadoEm || '') || 0;
      const uVence = tsU > tsA || (tsU === tsA &&
        ((hashUsuarioLocalValido(u) && !hashUsuarioLocalValido(atual)) ||
         (u.ativo !== false && atual.ativo === false)));
      if (uVence) porNome.set(chave, u);
    }
    return [...porNome.values()]
      .sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'));
  }

  function transicaoUsuarioValida(atual, novoPapel, novoStatus, ehDono) {
    if (!PAPEIS.some(p => p.id === novoPapel)) return 'Acesso inválido.';
    if (!['ativo','pendente','desativado'].includes(novoStatus)) return 'Situação inválida.';
    if (ehDono && (novoPapel !== 'admin' || novoStatus !== 'ativo')) {
      return 'O dono da empresa continua Administrador ativo.';
    }
    return '';
  }

  /* Resposta de bebidas_meu_acesso: nunca confiar cegamente, mas tolerar
     as formas que versões antigas da função já devolveram (null/lista
     vazia quando ainda não há empresa, chaves snake_case, JSON em texto,
     papel 'dono', status como booleano 'ativo'). Sem isso, o dono logado
     e ainda sem empresa caía em "resposta inesperada" e o botão
     👑 Ativar equipe nunca aparecia (2026-12-21).
     Segurança: 'sem-empresa' NÃO concede acesso nenhum — só mostra o
     botão de ativar; quem cria a empresa é bebidas_criar_empresa no
     banco, que confere auth.uid() e vínculo ativo antes de gravar.
     Resposta realmente desconhecida continua 'invalido', com um
     diagnóstico seguro (só tipo, nomes dos campos e papel/status) para
     a foto da tela dizer o que o banco devolveu. */
  const PAPEL_ALIASES = {
    admin: 'admin', administrador: 'admin', dono: 'admin',
    proprietario: 'admin', caixa: 'caixa', garcom: 'garcom',
    atendente: 'garcom', estoque: 'estoque', consulta: 'consulta',
  };
  const STATUS_ALIASES = {
    ativo: 'ativo', active: 'ativo', aprovado: 'ativo', approved: 'ativo',
    pendente: 'pendente', pending: 'pendente', aguardando: 'pendente',
    desativado: 'desativado', inativo: 'desativado', inactive: 'desativado',
    disabled: 'desativado', bloqueado: 'desativado',
  };
  function normalizarTextoAcesso(valor) {
    return String(valor == null ? '' : valor).trim().toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }
  function booleanoAcesso(valor) {
    if (typeof valor === 'boolean') return valor;
    if (valor === 1 || valor === '1') return true;
    if (valor === 0 || valor === '0') return false;
    const t = normalizarTextoAcesso(valor);
    if (t === 'true' || t === 'sim') return true;
    if (t === 'false' || t === 'nao') return false;
    return null;
  }
  function diagnosticoAcesso(data) {
    // Só tipo + nomes de campos + papel/status (nunca e-mail, nome, ids).
    const seguro = v => /^[a-z0-9_-]{1,30}$/i.test(String(v)) ? String(v) : null;
    let d = data;
    if (typeof d === 'string') {
      try { d = JSON.parse(d); } catch (e) { return 'texto não-JSON'; }
    }
    if (Array.isArray(d)) d = d[0];
    if (d === null || d === undefined) return 'resposta vazia (null)';
    if (typeof d !== 'object') return 'tipo ' + typeof d;
    const chaves = Object.keys(d).map(seguro).filter(Boolean).slice(0, 12);
    let texto = 'objeto com campos: ' + (chaves.join(', ') || '(nenhum)');
    const papel = seguro(d.papel != null ? d.papel : d.role);
    const status = seguro(d.status != null ? d.status : d.situacao);
    if (papel) texto += '; papel=' + papel;
    if (status) texto += '; status=' + status;
    return texto;
  }
  function interpretarMeuAcesso(data, opcoes) {
    const logado = !opcoes || opcoes.logado !== false;
    let d = data;
    // JSON em texto (inclusive duplamente codificado) e lista de 1 item.
    for (let i = 0; i < 3 && typeof d === 'string'; i++) {
      const texto = d.trim();
      if (!texto) { d = null; break; }
      try { d = JSON.parse(texto); } catch (e) { break; }
    }
    while (Array.isArray(d)) d = d.length ? d[0] : null;
    // Vazio para quem está logado = ainda não tem empresa/vínculo
    // (versão antiga devolvia null/lista vazia nesse caso). Mostra o
    // botão de ativar; o banco continua guardando a criação.
    if (d === null || d === undefined || d === false ||
        (typeof d === 'object' && Object.keys(d).length === 0)) {
      return logado ? { tipo: 'sem-empresa' }
        : { tipo: 'invalido', diagnostico: diagnosticoAcesso(data) };
    }
    if (typeof d !== 'object') {
      return { tipo: 'invalido', diagnostico: diagnosticoAcesso(data) };
    }
    const temEmpresaBruto = d.temEmpresa !== undefined ? d.temEmpresa
      : d.tem_empresa !== undefined ? d.tem_empresa : d.temempresa;
    const empresaIdBruto = d.empresaId != null ? d.empresaId : d.empresa_id;
    const empresaId = empresaIdBruto == null || empresaIdBruto === ''
      ? '' : String(empresaIdBruto);
    const temEmpresa = booleanoAcesso(temEmpresaBruto);
    if (temEmpresa === false) return { tipo: 'sem-empresa' };
    // Sem temEmpresa mas com empresa+papel (linha antiga de membro):
    // trata como equipe e valida papel/status abaixo.
    if (temEmpresa !== true && !(temEmpresaBruto === undefined && empresaId)) {
      return { tipo: 'invalido', diagnostico: diagnosticoAcesso(data) };
    }
    const papel = PAPEL_ALIASES[normalizarTextoAcesso(
      d.papel != null ? d.papel : d.role)];
    let status = STATUS_ALIASES[normalizarTextoAcesso(
      d.status != null ? d.status : d.situacao)];
    if (!status) {
      const ativo = booleanoAcesso(
        d.ativo !== undefined ? d.ativo : d.status);
      if (ativo === true) status = 'ativo';
      else if (ativo === false) status = 'desativado';
    }
    if (!papel || !status || !empresaId) {
      return { tipo: 'invalido', diagnostico: diagnosticoAcesso(data) };
    }
    const empresaNome = d.empresaNome != null ? d.empresaNome
      : d.empresa_nome != null ? d.empresa_nome : '';
    return {
      tipo: 'equipe',
      acesso: {
        modo: 'equipe', papel, status,
        empresaId, empresaNome: String(empresaNome || ''),
        nome: String(d.nome || ''), email: String(d.email || ''),
      },
    };
  }

  /* Qual cartão a seção 👥 Usuários e acessos mostra. Todo estado tem um
     cartão: a seção nunca some, nem logado, nem com erro de consulta. */
  function estadoSecaoUsuarios({ logado, sqlPendente, carregando, erro, acesso }) {
    if (!logado) return 'login';
    if (sqlPendente) return 'sql';
    if (erro) return 'erro';
    const a = acesso || {};
    if (a.modo === 'equipe') {
      if (a.status === 'pendente') return 'pendente';
      if (a.status === 'desativado') return 'desativado';
      if (a.status === 'ativo' && a.papel === 'admin') return 'admin';
      if (a.status === 'ativo') return 'meu-acesso';
      return 'erro';
    }
    if (a.modo === 'sem-empresa' || a.modo === 'legado') return 'ativar';
    // Logado mas acesso ainda não resolvido (consultando ou falhou):
    // mostra consultando/erro com tentar de novo, nunca vazio.
    return carregando ? 'carregando' : 'erro';
  }

  /* Erro de RPC/banco em português, com o próximo passo. */
  function mensagemErroAcesso(erro) {
    const msg = String((erro && erro.message) || erro || '');
    if (/could not find the function|function .* does not exist|schema cache|pgrst202|404/i.test(msg)) {
      return 'O banco ainda não tem as funções novas de usuários (ou está com uma versão antiga delas). ' +
        'Rode o código atualizado (supabase.sql) uma vez no SQL Editor do projeto distribuidora-bebidas, ' +
        'separado do CRM, e toque em tentar de novo.';
    }
    if (/is not unique|ambiguous|42p13|cannot change return type/i.test(msg)) {
      return 'O banco está com uma versão antiga e conflitante das funções de usuários. ' +
        'Rode o código atualizado (supabase.sql) no SQL Editor do projeto distribuidora-bebidas e tente de novo.';
    }
    if (/permission denied|42501/i.test(msg)) {
      return 'O banco recusou a consulta de acesso (permissão). Rode o código atualizado (supabase.sql) ' +
        'no projeto distribuidora-bebidas e tente de novo.';
    }
    if (/jwt|token.*expired|not authenticated|401/i.test(msg)) {
      return 'Sua sessão venceu. Saia da conta, entre de novo e volte aqui.';
    }
    if (/failed to fetch|network|load failed/i.test(msg)) {
      return 'Não consegui falar com o banco (internet?). Confira a conexão e toque em tentar de novo.';
    }
    if (/já faz parte|já existe|duplicate/i.test(msg)) return msg;
    return msg
      ? 'Não consegui consultar seu acesso: ' + msg + ' Toque em tentar de novo; se continuar, me mostre esta mensagem.'
      : 'Não consegui consultar seu acesso. Toque em tentar de novo.';
  }

  const CATEGORIA_DESTILADOS = 'Destilados e vinhos';

  function ehDestilado(produtoOuCategoria) {
    const categoria = typeof produtoOuCategoria === 'string'
      ? produtoOuCategoria : (produtoOuCategoria && produtoOuCategoria.categoria);
    return String(categoria || '').trim().toLowerCase() === CATEGORIA_DESTILADOS.toLowerCase();
  }
  function dosesPorGarrafaDe(produtoOuItem) {
    return Math.max(1, Math.floor((produtoOuItem && produtoOuItem.dosesPorGarrafa) || 1));
  }
  function tipoPadraoProduto(produto) {
    return ehDestilado(produto) ? 'dose' : 'unidade';
  }
  function normalizarTipoItem(produto, tipo) {
    if (ehDestilado(produto)) {
      if (tipo === 'garrafa' || tipo === 'caixa') return 'garrafa';
      return 'dose';
    }
    if (tipo === 'caixa' || tipo === 'garrafa') return 'caixa';
    return 'unidade';
  }
  function precoItem(produto, tipo) {
    if (!produto) return 0;
    const t = normalizarTipoItem(produto, tipo);
    if (t === 'dose') return produto.precoDose || 0;
    if (t === 'garrafa') return produto.precoGarrafa || produto.precoUnidade || 0;
    return t === 'caixa' ? (produto.precoCaixa || 0) : (produto.precoUnidade || 0);
  }

  function criarItem(produto, tipo, quantidade) {
    const t = normalizarTipoItem(produto, tipo);
    return {
      produtoId: produto.id,
      nome: produto.nome,
      categoria: produto.categoria || '',
      tipo: t,
      quantidade: Math.max(1, Math.floor(quantidade || 1)),
      precoUnitario: precoItem(produto, t),
      unidadesPorCaixa: Math.max(1, Math.floor(produto.unidadesPorCaixa || 1)),
      dosesPorGarrafa: dosesPorGarrafaDe(produto),
    };
  }

  function rotuloTipoItem(item, curto) {
    const destilado = ehDestilado(item) || item.tipo === 'dose' || item.tipo === 'garrafa';
    if (destilado) {
      if (item.tipo === 'dose') return curto ? 'dose' : 'Dose';
      return curto ? 'garrafa' : 'Garrafa';
    }
    if (item.tipo === 'caixa') return curto ? 'caixa c/ ' + Math.max(1, item.unidadesPorCaixa || 1) : 'Caixa c/ ' + Math.max(1, item.unidadesPorCaixa || 1);
    return curto ? 'un.' : 'Unidade';
  }
  function detalheLancado(itens) {
    const qtd = tipo => (itens || []).filter(i => i.tipo === tipo)
      .reduce((soma, i) => soma + (i.quantidade || 0), 0);
    const partes = [];
    const doses = qtd('dose'), garrafas = qtd('garrafa');
    const unidades = qtd('unidade'), caixas = qtd('caixa');
    if (doses) partes.push(doses + (doses === 1 ? ' dose' : ' doses'));
    if (garrafas) partes.push(garrafas + (garrafas === 1 ? ' garrafa' : ' garrafas'));
    if (unidades) partes.push(unidades + ' un');
    if (caixas) partes.push(caixas + ' cx');
    return partes.join(' + ');
  }

  function totalItem(item) {
    return (item.precoUnitario || 0) * (item.quantidade || 0);
  }

  function subtotalItens(itens) {
    return (itens || []).reduce((soma, item) => soma + totalItem(item), 0);
  }

  /* Quantidade que o item baixa do estoque. Em destilados/vinhos o estoque
     é contado em GARRAFAS: dose baixa 1/dosesPorGarrafa, garrafa baixa 1.
     Item antigo de destilado como "unidade" era a garrafa inteira. */
  function unidadesDoItem(item) {
    if (item.tipo === 'dose') return (item.quantidade || 0) / dosesPorGarrafaDe(item);
    if (item.tipo === 'garrafa') return item.quantidade || 0;
    return item.tipo === 'caixa'
      ? (item.quantidade || 0) * Math.max(1, item.unidadesPorCaixa || 1)
      : (item.quantidade || 0);
  }
  function arredondarEstoque(valor) {
    return Math.round((Number(valor) || 0) * 10000) / 10000;
  }
  function formatarNumero(valor) {
    const n = arredondarEstoque(valor);
    return n.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  }
  function formatarEstoque(produto) {
    const estoque = Number(produto && produto.estoque) || 0;
    if (!ehDestilado(produto)) return formatarNumero(estoque) + ' un';
    const doses = dosesPorGarrafaDe(produto);
    const totalDoses = Math.round(estoque * doses);
    if (estoque < 0) return formatarNumero(estoque) + ' garrafa(s) (' + totalDoses + ' doses)';
    const garrafas = Math.floor(totalDoses / doses);
    const resto = totalDoses - garrafas * doses;
    const partes = [];
    if (garrafas) partes.push(garrafas + (garrafas === 1 ? ' garrafa' : ' garrafas'));
    if (resto) partes.push(resto + (resto === 1 ? ' dose' : ' doses'));
    return partes.length ? partes.join(' + ') : '0 garrafas';
  }
  function estoqueBaixoProduto(produto) {
    const estoque = Number(produto && produto.estoque) || 0;
    return estoque > 0 && estoque <= (ehDestilado(produto) ? 2 : 12);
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
      produto.estoque = arredondarEstoque((produto.estoque || 0) + sinal * unidadesDoItem(item));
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

  /* Data local (fuso do aparelho) de um instante ISO: venda às 22h em Lauro
     pertence ao dia local, não ao dia UTC. */
  function dataLocalISO(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function resumoDia(vendas, dataISO) {
    const doDia = (vendas || []).filter(v => !v.cancelada && (!dataISO || dataLocalISO(v.fechadaEm) === dataISO));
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


  /* ---- Relatório de vendas por dia ---- */
  function diaAnteriorISO(dataISO) {
    const [ano, mes, dia] = String(dataISO || '').split('-').map(Number);
    if (!ano || !mes || !dia) return '';
    const d = new Date(ano, mes - 1, dia - 1);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  /* Relatório completo de um dia: totais, ticket médio, formas de pagamento,
     balcão x mesas, produtos mais vendidos, vendas por hora e comparação
     com o dia anterior. Venda cancelada fica fora de todos os totais
     (só é contada à parte, para conferência). */
  function relatorioDia(vendas, dataISO) {
    const todas = (vendas || []).filter(v => dataLocalISO(v.fechadaEm) === dataISO);
    const doDia = todas.filter(v => !v.cancelada)
      .slice().sort((a, b) => String(b.fechadaEm || '').localeCompare(String(a.fechadaEm || '')));
    const canceladas = todas.filter(v => v.cancelada);
    const porMetodo = {};
    for (const m of METODOS) porMetodo[m.id] = 0;
    const porOrigem = { balcao: { quantidade: 0, total: 0 }, mesa: { quantidade: 0, total: 0 } };
    const produtosMap = new Map();
    const horasMap = new Map();
    let total = 0;
    for (const venda of doDia) {
      total += venda.total || 0;
      const origem = venda.origem === 'mesa' ? 'mesa' : 'balcao';
      porOrigem[origem].quantidade += 1;
      porOrigem[origem].total += venda.total || 0;
      for (const pg of venda.pagamentos || []) {
        if (!(pg.metodo in porMetodo)) porMetodo[pg.metodo] = 0;
        porMetodo[pg.metodo] += pg.valor || 0;
      }
      for (const item of venda.itens || []) {
        const chave = item.produtoId || item.nome;
        const atual = produtosMap.get(chave) || {
          nome: item.nome, categoria: item.categoria || '', quantidade: 0, unidades: 0, valor: 0,
          doses: 0, garrafas: 0, itens: [],
        };
        atual.quantidade += item.quantidade || 0;
        atual.unidades = arredondarEstoque(atual.unidades + unidadesDoItem(item));
        atual.valor += totalItem(item);
        if (item.tipo === 'dose') atual.doses += item.quantidade || 0;
        else if (item.tipo === 'garrafa' || (ehDestilado(item) && item.tipo === 'unidade')) atual.garrafas += item.quantidade || 0;
        atual.itens.push(item);
        produtosMap.set(chave, atual);
      }
      const hora = new Date(venda.fechadaEm).getHours();
      if (Number.isFinite(hora)) {
        const atual = horasMap.get(hora) || { hora, quantidade: 0, total: 0 };
        atual.quantidade += 1;
        atual.total += venda.total || 0;
        horasMap.set(hora, atual);
      }
    }
    const maisVendidos = [...produtosMap.values()].map(p => ({
      ...p,
      detalhe: (p.doses || p.garrafas)
        ? detalheLancado(p.itens)
        : formatarNumero(p.unidades) + ' unidade(s)' + (p.quantidade !== p.unidades ? ' · ' + p.quantidade + ' lançamento(s)' : ''),
    })).sort((a, b) => b.unidades - a.unidades || b.valor - a.valor || String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
    const porHora = [...horasMap.values()].sort((a, b) => a.hora - b.hora);
    const anterior = resumoDia(vendas, diaAnteriorISO(dataISO));
    const diferenca = total - anterior.total;
    return {
      data: dataISO,
      quantidade: doDia.length,
      total,
      ticketMedio: doDia.length ? Math.round(total / doDia.length) : 0,
      porMetodo,
      porOrigem,
      maisVendidos,
      porHora,
      vendas: doDia,
      canceladas: { quantidade: canceladas.length, total: canceladas.reduce((s, v) => s + (v.total || 0), 0) },
      diaAnterior: {
        data: diaAnteriorISO(dataISO), quantidade: anterior.quantidade, total: anterior.total,
        diferenca,
        percentual: anterior.total ? Math.round(diferenca / anterior.total * 1000) / 10 : null,
      },
    };
  }


  /* ---- Caixa do dia: abertura, sangria, suprimento e conferência ---- */
  function resumoCaixaDia(vendas, caixaDias, dataISO) {
    const rel = relatorioDia(vendas, dataISO);
    const registro = (caixaDias || {})[dataISO] || {};
    const movimentos = registro.movimentos || [];
    const sangrias = movimentos.filter(m => m.tipo === 'sangria')
      .reduce((soma, m) => soma + (m.valor || 0), 0);
    const suprimentos = movimentos.filter(m => m.tipo === 'suprimento')
      .reduce((soma, m) => soma + (m.valor || 0), 0);
    const abertura = registro.abertura || 0;
    const dinheiroVendas = rel.porMetodo.dinheiro || 0;
    const esperado = abertura + dinheiroVendas + suprimentos - sangrias;
    const contado = (registro.contado === null || registro.contado === undefined)
      ? null : registro.contado;
    return {
      data: dataISO, abertura, dinheiroVendas, sangrias, suprimentos,
      esperado, contado,
      diferenca: contado === null ? null : contado - esperado,
      fechadoEm: registro.fechadoEm || null,
      movimentos,
      totalVendido: rel.total,
    };
  }
  /* Produtos mais vendidos (últimos 30 dias) para o atalho da grade. */
  function maisVendidosIds(vendas, limite, agora) {
    const corte = (agora ? new Date(agora) : new Date()).getTime() - 30 * 24 * 3600 * 1000;
    const contagem = new Map();
    for (const v of vendas || []) {
      if (v.cancelada) continue;
      if (new Date(v.fechadaEm).getTime() < corte) continue;
      for (const i of v.itens || []) {
        if (!i.produtoId) continue;
        contagem.set(i.produtoId, (contagem.get(i.produtoId) || 0) + i.quantidade);
      }
    }
    return [...contagem.entries()].sort((a, b) => b[1] - a[1])
      .slice(0, limite || 12).map(([id]) => id);
  }

  function csvCelula(valor) {
    const texto = String(valor ?? '');
    return /[";\n]/.test(texto) ? '"' + texto.replace(/"/g, '""') + '"' : texto;
  }
  function csvValor(centavos) { return ((Number(centavos) || 0) / 100).toFixed(2).replace('.', ','); }

  /* CSV do relatório do dia (separador ; e decimal com vírgula, abre certo no Excel pt-BR). */
  function csvRelatorioDia(rel) {
    const linhas = [];
    linhas.push(['Relatório de vendas', rel.data].map(csvCelula).join(';'));
    linhas.push(['Total vendido (R$)', csvValor(rel.total)].join(';'));
    linhas.push(['Número de vendas', rel.quantidade].join(';'));
    linhas.push(['Ticket médio (R$)', csvValor(rel.ticketMedio)].join(';'));
    linhas.push(['Balcão (R$)', csvValor(rel.porOrigem.balcao.total), rel.porOrigem.balcao.quantidade + ' venda(s)'].join(';'));
    linhas.push(['Mesas (R$)', csvValor(rel.porOrigem.mesa.total), rel.porOrigem.mesa.quantidade + ' venda(s)'].join(';'));
    linhas.push('');
    linhas.push(['Forma de pagamento', 'Valor (R$)'].join(';'));
    for (const m of METODOS) linhas.push([m.nome, csvValor(rel.porMetodo[m.id] || 0)].join(';'));
    linhas.push('');
    linhas.push(['Produto mais vendido', 'Quantidade', 'Unidades', 'Valor (R$)'].join(';'));
    for (const p of rel.maisVendidos) {
      const nome = (p.doses || p.garrafas) ? p.nome + ' (' + p.detalhe + ')' : p.nome;
      linhas.push([csvCelula(nome), p.quantidade, formatarNumero(p.unidades), csvValor(p.valor)].join(';'));
    }
    linhas.push('');
    linhas.push(['Hora', 'Cliente/Mesa', 'Origem', 'Itens', 'Pagamentos', 'Total (R$)'].join(';'));
    for (const v of rel.vendas.slice().reverse()) {
      const hora = new Date(v.fechadaEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      const itens = (v.itens || []).map(i => i.quantidade + 'x ' + i.nome + ' (' + rotuloTipoItem(i, true) + ')').join(', ');
      const pags = (v.pagamentos || []).map(pg => {
        const m = METODOS.find(x => x.id === pg.metodo);
        return (m ? m.nome : pg.metodo) + ' ' + csvValor(pg.valor);
      }).join(' + ');
      linhas.push([hora, csvCelula(v.cliente || ''), v.origem === 'mesa' ? 'Mesa ' + (v.mesa || '') : 'Balcão' + (v.balcao ? ' ' + v.balcao : ''),
        csvCelula(itens), csvCelula(pags), csvValor(v.total)].join(';'));
    }
    return linhas.join('\n');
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
  // Foto real da embalagem de cada produto do catálogo, embutida em
  // img/fotos.js; a chave 'exemplo:<chave-do-produto>' resolve para a dataURL.
  // Os padrões abaixo servem para produto cadastrado pelo dono com nome
  // parecido ganhar a foto da marca/formato certo.
  const FOTOS_EXEMPLOS = [
    { padrao: /brahma.*(0[,.]0|sem\s*[aá]lcool|zero)/i, foto: 'exemplo:cerveja-sem-alcool' },
    { padrao: /sem\s*[aá]lcool|0[,.]0%/i, foto: 'exemplo:cerveja-sem-alcool' },
    { padrao: /brahma/i, foto: 'exemplo:brahma-lata' },
    { padrao: /skol/i, foto: 'exemplo:skol-lata' },
    { padrao: /itaipava/i, foto: 'exemplo:itaipava-lata' },
    { padrao: /devassa/i, foto: 'exemplo:devassa-lata' },
    { padrao: /amstel/i, foto: 'exemplo:amstel-lata' },
    { padrao: /glacial/i, foto: 'exemplo:glacial-latao' },
    { padrao: /heineken/i, foto: 'exemplo:heineken-long-neck' },
    { padrao: /budweiser/i, foto: 'exemplo:budweiser-long-neck' },
    { padrao: /corona/i, foto: 'exemplo:corona-long-neck' },
    { padrao: /original.*600|600.*original/i, foto: 'exemplo:original-600' },
    { padrao: /antarctica.*(litr|1\s*l)|litr[aã]o/i, foto: 'exemplo:antarctica-litrao' },
    { padrao: /long\s*neck/i, foto: 'exemplo:cerveja-long-neck' },
    { padrao: /cerveja/i, foto: 'exemplo:cerveja-lata' },
    { padrao: /coca.*2\s*l/i, foto: 'exemplo:coca-2l' },
    { padrao: /coca/i, foto: 'exemplo:coca-lata' },
    { padrao: /guaran[aá].*2\s*l/i, foto: 'exemplo:guarana-2l' },
    { padrao: /guaran[aá]/i, foto: 'exemplo:guarana-lata' },
    { padrao: /fanta/i, foto: 'exemplo:fanta-2l' },
    { padrao: /sprite/i, foto: 'exemplo:sprite-2l' },
    { padrao: /pepsi/i, foto: 'exemplo:pepsi-2l' },
    { padrao: /refrigerante.*2\s*l/i, foto: 'exemplo:refrigerante-2l' },
    { padrao: /refrigerante/i, foto: 'exemplo:refrigerante-lata' },
    { padrao: /h2oh/i, foto: 'exemplo:h2oh' },
    { padrao: /[aá]gua.*coco|coco/i, foto: 'exemplo:agua-coco' },
    { padrao: /[aá]gua.*com\s*g[aá]s/i, foto: 'exemplo:agua-com-gas' },
    { padrao: /[aá]gua.*1[,.]5/i, foto: 'exemplo:agua-15l' },
    { padrao: /[aá]gua/i, foto: 'exemplo:agua-500' },
    { padrao: /suco.*lata/i, foto: 'exemplo:suco-lata' },
    { padrao: /suco/i, foto: 'exemplo:suco-caixinha' },
    { padrao: /monster/i, foto: 'exemplo:monster' },
    { padrao: /red\s*bull/i, foto: 'exemplo:red-bull' },
    { padrao: /\btnt\b/i, foto: 'exemplo:tnt' },
    { padrao: /isot/i, foto: 'exemplo:isotonico' },
    { padrao: /energ/i, foto: 'exemplo:energetico' },
    { padrao: /cacha/i, foto: 'exemplo:cachaca' },
    { padrao: /vodka|smirnoff/i, foto: 'exemplo:vodka' },
    { padrao: /whisky|whiskey/i, foto: 'exemplo:whisky' },
    { padrao: /\bgin\b/i, foto: 'exemplo:gin' },
    { padrao: /campari/i, foto: 'exemplo:campari' },
    { padrao: /aperol/i, foto: 'exemplo:aperol' },
    { padrao: /espumante|champagne/i, foto: 'exemplo:espumante' },
    { padrao: /vinho/i, foto: 'exemplo:vinho' },
    { padrao: /carv[aã]o.*5\s*kg/i, foto: 'exemplo:carvao-5kg' },
    { padrao: /carv[aã]o/i, foto: 'exemplo:carvao-3kg' },
    { padrao: /acendedor/i, foto: 'exemplo:acendedor' },
    { padrao: /gelo.*barra/i, foto: 'exemplo:gelo-barra' },
    { padrao: /gelo.*(sabor|coco|drink)/i, foto: 'exemplo:gelo-saborizado' },
    { padrao: /gelo/i, foto: 'exemplo:gelo-5kg' },
    { padrao: /sal\s*grosso/i, foto: 'exemplo:sal-grosso' },
    { padrao: /espeto.*bambu|bambu/i, foto: 'exemplo:espeto-bambu' },
    { padrao: /copo/i, foto: 'exemplo:copo-descartavel' },
    { padrao: /guardanapo/i, foto: 'exemplo:guardanapo' },
    { padrao: /lim[aã]o/i, foto: 'exemplo:limao' },
    { padrao: /amendoim.*japon/i, foto: 'exemplo:amendoim-japones' },
    { padrao: /amendoim/i, foto: 'exemplo:amendoim-torrado' },
    { padrao: /castanha/i, foto: 'exemplo:castanha-caju' },
    { padrao: /torresmo/i, foto: 'exemplo:torresmo' },
    { padrao: /pipoca/i, foto: 'exemplo:pipoca' },
    { padrao: /chips|salgadinho|batata/i, foto: 'exemplo:batata-chips' },
    { padrao: /azeitona/i, foto: 'exemplo:azeitona' },
    { padrao: /palmito/i, foto: 'exemplo:palmito' },
    { padrao: /queijo\s*coalho/i, foto: 'exemplo:queijo-coalho' },
    { padrao: /lingui/i, foto: 'exemplo:linguica-calabresa' },
    { padrao: /espet/i, foto: 'exemplo:espetinho-congelado' },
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

  /* Migração das fotos: produto do catálogo ganha a foto real da própria
     embalagem (exemplo:<chave>), trocando a foto genérica de categoria das
     versões anteriores. Não sobrescreve foto colocada pelo dono (dataURL ou
     URL), respeita foto removida de propósito (fotoRemovida), não mexe em
     preço/estoque/nome e não ressuscita apagado (só altera quem já está na
     lista). Retorna { produtos, alterados }. */
  function aplicarFotosExemplos(produtos) {
    const fotoPorChave = new Map(CATALOGO_EXEMPLOS.map(i => [i.chave, i.foto]));
    const fotoPorNome = new Map(CATALOGO_EXEMPLOS.map(i => [normalizarNome(i.nome), i.foto]));
    let alterados = 0;
    const novos = (produtos || []).map(p => {
      if (!p || p.fotoRemovida) return p;
      const ehExemplo = p.exemplo === true || p.chaveExemplo || /\(exemplo\)\s*$/i.test(p.nome || '');
      if (!ehExemplo) return p;
      if (p.foto && !/^exemplo:/i.test(p.foto)) return p; // foto do dono: não toca
      const foto = (p.chaveExemplo && fotoPorChave.get(p.chaveExemplo))
        || fotoPorNome.get(normalizarNome(p.nome))
        || fotoDoExemplo(p.nome);
      if (!foto || foto === p.foto) return p;
      alterados++;
      return { ...p, foto };
    });
    return { produtos: novos, alterados };
  }

  /* Sincronizar fotos (botão em Produtos): confere todos os produtos e põe
     a foto real do catálogo embutido, casando por chave do catálogo, nome
     exato normalizado (sem acento/caixa) ou padrão de marca/formato.
     Produto sem foto, com foto genérica antiga (exemplo:<outra>) ou foto
     quebrada ganha a certa. Foto colocada pelo dono (câmera/galeria/URL)
     é preservada, salvo forcarProprias. Como é uma ação explícita do dono,
     foto removida de propósito também volta. Retorna
     { produtos, resumo: { total, atualizados, jaCertos, preservadasProprias,
     semFoto: [{id, nome}] } } sem mutar a lista original. */
  function sincronizarFotosProdutos(produtos, opcoes) {
    const forcarProprias = !!(opcoes && opcoes.forcarProprias);
    const agora = (opcoes && opcoes.agora) || new Date().toISOString();
    const fotoPorChave = new Map(CATALOGO_EXEMPLOS.map(i => [i.chave, i.foto]));
    const fotoPorNome = new Map(CATALOGO_EXEMPLOS.map(i => [normalizarNome(i.nome), i.foto]));
    const resumo = { total: 0, atualizados: 0, jaCertos: 0, preservadasProprias: 0, semFoto: [] };
    const novos = (produtos || []).map(p => {
      if (!p) return p;
      resumo.total++;
      const fotoCatalogo = (p.chaveExemplo && fotoPorChave.get(p.chaveExemplo))
        || fotoPorNome.get(normalizarNome(p.nome))
        || fotoDoExemplo(p.nome);
      const fotoAtual = typeof p.foto === 'string' ? p.foto.trim() : '';
      const ehDoCatalogo = /^exemplo:/i.test(fotoAtual);
      const propriaValida = !!fotoAtual && !ehDoCatalogo && fotoValida(fotoAtual);
      if (!fotoCatalogo) {
        if (propriaValida) resumo.preservadasProprias++;
        else resumo.semFoto.push({ id: p.id, nome: p.nome || 'Produto sem nome' });
        return p;
      }
      if (fotoAtual === fotoCatalogo && !p.fotoRemovida) { resumo.jaCertos++; return p; }
      if (propriaValida && !forcarProprias) { resumo.preservadasProprias++; return p; }
      resumo.atualizados++;
      return { ...p, foto: fotoCatalogo, fotoRemovida: false, updatedAt: agora };
    });
    return { produtos: novos, resumo };
  }

  /* ---- Catálogo inicial (preços aproximados de Lauro de Freitas/BA,
     pesquisa de 21/12/2026 — fontes em precos-reais-lauro.md;
     estoque inicial zerado, editável) ---- */
  // [chave, nome, categoria, preço unidade, preço caixa, un/caixa, estoque, foto, novoNaVersao2]
  const CATALOGO_BRUTO = [
    ['cerveja-lata', 'Cerveja lata 350ml', 'Cervejas', 500, 5400, 12, 0, 'exemplo:cerveja-lata', 0],
    ['cerveja-long-neck', 'Cerveja long neck', 'Cervejas', 900, 9600, 12, 0, 'exemplo:cerveja-long-neck', 0],
    ['brahma-lata', 'Brahma lata 350ml', 'Cervejas', 500, 8800, 24, 0, 'exemplo:brahma-lata', 1],
    ['skol-lata', 'Skol lata 350ml', 'Cervejas', 500, 8800, 24, 0, 'exemplo:skol-lata', 1],
    ['itaipava-lata', 'Itaipava lata 350ml', 'Cervejas', 450, 7600, 24, 0, 'exemplo:itaipava-lata', 1],
    ['devassa-lata', 'Devassa lata 350ml', 'Cervejas', 500, 8200, 24, 0, 'exemplo:devassa-lata', 1],
    ['amstel-lata', 'Amstel lata 350ml', 'Cervejas', 550, 9200, 24, 0, 'exemplo:amstel-lata', 1],
    ['glacial-latao', 'Glacial latão 473ml', 'Cervejas', 550, 6000, 12, 0, 'exemplo:glacial-latao', 1],
    ['heineken-long-neck', 'Heineken long neck 330ml', 'Cervejas', 900, 9800, 12, 0, 'exemplo:heineken-long-neck', 1],
    ['budweiser-long-neck', 'Budweiser long neck 330ml', 'Cervejas', 800, 8000, 12, 0, 'exemplo:budweiser-long-neck', 1],
    ['corona-long-neck', 'Corona long neck 355ml', 'Cervejas', 1100, 10800, 12, 0, 'exemplo:corona-long-neck', 1],
    ['original-600', 'Original garrafa 600ml', 'Cervejas', 1200, 25200, 24, 0, 'exemplo:original-600', 1],
    ['antarctica-litrao', 'Antarctica litrão 1L', 'Cervejas', 1200, 12600, 12, 0, 'exemplo:antarctica-litrao', 1],
    ['cerveja-sem-alcool', 'Cerveja sem álcool lata 350ml', 'Cervejas', 600, 5800, 12, 0, 'exemplo:cerveja-sem-alcool', 1],
    ['refrigerante-lata', 'Refrigerante lata 350ml', 'Refrigerantes', 550, 5400, 12, 0, 'exemplo:refrigerante-lata', 0],
    ['refrigerante-2l', 'Refrigerante 2L', 'Refrigerantes', 1300, 7000, 6, 0, 'exemplo:refrigerante-2l', 0],
    ['coca-lata', 'Coca-Cola lata 350ml', 'Refrigerantes', 550, 5400, 12, 0, 'exemplo:coca-lata', 1],
    ['coca-2l', 'Coca-Cola 2L', 'Refrigerantes', 1400, 7200, 6, 0, 'exemplo:coca-2l', 1],
    ['guarana-lata', 'Guaraná Antarctica lata 350ml', 'Refrigerantes', 500, 4800, 12, 0, 'exemplo:guarana-lata', 1],
    ['guarana-2l', 'Guaraná Antarctica 2L', 'Refrigerantes', 1300, 6600, 6, 0, 'exemplo:guarana-2l', 1],
    ['fanta-2l', 'Fanta Laranja 2L', 'Refrigerantes', 1300, 6600, 6, 0, 'exemplo:fanta-2l', 1],
    ['sprite-2l', 'Sprite 2L', 'Refrigerantes', 1200, 6000, 6, 0, 'exemplo:sprite-2l', 1],
    ['pepsi-2l', 'Pepsi 2L', 'Refrigerantes', 1300, 6600, 6, 0, 'exemplo:pepsi-2l', 1],
    ['agua-500', 'Água mineral 500ml', 'Água e sucos', 300, 1800, 12, 0, 'exemplo:agua-500', 0],
    ['agua-15l', 'Água mineral 1,5L', 'Água e sucos', 500, 2400, 6, 0, 'exemplo:agua-15l', 1],
    ['agua-com-gas', 'Água com gás 500ml', 'Água e sucos', 400, 3600, 12, 0, 'exemplo:agua-com-gas', 1],
    ['agua-coco', 'Kero Coco 1L', 'Água e sucos', 1800, 9600, 6, 0, 'exemplo:agua-coco', 1],
    ['h2oh', 'H2OH 500ml', 'Água e sucos', 700, 6600, 12, 0, 'exemplo:h2oh', 1],
    ['suco-caixinha', 'Del Valle caixinha 1L', 'Água e sucos', 1200, 12000, 12, 0, 'exemplo:suco-caixinha', 1],
    ['suco-lata', 'Del Valle lata 290ml', 'Água e sucos', 600, 6000, 12, 0, 'exemplo:suco-lata', 1],
    ['energetico', 'Energético lata', 'Energéticos', 800, 8400, 12, 0, 'exemplo:energetico', 0],
    ['monster', 'Monster 473ml', 'Energéticos', 1400, 7800, 6, 0, 'exemplo:monster', 1],
    ['red-bull', 'Red Bull 250ml', 'Energéticos', 1200, 26400, 24, 0, 'exemplo:red-bull', 1],
    ['tnt', 'TNT Energy Drink 269ml', 'Energéticos', 800, 8400, 12, 0, 'exemplo:tnt', 1],
    ['isotonico', 'Gatorade 500ml', 'Energéticos', 800, 8400, 12, 0, 'exemplo:isotonico', 1],
    ['cachaca', 'Cachaça 51 1L', 'Destilados e vinhos', 2500, 27000, 12, 0, 'exemplo:cachaca', 1],
    ['vodka', 'Vodka Smirnoff 998ml', 'Destilados e vinhos', 5000, 54000, 12, 0, 'exemplo:vodka', 1],
    ['whisky', 'Whisky Johnnie Walker 1L', 'Destilados e vinhos', 11500, 0, 1, 0, 'exemplo:whisky', 1],
    ['gin', 'Gin Tanqueray 750ml', 'Destilados e vinhos', 12000, 0, 1, 0, 'exemplo:gin', 1],
    ['campari', 'Campari 998ml', 'Destilados e vinhos', 7000, 0, 1, 0, 'exemplo:campari', 1],
    ['aperol', 'Aperol 750ml', 'Destilados e vinhos', 7000, 0, 1, 0, 'exemplo:aperol', 1],
    ['vinho', 'Vinho Pérgola tinto suave 750ml', 'Destilados e vinhos', 3500, 38400, 12, 0, 'exemplo:vinho', 1],
    ['espumante', 'Espumante Salton 750ml', 'Destilados e vinhos', 5000, 54000, 12, 0, 'exemplo:espumante', 1],
    ['gelo-5kg', 'Gelo 5kg', 'Gelo e churrasco', 1200, 0, 1, 0, 'exemplo:gelo-5kg', 0],
    ['gelo-barra', 'Gelo em barra', 'Gelo e churrasco', 2500, 0, 1, 0, 'exemplo:gelo-barra', 1],
    ['gelo-saborizado', 'Gelo saborizado p/ drink', 'Gelo e churrasco', 600, 5000, 10, 0, 'exemplo:gelo-saborizado', 1],
    ['carvao-3kg', 'Carvão 3kg', 'Gelo e churrasco', 2000, 0, 1, 0, 'exemplo:carvao-3kg', 1],
    ['carvao-5kg', 'Carvão 5kg', 'Gelo e churrasco', 3200, 0, 1, 0, 'exemplo:carvao-5kg', 1],
    ['acendedor', 'Acendedor de churrasqueira', 'Gelo e churrasco', 1500, 0, 1, 0, 'exemplo:acendedor', 1],
    ['sal-grosso', 'Sal grosso 1kg', 'Gelo e churrasco', 500, 0, 1, 0, 'exemplo:sal-grosso', 1],
    ['espeto-bambu', 'Espeto de bambu pacote', 'Gelo e churrasco', 600, 0, 1, 0, 'exemplo:espeto-bambu', 1],
    ['copo-descartavel', 'Copo descartável pacote c/ 100', 'Gelo e churrasco', 800, 0, 1, 0, 'exemplo:copo-descartavel', 1],
    ['guardanapo', 'Guardanapo pacote', 'Gelo e churrasco', 400, 0, 1, 0, 'exemplo:guardanapo', 1],
    ['limao', 'Limão 1kg', 'Gelo e churrasco', 1000, 0, 1, 0, 'exemplo:limao', 1],
    ['amendoim-japones', 'Amendoim japonês pacote', 'Petiscos', 800, 8400, 12, 0, 'exemplo:amendoim-japones', 1],
    ['amendoim-torrado', 'Amendoim torrado pacote', 'Petiscos', 800, 8400, 12, 0, 'exemplo:amendoim-torrado', 1],
    ['castanha-caju', 'Castanha de caju pacote', 'Petiscos', 2000, 0, 1, 0, 'exemplo:castanha-caju', 1],
    ['torresmo', 'Torresmo pacote', 'Petiscos', 1200, 0, 1, 0, 'exemplo:torresmo', 1],
    ['pipoca', 'Pipoca de micro-ondas', 'Petiscos', 700, 7200, 12, 0, 'exemplo:pipoca', 1],
    ['batata-chips', 'Batata chips pacote', 'Petiscos', 1200, 12000, 12, 0, 'exemplo:batata-chips', 1],
    ['azeitona', 'Azeitona pote', 'Petiscos', 1500, 0, 1, 0, 'exemplo:azeitona', 1],
    ['palmito', 'Palmito pote', 'Petiscos', 2000, 0, 1, 0, 'exemplo:palmito', 1],
    ['queijo-coalho', 'Queijo coalho pacote', 'Petiscos', 3000, 0, 1, 0, 'exemplo:queijo-coalho', 1],
    ['linguica-calabresa', 'Linguiça calabresa 1kg', 'Petiscos', 3000, 0, 1, 0, 'exemplo:linguica-calabresa', 1],
    ['espetinho-congelado', 'Espetinho congelado pacote', 'Petiscos', 5000, 0, 1, 0, 'exemplo:espetinho-congelado', 1],
  ];
  /* Destilados e vinhos vendem por DOSE ou GARRAFA (não unidade/caixa).
     Valores iniciais editáveis: [preço da dose, doses por garrafa].
     Dose de destilado = 50ml; taça de vinho/espumante = 150ml. */
  const DOSES_CATALOGO = {
    'cachaca': [600, 20],    // Cachaça 51 1L — dose R$ 5,00
    'vodka': [1200, 20],     // Vodka Smirnoff 998ml — dose R$ 10,00
    'whisky': [1800, 20],    // Whisky Johnnie Walker 1L — dose R$ 15,00
    'gin': [2000, 15],       // Gin Tanqueray 750ml — dose R$ 15,00
    'campari': [1500, 20],   // Campari 998ml — dose R$ 12,00
    'aperol': [1500, 15],    // Aperol 750ml — dose R$ 12,00
    'vinho': [1200, 5],      // Vinho Pérgola 750ml — taça R$ 12,00
    'espumante': [1500, 5],  // Espumante Salton 750ml — taça R$ 15,00
  };
  const CATALOGO_EXEMPLOS = CATALOGO_BRUTO.map(([chave, nome, categoria, precoUnidade, precoCaixa, unidadesPorCaixa, estoque, foto, novo]) => {
    const dose = DOSES_CATALOGO[chave];
    return {
      chave, nome, categoria, precoUnidade, precoCaixa, unidadesPorCaixa, estoque, foto, novo: !!novo,
      ...(dose ? { precoDose: dose[0], precoGarrafa: precoUnidade, dosesPorGarrafa: dose[1] } : {}),
    };
  });
  const VERSAO_CATALOGO = 3;
  const CATEGORIAS_ORDEM = ['Cervejas', 'Refrigerantes', 'Água e sucos', 'Energéticos', 'Destilados e vinhos', 'Gelo e churrasco', 'Petiscos'];
  const CATEGORIA_ANTIGA = { 'Cerveja': 'Cervejas', 'Refrigerante': 'Refrigerantes', 'Água': 'Água e sucos', 'Energético': 'Energéticos', 'Gelo': 'Gelo e churrasco' };

  function normalizarNome(nome) {
    return String(nome || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase().replace(/\(exemplo\)\s*$/, '').replace(/\s+/g, ' ').trim();
  }

  /* Migração do catálogo: na primeira abertura após a atualização (versão < 2)
     entram só os produtos novos que ainda não existem (por chave ou nome igual,
     mesmo se o dono já cadastrou um produto próprio com esse nome). Os 7 antigos
     não são recriados, então exemplo apagado de propósito não volta; depois a
     versão fica gravada e apagar produto novo também não ressuscita. Preço,
     estoque e foto já editados não são tocados. */
  function aplicarCatalogoExemplos(produtos, versaoAtual, gerarId) {
    const lista = (produtos || []).slice();
    let alterados = 0;
    for (let i = 0; i < lista.length; i++) {
      const p = lista[i];
      if (p && (p.exemplo === true || /\(exemplo\)\s*$/i.test(p.nome || '')) && CATEGORIA_ANTIGA[p.categoria]) {
        lista[i] = { ...p, categoria: CATEGORIA_ANTIGA[p.categoria] };
        alterados++;
      }
    }
    if ((versaoAtual || 0) >= VERSAO_CATALOGO) return { produtos: lista, alterados, versao: versaoAtual };
    const chaves = new Set(lista.map(p => p && p.chaveExemplo).filter(Boolean));
    const nomes = new Set(lista.map(p => normalizarNome(p && p.nome)));
    for (const item of CATALOGO_EXEMPLOS) {
      if (!item.novo || DUPLICADOS_CATALOGO[item.chave]) continue;
      if (chaves.has(item.chave) || nomes.has(normalizarNome(item.nome))) continue;
      lista.push({
        id: gerarId(), chaveExemplo: item.chave, nome: item.nome, categoria: item.categoria,
        precoUnidade: item.precoUnidade, precoCaixa: item.precoCaixa,
        ...(item.precoDose ? {
          precoDose: item.precoDose, precoGarrafa: item.precoGarrafa,
          dosesPorGarrafa: item.dosesPorGarrafa,
        } : {}),
        unidadesPorCaixa: item.unidadesPorCaixa, estoque: item.estoque,
        codigoBarras: '', ativo: true, exemplo: true, foto: item.foto,
      });
      alterados++;
    }
    return { produtos: lista, alterados, versao: VERSAO_CATALOGO };
  }

  /* Migração: tira o sufixo "(exemplo)" do nome dos produtos do catálogo
     inicial de quem já abriu o sistema. Só mexe em produto do catálogo
     (chaveExemplo/exemplo) cujo nome ainda é exatamente o nome inicial;
     nome que o dono editou para outra coisa fica como está, produto próprio
     não é tocado e nada é recriado (apagado não volta). */
  function removerSufixoExemplo(produtos) {
    const nomePorChave = new Map(CATALOGO_EXEMPLOS.map(i => [i.chave, i.nome]));
    const nomesCatalogo = new Set(CATALOGO_EXEMPLOS.map(i => normalizarNome(i.nome)));
    let alterados = 0;
    const novos = (produtos || []).map(p => {
      if (!p || !/\(exemplo\)\s*$/i.test(p.nome || '')) return p;
      const baseNome = String(p.nome).replace(/\s*\(exemplo\)\s*$/i, '').trim();
      const doCatalogo = p.chaveExemplo
        ? nomePorChave.get(p.chaveExemplo) === baseNome
        : p.exemplo === true && nomesCatalogo.has(normalizarNome(baseNome));
      if (!doCatalogo) return p;
      alterados++;
      return { ...p, nome: baseNome };
    });
    return { produtos: novos, alterados };
  }


  /* ---- Dose e garrafa em destilados e vinhos ---- */
  function padraoDoseProduto(produto) {
    const porChave = produto.chaveExemplo && DOSES_CATALOGO[produto.chaveExemplo];
    if (porChave) return { precoDose: porChave[0], dosesPorGarrafa: porChave[1] };
    const nome = normalizarNome(produto.nome);
    const porNome = CATALOGO_EXEMPLOS.find(i => i.precoDose && normalizarNome(i.nome) === nome);
    if (porNome) return { precoDose: porNome.precoDose, dosesPorGarrafa: porNome.dosesPorGarrafa };
    const doses = /vinho|espumante|champagne/.test(nome) ? 5
      : /750\s*ml/.test(nome) ? 15 : 20;
    return { precoDose: 1000, dosesPorGarrafa: doses };
  }
  /* Migração: produto de Destilados e vinhos ganha preço da dose, preço da
     garrafa e doses por garrafa. Preço da garrafa nasce do preço da unidade
     que já estava cadastrado (editado pelo dono é mantido); dose e doses só
     entram se ainda não existirem. precoUnidade fica espelhando a garrafa
     para aparelho antigo não quebrar. Não carimba updatedAt: a migração roda
     de novo após o merge, então edição mais nova do outro aparelho não perde. */
  function aplicarDoseGarrafa(produtos) {
    let alterados = 0;
    const novos = (produtos || []).map(p => {
      if (!p || !ehDestilado(p)) return p;
      const padrao = padraoDoseProduto(p);
      const precoGarrafa = p.precoGarrafa || p.precoUnidade || 0;
      const precoDose = p.precoDose || padrao.precoDose;
      const doses = Math.max(1, Math.floor(p.dosesPorGarrafa || padrao.dosesPorGarrafa || 1));
      if (p.precoGarrafa === precoGarrafa && p.precoDose === precoDose
        && p.dosesPorGarrafa === doses && p.precoUnidade === precoGarrafa) return p;
      alterados++;
      return { ...p, precoGarrafa, precoDose, dosesPorGarrafa: doses, precoUnidade: precoGarrafa };
    });
    return { produtos: novos, alterados };
  }
  /* Conta aberta antiga com destilado em "unidade"/"caixa" vira garrafa,
     sem mudar o total: unidade já era a garrafa; caixa vira as garrafas
     dela, com o preço da caixa dividido pelas garrafas. */
  function migrarItensDoseGarrafa(estado) {
    const porId = new Map((estado.produtos || []).map(p => [p.id, p]));
    let alterados = 0;
    const converterItens = itens => (itens || []).map(item => {
      const produto = porId.get(item.produtoId);
      const destilado = ehDestilado(produto) || ehDestilado(item);
      if (!destilado || item.tipo === 'dose' || item.tipo === 'garrafa') return item;
      alterados++;
      if (item.tipo === 'caixa') {
        const garrafas = Math.max(1, item.unidadesPorCaixa || 1);
        return {
          ...item, tipo: 'garrafa', quantidade: (item.quantidade || 0) * garrafas,
          precoUnitario: Math.round((item.precoUnitario || 0) / garrafas),
          dosesPorGarrafa: dosesPorGarrafaDe(produto || item),
        };
      }
      return { ...item, tipo: 'garrafa', dosesPorGarrafa: dosesPorGarrafaDe(produto || item) };
    });
    const converterContas = contas => {
      const saida = {};
      for (const [n, conta] of Object.entries(contas || {})) {
        saida[n] = { ...conta, itens: converterItens(conta.itens) };
      }
      return saida;
    };
    return {
      estado: { ...estado, mesas: converterContas(estado.mesas), balcoes: converterContas(estado.balcoes) },
      alterados,
    };
  }

  /* ---- Limpeza de duplicados do catálogo ---- */
  // Genéricos que duplicam os de marca (mesmo formato vendável): saem do
  // catálogo e o estoque editado deles é somado no produto de marca que fica.
  const DUPLICADOS_CATALOGO = {
    'cerveja-lata': 'brahma-lata',
    'cerveja-long-neck': 'heineken-long-neck',
    'refrigerante-lata': 'coca-lata',
    'refrigerante-2l': 'guarana-2l',
    'energetico': 'tnt',
  };
  const RENOMEADOS_CATALOGO = {
    'cachaca': 'Cachaça 51 1L', 'whisky': 'Whisky Johnnie Walker 1L',
    'gin': 'Gin Tanqueray 750ml', 'vinho': 'Vinho Pérgola tinto suave 750ml',
    'espumante': 'Espumante Salton 750ml', 'isotonico': 'Gatorade 500ml',
    'agua-coco': 'Kero Coco 1L', 'suco-caixinha': 'Del Valle caixinha 1L',
    'suco-lata': 'Del Valle lata 290ml',
  };
  const NOMES_ANTIGOS_CATALOGO = {
    'cachaca': 'Cachaça 1L', 'whisky': 'Whisky 1L', 'gin': 'Gin 750ml',
    'vinho': 'Vinho tinto suave 750ml', 'espumante': 'Espumante 750ml',
    'isotonico': 'Isotônico 500ml', 'agua-coco': 'Água de coco 1L',
    'suco-caixinha': 'Suco de caixinha 1L', 'suco-lata': 'Suco lata 290ml',
  };

  /* Remove duplicados do catálogo e funde duplicado exato (mesmo nome
     normalizado) criado pelo dono. Estoque editado do duplicado soma no que
     fica; preço/foto editados pelo dono são preservados; itens em mesas e
     comandas são remapeados sem mudar nome/preço/total da conta; vendas
     antigas não mudam. Tombstone em apagados.produtos impede ressurreição. */
  function limparDuplicados(estado, agoraISO) {
    const agora = agoraISO || new Date().toISOString();
    const produtos = (estado.produtos || []).map(p => ({ ...p }));
    const porChave = new Map(produtos.filter(p => p.chaveExemplo).map(p => [p.chaveExemplo, p]));
    const inicialPorChave = new Map(CATALOGO_EXEMPLOS.map(i => [i.chave, i]));
    const removidos = [];
    const remapear = new Map(); // id removido -> id que fica
    const removidosIds = new Set();

    const fundir = (duplicado, fica, motivo) => {
      if (!duplicado || !fica || duplicado.id === fica.id || removidosIds.has(duplicado.id)) return;
      const inicial = inicialPorChave.get(duplicado.chaveExemplo);
      const estoqueEditado = !inicial || (duplicado.estoque || 0) !== inicial.estoque;
      if (estoqueEditado) fica.estoque = (fica.estoque || 0) + (duplicado.estoque || 0);
      const inicialFica = inicialPorChave.get(fica.chaveExemplo);
      const precoFicaEditado = inicialFica && (fica.precoUnidade !== inicialFica.precoUnidade || fica.precoCaixa !== inicialFica.precoCaixa);
      const precoDupEditado = inicial && (duplicado.precoUnidade !== inicial.precoUnidade || duplicado.precoCaixa !== inicial.precoCaixa);
      if (precoDupEditado && !precoFicaEditado) {
        fica.precoUnidade = duplicado.precoUnidade; fica.precoCaixa = duplicado.precoCaixa;
      }
      if (duplicado.foto && !/^exemplo:/i.test(duplicado.foto) && (!fica.foto || /^exemplo:/i.test(fica.foto))) {
        fica.foto = duplicado.foto; delete fica.fotoRemovida;
      }
      fica.updatedAt = agora;
      removidosIds.add(duplicado.id);
      remapear.set(duplicado.id, fica.id);
      removidos.push({ nome: duplicado.nome, fundidoEm: fica.nome, motivo });
    };

    for (const [chaveDup, chaveFica] of Object.entries(DUPLICADOS_CATALOGO)) {
      fundir(porChave.get(chaveDup), porChave.get(chaveFica), 'genérico duplicado do de marca');
    }
    // Duplicado exato de nome (criação do dono ou cópia): fica o primeiro.
    const porNome = new Map();
    for (const p of produtos) {
      if (removidosIds.has(p.id)) continue;
      const chaveNome = normalizarNome(p.nome);
      if (!chaveNome) continue;
      const existente = porNome.get(chaveNome);
      if (existente) fundir(p, existente, 'nome duplicado exato');
      else porNome.set(chaveNome, p);
    }
    // Renomeia genérico único para a marca da foto, se o nome ainda é o inicial.
    for (const p of produtos) {
      if (removidosIds.has(p.id)) continue;
      const novoNome = p.chaveExemplo && RENOMEADOS_CATALOGO[p.chaveExemplo];
      if (novoNome && p.nome === NOMES_ANTIGOS_CATALOGO[p.chaveExemplo]) { p.nome = novoNome; p.updatedAt = agora; }
    }
    const remapearItens = itens => (itens || []).map(item =>
      remapear.has(item.produtoId) ? { ...item, produtoId: remapear.get(item.produtoId) } : item);
    const remapearContas = contas => {
      const saida = {};
      for (const [n, conta] of Object.entries(contas || {})) {
        const itens = remapearItens(conta.itens);
        saida[n] = JSON.stringify(itens) !== JSON.stringify(conta.itens || [])
          ? { ...conta, itens, atualizadoEm: agora } : conta;
      }
      return saida;
    };
    const apagados = { ...(estado.apagados || {}), produtos: { ...((estado.apagados || {}).produtos || {}) } };
    for (const id of removidosIds) apagados.produtos[id] = agora;
    return {
      estado: {
        ...estado,
        produtos: produtos.filter(p => !removidosIds.has(p.id)),
        mesas: remapearContas(estado.mesas),
        balcoes: remapearContas(estado.balcoes),
        apagados,
      },
      removidos,
    };
  }

  /* ---- Limpeza de vendas ---- */
  /* Zera o histórico: remove vendas fechadas até `agora`, devolve ao estoque
     o que elas baixaram (cancelada já devolveu) e grava o marco
     vendasLimpeza. O merge usa o marco para venda antiga não voltar de
     outro aparelho; venda nova depois do marco entra normal. Produtos
     alterados ganham updatedAt para a devolução vencer no merge e não
     devolver duas vezes (merge escolhe uma versão do produto). */
  function limparVendas(estado, agoraISO) {
    const agora = agoraISO || new Date().toISOString();
    const vendas = estado.vendas || [];
    const removidas = vendas.filter(v => String(v.fechadaEm || '') <= agora);
    const restantes = vendas.filter(v => String(v.fechadaEm || '') > agora);
    let produtos = (estado.produtos || []).map(p => ({ ...p }));
    if (estado.config && estado.config.controlarEstoque !== false) {
      const itens = removidas.filter(v => !v.cancelada).flatMap(v => v.itens || []);
      const antes = new Map(produtos.map(p => [p.id, p.estoque || 0]));
      produtos = movimentarEstoque(produtos, itens, +1);
      for (const p of produtos) if ((p.estoque || 0) !== antes.get(p.id)) p.updatedAt = agora;
    }
    const apagados = { ...(estado.apagados || {}), vendas: { ...((estado.apagados || {}).vendas || {}) } };
    for (const v of removidas) apagados.vendas[v.id] = agora;
    return {
      estado: {
        ...estado, produtos, vendas: restantes, apagados,
        vendasLimpeza: { em: agora, ate: agora },
        limpezaVendasInicialFeita: true,
      },
      removidas: removidas.length,
    };
  }


  /* ---- Preços reais de Lauro + estoque zerado (migração única) ----
     Pedido do dono em 21/12/2026: zerar o estoque de tudo e trocar os
     preços iniciais pelos preços aproximados praticados em Lauro de
     Freitas/BA (fontes em precos-reais-lauro.md). Roda uma vez e grava
     o marco precosReaisLauro: depois disso, estoque que o dono cadastrar
     e preço que ele ajustar não são mais tocados. Produto criado pelo
     dono mantém o preço dele — só o estoque zera. Vendas, contas
     abertas, usuários e configurações não são tocados. Cada produto
     ganha migracaoPrecosEm para o merge não deixar aparelho desatualizado
     ressuscitar estoque/preço antigo. */
  function itemCatalogoDoProduto(produto) {
    if (!produto) return null;
    if (produto.chaveExemplo) {
      return CATALOGO_EXEMPLOS.find(i => i.chave === produto.chaveExemplo) || null;
    }
    if (produto.exemplo === true) {
      const nome = normalizarNome(produto.nome);
      return CATALOGO_EXEMPLOS.find(i => normalizarNome(i.nome) === nome) || null;
    }
    return null;
  }
  function aplicarPrecoRealProduto(produto, agora) {
    const item = itemCatalogoDoProduto(produto);
    const novo = { ...produto, estoque: 0, migracaoPrecosEm: agora, updatedAt: agora };
    if (!item) return novo;
    novo.precoUnidade = item.precoUnidade;
    novo.precoCaixa = item.precoCaixa;
    novo.unidadesPorCaixa = item.unidadesPorCaixa;
    if (item.precoDose) {
      novo.precoDose = item.precoDose;
      novo.precoGarrafa = item.precoGarrafa;
      novo.dosesPorGarrafa = item.dosesPorGarrafa;
      novo.precoUnidade = item.precoGarrafa;
    }
    return novo;
  }
  function aplicarPrecosReaisEstoqueZero(estado, agoraISO) {
    if (estado.precosReaisLauro && estado.precosReaisLauro.versao >= 1) {
      return { estado, alterados: 0, precosAlterados: 0, jaAplicada: true };
    }
    const agora = agoraISO || new Date().toISOString();
    let precosAlterados = 0;
    const produtos = (estado.produtos || []).map(p => {
      const novo = aplicarPrecoRealProduto(p, agora);
      if (itemCatalogoDoProduto(p)
        && (novo.precoUnidade !== p.precoUnidade || novo.precoCaixa !== p.precoCaixa
          || novo.precoDose !== p.precoDose || novo.precoGarrafa !== p.precoGarrafa)) {
        precosAlterados++;
      }
      return novo;
    });
    return {
      estado: {
        ...estado,
        produtos,
        precosReaisLauro: {
          versao: 1, em: agora,
          fonte: 'Preços aproximados de Lauro de Freitas/BA, pesquisa de 21/12/2026 (precos-reais-lauro.md)',
        },
      },
      alterados: produtos.length,
      precosAlterados,
      jaAplicada: false,
    };
  }

  /* ---- Limpar conta aberta (balcão/mesa) com log de quem limpou ----
     Limpar apaga os itens lançados e libera o balcão/mesa, sem gerar
     venda. Estoque NÃO muda: ele só baixa quando a venda fecha
     (concluirVenda), então conta aberta limpa não devolve nem baixa.
     Cada limpeza vira um registro em limpezasContas (quem, quando,
     onde, cliente, itens e total), sincronizado entre aparelhos. */
  const MAX_LOG_LIMPEZAS = 500;
  function limparConta(estado, opcoes) {
    const opts = opcoes || {};
    const origem = opts.origem === 'mesa' ? 'mesa' : 'balcao';
    const numero = Number(opts.numero);
    const colecao = origem === 'mesa' ? (estado.mesas || {}) : (estado.balcoes || {});
    const conta = colecao[numero];
    if (!conta) return { estado, log: null };
    const itens = JSON.parse(JSON.stringify(conta.itens || []));
    const taxa = origem === 'mesa'
      ? ((estado.config || {}).taxaServicoPercentual || 0) : 0;
    const total = calcularConta(itens, { taxaServicoPercentual: taxa }).total;
    const log = {
      id: opts.id || ('limpeza-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8)),
      em: opts.agoraISO || new Date().toISOString(),
      origem, numero,
      cliente: String(conta.nome || '').trim(),
      itens,
      quantidadeItens: itens.reduce((soma, i) => soma + (i.quantidade || 0), 0),
      total,
      usuarioNome: String(opts.usuarioNome || '').trim(),
      usuarioEmail: String(opts.usuarioEmail || '').trim(),
      papel: opts.papel || '',
    };
    const novaColecao = { ...colecao };
    delete novaColecao[numero];
    const novoEstado = {
      ...estado,
      [origem === 'mesa' ? 'mesas' : 'balcoes']: novaColecao,
      limpezasContas: [log, ...(estado.limpezasContas || [])].slice(0, MAX_LOG_LIMPEZAS),
    };
    return { estado: novoEstado, log };
  }
  function mesclarLimpezas(local, remoto) {
    const porId = new Map();
    for (const fonte of [remoto || [], local || []]) {
      for (const log of fonte) {
        if (log && log.id && !porId.has(log.id)) porId.set(log.id, log);
      }
    }
    return [...porId.values()]
      .sort((a, b) => String(b.em || '').localeCompare(String(a.em || '')))
      .slice(0, MAX_LOG_LIMPEZAS);
  }

  /* Seção antiga de clientes: mantida só para o merge de sincronização
     com aparelhos em versão anterior não quebrar. Não é mais mostrada
     nem alimentada — o pedido de nome é só digitar. */
  function chaveCliente(nome) { return normalizarNome(nome); }
  function mesclarClientes(local, remoto) {
    const porChave = new Map();
    for (const fonte of [remoto || [], local || []]) {
      for (const c of fonte) {
        const limpo = String((c && c.nome) || '').replace(/\s+/g, ' ').trim();
        if (!limpo) continue;
        const chave = chaveCliente(limpo);
        const atual = porChave.get(chave);
        if (!atual) {
          porChave.set(chave, {
            nome: limpo, compras: c.compras || 0,
            ultimaCompraEm: c.ultimaCompraEm || '', atualizadoEm: c.atualizadoEm || '',
          });
          continue;
        }
        if (String(c.atualizadoEm || '') >= String(atual.atualizadoEm || '')) atual.nome = limpo;
        atual.compras = Math.max(atual.compras || 0, c.compras || 0);
        if (String(c.ultimaCompraEm || '') > String(atual.ultimaCompraEm || '')) {
          atual.ultimaCompraEm = c.ultimaCompraEm;
        }
        if (String(c.atualizadoEm || '') > String(atual.atualizadoEm || '')) {
          atual.atualizadoEm = c.atualizadoEm;
        }
      }
    }
    return [...porChave.values()];
  }

  /* ---- Sincronização sem perda: merge por entidade ---- */
  function tsDe(item, campos, reserva) {
    for (const campo of campos) {
      const v = item && item[campo];
      if (v) { const t = Date.parse(v); if (Number.isFinite(t)) return t; }
    }
    return reserva || 0;
  }
  function unirApagados(a, b) {
    const saida = {};
    for (const fonte of [a || {}, b || {}]) {
      for (const [id, ts] of Object.entries(fonte)) {
        if (!saida[id] || String(ts) > String(saida[id])) saida[id] = ts;
      }
    }
    return saida;
  }
  function mesclarLista(local, remoto, tsLocal, tsRemoto, apagados, camposTs, desempate) {
    const porId = new Map();
    const considerar = (item, reserva) => {
      if (!item || !item.id) return;
      const ts = tsDe(item, camposTs, reserva);
      const atual = porId.get(item.id);
      if (!atual || ts > atual.ts || (ts === atual.ts && desempate && desempate(item, atual.item))) {
        porId.set(item.id, { item, ts });
      }
    };
    (remoto || []).forEach(i => considerar(i, tsRemoto));
    (local || []).forEach(i => considerar(i, tsLocal));
    const saida = [];
    for (const { item, ts } of porId.values()) {
      const apagadoEm = apagados[item.id] ? Date.parse(apagados[item.id]) : 0;
      if (apagadoEm && apagadoEm >= ts) continue; // apagado depois da última edição: não volta
      saida.push(item);
    }
    return saida;
  }
  function estadoVazio(estado) {
    if (!estado || typeof estado !== 'object') return true;
    const temProdutos = Array.isArray(estado.produtos) && estado.produtos.length > 0;
    const temVendas = Array.isArray(estado.vendas) && estado.vendas.length > 0;
    const temMesas = estado.mesas && Object.keys(estado.mesas).length > 0;
    const temBalcoes = estado.balcoes && Object.keys(estado.balcoes).length > 0;
    const temApagados = estado.apagados && (
      Object.keys(estado.apagados.produtos || {}).length > 0 ||
      Object.keys(estado.apagados.mesas || {}).length > 0 ||
      Object.keys(estado.apagados.balcoes || {}).length > 0);
    const temClientes = Array.isArray(estado.clientes) && estado.clientes.length > 0;
    const temLimpezas = Array.isArray(estado.limpezasContas) && estado.limpezasContas.length > 0;
    const temUsuariosLocais = Array.isArray(estado.usuariosLocais) && estado.usuariosLocais.length > 0;
    return !temProdutos && !temVendas && !temMesas && !temBalcoes && !temClientes && !temLimpezas && !temUsuariosLocais && !temApagados && !estado.vendasLimpeza && !estado.precosReaisLauro;
  }
  /* Une o estado deste aparelho com o da nuvem sem apagar nada:
     produtos/vendas/mesas são unidos por id, a edição mais nova de cada um
     vence, exclusões têm registro (apagados) para não ressuscitar e venda
     nunca some. Estado vazio/corrompido de um lado não apaga o outro. */
  function mesclarEstados(local, remoto) {
    if (estadoVazio(remoto)) return local;
    if (estadoVazio(local)) return remoto;
    const tsLocal = tsDe(local, ['atualizadoEm'], 0);
    const tsRemoto = tsDe(remoto, ['atualizadoEm'], 0);
    const apagados = {
      produtos: unirApagados(local.apagados && local.apagados.produtos, remoto.apagados && remoto.apagados.produtos),
      mesas: unirApagados(local.apagados && local.apagados.mesas, remoto.apagados && remoto.apagados.mesas),
      balcoes: unirApagados(local.apagados && local.apagados.balcoes, remoto.apagados && remoto.apagados.balcoes),
      vendas: unirApagados(local.apagados && local.apagados.vendas, remoto.apagados && remoto.apagados.vendas),
      usuariosLocais: unirApagados(local.apagados && local.apagados.usuariosLocais, remoto.apagados && remoto.apagados.usuariosLocais),
    };
    const limpezaLocal = local.vendasLimpeza && local.vendasLimpeza.ate || '';
    const limpezaRemota = remoto.vendasLimpeza && remoto.vendasLimpeza.ate || '';
    const vendasLimpeza = limpezaLocal >= limpezaRemota ? local.vendasLimpeza : remoto.vendasLimpeza;
    let produtos = mesclarLista(local.produtos, remoto.produtos, tsLocal, tsRemoto,
      apagados.produtos, ['updatedAt', 'atualizadoEm']);
    // Aparelho antigo pode vencer no merge sem os campos de dose/garrafa:
    // completa a partir da outra versão em vez de voltar ao preço inicial.
    const versoesProduto = new Map();
    for (const p of [...(remoto.produtos || []), ...(local.produtos || [])]) {
      if (p && p.id && (p.precoDose || p.precoGarrafa || p.dosesPorGarrafa)) versoesProduto.set(p.id, p);
    }
    produtos = produtos.map(p => {
      const outra = versoesProduto.get(p.id);
      if (!outra || outra === p || !ehDestilado(p)) return p;
      const completo = { ...p };
      if (!completo.precoDose && outra.precoDose) completo.precoDose = outra.precoDose;
      if (!completo.precoGarrafa && outra.precoGarrafa) completo.precoGarrafa = outra.precoGarrafa;
      if (!completo.dosesPorGarrafa && outra.dosesPorGarrafa) completo.dosesPorGarrafa = outra.dosesPorGarrafa;
      return completo;
    });
    // Marco dos preços reais/estoque zerado: o mais novo dos dois lados.
    // Se só um lado já migrou, produto sem o carimbo veio de aparelho
    // desatualizado: força estoque zero e preço real para o estoque e o
    // preço antigo não ressuscitarem. Com os dois lados migrados, edição
    // posterior do dono (estoque cadastrado, preço ajustado) é mantida.
    const marcoLocal = local.precosReaisLauro || null;
    const marcoRemoto = remoto.precosReaisLauro || null;
    const precosReaisLauro = !marcoLocal ? marcoRemoto
      : !marcoRemoto ? marcoLocal
        : (String(marcoLocal.em || '') >= String(marcoRemoto.em || '') ? marcoLocal : marcoRemoto);
    if (precosReaisLauro && (!marcoLocal || !marcoRemoto)) {
      produtos = produtos.map(p => p.migracaoPrecosEm
        ? p : aplicarPrecoRealProduto(p, precosReaisLauro.em));
    }
    let vendas = mesclarLista(local.vendas, remoto.vendas, tsLocal, tsRemoto, apagados.vendas,
      ['updatedAt', 'canceladaEm', 'fechadaEm'],
      (novo, atual) => !!novo.cancelada && !atual.cancelada);
    if (vendasLimpeza && vendasLimpeza.ate) {
      vendas = vendas.filter(v => String(v.fechadaEm || '') > vendasLimpeza.ate);
    }
    vendas.sort((a, b) => String(b.fechadaEm || '').localeCompare(String(a.fechadaEm || '')));
    // Contas abertas por número (mesas e comandas do balcão): cada número
    // é uma conta separada; a edição mais nova de cada uma vence e conta
    // fechada/cancelada (apagados) não ressuscita.
    const contaVazia = c => !c || (!(c.itens || []).length && !String(c.nome || '').trim());
    const mesclarContas = (contasLocal, contasRemoto, apagadas) => {
      const saida = {};
      const numeros = new Set([...Object.keys(contasLocal || {}), ...Object.keys(contasRemoto || {})]);
      for (const n of numeros) {
        const cl = (contasLocal || {})[n];
        const cr = (contasRemoto || {})[n];
        const tl = cl ? tsDe(cl, ['atualizadoEm', 'abertaEm'], tsLocal) : -1;
        const tr = cr ? tsDe(cr, ['atualizadoEm', 'abertaEm'], tsRemoto) : -1;
        /* Conta vazia criada só de abrir a tela num aparelho ocioso
           ganhava carimbo novo e apagava a conta com itens do outro
           aparelho (24/12/2026). Vazia nunca vence conta ocupada;
           fechar/limpar apaga a conta e deixa tombstone, não vazia. */
        const escolhida = contaVazia(cl) && !contaVazia(cr) ? cr
          : contaVazia(cr) && !contaVazia(cl) ? cl
          : tl >= tr ? cl : cr;
        const tsEscolhida = Math.max(tl, tr);
        const apagadaEm = apagadas[n] ? Date.parse(apagadas[n]) : 0;
        if (escolhida && !(apagadaEm && apagadaEm >= tsEscolhida)) saida[n] = escolhida;
      }
      return saida;
    };
    const mesas = mesclarContas(local.mesas, remoto.mesas, apagados.mesas);
    const balcoes = mesclarContas(local.balcoes, remoto.balcoes, apagados.balcoes);
    // Caixa do dia por data: edição mais nova de cada dia vence.
    const caixaDias = {};
    for (const data of new Set([...Object.keys(local.caixaDias || {}),
                                 ...Object.keys(remoto.caixaDias || {})])) {
      const cl = (local.caixaDias || {})[data];
      const cr = (remoto.caixaDias || {})[data];
      const tl = cl ? tsDe(cl, ['atualizadoEm'], tsLocal) : -1;
      const tr = cr ? tsDe(cr, ['atualizadoEm'], tsRemoto) : -1;
      caixaDias[data] = tl >= tr ? cl : cr;
    }
    const cfgLocalTs = tsDe(local, ['configAtualizadoEm'], tsLocal);
    const cfgRemotoTs = tsDe(remoto, ['configAtualizadoEm'], tsRemoto);
    const config = cfgLocalTs >= cfgRemotoTs ? (local.config || {}) : (remoto.config || {});
    return {
      ...local,
      config,
      configAtualizadoEm: new Date(Math.max(cfgLocalTs, cfgRemotoTs) || Date.now()).toISOString(),
      produtos, mesas, balcoes, vendas, apagados, vendasLimpeza, caixaDias, precosReaisLauro,
      clientes: mesclarClientes(local.clientes, remoto.clientes),
      limpezasContas: mesclarLimpezas(local.limpezasContas, remoto.limpezasContas),
      usuariosLocais: mesclarUsuariosLocais(local.usuariosLocais, remoto.usuariosLocais, apagados.usuariosLocais, tsLocal, tsRemoto),
      limpezaVendasInicialFeita: !!(local.limpezaVendasInicialFeita || remoto.limpezaVendasInicialFeita),
      catalogoVersao: Math.max(local.catalogoVersao || 0, remoto.catalogoVersao || 0),
      atualizadoEm: new Date(Math.max(tsLocal, tsRemoto) || Date.now()).toISOString(),
    };
  }

  /* Payload de gravação conforme o papel (24/12/2026): o banco recusava
     a gravação INTEIRA do Caixa/Garçom quando uma seção fora da permissão
     (config do aparelho novo, foto de produto, usuariosLocais) diferia da
     nuvem — mesas e balcão lançados nunca subiam, e o erro periódico era
     silencioso. Agora as seções proibidas vão copiadas da nuvem fresca:
     quem não pode alterar simplesmente não altera, e o resto sincroniza.
     Caixa em produtos: cadastro da nuvem, só o estoque deste aparelho. */
  const SECOES_SYNC = ['config','configAtualizadoEm','produtos','mesas','balcoes',
    'vendas','caixaDias','vendasLimpeza','limpezaVendasInicialFeita','clientes',
    'limpezasContas','usuariosLocais','precosReaisLauro'];
  const SECOES_POR_PAPEL = {
    garcom: ['mesas','balcoes','clientes','limpezasContas'],
    estoque: ['produtos'],
    caixa: ['mesas','balcoes','vendas','caixaDias','clientes','limpezasContas',
      'vendasLimpeza','limpezaVendasInicialFeita'],
  };
  function prepararPayloadSync(estadoLocal, fresco, papel) {
    const payload = JSON.parse(JSON.stringify(estadoLocal || {}));
    if (!fresco || papel === 'admin' || !(papel in SECOES_POR_PAPEL)) return payload;
    const permitidas = SECOES_POR_PAPEL[papel];
    for (const secao of SECOES_SYNC) {
      if (permitidas.includes(secao)) continue;
      if (secao === 'produtos' && papel === 'caixa') {
        const estoqueLocal = new Map((estadoLocal.produtos || []).map(x => [x.id, x.estoque]));
        payload.produtos = (fresco.produtos || []).map(x =>
          estoqueLocal.has(x.id) ? { ...x, estoque: estoqueLocal.get(x.id) } : x);
      } else if (secao in fresco) {
        payload[secao] = JSON.parse(JSON.stringify(fresco[secao]));
      } else {
        delete payload[secao];
      }
    }
    return payload;
  }

  return {
    METODOS, CATEGORIA_DESTILADOS, DOSES_CATALOGO, ehDestilado, tipoPadraoProduto,
    normalizarTipoItem, rotuloTipoItem, detalheLancado, formatarNumero, formatarEstoque,
    estoqueBaixoProduto, paraCentavos, formatarReais, precoItem, criarItem, totalItem,
    FOTOS_EXEMPLOS, fotoDoExemplo, fotoValida, aplicarFotosExemplos, sincronizarFotosProdutos,
    subtotalItens, unidadesDoItem, calcularConta, dividirIgual, totalPagamentos,
    saldoRestante, troco, movimentarEstoque, estoqueInsuficiente, resumoDia,
    dataLocalISO, diaAnteriorISO, relatorioDia, csvRelatorioDia,
    crc16, payloadPix, CATALOGO_EXEMPLOS, VERSAO_CATALOGO, CATEGORIAS_ORDEM,
    normalizarNome, aplicarCatalogoExemplos, removerSufixoExemplo, aplicarDoseGarrafa,
    migrarItensDoseGarrafa, estadoVazio, mesclarEstados, prepararPayloadSync,
    DUPLICADOS_CATALOGO, limparDuplicados, limparVendas, aplicarPrecosReaisEstoqueZero,
    PAPEIS, PERMISSOES, pode, nomePapel, rotuloOrigem, abasDoPapel,
    validarNovoConvite, transicaoUsuarioValida,
    PAPEIS_LOCAIS, chaveUsuarioLocal, validarNovoUsuarioLocal, registroUsuarioLocal,
    encontrarUsuarioLocal, autenticarUsuarioLocal, precisaTelaAcessoLocal, protecaoUsuarioLocal, validarTrocaSenha, planoLogoff, mesclarUsuariosLocais,
    hashUsuarioLocalValido, usuarioLocalPrecisaRedefinir, assinaturaUsuariosLocais,
    interpretarMeuAcesso, diagnosticoAcesso, estadoSecaoUsuarios, mensagemErroAcesso,
    resumoCaixaDia, maisVendidosIds,
    chaveCliente, mesclarClientes, limparConta, mesclarLimpezas,
  };
});
