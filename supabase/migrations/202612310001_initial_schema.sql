-- ============================================================================
-- Store27 Eletros - Initial Schema & Row Level Security (Supabase / PostgreSQL)
-- Tables: products, orders, order_items, payments, webhook_events
-- ============================================================================

create extension if not exists "pgcrypto";

-- Shared updated_at trigger function
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. PRODUCTS
-- Authoritative product catalog; prices are read exclusively on the backend.
-- ----------------------------------------------------------------------------
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  sku text not null unique,
  name text not null,
  short_description text not null,
  description text not null,
  category text not null,
  price_cents integer not null check (price_cents > 0),
  compare_at_price_cents integer check (
    compare_at_price_cents is null or compare_at_price_cents >= price_cents
  ),
  currency char(3) not null default 'BRL' check (currency = 'BRL'),
  stock_quantity integer not null default 0 check (stock_quantity >= 0),
  image_url text not null,
  specs jsonb not null default '{}'::jsonb,
  featured boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_products_active_featured
  on public.products (active, featured, created_at desc);

create index if not exists idx_products_category
  on public.products (category)
  where active = true;

drop trigger if exists trg_products_updated_at on public.products;
create trigger trg_products_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. ORDERS
-- Stores customer orders with server-calculated totals and ownership hash.
-- ----------------------------------------------------------------------------
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  external_reference text not null unique,
  mp_order_id text unique,
  environment text not null default 'test' check (environment in ('test', 'production')),
  status text not null default 'pending' check (
    status in (
      'pending',
      'awaiting_payment',
      'processing',
      'paid',
      'failed',
      'canceled',
      'refunded',
      'partially_refunded',
      'charged_back'
    )
  ),
  mp_status text,
  mp_status_detail text,
  subtotal_cents integer not null check (subtotal_cents > 0),
  shipping_cents integer not null default 0 check (shipping_cents >= 0),
  total_cents integer not null check (total_cents > 0 and total_cents = subtotal_cents + shipping_cents),
  currency char(3) not null default 'BRL' check (currency = 'BRL'),
  customer_name text not null,
  customer_email text not null,
  customer_doc_type text not null check (customer_doc_type in ('CPF', 'CNPJ')),
  customer_doc_last4 text not null,
  customer_phone text,
  shipping_address jsonb not null default '{}'::jsonb,
  access_token_hash text not null,
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_orders_mp_order_id
  on public.orders (mp_order_id)
  where mp_order_id is not null;

create index if not exists idx_orders_status_created
  on public.orders (status, created_at desc);

create index if not exists idx_orders_customer_email
  on public.orders (customer_email);

drop trigger if exists trg_orders_updated_at on public.orders;
create trigger trg_orders_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. ORDER_ITEMS
-- Immutable line-item snapshot computed exclusively on the backend.
-- ----------------------------------------------------------------------------
create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  product_sku text not null,
  product_name text not null,
  unit_price_cents integer not null check (unit_price_cents > 0),
  quantity integer not null check (quantity > 0 and quantity <= 20),
  line_total_cents integer not null check (line_total_cents = unit_price_cents * quantity),
  created_at timestamptz not null default now()
);

create index if not exists idx_order_items_order_id
  on public.order_items (order_id);

create index if not exists idx_order_items_product_id
  on public.order_items (product_id);

-- ----------------------------------------------------------------------------
-- 4. PAYMENTS
-- Stores Mercado Pago Orders API transactions (never sensitive card data).
-- ----------------------------------------------------------------------------
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  mp_order_id text not null,
  mp_payment_id text unique,
  mp_reference_id text,
  payment_method_type text not null check (
    payment_method_type in ('credit_card', 'debit_card', 'bank_transfer', 'ticket')
  ),
  payment_method_id text not null,
  amount_cents integer not null check (amount_cents > 0),
  paid_amount_cents integer not null default 0 check (paid_amount_cents >= 0),
  installments integer not null default 1 check (installments >= 1 and installments <= 12),
  status text not null default 'created',
  status_detail text,
  pix_qr_code text,
  pix_qr_code_base64 text,
  ticket_url text,
  boleto_barcode text,
  boleto_digitable_line text,
  boleto_financial_institution text,
  card_last4 text,
  expires_at timestamptz,
  paid_at timestamptz,
  raw_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_payments_order_id
  on public.payments (order_id);

create index if not exists idx_payments_mp_order_id
  on public.payments (mp_order_id);

drop trigger if exists trg_payments_updated_at on public.payments;
create trigger trg_payments_updated_at
  before update on public.payments
  for each row execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. WEBHOOK_EVENTS
-- Idempotency ledger and sanitized audit log for Mercado Pago webhooks.
-- ----------------------------------------------------------------------------
create table if not exists public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  notification_id text,
  request_id text,
  topic text not null,
  action text,
  mp_order_id text,
  live_mode boolean not null default false,
  signature_valid boolean not null default false,
  processing_status text not null default 'received' check (
    processing_status in (
      'received',
      'processed',
      'duplicate',
      'ignored',
      'failed',
      'rejected_signature'
    )
  ),
  error_message text,
  payload_sanitized jsonb not null default '{}'::jsonb,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);

create index if not exists idx_webhook_events_mp_order_id
  on public.webhook_events (mp_order_id)
  where mp_order_id is not null;

create index if not exists idx_webhook_events_status_received
  on public.webhook_events (processing_status, received_at desc);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS)
-- Deny-by-default on all sensitive tables. Public read-only on active products.
-- Backend Route Handlers use SUPABASE_SERVICE_ROLE_KEY (server-only).
-- ============================================================================

alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payments enable row level security;
alter table public.webhook_events enable row level security;

-- Force RLS even for table owners where appropriate (service_role bypasses RLS in Supabase)
alter table public.products force row level security;
alter table public.orders force row level security;
alter table public.order_items force row level security;
alter table public.payments force row level security;
alter table public.webhook_events force row level security;

-- Public storefront can only view active products
drop policy if exists "Public can view active products" on public.products;
create policy "Public can view active products"
  on public.products
  for select
  to anon, authenticated
  using (active = true);

-- Explicitly revoke direct write/read access from anon & authenticated on sensitive tables
revoke all on public.orders from anon, authenticated;
revoke all on public.order_items from anon, authenticated;
revoke all on public.payments from anon, authenticated;
revoke all on public.webhook_events from anon, authenticated;

revoke insert, update, delete on public.products from anon, authenticated;
grant select on public.products to anon, authenticated;
