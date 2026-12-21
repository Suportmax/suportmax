-- Império das Bebidas — usuários, papéis e sincronização da equipe
-- Rodar no SQL Editor do projeto Supabase "distribuidora-bebidas"
-- (o projeto separado do CRM). É idempotente e é migração de verdade:
-- pode rodar de novo sem apagar nada, inclusive se as tabelas já
-- existirem de uma versão antiga do esquema (colunas que faltarem são
-- adicionadas abaixo, sem tocar nos dados).
--
-- Modelo:
--   bebidas_empresas       -> a empresa (uma por dono)
--   bebidas_membros        -> quem usa o sistema e com qual papel
--   bebidas_convites       -> convite por código que o administrador gera
--   bebidas_empresa_state  -> os dados compartilhados da empresa (produtos,
--                             mesas, comandas, vendas, configurações)
-- Papéis: admin (tudo), caixa (balcão/mesas/fechar/relatório),
--         garcom (só lança), estoque (produtos/estoque), consulta (só relatório).

-- Versões antigas destas funções retornavam uuid; as atuais retornam
-- jsonb, e o Postgres não troca o tipo de retorno com CREATE OR REPLACE
-- (erro 42P13). Derruba as assinaturas antigas/conflitantes primeiro;
-- elas são recriadas mais abaixo neste mesmo script. Não toca em
-- tabelas nem dados.
drop function if exists public.bebidas_criar_empresa(text);
drop function if exists public.bebidas_aceitar_convite(text);

-- Tabela antiga (um dono só) continua existindo para não perder nada.
create table if not exists public.bebidas_state (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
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

-- ---------- migração de esquema antigo ----------
-- Se alguma tabela já existia de uma versão anterior, o CREATE TABLE
-- IF NOT EXISTS acima não fez nada e podem faltar colunas (foi o erro
-- "column m.nome does not exist"). Adiciona todas as colunas esperadas
-- que faltarem, com default seguro para linhas existentes. Colunas de
-- chave (owner_id, empresa_id, user_id, dono_id) entram sem NOT NULL
-- porque não há valor seguro para inventar; numa tabela antiga sadia
-- elas já existem. Nada é apagado.
alter table public.bebidas_state
  add column if not exists owner_id uuid references auth.users(id) on delete cascade,
  add column if not exists data jsonb not null default '{}'::jsonb,
  add column if not exists updated_at timestamptz not null default now();

alter table public.bebidas_empresas
  add column if not exists id uuid not null default gen_random_uuid(),
  add column if not exists dono_id uuid references auth.users(id) on delete cascade,
  add column if not exists nome text not null default 'Império das Bebidas',
  add column if not exists criado_em timestamptz not null default now();

alter table public.bebidas_membros
  add column if not exists empresa_id uuid references public.bebidas_empresas(id) on delete cascade,
  add column if not exists user_id uuid references auth.users(id) on delete cascade,
  add column if not exists email text not null default '',
  add column if not exists nome text not null default '',
  add column if not exists papel text not null default 'garcom',
  add column if not exists status text not null default 'pendente',
  add column if not exists ultimo_acesso timestamptz,
  add column if not exists criado_em timestamptz not null default now();

alter table public.bebidas_convites
  add column if not exists id uuid not null default gen_random_uuid(),
  add column if not exists empresa_id uuid references public.bebidas_empresas(id) on delete cascade,
  add column if not exists email text not null default '',
  add column if not exists nome text not null default '',
  add column if not exists papel text not null default 'garcom',
  add column if not exists codigo text,
  add column if not exists status text not null default 'aberto',
  add column if not exists criado_por uuid references auth.users(id) on delete set null,
  add column if not exists usado_por uuid references auth.users(id) on delete set null,
  add column if not exists expira_em timestamptz not null default (now() + interval '7 days'),
  add column if not exists criado_em timestamptz not null default now();

alter table public.bebidas_empresa_state
  add column if not exists empresa_id uuid references public.bebidas_empresas(id) on delete cascade,
  add column if not exists data jsonb not null default '{}'::jsonb,
  add column if not exists atualizado_por uuid references auth.users(id) on delete set null,
  add column if not exists updated_at timestamptz not null default now();

-- Checks antigos divergentes de papel/status são substituídos pelos
-- atuais. Uma versão antiga pode ter constraint com o MESMO nome mas
-- valores diferentes (ex.: bebidas_convites_papel_check recusando
-- 'garcom'); por isso derruba qualquer check que envolva as colunas
-- papel/status das duas tabelas, normaliza valores legados e os checks
-- atuais são recriados mais abaixo. Não apaga linhas.
do $$
declare
  c record;
begin
  for c in
    select con.conname, rel.relname as tabela
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace ns on ns.oid = rel.relnamespace
    where ns.nspname = 'public'
      and rel.relname in ('bebidas_membros', 'bebidas_convites')
      and con.contype = 'c'
      and exists (
        select 1 from pg_attribute att
        where att.attrelid = rel.oid
          and att.attname in ('papel', 'status')
          and att.attnum = any (con.conkey)
      )
  loop
    execute format('alter table public.%I drop constraint %I', c.tabela, c.conname);
  end loop;
end;
$$;

-- Valores legados viram os atuais; desconhecido cai no padrão seguro
-- (garcom/pendente no membro, garcom/aberto no convite), sem apagar a linha.
update public.bebidas_membros set
  papel = case lower(trim(coalesce(papel, '')))
    when 'admin' then 'admin'
    when 'administrador' then 'admin'
    when 'dono' then 'admin'
    when 'proprietario' then 'admin'
    when 'proprietário' then 'admin'
    when 'caixa' then 'caixa'
    when 'garcom' then 'garcom'
    when 'garçom' then 'garcom'
    when 'atendente' then 'garcom'
    when 'estoque' then 'estoque'
    when 'consulta' then 'consulta'
    else 'garcom' end,
  status = case lower(trim(coalesce(status, '')))
    when 'ativo' then 'ativo'
    when 'aprovado' then 'ativo'
    when 'pendente' then 'pendente'
    when 'aguardando' then 'pendente'
    when 'desativado' then 'desativado'
    when 'inativo' then 'desativado'
    else 'pendente' end
where papel is null or status is null
   or lower(trim(papel)) not in ('admin','caixa','garcom','estoque','consulta')
   or lower(trim(status)) not in ('ativo','pendente','desativado');
update public.bebidas_convites set
  papel = case lower(trim(coalesce(papel, '')))
    when 'admin' then 'admin'
    when 'administrador' then 'admin'
    when 'dono' then 'admin'
    when 'proprietario' then 'admin'
    when 'proprietário' then 'admin'
    when 'caixa' then 'caixa'
    when 'garcom' then 'garcom'
    when 'garçom' then 'garcom'
    when 'atendente' then 'garcom'
    when 'estoque' then 'estoque'
    when 'consulta' then 'consulta'
    else 'garcom' end,
  status = case lower(trim(coalesce(status, '')))
    when 'aberto' then 'aberto'
    when 'pendente' then 'aberto'
    when 'usado' then 'usado'
    when 'aceito' then 'usado'
    when 'cancelado' then 'cancelado'
    when 'expirado' then 'cancelado'
    else 'aberto' end
where papel is null or status is null
   or lower(trim(papel)) not in ('admin','caixa','garcom','estoque','consulta')
   or lower(trim(status)) not in ('aberto','usado','cancelado');

-- Linhas antigas com NULL nas colunas que o sistema espera preenchidas.
update public.bebidas_state
  set data = coalesce(data, '{}'::jsonb),
      updated_at = coalesce(updated_at, now())
  where data is null or updated_at is null;
update public.bebidas_empresas
  set nome = coalesce(nome, 'Império das Bebidas'),
      criado_em = coalesce(criado_em, now())
  where nome is null or criado_em is null;
update public.bebidas_membros
  set email = coalesce(email, ''),
      nome = coalesce(nome, ''),
      papel = coalesce(papel, 'garcom'),
      status = coalesce(status, 'pendente'),
      criado_em = coalesce(criado_em, now())
  where email is null or nome is null or papel is null
     or status is null or criado_em is null;
update public.bebidas_convites
  set email = coalesce(email, ''),
      nome = coalesce(nome, ''),
      papel = coalesce(papel, 'garcom'),
      status = coalesce(status, 'aberto'),
      expira_em = coalesce(expira_em, now() + interval '7 days'),
      criado_em = coalesce(criado_em, now())
  where email is null or nome is null or papel is null
     or status is null or expira_em is null or criado_em is null;
update public.bebidas_empresa_state
  set data = coalesce(data, '{}'::jsonb),
      updated_at = coalesce(updated_at, now())
  where data is null or updated_at is null;

-- Convite antigo sem código ganha um código novo (se colidir com um
-- código existente, avisa e segue sem quebrar a migração).
do $$
begin
  update public.bebidas_convites
    set codigo = upper(substr(md5(random()::text || clock_timestamp()::text || id::text), 1, 4)
                 || '-' || substr(md5(random()::text || clock_timestamp()::text), 1, 4))
    where codigo is null;
exception when others then
  raise notice 'Convites sem código não foram preenchidos: %', sqlerrm;
end;
$$;

-- Defaults também nas colunas que já existiam sem default.
alter table public.bebidas_state
  alter column data set default '{}'::jsonb,
  alter column updated_at set default now();
alter table public.bebidas_empresas
  alter column id set default gen_random_uuid(),
  alter column nome set default 'Império das Bebidas',
  alter column criado_em set default now();
alter table public.bebidas_membros
  alter column email set default '',
  alter column nome set default '',
  alter column papel set default 'garcom',
  alter column status set default 'pendente',
  alter column criado_em set default now();
alter table public.bebidas_convites
  alter column id set default gen_random_uuid(),
  alter column email set default '',
  alter column nome set default '',
  alter column papel set default 'garcom',
  alter column status set default 'aberto',
  alter column expira_em set default (now() + interval '7 days'),
  alter column criado_em set default now();
alter table public.bebidas_empresa_state
  alter column data set default '{}'::jsonb,
  alter column updated_at set default now();

-- NOT NULL e unicidade: tenta adicionar sem quebrar dados existentes.
-- Se alguma linha antiga impedir (duplicado), o item é pulado com aviso
-- em vez de derrubar o script todo. Os checks de papel/status foram
-- derrubados e normalizados acima e são recriados aqui nos valores
-- atuais. Chaves estrangeiras de colunas que já existiam
-- sem FK também não são forçadas aqui (linha órfã derrubaria a
-- migração); as funções abaixo não dependem delas.
do $$
declare
  stmt text;
begin
  foreach stmt in array array[
    'alter table public.bebidas_state alter column data set not null',
    'alter table public.bebidas_state alter column updated_at set not null',
    'alter table public.bebidas_empresas alter column nome set not null',
    'alter table public.bebidas_empresas alter column criado_em set not null',
    'alter table public.bebidas_membros alter column email set not null',
    'alter table public.bebidas_membros alter column nome set not null',
    'alter table public.bebidas_membros alter column papel set not null',
    'alter table public.bebidas_membros alter column status set not null',
    'alter table public.bebidas_membros alter column criado_em set not null',
    'alter table public.bebidas_convites alter column email set not null',
    'alter table public.bebidas_convites alter column nome set not null',
    'alter table public.bebidas_convites alter column papel set not null',
    'alter table public.bebidas_convites alter column status set not null',
    'alter table public.bebidas_convites alter column expira_em set not null',
    'alter table public.bebidas_convites alter column criado_em set not null',
    'alter table public.bebidas_empresa_state alter column data set not null',
    'alter table public.bebidas_empresa_state alter column updated_at set not null',
    'create unique index if not exists bebidas_state_owner_id_key on public.bebidas_state (owner_id)',
    'create unique index if not exists bebidas_empresas_id_key on public.bebidas_empresas (id)',
    'create unique index if not exists bebidas_empresas_dono_id_key on public.bebidas_empresas (dono_id)',
    'create unique index if not exists bebidas_membros_empresa_user_key on public.bebidas_membros (empresa_id, user_id)',
    'create unique index if not exists bebidas_convites_id_key on public.bebidas_convites (id)',
    'create unique index if not exists bebidas_convites_codigo_key on public.bebidas_convites (codigo)',
    'create unique index if not exists bebidas_empresa_state_empresa_id_key on public.bebidas_empresa_state (empresa_id)'
  ] loop
    begin
      execute stmt;
    exception when others then
      raise notice 'Pulado (dados antigos impedem): % -> %', stmt, sqlerrm;
    end;
  end loop;

  -- Recria os checks nos valores atuais (os antigos, mesmo com o
  -- mesmo nome, já foram derrubados e os dados normalizados acima).
  alter table public.bebidas_membros
    drop constraint if exists bebidas_membros_papel_check,
    add constraint bebidas_membros_papel_check
      check (papel in ('admin','caixa','garcom','estoque','consulta')),
    drop constraint if exists bebidas_membros_status_check,
    add constraint bebidas_membros_status_check
      check (status in ('ativo','pendente','desativado'));
  alter table public.bebidas_convites
    drop constraint if exists bebidas_convites_papel_check,
    add constraint bebidas_convites_papel_check
      check (papel in ('admin','caixa','garcom','estoque','consulta')),
    drop constraint if exists bebidas_convites_status_check,
    add constraint bebidas_convites_status_check
      check (status in ('aberto','usado','cancelado'));
end;
$$;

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
  -- Sem sessão no banco: responde "sem empresa" (nunca null, que o
  -- sistema lia como erro e escondia o botão Ativar equipe). Não
  -- concede nada: bebidas_criar_empresa continua exigindo auth.uid()
  -- e recusando quem já tem vínculo ativo.
  if auth.uid() is null then return jsonb_build_object('temEmpresa', false); end if;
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
--   admin:    tudo (inclusive usuariosLocais: cadastro local com senha,
--             só o Administrador cria/troca senha/desativa)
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
      when 'garcom' then array['mesas','balcoes','clientes','limpezasContas','apagados','atualizadoEm','catalogoVersao']
      when 'estoque' then array['produtos','apagados','atualizadoEm','catalogoVersao']
      when 'caixa' then array['mesas','balcoes','vendas','caixaDias','produtos','clientes','limpezasContas','apagados','atualizadoEm','catalogoVersao','vendasLimpeza','limpezaVendasInicialFeita']
      else array[]::text[]
    end;
    foreach secao in array array['config','configAtualizadoEm','produtos','mesas','balcoes','vendas','caixaDias','vendasLimpeza','clientes','limpezasContas','usuariosLocais'] loop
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

-- Avisa o PostgREST para reler as funções já: sem isto ele pode
-- continuar servindo a versão antiga em cache depois do Run
-- (foi a suspeita do erro "resposta inesperada" em 2026-12-21).
notify pgrst, 'reload schema';
