"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Script from "next/script";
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
import { StoreFooter } from "@/components/layout/StoreFooter";
import { StoreHeader } from "@/components/layout/StoreHeader";
import {
  BRAZIL_STATES,
  centsToDecimalString,
  digitsOnly,
  formatBrlFromCents,
  isValidCnpj,
  isValidCpf,
} from "@/lib/catalog";
import type {
  MercadoPagoFieldInstance,
  MercadoPagoIssuerItem,
  MercadoPagoPayerCost,
  MercadoPagoSDKInstance,
} from "@/types/mercadopago-js";
import type {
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
  if (d.length <= 10) {
    return d.replace(/^(\d{2})(\d{4})(\d{0,4})/, "($1) $2-$3").trim();
  }
  return d.replace(/^(\d{2})(\d{5})(\d{0,4})/, "($1) $2-$3").trim();
}

export function CheckoutClient({
  publicKey,
  environment,
}: CheckoutClientProps) {
  const router = useRouter();
  const { items, hydrated, subtotalCents, shippingCents, totalCents, clearCart } =
    useCart();

  // Payment method selection
  const [paymentMethod, setPaymentMethod] =
    useState<CheckoutPaymentMethod>("pix");

  // Payer fields
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [identificationType, setIdentificationType] = useState<"CPF" | "CNPJ">(
    "CPF"
  );
  const [identificationNumber, setIdentificationNumber] = useState("");
  const [phone, setPhone] = useState("");

  // Address fields (required for delivery and Boleto Orders API)
  const [zipCode, setZipCode] = useState("");
  const [streetName, setStreetName] = useState("");
  const [streetNumber, setStreetNumber] = useState("");
  const [complement, setComplement] = useState("");
  const [neighborhood, setNeighborhood] = useState("");
  const [city, setCity] = useState("");
  const [stateUf, setStateUf] = useState<string>("SP");
  const [cepLoading, setCepLoading] = useState(false);

  // MercadoPago.js V2 Card State
  const [sdkLoaded, setSdkLoaded] = useState(
    () => typeof window !== "undefined" && Boolean(window.MercadoPago)
  );
  const [cardholderName, setCardholderName] = useState("");
  const [cardBrandId, setCardBrandId] = useState("");
  const [cardBrandLabel, setCardBrandLabel] = useState("");
  const [issuers, setIssuers] = useState<MercadoPagoIssuerItem[]>([]);
  const [selectedIssuerId, setSelectedIssuerId] = useState("");
  const [installmentOptions, setInstallmentOptions] = useState<
    MercadoPagoPayerCost[]
  >([]);
  const [selectedInstallments, setSelectedInstallments] = useState<number>(1);
  const [cardFieldError, setCardFieldError] = useState<string | null>(null);

  // Submission state
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const idempotencyKeyRef = useRef<string>("");

  const mpRef = useRef<MercadoPagoSDKInstance | null>(null);
  const fieldsRef = useRef<{
    cardNumber?: MercadoPagoFieldInstance;
    expirationDate?: MercadoPagoFieldInstance;
    securityCode?: MercadoPagoFieldInstance;
  }>({});
  const currentBinRef = useRef<string>("");
  const totalAmountRef = useRef<string>(centsToDecimalString(totalCents));

  useEffect(() => {
    totalAmountRef.current = centsToDecimalString(totalCents);
    idempotencyKeyRef.current = crypto.randomUUID();
  }, [paymentMethod, totalCents]);

  // Mount & cleanly unmount MercadoPago.js V2 PCI Secure Fields when Credit Card tab is active
  useEffect(() => {
    if (
      paymentMethod !== "credit_card" ||
      !sdkLoaded ||
      !publicKey ||
      typeof window === "undefined" ||
      !window.MercadoPago
    ) {
      return;
    }

    if (!mpRef.current) {
      try {
        mpRef.current = new window.MercadoPago(publicKey, { locale: "pt-BR" });
      } catch {
        return;
      }
    }

    const mp = mpRef.current;
    let cancelled = false;

    const mountFields = () => {
      try {
        const cardNumberEl = document.getElementById("mp-field-card-number");
        const expEl = document.getElementById("mp-field-expiration-date");
        const secEl = document.getElementById("mp-field-security-code");
        if (!cardNumberEl || !expEl || !secEl) return;

        const fieldStyle = {
          fontSize: "14px",
          fontFamily: "Plus Jakarta Sans, sans-serif",
          color: "#141413",
          placeholderColor: "#7c7a74",
        };

        const cardNumberField = mp.fields
          .create("cardNumber", {
            placeholder: "0000 0000 0000 0000",
            style: fieldStyle,
          })
          .mount("mp-field-card-number");

        const expirationDateField = mp.fields
          .create("expirationDate", {
            placeholder: "MM/AA",
            style: fieldStyle,
          })
          .mount("mp-field-expiration-date");

        const securityCodeField = mp.fields
          .create("securityCode", {
            placeholder: "CVV",
            style: fieldStyle,
          })
          .mount("mp-field-security-code");

        fieldsRef.current = {
          cardNumber: cardNumberField,
          expirationDate: expirationDateField,
          securityCode: securityCodeField,
        };

        cardNumberField.on("binChange", async (data) => {
          if (cancelled) return;
          const bin = typeof data.bin === "string" ? data.bin : "";

          if (!bin) {
            currentBinRef.current = "";
            setCardBrandId("");
            setCardBrandLabel("");
            setIssuers([]);
            setSelectedIssuerId("");
            setInstallmentOptions([]);
            setSelectedInstallments(1);
            return;
          }

          if (bin === currentBinRef.current) return;
          currentBinRef.current = bin;

          try {
            const pmResponse = await mp.getPaymentMethods({ bin });
            const pm = pmResponse.results?.[0];
            if (!pm || cancelled) return;

            setCardBrandId(pm.id);
            setCardBrandLabel(pm.name);
            setCardFieldError(null);

            const firstSetting = pm.settings?.[0];
            if (firstSetting?.card_number) {
              cardNumberField.update({ settings: firstSetting.card_number });
            }
            if (firstSetting?.security_code) {
              securityCodeField.update({ settings: firstSetting.security_code });
            }

            // Fetch issuing banks
            let issuerList: MercadoPagoIssuerItem[] = pm.issuer ? [pm.issuer] : [];
            if (pm.additional_info_needed?.includes("issuer_id")) {
              const fetchedIssuers = await mp.getIssuers({
                paymentMethodId: pm.id,
                bin,
              });
              if (Array.isArray(fetchedIssuers) && fetchedIssuers.length > 0) {
                issuerList = fetchedIssuers;
              }
            }
            if (!cancelled) {
              setIssuers(issuerList);
              setSelectedIssuerId(
                issuerList[0]?.id ? String(issuerList[0].id) : ""
              );
            }

            // Fetch real account-available installments up to 12x
            const installmentsResponse = await mp.getInstallments({
              amount: totalAmountRef.current,
              bin,
              paymentTypeId: "credit_card",
            });
            const payerCosts = (installmentsResponse?.[0]?.payer_costs ?? []).filter(
              (cost) => cost.installments >= 1 && cost.installments <= 12
            );

            if (!cancelled) {
              setInstallmentOptions(payerCosts);
              setSelectedInstallments(payerCosts[0]?.installments ?? 1);
            }
          } catch {
            if (!cancelled) {
              setCardFieldError(
                "Não foi possível consultar bandeira ou parcelas para este cartão."
              );
            }
          }
        });
      } catch {
        if (!cancelled) {
          setCardFieldError(
            "Erro ao montar os campos seguros do cartão. Recarregue a página."
          );
        }
      }
    };

    mountFields();

    return () => {
      cancelled = true;
      currentBinRef.current = "";
      try {
        fieldsRef.current.cardNumber?.unmount();
        fieldsRef.current.expirationDate?.unmount();
        fieldsRef.current.securityCode?.unmount();
      } catch {
        // Ignore unmount cleanup errors
      }
      fieldsRef.current = {};
    };
  }, [paymentMethod, sdkLoaded, publicKey]);

  // Refresh installments if cart total changes while BIN is already detected
  useEffect(() => {
    if (
      paymentMethod !== "credit_card" ||
      !sdkLoaded ||
      !mpRef.current ||
      !currentBinRef.current ||
      totalCents <= 0
    ) {
      return;
    }

    let cancelled = false;
    mpRef.current
      .getInstallments({
        amount: centsToDecimalString(totalCents),
        bin: currentBinRef.current,
        paymentTypeId: "credit_card",
      })
      .then((res) => {
        if (cancelled) return;
        const payerCosts = (res?.[0]?.payer_costs ?? []).filter(
          (cost) => cost.installments >= 1 && cost.installments <= 12
        );
        setInstallmentOptions(payerCosts);
        if (!payerCosts.some((c) => c.installments === selectedInstallments)) {
          setSelectedInstallments(payerCosts[0]?.installments ?? 1);
        }
      })
      .catch(() => {
        // Keep previous options
      });

    return () => {
      cancelled = true;
    };
  }, [paymentMethod, sdkLoaded, totalCents, selectedInstallments]);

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
      // Manual input remains fully functional if ViaCEP is unreachable
    } finally {
      setCepLoading(false);
    }
  }, []);

  const canSubmit = useMemo(() => {
    return items.length > 0 && !submitting;
  }, [items.length, submitting]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    if (items.length === 0) {
      setFormError("Seu carrinho está vazio.");
      return;
    }

    const cleanDoc = digitsOnly(identificationNumber);
    if (identificationType === "CPF" && !isValidCpf(cleanDoc)) {
      setFormError("Informe um CPF válido.");
      return;
    }
    if (identificationType === "CNPJ" && !isValidCnpj(cleanDoc)) {
      setFormError("Informe um CNPJ válido.");
      return;
    }
    if (digitsOnly(zipCode).length !== 8) {
      setFormError("Informe um CEP válido com 8 dígitos.");
      return;
    }

    setSubmitting(true);

    try {
      let cardPayload: CheckoutRequestPayload["card"] | undefined;

      if (paymentMethod === "credit_card") {
        if (!publicKey) {
          throw new Error(
            "NEXT_PUBLIC_MERCADO_PAGO_PUBLIC_KEY não está configurada. Configure a chave pública do Mercado Pago para tokenizar cartões."
          );
        }
        if (!mpRef.current) {
          throw new Error(
            "SDK MercadoPago.js V2 ainda não carregou. Aguarde um instante e tente novamente."
          );
        }
        if (!cardholderName.trim()) {
          throw new Error("Informe o nome do titular exatamente como impresso no cartão.");
        }
        if (!cardBrandId) {
          throw new Error(
            "Digite o número do cartão completo para identificar a bandeira e as parcelas disponíveis."
          );
        }

        const tokenResponse = await mpRef.current.fields.createCardToken({
          cardholderName: cardholderName.trim(),
          identificationType,
          identificationNumber: cleanDoc,
        });

        if (!tokenResponse?.id) {
          throw new Error(
            "Não foi possível gerar o token seguro do cartão. Revise os dados preenchidos."
          );
        }

        cardPayload = {
          token: tokenResponse.id,
          paymentMethodId: cardBrandId,
          installments: selectedInstallments,
          ...(selectedIssuerId ? { issuerId: selectedIssuerId } : {}),
          ...(tokenResponse.last_four_digits
            ? { last4: tokenResponse.last_four_digits }
            : {}),
        };
      }

      const activeIdempotencyKey =
        idempotencyKeyRef.current || crypto.randomUUID();
      idempotencyKeyRef.current = activeIdempotencyKey;

      const checkoutPayload: CheckoutRequestPayload = {
        idempotencyKey: activeIdempotencyKey,
        items: items.map((entry) => ({
          productId: entry.product.id,
          quantity: entry.quantity,
        })),
        paymentMethod,
        payer: {
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          email: email.trim().toLowerCase(),
          identificationType,
          identificationNumber: cleanDoc,
          ...(phone.trim() ? { phone: digitsOnly(phone) } : {}),
          address: {
            zipCode: digitsOnly(zipCode),
            streetName: streetName.trim(),
            streetNumber: streetNumber.trim() || "S/N",
            complement: complement.trim(),
            neighborhood: neighborhood.trim(),
            city: city.trim(),
            state: stateUf,
          },
        },
        ...(cardPayload ? { card: cardPayload } : {}),
      };

      const response = await fetch("/api/mercadopago/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Idempotency-Key": activeIdempotencyKey,
        },
        body: JSON.stringify(checkoutPayload),
      });

      const data = (await response.json()) as CheckoutResponsePayload & {
        error?: string;
        issues?: Array<{ path: string; message: string }>;
      };

      if (!response.ok) {
        // Rotate idempotency key after a validation/gateway error so user can retry safely
        idempotencyKeyRef.current = crypto.randomUUID();
        const detail = data.issues?.[0]?.message || data.error;
        throw new Error(detail || "Não foi possível processar seu pagamento.");
      }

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
    <div className="flex min-h-screen flex-col">
      <Script
        src="https://sdk.mercadopago.com/js/v2"
        strategy="afterInteractive"
        onLoad={() => setSdkLoaded(true)}
      />

      <StoreHeader environment={environment} showCartButton={false} />

      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-10 sm:px-8">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary transition-colors hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Voltar ao catálogo</span>
            </Link>
            <h1 className="mt-2 text-3xl font-bold tracking-[-0.03em] text-ink">
              Checkout Transparente
            </h1>
            <p className="mt-1 text-sm text-ink-secondary">
              Pagamento processado diretamente na Store27 Eletros via API de
              Orders do Mercado Pago.
            </p>
          </div>

          <div className="inline-flex items-center gap-2 rounded-xl border border-hairline bg-card px-4 py-2.5 text-xs text-ink-secondary">
            <Lock className="h-4 w-4 text-emerald-accent" />
            <span>Ambiente protegido · Sem redirecionamento externo</span>
          </div>
        </div>

        {environment === "test" && (
          <div className="mb-6 flex items-start gap-3 rounded-xl border border-amber-300/80 bg-amber-50 px-4 py-3.5 text-xs text-amber-950">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <p className="leading-relaxed">
              <strong>Ambiente de Teste ativo:</strong> utilize apenas credenciais
              de teste e cartões de teste do Mercado Pago. Nenhuma cobrança real
              deve ser efetuada durante o desenvolvimento.
            </p>
          </div>
        )}

        {hydrated && items.length === 0 ? (
          <div className="rounded-2xl border border-hairline bg-card p-12 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-subtle text-ink-secondary">
              <ShoppingBag className="h-5 w-5" />
            </div>
            <h2 className="mt-4 text-lg font-semibold text-ink">
              Seu carrinho está vazio
            </h2>
            <p className="mx-auto mt-1 max-w-md text-sm text-ink-secondary">
              Escolha um ou mais equipamentos no catálogo da Store27 Eletros para
              concluir sua compra pelo Checkout Transparente.
            </p>
            <Link
              href="/#catalogo"
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-cobalt px-6 py-3 text-sm font-semibold text-white hover:bg-[#1236be]"
            >
              Ver produtos disponíveis
            </Link>
          </div>
        ) : (
          <form
            id="store27-checkout-form"
            onSubmit={handleSubmit}
            className="grid gap-8 lg:grid-cols-12 lg:items-start"
          >
            {/* Left column: Buyer data + Address + Transparent Payment */}
            <div className="space-y-6 lg:col-span-7">
              {/* Section 1: Buyer */}
              <section className="rounded-2xl border border-hairline bg-card p-6">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold tracking-tight text-ink">
                    1. Dados do comprador
                  </h2>
                  <span className="font-mono text-[11px] uppercase text-ink-muted">
                    Obrigatório
                  </span>
                </div>

                <div className="mt-5 grid gap-4 sm:grid-cols-2">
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
                      E-mail para recibo e acompanhamento
                    </label>
                    <input
                      id="payer-email"
                      type="email"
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
                      Tipo de documento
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
                      WhatsApp / Telefone (opcional)
                    </label>
                    <input
                      id="payer-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(formatPhoneInput(e.target.value))}
                      placeholder="(11) 99999-9999"
                      className="mt-1.5 h-11 w-full rounded-xl border border-hairline bg-white px-3.5 font-mono text-sm text-ink outline-none transition-colors focus:border-cobalt"
                    />
                  </div>
                </div>
              </section>

              {/* Section 2: Address */}
              <section className="rounded-2xl border border-hairline bg-card p-6">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold tracking-tight text-ink">
                    2. Endereço de entrega e faturamento
                  </h2>
                  <span className="font-mono text-[11px] uppercase text-ink-muted">
                    Brasil (MLB)
                  </span>
                </div>

                <div className="mt-5 grid gap-4 sm:grid-cols-6">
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
                      value={complement}
                      onChange={(e) => setComplement(e.target.value)}
                      placeholder="Apto 101, Bloco B"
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
                      className="mt-1.5 h-11 w-full rounded-xl border border-hairline bg-white px-2.5 font-mono text-sm text-ink outline-none transition-colors focus:border-cobalt"
                    >
                      {BRAZIL_STATES.map((uf) => (
                        <option key={uf} value={uf}>
                          {uf}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </section>

              {/* Section 3: Native Transparent Payment */}
              <section className="rounded-2xl border border-hairline bg-card p-6">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold tracking-tight text-ink">
                    3. Forma de pagamento
                  </h2>
                  <span className="font-mono text-[11px] text-ink-muted">
                    Mercado Pago Orders API
                  </span>
                </div>

                {/* Method selector tabs */}
                <div
                  className="mt-5 grid grid-cols-3 gap-2.5"
                  role="tablist"
                  aria-label="Escolha o meio de pagamento"
                >
                  <button
                    id="tab-payment-pix"
                    type="button"
                    role="tab"
                    aria-selected={paymentMethod === "pix"}
                    onClick={() => setPaymentMethod("pix")}
                    className={`flex flex-col items-center gap-1.5 rounded-xl border px-3 py-3.5 text-xs font-semibold transition-all ${
                      paymentMethod === "pix"
                        ? "border-cobalt bg-cobalt/5 text-cobalt"
                        : "border-hairline bg-canvas text-ink-secondary hover:border-ink/30 hover:text-ink"
                    }`}
                  >
                    <QrCode className="h-5 w-5" />
                    <span>Pix</span>
                    <span className="text-[10px] font-normal opacity-80">
                      Aprovação imediata
                    </span>
                  </button>

                  <button
                    id="tab-payment-credit-card"
                    type="button"
                    role="tab"
                    aria-selected={paymentMethod === "credit_card"}
                    onClick={() => setPaymentMethod("credit_card")}
                    className={`flex flex-col items-center gap-1.5 rounded-xl border px-3 py-3.5 text-xs font-semibold transition-all ${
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
                    id="tab-payment-boleto"
                    type="button"
                    role="tab"
                    aria-selected={paymentMethod === "boleto"}
                    onClick={() => setPaymentMethod("boleto")}
                    className={`flex flex-col items-center gap-1.5 rounded-xl border px-3 py-3.5 text-xs font-semibold transition-all ${
                      paymentMethod === "boleto"
                        ? "border-cobalt bg-cobalt/5 text-cobalt"
                        : "border-hairline bg-canvas text-ink-secondary hover:border-ink/30 hover:text-ink"
                    }`}
                  >
                    <FileText className="h-5 w-5" />
                    <span>Boleto</span>
                    <span className="text-[10px] font-normal opacity-80">
                      Vence em 3 dias
                    </span>
                  </button>
                </div>

                {/* Method panels */}
                {paymentMethod === "pix" && (
                  <div className="mt-5 rounded-xl border border-hairline bg-canvas p-4 text-sm text-ink-secondary">
                    <p className="font-semibold text-ink">
                      Pagamento instantâneo via Pix
                    </p>
                    <p className="mt-1 text-xs leading-relaxed">
                      Ao confirmar, geramos o <strong>QR Code</strong> e o código{" "}
                      <strong>Pix Copia e Cola</strong> diretamente na próxima
                      tela, com validade de 30 minutos e confirmação automática em
                      tempo real via webhook do Mercado Pago.
                    </p>
                  </div>
                )}

                {paymentMethod === "boleto" && (
                  <div className="mt-5 rounded-xl border border-hairline bg-canvas p-4 text-sm text-ink-secondary">
                    <p className="font-semibold text-ink">
                      Boleto bancário registrado
                    </p>
                    <p className="mt-1 text-xs leading-relaxed">
                      O boleto é emitido com vencimento em 3 dias usando seu CPF/CNPJ
                      e endereço informados acima. Você receberá a linha digitável
                      para copiar e o link oficial do PDF imediatamente após
                      finalizar.
                    </p>
                  </div>
                )}

                {paymentMethod === "credit_card" && (
                  <div className="mt-5 space-y-4">
                    {!publicKey ? (
                      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
                        <strong>Chave pública pendente:</strong> defina{" "}
                        <code className="font-mono">
                          NEXT_PUBLIC_MERCADO_PAGO_PUBLIC_KEY
                        </code>{" "}
                        no <code className="font-mono">.env.local</code> para
                        carregar os campos PCI criptografados do MercadoPago.js V2.
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between text-xs text-ink-secondary">
                          <span className="inline-flex items-center gap-1.5">
                            <Lock className="h-3.5 w-3.5 text-emerald-accent" />
                            Tokenização PCI direta pelo MercadoPago.js V2
                          </span>
                          {cardBrandLabel && (
                            <span className="rounded-full bg-subtle px-2.5 py-0.5 font-mono text-[11px] font-medium text-ink">
                              {cardBrandLabel}
                            </span>
                          )}
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-ink-secondary">
                            Número do cartão
                          </label>
                          <div
                            id="mp-field-card-number"
                            className="mp-secure-field mt-1.5"
                          />
                        </div>

                        <div className="grid gap-4 sm:grid-cols-2">
                          <div>
                            <label className="block text-xs font-medium text-ink-secondary">
                              Validade (MM/AA)
                            </label>
                            <div
                              id="mp-field-expiration-date"
                              className="mp-secure-field mt-1.5"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-ink-secondary">
                              Código de segurança (CVV)
                            </label>
                            <div
                              id="mp-field-security-code"
                              className="mp-secure-field mt-1.5"
                            />
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor="cardholder-name"
                            className="block text-xs font-medium text-ink-secondary"
                          >
                            Nome impresso no cartão
                          </label>
                          <input
                            id="cardholder-name"
                            type="text"
                            required
                            value={cardholderName}
                            onChange={(e) => setCardholderName(e.target.value)}
                            placeholder="Como aparece no cartão"
                            className="mt-1.5 h-11 w-full rounded-xl border border-hairline bg-white px-3.5 text-sm uppercase text-ink outline-none transition-colors focus:border-cobalt"
                          />
                        </div>

                        <div className="grid gap-4 sm:grid-cols-2">
                          {issuers.length > 1 && (
                            <div>
                              <label
                                htmlFor="card-issuer"
                                className="block text-xs font-medium text-ink-secondary"
                              >
                                Banco emissor
                              </label>
                              <select
                                id="card-issuer"
                                value={selectedIssuerId}
                                onChange={(e) => setSelectedIssuerId(e.target.value)}
                                className="mt-1.5 h-11 w-full rounded-xl border border-hairline bg-white px-3.5 text-sm text-ink outline-none transition-colors focus:border-cobalt"
                              >
                                {issuers.map((issuer) => (
                                  <option key={issuer.id} value={String(issuer.id)}>
                                    {issuer.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}

                          <div className={issuers.length > 1 ? "" : "sm:col-span-2"}>
                            <label
                              htmlFor="card-installments"
                              className="block text-xs font-medium text-ink-secondary"
                            >
                              Parcelamento (até 12x conforme disponibilidade da conta)
                            </label>
                            <select
                              id="card-installments"
                              value={selectedInstallments}
                              onChange={(e) =>
                                setSelectedInstallments(Number(e.target.value))
                              }
                              disabled={installmentOptions.length === 0}
                              className="mt-1.5 h-11 w-full rounded-xl border border-hairline bg-white px-3.5 text-sm text-ink outline-none transition-colors focus:border-cobalt disabled:bg-subtle disabled:text-ink-muted"
                            >
                              {installmentOptions.length === 0 ? (
                                <option value={1}>
                                  Informe os primeiros dígitos do cartão para ver
                                  parcelas
                                </option>
                              ) : (
                                installmentOptions.map((option) => (
                                  <option
                                    key={option.installments}
                                    value={option.installments}
                                  >
                                    {option.recommended_message}
                                  </option>
                                ))
                              )}
                            </select>
                          </div>
                        </div>

                        {cardFieldError && (
                          <p className="text-xs text-red-600">{cardFieldError}</p>
                        )}
                      </>
                    )}
                  </div>
                )}

                {formError && (
                  <div
                    role="alert"
                    className="mt-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                <button
                  id="submit-checkout-button"
                  type="submit"
                  disabled={!canSubmit}
                  className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-cobalt px-6 py-4 text-sm font-semibold text-white transition-colors hover:bg-[#1236be] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Processando pagamento seguro...</span>
                    </>
                  ) : (
                    <>
                      <Lock className="h-4 w-4" />
                      <span>
                        {paymentMethod === "pix" &&
                          `Gerar Pix de ${formatBrlFromCents(totalCents)}`}
                        {paymentMethod === "credit_card" &&
                          `Pagar ${formatBrlFromCents(totalCents)} no Cartão`}
                        {paymentMethod === "boleto" &&
                          `Gerar Boleto de ${formatBrlFromCents(totalCents)}`}
                      </span>
                    </>
                  )}
                </button>
              </section>
            </div>

            {/* Right column: Sticky Order Summary */}
            <aside className="rounded-2xl border border-hairline bg-card p-6 lg:sticky lg:top-24 lg:col-span-5">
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

              <div className="mt-6 space-y-2.5 rounded-xl border border-hairline bg-canvas p-4 text-xs text-ink-secondary">
                <p className="font-semibold text-ink">Garantias de segurança</p>
                <p>• Preços e estoque recalculados exclusivamente no backend.</p>
                <p>• Nenhum número de cartão ou CVV passa pelo nosso servidor.</p>
                <p>• Chave X-Idempotency-Key contra cobranças duplicadas.</p>
              </div>
            </aside>
          </form>
        )}
      </main>

      <StoreFooter />
    </div>
  );
}
