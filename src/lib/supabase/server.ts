import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { ConfigurationError } from "@/lib/mercadopago/config";
import { FALLBACK_CATALOG_PRODUCTS } from "@/lib/catalog";
import type { Product } from "@/types/store";

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
}

/**
 * Privileged server-only Supabase client using SUPABASE_SERVICE_ROLE_KEY.
 * NEVER import this module in client components.
 */
export function getSupabaseAdminClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url || !serviceRoleKey) {
    throw new ConfigurationError(
      "Variáveis NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY não configuradas."
    );
  }

  return createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

/**
 * Public read-only Supabase client (uses anon key, strictly constrained by RLS).
 */
export function getSupabasePublicClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!url || !anonKey) {
    return null;
  }

  return createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

/**
 * Fetches active products for the public storefront.
 * Falls back to preview catalog ONLY when Supabase is not yet connected so the
 * UI can be inspected cleanly before environment setup. Checkout always queries
 * Supabase directly via `getSupabaseAdminClient()`.
 */
export async function listStorefrontProducts(): Promise<{
  products: Product[];
  source: "supabase" | "preview";
}> {
  const client = getSupabasePublicClient();
  if (!client) {
    return { products: FALLBACK_CATALOG_PRODUCTS, source: "preview" };
  }

  const { data, error } = await client
    .from("products_store27")
    .select(
      "id, slug, sku, name, short_description, description, category, price_cents, compare_at_price_cents, currency, stock_quantity, image_url, specs, featured, active"
    )
    .eq("active", true)
    .order("featured", { ascending: false })
    .order("created_at", { ascending: true });

  if (error || !data || data.length === 0) {
    return { products: FALLBACK_CATALOG_PRODUCTS, source: "preview" };
  }

  return {
    products: data as Product[],
    source: "supabase",
  };
}
