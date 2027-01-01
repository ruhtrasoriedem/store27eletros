-- ============================================================================
-- Store27 Eletros - Card Min Friction & Saved Cards Migration
-- Nunca persistir PAN nem CVV.
-- ============================================================================

alter table public.orders
  add column if not exists cardholder_name text,
  add column if not exists cardholder_doc_type text,
  add column if not exists cardholder_doc_last4 text,
  add column if not exists mp_customer_id text;

create table if not exists public.saved_cards (
  id uuid primary key default gen_random_uuid(),
  customer_email text not null,
  mp_customer_id text not null,
  mp_card_id text not null unique,
  cardholder_name text,
  payment_method_id text not null,
  last_four_digits char(4) not null,
  expiration_month smallint not null check (expiration_month between 1 and 12),
  expiration_year smallint not null,
  issuer_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_saved_cards_email on public.saved_cards (customer_email);

alter table public.saved_cards enable row level security;
alter table public.saved_cards force row level security;
revoke all on public.saved_cards from anon, authenticated;
