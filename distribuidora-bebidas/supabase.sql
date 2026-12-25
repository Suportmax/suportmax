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
-- Bootstrap automático (25/12/2026, pedido do Cláudio: a equipe não
-- faz nada): só com tabela de usuários vazia, uma única empresa no
-- state e Administrador ativo na lista que o aparelho já tem; sem
-- botão e sem pedir senha de novo. Fecha para sempre depois do
-- primeiro cadastro e devolve token de sessão para o aparelho já
-- sincronizar sem logoff/login.
-- Ponte de migração da sessão local legada (ex.: Emily já logada só
-- no aparelho): bebidas_recuperar_sessao_local confere nome+sal+hash
-- do cadastro local contra o banco e devolve token sem digitar a
-- senha de novo. PONTE TEMPORÁRIA: vale só até 2027-01-15
-- (America/Bahia); depois disso, entrada só com usuário e senha no
-- login normal. Erros da ponte contam no mesmo rate limit do login.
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
               'bebidas_recuperar_sessao_local','bebidas_emitir_token_senha',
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

drop function if exists public.bebidas_nome_norm(text) cascade;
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
drop function if exists public.bebidas_uuid_seguro(text) cascade;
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
               'bebidas_bootstrap_usuarios_senha','bebidas_login_usuario',
               'bebidas_recuperar_sessao_local','bebidas_emitir_token_senha')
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

-- Emite token de sessão (30 dias, só o hash fica no banco). Uso
-- interno: login, bootstrap automático e ponte de migração. Sem
-- grant para anon/authenticated: só as funções security definer
-- abaixo chamam, depois de conferir quem está entrando.
create or replace function public.bebidas_emitir_token_senha(p_usuario_id text)
returns text language plpgsql security definer
set search_path = public, extensions as $$
declare u public.bebidas_usuarios_senha; v_token text;
begin
  select * into u from public.bebidas_usuarios_senha
    where id::text = p_usuario_id and coalesce(ativo, true);
  if u is null then return null; end if;
  delete from public.bebidas_sessoes_senha where expira_em <= now();
  v_token := encode(gen_random_bytes(32), 'hex');
  insert into public.bebidas_sessoes_senha
    (empresa_id, usuario_id, token_hash, expira_em, ultimo_uso_em)
  values (public.bebidas_uuid_seguro(u.empresa_id::text)::text,
          public.bebidas_uuid_seguro(u.id::text)::text,
          encode(digest(v_token, 'sha256'), 'hex'),
          now() + interval '30 days', now());
  return v_token;
end;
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
      'erro', 'Usuário ainda não está no banco. A sincronização automática tenta de novo sozinha.');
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
  v_token := public.bebidas_emitir_token_senha(u.id::text);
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

-- Bootstrap automático único (25/12/2026): tabela vazia + uma
-- empresa no state + Administrador ativo na lista do aparelho.
-- Sem botão, sem prompt e sem senha de novo: o app chama sozinho ao
-- abrir/entrar/reconectar. Fecha para sempre após o 1º cadastro.
-- Devolve token de sessão de quem já está logado no aparelho
-- (sessao_nome/sal/hash conferindo com a lista enviada) ou do
-- Administrador, para sincronizar na hora sem logoff/login.
drop function if exists public.bebidas_bootstrap_usuarios_senha(jsonb, text, text);
drop function if exists public.bebidas_bootstrap_usuarios_senha(jsonb);
create or replace function public.bebidas_bootstrap_usuarios_senha(p_payload jsonb)
returns jsonb language plpgsql security definer
set search_path = public, extensions as $$
declare
  p_usuarios jsonb := p_payload -> 'usuarios';
  p_admin_nome text := p_payload ->> 'admin_nome';
  p_sessao_nome text := p_payload ->> 'sessao_nome';
  p_sessao_sal text := p_payload ->> 'sessao_sal';
  p_sessao_hash text := p_payload ->> 'sessao_hash';
  v_empresa uuid; v_empresas integer; item jsonb; validos jsonb;
  admin_item jsonb; atuais jsonb; mesclados jsonb; importados integer := 0;
  u public.bebidas_usuarios_senha; v_token text;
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
  where u->>'papel' = 'admin' and coalesce((u->>'ativo')::boolean, true)
    and (coalesce(trim(p_admin_nome), '') = ''
         or public.bebidas_nome_norm(u->>'nome')
            = public.bebidas_nome_norm(p_admin_nome))
  order by case when public.bebidas_nome_norm(u->>'nome')
                  = public.bebidas_nome_norm(p_admin_nome) then 0 else 1 end
  limit 1;
  if admin_item is null then
    raise exception 'A lista precisa ter um Administrador ativo.';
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
  -- Token para quem já está logado neste aparelho (sessão local
  -- legada), conferindo sal/hash contra a lista que acabou de subir;
  -- sem sessão no aparelho, token do Administrador (o app descarta
  -- se ninguém estiver logado: nada entra sozinho na tela de login).
  select * into u from public.bebidas_usuarios_senha
    where empresa_id::text = v_empresa::text
      and nome_norm = public.bebidas_nome_norm(p_sessao_nome)
      and trim(senha_sal) = trim(coalesce(p_sessao_sal, ''))
      and lower(trim(senha_hash)) = lower(trim(coalesce(p_sessao_hash, '')))
      and coalesce(ativo, true)
    limit 1;
  if u is null then
    select * into u from public.bebidas_usuarios_senha
      where empresa_id::text = v_empresa::text
        and nome_norm = public.bebidas_nome_norm(admin_item->>'nome')
      limit 1;
  end if;
  v_token := public.bebidas_emitir_token_senha(u.id::text);
  return jsonb_build_object('ok', true, 'bootstrap', true,
    'importados', importados, 'total', importados,
    'token', v_token, 'empresaId', u.empresa_id, 'empresaNome', '',
    'usuario', jsonb_build_object('id', u.id, 'nome', u.nome, 'papel', u.papel));
end;
$$;

-- Ponte de migração da sessão local legada (25/12/2026): quem já
-- estava logado só no aparelho (ex.: Emily Caixa) recupera o token
-- conferindo nome+sal+hash do cadastro local contra o banco, sem
-- digitar a senha de novo e sem logoff/login. TEMPORÁRIA: só até
-- 2027-01-15 America/Bahia (= 2027-01-16 03:00 UTC). Depois disso
-- responde 'ponte-expirada' e a entrada volta a ser só o login
-- normal com usuário e senha. Falha conta no rate limit do login
-- (5 erros bloqueiam o nome por 5 minutos), igual ao login.
drop function if exists public.bebidas_recuperar_sessao_local(jsonb);
create or replace function public.bebidas_recuperar_sessao_local(p_payload jsonb)
returns jsonb language plpgsql security definer
set search_path = public, extensions as $$
declare
  v_norm text := public.bebidas_nome_norm(p_payload ->> 'nome');
  v_sal text := trim(coalesce(p_payload ->> 'sal', ''));
  v_hash text := lower(trim(coalesce(p_payload ->> 'hash', '')));
  u public.bebidas_usuarios_senha;
  t public.bebidas_login_tentativas;
  v_token text;
begin
  if now() >= timestamptz '2027-01-16 03:00:00+00' then
    return jsonb_build_object('ok', false, 'motivo', 'ponte-expirada');
  end if;
  if v_norm = '' or v_sal = '' or v_hash = '' then
    return jsonb_build_object('ok', false, 'motivo', 'formato');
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
    return jsonb_build_object('ok', false, 'motivo', 'nao-encontrado');
  end if;
  if trim(coalesce(u.senha_sal, '')) <> v_sal
     or lower(trim(coalesce(u.senha_hash, ''))) <> v_hash then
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
    return jsonb_build_object('ok', false, 'motivo', 'divergente');
  end if;
  if not coalesce(u.ativo, true) then
    return jsonb_build_object('ok', false, 'motivo', 'desativado');
  end if;
  delete from public.bebidas_login_tentativas where nome_norm = v_norm;
  v_token := public.bebidas_emitir_token_senha(u.id::text);
  return jsonb_build_object('ok', true, 'recuperada', true,
    'token', v_token, 'empresaId', u.empresa_id, 'empresaNome', '',
    'usuario', jsonb_build_object('id', u.id, 'nome', u.nome, 'papel', u.papel));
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
revoke all on function public.bebidas_recuperar_sessao_local(jsonb) from public;
revoke all on function public.bebidas_emitir_token_senha(text) from public, anon, authenticated;
grant execute on function public.bebidas_login_usuario(text, text) to anon, authenticated;
grant execute on function public.bebidas_ler_estado_token(text) to anon, authenticated;
grant execute on function public.bebidas_gravar_estado_token(text, jsonb) to anon, authenticated;
grant execute on function public.bebidas_trocar_minha_senha(text, text, text, text) to anon, authenticated;
grant execute on function public.bebidas_sair_usuario(text) to anon, authenticated;
grant execute on function public.bebidas_importar_usuarios_senha(jsonb) to authenticated;
grant execute on function public.bebidas_bootstrap_usuarios_senha(jsonb) to anon, authenticated;
grant execute on function public.bebidas_recuperar_sessao_local(jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
