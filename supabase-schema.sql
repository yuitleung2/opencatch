-- OpenCatch's public directory uses RLS: public rows are readable, submissions are insert-only.
create table if not exists public.shops (
  id text primary key,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  address text not null check (char_length(btrim(address)) between 1 and 240),
  open_24_hours boolean not null,
  machine_count integer not null check (machine_count between 1 and 100),
  products text not null check (char_length(btrim(products)) between 1 and 1000),
  electronic_payment boolean not null,
  tags text[] not null default '{}',
  photos jsonb not null default '[]'::jsonb check (
    case
      when jsonb_typeof(photos) = 'array'
        then jsonb_array_length(photos) <= 3 and octet_length(photos::text) <= 9000000
      else false
    end
  ),
  created_at timestamptz not null default now(),
  check (cardinality(tags) <= 10)
);

create table if not exists public.shop_reactions (
  shop_id text primary key references public.shops(id) on delete cascade,
  likes integer not null default 0 check (likes >= 0),
  dislikes integer not null default 0 check (dislikes >= 0)
);

create table if not exists public.maintenance_providers (
  id text primary key,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  services text not null check (char_length(btrim(services)) between 1 and 600),
  service_area text not null check (char_length(btrim(service_area)) between 1 and 180),
  contact text not null check (char_length(btrim(contact)) between 1 and 160),
  created_at timestamptz not null default now()
);

create table if not exists public.maintenance_requests (
  id text primary key,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  location text not null check (char_length(btrim(location)) between 1 and 180),
  description text not null check (char_length(btrim(description)) between 1 and 1000),
  contact text not null check (char_length(btrim(contact)) between 1 and 160),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

create table if not exists public.advertisements (
  id text primary key,
  type text not null check (type in ('shop', 'machine')),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  description text not null check (char_length(btrim(description)) between 1 and 1200),
  contact text not null check (char_length(btrim(contact)) between 1 and 160),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

alter table public.shops enable row level security;
alter table public.shop_reactions enable row level security;
alter table public.maintenance_providers enable row level security;
alter table public.maintenance_requests enable row level security;
alter table public.advertisements enable row level security;

grant usage on schema public to anon, authenticated;
revoke all on public.shops, public.shop_reactions, public.maintenance_providers,
  public.maintenance_requests, public.advertisements from anon, authenticated;
grant select, insert on public.shops to anon, authenticated;
grant select on public.shop_reactions to anon, authenticated;
grant select, insert on public.maintenance_providers to anon, authenticated;
grant insert on public.maintenance_requests, public.advertisements to anon, authenticated;

drop policy if exists "Public can read shops" on public.shops;
create policy "Public can read shops" on public.shops
  for select to anon, authenticated using (true);

drop policy if exists "Public can submit shops" on public.shops;
create policy "Public can submit shops" on public.shops
  for insert to anon, authenticated with check (
    char_length(btrim(name)) between 1 and 120
    and char_length(btrim(address)) between 1 and 240
    and machine_count between 1 and 100
    and char_length(btrim(products)) between 1 and 1000
    and cardinality(tags) <= 10
    and jsonb_typeof(photos) = 'array'
  );

drop policy if exists "Public can read reactions" on public.shop_reactions;
create policy "Public can read reactions" on public.shop_reactions
  for select to anon, authenticated using (true);

drop policy if exists "Public can read providers" on public.maintenance_providers;
create policy "Public can read providers" on public.maintenance_providers
  for select to anon, authenticated using (true);

drop policy if exists "Public can submit providers" on public.maintenance_providers;
create policy "Public can submit providers" on public.maintenance_providers
  for insert to anon, authenticated with check (
    char_length(btrim(name)) between 1 and 120
    and char_length(btrim(services)) between 1 and 600
    and char_length(btrim(service_area)) between 1 and 180
    and char_length(btrim(contact)) between 1 and 160
  );

drop policy if exists "Public can submit maintenance requests" on public.maintenance_requests;
create policy "Public can submit maintenance requests" on public.maintenance_requests
  for insert to anon, authenticated with check (
    char_length(btrim(title)) between 1 and 120
    and char_length(btrim(location)) between 1 and 180
    and char_length(btrim(description)) between 1 and 1000
    and char_length(btrim(contact)) between 1 and 160
    and status = 'pending'
  );

drop policy if exists "Public can submit advertisements" on public.advertisements;
create policy "Public can submit advertisements" on public.advertisements
  for insert to anon, authenticated with check (
    type in ('shop', 'machine')
    and char_length(btrim(title)) between 1 and 120
    and char_length(btrim(description)) between 1 and 1200
    and char_length(btrim(contact)) between 1 and 160
    and status = 'pending'
  );

create or replace function public.record_shop_reaction(p_shop_id text, p_vote text)
returns table (shop_id text, likes integer, dislikes integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  updated_reaction public.shop_reactions%rowtype;
begin
  if p_vote is null or p_vote not in ('like', 'dislike') then
    raise exception 'Invalid reaction type';
  end if;

  insert into public.shop_reactions (shop_id, likes, dislikes)
  values (
    p_shop_id,
    case when p_vote = 'like' then 1 else 0 end,
    case when p_vote = 'dislike' then 1 else 0 end
  )
  on conflict (shop_id) do update
    set likes = public.shop_reactions.likes + excluded.likes,
        dislikes = public.shop_reactions.dislikes + excluded.dislikes
  returning * into updated_reaction;

  return query
    select updated_reaction.shop_id, updated_reaction.likes, updated_reaction.dislikes;
end;
$$;

revoke all on function public.record_shop_reaction(text, text) from public;
grant execute on function public.record_shop_reaction(text, text) to anon, authenticated;
