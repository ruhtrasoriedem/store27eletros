"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, Minus, Plus, ShieldCheck } from "lucide-react";
import { useCart } from "@/components/cart/CartContext";
import { CardCheckoutPanel } from "@/components/checkout/CardCheckoutPanel";
import { MercadoPagoSecurityScript } from "@/components/checkout/MercadoPagoSecurityScript";
import {
  BRAZIL_STATES,
  digitsOnly,
  formatBrlFromCents,
  FREE_SHIPPING_THRESHOLD_CENTS,
  isValidCnpj,
  isValidCpf,
  STANDARD_SHIPPING_CENTS,
} from "@/lib/catalog";
import type {
  CheckoutPayerInput,
  CheckoutResponsePayload,
  Product,
} from "@/types/store";

interface ExpressCheckoutClientProps {
  products: Product[];
  publicKey: string;
  environment: "test" | "production";
}

function formatDoc(value: string, type: "CPF" | "CNPJ"): string {
  const d = digitsOnly(value);
  if (type === "CPF") {
    return d
      .slice(0, 11)
      .replace(/(\d{3})(\d)/, "$1.$2")
      .replace(/(\d{3})(\d)/, "$1.$2")
      .replace(/(\d{3})(\d{1,2})$/, "$1-$2");
  }
  return d
    .slice(0, 14)
    .replace(/(\d{2})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1.$2")
    .replace(/(\d{3})(\d)/, "$1/$2")
    .replace(/(\d{4})(\d{1,2})$/, "$1-$2");
}

function formatCep(value: string): string {
  return digitsOnly(value)
    .slice(0, 8)
    .replace(/^(\d{5})(\d)/, "$1-$2");
}

function formatPhone(value: string): string {
  const d = digitsOnly(value).slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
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
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState<string>("");
  const [identificationType, setIdentificationType] = useState<"CPF" | "CNPJ">(
    "CPF"
  );
  const [identificationNumber, setIdentificationNumber] = useState("");
  const [phone, setPhone] = useState("");
  const [zipCode, setZipCode] = useState("");
  const [streetName, setStreetName] = useState("");
  const [streetNumber, setStreetNumber] = useState("");
  const [neighborhood, setNeighborhood] = useState("");
  const [city, setCity] = useState("");
  const [stateUf, setStateUf] = useState("");
  const [cepLoading, setCepLoading] = useState(false);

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

  const handleLookupCep = useCallback(async (rawCep: string) => {
    const cleanCep = digitsOnly(rawCep);
    if (cleanCep.length !== 8) return;
    setCepLoading(true);
    try {
      const response = await fetch(`https://viacep.com.br/ws/${cleanCep}/json/`);
      if (!response.ok) return;
      const data = (await response.json()) as {
        erro?: boolean;
        logradouro?: string;
        bairro?: string;
        localidade?: string;
        uf?: string;
      };
      if (data.erro) return;
      if (data.logradouro) setStreetName(data.logradouro);
      if (data.bairro) setNeighborhood(data.bairro);
      if (data.localidade) setCity(data.localidade);
      if (
        data.uf &&
        (BRAZIL_STATES as readonly string[]).includes(data.uf.toUpperCase())
      ) {
        setStateUf(data.uf.toUpperCase());
      }
    } catch {
      // Manual input remains functional
    } finally {
      setCepLoading(false);
    }
  }, []);

  const payerInput = useMemo<CheckoutPayerInput>(
    () => ({
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      email: email.trim().toLowerCase(),
      identificationType,
      identificationNumber: digitsOnly(identificationNumber),
      ...(phone.trim() ? { phone: digitsOnly(phone) } : {}),
      address: {
        zipCode: digitsOnly(zipCode),
        streetName: streetName.trim(),
        streetNumber: streetNumber.trim() || "S/N",
        neighborhood: neighborhood.trim(),
        city: city.trim(),
        state: stateUf.trim().toUpperCase(),
      },
    }),
    [
      firstName,
      lastName,
      email,
      identificationType,
      identificationNumber,
      phone,
      zipCode,
      streetName,
      streetNumber,
      neighborhood,
      city,
      stateUf,
    ]
  );

  const validatePayer = useCallback((): string | null => {
    if (firstName.trim().length < 2) return "Informe o nome do comprador.";
    if (lastName.trim().length < 2) return "Informe o sobrenome do comprador.";
    if (!email.trim().includes("@")) return "Informe um e-mail válido.";
    const cleanDoc = digitsOnly(identificationNumber);
    if (identificationType === "CPF" && !isValidCpf(cleanDoc)) {
      return "Informe um CPF válido.";
    }
    if (identificationType === "CNPJ" && !isValidCnpj(cleanDoc)) {
      return "Informe um CNPJ válido.";
    }
    const cleanPhone = digitsOnly(phone);
    if (cleanPhone.length < 10 || cleanPhone.length > 13) {
      return "Informe um telefone válido com DDD.";
    }
    if (digitsOnly(zipCode).length !== 8) return "Informe um CEP válido.";
    if (streetName.trim().length < 2) return "Informe a rua/avenida.";
    if (!streetNumber.trim()) return "Informe o número do endereço.";
    if (neighborhood.trim().length < 2) return "Informe o bairro.";
    if (city.trim().length < 2) return "Informe a cidade.";
    if (!(BRAZIL_STATES as readonly string[]).includes(stateUf.trim().toUpperCase())) {
      return "Selecione a UF.";
    }
    return null;
  }, [
    firstName,
    lastName,
    email,
    identificationType,
    identificationNumber,
    phone,
    zipCode,
    streetName,
    streetNumber,
    neighborhood,
    city,
    stateUf,
  ]);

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
      <MercadoPagoSecurityScript view="checkout" />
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

          {/* Dados do comprador e entrega */}
          <div className="space-y-3 border-t border-hairline pt-4">
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                autoComplete="given-name"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="Nome"
                className="h-10 w-full rounded-xl border border-hairline bg-white px-3 text-sm text-ink outline-none focus:border-cobalt"
              />
              <input
                type="text"
                autoComplete="family-name"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Sobrenome"
                className="h-10 w-full rounded-xl border border-hairline bg-white px-3 text-sm text-ink outline-none focus:border-cobalt"
              />
            </div>

            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="E-mail do comprador"
              className="h-10 w-full rounded-xl border border-hairline bg-white px-3 text-sm text-ink outline-none focus:border-cobalt"
            />

            <div className="grid grid-cols-3 gap-2.5">
              <select
                value={identificationType}
                onChange={(e) => {
                  const next = e.target.value as "CPF" | "CNPJ";
                  setIdentificationType(next);
                  setIdentificationNumber((curr) => formatDoc(curr, next));
                }}
                className="h-10 rounded-xl border border-hairline bg-white px-2.5 text-sm text-ink outline-none focus:border-cobalt"
              >
                <option value="CPF">CPF</option>
                <option value="CNPJ">CNPJ</option>
              </select>
              <input
                type="text"
                inputMode="numeric"
                value={identificationNumber}
                onChange={(e) =>
                  setIdentificationNumber(formatDoc(e.target.value, identificationType))
                }
                placeholder={
                  identificationType === "CPF" ? "000.000.000-00" : "00.000.000/0000-00"
                }
                className="col-span-2 h-10 w-full rounded-xl border border-hairline bg-white px-3 font-mono text-sm text-ink outline-none focus:border-cobalt"
              />
            </div>

            <input
              type="tel"
              autoComplete="tel-national"
              value={phone}
              onChange={(e) => setPhone(formatPhone(e.target.value))}
              placeholder="WhatsApp / Telefone (11) 99999-9999"
              className="h-10 w-full rounded-xl border border-hairline bg-white px-3 font-mono text-sm text-ink outline-none focus:border-cobalt"
            />

            <div className="grid grid-cols-3 gap-2.5">
              <div className="relative">
                <input
                  type="text"
                  inputMode="numeric"
                  value={zipCode}
                  onChange={(e) => {
                    const formatted = formatCep(e.target.value);
                    setZipCode(formatted);
                    if (digitsOnly(formatted).length === 8) {
                      void handleLookupCep(formatted);
                    }
                  }}
                  placeholder="CEP"
                  className="h-10 w-full rounded-xl border border-hairline bg-white px-3 font-mono text-sm text-ink outline-none focus:border-cobalt"
                />
                {cepLoading && (
                  <Loader2 className="absolute right-2.5 top-2.5 h-4 w-4 animate-spin text-ink-muted" />
                )}
              </div>
              <input
                type="text"
                value={streetName}
                onChange={(e) => setStreetName(e.target.value)}
                placeholder="Rua / Avenida"
                className="col-span-2 h-10 w-full rounded-xl border border-hairline bg-white px-3 text-sm text-ink outline-none focus:border-cobalt"
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <input
                type="text"
                value={streetNumber}
                onChange={(e) => setStreetNumber(e.target.value)}
                placeholder="Número"
                className="h-10 w-full rounded-xl border border-hairline bg-white px-3 font-mono text-sm text-ink outline-none focus:border-cobalt"
              />
              <input
                type="text"
                value={neighborhood}
                onChange={(e) => setNeighborhood(e.target.value)}
                placeholder="Bairro"
                className="col-span-2 h-10 w-full rounded-xl border border-hairline bg-white px-3 text-sm text-ink outline-none focus:border-cobalt"
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Cidade"
                className="col-span-2 h-10 w-full rounded-xl border border-hairline bg-white px-3 text-sm text-ink outline-none focus:border-cobalt"
              />
              <select
                value={stateUf}
                onChange={(e) => setStateUf(e.target.value)}
                className="h-10 rounded-xl border border-hairline bg-white px-2 font-mono text-sm text-ink outline-none focus:border-cobalt"
              >
                <option value="">UF</option>
                {BRAZIL_STATES.map((uf) => (
                  <option key={uf} value={uf}>
                    {uf}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="border-t border-hairline pt-4">
            <CardCheckoutPanel
              allowSavedCards={environment === "test"}
              publicKey={publicKey}
              amountCents={totalCents}
              items={checkoutItems}
              email={email}
              onEmailChange={setEmail}
              payer={payerInput}
              validateBeforeSubmit={validatePayer}
              stateUf={stateUf || undefined}
              hideEmailField={true}
              autoFocusCardNumber={false}
              onSuccess={handleSuccess}
              onSwitchToPix={handleSwitchToPix}
              showPayAndRepeat={true}
            />
          </div>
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
