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
notify pgrst, 'reload schema';

-- Império das Bebidas — login só com usuário e senha, sincronização automática
-- Rodar no SQL Editor do projeto Supabase "distribuidora-bebidas"
-- (o projeto separado do CRM). Idempotente: pode rodar de novo, inclusive
-- sobre variantes de rodadas anteriores (hash/senha_hash), sem apagar nada.
--
-- O que muda: acabou a "ativação de sincronização neste aparelho" e o
-- e-mail do dono no uso diário. Cada usuário cadastrado pelo Administrador
-- (nome + senha + acesso) entra em qualquer aparelho só com usuário e
-- senha, recebe um token de sessão do banco e sincroniza produtos,
-- vendas, contas e usuários automaticamente.
--
-- Segurança: as tabelas novas ficam fechadas (RLS ligado, sem policy e
-- sem grant para anon/authenticated). Só as funções abaixo, que conferem
-- senha/token/papel, leem e gravam. Senha continua só como sal + hash
-- SHA-256 (nunca texto puro). Token fica guardado só como hash.
-- Os usuários que já existem (usuariosLocais do estado da empresa) são
-- importados com o mesmo sal/hash: ninguém precisa trocar de senha.
-- Se o estado da empresa ainda estiver vazio, o Administrador envia os
-- usuários do aparelho dele ao tocar em Verificar no app, sem apagar
-- ninguém: com a sessão antiga ativa, bebidas_importar_usuarios_senha;
-- sem ela (aparelho perdeu a sessão, caso de 24/12/2026), o bootstrap
-- bebidas_bootstrap_usuarios_senha, que SÓ funciona com a tabela de
-- usuários ainda vazia e uma única empresa, exige Administrador ativo
-- na lista e a senha dele conferindo com o sal/hash enviado, e fecha
-- para sempre depois do primeiro cadastro (trava + tabela não vazia).
--
-- pgcrypto no Supabase fica no schema "extensions": TODA função que usa
-- digest() precisa de search_path = public, extensions, senão quebra
-- quando chamada pela API (achado de 24/12/2026, já corrigido no banco;
-- aqui fica igual para rodar de novo não regredir).

create extension if not exists pgcrypto;

create table if not exists public.bebidas_usuarios_senha (
  empresa_id uuid not null references public.bebidas_empresas(id) on delete cascade,
  id text not null,
  nome text not null,
  nome_norm text not null,
  papel text not null default 'garcom'
    check (papel in ('admin','caixa','garcom','estoque','consulta')),
  ativo boolean not null default true,
  sal text not null default '',
  hash text not null default '',
  atualizado_em timestamptz not null default now(),
  primary key (empresa_id, id),
  unique (empresa_id, nome_norm)
);

create table if not exists public.bebidas_sessoes_senha (
  token_hash text primary key,
  empresa_id uuid not null,
  usuario_id text not null,
  expira_em timestamptz not null,
  criado_em timestamptz not null default now(),
  foreign key (empresa_id, usuario_id)
    references public.bebidas_usuarios_senha(empresa_id, id) on delete cascade
);

create table if not exists public.bebidas_login_tentativas (
  nome_norm text primary key,
  falhas integer not null default 0,
  bloqueado_ate timestamptz,
  atualizado_em timestamptz not null default now()
);

alter table public.bebidas_usuarios_senha enable row level security;
alter table public.bebidas_sessoes_senha enable row level security;
alter table public.bebidas_login_tentativas enable row level security;
revoke all on table public.bebidas_usuarios_senha from public, anon, authenticated;
revoke all on table public.bebidas_sessoes_senha from public, anon, authenticated;
revoke all on table public.bebidas_login_tentativas from public, anon, authenticated;

-- Nome normalizado igual ao app: minúsculas, sem acento, espaço único.
create or replace function public.bebidas_nome_norm(p_nome text)
returns text
language sql immutable set search_path = public, extensions as $$
  select trim(regexp_replace(
    translate(lower(coalesce(p_nome, '')),
      'áàâãäéèêëíìîïóòôõöúùûüçñ',
      'aaaaaeeeeiiiiooooouuuucn'),
    '\s+', ' ', 'g'));
$$;

-- Normaliza variantes de rodadas anteriores (24/12/2026): a tabela pode
-- ja existir com senha_hash em vez de hash, sem alguma coluna nova, ou
-- com coluna antiga NOT NULL. NUNCA existe coluna "senha" (texto puro):
-- senha so como sal + hash. Este bloco alinha sem apagar ninguem e
-- pode rodar quantas vezes for.
alter table public.bebidas_usuarios_senha
  add column if not exists empresa_id uuid,
  add column if not exists id text,
  add column if not exists nome text,
  add column if not exists nome_norm text,
  add column if not exists papel text default 'garcom',
  add column if not exists ativo boolean default true,
  add column if not exists sal text default '',
  add column if not exists hash text default '',
  add column if not exists atualizado_em timestamptz default now();
alter table public.bebidas_sessoes_senha
  add column if not exists token_hash text,
  add column if not exists empresa_id uuid,
  add column if not exists usuario_id text,
  add column if not exists expira_em timestamptz,
  add column if not exists criado_em timestamptz default now();
alter table public.bebidas_login_tentativas
  add column if not exists nome_norm text,
  add column if not exists falhas integer default 0,
  add column if not exists bloqueado_ate timestamptz,
  add column if not exists atualizado_em timestamptz default now();
do $norm$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public'
               and table_name = 'bebidas_usuarios_senha'
               and column_name = 'senha_hash') then
    execute 'update public.bebidas_usuarios_senha
                set hash = senha_hash
              where coalesce(hash, '''') = ''''
                and coalesce(senha_hash, '''') <> ''''';
    execute 'alter table public.bebidas_usuarios_senha
               alter column senha_hash drop not null,
               alter column senha_hash set default ''''';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public'
               and table_name = 'bebidas_usuarios_senha'
               and column_name = 'senha') then
    execute 'alter table public.bebidas_usuarios_senha
               alter column senha drop not null,
               alter column senha set default ''''';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public'
               and table_name = 'bebidas_sessoes_senha'
               and column_name = 'token') then
    execute 'alter table public.bebidas_sessoes_senha
               alter column token drop not null,
               alter column token set default ''''';
  end if;
end $norm$;
update public.bebidas_usuarios_senha set
  nome_norm = coalesce(nullif(nome_norm, ''), public.bebidas_nome_norm(nome)),
  papel = case when papel in ('admin','caixa','garcom','estoque','consulta')
               then papel else 'garcom' end,
  ativo = coalesce(ativo, true),
  sal = coalesce(sal, ''),
  hash = coalesce(hash, ''),
  atualizado_em = coalesce(atualizado_em, now());
create unique index if not exists bebidas_usuarios_senha_empresa_id_uidx
  on public.bebidas_usuarios_senha (empresa_id, id);
create unique index if not exists bebidas_usuarios_senha_empresa_nome_uidx
  on public.bebidas_usuarios_senha (empresa_id, nome_norm);
create unique index if not exists bebidas_sessoes_senha_token_hash_uidx
  on public.bebidas_sessoes_senha (token_hash);
create unique index if not exists bebidas_login_tentativas_nome_uidx
  on public.bebidas_login_tentativas (nome_norm);

-- Importa os usuários que já existem no estado sincronizado da empresa
-- (mesmo id, sal e hash). Rodar de novo só atualiza quem mudou.
insert into public.bebidas_usuarios_senha
  (empresa_id, id, nome, nome_norm, papel, ativo, sal, hash, atualizado_em)
select distinct on (s.empresa_id, public.bebidas_nome_norm(u->>'nome'))
       s.empresa_id,
       u->>'id',
       trim(u->>'nome'),
       public.bebidas_nome_norm(u->>'nome'),
       case when u->>'papel' in ('admin','caixa','garcom','estoque','consulta')
            then u->>'papel' else 'garcom' end,
       coalesce((u->>'ativo')::boolean, true),
       coalesce(u->>'sal', ''),
       coalesce(u->>'hash', ''),
       now()
from public.bebidas_empresa_state s
cross join lateral jsonb_array_elements(
  case when jsonb_typeof(s.data->'usuariosLocais') = 'array'
       then s.data->'usuariosLocais' else '[]'::jsonb end) u
where coalesce(u->>'id', '') <> '' and coalesce(trim(u->>'nome'), '') <> ''
order by s.empresa_id, public.bebidas_nome_norm(u->>'nome'),
         coalesce(u->>'atualizadoEm', '') desc
on conflict (empresa_id, id) do update
  set nome = excluded.nome,
      nome_norm = excluded.nome_norm,
      papel = excluded.papel,
      ativo = excluded.ativo,
      sal = excluded.sal,
      hash = excluded.hash,
      atualizado_em = now();

-- Confere a senha contra o sal+hash guardado (mesma fórmula do app:
-- sha256 de "sal:senha", com ou sem o prefixo "sha256:").
create or replace function public.bebidas_senha_confere(
  p_sal text, p_hash text, p_senha text)
returns boolean
language sql immutable set search_path = public, extensions as $$
  select coalesce(trim(p_sal), '') <> '' and (
    'sha256:' || encode(digest(trim(p_sal) || ':' || coalesce(p_senha, ''), 'sha256'), 'hex')
      = lower(trim(coalesce(p_hash, '')))
    or encode(digest(trim(p_sal) || ':' || coalesce(p_senha, ''), 'sha256'), 'hex')
      = lower(trim(coalesce(p_hash, '')))
  );
$$;

-- Login usuário + senha. Devolve token de sessão (30 dias) e o usuário.
-- 5 senhas erradas seguidas bloqueiam o nome por 5 minutos.
drop function if exists public.bebidas_login_usuario(text, text);
create or replace function public.bebidas_login_usuario(p_nome text, p_senha text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_norm text := public.bebidas_nome_norm(p_nome);
  u public.bebidas_usuarios_senha;
  t public.bebidas_login_tentativas;
  v_token text;
  v_empresa_nome text;
begin
  if v_norm = '' or coalesce(p_senha, '') = '' then
    return jsonb_build_object('ok', false, 'motivo', 'senha');
  end if;
  select * into t from public.bebidas_login_tentativas where nome_norm = v_norm;
  if t is not null and t.bloqueado_ate is not null and t.bloqueado_ate > now() then
    return jsonb_build_object('ok', false, 'motivo', 'bloqueado',
      'minutos', greatest(1, ceil(extract(epoch from (t.bloqueado_ate - now())) / 60)::int));
  end if;
  -- nome_norm gravado pode estar velho (bootstrap antigo): confere
  -- também normalizando o nome na hora, igual ao app.
  select * into u from public.bebidas_usuarios_senha
    where nome_norm = v_norm
       or public.bebidas_nome_norm(nome) = v_norm
    order by ativo desc, atualizado_em desc
    limit 1;
  if u is null then
    return jsonb_build_object('ok', false, 'motivo', 'nao-encontrado',
      'erro', 'Usuário não está no banco. O Administrador precisa sincronizar o cadastro.');
  end if;
  if not public.bebidas_senha_confere(u.sal, u.hash, p_senha) then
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
  if not u.ativo then
    return jsonb_build_object('ok', false, 'motivo', 'desativado');
  end if;
  delete from public.bebidas_login_tentativas where nome_norm = v_norm;
  delete from public.bebidas_sessoes_senha where expira_em <= now();
  v_token := encode(gen_random_bytes(32), 'hex');
  insert into public.bebidas_sessoes_senha (token_hash, empresa_id, usuario_id, expira_em)
  values (encode(digest(v_token, 'sha256'), 'hex'), u.empresa_id, u.id,
          now() + interval '30 days');
  select nome into v_empresa_nome from public.bebidas_empresas where id = u.empresa_id;
  return jsonb_build_object(
    'ok', true,
    'token', v_token,
    'empresaId', u.empresa_id,
    'empresaNome', coalesce(v_empresa_nome, ''),
    'usuario', jsonb_build_object('id', u.id, 'nome', u.nome, 'papel', u.papel));
end;
$$;

-- Quem é o dono do token (sessão válida e usuário ativo), ou null.
drop function if exists public.bebidas_usuario_do_token(text);
create or replace function public.bebidas_usuario_do_token(p_token text)
returns public.bebidas_usuarios_senha
language sql stable security definer set search_path = public, extensions as $$
  select u.* from public.bebidas_sessoes_senha s
  join public.bebidas_usuarios_senha u
    on u.empresa_id = s.empresa_id and u.id = s.usuario_id
  where s.token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex')
    and s.expira_em > now() and u.ativo
  limit 1;
$$;

drop function if exists public.bebidas_ler_estado_token(text);
create or replace function public.bebidas_ler_estado_token(p_token text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  u public.bebidas_usuarios_senha;
  s public.bebidas_empresa_state;
begin
  u := public.bebidas_usuario_do_token(p_token);
  if u is null then raise exception 'Sessão inválida. Entre com usuário e senha de novo.'; end if;
  select * into s from public.bebidas_empresa_state where empresa_id = u.empresa_id;
  if s is null then
    return jsonb_build_object('data', '{}'::jsonb, 'updated_at', null,
      'usuario', jsonb_build_object('id', u.id, 'nome', u.nome, 'papel', u.papel));
  end if;
  return jsonb_build_object('data', s.data, 'updated_at', s.updated_at,
    'usuario', jsonb_build_object('id', u.id, 'nome', u.nome, 'papel', u.papel));
end;
$$;

-- Grava respeitando o papel de quem entrou com usuário e senha
-- (mesmas regras da gravação antiga por e-mail):
--   consulta: não grava nada
--   garcom:   só mesas e comandas do balcão
--   estoque:  só produtos
--   caixa:    mesas, comandas, vendas, caixa do dia e baixa de estoque
--   admin:    tudo; e a tabela de usuários acompanha o cadastro
--             (criar/trocar senha/papel/desativar/excluir vale na hora
--             em todos os aparelhos)
drop function if exists public.bebidas_gravar_estado_token(text, jsonb);
create or replace function public.bebidas_gravar_estado_token(p_token text, p_data jsonb)
returns timestamptz
language plpgsql security definer set search_path = public, extensions as $$
declare
  u public.bebidas_usuarios_senha;
  atual jsonb;
  secao text;
  permitidas text[];
  agora timestamptz := now();
  item jsonb;
begin
  u := public.bebidas_usuario_do_token(p_token);
  if u is null then raise exception 'Sessão inválida. Entre com usuário e senha de novo.'; end if;
  if u.papel = 'consulta' then
    raise exception 'Seu acesso é só de consulta (relatório).';
  end if;
  select data into atual from public.bebidas_empresa_state where empresa_id = u.empresa_id;
  atual := coalesce(atual, '{}'::jsonb);
  if u.papel <> 'admin' and atual <> '{}'::jsonb then
    permitidas := case u.papel
      when 'garcom' then array['mesas','balcoes','clientes','limpezasContas','apagados','atualizadoEm','catalogoVersao']
      when 'estoque' then array['produtos','apagados','atualizadoEm','catalogoVersao']
      when 'caixa' then array['mesas','balcoes','vendas','caixaDias','produtos','clientes','limpezasContas','apagados','atualizadoEm','catalogoVersao','vendasLimpeza','limpezaVendasInicialFeita']
      else array[]::text[]
    end;
    foreach secao in array array['config','configAtualizadoEm','produtos','mesas','balcoes','vendas','caixaDias','vendasLimpeza','clientes','limpezasContas','usuariosLocais'] loop
      if secao = any(permitidas) then
        if u.papel = 'caixa' and secao = 'produtos' then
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
  insert into public.bebidas_empresa_state (empresa_id, data, updated_at)
  values (u.empresa_id, p_data, agora)
  on conflict (empresa_id)
  do update set data = excluded.data, updated_at = agora;
  -- Só sincroniza o cadastro se ele vier com pelo menos um Administrador
  -- ativo: estado vazio/atrasado nunca apaga os usuários do banco.
  if u.papel = 'admin' and jsonb_typeof(p_data->'usuariosLocais') = 'array'
     and exists (select 1 from jsonb_array_elements(p_data->'usuariosLocais') adm
                 where adm->>'papel' = 'admin'
                   and coalesce((adm->>'ativo')::boolean, true)) then
    for item in select * from jsonb_array_elements(p_data->'usuariosLocais') loop
      if coalesce(item->>'id', '') <> '' and coalesce(trim(item->>'nome'), '') <> '' then
        insert into public.bebidas_usuarios_senha
          (empresa_id, id, nome, nome_norm, papel, ativo, sal, hash, atualizado_em)
        values (u.empresa_id, item->>'id', trim(item->>'nome'),
          public.bebidas_nome_norm(item->>'nome'),
          case when item->>'papel' in ('admin','caixa','garcom','estoque','consulta')
               then item->>'papel' else 'garcom' end,
          coalesce((item->>'ativo')::boolean, true),
          coalesce(item->>'sal', ''), coalesce(item->>'hash', ''), agora)
        on conflict (empresa_id, id) do update
          set nome = excluded.nome, nome_norm = excluded.nome_norm,
              papel = excluded.papel, ativo = excluded.ativo,
              sal = excluded.sal, hash = excluded.hash,
              atualizado_em = agora;
      end if;
    end loop;
    delete from public.bebidas_usuarios_senha x
    where x.empresa_id = u.empresa_id
      and not exists (
        select 1 from jsonb_array_elements(p_data->'usuariosLocais') y
        where y->>'id' = x.id);
  end if;
  return agora;
end;
$$;

-- Trocar a própria senha (qualquer papel): confere a atual no banco,
-- guarda só sal+hash novo e atualiza o cadastro no estado da empresa.
drop function if exists public.bebidas_trocar_minha_senha(text, text, text, text);
create or replace function public.bebidas_trocar_minha_senha(
  p_token text, p_senha_atual text, p_sal text, p_hash text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  u public.bebidas_usuarios_senha;
  atual jsonb;
  novos jsonb;
begin
  u := public.bebidas_usuario_do_token(p_token);
  if u is null then raise exception 'Sessão inválida. Entre com usuário e senha de novo.'; end if;
  if not public.bebidas_senha_confere(u.sal, u.hash, p_senha_atual) then
    return jsonb_build_object('ok', false, 'motivo', 'senha-atual');
  end if;
  if coalesce(p_sal, '') = '' or coalesce(p_hash, '') !~ '^sha256:[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'motivo', 'formato');
  end if;
  update public.bebidas_usuarios_senha
    set sal = p_sal, hash = p_hash, atualizado_em = now()
    where empresa_id = u.empresa_id and id = u.id;
  select data into atual from public.bebidas_empresa_state where empresa_id = u.empresa_id;
  if atual is not null and jsonb_typeof(atual->'usuariosLocais') = 'array' then
    select coalesce(jsonb_agg(
      case when item->>'id' = u.id
        then item || jsonb_build_object('sal', p_sal, 'hash', p_hash,
               'atualizadoEm', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
        else item end), '[]'::jsonb)
      into novos
      from jsonb_array_elements(atual->'usuariosLocais') item;
    update public.bebidas_empresa_state
      set data = jsonb_set(atual, '{usuariosLocais}', novos), updated_at = now()
      where empresa_id = u.empresa_id;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

drop function if exists public.bebidas_sair_usuario(text);
create or replace function public.bebidas_sair_usuario(p_token text)
returns boolean
language sql security definer set search_path = public, extensions as $$
  delete from public.bebidas_sessoes_senha
  where token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex')
  returning true;
$$;

-- Bootstrap/importação: o Administrador (sessão antiga do dono ainda
-- ativa neste aparelho) envia os usuários com senha cadastrados no
-- aparelho dele. Só sobe/atualiza (upsert por id ou nome), NUNCA apaga
-- ninguém do banco. Exige membro Administrador ativo da empresa:
-- aparelho novo sem login não consegue importar nem se apropriar.
drop function if exists public.bebidas_importar_usuarios_senha(jsonb);
create or replace function public.bebidas_importar_usuarios_senha(p_usuarios jsonb)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  m public.bebidas_membros;
  item jsonb;
  validos jsonb;
  atuais jsonb;
  mesclados jsonb;
  importados integer := 0;
  ignorados integer := 0;
  total integer;
begin
  m := public.bebidas_meu_membro();
  if m is null or m.status <> 'ativo' or m.papel <> 'admin' then
    raise exception 'Só o Administrador envia os usuários com senha para o banco.';
  end if;
  if jsonb_typeof(p_usuarios) <> 'array'
     or jsonb_array_length(p_usuarios) = 0
     or jsonb_array_length(p_usuarios) > 200 then
    raise exception 'Lista de usuários inválida.';
  end if;
  select coalesce(jsonb_agg(u), '[]'::jsonb) into validos
  from jsonb_array_elements(p_usuarios) u
  where coalesce(u->>'id', '') <> ''
    and coalesce(trim(u->>'nome'), '') <> ''
    and coalesce(u->>'sal', '') <> ''
    and lower(coalesce(u->>'hash', '')) ~ '^(sha256:)?[0-9a-f]{64}$';
  ignorados := jsonb_array_length(p_usuarios) - jsonb_array_length(validos);
  if not exists (
    select 1 from jsonb_array_elements(validos) u
    where u->>'papel' = 'admin'
      and coalesce((u->>'ativo')::boolean, true)
  ) then
    raise exception 'A lista precisa ter pelo menos um Administrador ativo com senha.';
  end if;
  for item in select * from jsonb_array_elements(validos) loop
    update public.bebidas_usuarios_senha
      set nome = trim(item->>'nome'),
          nome_norm = public.bebidas_nome_norm(item->>'nome'),
          papel = case when item->>'papel' in ('admin','caixa','garcom','estoque','consulta')
                       then item->>'papel' else 'garcom' end,
          ativo = coalesce((item->>'ativo')::boolean, true),
          sal = item->>'sal', hash = lower(item->>'hash'),
          atualizado_em = now()
      where empresa_id = m.empresa_id and id = item->>'id';
    if not found then
      update public.bebidas_usuarios_senha
        set nome = trim(item->>'nome'),
            papel = case when item->>'papel' in ('admin','caixa','garcom','estoque','consulta')
                         then item->>'papel' else 'garcom' end,
            ativo = coalesce((item->>'ativo')::boolean, true),
            sal = item->>'sal', hash = lower(item->>'hash'),
            atualizado_em = now()
        where empresa_id = m.empresa_id
          and nome_norm = public.bebidas_nome_norm(item->>'nome');
    end if;
    if not found then
      insert into public.bebidas_usuarios_senha
        (empresa_id, id, nome, nome_norm, papel, ativo, sal, hash, atualizado_em)
      values (m.empresa_id, item->>'id', trim(item->>'nome'),
        public.bebidas_nome_norm(item->>'nome'),
        case when item->>'papel' in ('admin','caixa','garcom','estoque','consulta')
             then item->>'papel' else 'garcom' end,
        coalesce((item->>'ativo')::boolean, true),
        item->>'sal', lower(item->>'hash'), now());
    end if;
    importados := importados + 1;
  end loop;
  -- Espelha no estado da empresa sem apagar quem já estava lá, para o
  -- aparelho novo já baixar o cadastro ao entrar com usuário e senha.
  select coalesce(data->'usuariosLocais', '[]'::jsonb) into atuais
  from public.bebidas_empresa_state where empresa_id = m.empresa_id;
  atuais := case when jsonb_typeof(atuais) = 'array' then atuais else '[]'::jsonb end;
  select coalesce(jsonb_agg(u), '[]'::jsonb) into mesclados
  from jsonb_array_elements(atuais) u
  where not exists (
    select 1 from jsonb_array_elements(validos) v
    where v->>'id' = u->>'id'
       or public.bebidas_nome_norm(v->>'nome') = public.bebidas_nome_norm(u->>'nome'));
  mesclados := mesclados || validos;
  insert into public.bebidas_empresa_state (empresa_id, data, updated_at)
  values (m.empresa_id, jsonb_build_object('usuariosLocais', mesclados), now())
  on conflict (empresa_id) do update
    set data = jsonb_set(coalesce(public.bebidas_empresa_state.data, '{}'::jsonb),
                         '{usuariosLocais}', mesclados),
        updated_at = now();
  select count(*) into total from public.bebidas_usuarios_senha
  where empresa_id = m.empresa_id;
  return jsonb_build_object('ok', true, 'importados', importados,
    'ignorados', ignorados, 'total', total);
end;
$$;

-- Bootstrap único (24/12/2026): o aparelho do Administrador perdeu a
-- sessão antiga e o banco ainda tem ZERO usuários, então a importação
-- autenticada não tem como subir o cadastro que só existe no aparelho.
-- Esta função é a única porta sem sessão, e ela se fecha sozinha:
--   * trava de transação: duas tentativas ao mesmo tempo, uma só passa;
--   * só roda com bebidas_usuarios_senha COMPLETAMENTE vazia — depois
--     do primeiro cadastro, qualquer chamada é recusada, para sempre;
--   * só com exatamente UMA empresa no banco (sem ambiguidade de dono);
--   * a lista inteira precisa ser válida, sem id/nome repetido, com
--     pelo menos um Administrador ativo;
--   * quem chama precisa saber a senha desse Administrador: ela é
--     conferida contra o sal/hash enviado (o mesmo que vai para o
--     banco, então o login seguinte já funciona com a senha de sempre).
-- Importação normal continua sendo bebidas_importar_usuarios_senha,
-- só para Administrador autenticado; esta aqui não atualiza nem apaga
-- usuário nenhum, porque só existe enquanto não há usuário nenhum.
-- Assinatura ÚNICA: um só argumento jsonb (p_payload com usuarios,
-- admin_nome e admin_senha), igual à chamada do app. Em 24/12/2026 o
-- banco tinha a função como (jsonb) e o app chamava (jsonb, text, text):
-- o PostgREST respondeu "função não encontrada" mesmo com o código rodado.
-- O drop abaixo remove a assinatura antiga de 3 argumentos, se existir,
-- para nunca sobrar overload ambíguo.
drop function if exists public.bebidas_bootstrap_usuarios_senha(jsonb, text, text);
drop function if exists public.bebidas_bootstrap_usuarios_senha(jsonb);
create or replace function public.bebidas_bootstrap_usuarios_senha(p_payload jsonb)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  p_usuarios jsonb := p_payload -> 'usuarios';
  p_admin_nome text := p_payload ->> 'admin_nome';
  p_admin_senha text := p_payload ->> 'admin_senha';
  v_empresa uuid;
  v_empresas integer;
  item jsonb;
  validos jsonb;
  admin_item jsonb;
  atuais jsonb;
  mesclados jsonb;
  importados integer := 0;
begin
  perform pg_advisory_xact_lock(hashtext('bebidas_bootstrap_usuarios_senha'));
  if exists (select 1 from public.bebidas_usuarios_senha) then
    raise exception 'Bootstrap já feito: já existem usuários no banco. Entre com usuário e senha.';
  end if;
  select count(*) into v_empresas from public.bebidas_empresas;
  if v_empresas <> 1 then
    raise exception 'Bootstrap recusado: esperava uma única empresa no banco.';
  end if;
  select id into v_empresa from public.bebidas_empresas;
  if jsonb_typeof(p_usuarios) <> 'array'
     or jsonb_array_length(p_usuarios) = 0
     or jsonb_array_length(p_usuarios) > 200 then
    raise exception 'Lista de usuários inválida.';
  end if;
  select coalesce(jsonb_agg(u), '[]'::jsonb) into validos
  from jsonb_array_elements(p_usuarios) u
  where coalesce(u->>'id', '') <> ''
    and coalesce(trim(u->>'nome'), '') <> ''
    and coalesce(u->>'sal', '') <> ''
    and lower(coalesce(u->>'hash', '')) ~ '^(sha256:)?[0-9a-f]{64}$'
    and u->>'papel' in ('admin','caixa','garcom','estoque','consulta');
  if jsonb_array_length(validos) <> jsonb_array_length(p_usuarios) then
    raise exception 'Lista de usuários inválida: algum usuário sem nome, senha ou acesso válido.';
  end if;
  if (select count(distinct u->>'id') from jsonb_array_elements(validos) u)
       <> jsonb_array_length(validos)
     or (select count(distinct public.bebidas_nome_norm(u->>'nome'))
         from jsonb_array_elements(validos) u)
       <> jsonb_array_length(validos) then
    raise exception 'Lista de usuários inválida: id ou nome repetido.';
  end if;
  select u into admin_item
  from jsonb_array_elements(validos) u
  where public.bebidas_nome_norm(u->>'nome') = public.bebidas_nome_norm(p_admin_nome)
    and u->>'papel' = 'admin'
    and coalesce((u->>'ativo')::boolean, true)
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
      (empresa_id, id, nome, nome_norm, papel, ativo, sal, hash, atualizado_em)
    values (v_empresa, item->>'id', trim(item->>'nome'),
      public.bebidas_nome_norm(item->>'nome'), item->>'papel',
      coalesce((item->>'ativo')::boolean, true),
      item->>'sal', lower(item->>'hash'), now());
    importados := importados + 1;
  end loop;
  -- Espelha no estado da empresa sem apagar o que já estava lá, para o
  -- aparelho novo já baixar o cadastro ao entrar com usuário e senha.
  select coalesce(data->'usuariosLocais', '[]'::jsonb) into atuais
  from public.bebidas_empresa_state where empresa_id = v_empresa;
  atuais := case when jsonb_typeof(atuais) = 'array' then atuais else '[]'::jsonb end;
  select coalesce(jsonb_agg(u), '[]'::jsonb) into mesclados
  from jsonb_array_elements(atuais) u
  where not exists (
    select 1 from jsonb_array_elements(validos) v
    where v->>'id' = u->>'id'
       or public.bebidas_nome_norm(v->>'nome') = public.bebidas_nome_norm(u->>'nome'));
  mesclados := mesclados || validos;
  insert into public.bebidas_empresa_state (empresa_id, data, updated_at)
  values (v_empresa, jsonb_build_object('usuariosLocais', mesclados), now())
  on conflict (empresa_id) do update
    set data = jsonb_set(coalesce(public.bebidas_empresa_state.data, '{}'::jsonb),
                         '{usuariosLocais}', mesclados),
        updated_at = now();
  return jsonb_build_object('ok', true, 'bootstrap', true,
    'importados', importados, 'total', importados);
end;
$$;

revoke all on function public.bebidas_nome_norm(text) from public, anon, authenticated;
revoke all on function public.bebidas_senha_confere(text, text, text) from public, anon, authenticated;
revoke all on function public.bebidas_usuario_do_token(text) from public, anon, authenticated;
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
-- Bootstrap: anon só porque o aparelho perdeu a sessão antiga; a função
-- se recusa a rodar se já existir qualquer usuário no banco (acima).
grant execute on function public.bebidas_bootstrap_usuarios_senha(jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
