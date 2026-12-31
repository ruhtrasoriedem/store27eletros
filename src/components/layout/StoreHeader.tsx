"use client";

import Link from "next/link";
import { ShoppingBag, ShieldCheck } from "lucide-react";
import { useCart } from "@/components/cart/CartContext";
import { formatBrlFromCents } from "@/lib/catalog";

interface StoreHeaderProps {
  environment?: "test" | "production";
  showCartButton?: boolean;
}

export function StoreHeader({
  environment = "test",
  showCartButton = true,
}: StoreHeaderProps) {
  const { itemCount, subtotalCents, setDrawerOpen, hydrated } = useCart();

  return (
    <header className="sticky top-0 z-40 border-b border-hairline bg-canvas/95 backdrop-blur-md">
      <div className="mx-auto flex h-18 max-w-6xl items-center justify-between px-5 sm:px-8">
        <div className="flex items-center gap-8">
          <Link
            href="/"
            id="brand-home-link"
            className="flex items-baseline gap-2 tracking-tight text-ink"
          >
            <span className="text-xl font-bold tracking-[-0.03em]">
              Store27
            </span>
            <span className="font-mono text-[11px] font-medium uppercase tracking-[0.2em] text-ink-secondary">
              Eletros
            </span>
          </Link>

          <nav
            aria-label="Navegação principal"
            className="hidden items-center gap-6 text-sm font-medium text-ink-secondary md:flex"
          >
            <Link
              href="/#catalogo"
              className="transition-colors hover:text-ink"
            >
              Catálogo
            </Link>
            <Link
              href="/#pagamento-nativo"
              className="transition-colors hover:text-ink"
            >
              Pagamento
            </Link>
            <Link
              href="/checkout"
              className="transition-colors hover:text-ink"
            >
              Checkout
            </Link>
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {environment === "test" && (
            <span className="hidden items-center gap-1.5 rounded-full border border-amber-300/80 bg-amber-50 px-3 py-1 font-mono text-[11px] font-medium text-amber-900 sm:inline-flex">
              <ShieldCheck className="h-3.5 w-3.5" />
              Modo Teste
            </span>
          )}

          {showCartButton && (
            <button
              id="open-cart-button"
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="inline-flex items-center gap-2.5 rounded-full border border-hairline bg-card px-4 py-2 text-sm font-medium text-ink shadow-[0_1px_2px_rgba(20,20,19,0.04)] transition-all hover:border-ink/30"
              aria-label="Abrir carrinho de compras"
            >
              <ShoppingBag className="h-4 w-4 text-ink" />
              <span className="hidden sm:inline">Carrinho</span>
              <span className="font-mono text-xs text-ink-secondary">
                {hydrated && itemCount > 0
                  ? `${itemCount} · ${formatBrlFromCents(subtotalCents)}`
                  : "0"}
              </span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
