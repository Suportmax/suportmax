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
    backup_type text not null default 'automatico'
);

alter table public.crm_backups
    add column if not exists backup_type text not null default 'automatico';
alter table public.crm_backups
    drop constraint if exists crm_backups_user_day_key;
create unique index if not exists crm_backups_one_automatic_per_day_idx
    on public.crm_backups (user_id, snapshot_day)
    where backup_type = 'automatico';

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
        insert into public.crm_backups (user_id, dados, snapshot_day, backup_type)
        values (old.user_id, old.dados, current_date, 'automatico')
        on conflict (user_id, snapshot_day) where backup_type = 'automatico' do nothing;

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

create or replace function public.crm_create_manual_backup()
returns table (id uuid, created_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
    v_user_id uuid := auth.uid();
    v_dados jsonb;
    v_id uuid;
    v_created_at timestamptz;
begin
    if v_user_id is null then
        raise exception 'Authentication required' using errcode = '42501';
    end if;

    select state.dados into v_dados
    from public.crm_state as state
    where state.user_id = v_user_id;

    if not found then
        raise exception 'CRM data not found for this user' using errcode = 'P0002';
    end if;

    insert into public.crm_backups (user_id, dados, snapshot_day, backup_type)
    values (v_user_id, v_dados, current_date, 'manual')
    returning crm_backups.id, crm_backups.created_at into v_id, v_created_at;

    delete from public.crm_backups as b
    where b.user_id = v_user_id
      and (
          b.created_at < now() - interval '30 days'
          or b.id in (
              select retained.id from public.crm_backups as retained
              where retained.user_id = v_user_id
              order by retained.created_at desc, retained.id desc
              offset 30
          )
      );

    return query select v_id, v_created_at;
end;
$$;

revoke all on function public.crm_create_manual_backup() from public, anon, authenticated;
grant execute on function public.crm_create_manual_backup() to authenticated;

-- Private order-photo storage. Object names start with the owning user's auth UID.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('crm-os-fotos', 'crm-os-fotos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "crm_os_photos_select_own" on storage.objects;
create policy "crm_os_photos_select_own"
    on storage.objects for select to authenticated
    using (bucket_id = 'crm-os-fotos' and (storage.foldername(name))[1] = (select auth.uid()::text));

drop policy if exists "crm_os_photos_insert_own" on storage.objects;
create policy "crm_os_photos_insert_own"
    on storage.objects for insert to authenticated
    with check (bucket_id = 'crm-os-fotos' and (storage.foldername(name))[1] = (select auth.uid()::text));

drop policy if exists "crm_os_photos_update_own" on storage.objects;

-- Deletion is restricted to the owner's folder and is used only to clean up failed uploads.
drop policy if exists "crm_os_photos_delete_own" on storage.objects;
create policy "crm_os_photos_delete_own"
    on storage.objects for delete to authenticated
    using (bucket_id = 'crm-os-fotos' and (storage.foldername(name))[1] = (select auth.uid()::text));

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

-- 5) Compartilhamento de TAREFAS com usuário comum (v130)
-- O comum com owner_id lê/grava SÓ a chave tarefas do dono via RPC;
-- nunca o estado inteiro. Passo a passo na tela Dados do CRM.
-- SUPORT MAX CRM v130 — compartilhar SÓ as tarefas com um usuário comum
-- Rode no SQL Editor do Supabase. Antes: crie o usuário do Muse em
-- Authentication -> Users (e-mail suportmaxba+Muse@gmail.com).
-- Troque UUID_DO_DONO pelo seu UUID e UUID_DO_CLAUDE pelo UUID criado.
-- Backup: o trigger existente guarda cópia diária antes da 1ª alteração;
-- para desfazer, veja o bloco REVERSÃO no fim.
alter table public.crm_members add column if not exists owner_id uuid references auth.users(id) on delete set null;
alter table public.crm_members drop constraint if exists crm_members_owner_diferente;
alter table public.crm_members add constraint crm_members_owner_diferente check (owner_id is null or owner_id <> user_id);

-- Descomente e troque os UUIDs para autorizar o usuário das tarefas:
-- insert into public.crm_members (user_id, role, owner_id)
-- values ('UUID_DO_CLAUDE', 'comum', 'UUID_DO_DONO')
-- on conflict (user_id) do update set role = 'comum', owner_id = excluded.owner_id;

create or replace function public.crm_tarefas_dono()
returns uuid language sql stable security definer set search_path = '' as $$
  select owner_id from public.crm_members where user_id = (select auth.uid()) and role = 'comum';
$$;
revoke all on function public.crm_tarefas_dono() from public, anon, authenticated;

create or replace function public.crm_tarefas_compartilhadas_ler()
returns table (tarefas jsonb, nomes_etapas jsonb, atualizado_em timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare v_dono uuid := public.crm_tarefas_dono();
begin
  if v_dono is null then raise exception 'Conta sem compartilhamento de tarefas' using errcode = '42501'; end if;
  return query select coalesce(s.dados->'tarefas','[]'::jsonb),
                      s.dados->'prefs'->'tarefasNomesEtapas', s.atualizado_em
               from public.crm_state s where s.user_id = v_dono;
end; $$;
revoke all on function public.crm_tarefas_compartilhadas_ler() from public, anon;
grant execute on function public.crm_tarefas_compartilhadas_ler() to authenticated;

create or replace function public.crm_tarefas_compartilhadas_gravar(p_tarefas jsonb, p_versao timestamptz, p_nomes_etapas jsonb default null)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare v_dono uuid := public.crm_tarefas_dono(); v_nova timestamptz; v_item jsonb;
begin
  if v_dono is null then raise exception 'Conta sem compartilhamento de tarefas' using errcode = '42501'; end if;
  if p_tarefas is null or jsonb_typeof(p_tarefas) <> 'array' or jsonb_array_length(p_tarefas) > 2000 then
    raise exception 'Lista de tarefas inválida' using errcode = '22023'; end if;
  if pg_column_size(p_tarefas) > 2000000 then raise exception 'Lista de tarefas grande demais' using errcode = '22023'; end if;
  for v_item in select value from jsonb_array_elements(p_tarefas) loop
    if jsonb_typeof(v_item) <> 'object'
       or coalesce(v_item->>'id','') = '' or length(v_item->>'id') > 80
       or coalesce(trim(v_item->>'titulo'),'') = '' or length(v_item->>'titulo') > 300 then
      raise exception 'Tarefa inválida na lista' using errcode = '22023'; end if;
  end loop;
  update public.crm_state s
     set dados = case when p_nomes_etapas is not null and jsonb_typeof(p_nomes_etapas) = 'object'
                      then jsonb_set(jsonb_set(s.dados, '{tarefas}', p_tarefas, true),
                                     '{prefs,tarefasNomesEtapas}', p_nomes_etapas, true)
                      else jsonb_set(s.dados, '{tarefas}', p_tarefas, true) end,
         atualizado_em = now()
   where s.user_id = v_dono and s.atualizado_em = p_versao
  returning s.atualizado_em into v_nova;
  if v_nova is null then raise exception 'Conflito de versão das tarefas' using errcode = '40001'; end if;
  return v_nova;
end; $$;
revoke all on function public.crm_tarefas_compartilhadas_gravar(jsonb, timestamptz, jsonb) from public, anon;
grant execute on function public.crm_tarefas_compartilhadas_gravar(jsonb, timestamptz, jsonb) to authenticated;
notify pgrst, 'reload schema';

-- REVERSÃO (revoga o acesso do Muse sem apagar tarefas):
-- update public.crm_members set owner_id = null where user_id = 'UUID_DO_CLAUDE';
-- ou apague o usuário em Authentication -> Users.

-- (fim)
