"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CreditCard,
  FileText,
  Loader2,
  Lock,
  QrCode,
  ShieldCheck,
  ShoppingBag,
} from "lucide-react";
import { useCart } from "@/components/cart/CartContext";
import { CardCheckoutPanel } from "@/components/checkout/CardCheckoutPanel";
import {
  getMercadoPagoDeviceSessionId,
  MercadoPagoSecurityScript,
} from "@/components/checkout/MercadoPagoSecurityScript";
import { StoreFooter } from "@/components/layout/StoreFooter";
import { StoreHeader } from "@/components/layout/StoreHeader";
import {
  BRAZIL_STATES,
  digitsOnly,
  formatBrlFromCents,
  isValidCnpj,
  isValidCpf,
} from "@/lib/catalog";
import type {
  CheckoutPayerInput,
  CheckoutPaymentMethod,
  CheckoutRequestPayload,
  CheckoutResponsePayload,
} from "@/types/store";

interface CheckoutClientProps {
  publicKey: string;
  environment: "test" | "production";
}

function formatCpfCnpjInput(value: string, type: "CPF" | "CNPJ"): string {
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

function formatCepInput(value: string): string {
  const d = digitsOnly(value).slice(0, 8);
  return d.replace(/^(\d{5})(\d)/, "$1-$2");
}

function formatPhoneInput(value: string): string {
  const d = digitsOnly(value).slice(0, 11);
  if (d.length <= 2) return d;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) {
    return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  }
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

function focusElementById(elementId: string): void {
  if (typeof document === "undefined") return;
  const el = document.getElementById(elementId);
  if (el) {
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.focus();
  }
}

export function CheckoutClient({
  publicKey,
  environment,
}: CheckoutClientProps) {
  const router = useRouter();
  const { items, hydrated, subtotalCents, shippingCents, totalCents, clearCart } =
    useCart();

  // Payment method selection (credit_card, pix, boleto share buyer & address)
  const [paymentMethod, setPaymentMethod] =
    useState<CheckoutPaymentMethod>("credit_card");

  // Buyer & address fields (shared across credit_card, Pix, and Boleto)
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [identificationType, setIdentificationType] = useState<"CPF" | "CNPJ">(
    "CPF"
  );
  const [identificationNumber, setIdentificationNumber] = useState("");
  const [phone, setPhone] = useState("");

  const [zipCode, setZipCode] = useState("");
  const [streetName, setStreetName] = useState("");
  const [streetNumber, setStreetNumber] = useState("");
  const [complement, setComplement] = useState("");
  const [neighborhood, setNeighborhood] = useState("");
  const [city, setCity] = useState("");
  const [stateUf, setStateUf] = useState<string>("");
  const [cepLoading, setCepLoading] = useState(false);

  // Submission state for Pix / Boleto
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const idempotencyKeyRef = useRef<string>("");

  useEffect(() => {
    idempotencyKeyRef.current = crypto.randomUUID();
  }, [paymentMethod, totalCents]);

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

  const cartItemPayload = useMemo(
    () =>
      items.map((entry) => ({
        productId: entry.product.id,
        quantity: entry.quantity,
      })),
    [items]
  );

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
        complement: complement.trim(),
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
      complement,
      neighborhood,
      city,
      stateUf,
    ]
  );

  const validatePayerAndAddress = useCallback((): string | null => {
    if (firstName.trim().length < 2) {
      focusElementById("payer-first-name");
      return "Informe seu nome.";
    }
    if (lastName.trim().length < 2) {
      focusElementById("payer-last-name");
      return "Informe seu sobrenome.";
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      focusElementById("payer-email");
      return "Informe um e-mail válido.";
    }
    const cleanDoc = digitsOnly(identificationNumber);
    if (identificationType === "CPF" && !isValidCpf(cleanDoc)) {
      focusElementById("payer-doc-number");
      return "Informe um CPF válido.";
    }
    if (identificationType === "CNPJ" && !isValidCnpj(cleanDoc)) {
      focusElementById("payer-doc-number");
      return "Informe um CNPJ válido.";
    }
    const cleanPhone = digitsOnly(phone);
    if (cleanPhone.length < 10 || cleanPhone.length > 13) {
      focusElementById("payer-phone");
      return "Informe um telefone/WhatsApp válido com DDD.";
    }
    if (digitsOnly(zipCode).length !== 8) {
      focusElementById("address-zip");
      return "Informe um CEP válido com 8 dígitos.";
    }
    if (streetName.trim().length < 2) {
      focusElementById("address-street");
      return "Informe a rua ou avenida.";
    }
    if (!streetNumber.trim()) {
      focusElementById("address-number");
      return "Informe o número do endereço.";
    }
    if (neighborhood.trim().length < 2) {
      focusElementById("address-neighborhood");
      return "Informe o bairro.";
    }
    if (city.trim().length < 2) {
      focusElementById("address-city");
      return "Informe a cidade.";
    }
    if (!(BRAZIL_STATES as readonly string[]).includes(stateUf.trim().toUpperCase())) {
      focusElementById("address-state");
      return "Selecione o estado (UF).";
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

  const handleOrderApprovedRedirect = useCallback(
    (data: CheckoutResponsePayload) => {
      try {
        window.sessionStorage.setItem(
          `store27_order_${data.orderId}`,
          JSON.stringify(data)
        );
      } catch {
        // Ignore sessionStorage failures
      }
      clearCart();
      router.push(
        `/pedido/${encodeURIComponent(data.orderId)}?token=${encodeURIComponent(data.accessToken)}`
      );
    },
    [clearCart, router]
  );

  const canSubmitNonCard = useMemo(
    () => items.length > 0 && !submitting,
    [items.length, submitting]
  );

  const handleNonCardSubmit = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    if (paymentMethod === "credit_card") return;
    setFormError(null);

    if (items.length === 0) {
      setFormError("Seu carrinho está vazio.");
      return;
    }

    const validationError = validatePayerAndAddress();
    if (validationError) {
      setFormError(validationError);
      return;
    }

    setSubmitting(true);
    try {
      const activeIdempotencyKey =
        idempotencyKeyRef.current || crypto.randomUUID();
      idempotencyKeyRef.current = activeIdempotencyKey;
      const deviceId = getMercadoPagoDeviceSessionId();

      const checkoutPayload: CheckoutRequestPayload & { deviceId?: string } = {
        idempotencyKey: activeIdempotencyKey,
        ...(deviceId ? { deviceId } : {}),
        items: cartItemPayload,
        paymentMethod,
        payer: payerInput,
      };

      const response = await fetch("/api/mercadopago/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Idempotency-Key": activeIdempotencyKey,
          ...(deviceId ? { "X-Meli-Session-Id": deviceId } : {}),
        },
        body: JSON.stringify(checkoutPayload),
      });

      const data = (await response.json()) as CheckoutResponsePayload & {
        error?: string;
        issues?: Array<{ path: string; message: string }>;
      };

      if (!response.ok) {
        idempotencyKeyRef.current = crypto.randomUUID();
        const detail = data.issues?.[0]?.message || data.error;
        throw new Error(detail || "Não foi possível processar seu pagamento.");
      }

      handleOrderApprovedRedirect(data);
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : "Erro inesperado ao finalizar o pedido."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden">
      <MercadoPagoSecurityScript view="checkout" />
      <StoreHeader environment={environment} showCartButton={false} />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-8 sm:py-10">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary transition-colors hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Voltar ao catálogo</span>
            </Link>
            <h1 className="mt-2 text-2xl font-bold tracking-[-0.03em] text-ink sm:text-3xl">
              Checkout Transparente
            </h1>
          </div>

          <div className="inline-flex items-center gap-2 rounded-xl border border-hairline bg-card px-3.5 py-2 text-xs text-ink-secondary">
            <Lock className="h-4 w-4 text-emerald-accent" />
            <span>Pagamento seguro dentro da loja</span>
          </div>
        </div>

        {environment === "test" && (
          <div className="mb-6 flex items-start gap-3 rounded-xl border border-amber-300/80 bg-amber-50 px-4 py-3 text-xs text-amber-950">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <p className="leading-relaxed">
              <strong>Ambiente de Teste ativo:</strong> utilize apenas credenciais
              e cartões de teste do Mercado Pago.
            </p>
          </div>
        )}

        {hydrated && items.length === 0 ? (
          <div className="rounded-2xl border border-hairline bg-card p-10 text-center sm:p-12">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-subtle text-ink-secondary">
              <ShoppingBag className="h-5 w-5" />
            </div>
            <h2 className="mt-4 text-lg font-semibold text-ink">
              Seu carrinho está vazio
            </h2>
            <p className="mx-auto mt-1 max-w-md text-sm text-ink-secondary">
              Escolha um ou mais equipamentos no catálogo da Store27 Eletros para
              concluir sua compra.
            </p>
            <Link
              href="/#catalogo"
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-cobalt px-6 py-3 text-sm font-semibold text-white hover:bg-[#1236be]"
            >
              Ver produtos disponíveis
            </Link>
          </div>
        ) : (
          <div className="grid gap-8 lg:grid-cols-12 lg:items-start">
            {/* Left column: Buyer details, Shipping address, Payment method */}
            <div className="space-y-6 lg:col-span-7">
              {/* 1. Dados do comprador */}
              <section className="rounded-2xl border border-hairline bg-card p-5 sm:p-6">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold tracking-tight text-ink">
                    1. Dados do comprador
                  </h2>
                  <span className="font-mono text-[11px] text-ink-muted">
                    Sem cadastro
                  </span>
                </div>

                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="payer-first-name"
                      className="block text-xs font-medium text-ink-secondary"
                    >
                      Nome
                    </label>
                    <input
                      id="payer-first-name"
                      type="text"
                      autoComplete="given-name"
                      required
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder="Ex.: Mariana"
                      className="mt-1.5 h-11 w-full rounded-xl border border-hairline bg-white px-3.5 text-sm text-ink outline-none transition-colors focus:border-cobalt"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="payer-last-name"
                      className="block text-xs font-medium text-ink-secondary"
                    >
                      Sobrenome
                    </label>
                    <input
                      id="payer-last-name"
                      type="text"
                      autoComplete="family-name"
                      required
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      placeholder="Ex.: Silva"
                      className="mt-1.5 h-11 w-full rounded-xl border border-hairline bg-white px-3.5 text-sm text-ink outline-none transition-colors focus:border-cobalt"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="payer-email"
                      className="block text-xs font-medium text-ink-secondary"
                    >
                      E-mail
                    </label>
                    <input
                      id="payer-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="cliente@exemplo.com.br"
                      className="mt-1.5 h-11 w-full rounded-xl border border-hairline bg-white px-3.5 text-sm text-ink outline-none transition-colors focus:border-cobalt"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="payer-doc-type"
                      className="block text-xs font-medium text-ink-secondary"
                    >
                      Documento
                    </label>
                    <select
                      id="payer-doc-type"
                      value={identificationType}
                      onChange={(e) => {
                        const nextType = e.target.value as "CPF" | "CNPJ";
                        setIdentificationType(nextType);
                        setIdentificationNumber((curr) =>
                          formatCpfCnpjInput(curr, nextType)
                        );
                      }}
                      className="mt-1.5 h-11 w-full rounded-xl border border-hairline bg-white px-3.5 text-sm text-ink outline-none transition-colors focus:border-cobalt"
                    >
                      <option value="CPF">CPF</option>
                      <option value="CNPJ">CNPJ</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="payer-doc-number"
                      className="block text-xs font-medium text-ink-secondary"
                    >
                      Número do {identificationType}
                    </label>
                    <input
                      id="payer-doc-number"
                      type="text"
                      inputMode="numeric"
                      required
                      value={identificationNumber}
                      onChange={(e) =>
                        setIdentificationNumber(
                          formatCpfCnpjInput(e.target.value, identificationType)
                        )
                      }
                      placeholder={
                        identificationType === "CPF"
                          ? "000.000.000-00"
                          : "00.000.000/0000-00"
                      }
                      className="mt-1.5 h-11 w-full rounded-xl border border-hairline bg-white px-3.5 font-mono text-sm text-ink outline-none transition-colors focus:border-cobalt"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="payer-phone"
                      className="block text-xs font-medium text-ink-secondary"
                    >
                      WhatsApp / Telefone com DDD
                    </label>
                    <input
                      id="payer-phone"
                      type="tel"
                      autoComplete="tel-national"
                      required
                      value={phone}
                      onChange={(e) => setPhone(formatPhoneInput(e.target.value))}
                      placeholder="(11) 99999-9999"
                      className="mt-1.5 h-11 w-full rounded-xl border border-hairline bg-white px-3.5 font-mono text-sm text-ink outline-none transition-colors focus:border-cobalt"
                    />
                  </div>
                </div>
              </section>

              {/* 2. Endereço de entrega e cobrança */}
              <section className="rounded-2xl border border-hairline bg-card p-5 sm:p-6">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold tracking-tight text-ink">
                    2. Endereço de entrega
                  </h2>
                  <span className="font-mono text-[11px] text-ink-muted">
                    Busca automática por CEP
                  </span>
                </div>

                <div className="mt-4 grid gap-4 sm:grid-cols-6">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="address-zip"
                      className="block text-xs font-medium text-ink-secondary"
                    >
                      CEP
                    </label>
                    <div className="relative mt-1.5">
                      <input
                        id="address-zip"
                        type="text"
                        inputMode="numeric"
                        autoComplete="postal-code"
                        required
                        value={zipCode}
                        onChange={(e) => {
                          const formatted = formatCepInput(e.target.value);
                          setZipCode(formatted);
                          if (digitsOnly(formatted).length === 8) {
                            void handleLookupCep(formatted);
                          }
                        }}
                        placeholder="01310-100"
                        className="h-11 w-full rounded-xl border border-hairline bg-white px-3.5 font-mono text-sm text-ink outline-none transition-colors focus:border-cobalt"
                      />
                      {cepLoading && (
                        <Loader2 className="absolute right-3 top-3 h-4 w-4 animate-spin text-ink-muted" />
                      )}
                    </div>
                  </div>

                  <div className="sm:col-span-4">
                    <label
                      htmlFor="address-street"
                      className="block text-xs font-medium text-ink-secondary"
                    >
                      Rua / Avenida
                    </label>
                    <input
                      id="address-street"
                      type="text"
                      autoComplete="address-line1"
                      required
                      value={streetName}
                      onChange={(e) => setStreetName(e.target.value)}
                      placeholder="Av. Paulista"
                      className="mt-1.5 h-11 w-full rounded-xl border border-hairline bg-white px-3.5 text-sm text-ink outline-none transition-colors focus:border-cobalt"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="address-number"
                      className="block text-xs font-medium text-ink-secondary"
                    >
                      Número
                    </label>
                    <input
                      id="address-number"
                      type="text"
                      required
                      value={streetNumber}
                      onChange={(e) => setStreetNumber(e.target.value)}
                      placeholder="1000"
                      className="mt-1.5 h-11 w-full rounded-xl border border-hairline bg-white px-3.5 font-mono text-sm text-ink outline-none transition-colors focus:border-cobalt"
                    />
                  </div>

                  <div className="sm:col-span-4">
                    <label
                      htmlFor="address-complement"
                      className="block text-xs font-medium text-ink-secondary"
                    >
                      Complemento (opcional)
                    </label>
                    <input
                      id="address-complement"
                      type="text"
                      autoComplete="address-line2"
                      value={complement}
                      onChange={(e) => setComplement(e.target.value)}
                      placeholder="Apto 101"
                      className="mt-1.5 h-11 w-full rounded-xl border border-hairline bg-white px-3.5 text-sm text-ink outline-none transition-colors focus:border-cobalt"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="address-neighborhood"
                      className="block text-xs font-medium text-ink-secondary"
                    >
                      Bairro
                    </label>
                    <input
                      id="address-neighborhood"
                      type="text"
                      required
                      value={neighborhood}
                      onChange={(e) => setNeighborhood(e.target.value)}
                      placeholder="Bela Vista"
                      className="mt-1.5 h-11 w-full rounded-xl border border-hairline bg-white px-3.5 text-sm text-ink outline-none transition-colors focus:border-cobalt"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label
                      htmlFor="address-city"
                      className="block text-xs font-medium text-ink-secondary"
                    >
                      Cidade
                    </label>
                    <input
                      id="address-city"
                      type="text"
                      autoComplete="address-level2"
                      required
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="São Paulo"
                      className="mt-1.5 h-11 w-full rounded-xl border border-hairline bg-white px-3.5 text-sm text-ink outline-none transition-colors focus:border-cobalt"
                    />
                  </div>

                  <div className="sm:col-span-1">
                    <label
                      htmlFor="address-state"
                      className="block text-xs font-medium text-ink-secondary"
                    >
                      UF
                    </label>
                    <select
                      id="address-state"
                      value={stateUf}
                      onChange={(e) => setStateUf(e.target.value)}
                      className="mt-1.5 h-11 w-full rounded-xl border border-hairline bg-white px-2 font-mono text-sm text-ink outline-none transition-colors focus:border-cobalt"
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
              </section>

              {/* 3. Forma de pagamento */}
              <section className="rounded-2xl border border-hairline bg-card p-5 sm:p-6">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold tracking-tight text-ink">
                    3. Forma de pagamento
                  </h2>
                  <span className="font-mono text-[11px] text-ink-muted">
                    Mercado Pago
                  </span>
                </div>

                {/* Method selector tabs */}
                <div
                  className="mt-4 grid grid-cols-3 gap-2"
                  role="tablist"
                  aria-label="Escolha o meio de pagamento"
                >
                  <button
                    id="tab-payment-credit-card"
                    type="button"
                    role="tab"
                    aria-selected={paymentMethod === "credit_card"}
                    onClick={() => {
                      setFormError(null);
                      setPaymentMethod("credit_card");
                    }}
                    className={`flex flex-col items-center gap-1 rounded-xl border px-2.5 py-3 text-xs font-semibold transition-all ${
                      paymentMethod === "credit_card"
                        ? "border-cobalt bg-cobalt/5 text-cobalt"
                        : "border-hairline bg-canvas text-ink-secondary hover:border-ink/30 hover:text-ink"
                    }`}
                  >
                    <CreditCard className="h-5 w-5" />
                    <span>Cartão</span>
                    <span className="text-[10px] font-normal opacity-80">
                      Até 12x
                    </span>
                  </button>

                  <button
                    id="tab-payment-pix"
                    type="button"
                    role="tab"
                    aria-selected={paymentMethod === "pix"}
                    onClick={() => {
                      setFormError(null);
                      setPaymentMethod("pix");
                    }}
                    className={`flex flex-col items-center gap-1 rounded-xl border px-2.5 py-3 text-xs font-semibold transition-all ${
                      paymentMethod === "pix"
                        ? "border-cobalt bg-cobalt/5 text-cobalt"
                        : "border-hairline bg-canvas text-ink-secondary hover:border-ink/30 hover:text-ink"
                    }`}
                  >
                    <QrCode className="h-5 w-5" />
                    <span>Pix</span>
                    <span className="text-[10px] font-normal opacity-80">
                      Imediato
                    </span>
                  </button>

                  <button
                    id="tab-payment-boleto"
                    type="button"
                    role="tab"
                    aria-selected={paymentMethod === "boleto"}
                    onClick={() => {
                      setFormError(null);
                      setPaymentMethod("boleto");
                    }}
                    className={`flex flex-col items-center gap-1 rounded-xl border px-2.5 py-3 text-xs font-semibold transition-all ${
                      paymentMethod === "boleto"
                        ? "border-cobalt bg-cobalt/5 text-cobalt"
                        : "border-hairline bg-canvas text-ink-secondary hover:border-ink/30 hover:text-ink"
                    }`}
                  >
                    <FileText className="h-5 w-5" />
                    <span>Boleto</span>
                    <span className="text-[10px] font-normal opacity-80">
                      3 dias
                    </span>
                  </button>
                </div>

                {/* Credit Card: standard Checkout Transparente without 3DS challenge */}
                {paymentMethod === "credit_card" && (
                  <div className="mt-5">
                    <CardCheckoutPanel
                      allowSavedCards={environment === "test"}
                      publicKey={publicKey}
                      amountCents={totalCents}
                      items={cartItemPayload}
                      email={email}
                      onEmailChange={setEmail}
                      payer={payerInput}
                      validateBeforeSubmit={validatePayerAndAddress}
                      stateUf={stateUf || undefined}
                      hideEmailField={true}
                      autoFocusCardNumber={false}
                      onSuccess={(res) => handleOrderApprovedRedirect(res)}
                      onSwitchToPix={() => setPaymentMethod("pix")}
                    />
                  </div>
                )}

                {/* Pix & Boleto */}
                {paymentMethod !== "credit_card" && (
                  <form
                    id="store27-checkout-form"
                    onSubmit={handleNonCardSubmit}
                    className="mt-5 space-y-5"
                  >
                    {paymentMethod === "pix" && (
                      <div className="rounded-xl border border-hairline bg-canvas p-4 text-sm text-ink-secondary">
                        <p className="font-semibold text-ink">
                          Pagamento instantâneo via Pix
                        </p>
                        <p className="mt-1 text-xs leading-relaxed">
                          Ao confirmar, geramos o <strong>QR Code</strong> e o
                          código <strong>Pix Copia e Cola</strong> diretamente na
                          próxima tela, com validade de 30 minutos.
                        </p>
                      </div>
                    )}

                    {paymentMethod === "boleto" && (
                      <div className="rounded-xl border border-hairline bg-canvas p-4 text-sm text-ink-secondary">
                        <p className="font-semibold text-ink">
                          Boleto bancário registrado
                        </p>
                        <p className="mt-1 text-xs leading-relaxed">
                          Emitido com vencimento em 3 dias, linha digitável para
                          cópia imediata e link oficial do PDF.
                        </p>
                      </div>
                    )}

                    {formError && (
                      <div
                        role="alert"
                        className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800"
                      >
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>{formError}</span>
                      </div>
                    )}

                    <button
                      id="submit-checkout-button"
                      type="submit"
                      disabled={!canSubmitNonCard}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-cobalt px-6 py-4 text-sm font-semibold text-white transition-colors hover:bg-[#1236be] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Processando...</span>
                        </>
                      ) : (
                        <>
                          <Lock className="h-4 w-4" />
                          <span>
                            {paymentMethod === "pix"
                              ? `Gerar Pix de ${formatBrlFromCents(totalCents)}`
                              : `Gerar Boleto de ${formatBrlFromCents(totalCents)}`}
                          </span>
                        </>
                      )}
                    </button>
                  </form>
                )}
              </section>
            </div>

            {/* Right column: Sticky Order Summary */}
            <aside className="rounded-2xl border border-hairline bg-card p-5 sm:p-6 lg:sticky lg:top-24 lg:col-span-5">
              <h2 className="text-base font-semibold tracking-tight text-ink">
                Resumo do pedido
              </h2>

              <ul className="mt-5 divide-y divide-hairline">
                {items.map(({ product, quantity }) => (
                  <li key={product.id} className="flex gap-3.5 py-3.5 first:pt-0">
                    <img
                      src={product.image_url}
                      alt={product.name}
                      className="h-14 w-16 shrink-0 rounded-lg border border-hairline bg-subtle object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-ink">
                        {product.name}
                      </p>
                      <p className="font-mono text-[11px] text-ink-muted">
                        Qtd: {quantity} · {formatBrlFromCents(product.price_cents)}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-sm font-semibold text-ink">
                      {formatBrlFromCents(product.price_cents * quantity)}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="mt-4 space-y-2.5 border-t border-hairline pt-4 text-sm">
                <div className="flex justify-between text-ink-secondary">
                  <span>Subtotal</span>
                  <span className="font-mono text-ink">
                    {formatBrlFromCents(subtotalCents)}
                  </span>
                </div>
                <div className="flex justify-between text-ink-secondary">
                  <span>Frete Brasil</span>
                  <span className="font-mono text-ink">
                    {shippingCents === 0
                      ? "Grátis"
                      : formatBrlFromCents(shippingCents)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-hairline pt-3 text-base font-bold text-ink">
                  <span>Total</span>
                  <span className="font-mono">{formatBrlFromCents(totalCents)}</span>
                </div>
              </div>
            </aside>
          </div>
        )}
      </main>

      <StoreFooter />
    </div>
  );
}
