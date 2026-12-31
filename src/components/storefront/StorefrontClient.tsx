"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  CreditCard,
  FileText,
  QrCode,
  ShieldCheck,
  Truck,
  X,
} from "lucide-react";
import { useCart } from "@/components/cart/CartContext";
import { CartDrawer } from "@/components/cart/CartDrawer";
import { StoreFooter } from "@/components/layout/StoreFooter";
import { StoreHeader } from "@/components/layout/StoreHeader";
import { formatBrlFromCents } from "@/lib/catalog";
import type { Product } from "@/types/store";

interface StorefrontClientProps {
  products: Product[];
  catalogSource: "supabase" | "preview";
  environment: "test" | "production";
}

export function StorefrontClient({
  products,
  catalogSource,
  environment,
}: StorefrontClientProps) {
  const { addItem } = useCart();
  const [selectedCategory, setSelectedCategory] = useState<string>("Todos");
  const [activeProduct, setActiveProduct] = useState<Product | null>(null);
  const [recentlyAddedId, setRecentlyAddedId] = useState<string | null>(null);

  const categories = useMemo(() => {
    const unique = Array.from(new Set(products.map((p) => p.category)));
    return ["Todos", ...unique];
  }, [products]);

  const filteredProducts = useMemo(() => {
    if (selectedCategory === "Todos") return products;
    return products.filter((p) => p.category === selectedCategory);
  }, [products, selectedCategory]);

  const heroProduct = products[0];

  const handleAddToCart = (product: Product) => {
    addItem(product, 1);
    setRecentlyAddedId(product.id);
    window.setTimeout(() => {
      setRecentlyAddedId((prev) => (prev === product.id ? null : prev));
    }, 1500);
  };

  return (
    <div className="flex min-h-screen flex-col">
      <StoreHeader environment={environment} />
      <CartDrawer />

      <main className="flex-1">
        {/* Editorial Hero Split */}
        <section className="border-b border-hairline bg-card">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-12 sm:px-8 lg:grid-cols-12 lg:items-center lg:gap-12 lg:py-16">
            <div className="space-y-6 lg:col-span-6">
              <p className="font-mono text-xs font-medium uppercase tracking-[0.18em] text-ink-secondary">
                Store27 Eletros · Coleção 2026
              </p>

              <h1 className="text-4xl font-bold leading-[1.08] tracking-[-0.03em] text-ink sm:text-5xl">
                Eletrônicos de precisão com pagamento transparente na própria loja.
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-ink-secondary">
                Áudio de referência, wearables em titânio e periféricos em alumínio
                CNC com entrega para todo o Brasil. Pague com Pix instantâneo,
                cartão em até 12x ou boleto bancário sem sair da Store27 Eletros.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <a
                  id="hero-explore-catalog-cta"
                  href="#catalogo"
                  className="inline-flex items-center gap-2 rounded-xl bg-cobalt px-6 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#1236be]"
                >
                  <span>Explorar catálogo</span>
                  <ArrowRight className="h-4 w-4" />
                </a>
                <Link
                  id="hero-checkout-link"
                  href="/checkout"
                  className="inline-flex items-center gap-2 rounded-xl border border-hairline bg-canvas px-6 py-3.5 text-sm font-semibold text-ink transition-colors hover:border-ink/30"
                >
                  <span>Ir para o checkout</span>
                </Link>
              </div>
            </div>

            {heroProduct && (
              <div className="lg:col-span-6">
                <div className="overflow-hidden rounded-2xl border border-hairline bg-canvas">
                  <div className="aspect-[4/3] w-full overflow-hidden bg-subtle">
                    <img
                      src={heroProduct.image_url}
                      alt={heroProduct.name}
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-muted">
                        Destaque · {heroProduct.sku}
                      </p>
                      <p className="mt-0.5 text-base font-semibold text-ink">
                        {heroProduct.name}
                      </p>
                      <p className="mt-1 font-mono text-sm font-semibold text-ink">
                        {formatBrlFromCents(heroProduct.price_cents)}
                        <span className="ml-2 font-sans text-xs font-normal text-ink-secondary">
                          ou em até 12x no cartão
                        </span>
                      </p>
                    </div>
                    <button
                      id="hero-add-featured-btn"
                      type="button"
                      onClick={() => handleAddToCart(heroProduct)}
                      className="shrink-0 rounded-xl bg-ink px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-ink/85"
                    >
                      Adicionar ao carrinho
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Minimal Trust Strip */}
        <section
          id="pagamento-nativo"
          className="border-b border-hairline bg-canvas"
        >
          <div className="mx-auto grid max-w-6xl divide-y divide-hairline px-5 sm:px-8 md:grid-cols-3 md:divide-x md:divide-y-0">
            <div className="flex items-start gap-3.5 py-6 md:pr-6">
              <QrCode className="mt-0.5 h-5 w-5 shrink-0 text-cobalt" />
              <div>
                <h2 className="text-sm font-semibold text-ink">
                  Pix instantâneo na tela
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                  QR Code dinâmico e Copia e Cola com confirmação automática via
                  webhook assinado.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3.5 py-6 md:px-6">
              <CreditCard className="mt-0.5 h-5 w-5 shrink-0 text-cobalt" />
              <div>
                <h2 className="text-sm font-semibold text-ink">
                  Cartão em até 12x tokenizado
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                  Campos PCI criptografados pelo MercadoPago.js V2 com parcelas
                  reais conforme sua conta.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3.5 py-6 md:pl-6">
              <FileText className="mt-0.5 h-5 w-5 shrink-0 text-cobalt" />
              <div>
                <h2 className="text-sm font-semibold text-ink">
                  Boleto bancário registrado
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                  Linha digitável imediata e PDF oficial integrado à API de Orders
                  do Mercado Pago.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Catalog Grid */}
        <section id="catalogo" className="mx-auto max-w-6xl px-5 py-14 sm:px-8">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.16em] text-ink-muted">
                Catálogo oficial
              </p>
              <h2 className="mt-1 text-2xl font-bold tracking-[-0.025em] text-ink sm:text-3xl">
                Equipamentos disponíveis
              </h2>
            </div>

            <div
              className="flex flex-wrap gap-2"
              role="tablist"
              aria-label="Filtrar por categoria"
            >
              {categories.map((category) => {
                const active = selectedCategory === category;
                return (
                  <button
                    key={category}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedCategory(category)}
                    className={`rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? "bg-ink text-white"
                        : "border border-hairline bg-card text-ink-secondary hover:border-ink/30 hover:text-ink"
                    }`}
                  >
                    {category}
                  </button>
                );
              })}
            </div>
          </div>

          {catalogSource === "preview" && (
            <div className="mt-6 flex items-center justify-between gap-4 rounded-xl border border-amber-300/80 bg-amber-50/80 px-4 py-3 text-xs text-amber-950">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  Catálogo em modo de pré-visualização local. Conecte o Supabase e
                  execute as migrations SQL em{" "}
                  <code className="font-mono">supabase/migrations/</code> para
                  habilitar compras com validação de estoque no banco.
                </span>
              </div>
            </div>
          )}

          <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {filteredProducts.map((product) => {
              const isAdded = recentlyAddedId === product.id;
              return (
                <article
                  key={product.id}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-hairline bg-card transition-all duration-200 hover:border-ink/25 hover:shadow-[0_12px_32px_rgba(20,20,19,0.06)]"
                >
                  <button
                    type="button"
                    onClick={() => setActiveProduct(product)}
                    className="relative aspect-[4/3] w-full overflow-hidden bg-subtle text-left"
                    aria-label={`Ver detalhes de ${product.name}`}
                  >
                    <img
                      src={product.image_url}
                      alt={product.name}
                      className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                    />
                  </button>

                  <div className="flex flex-1 flex-col p-5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-ink-muted">
                        {product.category}
                      </span>
                      <span className="font-mono text-[11px] text-ink-muted">
                        {product.sku}
                      </span>
                    </div>

                    <h3 className="mt-2 text-base font-semibold tracking-tight text-ink">
                      {product.name}
                    </h3>
                    <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-ink-secondary">
                      {product.short_description}
                    </p>

                    <div className="mt-auto pt-5">
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono text-xl font-semibold tracking-tight text-ink">
                          {formatBrlFromCents(product.price_cents)}
                        </span>
                        {product.compare_at_price_cents && (
                          <span className="font-mono text-xs text-ink-muted line-through">
                            {formatBrlFromCents(product.compare_at_price_cents)}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-ink-secondary">
                        Pix imediato · até 12x no cartão · Boleto
                      </p>

                      <div className="mt-4 flex gap-2">
                        <button
                          id={`add-to-cart-${product.slug}`}
                          type="button"
                          onClick={() => handleAddToCart(product)}
                          className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors ${
                            isAdded
                              ? "bg-emerald-accent text-white"
                              : "bg-cobalt text-white hover:bg-[#1236be]"
                          }`}
                        >
                          {isAdded ? (
                            <>
                              <Check className="h-3.5 w-3.5" />
                              <span>Adicionado</span>
                            </>
                          ) : (
                            <span>Adicionar</span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveProduct(product)}
                          className="rounded-xl border border-hairline bg-canvas px-3.5 py-2.5 text-xs font-medium text-ink transition-colors hover:border-ink/30"
                        >
                          Detalhes
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          <div className="mt-12 flex flex-col items-start justify-between gap-4 rounded-2xl border border-hairline bg-card px-6 py-5 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <Truck className="h-5 w-5 shrink-0 text-cobalt" />
              <div>
                <p className="text-sm font-semibold text-ink">
                  Frete grátis acima de R$ 499,00 para todo o Brasil
                </p>
                <p className="text-xs text-ink-secondary">
                  Todos os pedidos têm cálculo de total e estoque validados
                  exclusivamente no servidor antes do pagamento.
                </p>
              </div>
            </div>
            <Link
              href="/checkout"
              className="shrink-0 text-xs font-semibold text-cobalt hover:underline"
            >
              Abrir Checkout Transparente →
            </Link>
          </div>
        </section>
      </main>

      {/* Product Detail Modal */}
      {activeProduct && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={activeProduct.name}
        >
          <div
            className="fixed inset-0 bg-ink/40 backdrop-blur-[2px]"
            onClick={() => setActiveProduct(null)}
          />
          <div className="relative z-10 max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-hairline bg-card shadow-2xl">
            <button
              type="button"
              onClick={() => setActiveProduct(null)}
              className="absolute right-4 top-4 z-10 rounded-full border border-hairline bg-card/90 p-2 text-ink-secondary hover:text-ink"
              aria-label="Fechar detalhes"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="aspect-[16/10] w-full bg-subtle">
              <img
                src={activeProduct.image_url}
                alt={activeProduct.name}
                className="h-full w-full object-cover"
              />
            </div>

            <div className="space-y-5 p-6 sm:p-8">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.15em] text-ink-muted">
                  {activeProduct.category} · {activeProduct.sku}
                </p>
                <h3 className="mt-1 text-2xl font-bold tracking-tight text-ink">
                  {activeProduct.name}
                </h3>
                <p className="mt-2.5 text-sm leading-relaxed text-ink-secondary">
                  {activeProduct.description}
                </p>
              </div>

              {Object.keys(activeProduct.specs).length > 0 && (
                <div className="rounded-xl border border-hairline bg-canvas p-4">
                  <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-muted">
                    Especificações técnicas
                  </p>
                  <dl className="mt-3 divide-y divide-hairline text-sm">
                    {Object.entries(activeProduct.specs).map(([label, val]) => (
                      <div
                        key={label}
                        className="flex items-center justify-between gap-4 py-2 first:pt-0 last:pb-0"
                      >
                        <dt className="text-ink-secondary">{label}</dt>
                        <dd className="text-right font-mono text-xs font-medium text-ink">
                          {val}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}

              <div className="flex flex-col gap-3 border-t border-hairline pt-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <span className="font-mono text-2xl font-bold text-ink">
                    {formatBrlFromCents(activeProduct.price_cents)}
                  </span>
                  <p className="text-xs text-ink-secondary">
                    Em estoque ({activeProduct.stock_quantity} un.) · Pix, até 12x
                    ou Boleto
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    handleAddToCart(activeProduct);
                    setActiveProduct(null);
                  }}
                  className="rounded-xl bg-cobalt px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1236be]"
                >
                  Adicionar ao carrinho
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <StoreFooter />
    </div>
  );
}
