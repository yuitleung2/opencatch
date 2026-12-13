-- OpenCatch keeps role-based permissions in PostgreSQL RLS rather than frontend controls.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'user' check (role in ('admin', 'user')),
  profile_type text not null default 'regular_user',
  username text not null default '',
  display_name text not null default '',
  contact text not null default '',
  show_contact boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.profiles add column if not exists profile_type text not null default 'regular_user';
alter table public.profiles add column if not exists username text not null default '';
alter table public.profiles add column if not exists display_name text not null default '';
alter table public.profiles add column if not exists contact text not null default '';
alter table public.profiles add column if not exists show_contact boolean not null default false;
alter table public.profiles add column if not exists favorites_public boolean not null default false;
alter table public.profiles add column if not exists favorites_share_token uuid not null default gen_random_uuid();
alter table public.profiles drop constraint if exists profiles_profile_type_check;
alter table public.profiles add constraint profiles_profile_type_check
  check (profile_type in ('shop_owner', 'machine_owner', 'regular_user'));
alter table public.profiles drop constraint if exists profiles_display_name_check;
alter table public.profiles add constraint profiles_display_name_check
  check (char_length(display_name) <= 80);
alter table public.profiles drop constraint if exists profiles_contact_check;
alter table public.profiles add constraint profiles_contact_check
  check (char_length(contact) <= 160);
alter table public.profiles drop constraint if exists profiles_username_check;
alter table public.profiles add constraint profiles_username_check
  check (username = '' or username ~ '^[A-Za-z0-9_]{3,30}$');
create unique index if not exists profiles_username_unique_idx
  on public.profiles (lower(username)) where username <> '';

create or replace view public.public_profiles
with (security_barrier = true)
as
select
  id,
  display_name,
  profile_type,
  case when show_contact then nullif(contact, '') else null end as public_contact,
  favorites_public
from public.profiles;

create table if not exists public.shops (
  id text primary key,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  address text not null check (char_length(btrim(address)) between 1 and 240),
  latitude double precision,
  longitude double precision,
  open_24_hours boolean,
  machine_count integer check (machine_count >= 1),
  machine_count_range text check (machine_count_range in ('under-5', '5-10', '10-20', '20-30', '30-plus')),
  big_machine_count integer check (big_machine_count between 0 and 100),
  standard_machine_count integer check (standard_machine_count between 0 and 100),
  mini_machine_count integer check (mini_machine_count between 0 and 100),
  products text not null default '' check (char_length(products) <= 1000),
  machine_types text[] not null default '{}',
  has_staff boolean,
  electronic_payment boolean,
  source_notes text not null default '' check (char_length(source_notes) <= 1500),
  operator_type text check (operator_type in (
    'venue_operator_only',
    'venue_operator_and_machine_owner',
    'machine_owner_only'
  )),
  facebook_account text not null default '' check (char_length(facebook_account) <= 200),
  instagram_account text not null default '' check (char_length(instagram_account) <= 200),
  charger_rental_available boolean,
  tags text[] not null default '{}',
  photos jsonb not null default '[]'::jsonb check (
    case
      when jsonb_typeof(photos) = 'array'
        then jsonb_array_length(photos) <= 3 and octet_length(photos::text) <= 9000000
      else false
    end
  ),
  status text not null default 'approved' check (status in ('pending', 'approved', 'rejected')),
  submitted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (cardinality(tags) <= 10),
  constraint shops_coordinates_pair_check check ((latitude is null) = (longitude is null)),
  constraint shops_latitude_check check (latitude is null or latitude between -90 and 90),
  constraint shops_longitude_check check (longitude is null or longitude between -180 and 180)
);

alter table public.shops add column if not exists status text not null default 'approved';
alter table public.shops add column if not exists submitted_by uuid references auth.users(id) on delete set null;
-- Coordinates support distance sorting; nullable columns preserve existing shops.
alter table public.shops add column if not exists latitude double precision;
alter table public.shops add column if not exists longitude double precision;
alter table public.shops add column if not exists has_staff boolean;
-- Imported public listings may not disclose hours, payment, or the number of machines.
alter table public.shops alter column open_24_hours drop not null;
alter table public.shops alter column machine_count drop not null;
alter table public.shops alter column electronic_payment drop not null;
alter table public.shops add column if not exists source_notes text not null default '' check (char_length(source_notes) <= 1500);
alter table public.shops add column if not exists big_machine_count integer;
alter table public.shops add column if not exists standard_machine_count integer;
alter table public.shops add column if not exists mini_machine_count integer;
alter table public.shops add column if not exists machine_count_range text;
alter table public.shops add column if not exists machine_types text[];
alter table public.shops alter column machine_types set default '{}';
update public.shops set machine_types = '{}' where machine_types is null;
alter table public.shops alter column machine_types set not null;
alter table public.shops alter column products set default '';
alter table public.shops drop constraint if exists shops_products_check;
alter table public.shops add constraint shops_products_check
  check (char_length(products) <= 1000);
alter table public.shops drop constraint if exists shops_machine_types_check;
alter table public.shops add constraint shops_machine_types_check
  check (
    cardinality(machine_types) <= 3
    and array_position(machine_types, null) is null
    and machine_types <@ array['big', 'standard', 'mini']::text[]
  );
alter table public.shops drop constraint if exists shops_machine_count_range_check;
alter table public.shops add constraint shops_machine_count_range_check
  check (machine_count_range in ('under-5', '5-10', '10-20', '20-30', '30-plus'));
alter table public.shops drop constraint if exists shops_machine_count_check;
alter table public.shops add constraint shops_machine_count_check
  check (machine_count >= 1);
-- Backfill the range for existing shops, preserving the original exact count for compatibility.
update public.shops
set machine_count_range =
  case
    when machine_count < 5 then 'under-5'
    when machine_count <= 10 then '5-10'
    when machine_count <= 20 then '10-20'
    when machine_count <= 30 then '20-30'
    else '30-plus'
  end
where machine_count_range is null and machine_count is not null;
-- Infer machine types from legacy category counts; the shop form stores the selected types directly.
update public.shops
set machine_types = array_remove(array[
  case when coalesce(big_machine_count, 0) > 0 then 'big' end,
  case when coalesce(standard_machine_count, 0) > 0 then 'standard' end,
  case when coalesce(mini_machine_count, 0) > 0 then 'mini' end
], null)
where cardinality(machine_types) = 0;
alter table public.shops add column if not exists operator_type text;
alter table public.shops add column if not exists facebook_account text not null default '';
alter table public.shops add column if not exists instagram_account text not null default '';
alter table public.shops add column if not exists charger_rental_available boolean;
alter table public.shops drop constraint if exists shops_coordinates_pair_check;
alter table public.shops add constraint shops_coordinates_pair_check
  check ((latitude is null) = (longitude is null));
alter table public.shops drop constraint if exists shops_latitude_check;
alter table public.shops add constraint shops_latitude_check
  check (latitude is null or latitude between -90 and 90);
alter table public.shops drop constraint if exists shops_longitude_check;
alter table public.shops add constraint shops_longitude_check
  check (longitude is null or longitude between -180 and 180);
alter table public.shops drop constraint if exists shops_status_check;
alter table public.shops add constraint shops_status_check
  check (status in ('pending', 'approved', 'rejected'));
alter table public.shops drop constraint if exists shops_big_machine_count_check;
alter table public.shops add constraint shops_big_machine_count_check
  check (big_machine_count between 0 and 100);
alter table public.shops drop constraint if exists shops_standard_machine_count_check;
alter table public.shops add constraint shops_standard_machine_count_check
  check (standard_machine_count between 0 and 100);
alter table public.shops drop constraint if exists shops_mini_machine_count_check;
alter table public.shops add constraint shops_mini_machine_count_check
  check (mini_machine_count between 0 and 100);
alter table public.shops drop constraint if exists shops_operator_type_check;
alter table public.shops add constraint shops_operator_type_check
  check (operator_type in (
    'venue_operator_only',
    'venue_operator_and_machine_owner',
    'machine_owner_only'
  ));
alter table public.shops drop constraint if exists shops_facebook_account_check;
alter table public.shops add constraint shops_facebook_account_check
  check (char_length(facebook_account) <= 200);
alter table public.shops drop constraint if exists shops_instagram_account_check;
alter table public.shops add constraint shops_instagram_account_check
  check (char_length(instagram_account) <= 200);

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

create table if not exists public.trade_listings (
  id text primary key,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  description text not null check (char_length(btrim(description)) between 1 and 1200),
  wanted_item text not null default '' check (char_length(wanted_item) <= 500),
  contact text not null default '',
  listing_mode text not null default 'trade',
  price numeric(10, 2),
  photos jsonb not null default '[]'::jsonb check (
    case
      when jsonb_typeof(photos) = 'array'
        then jsonb_array_length(photos) <= 1 and octet_length(photos::text) <= 3000000
      else false
    end
  ),
  status text not null default 'active' check (status in ('active', 'removed')),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.trade_listings add column if not exists listing_mode text not null default 'trade';
alter table public.trade_listings add column if not exists price numeric(10, 2);
alter table public.trade_listings alter column contact set default '';
alter table public.trade_listings drop constraint if exists trade_listings_listing_mode_check;
alter table public.trade_listings add constraint trade_listings_listing_mode_check
  check (listing_mode in ('sale', 'trade', 'sale_trade'));
alter table public.trade_listings drop constraint if exists trade_listings_price_check;
alter table public.trade_listings add constraint trade_listings_price_check
  check (price is null or price between 0 and 9999999.99);
alter table public.trade_listings drop constraint if exists trade_listings_contact_check;
alter table public.trade_listings add constraint trade_listings_contact_check
  check (char_length(contact) <= 160);

create table if not exists public.messages (
  id bigint generated by default as identity primary key,
  listing_id text not null references public.trade_listings(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  check (sender_id <> recipient_id)
);

create index if not exists messages_recipient_unread_idx
  on public.messages (recipient_id, created_at desc) where read_at is null;
create index if not exists messages_participants_idx
  on public.messages (sender_id, recipient_id, created_at desc);

-- Machine owner listings use a separate approval lifecycle from shop profiles.
create table if not exists public.machine_listings (
  id text primary key,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  machine_type text not null check (machine_type in ('big', 'standard', 'mini')),
  location text not null check (char_length(btrim(location)) between 1 and 180),
  products text not null check (char_length(btrim(products)) between 1 and 1000),
  contact text not null check (char_length(btrim(contact)) between 1 and 160),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  submitted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- A favorite targets one public shop or machine; visibility is controlled by its owner's profile.
create table if not exists public.user_favorites (
  user_id uuid not null references auth.users(id) on delete cascade,
  target_type text not null check (target_type in ('shop', 'machine')),
  target_id text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, target_type, target_id)
);

create or replace function public.rotate_favorites_share_token()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.favorites_public and not old.favorites_public then
    new.favorites_share_token := gen_random_uuid();
  end if;
  return new;
end;
$$;

drop trigger if exists rotate_favorites_share_token_on_publish on public.profiles;
create trigger rotate_favorites_share_token_on_publish
  before update of favorites_public on public.profiles
  for each row execute procedure public.rotate_favorites_share_token();

create or replace function public.get_shared_favorites(p_share_token uuid)
returns table(display_name text, target_type text, target_id text)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select profile.display_name, favorite.target_type, favorite.target_id
  from public.profiles profile
  left join public.user_favorites favorite
    on favorite.user_id = profile.id
    and (
      (
        favorite.target_type = 'shop'
        and exists (
          select 1 from public.shops shop
          where shop.id = favorite.target_id and shop.status = 'approved'
        )
      )
      or (
        favorite.target_type = 'machine'
        and exists (
          select 1 from public.machine_listings machine
          where machine.id = favorite.target_id and machine.status = 'approved'
        )
      )
    )
  where profile.favorites_public
    and profile.favorites_share_token = p_share_token
  order by favorite.created_at desc nulls last;
$$;

create or replace function public.remove_shop_favorites()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  delete from public.user_favorites
  where target_type = 'shop' and target_id = old.id;
  return old;
end;
$$;

create or replace function public.remove_machine_favorites()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  delete from public.user_favorites
  where target_type = 'machine' and target_id = old.id;
  return old;
end;
$$;

drop trigger if exists remove_shop_favorites_on_delete on public.shops;
create trigger remove_shop_favorites_on_delete
  before delete on public.shops
  for each row execute procedure public.remove_shop_favorites();

drop trigger if exists remove_machine_favorites_on_delete on public.machine_listings;
create trigger remove_machine_favorites_on_delete
  before delete on public.machine_listings
  for each row execute procedure public.remove_machine_favorites();

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

create or replace function public.create_user_profile()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, role, username)
  values (
    new.id,
    'user',
    lower(coalesce(new.raw_user_meta_data ->> 'username', ''))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.create_user_profile();

insert into public.profiles (id, role)
select id, 'user'
from auth.users
on conflict (id) do nothing;

alter table public.shops enable row level security;
alter table public.shop_reactions enable row level security;
alter table public.maintenance_providers enable row level security;
alter table public.maintenance_requests enable row level security;
alter table public.advertisements enable row level security;
alter table public.profiles enable row level security;
alter table public.trade_listings enable row level security;
alter table public.machine_listings enable row level security;
alter table public.messages enable row level security;
alter table public.user_favorites enable row level security;

grant usage on schema public to anon, authenticated;
revoke all on public.shops, public.shop_reactions, public.maintenance_providers,
  public.maintenance_requests, public.advertisements, public.profiles,
  public.trade_listings, public.machine_listings, public.messages,
  public.user_favorites,
  public.public_profiles from anon, authenticated;
grant select on public.shops to anon, authenticated;
grant insert, update, delete on public.shops to authenticated;
grant select on public.shop_reactions to anon, authenticated;
grant select on public.maintenance_providers to anon, authenticated;
grant insert, update, delete on public.maintenance_providers to authenticated;
grant select, insert, update, delete on public.maintenance_requests,
  public.advertisements to authenticated;
grant select on public.profiles to authenticated;
grant update (profile_type, display_name, contact, show_contact, favorites_public) on public.profiles to authenticated;
grant select on public.public_profiles to anon, authenticated;
grant select, insert, delete on public.user_favorites to authenticated;
revoke select on public.user_favorites from anon;
grant select on public.trade_listings to anon, authenticated;
grant insert, update, delete on public.trade_listings to authenticated;
grant select on public.machine_listings to anon, authenticated;
grant insert, update, delete on public.machine_listings to authenticated;
grant select, insert on public.messages to authenticated;
grant update (read_at) on public.messages to authenticated;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;
revoke all on function public.create_user_profile() from public, anon, authenticated;
revoke all on function public.remove_shop_favorites() from public, anon, authenticated;
revoke all on function public.remove_machine_favorites() from public, anon, authenticated;
revoke all on function public.rotate_favorites_share_token() from public, anon, authenticated;
revoke all on function public.get_shared_favorites(uuid) from public;
grant execute on function public.get_shared_favorites(uuid) to anon, authenticated;

drop policy if exists "Public can read shops" on public.shops;
drop policy if exists "Approved shops are visible" on public.shops;
create policy "Approved shops are visible" on public.shops
  for select to anon, authenticated using (
    status = 'approved'
    or submitted_by = auth.uid()
    or public.is_admin()
  );

drop policy if exists "Public can submit shops" on public.shops;
drop policy if exists "Users submit pending shops" on public.shops;
create policy "Users submit pending shops" on public.shops
  for insert to authenticated with check (
    (
      (public.is_admin() and status in ('pending', 'approved', 'rejected'))
      or (submitted_by = auth.uid() and auth.uid() is not null and status = 'pending')
    )
    and char_length(btrim(name)) between 1 and 120
    and char_length(btrim(address)) between 1 and 240
    and (public.is_admin() or (
      machine_count >= 1
      and machine_count_range in ('under-5', '5-10', '10-20', '20-30', '30-plus')
      and open_24_hours is not null
      and electronic_payment is not null
    ))
    and char_length(products) <= 1000
    and (public.is_admin() or cardinality(machine_types) between 1 and 3)
    and machine_types <@ array['big', 'standard', 'mini']::text[]
    and cardinality(tags) <= 10
    and jsonb_typeof(photos) = 'array'
    and (
      public.is_admin()
      or (
        operator_type in (
          'venue_operator_only',
          'venue_operator_and_machine_owner',
          'machine_owner_only'
        )
      )
    )
  );

drop policy if exists "Admins update shops" on public.shops;
create policy "Admins update shops" on public.shops
  for update to authenticated using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Owners update their shops" on public.shops;
create policy "Owners update their shops" on public.shops
  for update to authenticated
  using (submitted_by = auth.uid())
  with check (
    submitted_by = auth.uid()
    and status = 'pending'
    and open_24_hours is not null
    and machine_count >= 1
    and electronic_payment is not null
    and machine_count_range in ('under-5', '5-10', '10-20', '20-30', '30-plus')
    and cardinality(machine_types) between 1 and 3
    and machine_types <@ array['big', 'standard', 'mini']::text[]
    and operator_type in (
      'venue_operator_only',
      'venue_operator_and_machine_owner',
      'machine_owner_only'
    )
  );

drop policy if exists "Users edit approved shops for review" on public.shops;
create policy "Users edit approved shops for review" on public.shops
  for update to authenticated
  using (status = 'approved')
  with check (
    submitted_by = auth.uid()
    and status = 'pending'
    and open_24_hours is not null
    and machine_count >= 1
    and electronic_payment is not null
    and machine_count_range in ('under-5', '5-10', '10-20', '20-30', '30-plus')
    and cardinality(machine_types) between 1 and 3
    and machine_types <@ array['big', 'standard', 'mini']::text[]
    and operator_type in (
      'venue_operator_only',
      'venue_operator_and_machine_owner',
      'machine_owner_only'
    )
  );

drop policy if exists "Admins delete shops" on public.shops;
drop policy if exists "Owners and admins delete shops" on public.shops;
create policy "Owners and admins delete shops" on public.shops
  for delete to authenticated using (public.is_admin() or submitted_by = auth.uid());

drop policy if exists "Public can read reactions" on public.shop_reactions;
create policy "Public can read reactions" on public.shop_reactions
  for select to anon, authenticated using (true);

drop policy if exists "Public can read providers" on public.maintenance_providers;
create policy "Public can read providers" on public.maintenance_providers
  for select to anon, authenticated using (true);

drop policy if exists "Public can submit providers" on public.maintenance_providers;
drop policy if exists "Admins manage providers" on public.maintenance_providers;
create policy "Admins manage providers" on public.maintenance_providers
  for all to authenticated using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Public can submit maintenance requests" on public.maintenance_requests;
drop policy if exists "Admins manage maintenance requests" on public.maintenance_requests;
create policy "Admins manage maintenance requests" on public.maintenance_requests
  for all to authenticated using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Public can submit advertisements" on public.advertisements;
drop policy if exists "Admins manage advertisements" on public.advertisements;
create policy "Admins manage advertisements" on public.advertisements
  for all to authenticated using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Users read own profile" on public.profiles;
create policy "Users read own profile" on public.profiles
  for select to authenticated using (id = auth.uid());

drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile" on public.profiles
  for update to authenticated using (id = auth.uid())
  with check (id = auth.uid());

drop policy if exists "Owners and opted-in lists read favorites" on public.user_favorites;
drop policy if exists "Users read own favorites" on public.user_favorites;
create policy "Users read own favorites" on public.user_favorites
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "Users add own favorites" on public.user_favorites;
create policy "Users add own favorites" on public.user_favorites
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "Users remove own favorites" on public.user_favorites;
create policy "Users remove own favorites" on public.user_favorites
  for delete to authenticated using (user_id = auth.uid());

drop policy if exists "Active trade listings are visible" on public.trade_listings;
create policy "Active trade listings are visible" on public.trade_listings
  for select to anon, authenticated using (
    status = 'active'
    or created_by = auth.uid()
    or public.is_admin()
  );

drop policy if exists "Users submit trade listings" on public.trade_listings;
create policy "Users submit trade listings" on public.trade_listings
  for insert to authenticated with check (
    created_by = auth.uid()
    and auth.uid() is not null
    and status = 'active'
    and char_length(btrim(title)) between 1 and 120
    and char_length(btrim(description)) between 1 and 1200
    and char_length(wanted_item) <= 500
    and char_length(contact) <= 160
    and listing_mode in ('sale', 'trade', 'sale_trade')
    and (price is null or price between 0 and 9999999.99)
    and jsonb_typeof(photos) = 'array'
    and jsonb_array_length(photos) <= 1
  );

drop policy if exists "Owners update active trade listings" on public.trade_listings;
drop policy if exists "Owners and admins update trade listings" on public.trade_listings;
create policy "Owners and admins update trade listings" on public.trade_listings
  for update to authenticated
  using ((created_by = auth.uid() and status = 'active') or public.is_admin())
  with check ((created_by = auth.uid() and status = 'active') or public.is_admin());

drop policy if exists "Owners and admins delete trade listings" on public.trade_listings;
create policy "Owners and admins delete trade listings" on public.trade_listings
  for delete to authenticated using (
    created_by = auth.uid() or public.is_admin()
  );

drop policy if exists "Participants read messages" on public.messages;
create policy "Participants read messages" on public.messages
  for select to authenticated using (
    sender_id = auth.uid() or recipient_id = auth.uid()
  );

drop policy if exists "Users message listing owners" on public.messages;
create policy "Users message listing owners" on public.messages
  for insert to authenticated with check (
    sender_id = auth.uid()
    and auth.uid() is not null
    and sender_id <> recipient_id
    and char_length(btrim(body)) between 1 and 1000
    and exists (
      select 1
      from public.trade_listings listing
      where listing.id = messages.listing_id
        and listing.status = 'active'
        and (
          listing.created_by = messages.recipient_id
          or exists (
            select 1
            from public.messages thread
            where thread.listing_id = messages.listing_id
              and (
                (thread.sender_id = messages.sender_id and thread.recipient_id = messages.recipient_id)
                or (thread.sender_id = messages.recipient_id and thread.recipient_id = messages.sender_id)
              )
          )
        )
    )
  );

drop policy if exists "Recipients mark messages as read" on public.messages;
create policy "Recipients mark messages as read" on public.messages
  for update to authenticated using (recipient_id = auth.uid())
  with check (recipient_id = auth.uid());

drop policy if exists "Approved machine listings are visible" on public.machine_listings;
create policy "Approved machine listings are visible" on public.machine_listings
  for select to anon, authenticated using (
    status = 'approved'
    or submitted_by = auth.uid()
    or public.is_admin()
  );

drop policy if exists "Users submit machine listings" on public.machine_listings;
create policy "Users submit machine listings" on public.machine_listings
  for insert to authenticated with check (
    (
      public.is_admin()
      or (
        submitted_by = auth.uid()
        and auth.uid() is not null
        and status = 'pending'
      )
    )
    and char_length(btrim(name)) between 1 and 120
    and machine_type in ('big', 'standard', 'mini')
    and char_length(btrim(location)) between 1 and 180
    and char_length(btrim(products)) between 1 and 1000
    and char_length(btrim(contact)) between 1 and 160
  );

drop policy if exists "Admins update machine listings" on public.machine_listings;
create policy "Admins update machine listings" on public.machine_listings
  for update to authenticated using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Owners and admins delete machine listings" on public.machine_listings;
create policy "Owners and admins delete machine listings" on public.machine_listings
  for delete to authenticated using (
    submitted_by = auth.uid() or public.is_admin()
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
