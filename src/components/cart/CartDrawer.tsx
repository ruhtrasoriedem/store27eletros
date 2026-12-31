"use client";

import Link from "next/link";
import { ArrowRight, Minus, Plus, ShoppingBag, Trash2, X } from "lucide-react";
import { useCart } from "@/components/cart/CartContext";
import {
  formatBrlFromCents,
  FREE_SHIPPING_THRESHOLD_CENTS,
} from "@/lib/catalog";

export function CartDrawer() {
  const {
    items,
    drawerOpen,
    setDrawerOpen,
    updateQuantity,
    removeItem,
    subtotalCents,
    shippingCents,
    totalCents,
  } = useCart();

  if (!drawerOpen) return null;

  const missingForFreeShipping = Math.max(
    0,
    FREE_SHIPPING_THRESHOLD_CENTS - subtotalCents
  );
  const freeShippingProgress = Math.min(
    100,
    Math.round((subtotalCents / FREE_SHIPPING_THRESHOLD_CENTS) * 100)
  );

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Carrinho de compras"
    >
      <div
        className="fixed inset-0 bg-ink/35 backdrop-blur-[2px]"
        onClick={() => setDrawerOpen(false)}
      />

      <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-hairline bg-card shadow-2xl">
        <div className="flex items-center justify-between border-b border-hairline px-6 py-5">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="h-4 w-4 text-ink" />
            <h2 className="text-base font-semibold tracking-tight text-ink">
              Seu carrinho
            </h2>
          </div>
          <button
            id="close-cart-button"
            type="button"
            onClick={() => setDrawerOpen(false)}
            className="rounded-lg p-1.5 text-ink-secondary transition-colors hover:bg-subtle hover:text-ink"
            aria-label="Fechar carrinho"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {items.length > 0 && (
          <div className="border-b border-hairline bg-canvas px-6 py-3.5">
            <div className="flex items-center justify-between text-xs text-ink-secondary">
              {missingForFreeShipping === 0 ? (
                <span className="font-medium text-emerald-accent">
                  Frete expresso grátis liberado para este pedido.
                </span>
              ) : (
                <span>
                  Faltam{" "}
                  <strong className="font-mono text-ink">
                    {formatBrlFromCents(missingForFreeShipping)}
                  </strong>{" "}
                  para frete grátis
                </span>
              )}
              <span className="font-mono text-[11px]">{freeShippingProgress}%</span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-hairline">
              <div
                className="h-full rounded-full bg-cobalt transition-all duration-300"
                style={{ width: `${freeShippingProgress}%` }}
              />
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-subtle text-ink-secondary">
                <ShoppingBag className="h-5 w-5" />
              </div>
              <p className="mt-4 text-sm font-medium text-ink">
                Seu carrinho está vazio
              </p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-ink-secondary">
                Adicione produtos do catálogo para testar o Checkout Transparente
                via Pix, Cartão de Crédito ou Boleto.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-hairline">
              {items.map(({ product, quantity }) => (
                <li key={product.id} className="flex gap-4 py-4 first:pt-0">
                  <img
                    src={product.image_url}
                    alt={product.name}
                    className="h-20 w-24 shrink-0 rounded-lg border border-hairline bg-subtle object-cover"
                  />
                  <div className="flex min-w-0 flex-1 flex-col justify-between">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-ink">
                          {product.name}
                        </p>
                        <p className="font-mono text-[11px] text-ink-muted">
                          {product.sku}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeItem(product.id)}
                        className="rounded p-1 text-ink-muted transition-colors hover:bg-subtle hover:text-red-600"
                        aria-label={`Remover ${product.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="mt-3 flex items-center justify-between">
                      <div className="inline-flex items-center rounded-lg border border-hairline bg-canvas">
                        <button
                          type="button"
                          onClick={() => updateQuantity(product.id, quantity - 1)}
                          className="px-2 py-1 text-ink-secondary hover:text-ink"
                          aria-label="Diminuir quantidade"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="w-7 text-center font-mono text-xs font-medium text-ink">
                          {quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQuantity(product.id, quantity + 1)}
                          className="px-2 py-1 text-ink-secondary hover:text-ink"
                          aria-label="Aumentar quantidade"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>

                      <span className="font-mono text-sm font-semibold text-ink">
                        {formatBrlFromCents(product.price_cents * quantity)}
                      </span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {items.length > 0 && (
          <div className="border-t border-hairline bg-canvas px-6 py-5">
            <div className="space-y-2 text-sm">
              <div className="flex justify-between text-ink-secondary">
                <span>Subtotal</span>
                <span className="font-mono text-ink">
                  {formatBrlFromCents(subtotalCents)}
                </span>
              </div>
              <div className="flex justify-between text-ink-secondary">
                <span>Frete estimado</span>
                <span className="font-mono text-ink">
                  {shippingCents === 0 ? "Grátis" : formatBrlFromCents(shippingCents)}
                </span>
              </div>
              <div className="flex justify-between border-t border-hairline pt-2.5 text-base font-semibold text-ink">
                <span>Total</span>
                <span className="font-mono">{formatBrlFromCents(totalCents)}</span>
              </div>
            </div>

            <Link
              id="proceed-to-checkout-link"
              href="/checkout"
              onClick={() => setDrawerOpen(false)}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-cobalt px-5 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#1236be]"
            >
              <span>Finalizar no Checkout Transparente</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
            <p className="mt-2.5 text-center text-[11px] text-ink-muted">
              Valores recalculados e validados exclusivamente no servidor.
            </p>
          </div>
        )}
      </aside>
    </div>
  );
}
