-- SRA COMPANY: minimal live database for customer requests + Admin complaint desk.
-- Run in Supabase SQL Editor. Then create an Admin user in Authentication > Users
-- and insert that user's UUID into admin_profiles (see README).
create extension if not exists pgcrypto;

create table if not exists public.connection_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  full_name text not null,
  phone text not null,
  email text,
  plan text not null check (plan in ('Basic','Premium','Royal')),
  address text not null,
  contact_time text not null default 'Anytime'
);

create table if not exists public.complaints (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  customer_name text not null,
  phone text not null,
  address text not null,
  issue_type text not null,
  description text not null,
  status text not null default 'open' check (status in ('open','closed'))
);

create table if not exists public.admin_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'admin' check (role in ('admin'))
);

alter table public.connection_requests enable row level security;
alter table public.complaints enable row level security;
alter table public.admin_profiles enable row level security;

-- Public visitors can submit requests, but cannot read or modify submitted data.
drop policy if exists "public can submit connection requests" on public.connection_requests;
create policy "public can submit connection requests" on public.connection_requests
for insert to anon, authenticated with check (
  length(trim(full_name)) between 1 and 100 and
  phone ~ '^[6-9][0-9]{9}$' and
  plan in ('Basic','Premium','Royal') and
  length(trim(address)) between 1 and 500
);

drop policy if exists "public can submit complaints" on public.complaints;
create policy "public can submit complaints" on public.complaints
for insert to anon, authenticated with check (
  length(trim(customer_name)) between 1 and 100 and
  phone ~ '^[6-9][0-9]{9}$' and
  length(trim(address)) between 1 and 300 and
  length(trim(description)) between 1 and 1500 and status = 'open'
);

-- Only signed-in users whose admin_profiles row says admin can see/update complaints.
drop policy if exists "admins can read complaints" on public.complaints;
create policy "admins can read complaints" on public.complaints
for select to authenticated using (
  exists (select 1 from public.admin_profiles p where p.id = auth.uid() and p.role = 'admin')
);
drop policy if exists "admins can close complaints" on public.complaints;
create policy "admins can close complaints" on public.complaints
for update to authenticated using (
  exists (select 1 from public.admin_profiles p where p.id = auth.uid() and p.role = 'admin')
) with check (
  exists (select 1 from public.admin_profiles p where p.id = auth.uid() and p.role = 'admin')
  and status in ('open','closed')
);

drop policy if exists "admins can read own admin profile" on public.admin_profiles;
create policy "admins can read own admin profile" on public.admin_profiles
for select to authenticated using (id = auth.uid() and role = 'admin');

-- No public select/update/delete policies are intentionally provided.
-- Keep the Supabase service_role key secret and never paste it into config.js.
