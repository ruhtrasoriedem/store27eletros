"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Minus, Plus, ShieldCheck } from "lucide-react";
import { useCart } from "@/components/cart/CartContext";
import { CardCheckoutPanel } from "@/components/checkout/CardCheckoutPanel";
import {
  formatBrlFromCents,
  FREE_SHIPPING_THRESHOLD_CENTS,
  STANDARD_SHIPPING_CENTS,
} from "@/lib/catalog";
import type { CheckoutResponsePayload, Product } from "@/types/store";

interface ExpressCheckoutClientProps {
  products: Product[];
  publicKey: string;
  environment: "test" | "production";
}

export function ExpressCheckoutClient({
  products,
  publicKey,
  environment,
}: ExpressCheckoutClientProps) {
  const router = useRouter();
  const { clearCart, addItem, setDrawerOpen } = useCart();

  const [selectedProductId, setSelectedProductId] = useState<string>(
    () => products[0]?.id ?? ""
  );
  const [quantity, setQuantity] = useState<number>(1);
  const [email, setEmail] = useState<string>("");
  const [approvedHistory, setApprovedHistory] = useState<
    Array<{ orderNumber: string; totalCents: number }>
  >([]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) ?? products[0] ?? null,
    [products, selectedProductId]
  );

  const subtotalCents = selectedProduct
    ? selectedProduct.price_cents * quantity
    : 0;
  const shippingCents =
    subtotalCents === 0 || subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS
      ? 0
      : STANDARD_SHIPPING_CENTS;
  const totalCents = subtotalCents + shippingCents;

  const checkoutItems = useMemo(
    () =>
      selectedProduct
        ? [{ productId: selectedProduct.id, quantity }]
        : [],
    [selectedProduct, quantity]
  );

  const handleSuccess = useCallback(
    (response: CheckoutResponsePayload, mode: "pay" | "pay_and_repeat") => {
      try {
        window.sessionStorage.setItem(
          `store27_order_${response.orderId}`,
          JSON.stringify(response)
        );
      } catch {
        // Ignore sessionStorage failures
      }

      if (mode === "pay_and_repeat") {
        setApprovedHistory((prev) => [
          { orderNumber: response.orderNumber, totalCents: response.totalCents },
          ...prev.slice(0, 4),
        ]);
        return;
      }

      router.push(
        `/pedido/${encodeURIComponent(response.orderId)}?token=${encodeURIComponent(response.accessToken)}`
      );
    },
    [router]
  );

  const handleSwitchToPix = useCallback(() => {
    if (!selectedProduct) return;
    clearCart();
    addItem(selectedProduct, quantity);
    setDrawerOpen(false);
    router.push("/checkout");
  }, [selectedProduct, quantity, clearCart, addItem, setDrawerOpen, router]);

  return (
    <main className="min-h-screen w-full overflow-x-hidden bg-canvas px-4 py-6 sm:px-6 sm:py-10">
      <div className="mx-auto w-full max-w-md space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-muted">
              Store27 Eletros
            </p>
            <h1 className="text-xl font-bold tracking-[-0.025em] text-ink">
              Checkout Expresso
            </h1>
          </div>
          {environment === "test" && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 font-mono text-[10px] font-medium text-amber-900">
              <ShieldCheck className="h-3 w-3" />
              Teste
            </span>
          )}
        </div>

        <section className="space-y-4 rounded-2xl border border-hairline bg-card p-4 sm:p-5">
          {/* Seletor de produto + Quantidade */}
          <div className="space-y-3">
            <div>
              <label
                htmlFor="express-product-select"
                className="block text-xs font-medium text-ink-secondary"
              >
                Produto
              </label>
              <select
                id="express-product-select"
                value={selectedProduct?.id ?? ""}
                onChange={(e) => setSelectedProductId(e.target.value)}
                className="mt-1.5 h-11 w-full rounded-xl border border-hairline bg-white px-3 text-sm text-ink outline-none transition-colors focus:border-cobalt"
              >
                {products.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name} — {formatBrlFromCents(product.price_cents)}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl border border-hairline bg-canvas px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-ink-secondary">
                  Qtd
                </span>
                <div className="inline-flex items-center rounded-lg border border-hairline bg-white">
                  <button
                    id="express-qty-minus"
                    type="button"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    aria-label="Diminuir quantidade"
                    className="px-2.5 py-1.5 text-ink-secondary hover:text-ink"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span
                    id="express-qty-value"
                    className="w-8 text-center font-mono text-sm font-semibold text-ink"
                  >
                    {quantity}
                  </span>
                  <button
                    id="express-qty-plus"
                    type="button"
                    onClick={() => setQuantity((q) => Math.min(20, q + 1))}
                    aria-label="Aumentar quantidade"
                    className="px-2.5 py-1.5 text-ink-secondary hover:text-ink"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="text-right">
                <p className="font-mono text-base font-bold text-ink">
                  {formatBrlFromCents(totalCents)}
                </p>
                <p className="font-mono text-[10px] text-ink-muted">
                  {shippingCents === 0
                    ? "Frete grátis"
                    : `+ ${formatBrlFromCents(shippingCents)} frete`}
                </p>
              </div>
            </div>
          </div>

          {/* Reaproveita integralmente Fases 5 e 6 (E-mail, Cartões Salvos, Formulário, Erros e Pagar e repetir) */}
          <CardCheckoutPanel allowSavedCards={environment === "test"}
            publicKey={publicKey}
            amountCents={totalCents}
            items={checkoutItems}
            email={email}
            onEmailChange={setEmail}
            onSuccess={handleSuccess}
            onSwitchToPix={handleSwitchToPix}
            showPayAndRepeat={true}
          />
        </section>

        {approvedHistory.length > 0 && (
          <section className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
            <p className="text-xs font-semibold text-emerald-950">
              Aprovados nesta sessão
            </p>
            <ul className="mt-2 space-y-1.5">
              {approvedHistory.map((entry) => (
                <li
                  key={entry.orderNumber}
                  className="flex items-center justify-between text-xs text-emerald-900"
                >
                  <span className="inline-flex items-center gap-1.5 font-mono">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                    {entry.orderNumber}
                  </span>
                  <span className="font-mono font-semibold">
                    {formatBrlFromCents(entry.totalCents)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </main>
  );
}
