-- =====================================================================
-- Noisecore database schema (Supabase / PostgreSQL)
-- Run this whole file once in: Supabase Dashboard -> SQL Editor -> New query -> Run
-- Safe to re-run: it drops and recreates the policies and functions.
-- Row Level Security (RLS) is enabled on EVERY table.
-- =====================================================================

-- ---------- PRODUCTS (public catalog, read-only from the website) ----------
create table if not exists public.products (
  id            text primary key,              -- slug, e.g. 'orpheus'
  name          text not null,
  category      text not null check (category in ('Headphones','Earbuds','Speakers','Accessories')),
  price         numeric(10,2) not null check (price >= 0),
  compare_price numeric(10,2) check (compare_price is null or compare_price > price),
  description   text not null default '',
  image_url     text not null default '',
  tags          text[] not null default '{}',
  is_deal       boolean not null default false,
  deal_badge    text,
  is_new        boolean not null default false,
  sort_order    int not null default 0,
  created_at    timestamptz not null default now()
);

-- ---------- PROFILES (one row per user, created automatically on sign-up) ----------
create table if not exists public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  display_name text check (char_length(display_name) <= 60),
  created_at   timestamptz not null default now()
);

-- ---------- CART ----------
create table if not exists public.cart_items (
  user_id    uuid not null references auth.users(id) on delete cascade default auth.uid(),
  product_id text not null references public.products(id) on delete cascade,
  quantity   int  not null check (quantity between 1 and 99),
  updated_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

-- ---------- WISHLIST ----------
create table if not exists public.wishlist (
  user_id    uuid not null references auth.users(id) on delete cascade default auth.uid(),
  product_id text not null references public.products(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

-- ---------- REVIEWS ----------
create table if not exists public.reviews (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users(id) on delete cascade default auth.uid(),
  product_id  text not null references public.products(id) on delete cascade,
  author_name text not null check (char_length(author_name) between 1 and 60),
  rating      int  not null check (rating between 1 and 5),
  comment     text not null default '' check (char_length(comment) <= 1000),
  created_at  timestamptz not null default now(),
  unique (user_id, product_id)                 -- one review per user per product
);

-- ---------- ORDERS (simulated checkout; created ONLY through place_order()) ----------
create table if not exists public.orders (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  total      numeric(10,2) not null,
  discount   numeric(10,2) not null default 0,
  status     text not null default 'confirmed',
  created_at timestamptz not null default now()
);

create table if not exists public.order_items (
  order_id     bigint not null references public.orders(id) on delete cascade,
  product_id   text not null references public.products(id),
  product_name text not null,
  unit_price   numeric(10,2) not null,
  quantity     int not null check (quantity between 1 and 99),
  primary key (order_id, product_id)
);

-- ---------- MEMBERSHIPS (simulated, no real payment) ----------
create table if not exists public.memberships (
  user_id    uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  plan       text not null check (plan in ('free','pro','audiophile')),
  billing    text not null default 'monthly' check (billing in ('monthly','annual')),
  updated_at timestamptz not null default now()
);

-- ---------- NEWSLETTER (anyone may subscribe, nobody can read the list from the site) ----------
create table if not exists public.newsletter_subscribers (
  id         bigint generated always as identity primary key,
  email      text not null unique check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  created_at timestamptz not null default now()
);

-- ---------- CONTACT MESSAGES (anyone may send, nobody can read them from the site) ----------
create table if not exists public.contact_messages (
  id         bigint generated always as identity primary key,
  user_id    uuid references auth.users(id) on delete set null default auth.uid(),
  name       text not null check (char_length(name) between 1 and 100),
  email      text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  message    text not null check (char_length(message) between 1 and 2000),
  created_at timestamptz not null default now()
);

-- =====================================================================
-- ROW LEVEL SECURITY
-- =====================================================================
alter table public.products               enable row level security;
alter table public.profiles               enable row level security;
alter table public.cart_items             enable row level security;
alter table public.wishlist               enable row level security;
alter table public.reviews                enable row level security;
alter table public.orders                 enable row level security;
alter table public.order_items            enable row level security;
alter table public.memberships            enable row level security;
alter table public.newsletter_subscribers enable row level security;
alter table public.contact_messages       enable row level security;

-- products: everyone can read; no insert/update/delete policies => only the dashboard can change them
drop policy if exists "products read" on public.products;
create policy "products read" on public.products for select to anon, authenticated using (true);

-- profiles: own row only
drop policy if exists "profiles own read"   on public.profiles;
drop policy if exists "profiles own update" on public.profiles;
create policy "profiles own read"   on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy "profiles own update" on public.profiles for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- cart_items: own rows only
drop policy if exists "cart own all" on public.cart_items;
create policy "cart own all" on public.cart_items for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- wishlist: own rows only
drop policy if exists "wishlist own all" on public.wishlist;
create policy "wishlist own all" on public.wishlist for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- reviews: everyone reads, users write/edit/delete only their own
drop policy if exists "reviews read"       on public.reviews;
drop policy if exists "reviews own insert" on public.reviews;
drop policy if exists "reviews own update" on public.reviews;
drop policy if exists "reviews own delete" on public.reviews;
create policy "reviews read"       on public.reviews for select to anon, authenticated using (true);
create policy "reviews own insert" on public.reviews for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "reviews own update" on public.reviews for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "reviews own delete" on public.reviews for delete to authenticated using ((select auth.uid()) = user_id);

-- orders / order_items: users can only READ their own; rows are written by place_order() only
drop policy if exists "orders own read" on public.orders;
create policy "orders own read" on public.orders for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "order_items own read" on public.order_items;
create policy "order_items own read" on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid())));

-- memberships: own row only
drop policy if exists "membership own all" on public.memberships;
create policy "membership own all" on public.memberships for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- newsletter: insert only, no read
drop policy if exists "newsletter insert" on public.newsletter_subscribers;
create policy "newsletter insert" on public.newsletter_subscribers for insert to anon, authenticated with check (true);

-- contact: insert only, no read; a logged-in user can't pretend to be someone else
drop policy if exists "contact insert" on public.contact_messages;
create policy "contact insert" on public.contact_messages for insert to anon, authenticated
  with check (user_id is null or user_id = (select auth.uid()));

-- Table privileges (RLS still applies on top of these)
revoke all on all tables in schema public from anon, authenticated;
grant select on public.products, public.reviews to anon, authenticated;
grant insert on public.newsletter_subscribers, public.contact_messages to anon, authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.cart_items, public.wishlist, public.memberships to authenticated;
grant insert, update, delete on public.reviews to authenticated;
grant select on public.orders, public.order_items to authenticated;

-- =====================================================================
-- RATINGS VIEW (average + count per product, respects RLS of reviews)
-- =====================================================================
create or replace view public.product_ratings with (security_invoker = true) as
  select product_id, round(avg(rating)::numeric, 2) as avg_rating, count(*)::int as review_count
  from public.reviews group by product_id;
grant select on public.product_ratings to anon, authenticated;

-- =====================================================================
-- FUNCTIONS
-- =====================================================================
-- Create a profile automatically when someone signs up
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)), 60))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Checkout: turns the caller's cart into an order using prices from the products table
-- (the browser can never set prices). Applies the membership discount: pro 10%, audiophile 20%.
create or replace function public.place_order()
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  new_order bigint;
  subtotal numeric(10,2);
  pct numeric := 0;
begin
  if uid is null then raise exception 'not signed in'; end if;

  select coalesce(sum(p.price * c.quantity), 0) into subtotal
  from public.cart_items c join public.products p on p.id = c.product_id
  where c.user_id = uid;
  if subtotal = 0 then raise exception 'cart is empty'; end if;

  select case m.plan when 'pro' then 0.10 when 'audiophile' then 0.20 else 0 end into pct
  from public.memberships m where m.user_id = uid;
  pct := coalesce(pct, 0);

  insert into public.orders (user_id, total, discount)
  values (uid, round(subtotal * (1 - pct), 2), round(subtotal * pct, 2))
  returning id into new_order;

  insert into public.order_items (order_id, product_id, product_name, unit_price, quantity)
  select new_order, p.id, p.name, p.price, c.quantity
  from public.cart_items c join public.products p on p.id = c.product_id
  where c.user_id = uid;

  delete from public.cart_items where user_id = uid;
  return new_order;
end $$;

revoke all on function public.place_order() from public, anon;
grant execute on function public.place_order() to authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- =====================================================================
-- SEED PRODUCTS (same names, prices and text as the website)
-- =====================================================================
insert into public.products (id, name, category, price, compare_price, description, image_url, tags, is_deal, deal_badge, is_new, sort_order) values
('orpheus', 'NoiseCore Orpheus', 'Headphones', 299.99, null,
 'Inspired by the legendary Orpheus, whose melodies could charm gods and nature alike, the NoiseCore Orpheus delivers an unparalleled listening experience. With precision sound and active noise-cancelling technology, every note is clear, deep, and captivating—immerse yourself in a symphony of pure audio bliss.',
 'https://readdy.ai/api/search-image?query=premium%20over-ear%20headphones%20with%20sleek%20black%20design%2C%20high-quality%20materials%2C%20minimalist%20aesthetic%2C%20professional%20product%20photography%20on%20a%20clean%20white%20background%2C%20studio%20lighting&width=500&height=500&seq=2&orientation=squarish',
 '{noise cancelling,anc,over-ear,wireless}', false, null, false, 1),
('apollo', 'NoiseCore Apollo', 'Earbuds', 149.99, null,
 'Apollo, the god of music and harmony, is embodied in the NoiseCore Apollo. Experience sound that transcends—crystal-clear, balanced, and vibrant. Perfectly crafted for those who demand excellence in every beat, this headphone is a masterpiece in both form and function Wireless Earbuds with ANC.',
 'https://readdy.ai/api/search-image?query=modern%20wireless%20earbuds%20with%20charging%20case%2C%20sleek%20black%20design%2C%20high-quality%20materials%2C%20minimalist%20aesthetic%2C%20professional%20product%20photography%20on%20a%20clean%20white%20background%2C%20studio%20lighting&width=500&height=500&seq=3&orientation=squarish',
 '{noise cancelling,anc,wireless,earbuds}', false, null, false, 2),
('hermes', 'NoiseCore Hermes', 'Speakers', 199.99, null,
 'With the swift grace of Hermes, the NoiseCore Hermes speaker delivers powerful, dynamic sound wherever you go. Its lightweight, portable design ensures that every beat follows you, while its rich sound quality makes it the perfect companion for any adventure—big or small.',
 'https://readdy.ai/api/search-image?query=premium%20portable%20bluetooth%20speaker%20with%20sleek%20design%2C%20water%20resistant%2C%20high-quality%20materials%2C%20minimalist%20aesthetic%2C%20professional%20product%20photography%20on%20a%20clean%20white%20background%2C%20studio%20lighting&width=500&height=500&seq=4&orientation=squarish',
 '{portable,bluetooth,speaker}', false, null, false, 3),
('euterpe', 'NoiseCore Euterpe', 'Earbuds', 249.99, null,
 'Euterpe, the muse of music, inspires the NoiseCore Euterpe earbuds. Designed for those who seek harmony in every note, these wireless earbuds with Active Noise Cancelling (ANC) technology offer a rich, immersive experience—an oasis of sound, free from the distractions of the world around you.',
 'https://readdy.ai/api/search-image?query=premium%20studio%20monitor%20headphones%20with%20professional%20design%2C%20high-quality%20materials%2C%20minimalist%20aesthetic%2C%20professional%20product%20photography%20on%20a%20clean%20white%20background%2C%20studio%20lighting&width=500&height=500&seq=5&orientation=squarish',
 '{noise cancelling,anc,wireless,studio}', false, null, true, 4),
('apollo-x', 'NoiseCore Apollo X', 'Earbuds', 129.99, 199.99,
 'Experience the Pinnacle of Sound Inspired by Apollo, the god of music and harmony, the NoiseCore Apollo X delivers premium sound that transcends expectations. With cutting-edge active noise cancellation, every note is pure, every melody vivid—isolated from the world around you. Enjoy 30 hours of uninterrupted audio bliss, whether you''re on a journey or simply unwinding. Let the music flow through you, in perfect harmony, wherever life takes you.',
 'https://readdy.ai/api/search-image?query=premium%20wireless%20earbuds%20with%20charging%20case%2C%20sleek%20black%20design%20on%20a%20dark%20background%20with%20subtle%20blue%20lighting%2C%20minimalist%20aesthetic%2C%20professional%20product%20photography&width=400&height=500&seq=7&orientation=portrait',
 '{noise cancelling,anc,wireless,earbuds,deal,sale}', true, 'SALE', false, 5),
('orpheus-x', 'NoiseCore Orpheus X', 'Headphones', 249.99, 349.99,
 'Our flagship headphones Step into a world where music becomes an experience. Inspired by Orpheus, the legendary bard whose melodies moved both gods and nature, NoiseCore Orpheus X is our flagship masterpiece. With unrivaled clarity, deep bass, and precision sound, these headphones deliver an audio journey like no other. Every note is a symphony, every beat a work of art—crafted for those who demand perfection. Immerse yourself in sound, elevate your senses, and feel the music come alive.',
 'https://readdy.ai/api/search-image?query=premium%20over-ear%20headphones%20with%20sleek%20black%20design%20on%20a%20dark%20background%20with%20subtle%20blue%20lighting%2C%20minimalist%20aesthetic%2C%20professional%20product%20photography&width=400&height=500&seq=8&orientation=portrait',
 '{noise cancelling,anc,over-ear,flagship,pro x,limited,deal}', true, 'LIMITED', false, 6)
on conflict (id) do update set
  name = excluded.name, category = excluded.category, price = excluded.price, compare_price = excluded.compare_price,
  description = excluded.description, image_url = excluded.image_url, tags = excluded.tags,
  is_deal = excluded.is_deal, deal_badge = excluded.deal_badge, is_new = excluded.is_new, sort_order = excluded.sort_order;
