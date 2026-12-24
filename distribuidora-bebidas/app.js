/* Império das Bebidas — balcão, mesas, produtos, caixa e configurações.
   Funciona em modo local (localStorage) e sincroniza no projeto Supabase
   próprio da distribuidora (separado do CRM), sem perder dados entre aparelhos. */
'use strict';
const L = window.BebidasLogic;
const SUPABASE_URL = 'https://usreblmclgsofdwymyzn.supabase.co'; // projeto distribuidora-bebidas (separado do CRM)
const SUPABASE_ANON_KEY = 'sb_publishable_2T50l5xtMDSARsCp4-xWWA_6Ie2s3DY'; // chave pública publishable
const CHAVE_LOCAL = 'distribuidora-bebidas-v1';
const CHAVE_BACKUP = 'distribuidora-bebidas-backup-v1';
const CHAVE_SYNC = 'distribuidora-bebidas-sync-v1';
const CHAVE_USUARIOS_APARELHO = 'distribuidora-bebidas-usuarios-v1';
const CHAVE_USUARIOS_CONFIRMADOS = 'distribuidora-bebidas-usuarios-confirmados-v1';
const NOME_PADRAO = 'Império das Bebidas';
const LOGO_PADRAO = 'img/logo.svg';

const SQL_SUPABASE = `-- Império das Bebidas — usuários, papéis e sincronização da equipe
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
          -- Caixa não altera cadastro: fica o da nuvem, só o estoque enviado.
          -- (Antes recusava a gravação inteira e mesas/balcão não subiam.)
          p_data := jsonb_set(p_data, '{produtos}', coalesce((
            select jsonb_agg(
              case when novo.id is not null
                   then velho.item || jsonb_build_object('estoque', novo.estoque)
                   else velho.item end)
            from jsonb_array_elements(coalesce(atual->'produtos', '[]'::jsonb))
              with ordinality as velho(item, ord)
            left join (
              select x->>'id' as id, x->'estoque' as estoque
              from jsonb_array_elements(coalesce(p_data->'produtos', '[]'::jsonb)) x
            ) novo on novo.id = velho.item->>'id'
          ), '[]'::jsonb));
        end if;
        continue;
      end if;
      -- Seção fora do papel: preserva a da nuvem em vez de recusar a
      -- gravação inteira (mesas/balcão do Caixa/Garçom sincronizam).
      if atual ? secao then
        p_data := jsonb_set(p_data, array[secao], atual -> secao);
      else
        p_data := p_data - secao;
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
notify pgrst, 'reload schema';`;

/* Migração única (24/12/2026): login só usuário+senha sincronizando
   automático em qualquer aparelho, sem ativação e sem e-mail de dono.
   Enquanto o Administrador não rodar no painel, o sistema continua
   funcionando como estava (sessão antiga deste aparelho, se houver). */
const SQL_MIGRACAO_SENHA = `-- Império das Bebidas — login só com usuário e senha, sincronização automática
-- Rodar no SQL Editor do projeto Supabase "distribuidora-bebidas"
-- (o projeto separado do CRM). Idempotente, sem apagar state/vendas.
--
-- ADAPTADO AO SCHEMA REAL lido no banco em 24/12/2026:
--   bebidas_usuarios_senha: empresa_id uuid, id uuid PK default
--     gen_random_uuid(), nome, papel, ativo, senha_hash, senha_sal,
--     pin_hash, pin_sal, criado_em, atualizado_em (0 usuários: por isso
--     a Emily nunca pegou token e caiu no modo só neste aparelho).
--   bebidas_sessoes_senha: id uuid, empresa_id uuid, usuario_id uuid,
--     token_hash, criado_em, expira_em, ultimo_uso_em, revogada_em.
--   Variante antiga public.bebidas_sessoes (coluna token, sem
--     token_hash) também existe no banco: é normalizada abaixo, junto
--     de qualquer coluna que falte nas outras tabelas variantes.
--   bebidas_login_tentativas: nome_norm, falhas, bloqueado_ate.
--   bebidas_empresa_state: empresa_id uuid, state jsonb, data jsonb,
--     rev bigint, updated_at/atualizado_em.
-- O app guardava id de usuário em texto e sal/hash: aqui o id do banco
-- é uuid gerado pelo banco e o casamento é por nome_norm (coluna nova);
-- sal/hash do app vão para senha_sal/senha_hash. A empresa NÃO é
-- inventada: é descoberta do bebidas_empresa_state existente.
-- Variante antiga com usuario_id/empresa_id em text: comparacoes e
-- retornos usam ::text e bebidas_uuid_seguro (nullif/uuid valido).
-- FKs antigas (empresa_id_fkey, sessoes_senha_usuario_id_fkey)
-- travavam a conversao uuid->text: TODAS as FKs de qualquer tabela
-- bebidas_* (conrelid ou confrelid) caem ANTES de converter,
-- empresa_id/id/usuario_id viram text e FK nao e recriada.
-- Bootstrap: só com tabela de usuários vazia, uma única empresa no
-- state, Administrador ativo na lista e senha dele conferindo; fecha
-- para sempre depois do primeiro cadastro.
-- pgcrypto fica em "extensions": função com digest() usa
-- search_path = public, extensions.
-- Erro real seguinte: relation public.bebidas_estado does not exist
-- dentro de bebidas_usuarios_estado (funcao legada no banco). A tabela
-- real e bebidas_empresa_state (data/state, variante com dados): ela e
-- criada se faltar, data/state/dados sao espelhados e toda funcao
-- legada que referencia bebidas_estado cai antes de qualquer conversao.

create extension if not exists pgcrypto;
set search_path = public, extensions;

-- 0) Tabela real do estado, criada se faltar (nunca bebidas_estado).
create table if not exists public.bebidas_empresa_state (
  empresa_id uuid,
  data jsonb default '{}'::jsonb,
  state jsonb default '{}'::jsonb,
  dados jsonb default '{}'::jsonb,
  rev bigint default 0,
  updated_at timestamptz default now(),
  atualizado_em timestamptz default now(),
  updated_by uuid,
  atualizado_por uuid
);

-- Funcoes legadas que leem/gravam na tabela inexistente bebidas_estado
-- (ex.: bebidas_usuarios_estado) caem ja: nao sao chamadas pelo app e
-- quebram a migracao ao serem validadas/recriadas. So funcoes caem.
do $drop_legado_estado$
declare f record;
begin
  for f in select p.oid::regprocedure as assinatura,
                  pg_get_functiondef(p.oid) as definicao
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f'
  loop
    if f.assinatura::text like 'bebidas_usuarios_estado(%'
       or f.definicao ~* '(from|join|into|update)[[:space:]]+(public\.)?bebidas_estado([^_a-z]|$)'
       or f.definicao ~* 'public\.bebidas_estado([^_a-z]|$)' then
      begin
        execute 'drop function if exists ' || f.assinatura || ' cascade';
      exception when others then null;
      end;
    end if;
  end loop;
end $drop_legado_estado$;

-- 1) Derruba TODAS as FKs antigas de QUALQUER tabela bebidas_* de
-- login/state (conrelid OU confrelid) ANTES de converter tipos.
-- Erros reais: bebidas_usuarios_senha_empresa_id_fkey e
-- bebidas_sessoes_senha_usuario_id_fkey referenciando
-- bebidas_usuarios_senha(usuario_id) travaram a conversao uuid->text.
-- Lista fechada nao basta: variante antiga pode ter FK em tabela
-- bebidas_* fora da lista. So constraints caem, nenhum dado e
-- apagado, e nenhuma FK e recriada depois (nao travar de novo).
do $fk_antigas$
declare c record;
begin
  for c in
    select con.conname, rel.relname as tabela, ns.nspname as esquema
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace ns on ns.oid = rel.relnamespace
    left join pg_class ref on ref.oid = con.confrelid
    left join pg_namespace rns on rns.oid = ref.relnamespace
    where con.contype = 'f'
      and ((ns.nspname = 'public' and rel.relname like 'bebidas!_%' escape '!')
           or (rns.nspname = 'public' and ref.relname like 'bebidas!_%' escape '!'))
  loop
    execute format('alter table %I.%I drop constraint if exists %I',
                   c.esquema, c.tabela, c.conname);
  end loop;
end $fk_antigas$;

-- Funcoes que esta migracao recria abaixo saem antes da conversao,
-- senao dependencia de tipo antigo bloqueia o alter column type.
do $drop_pre_conversao$
declare f record;
begin
  for f in select p.oid::regprocedure as assinatura
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public'
             and p.proname in ('bebidas_sessao_valida','bebidas_empresa_unica',
               'bebidas_usuario_do_token','bebidas_ler_estado_token',
               'bebidas_gravar_estado_token','bebidas_trocar_minha_senha',
               'bebidas_sair_usuario','bebidas_importar_usuarios_senha',
               'bebidas_bootstrap_usuarios_senha','bebidas_login_usuario',
               'bebidas_senha_confere')
  loop
    execute 'drop function if exists ' || f.assinatura || ' cascade';
  end loop;
end $drop_pre_conversao$;

-- 2) Converte empresa_id/id/usuario_id uuid->text nas tabelas de
-- login que ja existirem (variante nova nasce text nos create abaixo).
-- bebidas_empresa_state/membros/empresas ficam uuid: o caminho do
-- dono compara empresa_id uuid com uuid e nao pode quebrar.
do $converte_text$
declare
  t text; c text;
  colunas text[][] := array[
    ['bebidas_usuarios_senha','empresa_id'],
    ['bebidas_usuarios_senha','id'],
    ['bebidas_sessoes_senha','id'],
    ['bebidas_sessoes_senha','empresa_id'],
    ['bebidas_sessoes_senha','usuario_id'],
    ['bebidas_sessoes','id'],
    ['bebidas_sessoes','empresa_id'],
    ['bebidas_sessoes','usuario_id']
  ];
  i integer;
begin
  for i in 1 .. array_length(colunas, 1) loop
    t := colunas[i][1]; c := colunas[i][2];
    if exists (select 1 from information_schema.columns
               where table_schema='public' and table_name=t
                 and column_name=c and data_type='uuid') then
      execute format(
        'alter table public.%I alter column %I type text using %I::text',
        t, c, c);
    end if;
  end loop;
  -- id convertido mantem geracao automatica, agora ja em text.
  foreach t in array array['bebidas_usuarios_senha','bebidas_sessoes_senha',
                           'bebidas_sessoes'] loop
    if exists (select 1 from information_schema.columns
               where table_schema='public' and table_name=t
                 and column_name='id' and data_type='text') then
      execute format(
        'alter table public.%I alter column id set default gen_random_uuid()::text', t);
    end if;
  end loop;
end $converte_text$;

create table if not exists public.bebidas_usuarios_senha (
  empresa_id text not null,
  id text primary key default gen_random_uuid()::text,
  nome text,
  nome_norm text,
  papel text default 'garcom',
  ativo boolean default true,
  senha_hash text,
  senha_sal text,
  pin_hash text,
  pin_sal text,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);
create table if not exists public.bebidas_sessoes_senha (
  id text primary key default gen_random_uuid()::text,
  empresa_id text,
  usuario_id text,
  token_hash text,
  criado_em timestamptz default now(),
  expira_em timestamptz,
  ultimo_uso_em timestamptz,
  revogada_em timestamptz
);
create table if not exists public.bebidas_login_tentativas (
  nome_norm text primary key,
  falhas integer default 0,
  bloqueado_ate timestamptz,
  atualizado_em timestamptz default now()
);

create table if not exists public.bebidas_empresa_state (
  empresa_id uuid,
  data jsonb default '{}'::jsonb,
  state jsonb default '{}'::jsonb,
  dados jsonb default '{}'::jsonb,
  rev bigint default 0,
  updated_at timestamptz default now(),
  atualizado_em timestamptz default now(),
  updated_by uuid,
  atualizado_por uuid
);

-- Normaliza TODAS as variantes já vistas no banco (24/12): tabela
-- antiga pode existir sem as colunas novas (ex.: bebidas_sessoes com
-- "token" e sem "token_hash" — erro s.token_hash does not exist).
-- Adiciona o que falta em cada tabela que existir, sem apagar nada.
do $variantes$
declare
  t text; c text; tipo text;
  colunas text[][] := array[
    ['bebidas_usuarios_senha','empresa_id','text'],
    ['bebidas_usuarios_senha','id','text default gen_random_uuid()::text'],
    ['bebidas_usuarios_senha','nome','text'],
    ['bebidas_usuarios_senha','nome_norm','text'],
    ['bebidas_usuarios_senha','papel','text'],
    ['bebidas_usuarios_senha','ativo','boolean default true'],
    ['bebidas_usuarios_senha','senha_hash','text'],
    ['bebidas_usuarios_senha','senha_sal','text'],
    ['bebidas_usuarios_senha','pin_hash','text'],
    ['bebidas_usuarios_senha','pin_sal','text'],
    ['bebidas_usuarios_senha','criado_em','timestamptz default now()'],
    ['bebidas_usuarios_senha','atualizado_em','timestamptz default now()'],
    ['bebidas_sessoes_senha','id','text default gen_random_uuid()::text'],
    ['bebidas_sessoes_senha','empresa_id','text'],
    ['bebidas_sessoes_senha','usuario_id','text'],
    ['bebidas_sessoes_senha','token_hash','text'],
    ['bebidas_sessoes_senha','criado_em','timestamptz default now()'],
    ['bebidas_sessoes_senha','expira_em','timestamptz'],
    ['bebidas_sessoes_senha','ultimo_uso_em','timestamptz'],
    ['bebidas_sessoes_senha','revogada_em','timestamptz'],
    ['bebidas_sessoes','id','text default gen_random_uuid()::text'],
    ['bebidas_sessoes','empresa_id','text'],
    ['bebidas_sessoes','usuario_id','text'],
    ['bebidas_sessoes','token_hash','text'],
    ['bebidas_sessoes','criado_em','timestamptz default now()'],
    ['bebidas_sessoes','expira_em','timestamptz'],
    ['bebidas_sessoes','ultimo_uso_em','timestamptz'],
    ['bebidas_sessoes','revogada_em','timestamptz'],
    ['bebidas_login_tentativas','nome_norm','text'],
    ['bebidas_login_tentativas','falhas','integer default 0'],
    ['bebidas_login_tentativas','bloqueado_ate','timestamptz'],
    ['bebidas_login_tentativas','atualizado_em','timestamptz default now()'],
    ['bebidas_empresa_state','empresa_id','uuid'],
    ['bebidas_empresa_state','data','jsonb default ''{}''::jsonb'],
    ['bebidas_empresa_state','state','jsonb default ''{}''::jsonb'],
    ['bebidas_empresa_state','rev','bigint default 0'],
    ['bebidas_empresa_state','updated_at','timestamptz default now()'],
    ['bebidas_empresa_state','atualizado_em','timestamptz default now()'],
    ['bebidas_empresa_state','dados','jsonb default ''{}''::jsonb'],
    ['bebidas_empresa_state','updated_by','uuid'],
    ['bebidas_empresa_state','atualizado_por','uuid']
  ];
  i integer;
begin
  for i in 1 .. array_length(colunas, 1) loop
    t := colunas[i][1]; c := colunas[i][2]; tipo := colunas[i][3];
    if exists (select 1 from information_schema.tables
               where table_schema='public' and table_name=t
                 and table_type='BASE TABLE') then
      execute format('alter table public.%I add column if not exists %I %s', t, c, tipo);
    end if;
  end loop;
  -- Colunas de variantes antigas não podem travar insert novo.
  foreach t in array array['bebidas_usuarios_senha','bebidas_sessoes_senha',
                           'bebidas_sessoes','bebidas_empresa_state'] loop
    if exists (select 1 from information_schema.tables
               where table_schema='public' and table_name=t
                 and table_type='BASE TABLE') then
      for c in select column_name from information_schema.columns
               where table_schema='public' and table_name=t
                 and column_name in ('token','senha','hash','sal','login','tipo',
                   'pin_hash','pin_sal','senha_hash','senha_sal','nome','papel',
                   'updated_by','atualizado_por','precisa_trocar_senha') loop
        execute format('alter table public.%I alter column %I drop not null', t, c);
      end loop;
      execute format('alter table public.%I enable row level security', t);
      execute format('revoke all on table public.%I from public, anon, authenticated', t);
    end if;
  end loop;
  -- Sessão antiga guardava "token": preenche token_hash a partir dele
  -- (hash do token, igual à conferência do login) onde estiver vazio.
  foreach t in array array['bebidas_sessoes_senha','bebidas_sessoes'] loop
    if exists (select 1 from information_schema.columns
               where table_schema='public' and table_name=t and column_name='token')
       and exists (select 1 from information_schema.columns
               where table_schema='public' and table_name=t and column_name='token_hash') then
      execute format(
        'update public.%I set token_hash = encode(digest(token, ''sha256''), ''hex'') '
        'where token_hash is null and token is not null and length(token) > 0', t);
    end if;
  end loop;
end $variantes$;

-- Espelha data/state/dados: variante antiga gravava so numa das tres;
-- '{}' nao pode esconder o conteudo real das outras.
update public.bebidas_empresa_state set
  data = coalesce(nullif(data, '{}'::jsonb), nullif(state, '{}'::jsonb),
                  nullif(dados, '{}'::jsonb), '{}'::jsonb),
  state = coalesce(nullif(data, '{}'::jsonb), nullif(state, '{}'::jsonb),
                   nullif(dados, '{}'::jsonb), '{}'::jsonb),
  dados = coalesce(nullif(data, '{}'::jsonb), nullif(state, '{}'::jsonb),
                   nullif(dados, '{}'::jsonb), '{}'::jsonb);

alter table public.bebidas_usuarios_senha enable row level security;
alter table public.bebidas_sessoes_senha enable row level security;
alter table public.bebidas_login_tentativas enable row level security;
revoke all on table public.bebidas_usuarios_senha from public, anon, authenticated;
revoke all on table public.bebidas_sessoes_senha from public, anon, authenticated;
revoke all on table public.bebidas_login_tentativas from public, anon, authenticated;

create or replace function public.bebidas_nome_norm(p_nome text)
returns text language sql immutable set search_path = public, extensions as $$
  select trim(regexp_replace(
    translate(lower(coalesce(p_nome, '')),
      'áàâãäéèêëíìîïóòôõöúùûüçñ',
      'aaaaaeeeeiiiiooooouuuucn'),
    '\s+', ' ', 'g'));
$$;

update public.bebidas_usuarios_senha set
  nome_norm = coalesce(nullif(nome_norm, ''), public.bebidas_nome_norm(nome)),
  papel = case when papel in ('admin','caixa','garcom','estoque','consulta')
               then papel else 'garcom' end,
  ativo = coalesce(ativo, true),
  senha_sal = coalesce(senha_sal, ''),
  senha_hash = coalesce(senha_hash, ''),
  atualizado_em = coalesce(atualizado_em, now());
create unique index if not exists bebidas_usuarios_senha_empresa_nome_uidx
  on public.bebidas_usuarios_senha (empresa_id, nome_norm);
do $idx_sessao$
begin
  begin
    create unique index if not exists bebidas_sessoes_senha_token_hash_uidx
      on public.bebidas_sessoes_senha (token_hash);
  exception when others then null; -- duplicidade antiga: não trava a migração
  end;
  if exists (select 1 from information_schema.tables
             where table_schema='public' and table_name='bebidas_sessoes'
               and table_type='BASE TABLE') then
    begin
      create unique index if not exists bebidas_sessoes_token_hash_uidx
        on public.bebidas_sessoes (token_hash);
    exception when others then null;
    end;
  end if;
end $idx_sessao$;
create unique index if not exists bebidas_login_tentativas_nome_uidx
  on public.bebidas_login_tentativas (nome_norm);
do $idx$
begin
  begin
    create unique index if not exists bebidas_empresa_state_empresa_uidx
      on public.bebidas_empresa_state (empresa_id);
  exception when others then null; -- já é PK/unique ou há duplicidade: não trava
  end;
end $idx$;

-- Cast seguro text->uuid: variante antiga guarda id em text; valor que
-- nao e uuid valido vira null em vez de quebrar a migracao inteira
-- (return type mismatch / operator does not exist: uuid = text).
create or replace function public.bebidas_uuid_seguro(p_valor text)
returns uuid language sql immutable set search_path = public, extensions as $$
  select case when trim(coalesce(p_valor, '')) ~
      '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    then trim(p_valor)::uuid else null end;
$$;

-- Remove TODAS as sobrecargas antigas das funcoes recriadas abaixo
-- (incl. bebidas_sessao_valida da variante com usuario_id/empresa_id
-- text retornando uuid): create or replace falha se o tipo de retorno
-- mudou. So funcoes sao removidas, nenhum dado e apagado.
do $drop_antigas$
declare f record;
begin
  for f in select p.oid::regprocedure as assinatura
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public'
             and p.proname in ('bebidas_sessao_valida','bebidas_empresa_unica',
               'bebidas_usuario_do_token','bebidas_ler_estado_token',
               'bebidas_gravar_estado_token','bebidas_trocar_minha_senha',
               'bebidas_sair_usuario','bebidas_importar_usuarios_senha',
               'bebidas_bootstrap_usuarios_senha','bebidas_login_usuario')
  loop
    execute 'drop function if exists ' || f.assinatura || ' cascade';
  end loop;
end $drop_antigas$;

-- Empresa real: descoberta do state existente, nunca inventada.
create or replace function public.bebidas_empresa_unica()
returns uuid language plpgsql stable security definer
set search_path = public, extensions as $$
declare v uuid; n integer;
begin
  select count(distinct nullif(trim(empresa_id::text), '')),
         public.bebidas_uuid_seguro(
           (array_agg(distinct nullif(trim(empresa_id::text), '')))[1])
    into n, v from public.bebidas_empresa_state
    where nullif(trim(empresa_id::text), '') is not null;
  if n <> 1 then return null; end if;
  return v;
end;
$$;

-- Importa usuariosLocais já sincronizados no state (mesmo sal/hash),
-- casando por nome_norm; id uuid é gerado pelo banco.
insert into public.bebidas_usuarios_senha
  (empresa_id, nome, nome_norm, papel, ativo, senha_sal, senha_hash, atualizado_em)
select distinct on (public.bebidas_uuid_seguro(s.empresa_id::text),
                    public.bebidas_nome_norm(u->>'nome'))
       public.bebidas_uuid_seguro(s.empresa_id::text)::text, trim(u->>'nome'), public.bebidas_nome_norm(u->>'nome'),
       case when u->>'papel' in ('admin','caixa','garcom','estoque','consulta')
            then u->>'papel' else 'garcom' end,
       coalesce((u->>'ativo')::boolean, true),
       coalesce(u->>'sal', ''), coalesce(u->>'hash', ''), now()
from public.bebidas_empresa_state s
cross join lateral jsonb_array_elements(
  case when jsonb_typeof(coalesce(nullif(s.data, '{}'::jsonb), nullif(s.state, '{}'::jsonb), nullif(s.dados, '{}'::jsonb), '{}'::jsonb)->'usuariosLocais') = 'array'
       then coalesce(nullif(s.data, '{}'::jsonb), nullif(s.state, '{}'::jsonb), nullif(s.dados, '{}'::jsonb), '{}'::jsonb)->'usuariosLocais' else '[]'::jsonb end) u
where coalesce(trim(u->>'nome'), '') <> ''
  and coalesce(u->>'sal', '') <> '' and coalesce(u->>'hash', '') <> ''
  and public.bebidas_uuid_seguro(s.empresa_id::text) is not null
order by public.bebidas_uuid_seguro(s.empresa_id::text), public.bebidas_nome_norm(u->>'nome'),
         coalesce(u->>'atualizadoEm', '') desc
on conflict (empresa_id, nome_norm) do update
  set nome = excluded.nome, papel = excluded.papel, ativo = excluded.ativo,
      senha_sal = excluded.senha_sal, senha_hash = excluded.senha_hash,
      atualizado_em = now();

create or replace function public.bebidas_senha_confere(
  p_sal text, p_hash text, p_senha text)
returns boolean language sql immutable set search_path = public, extensions as $$
  select coalesce(trim(p_sal), '') <> '' and (
    'sha256:' || encode(digest(trim(p_sal) || ':' || coalesce(p_senha, ''), 'sha256'), 'hex')
      = lower(trim(coalesce(p_hash, '')))
    or encode(digest(trim(p_sal) || ':' || coalesce(p_senha, ''), 'sha256'), 'hex')
      = lower(trim(coalesce(p_hash, ''))));
$$;

-- Login usuário + senha (assinatura que o app chama). Remove a variante
-- antiga (p_empresa_id, p_login, p_senha) que fazia o app cair no local.
drop function if exists public.bebidas_login_usuario(text, text, text);
drop function if exists public.bebidas_login_usuario(text, text);
create or replace function public.bebidas_login_usuario(p_nome text, p_senha text)
returns jsonb language plpgsql security definer
set search_path = public, extensions as $$
declare
  v_norm text := public.bebidas_nome_norm(p_nome);
  u public.bebidas_usuarios_senha;
  t public.bebidas_login_tentativas;
  v_token text;
begin
  if v_norm = '' or coalesce(p_senha, '') = '' then
    return jsonb_build_object('ok', false, 'motivo', 'senha');
  end if;
  select * into t from public.bebidas_login_tentativas where nome_norm = v_norm;
  if t is not null and t.bloqueado_ate is not null and t.bloqueado_ate > now() then
    return jsonb_build_object('ok', false, 'motivo', 'bloqueado',
      'minutos', greatest(1, ceil(extract(epoch from (t.bloqueado_ate - now())) / 60)::int));
  end if;
  select * into u from public.bebidas_usuarios_senha
    where nome_norm = v_norm or public.bebidas_nome_norm(nome) = v_norm
    order by ativo desc, atualizado_em desc limit 1;
  if u is null then
    return jsonb_build_object('ok', false, 'motivo', 'nao-encontrado',
      'erro', 'Usuário não está no banco. O Administrador precisa enviar o cadastro (Verificar).');
  end if;
  if not public.bebidas_senha_confere(u.senha_sal, u.senha_hash, p_senha) then
    insert into public.bebidas_login_tentativas (nome_norm, falhas, bloqueado_ate, atualizado_em)
    values (v_norm, 1, null, now())
    on conflict (nome_norm) do update
      set falhas = case when public.bebidas_login_tentativas.bloqueado_ate is not null
                          and public.bebidas_login_tentativas.bloqueado_ate <= now()
                        then 1 else public.bebidas_login_tentativas.falhas + 1 end,
          bloqueado_ate = case
            when (case when public.bebidas_login_tentativas.bloqueado_ate is not null
                        and public.bebidas_login_tentativas.bloqueado_ate <= now()
                       then 1 else public.bebidas_login_tentativas.falhas + 1 end) >= 5
            then now() + interval '5 minutes' else null end,
          atualizado_em = now();
    return jsonb_build_object('ok', false, 'motivo', 'senha',
      'erro', 'Senha não confere com o cadastro do banco (pode ter sido trocada só no aparelho).');
  end if;
  if not coalesce(u.ativo, true) then
    return jsonb_build_object('ok', false, 'motivo', 'desativado');
  end if;
  delete from public.bebidas_login_tentativas where nome_norm = v_norm;
  delete from public.bebidas_sessoes_senha where expira_em <= now();
  v_token := encode(gen_random_bytes(32), 'hex');
  insert into public.bebidas_sessoes_senha
    (empresa_id, usuario_id, token_hash, expira_em, ultimo_uso_em)
  values (public.bebidas_uuid_seguro(u.empresa_id::text)::text,
          public.bebidas_uuid_seguro(u.id::text)::text,
          encode(digest(v_token, 'sha256'), 'hex'),
          now() + interval '30 days', now());
  return jsonb_build_object('ok', true, 'token', v_token,
    'empresaId', u.empresa_id, 'empresaNome', '',
    'usuario', jsonb_build_object('id', u.id, 'nome', u.nome, 'papel', u.papel));
end;
$$;

drop function if exists public.bebidas_usuario_do_token(text);
create or replace function public.bebidas_usuario_do_token(p_token text)
returns public.bebidas_usuarios_senha
language sql stable security definer set search_path = public, extensions as $$
  select u.* from public.bebidas_sessoes_senha s
  join public.bebidas_usuarios_senha u on u.id::text = s.usuario_id::text
  where s.token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex')
    and s.expira_em > now() and s.revogada_em is null
    and coalesce(u.ativo, true)
  limit 1;
$$;

-- Sessao valida com retornos em text: casa com coluna uuid OU text da
-- variante antiga, sem return type mismatch.
create or replace function public.bebidas_sessao_valida(p_token text)
returns table (usuario_id text, empresa_id text, nome text, papel text)
language sql stable security definer set search_path = public, extensions as $$
  select u.id::text, u.empresa_id::text, u.nome, u.papel
  from public.bebidas_sessoes_senha s
  join public.bebidas_usuarios_senha u on u.id::text = s.usuario_id::text
  where s.token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex')
    and s.expira_em > now() and s.revogada_em is null
    and coalesce(u.ativo, true)
  limit 1;
$$;

drop function if exists public.bebidas_ler_estado_token(text);
create or replace function public.bebidas_ler_estado_token(p_token text)
returns jsonb language plpgsql security definer
set search_path = public, extensions as $$
declare u public.bebidas_usuarios_senha; s public.bebidas_empresa_state;
begin
  u := public.bebidas_usuario_do_token(p_token);
  if u is null then raise exception 'Sessão inválida. Entre com usuário e senha de novo.'; end if;
  update public.bebidas_sessoes_senha set ultimo_uso_em = now()
   where token_hash = encode(digest(coalesce(p_token,''), 'sha256'), 'hex');
  select * into s from public.bebidas_empresa_state where empresa_id::text = u.empresa_id::text;
  return jsonb_build_object(
    'data', coalesce(nullif(s.data, '{}'::jsonb), nullif(s.state, '{}'::jsonb), nullif(s.dados, '{}'::jsonb), '{}'::jsonb),
    'updated_at', coalesce(s.updated_at, s.atualizado_em),
    'usuario', jsonb_build_object('id', u.id, 'nome', u.nome, 'papel', u.papel));
end;
$$;

-- Grava respeitando o papel: seção fora do papel preserva a da nuvem
-- (nunca recusa a gravação inteira: mesas/balcão do Caixa sobem).
drop function if exists public.bebidas_gravar_estado_token(text, jsonb);
create or replace function public.bebidas_gravar_estado_token(p_token text, p_data jsonb)
returns timestamptz language plpgsql security definer
set search_path = public, extensions as $$
declare
  u public.bebidas_usuarios_senha; atual jsonb; secao text;
  permitidas text[]; agora timestamptz := now(); item jsonb;
begin
  u := public.bebidas_usuario_do_token(p_token);
  if u is null then raise exception 'Sessão inválida. Entre com usuário e senha de novo.'; end if;
  if u.papel = 'consulta' then
    raise exception 'Seu acesso é só de consulta (relatório).';
  end if;
  select coalesce(nullif(data, '{}'::jsonb), nullif(state, '{}'::jsonb), nullif(dados, '{}'::jsonb)) into atual
    from public.bebidas_empresa_state where empresa_id::text = u.empresa_id::text;
  atual := coalesce(atual, '{}'::jsonb);
  if u.papel <> 'admin' and atual <> '{}'::jsonb then
    permitidas := case u.papel
      when 'garcom' then array['mesas','balcoes','clientes','limpezasContas','apagados','atualizadoEm','catalogoVersao']
      when 'estoque' then array['produtos','apagados','atualizadoEm','catalogoVersao']
      when 'caixa' then array['mesas','balcoes','vendas','caixaDias','produtos','clientes','limpezasContas','apagados','atualizadoEm','catalogoVersao','vendasLimpeza','limpezaVendasInicialFeita']
      else array[]::text[] end;
    foreach secao in array array['config','configAtualizadoEm','produtos','mesas','balcoes','vendas','caixaDias','vendasLimpeza','clientes','limpezasContas','usuariosLocais'] loop
      if secao = any(permitidas) then
        if u.papel = 'caixa' and secao = 'produtos' then
          p_data := jsonb_set(p_data, '{produtos}', coalesce((
            select jsonb_agg(
              case when novo.id is not null
                   then velho.item || jsonb_build_object('estoque', novo.estoque)
                   else velho.item end)
            from jsonb_array_elements(coalesce(atual->'produtos', '[]'::jsonb))
              with ordinality as velho(item, ord)
            left join (
              select x->>'id' as id, x->'estoque' as estoque
              from jsonb_array_elements(coalesce(p_data->'produtos', '[]'::jsonb)) x
            ) novo on novo.id = velho.item->>'id'), '[]'::jsonb));
        end if;
        continue;
      end if;
      if atual ? secao then
        p_data := jsonb_set(p_data, array[secao], atual -> secao);
      else
        p_data := p_data - secao;
      end if;
    end loop;
  end if;
  insert into public.bebidas_empresa_state
    (empresa_id, data, state, dados, updated_at, atualizado_em, rev)
  values (public.bebidas_uuid_seguro(u.empresa_id::text), p_data, p_data, p_data, agora, agora, 1)
  on conflict (empresa_id) do update
    set data = excluded.data, state = excluded.state, dados = excluded.dados,
        updated_at = agora, atualizado_em = agora,
        rev = coalesce(public.bebidas_empresa_state.rev, 0) + 1;
  -- Cadastro acompanha o Admin (por nome_norm; id uuid fica o do banco).
  if u.papel = 'admin' and jsonb_typeof(p_data->'usuariosLocais') = 'array'
     and exists (select 1 from jsonb_array_elements(p_data->'usuariosLocais') adm
                 where adm->>'papel' = 'admin'
                   and coalesce((adm->>'ativo')::boolean, true)) then
    for item in select * from jsonb_array_elements(p_data->'usuariosLocais') loop
      if coalesce(trim(item->>'nome'), '') <> ''
         and coalesce(item->>'sal','') <> '' and coalesce(item->>'hash','') <> '' then
        insert into public.bebidas_usuarios_senha
          (empresa_id, nome, nome_norm, papel, ativo, senha_sal, senha_hash, atualizado_em)
        values (public.bebidas_uuid_seguro(u.empresa_id::text)::text, trim(item->>'nome'),
          public.bebidas_nome_norm(item->>'nome'),
          case when item->>'papel' in ('admin','caixa','garcom','estoque','consulta')
               then item->>'papel' else 'garcom' end,
          coalesce((item->>'ativo')::boolean, true),
          item->>'sal', lower(item->>'hash'), agora)
        on conflict (empresa_id, nome_norm) do update
          set nome = excluded.nome, papel = excluded.papel,
              ativo = excluded.ativo, senha_sal = excluded.senha_sal,
              senha_hash = excluded.senha_hash, atualizado_em = agora;
      end if;
    end loop;
    delete from public.bebidas_usuarios_senha x
    where x.empresa_id::text = u.empresa_id::text
      and not exists (
        select 1 from jsonb_array_elements(p_data->'usuariosLocais') y
        where public.bebidas_nome_norm(y->>'nome') = x.nome_norm);
  end if;
  return agora;
end;
$$;

drop function if exists public.bebidas_trocar_minha_senha(text, text, text, text);
create or replace function public.bebidas_trocar_minha_senha(
  p_token text, p_senha_atual text, p_sal text, p_hash text)
returns jsonb language plpgsql security definer
set search_path = public, extensions as $$
declare u public.bebidas_usuarios_senha; atual jsonb; novos jsonb;
begin
  u := public.bebidas_usuario_do_token(p_token);
  if u is null then raise exception 'Sessão inválida. Entre com usuário e senha de novo.'; end if;
  if not public.bebidas_senha_confere(u.senha_sal, u.senha_hash, p_senha_atual) then
    return jsonb_build_object('ok', false, 'motivo', 'senha-atual');
  end if;
  if coalesce(p_sal, '') = '' or coalesce(p_hash, '') !~ '^sha256:[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'motivo', 'formato');
  end if;
  update public.bebidas_usuarios_senha
    set senha_sal = p_sal, senha_hash = p_hash, atualizado_em = now()
    where id::text = u.id::text;
  select coalesce(nullif(data, '{}'::jsonb), nullif(state, '{}'::jsonb), nullif(dados, '{}'::jsonb)) into atual
    from public.bebidas_empresa_state where empresa_id::text = u.empresa_id::text;
  if atual is not null and jsonb_typeof(atual->'usuariosLocais') = 'array' then
    select coalesce(jsonb_agg(
      case when public.bebidas_nome_norm(item->>'nome') = u.nome_norm
        then item || jsonb_build_object('sal', p_sal, 'hash', p_hash,
               'atualizadoEm', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
        else item end), '[]'::jsonb)
      into novos from jsonb_array_elements(atual->'usuariosLocais') item;
    update public.bebidas_empresa_state
      set data = jsonb_set(atual, '{usuariosLocais}', novos),
          state = jsonb_set(atual, '{usuariosLocais}', novos),
          dados = jsonb_set(atual, '{usuariosLocais}', novos),
          updated_at = now(), atualizado_em = now()
      where empresa_id::text = u.empresa_id::text;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

drop function if exists public.bebidas_sair_usuario(text);
create or replace function public.bebidas_sair_usuario(p_token text)
returns boolean language sql security definer
set search_path = public, extensions as $$
  update public.bebidas_sessoes_senha set revogada_em = now()
  where token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex')
    and revogada_em is null
  returning true;
$$;

-- Importação autenticada (sessão antiga do dono): só sobe/atualiza por
-- nome_norm, nunca apaga ninguém. Empresa descoberta do state.
drop function if exists public.bebidas_importar_usuarios_senha(jsonb);
create or replace function public.bebidas_importar_usuarios_senha(p_usuarios jsonb)
returns jsonb language plpgsql security definer
set search_path = public, extensions as $$
declare
  m record; item jsonb; validos jsonb; atuais jsonb; mesclados jsonb;
  importados integer := 0; ignorados integer := 0; total integer;
begin
  select 'admin' as papel, public.bebidas_empresa_unica() as empresa_id
    into m where auth.uid() is not null;
  if m is null or m.papel <> 'admin' or m.empresa_id is null then
    raise exception 'Só o Administrador envia os usuários com senha para o banco.';
  end if;
  if jsonb_typeof(p_usuarios) <> 'array'
     or jsonb_array_length(p_usuarios) = 0
     or jsonb_array_length(p_usuarios) > 200 then
    raise exception 'Lista de usuários inválida.';
  end if;
  select coalesce(jsonb_agg(u), '[]'::jsonb) into validos
  from jsonb_array_elements(p_usuarios) u
  where coalesce(trim(u->>'nome'), '') <> ''
    and coalesce(u->>'sal', '') <> ''
    and lower(coalesce(u->>'hash', '')) ~ '^(sha256:)?[0-9a-f]{64}$';
  ignorados := jsonb_array_length(p_usuarios) - jsonb_array_length(validos);
  if not exists (select 1 from jsonb_array_elements(validos) u
                 where u->>'papel' = 'admin'
                   and coalesce((u->>'ativo')::boolean, true)) then
    raise exception 'A lista precisa ter pelo menos um Administrador ativo com senha.';
  end if;
  for item in select * from jsonb_array_elements(validos) loop
    insert into public.bebidas_usuarios_senha
      (empresa_id, nome, nome_norm, papel, ativo, senha_sal, senha_hash, atualizado_em)
    values (public.bebidas_uuid_seguro(m.empresa_id::text)::text, trim(item->>'nome'),
      public.bebidas_nome_norm(item->>'nome'),
      case when item->>'papel' in ('admin','caixa','garcom','estoque','consulta')
           then item->>'papel' else 'garcom' end,
      coalesce((item->>'ativo')::boolean, true),
      item->>'sal', lower(item->>'hash'), now())
    on conflict (empresa_id, nome_norm) do update
      set nome = excluded.nome, papel = excluded.papel, ativo = excluded.ativo,
          senha_sal = excluded.senha_sal, senha_hash = excluded.senha_hash,
          atualizado_em = now();
    importados := importados + 1;
  end loop;
  select coalesce(coalesce(nullif(data, '{}'::jsonb), nullif(state, '{}'::jsonb), nullif(dados, '{}'::jsonb), '{}'::jsonb)->'usuariosLocais', '[]'::jsonb) into atuais
  from public.bebidas_empresa_state where empresa_id::text = m.empresa_id::text;
  atuais := case when jsonb_typeof(atuais) = 'array' then atuais else '[]'::jsonb end;
  select coalesce(jsonb_agg(u), '[]'::jsonb) into mesclados
  from jsonb_array_elements(atuais) u
  where not exists (select 1 from jsonb_array_elements(validos) v
    where public.bebidas_nome_norm(v->>'nome')
        = public.bebidas_nome_norm(u->>'nome'));
  mesclados := mesclados || validos;
  update public.bebidas_empresa_state
    set data = jsonb_set(coalesce(nullif(data, '{}'::jsonb), nullif(state, '{}'::jsonb), nullif(dados, '{}'::jsonb), '{}'::jsonb), '{usuariosLocais}', mesclados),
        state = jsonb_set(coalesce(nullif(data, '{}'::jsonb), nullif(state, '{}'::jsonb), nullif(dados, '{}'::jsonb), '{}'::jsonb), '{usuariosLocais}', mesclados),
        dados = jsonb_set(coalesce(nullif(data, '{}'::jsonb), nullif(state, '{}'::jsonb), nullif(dados, '{}'::jsonb), '{}'::jsonb), '{usuariosLocais}', mesclados),
        updated_at = now(), atualizado_em = now()
    where empresa_id::text = m.empresa_id::text;
  select count(*) into total from public.bebidas_usuarios_senha
  where empresa_id::text = m.empresa_id::text;
  return jsonb_build_object('ok', true, 'importados', importados,
    'ignorados', ignorados, 'total', total);
end;
$$;

-- Bootstrap único: tabela vazia + uma empresa no state + senha do
-- Administrador conferindo. Fecha para sempre após o 1º cadastro.
drop function if exists public.bebidas_bootstrap_usuarios_senha(jsonb, text, text);
drop function if exists public.bebidas_bootstrap_usuarios_senha(jsonb);
create or replace function public.bebidas_bootstrap_usuarios_senha(p_payload jsonb)
returns jsonb language plpgsql security definer
set search_path = public, extensions as $$
declare
  p_usuarios jsonb := p_payload -> 'usuarios';
  p_admin_nome text := p_payload ->> 'admin_nome';
  p_admin_senha text := p_payload ->> 'admin_senha';
  v_empresa uuid; v_empresas integer; item jsonb; validos jsonb;
  admin_item jsonb; atuais jsonb; mesclados jsonb; importados integer := 0;
begin
  perform pg_advisory_xact_lock(hashtext('bebidas_bootstrap_usuarios_senha'));
  if exists (select 1 from public.bebidas_usuarios_senha) then
    raise exception 'Bootstrap já feito: já existem usuários no banco. Entre com usuário e senha.';
  end if;
  select count(distinct nullif(trim(empresa_id::text), '')) into v_empresas
    from public.bebidas_empresa_state
    where nullif(trim(empresa_id::text), '') is not null;
  if v_empresas <> 1 then
    raise exception 'Bootstrap recusado: esperava uma única empresa no banco.';
  end if;
  v_empresa := public.bebidas_empresa_unica();
  if jsonb_typeof(p_usuarios) <> 'array'
     or jsonb_array_length(p_usuarios) = 0
     or jsonb_array_length(p_usuarios) > 200 then
    raise exception 'Lista de usuários inválida.';
  end if;
  select coalesce(jsonb_agg(u), '[]'::jsonb) into validos
  from jsonb_array_elements(p_usuarios) u
  where coalesce(trim(u->>'nome'), '') <> ''
    and coalesce(u->>'sal', '') <> ''
    and lower(coalesce(u->>'hash', '')) ~ '^(sha256:)?[0-9a-f]{64}$'
    and u->>'papel' in ('admin','caixa','garcom','estoque','consulta');
  if jsonb_array_length(validos) <> jsonb_array_length(p_usuarios) then
    raise exception 'Lista de usuários inválida: algum usuário sem nome, senha ou acesso válido.';
  end if;
  if (select count(distinct public.bebidas_nome_norm(u->>'nome'))
        from jsonb_array_elements(validos) u) <> jsonb_array_length(validos) then
    raise exception 'Lista de usuários inválida: nome repetido.';
  end if;
  select u into admin_item from jsonb_array_elements(validos) u
  where public.bebidas_nome_norm(u->>'nome') = public.bebidas_nome_norm(p_admin_nome)
    and u->>'papel' = 'admin' and coalesce((u->>'ativo')::boolean, true)
  limit 1;
  if admin_item is null then
    raise exception 'A lista precisa ter o Administrador ativo que está enviando.';
  end if;
  if not public.bebidas_senha_confere(
       admin_item->>'sal', admin_item->>'hash', p_admin_senha) then
    raise exception 'Senha do Administrador não confere.';
  end if;
  for item in select * from jsonb_array_elements(validos) loop
    insert into public.bebidas_usuarios_senha
      (empresa_id, nome, nome_norm, papel, ativo, senha_sal, senha_hash, atualizado_em)
    values (public.bebidas_uuid_seguro(v_empresa::text)::text, trim(item->>'nome'),
      public.bebidas_nome_norm(item->>'nome'), item->>'papel',
      coalesce((item->>'ativo')::boolean, true),
      item->>'sal', lower(item->>'hash'), now());
    importados := importados + 1;
  end loop;
  select coalesce(coalesce(nullif(data, '{}'::jsonb), nullif(state, '{}'::jsonb), nullif(dados, '{}'::jsonb), '{}'::jsonb)->'usuariosLocais', '[]'::jsonb) into atuais
  from public.bebidas_empresa_state where empresa_id::text = v_empresa::text;
  atuais := case when jsonb_typeof(atuais) = 'array' then atuais else '[]'::jsonb end;
  select coalesce(jsonb_agg(u), '[]'::jsonb) into mesclados
  from jsonb_array_elements(atuais) u
  where not exists (select 1 from jsonb_array_elements(validos) v
    where public.bebidas_nome_norm(v->>'nome')
        = public.bebidas_nome_norm(u->>'nome'));
  mesclados := mesclados || validos;
  update public.bebidas_empresa_state
    set data = jsonb_set(coalesce(nullif(data, '{}'::jsonb), nullif(state, '{}'::jsonb), nullif(dados, '{}'::jsonb), '{}'::jsonb), '{usuariosLocais}', mesclados),
        state = jsonb_set(coalesce(nullif(data, '{}'::jsonb), nullif(state, '{}'::jsonb), nullif(dados, '{}'::jsonb), '{}'::jsonb), '{usuariosLocais}', mesclados),
        dados = jsonb_set(coalesce(nullif(data, '{}'::jsonb), nullif(state, '{}'::jsonb), nullif(dados, '{}'::jsonb), '{}'::jsonb), '{usuariosLocais}', mesclados),
        updated_at = now(), atualizado_em = now()
    where empresa_id::text = v_empresa::text;
  return jsonb_build_object('ok', true, 'bootstrap', true,
    'importados', importados, 'total', importados);
end;
$$;

revoke all on function public.bebidas_nome_norm(text) from public, anon, authenticated;
revoke all on function public.bebidas_senha_confere(text, text, text) from public, anon, authenticated;
revoke all on function public.bebidas_usuario_do_token(text) from public, anon, authenticated;
revoke all on function public.bebidas_uuid_seguro(text) from public, anon, authenticated;
revoke all on function public.bebidas_sessao_valida(text) from public, anon, authenticated;
revoke all on function public.bebidas_empresa_unica() from public, anon, authenticated;
revoke all on function public.bebidas_login_usuario(text, text) from public;
revoke all on function public.bebidas_ler_estado_token(text) from public;
revoke all on function public.bebidas_gravar_estado_token(text, jsonb) from public;
revoke all on function public.bebidas_trocar_minha_senha(text, text, text, text) from public;
revoke all on function public.bebidas_sair_usuario(text) from public;
revoke all on function public.bebidas_importar_usuarios_senha(jsonb) from public, anon;
revoke all on function public.bebidas_bootstrap_usuarios_senha(jsonb) from public;
grant execute on function public.bebidas_login_usuario(text, text) to anon, authenticated;
grant execute on function public.bebidas_ler_estado_token(text) to anon, authenticated;
grant execute on function public.bebidas_gravar_estado_token(text, jsonb) to anon, authenticated;
grant execute on function public.bebidas_trocar_minha_senha(text, text, text, text) to anon, authenticated;
grant execute on function public.bebidas_sair_usuario(text) to anon, authenticated;
grant execute on function public.bebidas_importar_usuarios_senha(jsonb) to authenticated;
grant execute on function public.bebidas_bootstrap_usuarios_senha(jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
`;

function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function esc(t) { return String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function reais(centavos) { return L.formatarReais(centavos); }
function hojeISO() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function horaDe(iso) { return iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''; }
function tempoAberta(iso) {
  if (!iso) return '';
  const min = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (min < 60) return min + ' min';
  return Math.floor(min / 60) + 'h' + String(min % 60).padStart(2, '0');
}

function estadoPadrao() {
  const agora = new Date().toISOString();
  return {
    config: {
      nomeEmpresa: NOME_PADRAO, logo: LOGO_PADRAO, telefone: '', endereco: '',
      chavePix: '', cidadePix: 'Lauro de Freitas', quantidadeMesas: 4, quantidadeBalcoes: 4,
      taxaServicoPercentual: 0, controlarEstoque: true,
    },
    // Aparelho novo: config padrão é antiga de propósito, para a
    // config da nuvem (Pix, mesas) vencer no primeiro merge.
    configAtualizadoEm: '1970-01-01T00:00:00.000Z',
    catalogoVersao: L.VERSAO_CATALOGO,
    apagados: { produtos: {}, mesas: {}, balcoes: {}, vendas: {}, usuariosLocais: {} },
    limpezaVendasInicialFeita: true,
    // Instalação nova já nasce com preços de Lauro e estoque zerado:
    // o marco impede a migração de zerar de novo o que for cadastrado.
    precosReaisLauro: { versao: 1, em: agora, fonte: 'Preços aproximados de Lauro de Freitas/BA, pesquisa de 21/12/2026 (precos-reais-lauro.md)' },
    produtos: L.CATALOGO_EXEMPLOS.filter(item => !L.DUPLICADOS_CATALOGO[item.chave]).map(item => ({
      id: uid(), chaveExemplo: item.chave, nome: item.nome, categoria: item.categoria,
      precoUnidade: item.precoUnidade, precoCaixa: item.precoCaixa,
      ...(item.precoDose ? { precoDose: item.precoDose, precoGarrafa: item.precoGarrafa, dosesPorGarrafa: item.dosesPorGarrafa } : {}),
      unidadesPorCaixa: item.unidadesPorCaixa, estoque: 0,
      codigoBarras: '', ativo: true, exemplo: true, foto: item.foto,
      migracaoPrecosEm: agora, updatedAt: agora,
    })),
    mesas: {},       // numero -> { nome, abertaEm, itens:[], observacao, atualizadoEm }
    balcoes: {},     // comanda -> { nome, abertaEm, itens:[], atualizadoEm } (Balcão 1..4, contas separadas)
    vendas: [],      // { id, origem, mesa, cliente, itens, subtotal, taxaServico, desconto, total, pagamentos, fechadaEm, cancelada }
    clientes: [],    // seção antiga mantida só p/ compatibilidade de sincronização (não é mais mostrada nem alimentada)
    usuariosLocais: [], // usuários locais com senha (só sal+hash, nunca a senha): { id, nome, papel, ativo, sal, hash, criadoEm, atualizadoEm }
    limpezasContas: [], // log de contas limpas: { id, em, origem, numero, cliente, itens, total, usuarioNome, usuarioEmail, papel }
    caixaDias: {},   // 'AAAA-MM-DD' -> { abertura, movimentos:[{id,tipo,valor,obs,em}], contado, fechadoEm, atualizadoEm }
    atualizadoEm: new Date().toISOString(),
  };
}

/* Migrações seguras ao abrir: catálogo novo, fotos, nome/logo padrão.
   Não sobrescreve nome/logo/preço/estoque/foto que o dono já tenha trocado. */
function migrarEstado(dados) {
  const padrao = estadoPadrao();
  dados.config = { ...padrao.config, ...(dados.config || {}) };
  dados.produtos = dados.produtos || [];
  dados.mesas = dados.mesas || {};
  dados.balcoes = dados.balcoes || {};
  dados.vendas = dados.vendas || [];
  dados.caixaDias = dados.caixaDias || {};
  dados.clientes = dados.clientes || [];
  dados.limpezasContas = Array.isArray(dados.limpezasContas) ? dados.limpezasContas : [];
  dados.usuariosLocais = Array.isArray(dados.usuariosLocais) ? dados.usuariosLocais : [];
  dados.apagados = dados.apagados || { produtos: {}, mesas: {}, balcoes: {} };
  dados.apagados.produtos = dados.apagados.produtos || {};
  dados.apagados.mesas = dados.apagados.mesas || {};
  dados.apagados.balcoes = dados.apagados.balcoes || {};
  dados.apagados.vendas = dados.apagados.vendas || {};
  dados.apagados.usuariosLocais = dados.apagados.usuariosLocais || {};
  let alterou = false;
  if (!dados.config.nomeEmpresa || dados.config.nomeEmpresa === 'Distribuidora de Bebidas') {
    dados.config.nomeEmpresa = NOME_PADRAO; alterou = true;
  }
  if (!dados.config.logo) { dados.config.logo = LOGO_PADRAO; alterou = true; }
  const semSufixo = L.removerSufixoExemplo(dados.produtos);
  if (semSufixo.alterados) { dados.produtos = semSufixo.produtos; alterou = true; }
  const catalogo = L.aplicarCatalogoExemplos(dados.produtos, dados.catalogoVersao, uid);
  if (catalogo.alterados) { dados.produtos = catalogo.produtos; alterou = true; }
  if (dados.catalogoVersao !== catalogo.versao) { dados.catalogoVersao = catalogo.versao; alterou = true; }
  const fotos = L.aplicarFotosExemplos(dados.produtos);
  if (fotos.alterados) { dados.produtos = fotos.produtos; alterou = true; }
  const doseGarrafa = L.aplicarDoseGarrafa(dados.produtos);
  if (doseGarrafa.alterados) { dados.produtos = doseGarrafa.produtos; alterou = true; }
  const limpezaDup = L.limparDuplicados(dados);
  if (limpezaDup.removidos.length || JSON.stringify(limpezaDup.estado.produtos) !== JSON.stringify(dados.produtos)) {
    Object.assign(dados, limpezaDup.estado); alterou = true;
  }
  // Limpeza única das vendas de teste pedida pelo dono: zera o histórico,
  // devolve o estoque e marca para venda antiga não voltar na sincronização.
  if (!dados.limpezaVendasInicialFeita) {
    Object.assign(dados, L.limparVendas(dados).estado);
    alterou = true;
  }
  // Preços reais de Lauro + estoque zerado (pedido de 21/12/2026): roda
  // uma vez, depois da limpeza de vendas (que devolve estoque e não pode
  // desfazer o zeramento), e fica registrada no marco precosReaisLauro.
  if (!dados.precosReaisLauro) {
    Object.assign(dados, L.aplicarPrecosReaisEstoqueZero(dados).estado);
    alterou = true;
  }
  const itensDose = L.migrarItensDoseGarrafa(dados);
  if (itensDose.alterados) { Object.assign(dados, itensDose.estado); alterou = true; }
  // Carrinho único antigo (se algum aparelho tiver guardado) vira Balcão 1.
  if (Array.isArray(dados.carrinhoBalcao) && dados.carrinhoBalcao.length && !dados.balcoes[1]) {
    dados.balcoes[1] = { nome: dados.clienteBalcao || '', abertaEm: new Date().toISOString(), itens: dados.carrinhoBalcao };
    alterou = true;
  }
  if ('carrinhoBalcao' in dados || 'clienteBalcao' in dados) {
    delete dados.carrinhoBalcao; delete dados.clienteBalcao; alterou = true;
  }
  return alterou;
}

let estado = carregarLocal();
let balcaoSelecionado = 1; // comanda do balcão em atendimento (Balcão 1..4)
let buscaBalcao = '', buscaProdutos = '', buscaAvulsa = '';
let categoriaAvulsa = 'Todas';
/* Venda avulsa (levar pra casa): itens só neste aparelho até fechar;
   guardados no navegador pra não perder se atualizar/recarregar. */
let itensAvulsa = (() => { try { return JSON.parse(localStorage.getItem('bebidas-avulsa-itens') || '[]'); } catch (e) { return []; } })();
function guardarItensAvulsa() { try { localStorage.setItem('bebidas-avulsa-itens', JSON.stringify(itensAvulsa)); } catch (e) {} }
let categoriaBalcao = 'Todas', categoriaMesa = 'Todas', categoriaProdutos = 'Todas';
let mesaAbertaDetalhe = null; // número da mesa em atendimento
let visaoGrade = 'compacta'; // padrão: cards compactos, foto pequena
try { if (localStorage.getItem('bebidasVisaoGrade') === 'foto') visaoGrade = 'foto'; } catch (e) {}
function htmlBotaoVisao() {
  return `<button class="btn claro alternarVisao" data-alternar-visao aria-label="Alternar tamanho dos cards">${visaoGrade === 'compacta' ? '🖼 Foto' : '▦ Compacto'}</button>`;
}
function ligarAlternarVisao(raiz, atualizarGrade) {
  const btn = raiz.querySelector('[data-alternar-visao]');
  if (!btn) return;
  btn.onclick = () => {
    visaoGrade = visaoGrade === 'compacta' ? 'foto' : 'compacta';
    try { localStorage.setItem('bebidasVisaoGrade', visaoGrade); } catch (e) {}
    btn.outerHTML = htmlBotaoVisao();
    ligarAlternarVisao(raiz, atualizarGrade);
    atualizarGrade();
  };
}
let usuario = null;           // usuário Supabase
/* Acesso/papel: sem login é o dono neste aparelho (modo local, tudo liberado).
   Logado sem o SQL novo rodado: modo antigo de um dono só (admin).
   Com o SQL rodado: papel da empresa manda (admin/caixa/garcom/estoque/consulta). */
let acesso = { modo: 'local', papel: 'admin', status: 'ativo', empresaId: null, empresaNome: '' };
let sqlEquipePendente = false; // true quando o banco ainda não tem usuários/papéis
let acessoCarregando = false;  // consultando bebidas_meu_acesso agora
let acessoErro = '';           // erro da consulta de acesso (a seção mostra, nunca some)
let usuariosEmpresa = null;    // lista carregada em Config (admin)
/* Usuário local com senha (Rosa etc.): entra na tela de acesso ao abrir,
   sem e-mail. A sessão do dono no Supabase continua por trás para
   sincronizar; quem manda nas permissões da tela é o papel local. */
let sessaoLocal = null;        // { id, nome, papel } de quem entrou com senha local
/* Login usuário+senha direto no banco (24/12/2026): ao entrar, o banco
   devolve um token de sessão e este aparelho sincroniza sozinho, sem
   ativação e sem e-mail de dono. O token fica guardado neste aparelho
   (só vale para este usuário, expira em 30 dias e o logoff apaga). */
const CHAVE_TOKEN_SENHA = 'distribuidora-bebidas-token-senha-v1';
let tokenSenha = null;         // { token, usuarioId }
try { tokenSenha = JSON.parse(localStorage.getItem(CHAVE_TOKEN_SENHA) || 'null'); } catch (e) {}
if (!tokenSenha || !tokenSenha.token) tokenSenha = null;
let loginSenhaDisponivel = null; // null = ainda não sei; false = falta rodar a migração no banco
function guardarTokenSenha(token, usuarioId, empresaId) {
  tokenSenha = token ? { token, usuarioId, empresaId: empresaId || (tokenSenha && tokenSenha.empresaId) || null } : null;
  try {
    if (tokenSenha) localStorage.setItem(CHAVE_TOKEN_SENHA, JSON.stringify(tokenSenha));
    else localStorage.removeItem(CHAVE_TOKEN_SENHA);
  } catch (e) {}
}
function temSincronizacao() { return !!tokenSenha || !!usuario; }
function erroMigracaoPendente(e) {
  const msg = String((e && (e.message || e.code)) || e || '');
  return /pgrst202|could not find the function|function .* does not exist|schema cache/i.test(msg);
}
let donoLiberado = false;      // entrou como Administrador (e-mail) nesta abertura
/* A tela de acesso vale na ABERTURA (e ao trocar de usuário): se o
   cadastro chegar depois pela sincronização, não tranca quem já está
   usando; vale na próxima abertura. */
/* Aparelho novo também cai na tela de usuário e senha: é entrando
   assim que ele sincroniza sozinho, sem conhecer os nomes antes.
   Quem ainda não tem nenhum usuário usa "Primeira vez" no cartão. */
let gateArmado = true;
/* Sessão persiste neste aparelho (24/12/2026, regra do Cláudio):
   recarregar/atualizar a tela ou reabrir o sistema NUNCA pede usuário
   e senha de novo. Só pede login depois de logoff ou se a sessão
   vencer de verdade no banco. Antes a sessão só era retomada por
   5 minutos via sessionStorage e recarregar caía no login. */
const CHAVE_SESSAO_LOCAL = 'distribuidora-bebidas-sessao-local-v1';
function guardarSessaoLocalPersistida() {
  try {
    if (sessaoLocal) localStorage.setItem(CHAVE_SESSAO_LOCAL, JSON.stringify(sessaoLocal));
    else localStorage.removeItem(CHAVE_SESSAO_LOCAL);
  } catch (e) {}
}
try {
  const salva = JSON.parse(localStorage.getItem(CHAVE_SESSAO_LOCAL) || 'null');
  if (salva && salva.id && salva.nome && salva.papel &&
      (!tokenSenha || !tokenSenha.usuarioId || tokenSenha.usuarioId === salva.id)) {
    sessaoLocal = { id: salva.id, nome: salva.nome, papel: salva.papel };
    acesso = { modo: tokenSenha ? 'senha' : acesso.modo, papel: salva.papel,
      status: 'ativo', empresaId: (tokenSenha && tokenSenha.empresaId) || null, empresaNome: '' };
  }
  const retomada = JSON.parse(sessionStorage.getItem('bebidasSessaoRetomada') || 'null');
  sessionStorage.removeItem('bebidasSessaoRetomada');
  if (retomada && Date.now() - retomada.quando < 5 * 60 * 1000) {
    sessaoLocal = retomada.sessaoLocal || sessaoLocal;
    donoLiberado = !!retomada.donoLiberado;
  }
} catch (e) {}
function temUsuariosLocais() { return L.precisaTelaAcessoLocal(estado.usuariosLocais); }
let gateUsuarioPrefill = ''; // nome vindo do botão "Entrar como ..." do e-mail do dono
function precisaGate() {
  if (sessaoLocal) return false;
  /* Ninguém logado = tela de usuário e senha, em qualquer aparelho.
     Cadastro criado durante o uso (primeira vez, criando o
     Administrador) não tranca quem já está usando: vale na próxima
     abertura ou no logoff, que armam o gate. */
  return gateArmado;
}
function mostrarTelaLogin() {
  gateArmado = true;
  fecharModal();
  renderizarTudo();
}
function papelAtual() { return sessaoLocal ? sessaoLocal.papel : (acesso.papel || 'admin'); }
function nomeUsuarioAtual() {
  if (sessaoLocal) return sessaoLocal.nome;
  return (acesso && acesso.nome) || '';
}
function emailUsuarioAtual() {
  if (sessaoLocal) return ''; // funcionário local não é o e-mail do dono
  return usuario ? (usuario.email || '') : '';
}
function pode(acao) { return L.pode(papelAtual(), acao); }
function exigir(acao, mensagem) {
  if (pode(acao)) return true;
  toast(mensagem || ('Seu acesso (' + L.nomePapel(papelAtual()) + ') não permite isso.'));
  return false;
}
let syncStatus = 'local';     // local | sincronizando | sincronizado | sem-tabela | erro
let supabaseClient = null;
let timerSync = null;

/* Espelho dos usuarios com senha neste aparelho, em chave propria:
   independente da sessao do dono e do estado geral. Se o estado for
   substituido numa sincronizacao/restauracao, o cadastro (sal+hash)
   continua reconhecido na tela de login sem sessao. No iPhone, o
   atalho da tela inicial tem armazenamento separado do Safari: por
   isso o dono entra com e-mail uma vez no atalho, sincroniza a equipe
   e o espelho passa a valer ali nas proximas aberturas. */
function lerEspelhoUsuarios() {
  try {
    const espelho = JSON.parse(localStorage.getItem(CHAVE_USUARIOS_APARELHO) || 'null');
    if (espelho && Array.isArray(espelho.usuariosLocais)) return espelho;
  } catch (e) {}
  return { usuariosLocais: [], apagadosUsuariosLocais: {} };
}
function gravarEspelhoUsuarios() {
  try {
    localStorage.setItem(CHAVE_USUARIOS_APARELHO, JSON.stringify({
      usuariosLocais: estado.usuariosLocais || [],
      apagadosUsuariosLocais: (estado.apagados && estado.apagados.usuariosLocais) || {},
      atualizadoEm: new Date().toISOString(),
    }));
  } catch (e) {}
}
function aplicarEspelhoUsuarios(dados) {
  const espelho = lerEspelhoUsuarios();
  dados.apagados = dados.apagados || {};
  const apagados = { ...(espelho.apagadosUsuariosLocais || {}) };
  for (const [id, ts] of Object.entries(dados.apagados.usuariosLocais || {})) {
    if (!apagados[id] || String(ts) > String(apagados[id])) apagados[id] = ts;
  }
  dados.apagados.usuariosLocais = apagados;
  dados.usuariosLocais = L.mesclarUsuariosLocais(
    dados.usuariosLocais || [], espelho.usuariosLocais || [], apagados, 0, 0);
  return dados;
}
/* Confirmação de sincronização dos usuários com senha: guardamos a
   assinatura da seção que a nuvem confirmou ter. Cadastro feito sem a
   sessão do dono (modo local ou outro contexto do iPhone) ficava só
   naquele aparelho, sem aviso, e nos outros a senha "não conferia"
   (foto 21/12: Irlan). Agora divergência aparece em Configurações e
   no ato do cadastro, nunca falha em silêncio. */
function assinaturaUsuariosAtual() {
  return L.assinaturaUsuariosLocais(estado.usuariosLocais || [],
    (estado.apagados && estado.apagados.usuariosLocais) || {});
}
function usuariosSincronizados() {
  if (!(estado.usuariosLocais || []).length &&
      !Object.keys((estado.apagados && estado.apagados.usuariosLocais) || {}).length) return true;
  try { return localStorage.getItem(CHAVE_USUARIOS_CONFIRMADOS) === assinaturaUsuariosAtual(); }
  catch (e) { return false; }
}
function marcarUsuariosConfirmados(assinatura) {
  try { localStorage.setItem(CHAVE_USUARIOS_CONFIRMADOS, assinatura); } catch (e) {}
}
function carregarLocal() {
  try {
    const bruto = localStorage.getItem(CHAVE_LOCAL);
    if (bruto) {
      const dados = JSON.parse(bruto);
      migrarEstado(dados);
      aplicarEspelhoUsuarios(dados);
      try { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(dados)); } catch (e) {}
      return dados;
    }
  } catch (e) { /* começa do padrão */ }
  return aplicarEspelhoUsuarios(estadoPadrao());
}

/* ---- Sincronização celular + computador, sem perder dados ----
   Tudo salva primeiro no aparelho. Alterações entram na fila de pendências
   e sobem quando há internet e login. Ao sincronizar, o estado local e o
   da nuvem são unidos por entidade (merge), nunca "o último inteiro vence". */
let pendenteSync = false;
let ultimaSyncEm = '';
try {
  const salvo = JSON.parse(localStorage.getItem(CHAVE_SYNC) || '{}');
  pendenteSync = !!salvo.pendente;
  ultimaSyncEm = salvo.ultimaSyncEm || '';
} catch (e) {}
let sincronizandoAgora = false;
let syncDeNovo = false;
let atualizandoMesasManual = false;
let ultimaLeituraMesasBalcaoEm = 0; // última leitura da nuvem que trouxe mesas/balcão
let ultimoErroSync = ''; // erro real do último ciclo, mostrado no Atualizar mesas
let detalheLoginBanco = ''; // motivo real do banco recusar o login (24/12: Emily)
let canalRealtime = null;
let canalAviso = null;      // broadcast: avisa os outros aparelhos na hora
let nomeCanalAvisoAtual = '';
let ultimoAvisoRecebidoEm = 0;
let timerAviso = null;
let ultimoCicloSyncEm = 0;
let ultimaAtividadeEm = Date.now();
let ultimoAcessoLeveEm = 0;
let snapshotSalvo = null;

function gravarSyncLocal() {
  try { localStorage.setItem(CHAVE_SYNC, JSON.stringify({ pendente: pendenteSync, ultimaSyncEm })); } catch (e) {}
}
function cloneEstado(e) { return JSON.parse(JSON.stringify(e)); }
snapshotSalvo = cloneEstado(estado);
function semCarimbo(item) {
  if (!item || typeof item !== 'object') return item;
  const copia = { ...item };
  delete copia.updatedAt; delete copia.atualizadoEm;
  return copia;
}
/* Carimba o que mudou desde o último salvamento e registra exclusões,
   para o merge saber qual edição é mais nova e o que foi apagado. */
function carimbarAlteracoes() {
  const agora = new Date().toISOString();
  estado.apagados = estado.apagados || { produtos: {}, mesas: {}, balcoes: {} };
  estado.apagados.produtos = estado.apagados.produtos || {};
  estado.apagados.mesas = estado.apagados.mesas || {};
  estado.apagados.balcoes = estado.apagados.balcoes || {};
  estado.apagados.vendas = estado.apagados.vendas || {};
  estado.apagados.usuariosLocais = estado.apagados.usuariosLocais || {};
  if (!snapshotSalvo) { snapshotSalvo = cloneEstado(estado); return; }
  const antesProd = new Map((snapshotSalvo.produtos || []).map(p => [p.id, p]));
  for (const p of estado.produtos || []) {
    const antes = antesProd.get(p.id);
    if (!antes || JSON.stringify(semCarimbo(antes)) !== JSON.stringify(semCarimbo(p))) {
      p.updatedAt = agora;
      // Produto criado/editado depois da migração de preços ganha o
      // carimbo dela, para o merge não zerar o estoque dele de novo.
      if (estado.precosReaisLauro && !p.migracaoPrecosEm) {
        p.migracaoPrecosEm = estado.precosReaisLauro.em;
      }
    }
    antesProd.delete(p.id);
  }
  for (const id of antesProd.keys()) estado.apagados.produtos[id] = agora;
  const antesVendas = new Map((snapshotSalvo.vendas || []).map(v => [v.id, v]));
  for (const v of estado.vendas || []) {
    const antes = antesVendas.get(v.id);
    if (!antes || JSON.stringify(semCarimbo(antes)) !== JSON.stringify(semCarimbo(v))) {
      v.updatedAt = agora;
      if (v.cancelada && !(antes && antes.cancelada)) v.canceladaEm = agora;
    }
  }
  const contaVazia = c => !(c.itens || []).length && !String(c.nome || '').trim();
  const antesMesas = snapshotSalvo.mesas || {};
  for (const [n, mesa] of Object.entries(estado.mesas || {})) {
    const antes = antesMesas[n];
    // Conta vazia de só abrir a tela não ganha carimbo novo.
    if (!contaVazia(mesa) &&
        (!antes || JSON.stringify(semCarimbo(antes)) !== JSON.stringify(semCarimbo(mesa)))) mesa.atualizadoEm = agora;
  }
  for (const n of Object.keys(antesMesas)) {
    if (!estado.mesas[n]) estado.apagados.mesas[n] = agora;
  }
  const antesBalcoes = snapshotSalvo.balcoes || {};
  for (const [n, comanda] of Object.entries(estado.balcoes || {})) {
    const antes = antesBalcoes[n];
    if (!contaVazia(comanda) &&
        (!antes || JSON.stringify(semCarimbo(antes)) !== JSON.stringify(semCarimbo(comanda)))) comanda.atualizadoEm = agora;
  }
  for (const n of Object.keys(antesBalcoes)) {
    if (!estado.balcoes[n]) estado.apagados.balcoes[n] = agora;
  }
  const antesUsuarios = new Map((snapshotSalvo.usuariosLocais || []).map(u => [u.id, u]));
  for (const u of estado.usuariosLocais || []) {
    const antes = antesUsuarios.get(u.id);
    if (!antes || JSON.stringify(semCarimbo(antes)) !== JSON.stringify(semCarimbo(u))) u.atualizadoEm = agora;
    antesUsuarios.delete(u.id);
  }
  for (const id of antesUsuarios.keys()) estado.apagados.usuariosLocais[id] = agora;
  const antesCaixa = snapshotSalvo.caixaDias || {};
  for (const [data, registro] of Object.entries(estado.caixaDias || {})) {
    const antes = antesCaixa[data];
    if (!antes || JSON.stringify(semCarimbo(antes)) !== JSON.stringify(semCarimbo(registro))) {
      registro.atualizadoEm = agora;
    }
  }
  if (JSON.stringify(snapshotSalvo.config || {}) !== JSON.stringify(estado.config || {})) {
    estado.configAtualizadoEm = agora;
  }
}

function salvar(agendarSync = true) {
  carimbarAlteracoes();
  estado.atualizadoEm = new Date().toISOString();
  try { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(estado)); } catch (e) { toast('⚠️ Não consegui salvar no aparelho (memória cheia?).'); }
  gravarEspelhoUsuarios();
  snapshotSalvo = cloneEstado(estado);
  pendenteSync = true; gravarSyncLocal();
  if (agendarSync && temSincronizacao()) {
    clearTimeout(timerSync);
    timerSync = setTimeout(() => sincronizar('alteracao'), 250);
  }
  atualizarTopo();
}

/* ---------------- Supabase (projeto próprio da distribuidora) ---------------- */
function iniciarSupabase() {
  if (!window.supabase) { syncStatus = 'erro'; atualizarTopo(); return; }
  supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  supabaseClient.auth.getSession().then(async ({ data }) => {
    usuario = data.session ? data.session.user : null;
    if (usuario) { await carregarAcesso(); sincronizar('abertura'); }
    else if (tokenSenha && sessaoLocal) sincronizar('abertura');
    else atualizarTopo();
  });
  supabaseClient.auth.onAuthStateChange(async (_evento, sessao) => {
    const novo = sessao ? sessao.user : null;
    if ((novo && novo.id) !== (usuario && usuario.id)) {
      usuario = novo;
      usuariosEmpresa = null;
      if (usuario) { await carregarAcesso(); sincronizar('login'); }
      else {
        acesso = { modo: 'local', papel: 'admin', status: 'ativo', empresaId: null, empresaNome: '' };
        acessoErro = ''; acessoCarregando = false; sqlEquipePendente = false;
        donoLiberado = false; gateArmado = true;
        syncStatus = 'local'; fecharModal(); atualizarTopo(); renderizarTudo();
      }
    }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar('volta'); });
  window.addEventListener('focus', () => sincronizar('foco'));
  window.addEventListener('online', () => { atualizarTopo(); assinarAvisoSync(); sincronizar('online'); });
  window.addEventListener('offline', atualizarTopo);
  document.addEventListener('pointerdown', () => { ultimaAtividadeEm = Date.now(); }, true);
  document.addEventListener('keydown', () => { ultimaAtividadeEm = Date.now(); }, true);
  /* Regra do Cláudio (24/12/2026), todos os aparelhos e papéis: a
     tela confere e se atualiza sozinha a cada 2 segundos, sem
     recarregar a página e sem pedir login de novo. O aviso
     instantâneo continua; este ciclo de 2s é a garantia. Só redesenha
     quando algo mudou (ver sincronizar), então não pisca. */
  setInterval(() => {
    if (document.hidden || !temSincronizacao() || sincronizandoAgora) return;
    sincronizar('periodico');
  }, 2000);
  assinarAvisoSync();
}

/* Descobre o papel de quem entrou. Se o banco ainda não tem as funções
   de usuários (SQL novo não rodado), continua no modo antigo de um dono
   só e avisa em Configurações — nada quebra. */
async function carregarAcesso() {
  if (!supabaseClient || !usuario) return;
  acessoCarregando = true;
  // Mostra "consultando seu acesso" na seção em vez de ela sumir.
  if (document.getElementById('tela-config')) renderConfig();
  try {
    const { data, error } = await supabaseClient.rpc('bebidas_meu_acesso');
    if (error) throw error;
    const interpretado = L.interpretarMeuAcesso(data, { logado: !!usuario });
    if (interpretado.tipo === 'invalido') {
      throw new Error('resposta inesperada da função bebidas_meu_acesso (versão antiga no banco? ' +
        'Recebi: ' + (interpretado.diagnostico || 'resposta desconhecida') + ')');
    }
    sqlEquipePendente = false;
    acessoErro = '';
    if (interpretado.tipo === 'equipe') {
      acesso = interpretado.acesso;
      try { localStorage.setItem('bebidasEquipeAtiva', '1'); } catch (e) {}
    } else {
      acesso = { modo: 'sem-empresa', papel: 'admin', status: 'ativo', empresaId: null, empresaNome: '' };
    }
  } catch (e) {
    const msg = String((e && e.message) || e || '');
    if (/could not find the function|function .* does not exist|schema cache|pgrst202|404|permission denied|42501/i.test(msg)) {
      // Banco sem as funções novas: modo antigo de um dono só + passo a passo.
      sqlEquipePendente = true;
      acessoErro = '';
      acesso = { modo: 'legado', papel: 'admin', status: 'ativo', empresaId: null, empresaNome: '' };
    } else if (!navigator.onLine) {
      // Sem internet na abertura: mantém o papel guardado neste aparelho.
      let recuperou = false;
      try {
        const salvo = JSON.parse(localStorage.getItem('bebidasAcesso') || 'null');
        if (salvo && salvo.modo === 'equipe') { acesso = salvo; recuperou = true; }
      } catch (err) {}
      acessoErro = recuperou ? '' :
        'Sem internet para consultar seu acesso. Conecte e toque em tentar de novo — seus dados continuam salvos neste aparelho.';
    } else {
      // Qualquer outro erro: a seção fica visível com o aviso e o botão
      // de tentar de novo. Antes, o acesso ficava "local" e a seção sumia.
      acessoErro = L.mensagemErroAcesso(e);
    }
  } finally {
    acessoCarregando = false;
  }
  try { localStorage.setItem('bebidasAcesso', JSON.stringify(acesso)); } catch (e) {}
  assinarRealtime();
  assinarAvisoSync();
  aplicarAcessoNasAbas();
  renderizarTudo();
}

/* Aviso instantâneo entre aparelhos (24/12/2026): quem grava na nuvem
   manda um broadcast leve e os outros aparelhos sincronizam na hora,
   em vez de esperar o polling. Não carrega dado nenhum (só "mudou"),
   o canal leva o id da empresa e quem recebe relê pela função com
   token/papel de sempre. Sem SQL novo: broadcast não precisa de
   tabela nem de publicação realtime. */
function assinarAvisoSync() {
  if (!supabaseClient || !temSincronizacao()) return;
  const empresaId = (tokenSenha && tokenSenha.empresaId) || acesso.empresaId;
  if (!empresaId) return;
  const nome = 'bebidas-aviso-' + empresaId;
  if (canalAviso && nome === nomeCanalAvisoAtual) return;
  if (canalAviso) { try { supabaseClient.removeChannel(canalAviso); } catch (e) {} }
  nomeCanalAvisoAtual = nome;
  try {
    canalAviso = supabaseClient.channel(nome, { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'mudou' }, () => {
        const agora = Date.now();
        if (agora - ultimoAvisoRecebidoEm < 600) return; // junta rajada
        ultimoAvisoRecebidoEm = agora;
        clearTimeout(timerAviso);
        timerAviso = setTimeout(() => sincronizar('aviso'), 120);
      })
      .subscribe();
  } catch (e) { canalAviso = null; nomeCanalAvisoAtual = ''; /* polling cobre */ }
}
function avisarOutrosAparelhos() {
  try {
    if (canalAviso) canalAviso.send({ type: 'broadcast', event: 'mudou', payload: { em: Date.now() } });
  } catch (e) { /* polling de reserva cobre */ }
}

function assinarRealtime() {
  if (!supabaseClient || !usuario) return;
  if (canalRealtime) {
    try { supabaseClient.removeChannel(canalRealtime); } catch (e) {}
    canalRealtime = null;
  }
  try {
    const filtro = acesso.modo === 'equipe' && acesso.empresaId
      ? { event: '*', schema: 'public', table: 'bebidas_empresa_state', filter: 'empresa_id=eq.' + acesso.empresaId }
      : { event: '*', schema: 'public', table: 'bebidas_state', filter: 'owner_id=eq.' + usuario.id };
    canalRealtime = supabaseClient.channel('bebidas-' + usuario.id + '-' + (acesso.empresaId || 'dono'))
      .on('postgres_changes', filtro, () => sincronizar('realtime'))
      .subscribe();
  } catch (e) { canalRealtime = null; /* polling de 25s cobre */ }
}

/* RPC sem prazo travava o ciclo pra sempre (foto 24/12 18:40, Emily
   Caixa: Atualizar mesas falhou e o ciclo de 2s nunca mais rodava).
   Toda leitura/gravação da sincronização tem prazo e erro real. */
function comPrazo(promessa, ms, rotulo) {
  return Promise.race([promessa, new Promise((_, rejeitar) =>
    setTimeout(() => rejeitar(new Error(rotulo + ' demorou demais (' +
      Math.round(ms / 1000) + 's sem resposta do banco)')), ms))]);
}
async function rpcSync(nome, args) {
  return comPrazo(supabaseClient.rpc(nome, args), 9000, nome);
}
async function lerRemoto() {
  if (tokenSenha) {
    const { data, error } = await rpcSync('bebidas_ler_estado_token',
      { p_token: tokenSenha.token });
    if (error) throw error;
    if (data && data.usuario && sessaoLocal && data.usuario.nome === sessaoLocal.nome &&
        (data.usuario.papel !== sessaoLocal.papel || data.usuario.nome !== sessaoLocal.nome)) {
      sessaoLocal = { id: data.usuario.id, nome: data.usuario.nome, papel: data.usuario.papel };
      aplicarAcessoNasAbas();
    }
    return data && data.data && Object.keys(data.data).length ? data.data : null;
  }
  if (acesso.modo === 'equipe') {
    const { data, error } = await rpcSync('bebidas_ler_estado', {});
    if (error) throw error;
    return data && data.data && Object.keys(data.data).length ? data.data : null;
  }
  const { data, error } = await comPrazo(supabaseClient
    .from('bebidas_state').select('data, updated_at').eq('owner_id', usuario.id).maybeSingle(),
    9000, 'leitura do estado');
  if (error) throw error;
  return data && data.data && Object.keys(data.data).length ? data.data : null;
}
async function gravarRemoto(fresco) {
  /* Não-admin grava só as seções do papel dele; o resto vai copiado da
     nuvem fresca. Sem isso o banco recusava a gravação inteira do
     Caixa/Garçom por config/produto divergente e mesas/balcão não
     sincronizavam entre usuários (24/12/2026). */
  const payload = L.prepararPayloadSync(estado, fresco, papelAtual());
  if (tokenSenha) {
    const { error } = await rpcSync('bebidas_gravar_estado_token',
      { p_token: tokenSenha.token, p_data: payload });
    if (error) throw error;
    return;
  }
  if (acesso.modo === 'equipe') {
    const { error } = await rpcSync('bebidas_gravar_estado', { p_data: payload });
    if (error) throw error;
    return;
  }
  const { error } = await comPrazo(supabaseClient.from('bebidas_state').upsert({
    owner_id: usuario.id, data: estado, updated_at: new Date().toISOString(),
  }), 9000, 'gravação do estado');
  if (error) throw error;
}


/* Bootstrap dos usuários com senha (24/12/2026): a migração rodou com
   a tabela de usuários vazia porque o estado sincronizado ainda não
   tinha a lista. Quem tem os usuários é o aparelho do Administrador;
   com a sessão antiga do dono ainda ativa aqui, ele sobe o cadastro
   (sal/hash/papel) para o banco ao verificar/sincronizar, sem apagar
   ninguém. Depois disso, aparelho novo entra só com usuário e senha. */
const CHAVE_USUARIOS_IMPORTADOS = 'distribuidora-bebidas-usuarios-importados-v1';
function usuariosImportadosParaBanco() {
  if (!(estado.usuariosLocais || []).length) return true;
  try { return localStorage.getItem(CHAVE_USUARIOS_IMPORTADOS) === assinaturaUsuariosAtual(); }
  catch (e) { return false; }
}
let importandoUsuarios = false;
async function importarUsuariosLocaisParaBanco() {
  if (!supabaseClient || !usuario || tokenSenha) return { ok: false, motivo: 'sem-sessao-admin' };
  if (sessaoLocal && sessaoLocal.papel !== 'admin') return { ok: false, motivo: 'sem-sessao-admin' };
  if (acesso.modo === 'equipe' && (acesso.papel !== 'admin' || acesso.status !== 'ativo')) {
    return { ok: false, motivo: 'sem-sessao-admin' };
  }
  const lista = (estado.usuariosLocais || []).filter(u =>
    u && u.id && String(u.nome || '').trim() && u.sal && u.hash);
  if (!lista.length) return { ok: false, motivo: 'sem-usuarios' };
  if (importandoUsuarios) return { ok: false, motivo: 'em-andamento' };
  importandoUsuarios = true;
  try {
    const { data, error } = await supabaseClient.rpc('bebidas_importar_usuarios_senha',
      { p_usuarios: lista });
    if (error) throw error;
    loginSenhaDisponivel = true;
    try { localStorage.setItem(CHAVE_USUARIOS_IMPORTADOS, assinaturaUsuariosAtual()); } catch (e) {}
    return { ok: true, ...(data || {}) };
  } finally { importandoUsuarios = false; }
}

/* Bootstrap único (24/12/2026): este aparelho perdeu a sessão antiga do
   Administrador e o banco ainda tem ZERO usuários, então não há sessão
   para a importação autenticada. O banco aceita este primeiro envio só
   com a tabela vazia e uma única empresa, conferindo a senha do
   Administrador contra o sal/hash enviado; depois do primeiro cadastro
   a porta fecha para sempre. Nenhum usuário/senha é criado aqui: sobe
   exatamente o cadastro que já existe neste aparelho. */
function adminLocalParaBootstrap() {
  const lista = (estado.usuariosLocais || []).filter(u =>
    u && u.id && String(u.nome || '').trim() && u.sal && u.hash &&
    u.papel === 'admin' && u.ativo !== false);
  if (sessaoLocal && sessaoLocal.papel === 'admin') {
    return lista.find(u => u.id === sessaoLocal.id) || lista[0] || null;
  }
  return lista[0] || null;
}
async function bootstrapUsuariosLocaisParaBanco(senhaAdmin) {
  if (!supabaseClient || tokenSenha) return { ok: false, motivo: 'sem-bootstrap' };
  if (sessaoLocal && sessaoLocal.papel !== 'admin') return { ok: false, motivo: 'sem-bootstrap' };
  const admin = adminLocalParaBootstrap();
  const lista = (estado.usuariosLocais || []).filter(u =>
    u && u.id && String(u.nome || '').trim() && u.sal && u.hash);
  if (!admin || !lista.length) return { ok: false, motivo: 'sem-admin' };
  if (importandoUsuarios) return { ok: false, motivo: 'em-andamento' };
  importandoUsuarios = true;
  try {
    /* Um só argumento jsonb, igual à assinatura no banco
       (bebidas_bootstrap_usuarios_senha(p_payload jsonb)). */
    const { data, error } = await supabaseClient.rpc('bebidas_bootstrap_usuarios_senha',
      { p_payload: { usuarios: lista, admin_nome: admin.nome, admin_senha: senhaAdmin } });
    if (error) throw error;
    loginSenhaDisponivel = true;
    try { localStorage.setItem(CHAVE_USUARIOS_IMPORTADOS, assinaturaUsuariosAtual()); } catch (e) {}
    return { ok: true, ...(data || {}) };
  } finally { importandoUsuarios = false; }
}

/* Foto 19:59 (24/12): Irlan Administrador local, usuários não
   sincronizados e NENHUM botão de enviar — a flag antiga de
   "importados" escondia o bloco de verificação. Regra agora:
   Administrador local com usuários não confirmados sobe sozinho ao
   entrar (com a senha que acabou de digitar) ou ao abrir
   Configurações (confirmando a senha uma vez), e o botão
   "Enviar usuários para o banco" fica visível na tela de usuários
   enquanto não confirmar. */
function precisaEnviarUsuariosParaBanco() {
  if (tokenSenha) return false;
  if (!(estado.usuariosLocais || []).length) return false;
  if (sessaoLocal && sessaoLocal.papel !== 'admin') return false;
  return !usuariosSincronizados() || !usuariosImportadosParaBanco();
}
let enviandoUsuariosBanco = false;
let envioAutomaticoUsuariosEm = 0;
async function enviarUsuariosParaBanco(senhaAdmin) {
  if (enviandoUsuariosBanco) return false;
  if (!supabaseClient || !navigator.onLine) {
    toast('Sem internet agora. Conecte e toque em Enviar usuários para o banco.');
    return false;
  }
  enviandoUsuariosBanco = true;
  try {
    const { error } = await supabaseClient.rpc('bebidas_login_usuario',
      { p_nome: '__verificar__', p_senha: '__verificar__' });
    if (error) throw error;
    loginSenhaDisponivel = true;
    let imp;
    if (usuario) {
      pendenteSync = true; gravarSyncLocal();
      await sincronizar('verificar');
      imp = await importarUsuariosLocaisParaBanco();
    } else {
      const admin = adminLocalParaBootstrap();
      if (!admin) throw new Error('Não achei um Administrador ativo com senha neste aparelho.');
      const senha = senhaAdmin || window.prompt(
        'Confirme a senha do Administrador (' + admin.nome + ') para enviar os ' +
        'usuários deste aparelho ao banco. Depois é só entrar com usuário e senha ' +
        'em qualquer aparelho.');
      if (!senha) { toast('Envio cancelado. Os usuários continuam salvos neste aparelho.'); return false; }
      imp = await bootstrapUsuariosLocaisParaBanco(senha);
      if (imp && imp.ok) {
        /* Já entra pelo banco e pega o token: sincroniza na hora,
           sem precisar logoff/login. */
        try {
          const { data } = await supabaseClient.rpc('bebidas_login_usuario',
            { p_nome: admin.nome, p_senha: senha });
          if (data && data.ok && data.token && data.usuario) {
            guardarTokenSenha(data.token, data.usuario.id, data.empresaId || data.empresa_id);
            sessaoLocal = { id: data.usuario.id, nome: data.usuario.nome, papel: data.usuario.papel };
            acesso = { modo: 'senha', papel: data.usuario.papel, status: 'ativo',
              empresaId: data.empresaId || data.empresa_id || null, empresaNome: '' };
            guardarSessaoLocalPersistida();
          }
        } catch (e) { /* logoff/login resolve */ }
      }
    }
    if (!imp || !imp.ok) {
      throw new Error('Não consegui enviar os usuários (' + ((imp && imp.motivo) || 'erro') +
        '). Eles continuam salvos neste aparelho.');
    }
    marcarUsuariosConfirmados(assinaturaUsuariosAtual());
    ultimoErroSync = '';
    toast('✅ ' + (imp.importados || (estado.usuariosLocais || []).length) +
      ' usuário(s) enviados para o banco. Em outro aparelho já entra direto com usuário e senha.');
    if (temSincronizacao()) sincronizar('usuarios-enviados');
    renderizarTudo();
    return true;
  } catch (e) {
    if (erroMigracaoPendente(e)) {
      loginSenhaDisponivel = false;
      toast('Falta rodar o código atualizado uma vez no Supabase (projeto distribuidora-bebidas). (' +
        String((e && (e.message || e.code)) || e).slice(0, 160) + ')');
    } else if (/Bootstrap já feito|já existem usuários/i.test(String((e && e.message) || e))) {
      loginSenhaDisponivel = true;
      marcarUsuariosConfirmados(assinaturaUsuariosAtual());
      toast('✅ Já existem usuários no banco. Faça logoff e entre com usuário e senha.');
    } else {
      toast('Não consegui enviar os usuários agora: ' + ((e && e.message) || e));
    }
    renderizarTudo();
    return false;
  } finally { enviandoUsuariosBanco = false; }
}

async function sincronizar(motivo) {
  if (!supabaseClient || !temSincronizacao()) {
    ultimoErroSync = sessaoLocal
      ? sessaoLocal.nome + ' entrou só neste aparelho, sem sessão de sincronização' +
        (detalheLoginBanco ? ' (banco recusou o login: ' + detalheLoginBanco + ')' : '') +
        '. O Administrador precisa redefinir a senha dela em Configurações ' +
        '→ Usuários com senha e sincronizar.'
      : 'sem sessão de sincronização neste aparelho';
    atualizarTopo(); return false;
  }
  if (!tokenSenha && acesso.modo === 'sem-empresa') {
    ultimoErroSync = 'conta sem empresa vinculada no banco'; atualizarTopo(); return false;
  }
  if (!tokenSenha && acesso.modo === 'equipe' && acesso.status !== 'ativo') {
    ultimoErroSync = 'acesso ' + acesso.status + ' no banco'; atualizarTopo(); return false;
  }
  if (sincronizandoAgora) { syncDeNovo = true; return false; }
  if (!navigator.onLine) { syncStatus = 'offline'; atualizarTopo(); return false; }
  /* Usuários deste aparelho ainda não estão no banco: força o envio
     neste ciclo (login, volta, periódico ou Verificar). */
  if (!tokenSenha && usuario && (estado.usuariosLocais || []).length &&
      !usuariosImportadosParaBanco()) pendenteSync = true;
  sincronizandoAgora = true;
  const pendenteAntes = pendenteSync;
  ultimoCicloSyncEm = Date.now();
  assinarAvisoSync();
  if (motivo !== 'periodico' || pendenteSync) syncStatus = 'sincronizando';
  atualizarTopo();
  let mudouLocal = false;
  const gravouAgoraRef = { valor: false };
  try {
    // Papel pode ter mudado (aprovado, desativado, trocado): confere de vez em quando.
    if (!tokenSenha && (motivo === 'periodico' || motivo === 'volta') &&
        Date.now() - ultimoAcessoLeveEm > 60000) {
      ultimoAcessoLeveEm = Date.now();
      await carregarAcessoLeve();
    }
    if (!tokenSenha && acesso.modo === 'equipe' && acesso.status !== 'ativo') { atualizarTopo(); return false; }
    const remoto = await lerRemoto();
    /* Mesas e balcão vieram da nuvem neste ciclo: é isso que o botão
       Atualizar mesas e o ciclo de 2s precisam garantir, mesmo se uma
       gravação/confirmação posterior falhar. */
    ultimaLeituraMesasBalcaoEm = Date.now();
    const assinaturaRemota = remoto
      ? L.assinaturaUsuariosLocais(remoto.usuariosLocais || [],
          (remoto.apagados && remoto.apagados.usuariosLocais) || {})
      : null;
    if (remoto && !L.estadoVazio(remoto)) {
      const mesclado = L.mesclarEstados(estado, remoto);
      migrarEstado(mesclado);
      if (JSON.stringify(mesclado) !== JSON.stringify(estado)) {
        try {
          localStorage.setItem(CHAVE_BACKUP, JSON.stringify({ quando: new Date().toISOString(), estado }));
        } catch (e) {}
        estado = mesclado;
        mudouLocal = true;
      }
      /* NÃO marca pendência só porque o mesclado difere da nuvem:
         isso fazia os dois aparelhos gravarem o estado inteiro a cada
         ciclo de 25s, e um apagava a venda/conta que o outro tinha
         acabado de fechar (24/12/2026). Só grava quem mudou algo
         neste aparelho (salvar marca pendenteSync); o que veio do
         outro aparelho já está na nuvem. */
    } else {
      pendenteSync = true; // nuvem vazia: sobe o aparelho, nunca apaga o local
    }
    /* Grava sempre que há pendência e sessão: quem manda no banco é o
       papel da sessão (dono = admin). Antes, consulta/estoque local
       trocando a própria senha nunca subia a alteração. Se o banco
       recusar por papel, o erro aparece (abaixo), nunca em silêncio. */
    let gravouAgora = false;
    gravouAgoraRef.valor = false;
    if (pendenteSync) {
      /* Relê e mescla de novo antes de gravar o estado inteiro: sem
         isso, um aparelho que leu a nuvem segundos antes apagava a
         venda/conta que o outro aparelho acabou de fechar. */
      const fresco = await lerRemoto();
      if (fresco && !L.estadoVazio(fresco)) {
        const remesclado = L.mesclarEstados(estado, fresco);
        migrarEstado(remesclado);
        if (JSON.stringify(remesclado) !== JSON.stringify(estado)) {
          estado = remesclado;
          mudouLocal = true;
        }
      }
      await gravarRemoto(fresco);
      pendenteSync = false;
      gravouAgora = true;
      gravouAgoraRef.valor = true;
      avisarOutrosAparelhos();
      /* Estado subiu; agora o cadastro de usuários vai para a tabela
         do login usuário+senha (upsert, sem apagar ninguém). Se a
         função ainda não existe no banco, o erro aparece e a tela de
         Configurações mostra o código atualizado para rodar uma vez. */
      if (!tokenSenha && usuario && (estado.usuariosLocais || []).length &&
          !usuariosImportadosParaBanco()) {
        const imp = await importarUsuariosLocaisParaBanco();
        if (!imp.ok && imp.motivo !== 'em-andamento') {
          throw new Error('Os usuários com senha ainda não subiram para o banco (' +
            imp.motivo + '). Eles continuam salvos neste aparelho.');
        }
      }
    }
    /* Confirma relendo a nuvem: só marca usuários como sincronizados
       se a seção gravada for exatamente a deste aparelho. */
    const assinaturaLocal = assinaturaUsuariosAtual();
    if (gravouAgora && !tokenSenha && usuario && !usuariosSincronizados()) {
      const conferencia = await lerRemoto();
      const assinaturaConferida = conferencia
        ? L.assinaturaUsuariosLocais(conferencia.usuariosLocais || [],
            (conferencia.apagados && conferencia.apagados.usuariosLocais) || {})
        : null;
      if (assinaturaConferida === assinaturaLocal) {
        marcarUsuariosConfirmados(assinaturaLocal);
      } else {
        pendenteSync = true; gravarSyncLocal();
        throw new Error('Os usuários com senha ainda não confirmaram na nuvem. ' +
          'Eles estão salvos neste aparelho; toque em sincronizar de novo com internet.');
      }
    } else if (assinaturaRemota !== null && assinaturaRemota === assinaturaLocal) {
      marcarUsuariosConfirmados(assinaturaLocal);
    }
    ultimoErroSync = '';
    ultimaSyncEm = new Date().toISOString();
    gravarSyncLocal();
    try { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(estado)); } catch (e) {}
    gravarEspelhoUsuarios();
    snapshotSalvo = cloneEstado(estado);
    syncStatus = 'sincronizado';
    if (motivo === 'login' && (estado.usuariosLocais || []).length && usuariosSincronizados()) {
      toast('✅ Equipe sincronizada: ' + estado.usuariosLocais.length +
        ' usuário(s) com senha valendo neste aparelho.');
    }
    if (mudouLocal) renderizarTudo();
    return true;
  } catch (e) {
    if (tokenSenha && /sessão inválida|sessao invalida/i.test(String((e && e.message) || ''))) {
      guardarTokenSenha(null);
      sessaoLocal = null;
      gateArmado = true;
      gateErro = 'Sua sessão venceu. Entre de novo com usuário e senha.';
      syncStatus = 'erro';
      renderizarTudo();
      return false;
    }
    /* O que veio do outro aparelho aparece na tela mesmo se a gravação
       deste falhar: antes o merge ficava preso na memória, sem render,
       e a mesa do outro usuário nunca aparecia. */
    if (mudouLocal) {
      try { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(estado)); } catch (err) {}
      gravarEspelhoUsuarios();
      snapshotSalvo = cloneEstado(estado);
      renderizarTudo();
    }
    if (erroMigracaoPendente(e)) loginSenhaDisponivel = false;
    syncStatus = !navigator.onLine ? 'offline' : 'erro';
    /* Falha de leitura/confirmação não cria pendência nova: antes ela
       forçava gravação a cada ciclo de 2s, a gravação podia ser
       recusada pelo papel e o Atualizar mesas dizia "não deu para
       atualizar agora" mesmo com mesas/balcão já lidos. Pendência só
       continua se já havia alteração deste aparelho esperando. */
    pendenteSync = pendenteAntes && !gravouAgoraRef.valor;
    gravarSyncLocal();
    const msg = String((e && e.message) || '');
    ultimoErroSync = msg || 'erro desconhecido na sincronização';
    if (motivo !== 'periodico' &&
        (/não pode alterar|só de consulta|Sem acesso/i.test(msg) ||
         !usuariosSincronizados() || !usuariosImportadosParaBanco())) {
      toast('⚠️ ' + (msg || 'Não sincronizou. Salvo neste aparelho; confira a internet e tente de novo.'));
    }
    return false;
  } finally {
    sincronizandoAgora = false;
    atualizarTopo();
    if (syncDeNovo) { syncDeNovo = false; setTimeout(() => sincronizar('fila'), 400); }
  }
}

/* Reconfere papel/status sem re-renderizar tudo à toa. */
async function carregarAcessoLeve() {
  if (acesso.modo !== 'equipe' && acesso.modo !== 'sem-empresa') return;
  try {
    const { data, error } = await supabaseClient.rpc('bebidas_meu_acesso');
    if (error) return; // mantém a seção como está, nunca some
    const interpretado = L.interpretarMeuAcesso(data, { logado: !!usuario });
    if (interpretado.tipo !== 'equipe') return;
    acessoErro = '';
    const antes = acesso.papel + '/' + acesso.status + '/' + acesso.modo;
    acesso = interpretado.acesso;
    if (antes !== acesso.papel + '/' + acesso.status + '/' + acesso.modo) {
      try { localStorage.setItem('bebidasAcesso', JSON.stringify(acesso)); } catch (e) {}
      aplicarAcessoNasAbas();
      renderizarTudo();
      toast(acesso.status === 'ativo'
        ? '✅ Seu acesso está ativo: ' + L.nomePapel(acesso.papel) + '.'
        : '⚠️ Seu acesso está ' + acesso.status + '. Fale com o administrador.');
    }
  } catch (e) { /* offline: mantém o papel atual */ }
}

async function baixarDaNuvem() { return sincronizar('manual'); }
async function enviarParaNuvem() { pendenteSync = true; gravarSyncLocal(); return sincronizar('envio'); }

/* Botão "Atualizar mesas" (pedido do Cláudio 24/12): força a
   sincronização na hora e redesenha mesas/balcão/vendas sem recarregar
   a página e sem pedir login. A atualização automática de 2s continua;
   este botão é o atalho manual de quem quer conferir agora. */
async function atualizarMesasAgora() {
  if (atualizandoMesasManual) return;
  atualizandoMesasManual = true;
  atualizarTopo();
  try {
    /* Se um ciclo automático estiver no meio, espera ele terminar e
       roda um ciclo novo, pra trazer o que chegou depois dele. */
    for (let i = 0; i < 300 && sincronizandoAgora; i++) {
      await new Promise(r => setTimeout(r, 100));
    }
    const leituraAntes = ultimaLeituraMesasBalcaoEm;
    const ok = await sincronizar('manual-mesas');
    renderizarTudo();
    /* Mesas e balcão são o objeto deste botão: se a leitura da nuvem
       trouxe mesas/balcão neste toque, deu certo, mesmo se uma
       gravação/confirmação de outra seção falhar depois. */
    if (ok || ultimaLeituraMesasBalcaoEm > leituraAntes) toast('✅ Mesas e balcão atualizados.');
    else if (!navigator.onLine) toast('📴 Sem internet: mesas como estão neste aparelho.');
    else toast('⚠️ Não deu para atualizar agora: ' +
      (ultimoErroSync || 'erro desconhecido') + '');
  } finally {
    atualizandoMesasManual = false;
    atualizarTopo();
  }
}

/* ---------------- UI geral ---------------- */
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, 3400);
}

/* Status com espaço fixo de 2 linhas: alternar salvando/sincronizado/
   offline não muda a altura do cabeçalho nem empurra a tela. */
function definirStatusSync(linha1, linha2, aoClicar) {
  const status = document.getElementById('statusSync');
  if (!status) return;
  status.innerHTML = '<span class="statusLinha">' + linha1 + '</span>' +
    '<span class="statusLinha statusSub">' + (linha2 || '&nbsp;') + '</span>';
  status.style.cursor = aoClicar ? 'pointer' : '';
  status.onclick = aoClicar || null;
}

function atualizarTopo() {
  guardarSessaoLocalPersistida();
  const c = estado.config;
  document.getElementById('nomeEmpresa').textContent = c.nomeEmpresa || NOME_PADRAO;
  document.title = c.nomeEmpresa || NOME_PADRAO;
  const sub = document.getElementById('subEmpresa');
  if (sub) sub.textContent = 'Distribuidora e Depósito de Bebidas';
  const logo = document.getElementById('logoTopo');
  if (c.logo) { logo.src = c.logo; logo.hidden = false; } else logo.hidden = true;
  const aviso = document.getElementById('avisoLocal');
  if (precisaGate()) { aviso.hidden = true; aviso.innerHTML = ''; return; }
  const horaSync = ultimaSyncEm ? ' às ' + horaDe(ultimaSyncEm) : '';
  if (sessaoLocal) {
    /* Entrou com usuário e senha: sincroniza sozinho entre aparelhos.
       Sem internet ou sem sessão do banco, salva no aparelho e sobe
       quando der — sem aviso de ativação nem botão manual. */
    const syncTexto = !navigator.onLine || syncStatus === 'offline' ? '📴 Sem internet · salvo no aparelho'
      : syncStatus === 'sincronizando' || pendenteSync ? '☁️ Salvando…'
      : syncStatus === 'erro' ? '⚠️ Não sincronizou · salvo no aparelho'
      : temSincronizacao() ? '✅ Sincronizado' + horaSync
      : '📱 Salvo neste aparelho';
    definirStatusSync(syncTexto, '👤 ' + esc(sessaoLocal.nome) + ' · ' + esc(L.nomePapel(sessaoLocal.papel)));
    aviso.hidden = false;
    aviso.innerHTML = '<div class="faixaAcesso"><div>👤 <strong>' + esc(sessaoLocal.nome) + '</strong> · ' +
      esc(L.nomePapel(sessaoLocal.papel)) + '</div>' +
      '<div class="faixaBotoes tresBotoes">' +
      '<button class="btn claro cresce" id="atualizarMesasTopo"' +
        (atualizandoMesasManual ? ' disabled' : '') + '>' +
        (atualizandoMesasManual ? '🔄 Atualizando…' : '🔄 Atualizar mesas') + '</button>' +
      '<button class="btn claro cresce" id="trocarSenhaTopo">🔑 Trocar senha</button>' +
      '<button class="btn perigo cresce" id="trocarUsuarioTopo">🚪 Logoff / Sair</button></div></div>';
    const bt = document.getElementById('trocarUsuarioTopo');
    if (bt) bt.onclick = fazerLogoff;
    const bs = document.getElementById('trocarSenhaTopo');
    if (bs) bs.onclick = abrirTrocarMinhaSenha;
    const bm = document.getElementById('atualizarMesasTopo');
    if (bm) bm.onclick = atualizarMesasAgora;
  } else if (!usuario && temUsuariosLocais()) {
    definirStatusSync('🔒 Tela de login', '<span style="color:#ffc400;font-weight:800">Entrar com usuário e senha ›</span>', mostrarTelaLogin);
    aviso.hidden = false;
    aviso.innerHTML = '<div class="faixaAcesso"><div>🔒 <strong>Entre com usuário e senha.</strong> Todo mundo entra assim, inclusive o Administrador.</div>' +
      '<div class="faixaBotoes"><button class="btn primario cresce" id="faixaLoginLocal">🔑 Entrar com usuário e senha</button></div></div>';
    const bl = document.getElementById('faixaLoginLocal');
    if (bl) bl.onclick = mostrarTelaLogin;
  } else if (!usuario) {
    definirStatusSync('📱 Modo local', '<span style="color:#ffc400;font-weight:800">Criar usuário e senha ›</span>', () => trocarAba('config'));
    aviso.hidden = false;
    aviso.innerHTML = '<div class="faixaAcesso"><div>📱 <strong>Modo local</strong> — os dados estão só neste aparelho. Crie seu usuário <strong>Administrador com senha</strong> em Configurações. Depois, todo mundo entra só com usuário e senha, em qualquer aparelho, e sincroniza sozinho.</div>' +
      '<div class="faixaBotoes"><button class="btn primario cresce" id="faixaCriarUsuario">🔑 Criar usuário e senha</button></div></div>';
    const bc = document.getElementById('faixaCriarUsuario');
    if (bc) bc.onclick = () => trocarAba('config');
  } else if (acesso.modo === 'sem-empresa') {
    definirStatusSync('👥 Usuários e acessos', '<span style="color:#ffc400;font-weight:800">Toque para ver ›</span>', () => trocarAba('config'));
    aviso.hidden = false;
    aviso.innerHTML = '<div class="faixaAcesso"><div>👥 <strong>Quase lá:</strong> seu banco já tem usuários e papéis. ' +
      'Cadastre os usuários com <strong>nome e senha</strong> em <strong>Configurações</strong>; ' +
      'depois todo mundo entra assim, em qualquer aparelho.</div>' +
      '<div class="faixaBotoes"><button class="btn primario cresce" id="faixaEquipe">👥 Ir para Usuários</button></div></div>';
    const fe = document.getElementById('faixaEquipe');
    if (fe) fe.onclick = () => trocarAba('config');
  } else if (acesso.modo === 'equipe' && acesso.status !== 'ativo') {
    definirStatusSync(acesso.status === 'pendente' ? '⏳ Aguardando aprovação' : '🔒 Acesso desativado', esc(usuario.email || ''));
    aviso.hidden = false;
    aviso.innerHTML = acesso.status === 'pendente'
      ? '⏳ <strong>Pedido enviado.</strong> O administrador precisa aprovar seu acesso em Configurações → Usuários. Esta tela atualiza sozinha quando aprovar.'
      : '🔒 <strong>Seu acesso foi desativado</strong> pelo administrador. Fale com ele para reativar.';
  } else if (!navigator.onLine || syncStatus === 'offline') {
    definirStatusSync('📴 Sem internet', 'salvo no aparelho');
    aviso.hidden = false;
    aviso.innerHTML = '📴 <strong>Sem internet:</strong> pode continuar vendendo, está tudo salvo neste aparelho e sincroniza sozinho quando a internet voltar.';
  } else if (syncStatus === 'sincronizando') {
    definirStatusSync('☁️ Salvando…', esc(usuario.email || '')); aviso.hidden = true;
  } else if (syncStatus === 'erro') {
    definirStatusSync('⚠️ Não sincronizou', 'salvo no aparelho'); aviso.hidden = true;
  } else if (pendenteSync) {
    definirStatusSync('☁️ Salvando…', esc(usuario.email || '')); aviso.hidden = true;
  } else {
    definirStatusSync('✅ Sincronizado' + horaSync,
      usuario && usuario.email ? esc(usuario.email) + (acesso.modo === 'equipe' ? ' · ' + esc(L.nomePapel(acesso.papel)) : '') : '');
    aviso.hidden = true;
  }
}

function abrirModal(titulo, html) {
  document.getElementById('modalTitulo').textContent = titulo;
  document.getElementById('modalCorpo').innerHTML = html;
  document.getElementById('modalFundo').hidden = false;
}
function fecharModal() {
  document.getElementById('modalFundo').hidden = true;
  /* Fechar modal (X, fora, Esc) nunca devolve o sistema aberto quando
     ninguem esta logado: volta para a tela de login. */
  if (precisaGate()) atualizarGate();
}
document.getElementById('modalFechar').addEventListener('click', fecharModal);
document.getElementById('modalFundo').addEventListener('click', e => { if (e.target.id === 'modalFundo') fecharModal(); });

function confirmar(titulo, texto, textoBotao) {
  return new Promise(resolve => {
    abrirModal(titulo, `<p>${esc(texto).replace(/\n/g, '<br>')}</p>
      <div class="linha-flex">
        <button class="btn claro cresce" id="confNao">Voltar</button>
        <button class="btn primario cresce" id="confSim">${esc(textoBotao || 'Confirmar')}</button>
      </div>`);
    document.getElementById('confNao').onclick = () => { fecharModal(); resolve(false); };
    document.getElementById('confSim').onclick = () => { fecharModal(); resolve(true); };
  });
}

document.getElementById('btnLogoff').addEventListener('click', fazerLogoff);
document.querySelectorAll('#abas button').forEach(btn => {
  btn.addEventListener('click', () => trocarAba(btn.dataset.aba));
});
function aplicarAcessoNasAbas() {
  const permitidas = L.abasDoPapel(papelAtual());
  document.querySelectorAll('#abas button').forEach(b => {
    b.hidden = !permitidas.includes(b.dataset.aba);
  });
  const ativa = document.querySelector('#abas button.ativa');
  if (!ativa || ativa.hidden) trocarAba(permitidas[0] || 'config');
}
function trocarAba(aba) {
  if (!L.abasDoPapel(papelAtual()).includes(aba)) {
    toast('Seu acesso (' + L.nomePapel(papelAtual()) + ') não abre essa tela.');
    aba = L.abasDoPapel(papelAtual())[0] || 'config';
  }
  document.querySelectorAll('#abas button').forEach(b => b.classList.toggle('ativa', b.dataset.aba === aba));
  document.querySelectorAll('.tela').forEach(t => t.classList.toggle('ativa', t.id === 'tela-' + aba));
  renderizarTudo();
}
function telaSemAcesso(el, texto) {
  el.innerHTML = '<div class="cartao"><h2>🔒 Sem acesso</h2><p class="muted">' +
    esc(texto || ('Seu acesso é ' + L.nomePapel(papelAtual()) + ' e não abre esta tela.')) +
    '</p></div>';
}
function renderizarTudo() {
  /* Atualização automática a cada 2s não pode apagar o que a pessoa
     está digitando nem fechar modal: guarda campo focado, valor,
     cursor e rolagem, e devolve depois do redesenho. Modal é
     elemento separado e nunca é redesenhado aqui. */
  const focado = document.activeElement;
  const guardaFoco = focado && focado.id && /INPUT|SELECT|TEXTAREA/.test(focado.tagName)
    ? { id: focado.id, valor: focado.value, marcado: focado.checked,
        ini: focado.selectionStart, fim: focado.selectionEnd }
    : null;
  const rolagem = window.scrollY;
  validarSessaoLocal();
  renderBalcao(); renderAvulsa(); renderMesas(); renderProdutos(); renderCaixa(); renderConfig();
  atualizarTopo();
  atualizarGate();
  if (guardaFoco) {
    const el = document.getElementById(guardaFoco.id);
    if (el) {
      if (el.type === 'checkbox' || el.type === 'radio') el.checked = guardaFoco.marcado;
      else if (el.value !== guardaFoco.valor) el.value = guardaFoco.valor;
      el.focus({ preventScroll: true });
      try { el.setSelectionRange(guardaFoco.ini, guardaFoco.fim); } catch (e) {}
    }
  }
  if (Math.abs(window.scrollY - rolagem) > 2) window.scrollTo(0, rolagem);
}

function produtosAtivos() { return estado.produtos.filter(p => p.ativo !== false); }
function ordenarProdutos(lista) {
  const ordem = c => { const i = L.CATEGORIAS_ORDEM.indexOf(c); return i === -1 ? 99 : i; };
  return lista.slice().sort((a, b) =>
    ordem(a.categoria) - ordem(b.categoria) ||
    String(a.categoria || '').localeCompare(String(b.categoria || ''), 'pt-BR') ||
    String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'));
}
const CATEGORIA_MAIS_VENDIDOS = '⭐ Mais vendidos';
function filtrarProdutos(lista, busca, categoria) {
  let saida = lista;
  if (categoria === CATEGORIA_MAIS_VENDIDOS) {
    const ids = L.maisVendidosIds(estado.vendas, 12);
    const ordem = new Map(ids.map((id, i) => [id, i]));
    saida = saida.filter(p => ordem.has(p.id))
      .sort((a, b) => ordem.get(a.id) - ordem.get(b.id));
  } else if (categoria && categoria !== 'Todas') {
    saida = saida.filter(p => (p.categoria || '') === categoria);
  }
  const termo = L.normalizarNome(busca || '');
  if (!termo) return saida;
  return saida.filter(p => L.normalizarNome(p.nome + ' ' + (p.categoria || '') + ' ' + (p.codigoBarras || '')).includes(termo));
}
function categoriasDisponiveis() {
  const presentes = [...new Set(produtosAtivos().map(p => p.categoria).filter(Boolean))];
  const ordenadas = L.CATEGORIAS_ORDEM.filter(c => presentes.includes(c));
  const maisVendidos = L.maisVendidosIds(estado.vendas, 1).length ? [CATEGORIA_MAIS_VENDIDOS] : [];
  return ['Todas', ...maisVendidos, ...ordenadas, ...presentes.filter(c => !ordenadas.includes(c)).sort()];
}
function htmlChipsCategorias(selecionada, contexto) {
  return '<div class="chipsCategorias" role="group" aria-label="Filtrar por categoria">' +
    categoriasDisponiveis().map(c =>
      `<button class="chip ${c === selecionada ? 'sel' : ''}" data-chip="${contexto}" data-categoria="${esc(c)}">${esc(c)}</button>`).join('') +
    '</div>';
}

function resolverFoto(foto) {
  if (!L.fotoValida(foto)) return '';
  if (foto.startsWith('exemplo:')) return (window.FOTOS_EXEMPLOS || {})[foto.slice(8)] || '';
  return foto;
}

function htmlFotoProduto(p, classe) {
  const inicial = esc((p.nome || '?').trim().charAt(0).toUpperCase() || '?');
  const src = resolverFoto(p.foto);
  const foto = src
    ? `<img class="fotoProdutoImg" src="${esc(src)}" alt="" loading="lazy" onerror="this.remove()">`
    : '';
  return `<span class="fotoWrap ${classe || ''}" aria-hidden="true"><span class="fotoInicial">${inicial}</span>${foto}</span>`;
}

function estoqueBaixo(p) {
  return estado.config.controlarEstoque && L.estoqueBaixoProduto(p);
}
function htmlPrecosProduto(p) {
  if (L.ehDestilado(p)) {
    return `<span class="precoUn">Dose ${reais(p.precoDose)}</span><span class="precoCx">Garrafa ${reais(p.precoGarrafa || p.precoUnidade)}</span>`;
  }
  return `<span class="precoUn">${reais(p.precoUnidade)}</span>${p.precoCaixa ? `<span class="precoCx">Cx ${reais(p.precoCaixa)} (${p.unidadesPorCaixa} un)</span>` : ''}`;
}
/* Grade de produtos: item já lançado fica MARCADO (fundo/borda amarela,
   selo ✓ com a quantidade e controles −/+ no próprio card). */
function htmlGradeProdutos(busca, acao, categoria, itensLancados) {
  const filtrados = filtrarProdutos(produtosAtivos(), busca, categoria);
  const lista = categoria === CATEGORIA_MAIS_VENDIDOS ? filtrados : ordenarProdutos(filtrados);
  if (!lista.length) return '<p class="muted">Nenhum produto encontrado. Cadastre em 📦 Produtos.</p>';
  const lancadosDe = id => (itensLancados || []).filter(i => i.produtoId === id);
  return `<div class="gradeProdutos ${visaoGrade === 'foto' ? 'gradeFoto' : 'gradeCompacta'}">` + lista.map(p => {
    const semEstoque = estado.config.controlarEstoque && (p.estoque || 0) <= 0;
    const lancados = lancadosDe(p.id);
    const totalLancado = lancados.reduce((soma, i) => soma + i.quantidade, 0);
    const detalhe = L.detalheLancado(lancados);
    return `<div class="produtoBtn ${semEstoque ? 'semEstoque' : ''} ${totalLancado ? 'lancado' : ''}">
      <button class="produtoPrincipal" data-acao="${acao}" data-id="${p.id}" aria-label="Adicionar ${esc(p.nome)}">
        ${htmlFotoProduto(p, 'fotoGrade')}
        ${totalLancado ? `<span class="seloQtd">✓ ${totalLancado}</span>` : ''}
        <span class="nome">${esc(p.nome)}</span>
        <span class="cat">${esc(p.categoria || '')}</span>
        <span class="precos">${htmlPrecosProduto(p)}</span>
        ${estado.config.controlarEstoque ? `<span class="estoque ${semEstoque ? 'vermelho alertaEstoque' : estoqueBaixo(p) ? 'laranja alertaEstoque' : 'estoqueNormal'}">${semEstoque ? '⚠️ Sem estoque' : estoqueBaixo(p) ? '⚠️ Estoque baixo: ' + L.formatarEstoque(p) : 'Estoque: ' + L.formatarEstoque(p)}</span>` : ''}
      </button>
      ${L.ehDestilado(p) ? `<div class="doseGarrafaBotoes">
        <button data-grade-tipo="${acao}" data-id="${p.id}" data-tipo-add="dose">+ Dose</button>
        <button data-grade-tipo="${acao}" data-id="${p.id}" data-tipo-add="garrafa">+ Garrafa</button>
      </div>` : (p.precoCaixa ? `<div class="doseGarrafaBotoes">
        <button data-grade-tipo="${acao}" data-id="${p.id}" data-tipo-add="unidade">+ Unidade</button>
        <button data-grade-tipo="${acao}" data-id="${p.id}" data-tipo-add="caixa">+ Caixa</button>
      </div>` : '')}
      ${totalLancado ? `<div class="marcadoBarra">
        <button data-grade-menos="${acao}" data-id="${p.id}" aria-label="Tirar 1 de ${esc(p.nome)}">−</button>
        <span>✓ ${detalhe} na conta</span>
        <button data-grade-mais="${acao}" data-id="${p.id}" aria-label="Adicionar mais 1 de ${esc(p.nome)}">+</button>
      </div>` : ''}
    </div>`;
  }).join('') + '</div>';
}
/* − no card marcado: tira primeiro da dose/unidade; se só houver garrafa/caixa, tira dela. */
function diminuirItemLancado(itens, produtoId) {
  let idx = itens.findIndex(i => i.produtoId === produtoId && i.tipo !== 'caixa' && i.tipo !== 'garrafa');
  if (idx === -1) idx = itens.findIndex(i => i.produtoId === produtoId);
  if (idx === -1) return;
  itens[idx].quantidade -= 1;
  if (itens[idx].quantidade <= 0) itens.splice(idx, 1);
}
function ligarControlesGrade(gradeId, acao, obterItens, aoMudar, antesDoPrimeiroItem) {
  const lancar = (produtoId, tipo) => {
    const continuar = () => { adicionarItem(obterItens(), produtoId, tipo); aoMudar(); };
    // Conta nova (vazia): pede o nome do cliente antes do primeiro item.
    if (antesDoPrimeiroItem && !obterItens().length && antesDoPrimeiroItem(continuar)) return;
    continuar();
  };
  document.querySelectorAll(`#${gradeId} [data-acao="${acao}"]`).forEach(btn => btn.onclick = () => {
    lancar(btn.dataset.id);
  });
  document.querySelectorAll(`#${gradeId} [data-grade-mais="${acao}"]`).forEach(btn => btn.onclick = () => {
    lancar(btn.dataset.id);
  });
  document.querySelectorAll(`#${gradeId} [data-grade-tipo="${acao}"]`).forEach(btn => btn.onclick = () => {
    lancar(btn.dataset.id, btn.dataset.tipoAdd);
  });
  document.querySelectorAll(`#${gradeId} [data-grade-menos="${acao}"]`).forEach(btn => btn.onclick = () => {
    diminuirItemLancado(obterItens(), btn.dataset.id); aoMudar();
  });
}

function htmlItens(itens, contexto) {
  if (!itens.length) return '<p class="muted">Nenhum item ainda. Toque num produto para lançar.</p>';
  return itens.map((item, i) => {
    const produto = estado.produtos.find(x => x.id === item.produtoId);
    const destilado = L.ehDestilado(produto || item) || item.tipo === 'dose' || item.tipo === 'garrafa';
    const tipos = destilado
      ? [['dose', 'Dose'], ['garrafa', 'Garrafa']]
      : [['unidade', 'Un.'], ['caixa', 'Caixa']];
    return `
    <div class="itemLinha">
      <div class="info"><strong>${esc(item.nome)}</strong><br>
        <span class="muted">${L.rotuloTipoItem(item)} · ${reais(item.precoUnitario)}</span></div>
      <div class="alternaTipo">
        ${tipos.map(([tipo, rotulo]) => `<button data-ctx="${contexto}" data-item="${i}" data-tipo="${tipo}" class="${item.tipo === tipo ? 'sel' : ''}">${rotulo}</button>`).join('')}
      </div>
      <div class="qtd">
        <button data-ctx="${contexto}" data-item="${i}" data-delta="-1" aria-label="Diminuir">−</button>
        <span class="num">${item.quantidade}</span>
        <button data-ctx="${contexto}" data-item="${i}" data-delta="1" aria-label="Aumentar">+</button>
      </div>
      <strong>${reais(L.totalItem(item))}</strong>
    </div>`;
  }).join('');
}

function ligarItens(container, obterItens, aoMudar) {
  container.querySelectorAll('[data-delta]').forEach(btn => btn.onclick = () => {
    const itens = obterItens(); const item = itens[Number(btn.dataset.item)];
    item.quantidade += Number(btn.dataset.delta);
    if (item.quantidade <= 0) itens.splice(Number(btn.dataset.item), 1);
    aoMudar();
  });
  container.querySelectorAll('[data-tipo]').forEach(btn => btn.onclick = () => {
    const itens = obterItens(); const item = itens[Number(btn.dataset.item)];
    const produto = estado.produtos.find(p => p.id === item.produtoId);
    if (!produto) return;
    if (btn.dataset.tipo === 'caixa' && !produto.precoCaixa) { toast('Esse produto não tem preço de caixa cadastrado.'); return; }
    if (btn.dataset.tipo === 'dose' && !produto.precoDose) { toast('Esse produto não tem preço da dose cadastrado.'); return; }
    if (btn.dataset.tipo === 'garrafa' && !(produto.precoGarrafa || produto.precoUnidade)) { toast('Esse produto não tem preço da garrafa cadastrado.'); return; }
    const novo = L.criarItem(produto, btn.dataset.tipo, item.quantidade);
    const idx = Number(btn.dataset.item);
    const igual = itens.findIndex((x, j) => j !== idx && x.produtoId === novo.produtoId && x.tipo === novo.tipo);
    if (igual >= 0) { itens[igual].quantidade += novo.quantidade; itens.splice(idx, 1); }
    else itens[idx] = novo;
    aoMudar();
  });
}

function adicionarItem(itens, produtoId, tipo) {
  const produto = estado.produtos.find(p => p.id === produtoId);
  if (!produto) return;
  const t = L.normalizarTipoItem(produto, tipo || L.tipoPadraoProduto(produto));
  if (t === 'dose' && !produto.precoDose) { toast('Esse produto não tem preço da dose cadastrado.'); return; }
  if (t === 'garrafa' && !(produto.precoGarrafa || produto.precoUnidade)) { toast('Esse produto não tem preço da garrafa cadastrado.'); return; }
  const existente = itens.find(i => i.produtoId === produtoId && i.tipo === t);
  if (existente) existente.quantidade += 1;
  else itens.push(L.criarItem(produto, t, 1));
}



/* ---- Nome do cliente na abertura da conta ----
   Só digitar o nome (sem lista de sugestões enchendo a tela); o nome
   fica visível no lançamento, no seletor/card e na barra fixa. */
function rotuloContaCliente(rotulo, nome) {
  return rotulo + (nome && nome.trim() ? ' · ' + nome.trim() : '');
}
function htmlFaixaCliente(rotulo, nome, idBotao) {
  return `<button class="faixaCliente ${nome && nome.trim() ? 'comNome' : ''}" id="${idBotao}" aria-label="Nome do cliente da conta">
    <span>👤 ${nome && nome.trim() ? '<strong>' + esc(nome.trim()) + '</strong>' : 'Sem nome'} <small>· ${esc(rotulo)}</small></span>
    <span class="trocarNome">${nome && nome.trim() ? 'trocar ›' : 'colocar nome ›'}</span>
  </button>`;
}
/* Pede o nome sem travar a venda: só o campo, confirmar ou "Sem nome". */
function pedirNomeCliente({ titulo, nomeAtual, aoConfirmar }) {
  abrirModal(titulo, `
    <p class="muted">Quem é o cliente desta conta?</p>
    <div class="campo"><label>Nome do cliente</label>
      <input id="nomeClientePedido" class="nomeClienteInput" value="${esc(nomeAtual || '')}"
        placeholder="Ex.: João" autocomplete="off" enterkeyhint="done"></div>
    <button class="btn verdeBtn bloco" id="confirmarNomeCliente" style="margin-top:10px">✅ Confirmar nome</button>
    <button class="btn claro bloco" id="semNomeCliente" style="margin-top:8px">Sem nome — continuar</button>`);
  const campo = document.getElementById('nomeClientePedido');
  campo.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); document.getElementById('confirmarNomeCliente').click(); } };
  document.getElementById('confirmarNomeCliente').onclick = () => {
    const nome = campo.value.replace(/\s+/g, ' ').trim();
    fecharModal(); aoConfirmar(nome);
  };
  document.getElementById('semNomeCliente').onclick = () => { fecharModal(); aoConfirmar(''); };
  setTimeout(() => campo.focus(), 60);
}
/* Trocar/corrigir o nome de uma conta já aberta, sem perder itens. */
function trocarNomeConta(conta, rotulo, aoMudar) {
  pedirNomeCliente({
    titulo: '👤 Nome do cliente — ' + rotulo,
    nomeAtual: conta.nome || '',
    aoConfirmar: nome => {
      conta.nome = nome;
      conta.nomePerguntado = true;
      salvar(); aoMudar();
      toast(nome ? '👤 Conta de ' + nome + '.' : 'Conta sem nome.');
    },
  });
}

/* Barra fixa de fechamento (celular): total + itens + botão, sempre visível.
   Tocar no total abre a conta em modal, sem perder o lugar na grade. */
function htmlBarraConta(total, qtdItens, rotuloBotao, idBotao, idResumo, rotuloConta, idLimpar) {
  const fecha = pode('fechar');
  return `<div class="barraFinalizar">
    <button class="barraTotal" id="${idResumo}" aria-label="Ver a conta lançada">
      <small>${rotuloConta ? esc(rotuloConta) + ' · ' : ''}${qtdItens} item(ns) · ver conta ›</small><strong>${reais(total)}</strong>
    </button>
    ${idLimpar ? `<button class="btn perigo barraLimpar" id="${idLimpar}" ${qtdItens ? '' : 'disabled'}>🧹 Limpar</button>` : ''}
    <button class="btn verdeBtn" id="${idBotao}" ${qtdItens && fecha ? '' : 'disabled'}>${fecha ? rotuloBotao : '🧾 Chamar o caixa'}</button>
  </div>`;
}
/* ---- Comandas do balcão: Balcão 1..4, cada cliente com conta separada,
   igual às mesas. Trocar de comanda não perde o que foi lançado nas outras. ---- */
function numerosBalcoes() {
  const qtd = Math.max(1, Math.min(12, estado.config.quantidadeBalcoes || 4));
  const ocupadas = Object.keys(estado.balcoes || {}).map(Number).filter(n => n > qtd);
  return [...Array.from({ length: qtd }, (_, i) => i + 1), ...ocupadas.sort((a, b) => a - b)];
}
function comandaBalcao(n) {
  if (!estado.balcoes[n]) {
    estado.balcoes[n] = { nome: '', abertaEm: new Date().toISOString(), itens: [] };
  }
  return estado.balcoes[n];
}
function itensBalcaoAtual() { return comandaBalcao(balcaoSelecionado).itens; }
function htmlSeletorBalcoes() {
  return `<div class="seletorBalcoes" role="group" aria-label="Comandas do balcão">` +
    numerosBalcoes().map(n => {
      const comanda = estado.balcoes[n];
      const itens = comanda ? comanda.itens : [];
      const total = L.calcularConta(itens, {}).total;
      const qtd = itens.reduce((soma, i) => soma + i.quantidade, 0);
      const ocupada = qtd > 0;
      return `<button class="comandaBalcao ${n === balcaoSelecionado ? 'sel' : ''} ${ocupada ? 'ocupada' : ''}" data-comanda-balcao="${n}"
        aria-label="Balcão ${n}${ocupada ? ', ' + qtd + ' item(ns), ' + reais(total) : ', livre'}">
        <strong>Balcão ${n}</strong>
        ${comanda && comanda.nome && comanda.nome.trim() ? `<span class="nomeComanda">👤 ${esc(comanda.nome.trim())}</span>` : ''}
        <small>${ocupada ? '● ' + qtd + ' item(ns) · ' + reais(total) : '○ livre'}</small>
      </button>`;
    }).join('') + '</div>';
}
/* Limpar conta aberta (balcão/mesa): apaga os itens de uma vez, sem
   clicar no − item a item. Pergunta DUAS vezes e guarda log de quem
   limpou (Relatório, só Administrador). Estoque não muda: só baixa
   quando a venda fecha. */
async function limparContaComConfirmacao(origem, numero, aoLimpar) {
  if (!exigir('limparConta', 'Seu acesso (' + L.nomePapel(papelAtual()) + ') não limpa conta.')) return;
  const colecao = origem === 'mesa' ? estado.mesas : estado.balcoes;
  const conta = colecao[numero];
  if (!conta) return;
  const rotulo = (origem === 'mesa' ? 'Mesa ' : 'Balcão ') + numero;
  const cliente = (conta.nome || '').trim();
  const taxa = origem === 'mesa' ? estado.config.taxaServicoPercentual : 0;
  const total = L.calcularConta(conta.itens, { taxaServicoPercentual: taxa }).total;
  const linhasItens = conta.itens.length
    ? conta.itens.map(i => '• ' + i.quantidade + '× ' + i.nome + ' (' + L.rotuloTipoItem(i, true) + ') — ' + reais(L.totalItem(i))).join('\n')
    : '(nenhum item lançado)';
  const primeira = await confirmar('🧹 Limpar ' + rotulo + '?',
    rotulo + (cliente ? ' · cliente: ' + cliente : ' · sem nome') + '\n' +
    linhasItens + '\nTotal que será apagado: ' + reais(total) +
    '\n\nAs outras contas não são afetadas e o estoque não muda.',
    'Sim, limpar');
  if (!primeira) return;
  const segunda = await confirmar('⚠️ Tem certeza mesmo?',
    'Os itens do ' + rotulo + (cliente ? ' (' + cliente + ')' : '') + ' (' + reais(total) +
    ') serão apagados de vez, sem gerar venda. Não dá para desfazer.\n\nFica registrado no log quem limpou.',
    'Limpar de vez');
  if (!segunda) return;
  const resultado = L.limparConta(estado, {
    origem, numero, id: uid(),
    usuarioNome: nomeUsuarioAtual(),
    usuarioEmail: emailUsuarioAtual(),
    papel: papelAtual(),
  });
  if (!resultado.log) return;
  estado = resultado.estado;
  salvar();
  fecharModal();
  if (aoLimpar) aoLimpar();
  toast('🧹 ' + rotulo + ' limpo. Ficou registrado no log.');
}
function htmlBotaoLimparConta(id) {
  return pode('limparConta')
    ? '<button class="btn perigo bloco" id="' + id + '" style="margin-top:8px">🧹 Limpar conta</button>' : '';
}
function abrirContaBalcaoModal() {
  const n = balcaoSelecionado;
  const comanda = comandaBalcao(n);
  const conta = L.calcularConta(comanda.itens, {});
  abrirModal('🧺 ' + rotuloContaCliente('Conta do Balcão ' + n, comanda.nome), `
    ${htmlFaixaCliente('Balcão ' + n, comanda.nome, 'trocarNomeBalcaoModal')}
    <div id="itensBalcaoModal">${htmlItens(comanda.itens, 'balcaoModal')}</div>
    <div class="totalLinha final"><span>Total</span><span>${reais(conta.total)}</span></div>
    <button class="btn verdeBtn bloco" id="finalizarBalcaoModal" ${comanda.itens.length ? '' : 'disabled'}>💰 Finalizar venda — Balcão ${n}</button>
    ${comanda.itens.length ? htmlBotaoLimparConta('limparBalcaoModal') : ''}`);
  document.getElementById('trocarNomeBalcaoModal').onclick = () =>
    trocarNomeConta(comanda, 'Balcão ' + n, () => { renderBalcao(); abrirContaBalcaoModal(); });
  ligarItens(document.getElementById('itensBalcaoModal'), () => comanda.itens,
    () => { salvar(); renderBalcao(); abrirContaBalcaoModal(); });
  document.getElementById('finalizarBalcaoModal').onclick = () => abrirFechamento({
    titulo: 'Finalizar venda — ' + rotuloContaCliente('Balcão ' + n, comanda.nome), origem: 'balcao', balcao: n, cliente: (comanda.nome || '').trim(),
    itens: comanda.itens, taxaServicoPercentual: 0,
    aoConcluir: () => { delete estado.balcoes[n]; },
  });
  const limpar = document.getElementById('limparBalcaoModal');
  if (limpar) limpar.onclick = () => limparContaComConfirmacao('balcao', n, renderBalcao);
}
function abrirContaMesaModal(n) {
  const mesa = estado.mesas[n];
  if (!mesa) return;
  const conta = L.calcularConta(mesa.itens, { taxaServicoPercentual: estado.config.taxaServicoPercentual });
  abrirModal('🍻 ' + rotuloContaCliente('Conta da Mesa ' + n, mesa.nome), `
    ${htmlFaixaCliente('Mesa ' + n, mesa.nome, 'trocarNomeMesaModal')}
    <div id="itensMesaModal">${htmlItens(mesa.itens, 'mesaModal')}</div>
    <div class="campo" style="margin-top:10px"><label>Observação (opcional)</label>
      <input id="obsMesaModal" value="${esc(mesa.observacao || '')}" placeholder="Ex.: gelo separado"></div>
    <div class="totalLinha"><span>Subtotal</span><span>${reais(conta.subtotal)}</span></div>
    ${conta.taxaServico ? `<div class="totalLinha"><span>Taxa de serviço (${estado.config.taxaServicoPercentual}%)</span><span>${reais(conta.taxaServico)}</span></div>` : ''}
    <div class="totalLinha final"><span>Total</span><span>${reais(conta.total)}</span></div>
    <button class="btn verdeBtn bloco" id="fecharMesaModal" ${mesa.itens.length ? '' : 'disabled'}>💰 Fechar conta</button>
    <div class="linha-flex" style="margin-top:8px">
      <button class="btn claro cresce" id="transferirMesaModal">↔️ Transferir</button>
      <button class="btn perigo cresce" id="cancelarMesaModal">🧹 Limpar conta</button>
    </div>`);
  document.getElementById('trocarNomeMesaModal').onclick = () =>
    trocarNomeConta(mesa, 'Mesa ' + n, () => { renderMesas(); abrirContaMesaModal(n); });
  ligarItens(document.getElementById('itensMesaModal'), () => estado.mesas[n].itens,
    () => { salvar(); renderMesas(); abrirContaMesaModal(n); });
  document.getElementById('obsMesaModal').onchange = e => { mesa.observacao = e.target.value; salvar(); };
  document.getElementById('fecharMesaModal').onclick = () => abrirFechamento({
    titulo: 'Fechar conta — ' + rotuloContaCliente('Mesa ' + n, mesa.nome), origem: 'mesa', mesa: n, cliente: (mesa.nome || '').trim(),
    itens: mesa.itens, taxaServicoPercentual: estado.config.taxaServicoPercentual,
    observacao: mesa.observacao,
    aoConcluir: () => { delete estado.mesas[n]; mesaAbertaDetalhe = null; },
  });
  document.getElementById('cancelarMesaModal').onclick = () =>
    limparContaComConfirmacao('mesa', n, () => { mesaAbertaDetalhe = null; renderMesas(); });
  document.getElementById('transferirMesaModal').onclick = () => {
    const livres = numerosMesas().filter(x => x !== n && !estado.mesas[x]);
    if (!livres.length) { toast('Não há mesa livre para transferir.'); return; }
    abrirModal('Transferir Mesa ' + n + ' para…',
      livres.map(x => `<button class="btn claro bloco" data-destino="${x}" style="margin-bottom:8px">Mesa ${x} (livre)</button>`).join(''));
    document.querySelectorAll('[data-destino]').forEach(btn => btn.onclick = () => {
      const destino = Number(btn.dataset.destino);
      estado.mesas[destino] = estado.mesas[n];
      delete estado.mesas[n];
      mesaAbertaDetalhe = destino; salvar(); fecharModal(); renderMesas();
      toast('Conta transferida para a Mesa ' + destino + '.');
    });
  };
}

/* ---------------- Balcão / Recepção ---------------- */
function renderBalcao() {
  const el = document.getElementById('tela-balcao');
  if (!pode('balcao')) { telaSemAcesso(el); return; }
  if (!numerosBalcoes().includes(balcaoSelecionado)) balcaoSelecionado = numerosBalcoes()[0];
  const n = balcaoSelecionado;
  const comanda = comandaBalcao(n);
  const itens = comanda.itens;
  const conta = L.calcularConta(itens, {});
  const qtdItens = itens.reduce((soma, i) => soma + i.quantidade, 0);
  el.innerHTML = `
    <div class="duasColunas">
      <div class="cartao">
        <h2>🛎️ Recepção / Balcão</h2>
        <p class="muted introTela">Cada cliente tem sua comanda separada, igual às mesas. Toque no produto para lançar no <strong>Balcão ${n}</strong>.</p>
        ${pode('avulsa') ? '<button class="btn verdeBtn bloco" id="irVendaAvulsa" style="margin-bottom:10px">🛍️ Venda avulsa (levar pra casa) — fechar na hora</button>' : ''}
        ${htmlSeletorBalcoes()}
        ${htmlFaixaCliente('Balcão ' + n, comanda.nome, 'trocarNomeBalcao')}
        ${itens.length ? htmlBotaoLimparConta('limparBalcaoTopo') : ''}
        ${estado.config.controlarEstoque && produtosAtivos().some(p => (p.estoque || 0) <= 0 || L.estoqueBaixoProduto(p))
          ? `<p class="alertaEstoqueFaixa">⚠️ ${produtosAtivos().filter(p => (p.estoque || 0) <= 0 || L.estoqueBaixoProduto(p)).length} produto(s) com estoque baixo ou zerado${pode('produtos') ? ' — veja em 📦 Produtos' : ''}.</p>` : ''}
        <div class="ferramentasProdutos">
          <div class="linhaBusca">
            <input class="busca" id="buscaBalcao" type="search" placeholder="🔎 Buscar produto ou código…" value="${esc(buscaBalcao)}">
            ${htmlBotaoVisao()}
          </div>
          <div id="chipsBalcao">${htmlChipsCategorias(categoriaBalcao, 'balcao')}</div>
        </div>
        <div id="gradeBalcao">${htmlGradeProdutos(buscaBalcao, 'balcao', categoriaBalcao, itens)}</div>
      </div>
      <div class="cartao contaBox" id="contaBalcaoBox">
        <h3>🧺 ${esc(rotuloContaCliente('Conta do Balcão ' + n, comanda.nome))}${qtdItens ? ` · ${qtdItens} item(ns)` : ''}</h3>
        ${htmlFaixaCliente('Balcão ' + n, comanda.nome, 'trocarNomeBalcaoBox')}
        <div id="itensBalcao">${htmlItens(itens, 'balcao')}</div>
        <div class="totalLinha final"><span>Total</span><span>${reais(conta.total)}</span></div>
        <button class="btn verdeBtn bloco" id="finalizarBalcao" ${itens.length ? '' : 'disabled'}>💰 Finalizar venda — Balcão ${n}</button>
        ${itens.length ? htmlBotaoLimparConta('limparBalcao') : ''}
      </div>
    </div>
    ${htmlBarraConta(conta.total, qtdItens, '💰 Finalizar Balcão ' + n, 'finalizarBalcaoBarra', 'resumoBalcaoBarra', rotuloContaCliente('Balcão ' + n, comanda.nome))}`;
  const irAvulsa = document.getElementById('irVendaAvulsa');
  if (irAvulsa) irAvulsa.onclick = () => trocarAba('avulsa');
  el.querySelectorAll('[data-comanda-balcao]').forEach(btn => btn.onclick = () => {
    balcaoSelecionado = Number(btn.dataset.comandaBalcao);
    renderBalcao();
  });
  const busca = document.getElementById('buscaBalcao');
  const atualizarGradeBalcao = () => {
    document.getElementById('gradeBalcao').innerHTML = htmlGradeProdutos(buscaBalcao, 'balcao', categoriaBalcao, itensBalcaoAtual());
    document.getElementById('chipsBalcao').innerHTML = htmlChipsCategorias(categoriaBalcao, 'balcao');
    ligarGradeBalcao(); ligarChipsBalcao();
  };
  const ligarChipsBalcao = () => document.querySelectorAll('#chipsBalcao [data-chip]').forEach(btn =>
    btn.onclick = () => { categoriaBalcao = btn.dataset.categoria; atualizarGradeBalcao(); });
  busca.oninput = () => { buscaBalcao = busca.value; if (buscaBalcao.trim()) categoriaBalcao = 'Todas'; atualizarGradeBalcao(); };
  ligarChipsBalcao();
  for (const idNome of ['trocarNomeBalcao', 'trocarNomeBalcaoBox']) {
    const btnNome = document.getElementById(idNome);
    if (btnNome) btnNome.onclick = () => trocarNomeConta(comanda, 'Balcão ' + n, renderBalcao);
  }
  ligarGradeBalcao();
  ligarItens(document.getElementById('itensBalcao'), () => itensBalcaoAtual(),
    () => { salvar(); renderBalcao(); });
  const abrirFinalizarBalcao = () => abrirFechamento({
    titulo: 'Finalizar venda — ' + rotuloContaCliente('Balcão ' + n, comanda.nome), origem: 'balcao', balcao: n, cliente: (comanda.nome || '').trim(),
    itens: comanda.itens, taxaServicoPercentual: 0,
    aoConcluir: () => { delete estado.balcoes[n]; },
  });
  const fin = document.getElementById('finalizarBalcao');
  if (fin) fin.onclick = abrirFinalizarBalcao;
  const finBarra = document.getElementById('finalizarBalcaoBarra');
  if (finBarra) finBarra.onclick = abrirFinalizarBalcao;
  document.getElementById('resumoBalcaoBarra').onclick = abrirContaBalcaoModal;
  ligarAlternarVisao(el, atualizarGradeBalcao);
  for (const idLimpar of ['limparBalcao', 'limparBalcaoTopo']) {
    const limpar = document.getElementById(idLimpar);
    if (limpar) limpar.onclick = () => limparContaComConfirmacao('balcao', n, renderBalcao);
  }
}
function ligarGradeBalcao() {
  ligarControlesGrade('gradeBalcao', 'balcao', () => itensBalcaoAtual(),
    () => { salvar(); renderBalcao(); },
    continuar => {
      const comanda = comandaBalcao(balcaoSelecionado);
      if ((comanda.nome && comanda.nome.trim()) || comanda.nomePerguntado) return false;
      pedirNomeCliente({
        titulo: '👤 Balcão ' + balcaoSelecionado + ' — nome do cliente',
        nomeAtual: '',
        aoConfirmar: nome => {
          comanda.nome = nome;
          comanda.nomePerguntado = true;
          comanda.abertaEm = new Date().toISOString();
          salvar();
          continuar();
        },
      });
      return true;
    });
}


/* ---------------- Venda avulsa (levar pra casa) ----------------
   Cliente pega o produto e leva: sem mesa/comanda, sem pedir nome.
   Toca nos produtos (unidade e/ou caixa do mesmo produto, linhas
   separadas) e fecha na hora com 1 toque. Só quem fecha conta
   (Caixa/Administrador) abre esta tela. */
function renderAvulsa() {
  const el = document.getElementById('tela-avulsa');
  if (!el) return;
  if (!pode('avulsa')) { telaSemAcesso(el, 'Venda avulsa fecha na hora: quem usa é o Caixa. Seu acesso é ' + L.nomePapel(papelAtual()) + '.'); return; }
  const itens = itensAvulsa;
  const conta = L.calcularConta(itens, {});
  const qtdItens = itens.reduce((soma, i) => soma + i.quantidade, 0);
  el.innerHTML = `
    <div class="duasColunas">
      <div class="cartao">
        <h2>🛍️ Venda avulsa (levar)</h2>
        <p class="muted introTela">Pra quem pega o produto e leva pra casa: toque nos produtos e feche na hora. Dá pra lançar <strong>unidades e caixa do mesmo produto</strong> na mesma venda, em linhas separadas.</p>
        <div class="ferramentasProdutos">
          <div class="linhaBusca">
            <input class="busca" id="buscaAvulsa" type="search" placeholder="🔎 Buscar produto ou código…" value="${esc(buscaAvulsa)}">
            ${htmlBotaoVisao()}
          </div>
          <div id="chipsAvulsa">${htmlChipsCategorias(categoriaAvulsa, 'avulsa')}</div>
        </div>
        <div id="gradeAvulsa">${htmlGradeProdutos(buscaAvulsa, 'avulsa', categoriaAvulsa, itens)}</div>
      </div>
      <div class="cartao contaBox" id="contaAvulsaBox">
        <h3>🧺 Venda avulsa (levar)${qtdItens ? ` · ${qtdItens} item(ns)` : ''}</h3>
        <div id="itensAvulsa">${htmlItens(itens, 'avulsa')}</div>
        <div class="totalLinha final"><span>Total</span><span>${reais(conta.total)}</span></div>
        <button class="btn verdeBtn bloco" id="finalizarAvulsa" ${itens.length ? '' : 'disabled'}>💰 Fechar venda avulsa</button>
        <button class="btn perigo bloco" id="limparAvulsa" style="margin-top:8px" ${itens.length ? '' : 'disabled'}>🧹 Limpar venda avulsa</button>
      </div>
    </div>
    ${htmlBarraConta(conta.total, qtdItens, '💰 Fechar venda avulsa', 'finalizarAvulsaBarra', 'resumoAvulsaBarra', 'Venda avulsa (levar)', 'limparAvulsaBarra')}`;
  const busca = document.getElementById('buscaAvulsa');
  const atualizarGrade = () => {
    document.getElementById('gradeAvulsa').innerHTML = htmlGradeProdutos(buscaAvulsa, 'avulsa', categoriaAvulsa, itensAvulsa);
    document.getElementById('chipsAvulsa').innerHTML = htmlChipsCategorias(categoriaAvulsa, 'avulsa');
    ligarGrade(); ligarChips();
  };
  const ligarChips = () => document.querySelectorAll('#chipsAvulsa [data-chip]').forEach(btn =>
    btn.onclick = () => { categoriaAvulsa = btn.dataset.categoria; atualizarGrade(); });
  const ligarGrade = () => ligarControlesGrade('gradeAvulsa', 'avulsa', () => itensAvulsa,
    () => { guardarItensAvulsa(); renderAvulsa(); });
  busca.oninput = () => { buscaAvulsa = busca.value; if (buscaAvulsa.trim()) categoriaAvulsa = 'Todas'; atualizarGrade(); };
  ligarChips(); ligarGrade();
  ligarItens(document.getElementById('itensAvulsa'), () => itensAvulsa,
    () => { guardarItensAvulsa(); renderAvulsa(); });
  const abrirFinalizar = () => abrirFechamento({
    titulo: '🛍️ Fechar venda avulsa (levar)', origem: 'avulsa', cliente: '',
    itens: itensAvulsa, taxaServicoPercentual: 0,
    aoConcluir: () => { itensAvulsa = []; guardarItensAvulsa(); },
  });
  const fin = document.getElementById('finalizarAvulsa');
  if (fin) fin.onclick = abrirFinalizar;
  const finBarra = document.getElementById('finalizarAvulsaBarra');
  if (finBarra) finBarra.onclick = abrirFinalizar;
  document.getElementById('resumoAvulsaBarra').onclick = () => {
    const box = document.getElementById('contaAvulsaBox');
    if (box) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const limparVendaAvulsa = async () => {
    if (!itensAvulsa.length) return;
    if (await confirmar('Limpar venda avulsa?', 'Apagar todos os itens lançados nesta venda avulsa? Venda já fechada, mesa e balcão não são tocados.', 'Limpar venda avulsa')) {
      itensAvulsa = []; guardarItensAvulsa(); renderAvulsa();
    }
  };
  const limpar = document.getElementById('limparAvulsa');
  if (limpar) limpar.onclick = limparVendaAvulsa;
  const limparBarra = document.getElementById('limparAvulsaBarra');
  if (limparBarra) limparBarra.onclick = limparVendaAvulsa;
  ligarAlternarVisao(el, atualizarGrade);
}

/* ---------------- Mesas ---------------- */
function numerosMesas() {
  const qtd = Math.max(1, Math.min(30, estado.config.quantidadeMesas || 4));
  return Array.from({ length: qtd }, (_, i) => i + 1);
}

function renderMesas() {
  const el = document.getElementById('tela-mesas');
  if (!pode('mesas')) { telaSemAcesso(el); return; }
  if (mesaAbertaDetalhe !== null) { renderMesaDetalhe(el, mesaAbertaDetalhe); return; }
  const ocupadas = numerosMesas().filter(n => estado.mesas[n]);
  const totalAberto = ocupadas.reduce((soma, n) =>
    soma + L.calcularConta(estado.mesas[n].itens, { taxaServicoPercentual: estado.config.taxaServicoPercentual }).total, 0);
  el.innerHTML = `
    <div class="cartao"><h2>🍻 Mesas</h2>
      <div class="faixaResumo">
        <span class="resumoPill verde">● ${numerosMesas().length - ocupadas.length} livre(s)</span>
        <span class="resumoPill laranja">● ${ocupadas.length} ocupada(s)</span>
        ${ocupadas.length ? `<span class="resumoPill">Em aberto: <strong>${reais(totalAberto)}</strong></span>` : ''}
      </div>
      <p class="muted">Toque numa mesa livre para abrir, ou numa ocupada para lançar bebidas e fechar a conta.</p>
      <div class="gradeMesas">
      ${numerosMesas().map(n => {
        const mesa = estado.mesas[n];
        if (!mesa) return `<button class="mesaCard" data-mesa="${n}">
          <span class="titulo">Mesa ${n}</span>
          <span class="situacao verde">● Livre</span>
          <span class="muted">Toque para abrir</span></button>`;
        const conta = L.calcularConta(mesa.itens, { taxaServicoPercentual: estado.config.taxaServicoPercentual });
        return `<button class="mesaCard ocupada" data-mesa="${n}">
          <span class="titulo">Mesa ${n}</span>
          ${mesa.nome && mesa.nome.trim() ? `<span class="nomeComanda">👤 ${esc(mesa.nome.trim())}</span>` : ''}
          <span class="situacao laranja">● Ocupada</span>
          <span class="muted">Aberta há ${tempoAberta(mesa.abertaEm)} · ${mesa.itens.reduce((s, i) => s + i.quantidade, 0)} item(ns)</span>
          <span class="total">${reais(conta.total)}</span></button>`;
      }).join('')}
      </div>
    </div>`;
  el.querySelectorAll('[data-mesa]').forEach(btn => btn.onclick = () => {
    const n = Number(btn.dataset.mesa);
    if (!estado.mesas[n]) abrirMesa(n);
    else { mesaAbertaDetalhe = n; renderMesas(); }
  });
}

function abrirMesa(n) {
  pedirNomeCliente({
    titulo: '🍻 Abrir Mesa ' + n + ' — nome do cliente',
    nomeAtual: '',
    aoConfirmar: nome => {
      estado.mesas[n] = {
        nome, nomePerguntado: true,
        abertaEm: new Date().toISOString(), itens: [], observacao: '',
      };
      salvar(); mesaAbertaDetalhe = n; renderMesas();
      toast('Mesa ' + n + ' aberta' + (nome ? ' para ' + nome : '') + '.');
    },
  });
}

let buscaMesa = '';
function renderMesaDetalhe(el, n) {
  const mesa = estado.mesas[n];
  if (!mesa) { mesaAbertaDetalhe = null; renderMesas(); return; }
  const conta = L.calcularConta(mesa.itens, { taxaServicoPercentual: estado.config.taxaServicoPercentual });
  el.innerHTML = `
    <button class="btn claro" id="voltarMesas" style="margin-bottom:12px">← Todas as mesas</button>
    <div class="duasColunas">
      <div class="cartao">
        <h2>🍻 ${esc(rotuloContaCliente('Mesa ' + n, mesa.nome))}</h2>
        ${htmlFaixaCliente('Mesa ' + n, mesa.nome, 'trocarNomeMesa')}
        ${mesa.itens.length ? htmlBotaoLimparConta('limparMesaTopo') : ''}
        <p class="muted introTela">Aberta às ${horaDe(mesa.abertaEm)} (há ${tempoAberta(mesa.abertaEm)}). Toque nos produtos para lançar na conta.</p>
        <div class="ferramentasProdutos">
          <div class="linhaBusca">
            <input class="busca" id="buscaMesa" type="search" placeholder="🔎 Buscar produto…" value="${esc(buscaMesa)}">
            ${htmlBotaoVisao()}
          </div>
          <div id="chipsMesa">${htmlChipsCategorias(categoriaMesa, 'mesa')}</div>
        </div>
        <div id="gradeMesa">${htmlGradeProdutos(buscaMesa, 'mesa', categoriaMesa, mesa.itens)}</div>
      </div>
      <div class="cartao contaBox">
        <h3>${esc(rotuloContaCliente('Conta da Mesa ' + n, mesa.nome))}</h3>
        ${htmlFaixaCliente('Mesa ' + n, mesa.nome, 'trocarNomeMesaBox')}
        <div id="itensMesa">${htmlItens(mesa.itens, 'mesa')}</div>
        <div class="campo" style="margin-top:10px"><label>Observação (opcional)</label>
          <input id="obsMesa" value="${esc(mesa.observacao || '')}" placeholder="Ex.: gelo separado"></div>
        <div class="totalLinha"><span>Subtotal</span><span>${reais(conta.subtotal)}</span></div>
        ${conta.taxaServico ? `<div class="totalLinha"><span>Taxa de serviço (${estado.config.taxaServicoPercentual}%)</span><span>${reais(conta.taxaServico)}</span></div>` : ''}
        <div class="totalLinha final"><span>Total</span><span>${reais(conta.total)}</span></div>
        <button class="btn verdeBtn bloco" id="fecharMesa" ${mesa.itens.length ? '' : 'disabled'}>💰 Fechar conta</button>
        <div class="linha-flex" style="margin-top:8px">
          <button class="btn claro cresce" id="transferirMesa">↔️ Transferir</button>
          <button class="btn perigo cresce" id="cancelarMesa">🧹 Limpar conta</button>
        </div>
      </div>
    </div>
    ${htmlBarraConta(conta.total, mesa.itens.reduce((soma, i) => soma + i.quantidade, 0), '💰 Fechar conta', 'fecharMesaBarra', 'resumoMesaBarra', rotuloContaCliente('Mesa ' + n, mesa.nome))}`;
  document.getElementById('voltarMesas').onclick = () => { mesaAbertaDetalhe = null; renderMesas(); };
  for (const idNome of ['trocarNomeMesa', 'trocarNomeMesaBox']) {
    const btnNome = document.getElementById(idNome);
    if (btnNome) btnNome.onclick = () => trocarNomeConta(mesa, 'Mesa ' + n, renderMesas);
  }
  const busca = document.getElementById('buscaMesa');
  const atualizarGradeMesa = () => {
    document.getElementById('gradeMesa').innerHTML = htmlGradeProdutos(buscaMesa, 'mesa', categoriaMesa, mesa.itens);
    document.getElementById('chipsMesa').innerHTML = htmlChipsCategorias(categoriaMesa, 'mesa');
    ligarGradeMesa(n); ligarChipsMesa();
  };
  const ligarChipsMesa = () => document.querySelectorAll('#chipsMesa [data-chip]').forEach(btn =>
    btn.onclick = () => { categoriaMesa = btn.dataset.categoria; atualizarGradeMesa(); });
  busca.oninput = () => { buscaMesa = busca.value; if (buscaMesa.trim()) categoriaMesa = 'Todas'; atualizarGradeMesa(); };
  ligarChipsMesa();
  ligarAlternarVisao(el, atualizarGradeMesa);
  ligarGradeMesa(n);
  ligarItens(document.getElementById('itensMesa'), () => estado.mesas[n].itens, () => { salvar(); renderMesas(); });
  document.getElementById('obsMesa').onchange = e => { mesa.observacao = e.target.value; salvar(); };
  document.getElementById('fecharMesa').onclick = () => abrirFechamento({
    titulo: 'Fechar conta — ' + rotuloContaCliente('Mesa ' + n, mesa.nome), origem: 'mesa', mesa: n, cliente: (mesa.nome || '').trim(),
    itens: mesa.itens, taxaServicoPercentual: estado.config.taxaServicoPercentual,
    observacao: mesa.observacao,
    aoConcluir: () => { delete estado.mesas[n]; mesaAbertaDetalhe = null; },
  });
  document.getElementById('fecharMesaBarra').onclick = () => document.getElementById('fecharMesa').click();
  document.getElementById('resumoMesaBarra').onclick = () => abrirContaMesaModal(n);
  document.getElementById('cancelarMesa').onclick = () =>
    limparContaComConfirmacao('mesa', n, () => { mesaAbertaDetalhe = null; renderMesas(); });
  const limparTopo = document.getElementById('limparMesaTopo');
  if (limparTopo) limparTopo.onclick = () =>
    limparContaComConfirmacao('mesa', n, () => { mesaAbertaDetalhe = null; renderMesas(); });
  document.getElementById('transferirMesa').onclick = () => {
    const livres = numerosMesas().filter(x => x !== n && !estado.mesas[x]);
    if (!livres.length) { toast('Não há mesa livre para transferir.'); return; }
    abrirModal('Transferir Mesa ' + n + ' para…',
      livres.map(x => `<button class="btn claro bloco" data-destino="${x}" style="margin-bottom:8px">Mesa ${x} (livre)</button>`).join(''));
    document.querySelectorAll('[data-destino]').forEach(btn => btn.onclick = () => {
      const destino = Number(btn.dataset.destino);
      estado.mesas[destino] = estado.mesas[n];
      delete estado.mesas[n];
      mesaAbertaDetalhe = destino; salvar(); fecharModal(); renderMesas();
      toast('Conta transferida para a Mesa ' + destino + '.');
    });
  };
}
function ligarGradeMesa(n) {
  ligarControlesGrade('gradeMesa', 'mesa', () => estado.mesas[n].itens,
    () => { salvar(); renderMesas(); },
    continuar => {
      const mesa = estado.mesas[n];
      if (!mesa || (mesa.nome && mesa.nome.trim()) || mesa.nomePerguntado) return false;
      pedirNomeCliente({
        titulo: '👤 Mesa ' + n + ' — nome do cliente',
        nomeAtual: '',
        aoConfirmar: nome => {
          mesa.nome = nome;
          mesa.nomePerguntado = true;
          salvar();
          continuar();
        },
      });
      return true;
    });
}

/* ---------------- Fechamento / pagamentos ---------------- */
function abrirFechamento(opcoes) {
  if (!exigir('fechar', 'Seu acesso (' + L.nomePapel(papelAtual()) + ') só lança itens. Quem fecha a conta é o Caixa.')) return;
  let desconto = 0;
  let pagamentos = [];
  let metodoSel = 'pix';
  let pessoas = 1;

  function conta() {
    return L.calcularConta(opcoes.itens, { taxaServicoPercentual: opcoes.taxaServicoPercentual || 0, desconto });
  }
  function desenhar() {
    const c = conta();
    const saldo = L.saldoRestante(c.total, pagamentos);
    const partes = L.dividirIgual(c.total, pessoas);
    const valorSugerido = saldo > 0 ? saldo : 0;
    abrirModal(opcoes.titulo, `
      ${opcoes.itens.map(i => `<div class="totalLinha"><span>${i.quantidade}x ${esc(i.nome)} (${L.rotuloTipoItem(i, true)})</span><span>${reais(L.totalItem(i))}</span></div>`).join('')}
      <div class="totalLinha"><span>Subtotal</span><span>${reais(c.subtotal)}</span></div>
      ${c.taxaServico ? `<div class="totalLinha"><span>Taxa de serviço</span><span>${reais(c.taxaServico)}</span></div>` : ''}
      <div class="campo" style="margin-top:8px"><label>Desconto (R$)</label>
        <input id="descontoFech" inputmode="decimal" value="${desconto ? (desconto / 100).toFixed(2).replace('.', ',') : ''}" placeholder="0,00"></div>
      <div class="totalLinha final"><span>Total a pagar</span><span>${reais(c.total)}</span></div>
      ${estado.config.controlarEstoque && L.estoqueInsuficiente(estado.produtos, opcoes.itens).length
        ? `<p class="alertaEstoqueFaixa">⚠️ Estoque zerado/insuficiente em: ${L.estoqueInsuficiente(estado.produtos, opcoes.itens).map(f => esc(f.nome)).join(', ')}. A venda fecha normal e o estoque fica negativo até contar.</p>` : ''}
      ${!pagamentos.length && pessoas === 1 && c.total > 0 ? `
      <h3 style="margin:14px 0 4px;color:#ffc400">⚡ Fechar rápido — 1 toque</h3>
      <div class="metodos fechamentoRapido">
        <button data-rapido="debito">💳 Débito<br><strong>${reais(c.total)}</strong></button>
        <button data-rapido="credito">💳 Crédito<br><strong>${reais(c.total)}</strong></button>
        <button data-rapido="dinheiro">💵 Dinheiro exato<br><strong>${reais(c.total)}</strong></button>
        <button data-rapido="pix">💠 Pix<br><strong>${reais(c.total)}</strong></button>
      </div>
      <p class="muted">Débito, crédito e dinheiro fecham na hora. Pix mostra o QR e você confirma quando o cliente pagar. Pra dividir ou misturar, use abaixo.</p>` : ''}

      <h3 style="margin:16px 0 4px;color:#ffc400">Dividir a conta</h3>
      <div class="linha-flex">
        <div class="qtd">
          <button id="pessoasMenos" aria-label="Menos pessoas">−</button>
          <span class="num">${pessoas}</span>
          <button id="pessoasMais" aria-label="Mais pessoas">+</button>
        </div>
        <span class="cresce">${pessoas > 1
          ? partes.map((p, i) => `Pessoa ${i + 1}: <strong>${reais(p)}</strong>`).join(' · ')
          : '<span class="muted">Uma pessoa paga tudo. Aumente para dividir igualmente.</span>'}</span>
      </div>
      ${pessoas > 1 && saldo > 0 ? `<button class="btn claro bloco" id="lancarParte" style="margin-top:8px">Lançar 1 parte (${reais(partes[Math.min(pagamentos.length, partes.length - 1)])}) no método escolhido abaixo</button>` : ''}

      <h3 style="margin:16px 0 4px;color:#ffc400">Pagamento</h3>
      <div class="metodos">
        ${L.METODOS.map(m => `<button data-metodo="${m.id}" class="${metodoSel === m.id ? 'sel' : ''}">${m.id === 'pix' ? '💠' : m.id === 'dinheiro' ? '💵' : '💳'} ${m.nome}</button>`).join('')}
      </div>
      <div class="grade2">
        <div class="campo"><label>Valor deste pagamento (R$)</label>
          <input id="valorPag" inputmode="decimal" value="${valorSugerido ? (valorSugerido / 100).toFixed(2).replace('.', ',') : ''}"></div>
        <div class="campo" id="campoRecebido" ${metodoSel === 'dinheiro' ? '' : 'hidden'}><label>Dinheiro recebido (R$) — troco</label>
          <input id="recebidoPag" inputmode="decimal" placeholder="Ex.: 100,00"></div>
      </div>
      <div id="trocoInfo" class="muted"></div>
      ${metodoSel === 'pix' && estado.config.chavePix && saldo > 0 ? `
      <div class="pixBox">
        <strong>💠 Pix para o cliente pagar: <span id="pixValorInfo">${reais(valorSugerido)}</span></strong>
        <canvas id="qrPixFech" width="190" height="190"></canvas>
        <div class="muted">Chave: ${esc(estado.config.chavePix)}</div>
        <button class="btn claro bloco" id="copiarPixFech" style="margin-top:8px">📋 Copiar Pix copia-e-cola</button>
      </div>` : ''}
      <button class="btn bloco" id="adicionarPag" ${saldo > 0 ? '' : 'disabled'}>➕ Adicionar pagamento</button>

      ${pagamentos.length ? '<h3 style="margin:16px 0 4px;color:#ffc400">Pagamentos lançados</h3>' +
        pagamentos.map((p, i) => `<div class="pagLinha"><span>${esc(L.METODOS.find(m => m.id === p.metodo).nome)}</span>
          <span><strong>${reais(p.valor)}</strong> <button class="btn perigo" data-remover-pag="${i}" style="min-height:38px;padding:6px 12px">Remover</button></span></div>`).join('') : ''}
      <div class="totalLinha final"><span>${saldo > 0 ? 'Falta pagar' : saldo < 0 ? 'Passou do total' : 'Conta quitada ✓'}</span>
        <span class="${saldo === 0 ? 'verde' : 'vermelho'}">${reais(Math.abs(saldo))}</span></div>
      <button class="btn verdeBtn bloco" id="confirmarFechamento" ${saldo === 0 && c.total > 0 ? '' : 'disabled'} style="margin-top:10px">✅ Confirmar venda</button>
    `);

    document.getElementById('descontoFech').onchange = e => { desconto = L.paraCentavos(e.target.value); desenhar(); };
    document.getElementById('pessoasMenos').onclick = () => { pessoas = Math.max(1, pessoas - 1); desenhar(); };
    document.getElementById('pessoasMais').onclick = () => { pessoas = Math.min(50, pessoas + 1); desenhar(); };
    document.querySelectorAll('[data-metodo]').forEach(btn => btn.onclick = () => { metodoSel = btn.dataset.metodo; desenhar(); });
    document.querySelectorAll('[data-rapido]').forEach(btn => btn.onclick = () => {
      const metodo = btn.dataset.rapido;
      if (metodo === 'pix') {
        metodoSel = 'pix';
        if (!pagamentos.length) pagamentos.push({ metodo: 'pix', valor: c.total });
        desenhar();
        const qr = document.getElementById('qrPixFech');
        if (qr) qr.scrollIntoView({ behavior: 'smooth', block: 'center' });
        toast(estado.config.chavePix ? '💠 Mostre o QR pro cliente e confirme quando pagar.' : '⚠️ Sem chave Pix em Configurações. Confirme só depois de receber.');
        return;
      }
      concluirVenda(opcoes, conta(), [{ metodo, valor: c.total }], 1);
    });
    const lancarParte = document.getElementById('lancarParte');
    if (lancarParte) lancarParte.onclick = () => {
      const parte = partes[Math.min(pagamentos.length, partes.length - 1)];
      pagamentos.push({ metodo: metodoSel, valor: Math.min(parte, saldo) });
      desenhar();
    };
    const recebido = document.getElementById('recebidoPag');
    const valorPag = document.getElementById('valorPag');
    function atualizarTroco() {
      const info = document.getElementById('trocoInfo');
      if (metodoSel !== 'dinheiro' || !recebido.value) { info.textContent = ''; return; }
      const troco = L.troco(L.paraCentavos(recebido.value), L.paraCentavos(valorPag.value));
      info.innerHTML = 'Troco: <strong class="verde">' + reais(troco) + '</strong>';
    }
    if (recebido) { recebido.oninput = atualizarTroco; valorPag.oninput = atualizarTroco; }
    const payloadPixAtual = () => L.payloadPix({
      chave: estado.config.chavePix, nome: estado.config.nomeEmpresa, cidade: estado.config.cidadePix,
      valorCentavos: L.paraCentavos(valorPag.value) || valorSugerido,
      txid: 'IMPERIO' + Date.now().toString(36).toUpperCase().slice(-10),
    });
    const desenharQrPix = () => {
      const canvas = document.getElementById('qrPixFech');
      if (!canvas || !window.QRCode) return;
      const info = document.getElementById('pixValorInfo');
      if (info) info.textContent = reais(L.paraCentavos(valorPag.value) || valorSugerido);
      window.QRCode.toCanvas(canvas, payloadPixAtual(), { width: 190, margin: 1 }, () => {});
    };
    desenharQrPix();
    valorPag.addEventListener('input', desenharQrPix);
    const copiarPix = document.getElementById('copiarPixFech');
    if (copiarPix) copiarPix.onclick = async () => {
      try { await navigator.clipboard.writeText(payloadPixAtual()); toast('📋 Pix copia-e-cola copiado.'); }
      catch (e) { toast('Não consegui copiar automaticamente.'); }
    };
    document.getElementById('adicionarPag').onclick = () => {
      const valor = L.paraCentavos(valorPag.value);
      if (valor <= 0) { toast('Informe o valor do pagamento.'); return; }
      if (valor > saldo) { toast('Valor maior que o saldo de ' + reais(saldo) + '.'); return; }
      const pagamento = { metodo: metodoSel, valor };
      if (metodoSel === 'dinheiro' && recebido.value) {
        pagamento.recebido = L.paraCentavos(recebido.value);
        pagamento.troco = L.troco(pagamento.recebido, valor);
      }
      pagamentos.push(pagamento);
      desenhar();
    };
    document.querySelectorAll('[data-remover-pag]').forEach(btn => btn.onclick = () => {
      pagamentos.splice(Number(btn.dataset.removerPag), 1); desenhar();
    });
    document.getElementById('confirmarFechamento').onclick = () => concluirVenda(opcoes, conta(), pagamentos, pessoas);
  }
  desenhar();
}

function concluirVenda(opcoes, conta, pagamentos, pessoas) {
  if (!exigir('fechar')) return;
  /* Estoque zerado (aguardando contagem) nao trava a venda no movimento:
     o aviso fica na tela de fechamento e o estoque baixa do mesmo jeito. */
  if (estado.config.controlarEstoque) {
    estado.produtos = L.movimentarEstoque(estado.produtos, opcoes.itens, -1);
  }
  const venda = {
    id: uid(), origem: opcoes.origem, mesa: opcoes.mesa || null, balcao: opcoes.balcao || null,
    cliente: opcoes.cliente || '', observacao: opcoes.observacao || '',
    itens: JSON.parse(JSON.stringify(opcoes.itens)),
    subtotal: conta.subtotal, taxaServico: conta.taxaServico,
    desconto: conta.desconto, total: conta.total,
    pagamentos: JSON.parse(JSON.stringify(pagamentos)),
    divisaoPessoas: pessoas > 1 ? pessoas : null,
    fechadaEm: new Date().toISOString(), cancelada: false,
    vendidoPor: sessaoLocal ? sessaoLocal.nome : (usuario ? (usuario.email || '') : ''), papelVendedor: papelAtual(),
  };
  estado.vendas.unshift(venda);
  if (opcoes.aoConcluir) opcoes.aoConcluir();
  salvar();
  renderizarTudo();
  mostrarConfirmacaoVenda(venda);
  toast('✅ Venda registrada: ' + reais(venda.total));
}

/* ---------------- Confirmação da venda + cupom 80mm (opcional) ---------------- */
function nomeMetodo(id) {
  const m = L.METODOS.find(x => x.id === id);
  return m ? m.nome : id;
}
function resumoPagamentos(venda) {
  return venda.pagamentos.map(pg => nomeMetodo(pg.metodo) + ' ' + reais(pg.valor)).join(' + ');
}

/* Confirmação curta após a venda: nada de cupom automático.
   Imprimir cupom (80mm) é opcional, pelo botão. */
function mostrarConfirmacaoVenda(venda) {
  abrirModal('✅ Venda registrada', `
    <div class="confirmacaoVenda">
      <div class="confirmacaoTotal">${reais(venda.total)}</div>
      <p class="muted">${L.rotuloOrigem(venda)}${venda.cliente ? ' · ' + esc(venda.cliente) : ''}
        · ${venda.itens.reduce((soma, i) => soma + i.quantidade, 0)} item(ns)<br>${esc(resumoPagamentos(venda))}</p>
    </div>
    <button class="btn verdeBtn bloco" id="confirmacaoNova">🛎️ Nova venda</button>
    <button class="btn claro bloco" id="confirmacaoCupom" style="margin-top:8px">🖨️ Imprimir cupom (80mm)</button>`);
  document.getElementById('confirmacaoNova').onclick = fecharModal;
  document.getElementById('confirmacaoCupom').onclick = () => imprimirCupom(venda);
}

/* Cupom para impressora térmica de 80mm: estreito, monoespaçado,
   colunas alinhadas, sem fundo escuro. Só imprime quando pedem. */
function htmlCupom(venda) {
  const c = estado.config;
  const linha = (esq, dir) => `<tr><td>${esq}</td><td class="dir">${dir}</td></tr>`;
  return `<div class="cupom80">
    <div class="centro">
      ${c.logo ? `<img src="${c.logo}" alt="">` : ''}
      <div class="cupomNome">${esc(c.nomeEmpresa)}</div>
      <div>Distribuidora e Depósito de Bebidas</div>
      ${c.endereco ? `<div>${esc(c.endereco)}</div>` : ''}
      ${c.telefone ? `<div>${esc(c.telefone)}</div>` : ''}
      <div>${new Date(venda.fechadaEm).toLocaleString('pt-BR')}</div>
      <div><strong>${L.rotuloOrigem(venda).toUpperCase()}</strong>${venda.cliente ? ' · ' + esc(venda.cliente) : ''}</div>
    </div>
    <hr>
    <table>
      <tr><th class="esq">Item</th><th class="dir">Valor</th></tr>
      ${venda.itens.map(i => linha(
        `${i.quantidade}x ${esc(i.nome)}<br><span class="cupomDetalhe">${L.rotuloTipoItem(i, true)} · ${reais(i.precoUnitario)}</span>`,
        reais(L.totalItem(i)))).join('')}
    </table>
    <hr>
    <table>
      ${linha('Subtotal', reais(venda.subtotal))}
      ${venda.taxaServico ? linha('Taxa de serviço', reais(venda.taxaServico)) : ''}
      ${venda.desconto ? linha('Desconto', '-' + reais(venda.desconto)) : ''}
      <tr class="cupomTotal"><td>TOTAL</td><td class="dir">${reais(venda.total)}</td></tr>
      ${venda.divisaoPessoas ? linha('Dividido por ' + venda.divisaoPessoas + ' pessoas',
        L.dividirIgual(venda.total, venda.divisaoPessoas).map(reais).join(' / ')) : ''}
    </table>
    <hr>
    <table>
      ${venda.pagamentos.map(pg => linha(esc(nomeMetodo(pg.metodo)), reais(pg.valor)) +
        (pg.troco ? linha('<span class="cupomDetalhe">recebido ' + reais(pg.recebido) + '</span>',
          '<span class="cupomDetalhe">troco ' + reais(pg.troco) + '</span>') : '')).join('')}
    </table>
    ${c.chavePix && venda.pagamentos.some(pg => pg.metodo === 'pix')
      ? `<hr><div class="centro">Chave Pix<br><strong>${esc(c.chavePix)}</strong></div>` : ''}
    ${venda.observacao ? `<hr><div>Obs.: ${esc(venda.observacao)}</div>` : ''}
    ${venda.cancelada ? '<hr><div class="centro"><strong>*** VENDA CANCELADA ***</strong></div>' : ''}
    <hr>
    <div class="centro">Obrigado pela preferência!</div>
  </div>`;
}

function imprimirCupom(venda) {
  const area = document.getElementById('impressaoArea');
  area.innerHTML = htmlCupom(venda);
  area.hidden = false;
  document.body.classList.add('imprimindo-cupom');
  const limpar = () => { document.body.classList.remove('imprimindo-cupom'); area.hidden = true; };
  window.addEventListener('afterprint', limpar, { once: true });
  setTimeout(() => { window.print(); setTimeout(limpar, 600); }, 60);
}

/* Detalhe de uma venda (a partir do relatório): ver itens/pagamentos,
   imprimir cupom 80mm se quiser, ou cancelar devolvendo o estoque. */
function mostrarDetalheVenda(venda) {
  if (!venda) return;
  abrirModal((venda.origem === 'avulsa' ? '🛍️ ' : venda.origem === 'mesa' ? '🍻 ' : '🛎️ ') + L.rotuloOrigem(venda) + ' · ' + reais(venda.total), `
    <p class="muted">${new Date(venda.fechadaEm).toLocaleString('pt-BR')}${venda.cliente ? ' · ' + esc(venda.cliente) : ''}
      ${venda.cancelada ? ' · <span class="selo cancelada">cancelada</span>' : ''}${venda.vendidoPor ? ' · vendido por ' + esc(venda.vendidoPor) : ''}</p>
    ${venda.itens.map(i => `<div class="totalLinha"><span>${i.quantidade}x ${esc(i.nome)} (${L.rotuloTipoItem(i, true)})</span><span>${reais(L.totalItem(i))}</span></div>`).join('')}
    <div class="totalLinha"><span>Subtotal</span><span>${reais(venda.subtotal)}</span></div>
    ${venda.taxaServico ? `<div class="totalLinha"><span>Taxa de serviço</span><span>${reais(venda.taxaServico)}</span></div>` : ''}
    ${venda.desconto ? `<div class="totalLinha"><span>Desconto</span><span>-${reais(venda.desconto)}</span></div>` : ''}
    <div class="totalLinha final"><span>Total</span><span>${reais(venda.total)}</span></div>
    ${venda.pagamentos.map(pg => `<div class="totalLinha"><span>${esc(nomeMetodo(pg.metodo))}${pg.troco ? ` (recebido ${reais(pg.recebido)}, troco ${reais(pg.troco)})` : ''}</span><span>${reais(pg.valor)}</span></div>`).join('')}
    ${venda.observacao ? `<p class="muted">Obs.: ${esc(venda.observacao)}</p>` : ''}
    <button class="btn claro bloco" id="detalheCupom" style="margin-top:12px">🖨️ Imprimir cupom (80mm)</button>
    ${venda.cancelada || !pode('cancelarVenda') ? '' : '<button class="btn perigo bloco" id="detalheCancelar" style="margin-top:8px">Cancelar venda (estoque volta)</button>'}
    <button class="btn verdeBtn bloco" id="detalheFechar" style="margin-top:8px">Fechar</button>`);
  document.getElementById('detalheCupom').onclick = () => imprimirCupom(venda);
  document.getElementById('detalheFechar').onclick = fecharModal;
  const cancelar = document.getElementById('detalheCancelar');
  if (cancelar && pode('cancelarVenda')) cancelar.onclick = async () => {
    if (await confirmar('Cancelar venda', `Cancelar a venda de ${reais(venda.total)}? O estoque volta e ela sai dos totais do relatório.`, 'Cancelar venda')) {
      venda.cancelada = true;
      venda.canceladaEm = new Date().toISOString();
      if (estado.config.controlarEstoque) estado.produtos = L.movimentarEstoque(estado.produtos, venda.itens, +1);
      salvar(); fecharModal(); renderizarTudo(); toast('Venda cancelada e estoque restaurado.');
    }
  };
}

/* ---------------- Produtos ---------------- */
/* Botão "Sincronizar fotos": põe a foto real do catálogo em quem estiver
   sem foto ou com foto genérica/quebrada, preservando a foto do dono
   (salvo ele marcar para trocar também as dele). Salva e sobe para o
   Supabase pelo salvar() de sempre, então aparece em todos os aparelhos. */
function abrirSincronizarFotos() {
  if (!pode('produtos')) { toast('Seu acesso (' + L.nomePapel(papelAtual()) + ') não edita produtos.'); return; }
  abrirModal('🔄 Sincronizar fotos dos produtos', `
    <p>Confere os <strong>${estado.produtos.length} produtos</strong> e põe a <strong>foto real da embalagem</strong> em quem estiver sem foto, com foto genérica antiga ou foto quebrada.</p>
    <p class="muted">Foto que você colocou pela câmera, galeria ou link <strong>fica como está</strong>, a não ser que você marque abaixo.</p>
    <label class="opcaoCheck"><input type="checkbox" id="syncFotosForcar">
      <span>Trocar também as fotos que eu coloquei</span></label>
    <div class="linha-flex" style="margin-top:14px">
      <button class="btn claro cresce" id="syncFotosVoltar">Voltar</button>
      <button class="btn primario cresce" id="syncFotosAgora">Atualizar fotos agora</button>
    </div>`);
  document.getElementById('syncFotosVoltar').onclick = fecharModal;
  document.getElementById('syncFotosAgora').onclick = async () => {
    const forcar = document.getElementById('syncFotosForcar').checked;
    if (forcar && !await confirmar('Trocar suas fotos?',
      'As fotos que você colocou pela câmera, galeria ou link serão trocadas pela foto do catálogo nos produtos que casarem. Continuar?',
      'Trocar as minhas fotos')) { abrirSincronizarFotos(); return; }
    executarSincronizarFotos(forcar);
  };
}

async function executarSincronizarFotos(forcarProprias) {
  const total = estado.produtos.length;
  abrirModal('🔄 Sincronizando fotos…', `
    <p class="muted" id="syncFotosTexto">Conferindo produto 0 de ${total}…</p>
    <div class="progressoFotos"><div id="syncFotosBarra" style="width:0%"></div></div>`);
  const agora = new Date().toISOString();
  const novos = [];
  const resumo = { total: 0, atualizados: 0, jaCertos: 0, preservadasProprias: 0, semFoto: [] };
  for (let i = 0; i < total; i += 8) {
    const parte = L.sincronizarFotosProdutos(estado.produtos.slice(i, i + 8), { forcarProprias, agora });
    novos.push(...parte.produtos);
    resumo.total += parte.resumo.total;
    resumo.atualizados += parte.resumo.atualizados;
    resumo.jaCertos += parte.resumo.jaCertos;
    resumo.preservadasProprias += parte.resumo.preservadasProprias;
    resumo.semFoto.push(...parte.resumo.semFoto);
    const feitos = Math.min(total, i + 8);
    const barra = document.getElementById('syncFotosBarra');
    const texto = document.getElementById('syncFotosTexto');
    if (barra) barra.style.width = (total ? Math.round(feitos / total * 100) : 100) + '%';
    if (texto) texto.textContent = `Conferindo produto ${feitos} de ${total}…`;
    await new Promise(r => setTimeout(r, 30));
  }
  estado.produtos = novos;
  salvar();
  renderProdutos();
  mostrarResumoSincronizarFotos(resumo);
}

function mostrarResumoSincronizarFotos(resumo) {
  abrirModal('✅ Fotos sincronizadas', `
    <div class="totalLinha"><span>🖼️ Fotos atualizadas</span><strong>${resumo.atualizados}</strong></div>
    <div class="totalLinha"><span>✔️ Já estavam certas</span><strong>${resumo.jaCertos}</strong></div>
    ${resumo.preservadasProprias ? `<div class="totalLinha"><span>📷 Suas fotos preservadas</span><strong>${resumo.preservadasProprias}</strong></div>` : ''}
    <div class="totalLinha"><span>⚠️ Sem foto encontrada</span><strong>${resumo.semFoto.length}</strong></div>
    ${resumo.semFoto.length ? `<p class="muted" style="margin-top:10px">Estes não casaram com o catálogo de fotos. Toque para colocar a foto manualmente:</p>
      ${resumo.semFoto.map(p => `<div class="totalLinha"><span>${esc(p.nome)}</span>
        <button class="btn claro" data-foto-manual="${esc(p.id)}">Colocar foto</button></div>`).join('')}` : ''}
    <p class="muted" style="margin-top:10px">As fotos sobem para o Supabase e aparecem no celular, no computador e para a equipe.</p>
    <button class="btn verdeBtn bloco" id="syncFotosFechar" style="margin-top:8px">Pronto</button>`);
  document.getElementById('syncFotosFechar').onclick = fecharModal;
  document.querySelectorAll('[data-foto-manual]').forEach(btn => btn.onclick = () => {
    const produto = estado.produtos.find(p => p.id === btn.dataset.fotoManual);
    if (produto) formularioProduto(produto);
  });
  toast(`✅ Fotos sincronizadas: ${resumo.atualizados} atualizada(s).`);
}

/* Contagem rapida: digita a quantidade real de cada produto e salva tudo
   de uma vez (estoque zerado aguardando a contagem do dono). So muda o
   campo estoque; preco, foto e o resto ficam como estao. */
function abrirContagemEstoque() {
  if (!exigir('produtos')) return;
  const lista = ordenarProdutos(estado.produtos.filter(p => p.ativo !== false));
  abrirModal('📋 Contar estoque', `
    <p class="muted">Digite a quantidade <strong>real</strong> que tem na loja. Campo vazio = não mexe. Destilados/vinhos: quantidade em <strong>garrafas</strong>.</p>
    ${lista.map(p => `<div class="vendaLinha">
      <div class="cresce"><strong>${esc(p.nome)}</strong><br><span class="muted">hoje: ${L.formatarEstoque(p)}${L.ehDestilado(p) ? ' (garrafas)' : ''}</span></div>
      <input class="contagemInput" data-contagem="${esc(p.id)}" inputmode="decimal" placeholder="${L.formatarNumero(p.estoque || 0)}" aria-label="Estoque real de ${esc(p.nome)}">
    </div>`).join('')}
    <button class="btn verdeBtn bloco" id="salvarContagem" style="margin-top:12px">✅ Salvar contagem</button>`);
  document.getElementById('salvarContagem').onclick = () => {
    let mudados = 0;
    document.querySelectorAll('[data-contagem]').forEach(inp => {
      const bruto = inp.value.trim().replace(',', '.');
      if (!bruto) return;
      const qtd = Number(bruto);
      if (!Number.isFinite(qtd) || qtd < 0) return;
      const produto = estado.produtos.find(p => p.id === inp.dataset.contagem);
      if (produto && produto.estoque !== qtd) { produto.estoque = qtd; mudados++; }
    });
    if (!mudados) { toast('Nenhuma quantidade digitada.'); return; }
    salvar(); fecharModal(); renderProdutos();
    toast('📋 Estoque contado: ' + mudados + ' produto(s) atualizado(s).');
  };
}

function renderProdutos() {
  const el = document.getElementById('tela-produtos');
  if (!pode('produtos')) { telaSemAcesso(el); return; }
  const lista = ordenarProdutos(filtrarProdutos(estado.produtos, buscaProdutos, categoriaProdutos));
  const baixos = estado.config.controlarEstoque
    ? estado.produtos.filter(p => p.ativo !== false && ((p.estoque || 0) <= 0 || L.estoqueBaixoProduto(p))) : [];
  const grupos = [];
  for (const p of lista) {
    const cat = p.categoria || 'Sem categoria';
    let grupo = grupos.find(g => g.categoria === cat);
    if (!grupo) { grupo = { categoria: cat, itens: [] }; grupos.push(grupo); }
    grupo.itens.push(p);
  }
  el.innerHTML = `
    <div class="cartao">
      <div class="linha-flex"><h2 class="cresce">📦 Produtos</h2>
        <button class="btn primario" id="novoProduto">➕ Novo produto</button></div>
      <div class="faixaResumo">
        <span class="resumoPill">${estado.produtos.filter(p => p.ativo !== false).length} produto(s) ativo(s)</span>
        ${baixos.length ? `<span class="resumoPill laranja">⚠️ ${baixos.length} com estoque baixo ou zerado</span>` : ''}
      </div>
      ${estado.config.controlarEstoque ? '<button class="btn verdeBtn bloco" id="contarEstoque" style="margin:4px 0 6px">📋 Contar estoque — tudo de uma vez</button>' : ''}
      <button class="btn primario bloco" id="sincronizarFotos" style="margin:4px 0 6px">🔄 Sincronizar fotos dos produtos</button>
      <p class="muted">Confere todos os produtos e põe a foto real da embalagem em quem estiver sem foto ou com foto errada. Foto que você colocou fica como está.</p>
      <p class="muted">Preços e estoque iniciais: ajuste do seu jeito, edite ou apague o que não vende.</p>
      <div class="ferramentasProdutos">
        <input class="busca" id="buscaProdutos" type="search" placeholder="🔎 Buscar produto, categoria ou código…" value="${esc(buscaProdutos)}">
        <div id="chipsProdutos">${htmlChipsCategorias(categoriaProdutos, 'produtos')}</div>
      </div>
      <div id="listaProdutos">
      ${grupos.length ? grupos.map(g => `
        <h3 class="grupoCategoria">${esc(g.categoria)} <span class="muted">(${g.itens.length})</span></h3>
        ${g.itens.map(p => `
        <div class="vendaLinha">
          ${htmlFotoProduto(p, 'fotoMini')}
          <div class="cresce"><strong>${esc(p.nome)}</strong> ${p.ativo === false ? '<span class="selo cancelada">inativo</span>' : ''}
            <br><span class="muted">${L.ehDestilado(p)
              ? `Dose ${reais(p.precoDose)} · Garrafa ${reais(p.precoGarrafa || p.precoUnidade)} · ${p.dosesPorGarrafa || 1} doses/garrafa`
              : `Un. ${reais(p.precoUnidade)}${p.precoCaixa ? ` · Caixa ${reais(p.precoCaixa)} (${p.unidadesPorCaixa} un)` : ''}`}</span>
            ${estado.config.controlarEstoque ? `<br><span class="${(p.estoque || 0) <= 0 ? 'vermelho' : estoqueBaixo(p) ? 'laranja' : 'muted'}">${(p.estoque || 0) <= 0 ? '⚠️ Sem estoque' : estoqueBaixo(p) ? '⚠️ Estoque baixo' : 'Estoque'}: ${L.formatarEstoque(p)}</span>` : ''}</div>
          ${estado.config.controlarEstoque ? `<div class="qtd qtdEstoque" title="Ajustar estoque">
            <button data-estoque-delta="-1" data-id="${p.id}" aria-label="Tirar 1 do estoque">−</button>
            <button data-estoque-delta="1" data-id="${p.id}" aria-label="Pôr 1 no estoque">+</button>
          </div>` : ''}
          <button class="btn claro" data-editar="${p.id}">Editar</button>
        </div>`).join('')}`).join('')
      : '<p class="muted">Nenhum produto encontrado. Toque em ➕ Novo produto para cadastrar.</p>'}
      </div>
    </div>`;
  const busca = document.getElementById('buscaProdutos');
  busca.oninput = () => { buscaProdutos = busca.value; renderProdutos(); const b = document.getElementById('buscaProdutos'); b.focus(); b.setSelectionRange(b.value.length, b.value.length); };
  document.getElementById('novoProduto').onclick = () => formularioProduto(null);
  document.getElementById('sincronizarFotos').onclick = abrirSincronizarFotos;
  const btnContar = document.getElementById('contarEstoque');
  if (btnContar) btnContar.onclick = abrirContagemEstoque;
  el.querySelectorAll('#chipsProdutos [data-chip]').forEach(btn =>
    btn.onclick = () => { categoriaProdutos = btn.dataset.categoria; renderProdutos(); });
  el.querySelectorAll('[data-editar]').forEach(btn => btn.onclick = () => {
    formularioProduto(estado.produtos.find(p => p.id === btn.dataset.editar));
  });
  el.querySelectorAll('[data-estoque-delta]').forEach(btn => btn.onclick = () => {
    const produto = estado.produtos.find(p => p.id === btn.dataset.id);
    if (!produto) return;
    produto.estoque = Math.round(((produto.estoque || 0) + Number(btn.dataset.estoqueDelta)) * 10000) / 10000;
    salvar(); renderProdutos();
  });
}

function campoValor(rotulo, id, centavos) {
  return `<div class="campo"><label>${rotulo}</label>
    <input id="${id}" inputmode="decimal" value="${centavos ? (centavos / 100).toFixed(2).replace('.', ',') : ''}" placeholder="0,00"></div>`;
}

function formularioProduto(produto) {
  const p = produto || { nome: '', categoria: '', precoUnidade: 0, precoCaixa: 0, precoDose: 0, precoGarrafa: 0, dosesPorGarrafa: 20, unidadesPorCaixa: 12, estoque: 0, codigoBarras: '', ativo: true, foto: '' };
  let fotoAtual = L.fotoValida(p.foto) ? p.foto : '';
  let fotoRemovida = !!p.fotoRemovida;
  abrirModal(produto ? 'Editar produto' : 'Novo produto', `
    <div class="campo"><label>Foto do produto</label>
      <div class="fotoFormLinha">
        <span id="prodFotoPreview">${htmlFotoProduto({ nome: p.nome || '?', foto: fotoAtual }, 'fotoForm')}</span>
        <div class="cresce">
          <input type="file" id="prodFotoArquivo" accept="image/*">
          <p class="muted" style="margin:6px 0">Tire uma foto ou escolha da galeria. Ela é reduzida automaticamente.</p>
          <button class="btn perigo" id="prodFotoRemover" ${fotoAtual ? '' : 'hidden'}>Remover foto</button>
        </div>
      </div>
      <input id="prodFotoUrl" placeholder="…ou cole o endereço (URL) de uma imagem" value="${fotoAtual && /^https?:\/\//i.test(fotoAtual) ? esc(fotoAtual) : ''}" style="margin-top:8px">
    </div>
    <div class="campo"><label>Nome *</label><input id="prodNome" value="${esc(p.nome)}" placeholder="Ex.: Cerveja lata 350ml"></div>
    <div class="campo"><label>Categoria</label><input id="prodCategoria" value="${esc(p.categoria || '')}" placeholder="Ex.: Cervejas ou Destilados e vinhos" list="categoriasProduto">
      <datalist id="categoriasProduto">${L.CATEGORIAS_ORDEM.map(c => `<option value="${esc(c)}">`).join('')}</datalist></div>
    <div class="grade2" id="camposUnidadeCaixa">
      ${campoValor('Preço da unidade (R$)', 'prodPrecoUnidade', p.precoUnidade)}
      ${campoValor('Preço da caixa (R$) — 0 se não vende caixa', 'prodPrecoCaixa', p.precoCaixa)}
      <div class="campo"><label>Unidades por caixa</label><input id="prodUnidadesCaixa" type="number" min="1" value="${p.unidadesPorCaixa || 1}"></div>
    </div>
    <div class="grade2" id="camposDoseGarrafa">
      ${campoValor('Preço da dose (R$)', 'prodPrecoDose', p.precoDose)}
      ${campoValor('Preço da garrafa (R$)', 'prodPrecoGarrafa', p.precoGarrafa || p.precoUnidade)}
      <div class="campo"><label>Doses por garrafa</label><input id="prodDosesGarrafa" type="number" min="1" step="1" value="${p.dosesPorGarrafa || 20}"></div>
    </div>
    <div class="campo"><label id="prodEstoqueRotulo">Estoque (unidades)</label>
      <input id="prodEstoque" type="number" step="any" value="${p.estoque || 0}">
      <p class="muted" id="prodEstoqueAjuda" style="margin:4px 0 0"></p></div>
    <div class="campo"><label>Código de barras (opcional)</label><input id="prodCodigo" value="${esc(p.codigoBarras || '')}"></div>
    <label class="check"><input type="checkbox" id="prodAtivo" ${p.ativo !== false ? 'checked' : ''}> Produto ativo (aparece no balcão e nas mesas)</label>
    <button class="btn verdeBtn bloco" id="salvarProduto">💾 Salvar produto</button>
    ${produto ? '<button class="btn perigo bloco" id="excluirProduto" style="margin-top:8px">🗑️ Excluir produto</button>' : ''}
  `);
  const atualizarCamposProduto = () => {
    const destilado = L.ehDestilado(document.getElementById('prodCategoria').value);
    document.getElementById('camposUnidadeCaixa').hidden = destilado;
    document.getElementById('camposDoseGarrafa').hidden = !destilado;
    document.getElementById('prodEstoqueRotulo').textContent = destilado ? 'Estoque (garrafas)' : 'Estoque (unidades)';
    document.getElementById('prodEstoqueAjuda').textContent = destilado
      ? 'Pode usar fração: 3,5 = 3 garrafas e meia. Vender dose baixa uma fração da garrafa.'
      : '';
  };
  document.getElementById('prodCategoria').oninput = atualizarCamposProduto;
  atualizarCamposProduto();
  const preview = () => {
    document.getElementById('prodFotoPreview').innerHTML =
      htmlFotoProduto({ nome: document.getElementById('prodNome').value || '?', foto: fotoAtual }, 'fotoForm');
    document.getElementById('prodFotoRemover').hidden = !fotoAtual;
  };
  document.getElementById('prodFotoArquivo').onchange = e => {
    const arquivo = e.target.files && e.target.files[0];
    if (!arquivo) return;
    const img = new Image();
    img.onload = () => {
      const max = 512;
      const escala = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * escala));
      canvas.height = Math.max(1, Math.round(img.height * escala));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      fotoAtual = canvas.toDataURL('image/jpeg', 0.82);
      fotoRemovida = false;
      document.getElementById('prodFotoUrl').value = '';
      URL.revokeObjectURL(img.src);
      preview();
      toast('🖼️ Foto pronta. Toque em Salvar produto.');
    };
    img.onerror = () => toast('Não consegui ler essa imagem.');
    img.src = URL.createObjectURL(arquivo);
  };
  document.getElementById('prodFotoUrl').oninput = e => {
    const url = e.target.value.trim();
    if (!url) { if (!fotoAtual.startsWith('data:')) { fotoAtual = ''; preview(); } return; }
    if (L.fotoValida(url) && /^https?:\/\//i.test(url)) { fotoAtual = url; fotoRemovida = false; preview(); }
  };
  document.getElementById('prodFotoRemover').onclick = () => {
    fotoAtual = ''; fotoRemovida = true;
    document.getElementById('prodFotoUrl').value = '';
    preview();
  };
  document.getElementById('salvarProduto').onclick = () => {
    const nome = document.getElementById('prodNome').value.trim();
    if (!nome) { toast('Informe o nome do produto.'); return; }
    const urlDigitada = document.getElementById('prodFotoUrl').value.trim();
    if (urlDigitada && !L.fotoValida(urlDigitada)) { toast('Esse endereço de imagem não parece válido. Use um link http(s) de foto ou envie da galeria.'); return; }
    const categoria = document.getElementById('prodCategoria').value.trim();
    const destilado = L.ehDestilado(categoria);
    const precoGarrafa = L.paraCentavos(document.getElementById('prodPrecoGarrafa').value);
    const dados = {
      nome,
      categoria,
      precoUnidade: destilado ? precoGarrafa : L.paraCentavos(document.getElementById('prodPrecoUnidade').value),
      precoCaixa: destilado ? 0 : L.paraCentavos(document.getElementById('prodPrecoCaixa').value),
      precoDose: destilado ? L.paraCentavos(document.getElementById('prodPrecoDose').value) : 0,
      precoGarrafa: destilado ? precoGarrafa : 0,
      dosesPorGarrafa: destilado ? Math.max(1, parseInt(document.getElementById('prodDosesGarrafa').value, 10) || 1) : 0,
      unidadesPorCaixa: Math.max(1, parseInt(document.getElementById('prodUnidadesCaixa').value, 10) || 1),
      estoque: Math.round((parseFloat(String(document.getElementById('prodEstoque').value).replace(',', '.')) || 0) * 10000) / 10000,
      codigoBarras: document.getElementById('prodCodigo').value.trim(),
      ativo: document.getElementById('prodAtivo').checked,
      exemplo: false,
      foto: fotoAtual,
      fotoRemovida: fotoAtual ? false : fotoRemovida,
    };
    if (produto) Object.assign(produto, dados);
    else estado.produtos.push({ id: uid(), ...dados });
    salvar(); fecharModal(); renderizarTudo(); toast('Produto salvo.');
  };
  const excluir = document.getElementById('excluirProduto');
  if (excluir) excluir.onclick = async () => {
    if (await confirmar('Excluir produto', `Excluir “${p.nome}” de vez?`, 'Excluir')) {
      estado.produtos = estado.produtos.filter(x => x.id !== p.id);
      salvar(); fecharModal(); renderizarTudo(); toast('Produto excluído.');
    }
  };
}

/* ---------------- Relatório de vendas por dia ---------------- */
let relatorioData = null; // 'AAAA-MM-DD' escolhido; null = hoje
function dataRelatorio() { return relatorioData || hojeISO(); }
function deslocarDia(dataISO, dias) {
  const [ano, mes, dia] = dataISO.split('-').map(Number);
  const d = new Date(ano, mes - 1, dia + dias);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function rotuloDia(dataISO) {
  if (dataISO === hojeISO()) return 'Hoje';
  if (dataISO === deslocarDia(hojeISO(), -1)) return 'Ontem';
  const [ano, mes, dia] = dataISO.split('-').map(Number);
  return new Date(ano, mes - 1, dia).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
}
function barraPercentual(valor, maior) {
  const pct = maior > 0 ? Math.max(2, Math.round(valor / maior * 100)) : 0;
  return `<div class="barraFundo"><div class="barraPreenchida" style="width:${pct}%"></div></div>`;
}

function htmlRelatorioImpressao(rel) {
  const c = estado.config;
  const linha = (esq, dir) => `<tr><td>${esq}</td><td class="dir">${dir}</td></tr>`;
  return `<div class="relatorioPrint">
    <div class="centro">
      ${c.logo ? `<img src="${c.logo}" alt="">` : ''}
      <div class="relPrintNome">${esc(c.nomeEmpresa)}</div>
      <div>Relatório de vendas — ${esc(rotuloDia(rel.data))} (${rel.data.split('-').reverse().join('/')})</div>
    </div>
    <hr>
    <table>
      ${linha('<strong>Total vendido</strong>', '<strong>' + reais(rel.total) + '</strong>')}
      ${linha('Número de vendas', rel.quantidade)}
      ${linha('Ticket médio', reais(rel.ticketMedio))}
      ${linha('Balcão', reais(rel.porOrigem.balcao.total) + ' (' + rel.porOrigem.balcao.quantidade + ')')}
      ${linha('Mesas', reais(rel.porOrigem.mesa.total) + ' (' + rel.porOrigem.mesa.quantidade + ')')}
      ${rel.canceladas.quantidade ? linha('Canceladas (fora do total)', rel.canceladas.quantidade + ' · ' + reais(rel.canceladas.total)) : ''}
    </table>
    <hr><strong>Formas de pagamento</strong>
    <table>${L.METODOS.map(m => linha(m.nome, reais(rel.porMetodo[m.id] || 0))).join('')}</table>
    ${rel.maisVendidos.length ? `<hr><strong>Mais vendidos</strong>
    <table>${rel.maisVendidos.slice(0, 15).map(p => linha(esc(p.nome) + ' · ' + esc(p.detalhe), reais(p.valor))).join('')}</table>` : ''}
    ${rel.vendas.length ? `<hr><strong>Vendas do dia</strong>
    <table>${rel.vendas.slice().reverse().map(v => linha(
      horaDe(v.fechadaEm) + ' · ' + L.rotuloOrigem(v) + (v.cliente ? ' · ' + esc(v.cliente) : ''),
      reais(v.total))).join('')}</table>` : ''}
  </div>`;
}

async function limparVendasComConfirmacao() {
  if (!exigir('limparVendas', 'Só o Administrador limpa as vendas.')) return;
  const total = estado.vendas.length;
  if (!total) { toast('🧹 Já está sem vendas no histórico.'); return; }
  const ok = await confirmar('Limpar todas as vendas',
    'Apagar as ' + total + ' venda(s) do histórico e zerar o relatório? O estoque baixado por elas volta. Produtos, mesas/comandas abertas e configurações ficam. Não dá para desfazer.',
    'Limpar vendas');
  if (!ok) return;
  const resultado = L.limparVendas(estado);
  estado = resultado.estado;
  snapshotSalvo = null;
  salvar();
  renderizarTudo();
  toast('🧹 ' + resultado.removidas + ' venda(s) apagada(s). Relatório zerado e estoque devolvido.');
}


/* ---- Caixa do dia: abertura, sangria, suprimento e conferência ---- */
function registroCaixa(data) {
  estado.caixaDias = estado.caixaDias || {};
  if (!estado.caixaDias[data]) {
    estado.caixaDias[data] = { abertura: 0, movimentos: [], contado: null, fechadoEm: null };
  }
  return estado.caixaDias[data];
}
function htmlCaixaDia(data) {
  const cx = L.resumoCaixaDia(estado.vendas, estado.caixaDias, data);
  const linha = (rotulo, valor, forte) =>
    `<div class="totalLinha ${forte ? 'final' : ''}"><span>${rotulo}</span><span>${reais(valor)}</span></div>`;
  return `<div class="cartao"><h3>💵 Caixa do dia (dinheiro)</h3>
    <p class="muted">Conferência do dinheiro em espécie: abertura + vendas em dinheiro + suprimentos − sangrias = o que tem que ter na gaveta.</p>
    ${linha('Abertura (fundo de caixa)', cx.abertura)}
    ${linha('Vendas em dinheiro', cx.dinheiroVendas)}
    ${linha('Suprimentos (entrou)', cx.suprimentos)}
    ${linha('Sangrias (saiu)', -cx.sangrias)}
    ${linha('Esperado na gaveta', cx.esperado, true)}
    ${cx.contado !== null ? linha('Contado no fechamento', cx.contado) +
      `<div class="totalLinha final"><span>Diferença</span>
        <span class="${cx.diferenca === 0 ? 'verde' : 'vermelho'}">${cx.diferenca === 0 ? 'bateu ✓' : (cx.diferenca > 0 ? 'sobrou ' : 'faltou ') + reais(Math.abs(cx.diferenca))}</span></div>
       <p class="muted">Caixa fechado${cx.fechadoEm ? ' às ' + horaDe(cx.fechadoEm) : ''}.</p>` : ''}
    ${cx.movimentos.length ? '<h4 style="color:#ffc400;margin:12px 0 4px">Movimentos</h4>' +
      cx.movimentos.map(m => `<div class="totalLinha"><span>${m.tipo === 'sangria' ? '⬆️ Sangria' : '⬇️ Suprimento'} ${horaDe(m.em)}${m.obs ? ' · ' + esc(m.obs) : ''}</span>
        <span>${m.tipo === 'sangria' ? '-' : '+'}${reais(m.valor)}</span></div>`).join('') : ''}
    <div class="linha-flex" style="margin-top:12px">
      <button class="btn claro cresce" id="caixaAbertura">💵 Abertura</button>
      <button class="btn claro cresce" id="caixaSangria">⬆️ Sangria</button>
      <button class="btn claro cresce" id="caixaSuprimento">⬇️ Suprimento</button>
      <button class="btn verdeBtn cresce" id="caixaFechar">🧮 Fechar e conferir</button>
    </div>
  </div>`;
}
function ligarCaixaDia(data) {
  if (!pode('caixaDia')) return;
  const pedirValor = (titulo, rotulo, aoConfirmar, valorInicial) => {
    abrirModal(titulo, `
      <div class="campo"><label>${rotulo} (R$)</label>
        <input id="caixaValor" inputmode="decimal" value="${valorInicial ? (valorInicial / 100).toFixed(2).replace('.', ',') : ''}" placeholder="0,00"></div>
      <div class="campo"><label>Observação (opcional)</label><input id="caixaObs" placeholder="Ex.: troco, depósito, pagamento do gelo"></div>
      <button class="btn verdeBtn bloco" id="caixaConfirmar">Confirmar</button>`);
    document.getElementById('caixaConfirmar').onclick = () => {
      const valor = L.paraCentavos(document.getElementById('caixaValor').value);
      const obs = document.getElementById('caixaObs').value.trim();
      aoConfirmar(valor, obs);
      fecharModal(); salvar(); renderCaixa();
    };
    setTimeout(() => document.getElementById('caixaValor').focus(), 50);
  };
  const btnAbertura = document.getElementById('caixaAbertura');
  if (btnAbertura) btnAbertura.onclick = () =>
    pedirValor('💵 Abertura do caixa', 'Fundo de caixa (troco inicial)',
      valor => { registroCaixa(data).abertura = valor; toast('💵 Abertura registrada: ' + reais(valor)); },
      registroCaixa(data).abertura);
  const btnSangria = document.getElementById('caixaSangria');
  if (btnSangria) btnSangria.onclick = () =>
    pedirValor('⬆️ Sangria', 'Valor que saiu da gaveta', (valor, obs) => {
      if (valor <= 0) { toast('Informe o valor da sangria.'); return; }
      registroCaixa(data).movimentos.push({ id: uid(), tipo: 'sangria', valor, obs, em: new Date().toISOString() });
      toast('⬆️ Sangria registrada: ' + reais(valor));
    });
  const btnSuprimento = document.getElementById('caixaSuprimento');
  if (btnSuprimento) btnSuprimento.onclick = () =>
    pedirValor('⬇️ Suprimento', 'Valor que entrou na gaveta', (valor, obs) => {
      if (valor <= 0) { toast('Informe o valor do suprimento.'); return; }
      registroCaixa(data).movimentos.push({ id: uid(), tipo: 'suprimento', valor, obs, em: new Date().toISOString() });
      toast('⬇️ Suprimento registrado: ' + reais(valor));
    });
  const btnFechar = document.getElementById('caixaFechar');
  if (btnFechar) btnFechar.onclick = () => {
    const cx = L.resumoCaixaDia(estado.vendas, estado.caixaDias, data);
    pedirValor('🧮 Fechar e conferir o caixa',
      'Quanto tem na gaveta agora? (esperado: ' + reais(cx.esperado) + ')',
      valor => {
        const registro = registroCaixa(data);
        registro.contado = valor;
        registro.fechadoEm = new Date().toISOString();
        const diferenca = valor - cx.esperado;
        toast(diferenca === 0 ? '✅ Caixa bateu certinho!'
          : diferenca > 0 ? 'Sobrou ' + reais(diferenca) + ' na gaveta.'
          : '⚠️ Faltou ' + reais(Math.abs(diferenca)) + ' na gaveta.');
      }, registroCaixa(data).contado);
  };
}

/* Histórico de contas limpas: só o Administrador vê, no Relatório. */
function htmlHistoricoLimpezas() {
  const logs = (estado.limpezasContas || []).slice(0, 30);
  if (!logs.length) return '';
  const quem = log => {
    const nome = (log.usuarioNome || '').trim();
    const email = (log.usuarioEmail || '').trim();
    const base = nome && email ? nome + ' (' + email + ')' : (nome || email || 'neste aparelho');
    return base + (log.papel ? ' · ' + L.nomePapel(log.papel) : '');
  };
  return `<div class="cartao"><h3>🧹 Contas limpas (log)</h3>
    <p class="muted">Quem limpou conta do balcão/mesa, quando e quanto era. Só você, Administrador, vê esta lista.</p>
    ${logs.map(log => `<div class="relLinha">
      <div class="linha-flex"><span class="cresce"><strong>${log.origem === 'mesa' ? '🍻 Mesa ' + log.numero : '🛎️ Balcão ' + log.numero}</strong>${log.cliente ? ' · ' + esc(log.cliente) : ''}
        <br><span class="muted">${esc(new Date(log.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))} · ${log.quantidadeItens || 0} item(ns) · limpou: ${esc(quem(log))}</span>
        ${log.itens && log.itens.length ? '<br><span class="muted">' + esc(log.itens.map(i => i.quantidade + '× ' + i.nome).join(', ')) + '</span>' : ''}</span>
      <strong>${reais(log.total || 0)}</strong></div>
    </div>`).join('')}
  </div>`;
}
function renderCaixa() {
  const el = document.getElementById('tela-caixa');
  if (!pode('relatorio')) { telaSemAcesso(el); return; }
  const data = dataRelatorio();
  const rel = L.relatorioDia(estado.vendas, data);
  const maiorMetodo = Math.max(0, ...L.METODOS.map(m => rel.porMetodo[m.id] || 0));
  const maiorProduto = Math.max(0, ...rel.maisVendidos.map(p => p.valor));
  const maiorHora = Math.max(0, ...rel.porHora.map(h => h.total));
  const comp = rel.diaAnterior;
  const compTexto = comp.total === 0 && rel.total === 0 ? 'Sem vendas hoje nem ontem.'
    : comp.percentual === null ? 'Ontem não teve venda para comparar.'
    : `${comp.diferenca >= 0 ? '▲' : '▼'} ${reais(Math.abs(comp.diferenca))} (${comp.percentual >= 0 ? '+' : ''}${String(comp.percentual).replace('.', ',')}%) contra o dia anterior (${reais(comp.total)})`;
  el.innerHTML = `
    <div class="cartao">
      <h2>📊 Relatório de vendas por dia</h2>
      <div class="relatorioNavegacao">
        <button class="btn claro" id="relDiaAnterior" aria-label="Dia anterior">‹</button>
        <button class="btn ${data === hojeISO() ? 'primario' : 'claro'} cresce" id="relHoje">Hoje</button>
        <button class="btn ${data === deslocarDia(hojeISO(), -1) ? 'primario' : 'claro'} cresce" id="relOntem">Ontem</button>
        <input type="date" id="relData" value="${data}" max="${hojeISO()}" aria-label="Escolher o dia">
        <button class="btn claro" id="relDiaSeguinte" aria-label="Dia seguinte" ${data >= hojeISO() ? 'disabled' : ''}>›</button>
      </div>
      <p class="muted" style="margin:8px 0 0">${esc(rotuloDia(data))} · ${data.split('-').reverse().join('/')}</p>
      <div class="kpis">
        <div class="kpi destaque"><small>Total vendido</small><strong>${reais(rel.total)}</strong></div>
        <div class="kpi"><small>Vendas</small><strong>${rel.quantidade}</strong></div>
        <div class="kpi"><small>Ticket médio</small><strong>${reais(rel.ticketMedio)}</strong></div>
      </div>
      <p class="${comp.diferenca >= 0 ? 'verde' : 'vermelho'}" style="font-weight:700;margin:4px 0 0">${esc(compTexto)}</p>
      ${rel.canceladas.quantidade ? `<p class="muted" style="margin:4px 0 0">${rel.canceladas.quantidade} venda(s) cancelada(s) fora dos totais (${reais(rel.canceladas.total)}).</p>` : ''}
      <div class="linha-flex" style="margin-top:12px">
        <button class="btn claro cresce" id="relExportarCsv">⬇️ Exportar CSV</button>
        <button class="btn claro cresce" id="relImprimir">🖨️ Imprimir relatório</button>
      </div>
      ${pode('limparVendas') ? '<button class="btn perigo bloco" id="relLimparVendas" style="margin-top:8px">🧹 Limpar vendas</button>' : ''}
    </div>

    <div class="duasColunas relatorioColunas">
      <div class="cartao">
        <h3>💳 Formas de pagamento</h3>
        ${L.METODOS.map(m => `
          <div class="relLinha">
            <div class="linha-flex"><span class="cresce">${m.id === 'pix' ? '💠' : m.id === 'dinheiro' ? '💵' : '💳'} ${m.nome}</span>
            <strong>${reais(rel.porMetodo[m.id] || 0)}</strong></div>
            ${barraPercentual(rel.porMetodo[m.id] || 0, maiorMetodo)}
          </div>`).join('')}
        <h3 style="margin-top:16px">🛎️ Balcão × 🍻 Mesas</h3>
        <div class="totalLinha"><span>Balcão · ${rel.porOrigem.balcao.quantidade} venda(s)</span><strong>${reais(rel.porOrigem.balcao.total)}</strong></div>
        ${barraPercentual(rel.porOrigem.balcao.total, Math.max(rel.porOrigem.balcao.total, rel.porOrigem.mesa.total))}
        <div class="totalLinha" style="margin-top:8px"><span>Mesas · ${rel.porOrigem.mesa.quantidade} venda(s)</span><strong>${reais(rel.porOrigem.mesa.total)}</strong></div>
        ${barraPercentual(rel.porOrigem.mesa.total, Math.max(rel.porOrigem.balcao.total, rel.porOrigem.mesa.total))}
        ${rel.porHora.length ? `<h3 style="margin-top:16px">🕐 Vendas por hora</h3>
        ${rel.porHora.map(h => `
          <div class="relLinha">
            <div class="linha-flex"><span class="cresce">${String(h.hora).padStart(2, '0')}h · ${h.quantidade} venda(s)</span>
            <strong>${reais(h.total)}</strong></div>
            ${barraPercentual(h.total, maiorHora)}
          </div>`).join('')}` : ''}
      </div>

      <div class="cartao">
        <h3>🏆 Mais vendidos do dia</h3>
        ${rel.maisVendidos.length ? rel.maisVendidos.slice(0, 10).map((p, i) => `
          <div class="relLinha">
            <div class="linha-flex"><span class="cresce"><strong>${i + 1}.</strong> ${esc(p.nome)}<br>
              <span class="muted">${esc(p.detalhe)}</span></span>
            <strong>${reais(p.valor)}</strong></div>
            ${barraPercentual(p.valor, maiorProduto)}
          </div>`).join('')
        : '<p class="muted">Nenhuma venda neste dia ainda.</p>'}
      </div>
    </div>

    <div class="cartao">
      <h3>🧾 Vendas de ${esc(rotuloDia(data).toLowerCase())}</h3>
      ${rel.vendas.length ? rel.vendas.map(v => `
        <button class="vendaBotao" data-detalhe-venda="${v.id}">
          <span class="cresce"><strong>${v.origem === 'avulsa' ? '🛍️' : v.origem === 'mesa' ? '🍻' : '🛎️'} ${L.rotuloOrigem(v)}</strong>${v.cliente ? ' · ' + esc(v.cliente) : ''}
            <br><span class="muted">${horaDe(v.fechadaEm)} · ${v.itens.reduce((soma, i) => soma + i.quantidade, 0)} item(ns) · ${esc(resumoPagamentos(v))}</span></span>
          <strong>${reais(v.total)}</strong>
          <span class="muted">›</span>
        </button>`).join('')
      : '<p class="muted">Nenhuma venda neste dia. Faça a primeira no Balcão ou numa Mesa.</p>'}
      ${rel.canceladas.quantidade ? `<h3 style="margin-top:16px">🚫 Canceladas neste dia (fora dos totais)</h3>` +
        estado.vendas.filter(v => v.cancelada && L.dataLocalISO(v.fechadaEm) === data).map(v => `
        <button class="vendaBotao canceladaLinha" data-detalhe-venda="${v.id}">
          <span class="cresce"><strong>${v.origem === 'avulsa' ? '🛍️' : v.origem === 'mesa' ? '🍻' : '🛎️'} ${L.rotuloOrigem(v)}</strong>${v.cliente ? ' · ' + esc(v.cliente) : ''}
            <br><span class="muted">vendida ${horaDe(v.fechadaEm)}${v.canceladaEm ? ' · cancelada ' + horaDe(v.canceladaEm) : ''}${v.vendidoPor ? ' · ' + esc(v.vendidoPor) : ''}</span></span>
          <strong>${reais(v.total)}</strong><span class="muted">›</span>
        </button>`).join('') : ''}
    </div>
    ${pode('caixaDia') ? htmlCaixaDia(data) : ''}
    ${papelAtual() === 'admin' ? htmlHistoricoLimpezas() : ''}`;

  const btnRelLimpar = document.getElementById('relLimparVendas');
  if (btnRelLimpar) btnRelLimpar.onclick = limparVendasComConfirmacao;
  document.getElementById('relHoje').onclick = () => { relatorioData = hojeISO(); renderCaixa(); };
  document.getElementById('relOntem').onclick = () => { relatorioData = deslocarDia(hojeISO(), -1); renderCaixa(); };
  document.getElementById('relDiaAnterior').onclick = () => { relatorioData = deslocarDia(data, -1); renderCaixa(); };
  const seguinte = document.getElementById('relDiaSeguinte');
  if (seguinte) seguinte.onclick = () => { relatorioData = deslocarDia(data, 1); renderCaixa(); };
  document.getElementById('relData').onchange = e => {
    if (e.target.value) { relatorioData = e.target.value; renderCaixa(); }
  };
  document.getElementById('relExportarCsv').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + L.csvRelatorioDia(rel)], { type: 'text/csv;charset=utf-8' }));
    a.download = 'relatorio-vendas-' + data + '.csv';
    a.click();
    URL.revokeObjectURL(a.href);
    toast('⬇️ Relatório do dia exportado em CSV.');
  };
  document.getElementById('relImprimir').onclick = () => {
    const area = document.getElementById('impressaoArea');
    area.innerHTML = htmlRelatorioImpressao(rel);
    area.hidden = false;
    document.body.classList.add('imprimindo-relatorio');
    const limpar = () => { document.body.classList.remove('imprimindo-relatorio'); area.hidden = true; };
    window.addEventListener('afterprint', limpar, { once: true });
    setTimeout(() => { window.print(); setTimeout(limpar, 600); }, 60);
  };
  el.querySelectorAll('[data-detalhe-venda]').forEach(btn => btn.onclick = () => {
    mostrarDetalheVenda(estado.vendas.find(v => v.id === btn.dataset.detalheVenda));
  });
  ligarCaixaDia(data);
}



/* ---------------- Usuários locais com senha (sem e-mail) ----------------
   O Administrador cadastra nome + senha básica + acesso em
   Configurações. Ao abrir o sistema aparece a tela de acesso: a pessoa
   toca no nome dela, digita a senha e entra com as permissões do
   acesso. O dono entra pelo botão de e-mail, como sempre. A senha só
   existe como sal + hash SHA-256 (WebCrypto, funciona offline). */
function gerarSal() {
  const bytes = new Uint8Array(16);
  if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
}
function hashSenhaReserva(sal, senha) {
  // Reserva para navegador sem WebCrypto: mistura repetida, nunca texto puro.
  const texto = sal + ':' + String(senha || '');
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let volta = 0; volta < 2000; volta++) {
    for (let i = 0; i < texto.length; i++) {
      h1 = Math.imul(h1 ^ texto.charCodeAt(i), 0x01000193) >>> 0;
      h2 = Math.imul(h2 + texto.charCodeAt(i) + volta, 0x85ebca6b) >>> 0;
    }
  }
  return 'reserva-' + h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}
async function hashSenhaLocal(sal, senha) {
  const texto = sal + ':' + String(senha || '');
  if (window.crypto && crypto.subtle && crypto.subtle.digest) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
    return 'sha256:' + [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  return hashSenhaReserva(sal, senha);
}
/* Confere a senha nos dois algoritmos: cadastro feito num aparelho sem
   WebCrypto (hash reserva) entra num aparelho com WebCrypto, e o
   contrário também. Devolve o hash que confere, ou '' se não conferir. */
async function conferirSenhaLocal(cadastro, senha) {
  if (!cadastro) return '';
  const guardado = String(cadastro.hash || '');
  const principal = await hashSenhaLocal(cadastro.sal, senha);
  if (principal === guardado) return principal;
  // Cadastro de 21/12 antes do prefixo: hash SHA-256 puro continua valendo.
  if (principal.replace(/^sha256:/, '') === guardado) return guardado;
  const reserva = hashSenhaReserva(cadastro.sal, senha);
  return reserva === guardado ? reserva : '';
}
function opcoesPapelLocal(selecionado) {
  return L.PAPEIS_LOCAIS.map(id => {
    const papel = L.PAPEIS.find(x => x.id === id);
    return `<option value="${id}" ${id === selecionado ? 'selected' : ''}>${esc(papel ? papel.nome : id)}</option>`;
  }).join('');
}
/* Salva alteração de usuário e confirma na nuvem na hora. Sem sessão
   do dono, avisa que ficou só neste aparelho e o que fazer — era esse
   silêncio que fazia a senha não conferir no outro aparelho. */
async function salvarUsuariosEConfirmar(mensagemOk) {
  salvar(false);
  renderizarTudo();
  if (!temSincronizacao()) {
    toast('⚠️ Salvo só neste aparelho. Entre com usuário e senha com internet para valer em todos os aparelhos.');
    return false;
  }
  if (!tokenSenha && acesso.modo === 'sem-empresa') {
    toast('⚠️ Salvo só neste aparelho por enquanto. Assim que a sincronização automática estiver liberada no banco, vale em todos os aparelhos.');
    return false;
  }
  pendenteSync = true; gravarSyncLocal();
  for (let tentativa = 0; tentativa < 40 && sincronizandoAgora; tentativa++) {
    await new Promise(r => setTimeout(r, 250));
  }
  await sincronizar('usuarios');
  renderizarTudo();
  if (usuariosSincronizados()) { toast(mensagemOk + ' Sincronizado no celular e no PC. ✅'); return true; }
  toast('⚠️ Salvo neste aparelho, mas ainda não confirmou na nuvem. Confira a internet; ele sincroniza sozinho.');
  return false;
}
function htmlUsuariosLocais() {
  if (sessaoLocal && sessaoLocal.papel !== 'admin') return ''; // só Administrador cadastra usuários
  if (!pode('usuarios')) return '';
  const lista = (estado.usuariosLocais || []).slice()
    .sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'));
  const temAdminLocal = lista.some(u => u.papel === 'admin' && u.ativo !== false);
  return `<div class="cartao destaqueEquipe"><h3>🔑 Usuários com senha (sem e-mail)</h3>
    ${temAdminLocal ? '' : '<p class="alertaEstoqueFaixa">⚠️ <strong>Falta o seu usuário Administrador com senha.</strong> Cadastre abaixo o seu nome, uma senha e acesso <strong>Administrador</strong> — é com ele que você entra, sem e-mail.</p>'}
    <p class="muted">Cadastre o <strong>nome</strong> da pessoa, uma <strong>senha básica</strong> e o
    <strong>acesso</strong>. Não manda e-mail nem fica atrelado a ninguém: a pessoa entra em
    qualquer aparelho só com <strong>usuário e senha</strong> e sincroniza sozinho. Você,
    Administrador, entra do mesmo jeito. Também dá para cadastrar
    <strong>Administrador</strong> com senha: ele vê e mexe em <strong>tudo</strong>, inclusive
    configurações e usuários — só cadastre quem você confia de verdade.</p>
    <div class="grade2">
      <div class="campo"><label>Nome do usuário</label><input id="localNome" placeholder="Ex.: Rosa" autocomplete="off"></div>
      <div class="campo"><label>Senha</label><input id="localSenha" type="password" placeholder="Senha básica" autocomplete="new-password"></div>
      <div class="campo"><label>Acesso</label><select id="localPapel">${opcoesPapelLocal('garcom')}</select></div>
    </div>
    <p class="muted" id="localPapelDescricao"></p>
    <button class="btn verdeBtn bloco" id="cadastrarLocal">➕ Cadastrar usuário com senha</button>
    ${lista.length && precisaEnviarUsuariosParaBanco() ? `<p class="muted" style="margin-top:10px;color:#ffb3b3">
      ⚠️ <strong>Usuários ainda não sincronizados:</strong> eles estão salvos neste aparelho, mas a nuvem
      ainda não confirmou.</p>
      <button class="btn verdeBtn bloco" id="enviarUsuariosBanco" style="margin-top:8px">📤 Enviar usuários para o banco</button>` : ''}
    ${lista.some(u => L.usuarioLocalPrecisaRedefinir(u)) ? `<p class="muted" style="margin-top:10px;color:#ffb3b3">
      ⚠️ Tem usuário com senha em formato antigo/incompatível (marcado abaixo). Toque em
      <strong>Redefinir senha</strong> nele uma vez e a pessoa entra normalmente.</p>` : ''}
    <p class="muted" id="localAviso" style="margin-top:8px">${lista.length
      ? '⚠️ Na próxima abertura o sistema pede usuário e senha. Teste a senha de cada um antes de sair (botão Trocar usuário).'
      : 'Ao cadastrar o primeiro usuário, a tela de acesso passa a aparecer toda vez que abrir o sistema.'}</p>
    ${lista.length ? `<h4 style="color:#ffc400;margin:16px 0 4px">Usuários cadastrados</h4>` +
      lista.map(u => `<div class="usuarioLinha ${u.ativo === false ? 'pendente' : ''}">
        <div class="cresce"><strong>👤 ${esc(u.nome)}</strong>
          <span class="selo ${u.ativo === false ? 'cancelada' : 'ativo'}">${u.ativo === false ? 'desativado' : 'ativo'}</span>
          ${L.usuarioLocalPrecisaRedefinir(u) ? '<span class="selo cancelada">senha precisa redefinir</span>' : ''}<br>
          <span class="muted">${esc(L.nomePapel(u.papel))} · senha guardada com segurança (não aparece)</span></div>
        <select data-local-papel="${u.id}" aria-label="Acesso de ${esc(u.nome)}">${opcoesPapelLocal(u.papel)}</select>
        <button class="btn claro" data-local-senha="${u.id}">${L.usuarioLocalPrecisaRedefinir(u) ? 'Redefinir senha' : 'Trocar senha'}</button>
        ${u.ativo === false
          ? `<button class="btn verdeBtn" data-local-ativar="${u.id}">Ativar</button>`
          : `<button class="btn perigo" data-local-desativar="${u.id}">Desativar</button>`}
        <button class="btn perigo" data-local-excluir="${u.id}">Excluir</button>
      </div>`).join('') : ''}
  </div>`;
}
function ligarUsuariosLocais() {
  const enviarUsuarios = document.getElementById('enviarUsuariosBanco');
  if (enviarUsuarios) enviarUsuarios.onclick = async () => {
    enviarUsuarios.disabled = true; enviarUsuarios.textContent = 'Enviando…';
    await enviarUsuariosParaBanco();
  };
  const papelSel = document.getElementById('localPapel');
  const papelDescricao = document.getElementById('localPapelDescricao');
  if (papelSel && papelDescricao) {
    const mostrar = () => {
      const papel = L.PAPEIS.find(x => x.id === papelSel.value);
      papelDescricao.textContent = papel ? papel.nome + ': ' + papel.descricao +
        (papel.id === 'admin' ? ' ⚠️ Administrador local vê e mexe em tudo, inclusive configurações e usuários.' : '') : '';
    };
    papelSel.onchange = mostrar; mostrar();
  }
  const cadastrar = document.getElementById('cadastrarLocal');
  if (cadastrar) cadastrar.onclick = async () => {
    const nome = document.getElementById('localNome').value;
    const senha = document.getElementById('localSenha').value;
    const papel = document.getElementById('localPapel').value;
    const erro = L.validarNovoUsuarioLocal({ nome, senha, papel }, estado.usuariosLocais);
    if (erro) { toast(erro); return; }
    if (papel === 'admin' && !(await confirmar('👑 Cadastrar Administrador?',
      nome.trim() + ' vai entrar com nome e senha e ter acesso TOTAL: vendas, relatório, produtos, configurações e usuários. Só continue se confiar totalmente nessa pessoa.',
      'Sim, cadastrar Administrador'))) return;
    cadastrar.disabled = true; cadastrar.textContent = 'Cadastrando…';
    const sal = gerarSal();
    const hash = await hashSenhaLocal(sal, senha);
    const primeiro = !(estado.usuariosLocais || []).length;
    estado.usuariosLocais = [...(estado.usuariosLocais || []),
      L.registroUsuarioLocal({ id: uid(), nome, papel, sal, hash })];
    await salvarUsuariosEConfirmar(primeiro
      ? '🔑 Usuário cadastrado! Na próxima abertura o sistema pede usuário e senha.'
      : '🔑 Usuário ' + nome.trim() + ' cadastrado como ' + L.nomePapel(papel) + '.');
  };
  const achar = id => (estado.usuariosLocais || []).find(u => u.id === id);
  document.querySelectorAll('[data-local-papel]').forEach(sel => sel.onchange = async () => {
    const u = achar(sel.dataset.localPapel);
    if (!u) return;
    const protecao = L.protecaoUsuarioLocal(estado.usuariosLocais, u.id, 'papel',
      sessaoLocal ? sessaoLocal.id : null, sel.value);
    if (protecao.erro) { toast(protecao.erro); renderizarTudo(); return; }
    if (sel.value === 'admin' && u.papel !== 'admin' && !(await confirmar('👑 Virar Administrador?',
      u.nome + ' vai ter acesso TOTAL: vendas, relatório, produtos, configurações e usuários.',
      'Sim, virar Administrador'))) { renderizarTudo(); return; }
    if (protecao.confirmacaoForte && !(await confirmar('⚠️ É o seu próprio usuário',
      'Você está tirando o seu próprio acesso de Administrador. Depois disso, só outro Administrador muda de volta. Continuar?',
      'Sim, continuar'))) { renderizarTudo(); return; }
    u.papel = sel.value;
    u.atualizadoEm = new Date().toISOString();
    await salvarUsuariosEConfirmar('Acesso de ' + u.nome + ' agora é ' + L.nomePapel(sel.value) + '.');
  });
  document.querySelectorAll('[data-local-senha]').forEach(btn => btn.onclick = () => {
    const u = achar(btn.dataset.localSenha);
    if (!u) return;
    abrirModal('🔑 Trocar senha de ' + u.nome, `
      <p class="muted">Digite a nova senha básica de <strong>${esc(u.nome)}</strong>. A antiga para de funcionar na hora.</p>
      <div class="campo"><label>Nova senha</label><input id="novaSenhaLocal" type="password" autocomplete="new-password"></div>
      <button class="btn verdeBtn bloco" id="salvarNovaSenhaLocal">Salvar nova senha</button>`);
    document.getElementById('salvarNovaSenhaLocal').onclick = async () => {
      const senha = document.getElementById('novaSenhaLocal').value;
      if (!senha || senha.length < 4) { toast('A senha precisa ter pelo menos 4 caracteres.'); return; }
      u.sal = gerarSal();
      u.hash = await hashSenhaLocal(u.sal, senha);
      u.atualizadoEm = new Date().toISOString();
      fecharModal();
      await salvarUsuariosEConfirmar('🔑 Senha de ' + u.nome + ' trocada. A antiga não funciona mais.');
    };
    setTimeout(() => { const c = document.getElementById('novaSenhaLocal'); if (c) c.focus(); }, 50);
  });
  document.querySelectorAll('[data-local-desativar]').forEach(btn => btn.onclick = async () => {
    const u = achar(btn.dataset.localDesativar);
    if (!u) return;
    const protecao = L.protecaoUsuarioLocal(estado.usuariosLocais, u.id, 'desativar',
      sessaoLocal ? sessaoLocal.id : null);
    if (protecao.erro) { toast(protecao.erro); return; }
    if (!(await confirmar('Desativar usuário',
      'Desativar ' + u.nome + '? A pessoa não consegue mais entrar com nome e senha. Dá para ativar depois.' +
      (protecao.confirmacaoForte ? '\n\n⚠️ É o seu próprio usuário: você sai do sistema na hora.' : ''),
      'Desativar'))) return;
    if (protecao.confirmacaoForte && !(await confirmar('⚠️ Tem certeza?',
      'Você vai desativar o seu próprio acesso e sair agora. Para voltar, só outro Administrador reativa.',
      'Sim, desativar e sair'))) return;
    u.ativo = false;
    u.atualizadoEm = new Date().toISOString();
    await salvarUsuariosEConfirmar('🔒 ' + u.nome + ' desativado.');
  });
  document.querySelectorAll('[data-local-ativar]').forEach(btn => btn.onclick = async () => {
    const u = achar(btn.dataset.localAtivar);
    if (!u) return;
    u.ativo = true;
    u.atualizadoEm = new Date().toISOString();
    await salvarUsuariosEConfirmar('✅ ' + u.nome + ' ativado.');
  });
  document.querySelectorAll('[data-local-excluir]').forEach(btn => btn.onclick = async () => {
    const u = achar(btn.dataset.localExcluir);
    if (!u) return;
    const protecao = L.protecaoUsuarioLocal(estado.usuariosLocais, u.id, 'excluir',
      sessaoLocal ? sessaoLocal.id : null);
    if (protecao.erro) { toast(protecao.erro); return; }
    if (!(await confirmar('Excluir usuário',
      'Excluir ' + u.nome + ' de vez? O cadastro some de todos os aparelhos. Vendas e logs antigos continuam.' +
      (protecao.confirmacaoForte ? '\n\n⚠️ É o seu próprio usuário: você sai do sistema na hora.' : ''),
      'Excluir'))) return;
    if (protecao.confirmacaoForte && !(await confirmar('⚠️ Tem certeza?',
      'Você vai excluir o seu próprio acesso e sair agora. Para voltar, só outro Administrador cadastra de novo.',
      'Sim, excluir e sair'))) return;
    estado.usuariosLocais = (estado.usuariosLocais || []).filter(x => x.id !== u.id);
    await salvarUsuariosEConfirmar('🗑️ ' + u.nome + ' excluído.');
  });
}

/* Tela de acesso ao abrir: nome + senha do usuário local, ou e-mail do
   Administrador. Não abre direto nas vendas quando há usuário local. */
let gateErro = '';
function htmlGateAcesso() {
  const ativos = (estado.usuariosLocais || []).filter(u => u.ativo !== false)
    .sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'));
  const c = estado.config;
  return `<div class="gateCaixa">
    <div class="gateLogoCaixa"><img class="gateLogo" src="${esc(c.logo || 'img/logo.svg')}" alt="Logo ${esc(c.nomeEmpresa || NOME_PADRAO)}"></div>
    <h1>${esc(c.nomeEmpresa || NOME_PADRAO)}</h1>
    <p class="gateSub">Distribuidora e Depósito de Bebidas<br>${ativos.length ? 'Toque no seu nome e digite sua senha para entrar.' : 'Digite seu usuário e sua senha para entrar. Funciona em qualquer aparelho.'}</p>
    <div class="gateNomes">
      ${ativos.map(u => `<button type="button" class="btn claro gateNome" data-gate-nome="${esc(u.nome)}">👤 ${esc(u.nome)}<small>${esc(L.nomePapel(u.papel))}</small></button>`).join('')}
    </div>
    <form id="gateForm" novalidate>
      <div class="campo"><label>Usuário</label><input id="gateUsuario" placeholder="Seu nome" autocomplete="username" autocapitalize="words" value="${esc(gateUsuarioPrefill)}"></div>
      <div class="campo"><label>Senha</label><input id="gateSenha" type="password" placeholder="Sua senha" autocomplete="current-password"></div>
      <p class="gateErro" id="gateErro" ${gateErro ? '' : 'hidden'}>${gateErro ? '⚠️ ' + esc(gateErro) : ''}</p>
      <button type="submit" class="btn verdeBtn bloco gateEntrarBtn" id="gateEntrar">Entrar</button>
    </form>
    ${ativos.length ? '' : '<button type="button" class="btn claro bloco" id="gatePrimeiraVez" style="margin-top:10px">Primeira vez neste sistema? Criar Administrador</button>'}
    <div class="gateRodape">
      <p class="muted" style="margin-top:8px;font-size:12px">Versão ${esc(window.BEBIDAS_VERSAO || '')}</p>
    </div>
  </div>`;
}
let gateAssinatura = '';
function mostrarErroGate(texto) {
  gateErro = texto || '';
  const el = document.getElementById('gateErro');
  if (el) { el.textContent = gateErro ? '⚠️ ' + gateErro : ''; el.hidden = !gateErro; }
}
function atualizarGate() {
  let gate = document.getElementById('gateAcesso');
  if (!precisaGate()) { if (gate) gate.hidden = true; gateAssinatura = ''; return; }
  /* Modal de e-mail aberto de antes da atualizacao nao sobrevive:
     com ninguem logado, ele fecha e fica so a tela de login. */
  document.getElementById('modalFundo').hidden = true;
  if (!gate) {
    gate = document.createElement('div');
    gate.id = 'gateAcesso';
    gate.setAttribute('role', 'dialog');
    gate.setAttribute('aria-modal', 'true');
    gate.setAttribute('aria-label', 'Tela de acesso');
    document.body.appendChild(gate);
  }
  /* NÃO redesenha a tela de login a cada renderização de fundo
     (sincronização, acesso, realtime): redesenhar apagava o usuário e
     a senha digitados e o toque no Entrar caía num botão trocado —
     "coloquei usuário e senha e não aconteceu nada". Só redesenha se
     a lista de usuários, a empresa ou o erro mudarem, e mesmo assim
     preservando o que já foi digitado. */
  const ativos = (estado.usuariosLocais || []).filter(u => u.ativo !== false)
    .map(u => u.id + ':' + u.nome + ':' + u.papel).join('|');
  const assinatura = ativos + '§' + (estado.config.nomeEmpresa || '') + '§' +
    (estado.config.logo || '') + '§' + gateErro + '§' + gateUsuarioPrefill;
  if (!gate.hidden && gateAssinatura === assinatura && document.getElementById('gateEntrar')) return;
  /* Senha nao sobrevive a logoff/reabertura da tela: um vendedor nao
     deixa a senha preenchida para o outro. So preserva o digitado em
     redesenho de fundo com a tela ja aberta. */
  const gateJaAberto = !gate.hidden && !!document.getElementById('gateEntrar');
  const digitado = {};
  for (const id of ['gateUsuario', 'gateSenha']) {
    const el = document.getElementById(id);
    if (el && gateJaAberto) digitado[id] = el.value;
  }
  const focado = document.activeElement && document.activeElement.id;
  gate.hidden = false;
  gate.innerHTML = htmlGateAcesso();
  gateAssinatura = assinatura;
  for (const [id, valor] of Object.entries(digitado)) {
    const el = document.getElementById(id);
    if (el && valor) el.value = valor;
  }
  if (gateUsuarioPrefill) {
    const campoUsuario = document.getElementById('gateUsuario');
    if (campoUsuario) campoUsuario.value = gateUsuarioPrefill;
  }
  if (focado && document.getElementById(focado)) document.getElementById(focado).focus();
  const primeiraVez = document.getElementById('gatePrimeiraVez');
  if (primeiraVez) primeiraVez.onclick = () => {
    gateArmado = false;
    gateErro = '';
    trocarAba('config');
    renderizarTudo();
    toast('Crie seu usuário Administrador com senha em Usuários com senha. Depois, todo mundo entra só com usuário e senha.');
  };
  gate.querySelectorAll('[data-gate-nome]').forEach(btn => btn.onclick = () => {
    document.getElementById('gateUsuario').value = btn.dataset.gateNome;
    mostrarErroGate('');
    document.getElementById('gateSenha').focus();
  });
  /* Entrar sempre responde: entra, ou mostra o erro na própria tela.
     Nada de exceção silenciosa deixando o toque sem efeito. */
  const entrar = async () => {
    const btn = document.getElementById('gateEntrar');
    if (btn && btn.disabled) return;
    try {
      const nome = document.getElementById('gateUsuario').value;
      const senha = document.getElementById('gateSenha').value;
      if (!nome.trim() || !senha) {
        mostrarErroGate('Informe usuário e senha.');
        document.getElementById(!nome.trim() ? 'gateUsuario' : 'gateSenha').focus();
        return;
      }
      if (btn) { btn.disabled = true; btn.textContent = 'Entrando…'; }
      /* Primeiro tenta entrar direto no banco com usuário e senha:
         funciona em aparelho novo, sem ativação, e já sincroniza.
         Sem internet ou com a migração ainda não rodada no banco,
         entra pelo cadastro deste aparelho, como antes. */
      let entrouPeloBanco = false;
      detalheLoginBanco = '';
      if (supabaseClient && navigator.onLine && loginSenhaDisponivel !== false) {
        try {
          const { data: bruto, error } = await supabaseClient.rpc('bebidas_login_usuario',
            { p_nome: nome.trim(), p_senha: senha });
          if (error) throw error;
          loginSenhaDisponivel = true;
          /* Aceita também o formato antigo da função no banco
             (erro em texto, token/empresa com outros nomes): o que
             importa é pegar o token e sincronizar, não o formato. */
          const data = bruto && typeof bruto === 'object' ? {
            ...bruto,
            token: bruto.token || bruto.sessao || bruto.access_token || '',
            empresaId: bruto.empresaId || bruto.empresa_id || null,
            empresaNome: bruto.empresaNome || bruto.empresa_nome || '',
            usuario: bruto.usuario ? {
              id: bruto.usuario.id,
              nome: bruto.usuario.nome || bruto.usuario.name || nome.trim(),
              papel: bruto.usuario.papel || bruto.usuario.role || 'garcom',
            } : null,
            motivo: bruto.motivo || (/bloquead/i.test(bruto.erro || '') ? 'bloqueado'
              : /desativad/i.test(bruto.erro || '') ? 'desativado'
              : bruto.ok ? '' : 'senha'),
          } : bruto;
          if (data && data.ok && data.token && data.usuario) {
            guardarTokenSenha(data.token, data.usuario.id, data.empresaId);
            sessaoLocal = { id: data.usuario.id, nome: data.usuario.nome, papel: data.usuario.papel };
            acesso = { modo: 'senha', papel: data.usuario.papel, status: 'ativo',
              empresaId: data.empresaId || null, empresaNome: data.empresaNome || '' };
            entrouPeloBanco = true;
          } else if (data && data.motivo === 'bloqueado') {
            mostrarErroGate('Muitas senhas erradas. Espere ' + (data.minutos || 5) +
              ' minuto(s) e tente de novo.');
            return;
          } else if (data && data.motivo === 'desativado') {
            mostrarErroGate('Seu usuário está desativado. Fale com o administrador.');
            return;
          }
          /* motivo 'senha': pode ser cadastro novo ainda só neste
             aparelho; o cadastro local abaixo decide. Guarda o motivo
             real do banco: se o cadastro local conferir e o banco não,
             é divergência (senha/papel mudados só neste aparelho) e o
             aviso tem que dizer isso, não mandar repetir logoff. */
          if (!entrouPeloBanco) {
            detalheLoginBanco = (data && (data.erro || data.motivo)) || 'resposta vazia do banco';
          }
        } catch (e) {
          if (erroMigracaoPendente(e)) loginSenhaDisponivel = false;
          detalheLoginBanco = (e && (e.message || e.code)) || String(e || 'erro de conexão');
          /* sem internet/banco fora: cai para o cadastro do aparelho */
        }
      }
      if (!entrouPeloBanco) {
        const cadastro = L.encontrarUsuarioLocal(estado.usuariosLocais, nome);
        const hash = await conferirSenhaLocal(cadastro, senha);
        const resultado = L.autenticarUsuarioLocal(estado.usuariosLocais, nome, hash);
        if (!resultado.ok) {
          mostrarErroGate(resultado.motivo === 'desativado'
            ? 'Seu usuário está desativado. Fale com o administrador.'
            : resultado.motivo === 'nao-encontrado'
            ? (loginSenhaDisponivel === false
              ? 'Usuário não encontrado neste aparelho. Confira o nome; em aparelho novo, o Administrador precisa liberar a sincronização automática uma vez no banco (Configurações).'
              : 'Usuário ou senha não conferem. Confira e tente de novo.')
            : resultado.motivo === 'redefinir'
            ? 'A senha deste usuário precisa ser redefinida pelo administrador em Configurações (Redefinir senha).'
            : 'Usuário ou senha não conferem. Confira e tente de novo.');
          const campoSenha = document.getElementById('gateSenha');
          if (campoSenha) { campoSenha.select(); campoSenha.focus(); }
          return;
        }
        sessaoLocal = { id: resultado.usuario.id, nome: resultado.usuario.nome, papel: resultado.usuario.papel };
        if (tokenSenha && tokenSenha.usuarioId !== sessaoLocal.id) guardarTokenSenha(null);
        /* Entrou pelo cadastro do aparelho, sem token do banco: mesas e
           balcão NÃO sincronizam. Avisa na hora, nunca em silêncio. */
        if (!tokenSenha && !usuario) {
          ultimoErroSync = sessaoLocal.nome + ' entrou só neste aparelho, sem sessão ' +
            'de sincronização' +
            (detalheLoginBanco ? ' (banco recusou o login: ' + detalheLoginBanco + ')' : '') +
            '. Repetir logoff não resolve: o Administrador precisa entrar com o ' +
            'usuário dele, redefinir a senha de ' + sessaoLocal.nome +
            ' em Configurações → Usuários com senha e esperar sincronizar; ' +
            'depois ' + sessaoLocal.nome + ' entra com a senha nova.';
          setTimeout(() => toast('⚠️ ' + ultimoErroSync), 600);
        }
      }
      mostrarErroGate('');
      gateUsuarioPrefill = '';
      donoLiberado = false;
      aplicarAcessoNasAbas();
      trocarAba(L.abasDoPapel(papelAtual())[0] || 'config');
      renderizarTudo();
      toast('👋 Olá, ' + sessaoLocal.nome + '! Acesso: ' + L.nomePapel(sessaoLocal.papel) + '.');
      if (temSincronizacao()) sincronizar('login');
      /* Administrador entrou pelo cadastro local e os usuários ainda
         não estão no banco: sobe agora com a senha que ele acabou de
         digitar, sem pedir de novo nem mandar procurar botão. */
      if (!entrouPeloBanco && sessaoLocal.papel === 'admin' &&
          precisaEnviarUsuariosParaBanco()) {
        envioAutomaticoUsuariosEm = Date.now();
        setTimeout(() => enviarUsuariosParaBanco(senha), 400);
      }
    } catch (e) {
      mostrarErroGate('Não consegui entrar agora: ' + ((e && e.message) || e) +
        ' Toque em Entrar de novo; se continuar, me mostre esta mensagem.');
    } finally {
      const b = document.getElementById('gateEntrar');
      if (b) { b.disabled = false; b.textContent = 'Entrar'; }
    }
  };
  document.getElementById('gateForm').addEventListener('submit', e => {
    e.preventDefault();
    entrar();
  });
}
/* Logoff de verdade, sem fechar conta aberta: um vendedor não continua
   com o acesso do outro. Usuário local volta para a tela de usuário e
   senha; quem entrou por e-mail encerra a sessão no aparelho e precisa
   de e-mail e senha para voltar. Contas abertas, dados locais e
   sincronizados ficam salvos para o próximo continuar o atendimento. */
async function fazerLogoff() {
  const plano = L.planoLogoff({
    sessaoLocal, logadoEmail: !!usuario, usuariosLocais: estado.usuariosLocais,
  });
  const quem = sessaoLocal ? sessaoLocal.nome
    : usuario ? (usuario.email || 'Administrador') : '';
  if (plano.tipo === 'sem-sessao' && !plano.voltaTelaAcesso) {
    toast('Você já está fora da conta (modo local). Dados salvos no aparelho.');
    return;
  }
  const destino = plano.voltaTelaAcesso
    ? 'O sistema volta para a tela de usuário e senha. Quem entrar sincroniza sozinho neste aparelho.'
    : 'O sistema fica em modo local neste aparelho.';
  const ok = await confirmar('🚪 Fazer logoff?',
    (quem ? 'Sair da conta de ' + quem + '?\n' : 'Sair?\n') + destino +
    '\n\nContas abertas do balcão e das mesas continuam salvas. ' +
    'Ninguém entra no seu acesso sem a sua senha.',
    'Sim, sair');
  if (!ok) return;
  if (tokenSenha && supabaseClient) {
    try { await supabaseClient.rpc('bebidas_sair_usuario', { p_token: tokenSenha.token }); } catch (e) {}
  }
  guardarTokenSenha(null);
  sessaoLocal = null;
  donoLiberado = false;
  gateErro = '';
  if (plano.encerraEmail && supabaseClient) {
    try { await supabaseClient.auth.signOut(); } catch (e) {}
    usuario = null;
    acesso = { modo: 'local', papel: 'admin', status: 'ativo', empresaId: null, empresaNome: '' };
    usuariosEmpresa = null;
  }
  gateArmado = true;
  fecharModal();
  aplicarAcessoNasAbas();
  renderizarTudo();
  toast('🚪 Logoff feito. Até logo' + (quem ? ', ' + quem : '') + '!');
}
/* Trocar a própria senha: usuário local confere a atual pelo hash e
   salva só sal+hash novo (sincroniza). Dono por e-mail reautentica com
   a senha atual e atualiza a senha da conta sem encerrar a sessão. */
function abrirTrocarMinhaSenha() {
  const quem = sessaoLocal ? sessaoLocal.nome : (usuario ? (usuario.email || '') : '');
  if (!quem) { toast('Entre na sua conta primeiro para trocar a senha.'); return; }
  abrirModal('🔑 Trocar senha', `
    <p class="muted">Trocar a senha de <strong>${esc(quem)}</strong>. Informe a senha atual e a nova senha duas vezes.</p>
    <div class="campo"><label>Senha atual</label><input id="senhaAtualTroca" type="password" autocomplete="current-password"></div>
    <div class="campo"><label>Nova senha</label><input id="novaSenhaTroca" type="password" autocomplete="new-password"></div>
    <div class="campo"><label>Confirmar nova senha</label><input id="confirmaSenhaTroca" type="password" autocomplete="new-password"></div>
    <button class="btn verdeBtn bloco" id="salvarTrocaSenha">Salvar nova senha</button>`);
  document.getElementById('salvarTrocaSenha').onclick = async (ev) => {
    const senhaAtual = document.getElementById('senhaAtualTroca').value;
    const novaSenha = document.getElementById('novaSenhaTroca').value;
    const confirmacao = document.getElementById('confirmaSenhaTroca').value;
    const erro = L.validarTrocaSenha({ senhaAtual, novaSenha, confirmacao });
    if (erro) { toast(erro); return; }
    ev.target.disabled = true; ev.target.textContent = 'Trocando…';
    try {
      if (sessaoLocal) {
        const cadastro = (estado.usuariosLocais || []).find(u => u.id === sessaoLocal.id);
        if (!cadastro) throw new Error('Cadastro não encontrado. Faça logoff e entre de novo.');
        const hashAtual = await conferirSenhaLocal(cadastro, senhaAtual);
        const confere = L.autenticarUsuarioLocal(estado.usuariosLocais, cadastro.nome, hashAtual);
        if (!confere.ok) { toast('Senha atual não confere. Nada foi trocado.'); return; }
        const novoSal = gerarSal();
        const novoHash = await hashSenhaLocal(novoSal, novaSenha);
        if (tokenSenha && supabaseClient && navigator.onLine) {
          const { data, error } = await supabaseClient.rpc('bebidas_trocar_minha_senha',
            { p_token: tokenSenha.token, p_senha_atual: senhaAtual, p_sal: novoSal, p_hash: novoHash });
          if (error && !erroMigracaoPendente(error)) throw new Error(error.message || 'Não consegui trocar a senha.');
          if (data && !data.ok) { toast('Senha atual não confere. Nada foi trocado.'); return; }
        }
        cadastro.sal = novoSal;
        cadastro.hash = novoHash;
        cadastro.atualizadoEm = new Date().toISOString();
        fecharModal();
        await salvarUsuariosEConfirmar('🔑 Senha trocada! Na próxima entrada use a nova senha.');
        return;
      }
      if (!supabaseClient || !usuario) throw new Error('Sem conexão com a conta. Verifique a internet e tente de novo.');
      const reauth = await supabaseClient.auth.signInWithPassword({
        email: usuario.email, password: senhaAtual,
      });
      if (reauth.error) { toast('Senha atual não confere. Nada foi trocado.'); return; }
      const atualizado = await supabaseClient.auth.updateUser({ password: novaSenha });
      if (atualizado.error) throw new Error(atualizado.error.message || 'Não consegui trocar a senha da conta.');
      fecharModal(); renderizarTudo();
      toast('🔑 Senha da conta trocada! Você continua conectado neste aparelho.');
    } catch (e) {
      toast('⚠️ ' + (e && e.message ? e.message : 'Não consegui trocar a senha.'));
    } finally {
      const btn = document.getElementById('salvarTrocaSenha');
      if (btn) { btn.disabled = false; btn.textContent = 'Salvar nova senha'; }
    }
  };
  setTimeout(() => { const c = document.getElementById('senhaAtualTroca'); if (c) c.focus(); }, 50);
}
/* Compatibilidade: trocar de usuário é o mesmo logoff. */
function trocarUsuario() { return fazerLogoff(); }
/* Se o cadastro mudar pela sincronização (desativado/excluído/papel
   trocado), a sessão local acompanha na hora. */
function validarSessaoLocal() {
  if (!sessaoLocal) return;
  const atual = (estado.usuariosLocais || []).find(u => u.id === sessaoLocal.id);
  if (!atual && tokenSenha && tokenSenha.usuarioId === sessaoLocal.id) return;
  if (!atual || atual.ativo === false) {
    sessaoLocal = null;
    gateArmado = true;
    gateErro = 'Seu usuário foi desativado pelo administrador.';
    aplicarAcessoNasAbas();
    return;
  }
  if (atual.papel !== sessaoLocal.papel || atual.nome !== sessaoLocal.nome) {
    sessaoLocal = { id: atual.id, nome: atual.nome, papel: atual.papel };
    aplicarAcessoNasAbas();
  }
}

/* ---------------- Usuários e acessos (Configurações) ---------------- */
function opcoesPapel(selecionado) {
  return L.PAPEIS.map(p =>
    `<option value="${p.id}" ${p.id === selecionado ? 'selected' : ''}>${esc(p.nome)}</option>`).join('');
}
function htmlPapeisExplicacao() {
  return '<ul class="listaPapeis">' + L.PAPEIS.map(p =>
    `<li><strong>${esc(p.nome)}:</strong> ${esc(p.descricao)}</li>`).join('') + '</ul>';
}
function htmlUsuarios() {
  if (sessaoLocal) {
    return `<div class="cartao"><h3>👥 Meu acesso</h3>
      <p>Você entrou como <strong>${esc(sessaoLocal.nome)}</strong> · ${esc(L.nomePapel(sessaoLocal.papel))}.</p>
      <p class="muted">${esc((L.PAPEIS.find(p => p.id === sessaoLocal.papel) || {}).descricao || '')}</p>
      <p class="muted">Em qualquer aparelho, a entrada é só <strong>usuário e senha</strong> e a
      sincronização é automática: produtos, vendas e contas aparecem em todos.</p>
      <button class="btn claro bloco" id="trocarMinhaSenha" style="margin-bottom:8px">🔑 Trocar senha</button>
      <button class="btn perigo bloco" id="trocarUsuarioConfig">🚪 Logoff / Sair</button></div>`;
  }
  return `<div class="cartao"><h3>👥 Usuários e acessos</h3>
    <p class="muted">Cadastre cada pessoa com <strong>nome, senha e acesso</strong> na seção
    <strong>🔑 Usuários com senha</strong> acima. Depois, todo mundo entra em qualquer aparelho
    só com usuário e senha, sem e-mail e sem ativar nada no aparelho.</p>
    ${htmlPapeisExplicacao()}</div>`;
}

function ligarUsuarios() {
  const copiarMigracao = document.getElementById('copiarMigracaoSenha');
  if (copiarMigracao) copiarMigracao.onclick = async () => {
    try {
      await navigator.clipboard.writeText(SQL_MIGRACAO_SENHA);
      toast('📋 Código copiado. Cole no SQL Editor do projeto distribuidora-bebidas e toque em Run.');
    } catch (e) { toast('Não consegui copiar. Selecione o código na tela e copie.'); }
  };
  const verificarMigracao = document.getElementById('verificarMigracaoSenha');
  if (verificarMigracao) verificarMigracao.onclick = async () => {
    verificarMigracao.disabled = true; verificarMigracao.textContent = 'Verificando…';
    await enviarUsuariosParaBanco();
  };
}

/* ---------------- Configurações ---------------- */
function renderConfig() {
  const el = document.getElementById('tela-config');
  // Caixa não vê Configurações (24/12): nem pela aba, nem por atalho.
  if (papelAtual() === 'caixa') { telaSemAcesso(el); return; }
  const c = estado.config;
  el.innerHTML = `
    <div class="cartao"><h2>⚙️ Empresa</h2>
      <div class="campo"><label>Nome da empresa</label><input id="cfgNome" value="${esc(c.nomeEmpresa)}"></div>
      <div class="campo"><label>Logo da empresa</label>
        ${c.logo ? `<img src="${c.logo}" alt="Logo atual" style="max-height:130px;max-width:260px;object-fit:contain;background:#111;border:1px solid #4a4a4a;border-radius:10px;padding:6px">` : '<span class="muted">Sem logo ainda.</span>'}
        <input type="file" id="cfgLogo" accept="image/*" style="margin-top:8px">
        ${c.logo ? '<button class="btn perigo" id="removerLogo" style="margin-top:8px">Remover logo</button>' : ''}
      </div>
      <h3 style="margin-top:16px">📞 Contato e Pix</h3>
      <div class="grade2">
        <div class="campo"><label>Telefone / WhatsApp</label><input id="cfgTelefone" value="${esc(c.telefone)}" placeholder="(71) 99999-9999"></div>
        <div class="campo"><label>Endereço (opcional)</label><input id="cfgEndereco" value="${esc(c.endereco)}"></div>
        <div class="campo"><label>Chave Pix (QR no fechamento e no cupom)</label><input id="cfgPix" value="${esc(c.chavePix)}" placeholder="CPF, CNPJ, telefone ou e-mail"></div>
        <div class="campo"><label>Cidade (Pix)</label><input id="cfgCidade" value="${esc(c.cidadePix)}"></div>
      </div>
      <h3 style="margin-top:6px">🍻 Operação</h3>
      <div class="grade2">
        <div class="campo"><label>Quantidade de mesas</label><input id="cfgMesas" type="number" min="1" max="30" value="${c.quantidadeMesas}"></div>
        <div class="campo"><label>Espaços no balcão (comandas)</label><input id="cfgBalcoes" type="number" min="1" max="12" value="${c.quantidadeBalcoes || 4}"></div>
        <div class="campo"><label>Taxa de serviço nas mesas (%)</label><input id="cfgTaxa" type="number" min="0" step="0.5" value="${c.taxaServicoPercentual}"></div>
      </div>
      <label class="check"><input type="checkbox" id="cfgEstoque" ${c.controlarEstoque ? 'checked' : ''}> Controlar estoque (baixa automática na venda)</label>
      ${pode('config')
        ? '<button class="btn verdeBtn bloco" id="salvarConfig">💾 Salvar configurações</button>'
        : '<p class="muted">🔒 Só o Administrador altera as configurações da empresa.</p>'}
    </div>

    ${(!sessaoLocal || sessaoLocal.papel === 'admin') ? `<div class="cartao"><h3>☁️ Sincronização automática</h3>
      <p class="muted">Todo mundo entra só com <strong>usuário e senha</strong>, em qualquer aparelho,
      e produtos, vendas, mesas, comandas e usuários sincronizam <strong>sozinhos</strong>.
      Não tem ativação por aparelho nem botão de sincronizar.</p>
      ${tokenSenha
        ? `<p>✅ Sincronização automática funcionando neste aparelho.</p>
           <p class="muted">${syncStatus === 'sincronizado' && !pendenteSync
             ? '✅ Sincronizado' + (ultimaSyncEm ? ' às ' + horaDe(ultimaSyncEm) : '') + '.'
             : !navigator.onLine ? '📴 Sem internet: salvo neste aparelho, sincroniza quando voltar.'
             : '☁️ Salvando…'}</p>`
        : loginSenhaDisponivel === false || precisaEnviarUsuariosParaBanco()
        ? `<p class="alertaEstoqueFaixa">⚠️ <strong>${loginSenhaDisponivel === false
             ? 'Falta 1 passo único no banco'
             : 'Enviar os usuários deste aparelho para o banco'}</strong> para a
           sincronização automática valer em aparelho novo. Toque em <strong>verificar</strong>:
           os usuários cadastrados aqui sobem para o banco, sem apagar ninguém. Se ele pedir o
           código, copie, rode uma vez no Supabase e volte em verificar. Enquanto isso, o sistema
           continua funcionando como estava neste aparelho, sem perder nada.</p>
           <ol class="passosEquipe">
             <li>Toque em <strong>Copiar código</strong> abaixo.</li>
             <li>Abra o Supabase, projeto <strong>distribuidora-bebidas</strong> (o separado do CRM).</li>
             <li>Menu <strong>SQL Editor → New query</strong>, cole o código e toque em <strong>Run</strong>.</li>
             <li>Volte aqui e toque em <strong>Já rodei, verificar</strong> (isso também envia os usuários deste aparelho). Depois é só entrar com
             usuário e senha em qualquer aparelho.</li>
           </ol>
           <div class="linha-flex">
             <button class="btn primario cresce" id="copiarMigracaoSenha">📋 Copiar código</button>
             <button class="btn verdeBtn cresce" id="verificarMigracaoSenha">✅ Já rodei, verificar</button>
           </div>
           <textarea class="sql" id="sqlMigracaoTexto" readonly style="margin-top:10px">${esc(SQL_MIGRACAO_SENHA)}</textarea>`
        : `<p class="muted">Ao entrar com usuário e senha, este aparelho sincroniza sozinho.
           Sem internet, salva no aparelho e sobe quando a internet voltar.</p>`}
    </div>` : ''}

    ${htmlUsuariosLocais()}

    ${htmlUsuarios()}

    <div class="cartao"><h3>📱 Aplicativo e atualizações</h3>
      <p class="muted">Versão do sistema: <strong>${esc(VERSAO_SISTEMA)}</strong>. O sistema fica guardado no cache do aparelho, abre rápido e até sem internet, quando houver atualização publicada, aparece um aviso em tela cheia e o sistema só libera depois de tocar em Atualizar — sem apagar vendas, mesas nem comandas.</p>
      <p class="muted" id="statusApp">${esc(textoStatusApp())}</p>
      <div class="linha-flex">
        <button class="btn claro cresce" id="verificarAtualizacao">🔄 Verificar atualização agora</button>
        ${eventoInstalarApp && !appInstalado() ? '<button class="btn primario cresce" id="instalarApp">📲 Instalar o app</button>' : ''}
      </div>
      <p class="muted" style="margin-top:10px">Para deixar na tela inicial: no <strong>iPhone</strong>, Compartilhar → “Adicionar à Tela de Início”; no <strong>Android</strong>, menu ⋮ → “Instalar app”.</p>
    </div>

    ${pode('backup') ? `<div class="cartao"><h3>💾 Backup de segurança</h3>
      <p class="muted">Baixe uma cópia de tudo (produtos, mesas, comandas do balcão, vendas e configurações) ou restaure de um arquivo de backup. Antes de aplicar dados vindos da nuvem, o sistema guarda sozinho a versão anterior neste aparelho.</p>
      <div class="linha-flex">
        <button class="btn claro cresce" id="baixarBackup">⬇️ Baixar backup</button>
        <label class="btn claro cresce" style="text-align:center">⬆️ Restaurar backup
          <input type="file" id="restaurarBackup" accept="application/json,.json" hidden>
        </label>
      </div>
      ${pode('limparVendas') ? '<button class="btn perigo bloco" id="cfgLimparVendas" style="margin-top:8px">🧹 Limpar vendas (zerar histórico e relatório)</button>' : ''}
    </div>` : ''}

`;

  const btnSalvarConfig = document.getElementById('salvarConfig');
  if (btnSalvarConfig) btnSalvarConfig.onclick = () => {
    if (!exigir('config')) return;
    c.nomeEmpresa = document.getElementById('cfgNome').value.trim() || 'Distribuidora de Bebidas';
    c.telefone = document.getElementById('cfgTelefone').value.trim();
    c.endereco = document.getElementById('cfgEndereco').value.trim();
    c.chavePix = document.getElementById('cfgPix').value.trim();
    c.cidadePix = document.getElementById('cfgCidade').value.trim() || 'Lauro de Freitas';
    c.quantidadeMesas = Math.max(1, Math.min(30, parseInt(document.getElementById('cfgMesas').value, 10) || 4));
    c.quantidadeBalcoes = Math.max(1, Math.min(12, parseInt(document.getElementById('cfgBalcoes').value, 10) || 4));
    c.taxaServicoPercentual = Math.max(0, parseFloat(document.getElementById('cfgTaxa').value) || 0);
    c.controlarEstoque = document.getElementById('cfgEstoque').checked;
    salvar(); renderizarTudo(); toast('⚙️ Configurações salvas.');
  };
  const inputLogo = document.getElementById('cfgLogo');
  if (!pode('config')) {
    el.querySelectorAll('#cfgNome,#cfgTelefone,#cfgEndereco,#cfgPix,#cfgCidade,#cfgMesas,#cfgBalcoes,#cfgTaxa,#cfgEstoque,#cfgLogo')
      .forEach(campo => { campo.disabled = true; });
  }
  inputLogo.onchange = () => {
    if (!exigir('config')) return;
    const arquivo = inputLogo.files && inputLogo.files[0];
    if (!arquivo) return;
    const img = new Image();
    img.onload = () => {
      const max = 512;
      const escala = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * escala);
      canvas.height = Math.round(img.height * escala);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      c.logo = canvas.toDataURL('image/png');
      URL.revokeObjectURL(img.src);
      salvar(); renderizarTudo(); toast('🖼️ Logo salva.');
    };
    img.onerror = () => toast('Não consegui ler essa imagem.');
    img.src = URL.createObjectURL(arquivo);
  };
  const removerLogo = document.getElementById('removerLogo');
  if (removerLogo) removerLogo.onclick = () => { if (!exigir('config')) return; c.logo = ''; salvar(); renderizarTudo(); };

  const btnCfgLimpar = document.getElementById('cfgLimparVendas');
  if (btnCfgLimpar) btnCfgLimpar.onclick = limparVendasComConfirmacao;
  const baixarBackup = document.getElementById('baixarBackup');
  if (baixarBackup) baixarBackup.onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(estado, null, 2)], { type: 'application/json' }));
    a.download = 'backup-imperio-das-bebidas-' + hojeISO() + '.json';
    a.click();
    URL.revokeObjectURL(a.href);
    toast('💾 Backup baixado.');
  };
  const restaurar = document.getElementById('restaurarBackup');
  if (restaurar) restaurar.onchange = async () => {
    const arquivo = restaurar.files && restaurar.files[0];
    if (!arquivo) return;
    try {
      const dados = JSON.parse(await arquivo.text());
      if (!dados || !Array.isArray(dados.produtos)) throw new Error('formato');
      if (!(await confirmar('Restaurar backup',
        'Restaurar este backup? Ele será unido com os dados atuais e da nuvem, sem apagar vendas. A versão atual fica guardada neste aparelho.',
        'Restaurar'))) return;
      try { localStorage.setItem(CHAVE_BACKUP, JSON.stringify({ quando: new Date().toISOString(), estado })); } catch (e) {}
      migrarEstado(dados);
      estado = L.mesclarEstados(dados, estado);
      migrarEstado(estado);
      snapshotSalvo = null;
      salvar();
      renderizarTudo();
      toast('💾 Backup restaurado e unido aos dados atuais.');
    } catch (e) {
      toast('Esse arquivo não parece um backup válido do sistema.');
    }
  };

  ligarUsuariosLocais();
  ligarUsuarios();
  /* Abrir Configurações como Administrador local com usuários não
     confirmados: envia sozinho, confirmando a senha uma vez. */
  if (precisaEnviarUsuariosParaBanco() &&
      document.getElementById('tela-config').classList.contains('ativa') &&
      Date.now() - envioAutomaticoUsuariosEm > 60000) {
    envioAutomaticoUsuariosEm = Date.now();
    setTimeout(() => { if (precisaEnviarUsuariosParaBanco()) enviarUsuariosParaBanco(); }, 400);
  }
  const btnTrocarConfig = document.getElementById('trocarUsuarioConfig');
  if (btnTrocarConfig) btnTrocarConfig.onclick = fazerLogoff;
  const btnTrocarMinhaSenha = document.getElementById('trocarMinhaSenha');
  if (btnTrocarMinhaSenha) btnTrocarMinhaSenha.onclick = abrirTrocarMinhaSenha;
  document.getElementById('verificarAtualizacao').onclick = verificarAtualizacaoAgora;
  const btnInstalar = document.getElementById('instalarApp');
  if (btnInstalar) btnInstalar.onclick = async () => {
    if (!eventoInstalarApp) return;
    eventoInstalarApp.prompt();
    try { await eventoInstalarApp.userChoice; } catch (e) {}
    eventoInstalarApp = null;
    renderConfig();
  };
}

/* Atalhos no computador: 1–5 trocam de tela, / busca, Esc fecha. */
document.addEventListener('keydown', e => {
  const alvo = e.target;
  const digitando = alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.tagName === 'SELECT');
  if (precisaGate()) return;
  if (e.key === 'Escape') { fecharModal(); return; }
  if (digitando || e.ctrlKey || e.metaKey || e.altKey) return;
  const abasTecla = { 1: 'balcao', 2: 'avulsa', 3: 'mesas', 4: 'produtos', 5: 'caixa', 6: 'config' };
  if (abasTecla[e.key]) { trocarAba(abasTecla[e.key]); return; }
  if (e.key === '/') {
    const busca = document.querySelector('.tela.ativa .busca');
    if (busca) { e.preventDefault(); busca.focus(); }
  }
});

/* ---------------- Aplicativo no cache e atualização obrigatória ----------------
   Pedido do Cláudio (24/12): quando houver versão nova publicada, quem
   estiver logado (Administrador, Caixa, qualquer papel) vê um aviso em
   tela cheia com botão Atualizar, e enquanto não tocar, o sistema NÃO
   libera o uso. Sem botão de fechar/ignorar. Ao tocar, salva tudo neste
   aparelho (conta aberta incluída), recarrega para a versão nova e libera.
   Detecção: service worker novo (updatefound/waiting/controllerchange/
   mensagem), checagem da versão publicada ao abrir, a cada 5 minutos,
   ao voltar para a aba e ao voltar a internet. */
const VERSAO_SISTEMA = window.BEBIDAS_VERSAO || 'dev';
let registroSW = null;
let atualizacaoPendente = false;
let versaoNovaPendente = '';
let recarregandoAtualizacao = false;
let eventoInstalarApp = null;
const tinhaControladorSW = 'serviceWorker' in navigator && !!navigator.serviceWorker.controller;

/* Anti-repetição do aviso (reclamação 24/12: "APARECE ATUALIZAR UM
   MONTE DE VEZES"). Causas: muitas publicações seguidas no mesmo dia
   (cada versão nova de verdade bloqueia uma vez, é a regra dele) e
   falso positivo do CDN do GitHub Pages, que durante a propagação
   entrega versao.js de uma versão e app.js de outra — o aparelho já
   atualizado via "versão diferente" e bloqueava de novo.
   Defesas, sem tirar a atualização obrigatória de verdade:
   1. Versões já vistas neste aparelho ficam guardadas: se a versão
      "publicada" for uma que este aparelho já rodou, é CDN atrasado,
      nunca bloqueia (não é atualização, é retrocesso de cache).
   2. Versão nova só bloqueia depois de duas leituras seguidas iguais
      (CDN oscilando entre velha e nova não bloqueia).
   3. Checagem silenciosa no máximo 1x por minuto, sem duplicar
      chamadas simultâneas (updatefound + controllerchange + voltar
      pra aba + online disparavam juntos).
   4. Logo depois de tocar em Atualizar, carência de 2 minutos antes
      de bloquear de novo pela mesma versão (propagação do CDN).
   5. Bloqueio mostrado uma vez por versão nova; na mesma versão,
      nunca repete. */
const CHAVE_VERSOES_VISTAS = 'bebidasVersoesVistas';
let ultimaChecagemVersaoEm = 0;
let checagemVersaoEmAndamento = null;
let versaoBloqueioMostrada = '';

function versoesVistas() {
  try {
    const lista = JSON.parse(localStorage.getItem(CHAVE_VERSOES_VISTAS) || '[]');
    return Array.isArray(lista) ? lista.filter(v => typeof v === 'string') : [];
  } catch (e) { return []; }
}
function registrarVersaoVista(versao) {
  if (!versao || versao === 'dev') return;
  try {
    const lista = versoesVistas().filter(v => v !== versao);
    lista.push(versao);
    localStorage.setItem(CHAVE_VERSOES_VISTAS, JSON.stringify(lista.slice(-10)));
  } catch (e) {}
}
function versaoJaVista(versao) {
  return !!versao && versoesVistas().includes(versao);
}

function appInstalado() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}
function textoStatusApp() {
  if (!('serviceWorker' in navigator)) return 'Este navegador não guarda o app em cache; o sistema funciona normalmente online.';
  if (!navigator.onLine) return '📴 Sem internet: o sistema abriu do cache do aparelho e continua vendendo; sincroniza quando a internet voltar.';
  if (navigator.serviceWorker.controller) return '✅ App guardado neste aparelho: abre rápido e sem internet; atualização nova pede toque em Atualizar e bloqueia até atualizar.';
  return 'Guardando o app neste aparelho para abrir rápido e sem internet…';
}
/* Bloqueio de atualização: tela cheia por cima de tudo, sem fechar.
   Versão igual à atual nunca bloqueia (sem loop depois de atualizar). */
function esconderBloqueioAtualizacao() {
  atualizacaoPendente = false;
  versaoNovaPendente = '';
  const aviso = document.getElementById('avisoAtualizacao');
  if (aviso) aviso.hidden = true;
  document.body.style.overflow = '';
}
function mostrarBloqueioAtualizacao(versaoNova) {
  /* Mesma versão rodando, ou versão que este aparelho já rodou
     (CDN atrasado servindo versao.js velho): nunca bloqueia. */
  if (!versaoNova || versaoNova === VERSAO_SISTEMA || versaoJaVista(versaoNova)) {
    esconderBloqueioAtualizacao();
    return;
  }
  if (recarregandoAtualizacao) return;
  /* Carência logo depois de atualizar pra esta versão: o CDN ainda
     pode estar propagando. Não bloqueia de novo na mesma versão;
     a checagem periódica volta a conferir depois da carência. */
  try {
    const alvo = sessionStorage.getItem('bebidasVersaoAlvoAtualizacao') || '';
    const quando = Number(sessionStorage.getItem('bebidasRecarregouAtualizacao') || 0);
    if (alvo === versaoNova && quando && Date.now() - quando < 2 * 60 * 1000) return;
  } catch (e) {}
  atualizacaoPendente = true;
  versaoNovaPendente = versaoNova;
  const aviso = document.getElementById('avisoAtualizacao');
  if (aviso.hidden || versaoBloqueioMostrada !== versaoNova) {
    versaoBloqueioMostrada = versaoNova;
    aviso.hidden = false;
    document.body.style.overflow = 'hidden';
    const btn = document.getElementById('btnAtualizarAgora');
    if (btn) { btn.disabled = false; btn.textContent = '🔄 Atualizar agora'; btn.focus(); }
  }
}
async function aplicarAtualizacao() {
  /* Só o toque no botão Atualizar chega aqui. Força de verdade:
     manda o service worker novo assumir, limpa só o cache de código
     do app (nunca dados/sessão no localStorage) e recarrega com
     endereço anti-cache. Antes era um reload comum: o navegador
     podia servir o código velho do cache HTTP, a checagem via a
     versão nova de novo e o bloqueio voltava — "não deu certo
     atualizar agora". */
  if (recarregandoAtualizacao) return;
  recarregandoAtualizacao = true;
  const btn = document.getElementById('btnAtualizarAgora');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Atualizando…'; }
  try {
    salvar(false);
    guardarSessaoLocalPersistida();
    sessionStorage.setItem('bebidasRecarregouAtualizacao', String(Date.now()));
    sessionStorage.setItem('bebidasVersaoAlvoAtualizacao', versaoNovaPendente || '');
    sessionStorage.setItem('bebidasSessaoRetomada', JSON.stringify(
      { quando: Date.now(), sessaoLocal, donoLiberado }));
    localStorage.setItem(CHAVE_LOCAL, JSON.stringify(estado));
    gravarEspelhoUsuarios();
  } catch (e) {}
  try {
    if ('serviceWorker' in navigator) {
      const registro = registroSW || await navigator.serviceWorker.getRegistration().catch(() => null);
      if (registro) {
        registroSW = registro;
        await registro.update().catch(() => {});
        const esperando = registro.waiting || registro.installing;
        if (esperando) {
          const assumiu = new Promise(resolve => {
            const timer = setTimeout(resolve, 3000);
            navigator.serviceWorker.addEventListener('controllerchange',
              () => { clearTimeout(timer); resolve(); }, { once: true });
          });
          try { esperando.postMessage({ tipo: 'pular-espera' }); } catch (e) {}
          await assumiu;
        }
      }
    }
  } catch (e) {}
  try {
    if (window.caches) {
      const nomes = await caches.keys();
      await Promise.all(nomes
        .filter(nome => nome.startsWith('imperio-bebidas-'))
        .map(nome => caches.delete(nome)));
    }
  } catch (e) {}
  const destino = new URL(window.location.href);
  destino.searchParams.set('atualizado', versaoNovaPendente || String(Date.now()));
  window.location.replace(destino.href);
}
document.getElementById('btnAtualizarAgora').addEventListener('click', aplicarAtualizacao);
/* Teclado não fura o bloqueio: Esc/Enter fora do botão não fecha nada. */
document.addEventListener('keydown', evento => {
  if (!atualizacaoPendente) return;
  if (evento.key === 'Escape') { evento.preventDefault(); evento.stopPropagation(); }
}, true);

async function lerVersaoPublicada() {
  const resposta = await fetch('versao.js?t=' + Date.now(), { cache: 'no-store' });
  if (!resposta.ok) throw new Error('versao.js ' + resposta.status);
  const texto = await resposta.text();
  const achada = texto.match(/BEBIDAS_VERSAO\s*=\s*'([^']+)'/);
  return achada ? achada[1] : '';
}

async function verificarAtualizacaoAgora(silencioso) {
  if (!navigator.onLine) { if (!silencioso) toast('📴 Sem internet: não dá para verificar agora. O sistema continua do cache.'); return; }
  /* Uma checagem por vez e, silenciosa, no máximo 1x por minuto:
     updatefound, controllerchange, voltar pra aba, online e o ciclo
     de 5 minutos não podem empilhar avisos. */
  if (checagemVersaoEmAndamento) return checagemVersaoEmAndamento;
  if (silencioso && Date.now() - ultimaChecagemVersaoEm < 25 * 1000) return;
  ultimaChecagemVersaoEm = Date.now();
  if (!silencioso) toast('🔄 Verificando atualização…');
  checagemVersaoEmAndamento = (async () => {
    try {
      if (registroSW) await registroSW.update().catch(() => {});
      const publicada = await lerVersaoPublicada();
      if (!publicada || publicada === VERSAO_SISTEMA || versaoJaVista(publicada)) {
        /* Igual à rodando, ou versão velha que este aparelho já rodou
           (CDN atrasado): não é atualização, não bloqueia. */
        esconderBloqueioAtualizacao();
        if (!silencioso) toast('✅ Você já está na versão mais nova (' + VERSAO_SISTEMA + ').');
        return;
      }
      /* Confirmação dupla: durante a propagação no GitHub Pages o
         versao.js oscila entre a versão velha e a nova. Só bloqueia
         se a segunda leitura, instantes depois, disser a mesma
         versão nova. Se oscilar, a próxima checagem resolve. */
      await new Promise(resolve => setTimeout(resolve, 1500));
      const confirmada = await lerVersaoPublicada();
      if (confirmada !== publicada) return;
      mostrarBloqueioAtualizacao(publicada);
    } catch (e) {
      if (!silencioso) toast('Não consegui verificar agora. Tente de novo com internet.');
    } finally {
      checagemVersaoEmAndamento = null;
    }
  })();
  return checagemVersaoEmAndamento;
}

function iniciarAppCache() {
  /* Esta versão está rodando de verdade neste aparelho: entra pra
     lista de vistas, pra um versao.js velho do CDN nunca bloquear
     como se fosse atualização. Se era o alvo do toque em Atualizar,
     a atualização chegou: limpa o alvo e a carência. */
  registrarVersaoVista(VERSAO_SISTEMA);
  try {
    if ((sessionStorage.getItem('bebidasVersaoAlvoAtualizacao') || '') === VERSAO_SISTEMA) {
      sessionStorage.removeItem('bebidasVersaoAlvoAtualizacao');
      sessionStorage.removeItem('bebidasRecarregouAtualizacao');
    }
  } catch (e) {}
  try {
    const urlAtual = new URL(window.location.href);
    if (urlAtual.searchParams.has('atualizado')) {
      urlAtual.searchParams.delete('atualizado');
      window.history.replaceState(null, '', urlAtual.href);
    }
  } catch (e) {}
  /* Sem service worker (navegador antigo), a checagem de versão ainda
     bloqueia e o botão recarrega para a versão nova. */
  const conferir = () => { if (navigator.onLine) verificarAtualizacaoAgora(true); };
  setInterval(() => { if (!document.hidden) conferir(); }, 30 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) conferir(); });
  window.addEventListener('online', conferir);
  if (!('serviceWorker' in navigator)) { verificarAtualizacaoAgora(true); return; }
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!tinhaControladorSW) {
      toast('📱 App guardado neste aparelho: abre rápido e sem internet.');
      return;
    }
    /* Versão nova assumiu o cache: confere a versão publicada e só
       bloqueia se ela for diferente da que está rodando. Bloquear sem
       conferir prendia quem já tinha atualizado. */
    verificarAtualizacaoAgora(true);
  });
  navigator.serviceWorker.addEventListener('message', evento => {
    if (evento.data && evento.data.tipo === 'nova-versao' &&
        evento.data.versao && evento.data.versao !== VERSAO_SISTEMA) {
      mostrarBloqueioAtualizacao(evento.data.versao);
    }
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
    .then(registro => {
      registroSW = registro;
      if (registro.waiting && navigator.serviceWorker.controller) verificarAtualizacaoAgora(true);
      registro.addEventListener('updatefound', () => {
        const novo = registro.installing;
        if (!novo) return;
        novo.addEventListener('statechange', () => {
          /* Primeira instalação neste aparelho não é atualização:
             só bloqueia se já havia versão rodando (controlador). */
          if ((novo.state === 'installed' || novo.state === 'activated') &&
              tinhaControladorSW && navigator.serviceWorker.controller) {
            verificarAtualizacaoAgora(true);
          }
        });
      });
      conferir(); // abrir já confere versão nova e bloqueia se houver
    })
    .catch(() => { verificarAtualizacaoAgora(true); });
}

window.addEventListener('beforeinstallprompt', evento => {
  evento.preventDefault();
  eventoInstalarApp = evento;
  if (document.getElementById('tela-config').classList.contains('ativa')) renderConfig();
});

/* ---------------- Início ---------------- */
aplicarAcessoNasAbas();
/* Abrir pelo icone do sistema (atalho instalado/PWA) ou voltar depois
   de fechado: a primeira coisa e o cartao de login no meio da tela,
   igual ao CRM, sempre que houver usuarios cadastrados e ninguem
   logado nesta abertura. Nada de sistema aberto atras. */
window.addEventListener('pageshow', evento => {
  if (evento.persisted && (temUsuariosLocais() || appInstalado()) && !sessaoLocal && !donoLiberado) {
    mostrarTelaLogin();
  }
});
renderizarTudo();
iniciarSupabase();
iniciarAppCache();
setInterval(() => { if (document.getElementById('tela-mesas').classList.contains('ativa') && mesaAbertaDetalhe === null) renderMesas(); }, 60000);
