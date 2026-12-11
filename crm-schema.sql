-- =====================================================================
-- SUPORT MAX — CRM Básico: armazenamento na nuvem
-- Sincroniza os dados entre celular e computador.
--
-- COMO USAR: copie TODO este texto, cole no SQL Editor do Supabase
-- (menu "SQL Editor" -> "New query"), clique em "RUN".
-- Pode rodar quantas vezes quiser: não apaga nada.
-- =====================================================================

-- PRIMEIRO ACESSO: crie o usuário em Authentication -> Users e depois
-- autorize-o inserindo seu UUID em public.crm_members (exemplo no CRM).
-- Para outras contas, repita o cadastro com role 'admin' ou 'comum'.
create extension if not exists pgcrypto;

-- 1) Guarda os dados do CRM (um registro por usuário autorizado)
create table if not exists public.crm_state (
    user_id       uuid primary key references auth.users(id) on delete cascade,
    dados         jsonb not null default '{}'::jsonb,
    atualizado_em timestamptz not null default now()
);

alter table public.crm_state enable row level security;

-- 2) Cada usuário só lê e grava o próprio registro
drop policy if exists "crm_state_select_own" on public.crm_state;
create policy "crm_state_select_own"
    on public.crm_state for select to authenticated
    using ((select auth.uid()) = user_id);

drop policy if exists "crm_state_insert_own" on public.crm_state;
create policy "crm_state_insert_own"
    on public.crm_state for insert to authenticated
    with check ((select auth.uid()) = user_id);

drop policy if exists "crm_state_update_own" on public.crm_state;
create policy "crm_state_update_own"
    on public.crm_state for update to authenticated
    using ((select auth.uid()) = user_id)
    with check ((select auth.uid()) = user_id);

grant select, insert, update on public.crm_state to authenticated;

-- 2.1) Snapshot automático anterior à primeira alteração do dia
create table if not exists public.crm_backups (
    id          uuid primary key default gen_random_uuid(),
    user_id     uuid not null references auth.users(id) on delete cascade,
    dados       jsonb not null,
    created_at  timestamptz not null default now(),
    snapshot_day date not null default current_date,
    constraint crm_backups_user_day_key unique (user_id, snapshot_day)
);

create index if not exists crm_backups_user_created_idx
    on public.crm_backups (user_id, created_at desc);

alter table public.crm_backups enable row level security;
drop policy if exists "crm_backups_select_own" on public.crm_backups;
create policy "crm_backups_select_own"
    on public.crm_backups for select to authenticated
    using ((select auth.uid()) = user_id);

revoke all on public.crm_backups from public, anon, authenticated;
grant select on public.crm_backups to authenticated;

create or replace function public.crm_backup_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if new.dados is distinct from old.dados then
        insert into public.crm_backups (user_id, dados, snapshot_day)
        values (old.user_id, old.dados, current_date)
        on conflict (user_id, snapshot_day) do nothing;

        delete from public.crm_backups b
        where b.user_id = old.user_id
          and (
              b.created_at < now() - interval '30 days'
              or b.id in (
                  select id
                  from public.crm_backups
                  where user_id = old.user_id
                  order by created_at desc, id desc
                  offset 30
              )
          );
    end if;
    return new;
end;
$$;

revoke all on function public.crm_backup_before_update() from public, anon, authenticated;
drop trigger if exists crm_state_backup_before_update on public.crm_state;
create trigger crm_state_backup_before_update
    before update of dados on public.crm_state
    for each row execute function public.crm_backup_before_update();

create or replace function public.crm_purge_old_backups()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    delete from public.crm_backups
    where user_id = (select auth.uid())
      and created_at < now() - interval '30 days';
end;
$$;

revoke all on function public.crm_purge_old_backups() from public, anon;
grant execute on function public.crm_purge_old_backups() to authenticated;

-- 3) Cadastro de contas autorizadas e papel (admin/comum)
create table if not exists public.crm_members (
    user_id    uuid primary key references auth.users(id) on delete cascade,
    role       text not null default 'comum' check (role in ('admin', 'comum')),
    created_at timestamptz not null default now()
);
alter table public.crm_members add column if not exists role text not null default 'comum';
alter table public.crm_members alter column role set default 'comum';

alter table public.crm_members enable row level security;
drop policy if exists "crm_members_select_own" on public.crm_members;
create policy "crm_members_select_own"
    on public.crm_members for select to authenticated
    using ((select auth.uid()) = user_id);

grant select on public.crm_members to authenticated;
revoke insert, update, delete on public.crm_members from anon, authenticated;

-- A autorização é consultada pelo app sem expor a lista de membros.
create or replace function public.is_crm_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.crm_members m
        where m.user_id = (select auth.uid())
    );
$$;

revoke all on function public.is_crm_member() from public, anon;
grant execute on function public.is_crm_member() to authenticated;

-- 4) Recarrega o cache do PostgREST (faz as tabelas aparecerem na hora)
notify pgrst, 'reload schema';

-- (fim)
