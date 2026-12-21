-- Império das Bebidas — usuários, papéis e sincronização da equipe
-- Rodar UMA vez no SQL Editor do projeto Supabase "distribuidora-bebidas"
-- (o projeto separado do CRM). É idempotente: pode rodar de novo sem apagar nada.
--
-- Modelo:
--   bebidas_empresas       -> a empresa (uma por dono)
--   bebidas_membros        -> quem usa o sistema e com qual papel
--   bebidas_convites       -> convite por código que o administrador gera
--   bebidas_empresa_state  -> os dados compartilhados da empresa (produtos,
--                             mesas, comandas, vendas, configurações)
-- Papéis: admin (tudo), caixa (balcão/mesas/fechar/relatório),
--         garcom (só lança), estoque (produtos/estoque), consulta (só relatório).

-- Tabela antiga (um dono só) continua existindo para não perder nada.
create table if not exists public.bebidas_state (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.bebidas_state enable row level security;
drop policy if exists "bebidas dono le" on public.bebidas_state;
drop policy if exists "bebidas dono insere" on public.bebidas_state;
drop policy if exists "bebidas dono atualiza" on public.bebidas_state;
create policy "bebidas dono le" on public.bebidas_state
  for select to authenticated using (auth.uid() = owner_id);
create policy "bebidas dono insere" on public.bebidas_state
  for insert to authenticated with check (auth.uid() = owner_id);
create policy "bebidas dono atualiza" on public.bebidas_state
  for update to authenticated using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

create table if not exists public.bebidas_empresas (
  id uuid primary key default gen_random_uuid(),
  dono_id uuid not null unique references auth.users(id) on delete cascade,
  nome text not null default 'Império das Bebidas',
  criado_em timestamptz not null default now()
);

create table if not exists public.bebidas_membros (
  empresa_id uuid not null references public.bebidas_empresas(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null default '',
  nome text not null default '',
  papel text not null default 'garcom'
    check (papel in ('admin','caixa','garcom','estoque','consulta')),
  status text not null default 'pendente'
    check (status in ('ativo','pendente','desativado')),
  ultimo_acesso timestamptz,
  criado_em timestamptz not null default now(),
  primary key (empresa_id, user_id)
);

create table if not exists public.bebidas_convites (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.bebidas_empresas(id) on delete cascade,
  email text not null default '',
  nome text not null default '',
  papel text not null default 'garcom'
    check (papel in ('admin','caixa','garcom','estoque','consulta')),
  codigo text not null unique,
  status text not null default 'aberto' check (status in ('aberto','usado','cancelado')),
  criado_por uuid references auth.users(id) on delete set null,
  usado_por uuid references auth.users(id) on delete set null,
  expira_em timestamptz not null default (now() + interval '7 days'),
  criado_em timestamptz not null default now()
);

create table if not exists public.bebidas_empresa_state (
  empresa_id uuid primary key references public.bebidas_empresas(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  atualizado_por uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.bebidas_empresas enable row level security;
alter table public.bebidas_membros enable row level security;
alter table public.bebidas_convites enable row level security;
alter table public.bebidas_empresa_state enable row level security;

-- Sem policies de escrita direta: tudo passa pelas funções abaixo, que
-- conferem papel e status. Leitura direta só do próprio vínculo e, para
-- membro ativo, do estado da empresa (para o Realtime avisar mudanças).
drop policy if exists "membro le o proprio vinculo" on public.bebidas_membros;
create policy "membro le o proprio vinculo" on public.bebidas_membros
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "membro ativo le estado da empresa" on public.bebidas_empresa_state;
create policy "membro ativo le estado da empresa" on public.bebidas_empresa_state
  for select to authenticated using (
    exists (
      select 1 from public.bebidas_membros m
      where m.empresa_id = bebidas_empresa_state.empresa_id
        and m.user_id = auth.uid() and m.status = 'ativo'
    )
  );

-- ---------- funções ----------
create or replace function public.bebidas_meu_membro()
returns public.bebidas_membros
language sql stable security definer set search_path = public as $$
  select m.* from public.bebidas_membros m
  where m.user_id = auth.uid()
  order by case m.status when 'ativo' then 0 when 'pendente' then 1 else 2 end
  limit 1;
$$;

create or replace function public.bebidas_meu_acesso()
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m public.bebidas_membros;
  e public.bebidas_empresas;
begin
  if auth.uid() is null then return null; end if;
  m := public.bebidas_meu_membro();
  if m is null then return jsonb_build_object('temEmpresa', false); end if;
  select * into e from public.bebidas_empresas where id = m.empresa_id;
  update public.bebidas_membros set ultimo_acesso = now()
    where empresa_id = m.empresa_id and user_id = m.user_id;
  return jsonb_build_object(
    'temEmpresa', true,
    'empresaId', m.empresa_id,
    'empresaNome', coalesce(e.nome, ''),
    'papel', m.papel,
    'status', m.status,
    'email', m.email,
    'nome', m.nome
  );
end;
$$;

-- O dono cria a empresa uma vez e vira Administrador. Se já existir,
-- devolve a existente. Os dados atuais do aparelho sobem logo depois,
-- pelo próprio sistema (nada se perde).
create or replace function public.bebidas_criar_empresa(p_nome text default 'Império das Bebidas')
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  e public.bebidas_empresas;
  v_email text;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta primeiro.'; end if;
  select * into e from public.bebidas_empresas where dono_id = auth.uid();
  if e is null then
    if exists (select 1 from public.bebidas_membros
               where user_id = auth.uid() and status = 'ativo') then
      raise exception 'Você já faz parte de uma empresa neste sistema.';
    end if;
    insert into public.bebidas_empresas (dono_id, nome)
    values (auth.uid(), coalesce(nullif(trim(p_nome), ''), 'Império das Bebidas'))
    returning * into e;
  end if;
  select email into v_email from auth.users where id = auth.uid();
  insert into public.bebidas_membros (empresa_id, user_id, email, nome, papel, status, ultimo_acesso)
  values (e.id, auth.uid(), coalesce(v_email, ''), '', 'admin', 'ativo', now())
  on conflict (empresa_id, user_id)
  do update set papel = 'admin', status = 'ativo', ultimo_acesso = now();
  insert into public.bebidas_empresa_state (empresa_id) values (e.id)
  on conflict (empresa_id) do nothing;
  return public.bebidas_meu_acesso();
end;
$$;

create or replace function public.bebidas_ler_estado()
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m public.bebidas_membros;
  s public.bebidas_empresa_state;
begin
  m := public.bebidas_meu_membro();
  if m is null or m.status <> 'ativo' then
    raise exception 'Sem acesso ativo a uma empresa.';
  end if;
  select * into s from public.bebidas_empresa_state where empresa_id = m.empresa_id;
  if s is null then return null; end if;
  return jsonb_build_object('data', s.data, 'updated_at', s.updated_at);
end;
$$;


-- Compara seções sem tropeçar na ordem das listas (produtos/vendas):
-- o que importa é o conteúdo de cada item, não a posição no array.
create or replace function public.bebidas_secao_igual(a jsonb, b jsonb)
returns boolean
language sql immutable as $$
  select case
    when jsonb_typeof(a) = 'array' and jsonb_typeof(b) = 'array' then
      (select coalesce(jsonb_agg(x order by x->>'id'), '[]'::jsonb)
         from jsonb_array_elements(a) x)
      =
      (select coalesce(jsonb_agg(x order by x->>'id'), '[]'::jsonb)
         from jsonb_array_elements(b) x)
    else a is not distinct from b
  end;
$$;

-- Grava respeitando o papel, comparando o que mudou por seção:
--   consulta: não grava nada
--   garcom:   só mesas e comandas do balcão (lançar), sem vendas/produtos/config
--   estoque:  só produtos
--   caixa:    mesas, comandas, vendas e caixa do dia, sem produtos/config
--   admin:    tudo
create or replace function public.bebidas_gravar_estado(p_data jsonb)
returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  m public.bebidas_membros;
  atual jsonb;
  secao text;
  permitidas text[];
  agora timestamptz := now();
begin
  m := public.bebidas_meu_membro();
  if m is null or m.status <> 'ativo' then
    raise exception 'Sem acesso ativo a uma empresa.';
  end if;
  if m.papel = 'consulta' then
    raise exception 'Seu acesso é só de consulta (relatório).';
  end if;
  select data into atual from public.bebidas_empresa_state where empresa_id = m.empresa_id;
  atual := coalesce(atual, '{}'::jsonb);
  if m.papel <> 'admin' and atual <> '{}'::jsonb then
    permitidas := case m.papel
      when 'garcom' then array['mesas','balcoes','clientes','apagados','atualizadoEm','catalogoVersao']
      when 'estoque' then array['produtos','apagados','atualizadoEm','catalogoVersao']
      when 'caixa' then array['mesas','balcoes','vendas','caixaDias','produtos','clientes','apagados','atualizadoEm','catalogoVersao','vendasLimpeza','limpezaVendasInicialFeita']
      else array[]::text[]
    end;
    foreach secao in array array['config','configAtualizadoEm','produtos','mesas','balcoes','vendas','caixaDias','vendasLimpeza','clientes'] loop
      if secao = any(permitidas) then
        if m.papel = 'caixa' and secao = 'produtos' then
          if exists (
            select 1
            from jsonb_array_elements(coalesce(p_data->'produtos', '[]'::jsonb)) novo
            full join jsonb_array_elements(coalesce(atual->'produtos', '[]'::jsonb)) velho
              on velho->>'id' = novo->>'id'
            where (novo - 'estoque' - 'updatedAt') is distinct from (velho - 'estoque' - 'updatedAt')
          ) then
            raise exception 'Caixa não altera cadastro de produto, só baixa o estoque na venda.';
          end if;
        end if;
        continue;
      end if;
      if not public.bebidas_secao_igual(p_data -> secao, atual -> secao) then
        raise exception 'Seu acesso (%) não pode alterar %.', m.papel, secao;
      end if;
    end loop;
  end if;
  insert into public.bebidas_empresa_state (empresa_id, data, atualizado_por, updated_at)
  values (m.empresa_id, p_data, auth.uid(), agora)
  on conflict (empresa_id)
  do update set data = excluded.data, atualizado_por = auth.uid(), updated_at = agora;
  update public.bebidas_membros set ultimo_acesso = agora
    where empresa_id = m.empresa_id and user_id = m.user_id;
  return agora;
end;
$$;

create or replace function public.bebidas_criar_convite(
  p_email text, p_nome text, p_papel text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m public.bebidas_membros;
  v_codigo text;
  c public.bebidas_convites;
begin
  m := public.bebidas_meu_membro();
  if m is null or m.status <> 'ativo' or m.papel <> 'admin' then
    raise exception 'Só o Administrador cadastra usuários.';
  end if;
  if p_papel not in ('admin','caixa','garcom','estoque','consulta') then
    raise exception 'Papel inválido.';
  end if;
  v_codigo := upper(substr(md5(random()::text || clock_timestamp()::text), 1, 4)
              || '-' || substr(md5(random()::text || clock_timestamp()::text), 1, 4));
  insert into public.bebidas_convites (empresa_id, email, nome, papel, codigo, criado_por)
  values (m.empresa_id, lower(trim(coalesce(p_email, ''))), trim(coalesce(p_nome, '')),
          p_papel, v_codigo, auth.uid())
  returning * into c;
  return jsonb_build_object('id', c.id, 'codigo', c.codigo, 'email', c.email,
    'nome', c.nome, 'papel', c.papel, 'expiraEm', c.expira_em);
end;
$$;

-- O funcionário cria a própria conta (e-mail e senha dele), entra e
-- usa o código. Fica PENDENTE até o administrador aprovar.
create or replace function public.bebidas_aceitar_convite(p_codigo text, p_nome text default '')
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  c public.bebidas_convites;
  v_email text;
begin
  if auth.uid() is null then raise exception 'Crie sua conta e entre primeiro.'; end if;
  select * into c from public.bebidas_convites
    where upper(codigo) = upper(trim(p_codigo)) and status = 'aberto' and expira_em > now();
  if c is null then
    raise exception 'Código inválido, vencido ou já usado. Peça um novo ao administrador.';
  end if;
  select email into v_email from auth.users where id = auth.uid();
  if c.email <> '' and lower(coalesce(v_email, '')) <> c.email then
    raise exception 'Este convite é para o e-mail %. Entre com esse e-mail.', c.email;
  end if;
  insert into public.bebidas_membros (empresa_id, user_id, email, nome, papel, status)
  values (c.empresa_id, auth.uid(), coalesce(v_email, ''),
          coalesce(nullif(trim(p_nome), ''), c.nome), c.papel, 'pendente')
  on conflict (empresa_id, user_id)
  do update set papel = excluded.papel,
                status = case when public.bebidas_membros.status = 'ativo'
                              then 'ativo' else 'pendente' end,
                nome = case when excluded.nome <> '' then excluded.nome
                            else public.bebidas_membros.nome end;
  update public.bebidas_convites
    set status = 'usado', usado_por = auth.uid() where id = c.id;
  return public.bebidas_meu_acesso();
end;
$$;

create or replace function public.bebidas_listar_usuarios()
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m public.bebidas_membros;
  resultado jsonb;
begin
  m := public.bebidas_meu_membro();
  if m is null or m.status <> 'ativo' or m.papel <> 'admin' then
    raise exception 'Só o Administrador vê a lista de usuários.';
  end if;
  select jsonb_build_object(
    'membros', coalesce((
      select jsonb_agg(jsonb_build_object(
        'userId', u.user_id, 'email', u.email, 'nome', u.nome,
        'papel', u.papel, 'status', u.status,
        'ultimoAcesso', u.ultimo_acesso, 'criadoEm', u.criado_em)
        order by case u.status when 'pendente' then 0 when 'ativo' then 1 else 2 end,
                 u.criado_em)
      from public.bebidas_membros u where u.empresa_id = m.empresa_id), '[]'::jsonb),
    'convites', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', v.id, 'email', v.email, 'nome', v.nome, 'papel', v.papel,
        'codigo', v.codigo, 'expiraEm', v.expira_em)
        order by v.criado_em desc)
      from public.bebidas_convites v
      where v.empresa_id = m.empresa_id and v.status = 'aberto' and v.expira_em > now()),
      '[]'::jsonb)
  ) into resultado;
  return resultado;
end;
$$;

create or replace function public.bebidas_gerenciar_usuario(
  p_user_id uuid, p_papel text, p_status text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m public.bebidas_membros;
  e public.bebidas_empresas;
begin
  m := public.bebidas_meu_membro();
  if m is null or m.status <> 'ativo' or m.papel <> 'admin' then
    raise exception 'Só o Administrador gerencia usuários.';
  end if;
  if p_papel not in ('admin','caixa','garcom','estoque','consulta') then
    raise exception 'Papel inválido.';
  end if;
  if p_status not in ('ativo','pendente','desativado') then
    raise exception 'Situação inválida.';
  end if;
  select * into e from public.bebidas_empresas where id = m.empresa_id;
  if e.dono_id = p_user_id and (p_papel <> 'admin' or p_status <> 'ativo') then
    raise exception 'O dono da empresa continua Administrador ativo.';
  end if;
  update public.bebidas_membros
    set papel = p_papel, status = p_status
    where empresa_id = m.empresa_id and user_id = p_user_id;
  if not found then raise exception 'Usuário não encontrado nesta empresa.'; end if;
  return public.bebidas_listar_usuarios();
end;
$$;

create or replace function public.bebidas_cancelar_convite(p_id uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m public.bebidas_membros;
begin
  m := public.bebidas_meu_membro();
  if m is null or m.status <> 'ativo' or m.papel <> 'admin' then
    raise exception 'Só o Administrador gerencia usuários.';
  end if;
  update public.bebidas_convites set status = 'cancelado'
    where id = p_id and empresa_id = m.empresa_id and status = 'aberto';
  return public.bebidas_listar_usuarios();
end;
$$;

revoke all on function public.bebidas_meu_membro() from public, anon;
revoke all on function public.bebidas_secao_igual(jsonb, jsonb) from public, anon;
revoke all on function public.bebidas_meu_acesso() from public, anon;
revoke all on function public.bebidas_criar_empresa(text) from public, anon;
revoke all on function public.bebidas_ler_estado() from public, anon;
revoke all on function public.bebidas_gravar_estado(jsonb) from public, anon;
revoke all on function public.bebidas_criar_convite(text, text, text) from public, anon;
revoke all on function public.bebidas_aceitar_convite(text, text) from public, anon;
revoke all on function public.bebidas_listar_usuarios() from public, anon;
revoke all on function public.bebidas_gerenciar_usuario(uuid, text, text) from public, anon;
revoke all on function public.bebidas_cancelar_convite(uuid) from public, anon;
grant execute on function public.bebidas_meu_acesso() to authenticated;
grant execute on function public.bebidas_criar_empresa(text) to authenticated;
grant execute on function public.bebidas_ler_estado() to authenticated;
grant execute on function public.bebidas_gravar_estado(jsonb) to authenticated;
grant execute on function public.bebidas_criar_convite(text, text, text) to authenticated;
grant execute on function public.bebidas_aceitar_convite(text, text) to authenticated;
grant execute on function public.bebidas_listar_usuarios() to authenticated;
grant execute on function public.bebidas_gerenciar_usuario(uuid, text, text) to authenticated;
grant execute on function public.bebidas_cancelar_convite(uuid) to authenticated;

-- Realtime avisa os aparelhos quando o estado da empresa muda
-- (se a publicação já incluir a tabela, o bloco abaixo não faz nada).
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'bebidas_empresa_state'
  ) then
    alter publication supabase_realtime add table public.bebidas_empresa_state;
  end if;
exception when others then
  null; -- sem Realtime, o sistema sincroniza pelo relógio de 25s
end;
$$;
