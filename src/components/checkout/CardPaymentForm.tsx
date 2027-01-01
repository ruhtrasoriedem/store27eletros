"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  CardNumber,
  ExpirationDate,
  SecurityCode,
  createCardToken,
  getInstallments,
  getPaymentMethods,
  initMercadoPago,
} from "@mercadopago/sdk-react";
import { AlertCircle, Loader2, Lock, QrCode } from "lucide-react";
import { getMercadoPagoDeviceSessionId } from "@/components/checkout/MercadoPagoSecurityScript";
import {
  centsToDecimalString,
  digitsOnly,
  formatBrlFromCents,
} from "@/lib/catalog";
import type {
  CardErrorField,
  StructuredCheckoutError,
} from "@/lib/mercadopago/card-errors";
import type {
  CheckoutPayerInput,
  CheckoutResponsePayload,
} from "@/types/store";

const LAST_EMAIL_STORAGE_KEY = "store27_last_email";

const FIELD_STYLE = {
  fontSize: "15px",
  fontFamily: "Plus Jakarta Sans, ui-sans-serif, system-ui, sans-serif",
  color: "#141413",
  placeholderColor: "#7c7a74",
} as const;

interface SecureFieldHandle {
  focus?: () => void;
  blur?: () => void;
  update?: (props: Record<string, unknown>) => void;
}

interface MercadoPagoFieldWindow extends Window {
  cardNumberInstance?: SecureFieldHandle;
  expirationDateInstance?: SecureFieldHandle;
  securityCodeInstance?: SecureFieldHandle;
  MP_DEVICE_SESSION_ID?: string;
}

export interface SavedCardSelection {
  cardId: string;
  customerId: string;
  brand: string;
  paymentMethodId: string;
  lastFour: string;
  expirationMonth: number;
  expirationYear: number;
  securityCodeLength: number;
}

export interface InstallmentOptionItem {
  installments: number;
  label: string;
}

export interface CardPaymentFormProps {
  publicKey: string;
  amountCents: number;
  items: Array<{ productId: string; quantity: number }>;
  email: string;
  onEmailChange: (email: string) => void;
  payer?: CheckoutPayerInput;
  validateBeforeSubmit?: () => string | null;
  stateUf?: string;
  maxInstallments?: number;
  selectedSavedCard?: SavedCardSelection | null;
  onUseAnotherCard?: () => void;
  savedCardsSlot?: ReactNode;
  onSuccess: (
    response: CheckoutResponsePayload,
    mode: "pay" | "pay_and_repeat"
  ) => void;
  onSwitchToPix?: () => void;
  allowSavedCards?: boolean;
  showPayAndRepeat?: boolean;
  hideEmailField?: boolean;
  autoFocusCardNumber?: boolean;
}

interface PendingTokenCache {
  token: string;
  paymentMethodId: string;
  last4?: string;
  cardId?: string;
  customerId?: string;
}

let initializedPublicKey: string | null = null;

function ensureMercadoPagoInitialized(publicKey: string): void {
  if (!publicKey || initializedPublicKey === publicKey) return;
  initMercadoPago(publicKey, { locale: "pt-BR" });
  initializedPublicKey = publicKey;
}

export function getStableDeviceSessionId(): string {
  return getMercadoPagoDeviceSessionId() ?? "";
}

export function resolveMaxInstallments(propOverride?: number): number {
  const envRaw = Number(process.env.NEXT_PUBLIC_MP_MAX_INSTALLMENTS);
  const candidate =
    typeof propOverride === "number" && Number.isFinite(propOverride)
      ? propOverride
      : Number.isFinite(envRaw) && envRaw > 0
        ? envRaw
        : 12;
  // Never limit installments below 6; allow up to 12x per account availability
  return Math.max(6, Math.min(12, Math.floor(candidate)));
}

export function getCardPaymentCustomization(maxInstallments: number) {
  return {
    paymentMethods: {
      creditCard: "all" as const,
      maxInstallments,
      minInstallments: 1,
    },
    visual: {
      hideFormTitle: true,
      hidePaymentButton: true,
      style: {
        theme: "flat" as const,
        customVariables: {
          baseColor: "#1744e8",
          textPrimaryColor: "#141413",
          textSecondaryColor: "#5c5b56",
          inputBackgroundColor: "#ffffff",
          formBackgroundColor: "#ffffff",
          borderRadiusMedium: "10px",
        },
      },
    },
  };
}

function formatDocInput(value: string, type: "CPF" | "CNPJ"): string {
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

function buildDefaultInstallments(
  amountCents: number,
  maxInstallments: number
): InstallmentOptionItem[] {
  const list: InstallmentOptionItem[] = [];
  for (let n = 1; n <= maxInstallments; n += 1) {
    const perInstallment = Math.round(amountCents / n);
    list.push({
      installments: n,
      label: `${n}x de ${formatBrlFromCents(perInstallment)}`,
    });
  }
  return list;
}

export function CardPaymentForm({
  publicKey,
  amountCents,
  items,
  email,
  onEmailChange,
  payer,
  validateBeforeSubmit,
  stateUf,
  maxInstallments: maxInstallmentsProp,
  selectedSavedCard = null,
  onUseAnotherCard,
  savedCardsSlot,
  onSuccess,
  onSwitchToPix,
  allowSavedCards = false,
  showPayAndRepeat: repeatRequested = false,
  hideEmailField = false,
  autoFocusCardNumber = false,
}: CardPaymentFormProps) {
  const showPayAndRepeat = allowSavedCards && repeatRequested;
  const maxInstallments = resolveMaxInstallments(maxInstallmentsProp);
  const brickCustomization = useMemo(
    () => getCardPaymentCustomization(maxInstallments),
    [maxInstallments]
  );

  // Initialize SDK purely client-side
  useEffect(() => {
    if (publicKey) {
      ensureMercadoPagoInitialized(publicKey);
    }
  }, [publicKey]);

  // Restore last email if field is currently empty
  useEffect(() => {
    if (email.trim()) return;
    try {
      const saved = window.localStorage.getItem(LAST_EMAIL_STORAGE_KEY);
      if (saved) onEmailChange(saved);
    } catch {
      // Ignore storage access errors
    }
  }, [email, onEmailChange]);

  // Cardholder & document default to buyer info when filled, and remain 100% editable
  const [cardholderNameOverride, setCardholderNameOverride] = useState<
    string | null
  >(null);
  const [docTypeOverride, setDocTypeOverride] = useState<
    "CPF" | "CNPJ" | null
  >(null);
  const [docNumberOverride, setDocNumberOverride] = useState<string | null>(
    null
  );

  const defaultCardholderName = `${payer?.firstName ?? ""} ${payer?.lastName ?? ""}`
    .trim()
    .toUpperCase();
  const cardholderName = cardholderNameOverride ?? defaultCardholderName;
  const docType: "CPF" | "CNPJ" =
    docTypeOverride ?? payer?.identificationType ?? "CPF";
  const defaultDocFormatted = payer?.identificationNumber
    ? formatDocInput(payer.identificationNumber, docType)
    : "";
  const docNumber = docNumberOverride ?? defaultDocFormatted;

  // Brand & installments (1x pre-selected, up to 12x by default)
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [brandLabel, setBrandLabel] = useState("");
  const [installmentOptions, setInstallmentOptions] = useState<
    InstallmentOptionItem[]
  >(() => buildDefaultInstallments(amountCents, maxInstallments));
  const [selectedInstallments, setSelectedInstallments] = useState<number>(1);
  const [saveCard, setSaveCard] = useState<boolean>(true);

  // Validation state tracked from PCI iframes (Luhn + expiration + CVV)
  const cardNumberValidRef = useRef(false);
  const expirationValidRef = useRef(false);
  const securityCodeValidRef = useRef(false);
  const currentBinRef = useRef("");
  const pendingTokenRef = useRef<PendingTokenCache | null>(null);

  // CVV reset key for "Pagar e repetir" (keeps card mounted, clears only CVV)
  const [cvvResetKey, setCvvResetKey] = useState(0);

  // Refs for programmatic focus
  const cardholderInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);

  // Submission & structured error feedback
  const [submitting, setSubmitting] = useState(false);
  const [errorState, setErrorState] = useState<StructuredCheckoutError | null>(
    null
  );
  const [repeatBanner, setRepeatBanner] = useState<string | null>(null);

  const amountDecimal = useMemo(
    () => centsToDecimalString(Math.max(0, amountCents)),
    [amountCents]
  );

  // Keep default installment display synced when amount changes without BIN
  useEffect(() => {
    if (!currentBinRef.current) {
      setInstallmentOptions(
        buildDefaultInstallments(amountCents, maxInstallments)
      );
      return;
    }
    if (!publicKey || amountCents <= 0) return;

    let cancelled = false;
    getInstallments({
      amount: amountDecimal,
      bin: currentBinRef.current,
      paymentTypeId: "credit_card",
    })
      .then((groups) => {
        if (cancelled) return;
        const costs = (groups?.[0]?.payer_costs ?? []).filter(
          (c) => c.installments >= 1 && c.installments <= maxInstallments
        );
        if (costs.length > 0) {
          setInstallmentOptions(
            costs.map((c) => ({
              installments: c.installments,
              label:
                c.recommended_message ||
                `${c.installments}x de ${formatBrlFromCents(Math.round(c.installment_amount * 100))}`,
            }))
          );
        }
      })
      .catch(() => {
        // Keep current options
      });

    return () => {
      cancelled = true;
    };
  }, [amountCents, amountDecimal, maxInstallments, publicKey]);

  const invalidatePendingToken = useCallback(() => {
    pendingTokenRef.current = null;
  }, []);

  const focusField = useCallback((field: CardErrorField) => {
    if (!field || typeof window === "undefined") return;
    const mpWin = window as MercadoPagoFieldWindow;
    if (field === "cardNumber") {
      mpWin.cardNumberInstance?.focus?.();
    } else if (field === "expirationDate") {
      mpWin.expirationDateInstance?.focus?.();
    } else if (field === "securityCode") {
      mpWin.securityCodeInstance?.focus?.();
    } else if (field === "cardholderName") {
      cardholderInputRef.current?.focus();
    } else if (field === "identificationNumber") {
      docInputRef.current?.focus();
    }
  }, []);

  // Reset cached token when switching between saved card and new card
  useEffect(() => {
    invalidatePendingToken();
    securityCodeValidRef.current = false;
  }, [selectedSavedCard?.cardId, invalidatePendingToken]);

  const handleBinChange = useCallback(
    async (arg: { bin?: string }) => {
      const bin = arg.bin?.trim() ?? "";
      invalidatePendingToken();

      if (!bin) {
        currentBinRef.current = "";
        setPaymentMethodId("");
        setBrandLabel("");
        setInstallmentOptions(
          buildDefaultInstallments(amountCents, maxInstallments)
        );
        setSelectedInstallments(1);
        return;
      }

      if (bin === currentBinRef.current) return;
      currentBinRef.current = bin;

      try {
        const pmResponse = await getPaymentMethods({ bin });
        const pm = pmResponse?.results?.[0];
        if (!pm) return;

        setPaymentMethodId(pm.id);
        setBrandLabel(pm.name);

        const mpWin = window as MercadoPagoFieldWindow;
        const firstSetting = pm.settings?.[0];
        if (firstSetting?.card_number) {
          mpWin.cardNumberInstance?.update?.({
            settings: firstSetting.card_number,
          });
        }
        if (firstSetting?.security_code) {
          mpWin.securityCodeInstance?.update?.({
            settings: firstSetting.security_code,
          });
        }

        const groups = await getInstallments({
          amount: amountDecimal,
          bin,
          paymentTypeId: "credit_card",
        });
        const costs = (groups?.[0]?.payer_costs ?? []).filter(
          (c) => c.installments >= 1 && c.installments <= maxInstallments
        );
        if (costs.length > 0) {
          setInstallmentOptions(
            costs.map((c) => ({
              installments: c.installments,
              label:
                c.recommended_message ||
                `${c.installments}x de ${formatBrlFromCents(Math.round(c.installment_amount * 100))}`,
            }))
          );
          setSelectedInstallments((curr) =>
            costs.some((c) => c.installments === curr) ? curr : 1
          );
        }
      } catch {
        // Fallback installment list remains usable
      }
    },
    [amountCents, amountDecimal, invalidatePendingToken, maxInstallments]
  );

  // Keep latest handleBinChange and autoFocus flag in refs so @mercadopago/sdk-react
  // Secure Fields receive 100% referentially-stable callbacks and NEVER unmount/clear.
  const handleBinChangeRef = useRef(handleBinChange);
  useEffect(() => {
    handleBinChangeRef.current = handleBinChange;
  }, [handleBinChange]);

  const autoFocusCardNumberRef = useRef(autoFocusCardNumber);
  useEffect(() => {
    autoFocusCardNumberRef.current = autoFocusCardNumber;
  }, [autoFocusCardNumber]);

  const handleCardNumberReady = useCallback(() => {
    if (!autoFocusCardNumberRef.current) return;
    const mpWin = window as MercadoPagoFieldWindow;
    mpWin.cardNumberInstance?.focus?.();
  }, []);

  const handleCardNumberBinChange = useCallback((arg: { bin?: string }) => {
    void handleBinChangeRef.current(arg);
  }, []);

  const handleSecureFieldChange = useCallback(() => {
    pendingTokenRef.current = null;
  }, []);

  const handleCardNumberValidityChange = useCallback(
    (arg: { errorMessages: unknown[] }) => {
      const valid = arg.errorMessages.length === 0;
      const wasValid = cardNumberValidRef.current;
      cardNumberValidRef.current = valid;
      if (valid && !wasValid) {
        const mpWin = window as MercadoPagoFieldWindow;
        mpWin.expirationDateInstance?.focus?.();
      }
    },
    []
  );

  const handleExpirationValidityChange = useCallback(
    (arg: { errorMessages: unknown[] }) => {
      const valid = arg.errorMessages.length === 0;
      const wasValid = expirationValidRef.current;
      expirationValidRef.current = valid;
      if (valid && !wasValid) {
        const mpWin = window as MercadoPagoFieldWindow;
        mpWin.securityCodeInstance?.focus?.();
      }
    },
    []
  );

  const handleSecurityCodeValidityChange = useCallback(
    (arg: { errorMessages: unknown[] }) => {
      const valid = arg.errorMessages.length === 0;
      const wasValid = securityCodeValidRef.current;
      securityCodeValidRef.current = valid;
      if (valid && !wasValid) {
        cardholderInputRef.current?.focus();
      }
    },
    []
  );

  const handleSavedSecurityCodeReady = useCallback(() => {
    const mpWin = window as MercadoPagoFieldWindow;
    mpWin.securityCodeInstance?.focus?.();
  }, []);

  const handleSavedSecurityCodeValidityChange = useCallback(
    (arg: { errorMessages: unknown[] }) => {
      securityCodeValidRef.current = arg.errorMessages.length === 0;
    },
    []
  );

  const executePayment = async (mode: "pay" | "pay_and_repeat") => {
    setErrorState(null);
    setRepeatBanner(null);

    if (items.length === 0) {
      setErrorState({
        code: "EMPTY_CART",
        message: "Selecione ao menos um produto.",
        field: null,
        retryWithSameToken: false,
        offerPix: false,
      });
      return;
    }

    if (validateBeforeSubmit) {
      const validationMessage = validateBeforeSubmit();
      if (validationMessage) {
        setErrorState({
          code: "VALIDATION_ERROR",
          message: validationMessage,
          field: null,
          retryWithSameToken: false,
          offerPix: false,
        });
        return;
      }
    }

    const cleanEmail = (payer?.email ?? email).trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setErrorState({
        code: "INVALID_EMAIL",
        message: "Informe um e-mail válido.",
        field: null,
        retryWithSameToken: false,
        offerPix: false,
      });
      emailInputRef.current?.focus();
      return;
    }

    try {
      window.localStorage.setItem(LAST_EMAIL_STORAGE_KEY, cleanEmail);
    } catch {
      // Ignore storage write errors
    }

    if (!publicKey) {
      setErrorState({
        code: "MISSING_PUBLIC_KEY",
        message:
          "Configure NEXT_PUBLIC_MERCADO_PAGO_PUBLIC_KEY no .env.local para tokenizar cartões.",
        field: null,
        retryWithSameToken: false,
        offerPix: false,
      });
      return;
    }

    setSubmitting(true);

    try {
      let cached = pendingTokenRef.current;

      if (!cached) {
        if (selectedSavedCard) {
          if (!securityCodeValidRef.current) {
            setErrorState({
              code: "cc_rejected_bad_filled_security_code",
              message: "CVV não confere",
              field: "securityCode",
              retryWithSameToken: false,
              offerPix: false,
            });
            focusField("securityCode");
            return;
          }

          const tokenResult = await createCardToken({
            cardId: selectedSavedCard.cardId,
          });
          if (!tokenResult?.id) {
            setErrorState({
              code: "cc_rejected_bad_filled_security_code",
              message: "CVV não confere",
              field: "securityCode",
              retryWithSameToken: false,
              offerPix: false,
            });
            focusField("securityCode");
            return;
          }

          cached = {
            token: tokenResult.id,
            paymentMethodId: selectedSavedCard.paymentMethodId,
            last4: selectedSavedCard.lastFour,
            cardId: selectedSavedCard.cardId,
            customerId: selectedSavedCard.customerId,
          };
        } else {
          // Check Luhn + expiration + CVV before tokenizing
          if (!cardNumberValidRef.current) {
            setErrorState({
              code: "cc_rejected_bad_filled_other",
              message: "Confira número, validade e CVV",
              field: "cardNumber",
              retryWithSameToken: false,
              offerPix: false,
            });
            focusField("cardNumber");
            return;
          }
          if (!expirationValidRef.current) {
            setErrorState({
              code: "cc_rejected_bad_filled_date",
              message: "Validade não confere",
              field: "expirationDate",
              retryWithSameToken: false,
              offerPix: false,
            });
            focusField("expirationDate");
            return;
          }
          if (!securityCodeValidRef.current) {
            setErrorState({
              code: "cc_rejected_bad_filled_security_code",
              message: "CVV não confere",
              field: "securityCode",
              retryWithSameToken: false,
              offerPix: false,
            });
            focusField("securityCode");
            return;
          }

          const cleanHolder = cardholderName.trim();
          const cleanDocDigits = digitsOnly(docNumber);

          if (cleanHolder.length < 2) {
            setErrorState({
              code: "cc_rejected_bad_filled_cardholder_name",
              message: "Informe o nome do titular como impresso no cartão.",
              field: "cardholderName",
              retryWithSameToken: false,
              offerPix: false,
            });
            focusField("cardholderName");
            return;
          }

          const tokenResult = await createCardToken({
            cardholderName: cleanHolder,
            identificationType: cleanDocDigits ? docType : undefined,
            identificationNumber: cleanDocDigits || undefined,
          });

          if (!tokenResult?.id) {
            setErrorState({
              code: "cc_rejected_bad_filled_other",
              message: "Confira número, validade e CVV",
              field: "cardNumber",
              retryWithSameToken: false,
              offerPix: false,
            });
            focusField("cardNumber");
            return;
          }

          cached = {
            token: tokenResult.id,
            paymentMethodId: paymentMethodId || "credit_card",
            last4: tokenResult.last_four_digits,
          };
        }

        pendingTokenRef.current = cached;
      }

      const deviceId = getMercadoPagoDeviceSessionId();
      const orderIdempotencyKey = crypto.randomUUID();
      const cleanCardDocDigits = digitsOnly(docNumber);
      const cleanPayerDocDigits = payer?.identificationNumber
        ? digitsOnly(payer.identificationNumber)
        : "";
      const cleanPhoneDigits = payer?.phone ? digitsOnly(payer.phone) : "";

      const requestBody = {
        idempotencyKey: orderIdempotencyKey,
        ...(deviceId ? { deviceId } : {}),
        items,
        paymentMethod: "credit_card" as const,
        payer: {
          email: cleanEmail,
          ...(payer?.firstName?.trim()
            ? { firstName: payer.firstName.trim() }
            : {}),
          ...(payer?.lastName?.trim()
            ? { lastName: payer.lastName.trim() }
            : {}),
          ...(payer?.identificationType && cleanPayerDocDigits
            ? {
                identificationType: payer.identificationType,
                identificationNumber: cleanPayerDocDigits,
              }
            : {}),
          ...(cleanPhoneDigits ? { phone: cleanPhoneDigits } : {}),
          ...(cached.customerId ? { customerId: cached.customerId } : {}),
          ...(payer?.address
            ? {
                address: {
                  zipCode: digitsOnly(payer.address.zipCode),
                  streetName: payer.address.streetName.trim(),
                  streetNumber: payer.address.streetNumber.trim() || "S/N",
                  complement: payer.address.complement?.trim() ?? "",
                  neighborhood: payer.address.neighborhood.trim(),
                  city: payer.address.city.trim(),
                  state: payer.address.state.trim().toUpperCase(),
                },
              }
            : stateUf
              ? { address: { state: stateUf } }
              : {}),
        },
        card: {
          token: cached.token,
          paymentMethodId: cached.paymentMethodId,
          installments: selectedInstallments,
          ...(cached.last4 ? { last4: cached.last4 } : {}),
          ...(cached.cardId ? { cardId: cached.cardId } : {}),
          saveCard: allowSavedCards && !cached.cardId && saveCard,
          ...(cardholderName.trim()
            ? { cardholderName: cardholderName.trim() }
            : {}),
          ...(cleanCardDocDigits
            ? {
                identificationType: docType,
                identificationNumber: cleanCardDocDigits,
              }
            : {}),
        },
      };

      // Automatic network / transient retry with the EXACT SAME token (up to 2 retries)
      const maxAttempts = 3;
      let lastError: StructuredCheckoutError | null = null;

      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
          const response = await fetch("/api/mercadopago/checkout", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Idempotency-Key": orderIdempotencyKey,
              ...(deviceId ? { "X-Meli-Session-Id": deviceId } : {}),
            },
            body: JSON.stringify(requestBody),
          });

          const data = (await response.json()) as CheckoutResponsePayload &
            Partial<StructuredCheckoutError> & { error?: string };

          if (response.ok) {
            pendingTokenRef.current = null;
            if (mode === "pay_and_repeat") {
              // Keep card mounted and clear ONLY CVV
              securityCodeValidRef.current = false;
              setCvvResetKey((k) => k + 1);
              setRepeatBanner(
                `Pedido ${data.orderNumber} aprovado! Digite o CVV para repetir.`
              );
              window.setTimeout(() => focusField("securityCode"), 250);
            }
            onSuccess(data, mode);
            return;
          }

          const structured: StructuredCheckoutError = {
            code: data.code || "CHECKOUT_ERROR",
            message:
              data.message ||
              data.error ||
              "Não foi possível processar o pagamento.",
            field: data.field ?? null,
            retryWithSameToken: Boolean(data.retryWithSameToken),
            offerPix: Boolean(data.offerPix),
          };

          if (structured.retryWithSameToken && attempt < maxAttempts) {
            lastError = structured;
            await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
            continue;
          }

          if (!structured.retryWithSameToken) {
            // Card error: discard consumed token so next submit re-tokenizes edited field
            pendingTokenRef.current = null;
          }

          setErrorState(structured);
          if (structured.field) {
            focusField(structured.field);
          }
          return;
        } catch {
          lastError = {
            code: "NETWORK_ERROR",
            message: "Falha de conexão. Tentando novamente com segurança...",
            field: null,
            retryWithSameToken: true,
            offerPix: false,
          };
          if (attempt < maxAttempts) {
            await new Promise((resolve) => setTimeout(resolve, 700 * attempt));
            continue;
          }
        }
      }

      if (lastError) {
        setErrorState({
          ...lastError,
          message:
            "Erro temporário de rede. Clique em Pagar novamente — os dados do cartão foram mantidos.",
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={showPayAndRepeat
        ? "space-y-4 pb-[calc(8.5rem+env(safe-area-inset-bottom))] sm:pb-0"
        : "space-y-4 pb-[calc(5rem+env(safe-area-inset-bottom))] sm:pb-0"}
      data-mp-credit-card={brickCustomization.paymentMethods.creditCard}
      data-mp-max-installments={brickCustomization.paymentMethods.maxInstallments}
    >
      {!hideEmailField && (
        <div>
          <label
            htmlFor="card-checkout-email"
            className="block text-xs font-medium text-ink-secondary"
          >
            E-mail
          </label>
          <input
            ref={emailInputRef}
            id="card-checkout-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => onEmailChange(e.target.value)}
            placeholder="cliente@exemplo.com.br"
            className="mt-1.5 h-11 w-full rounded-xl border border-hairline bg-white px-3.5 text-sm text-ink outline-none transition-colors focus:border-cobalt"
          />
        </div>
      )}

      {allowSavedCards && savedCardsSlot}

      {!publicKey ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
          <strong>Chave pública pendente:</strong> defina{" "}
          <code className="font-mono">NEXT_PUBLIC_MERCADO_PAGO_PUBLIC_KEY</code>{" "}
          no <code className="font-mono">.env.local</code> para carregar os
          campos seguros do cartão.
        </div>
      ) : selectedSavedCard ? (
        /* Saved card mode: mount ONLY CVV iframe + createCardToken({ cardId }) */
        <div className="space-y-4 rounded-xl border border-cobalt/30 bg-cobalt/[0.03] p-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-ink">
                {selectedSavedCard.brand} •••• {selectedSavedCard.lastFour}
              </p>
              <p className="font-mono text-xs text-ink-muted">
                Validade {String(selectedSavedCard.expirationMonth).padStart(2, "0")}/
                {String(selectedSavedCard.expirationYear).slice(-2)}
              </p>
            </div>
            {onUseAnotherCard && (
              <button
                id="use-another-card-link"
                type="button"
                onClick={onUseAnotherCard}
                className="text-xs font-medium text-cobalt underline-offset-2 hover:underline"
              >
                Usar outro cartão
              </button>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-ink-secondary">
              CVV ({selectedSavedCard.securityCodeLength} dígitos)
            </label>
            <div
              className={`mp-secure-field mt-1.5 ${
                errorState?.field === "securityCode" ? "!border-red-500" : ""
              }`}
            >
              <SecurityCode
                key={`saved-cvv-${selectedSavedCard.cardId}-${cvvResetKey}`}
                placeholder={
                  selectedSavedCard.securityCodeLength === 4 ? "0000" : "CVV"
                }
                length={selectedSavedCard.securityCodeLength}
                style={FIELD_STYLE}
                onReady={handleSavedSecurityCodeReady}
                onChange={handleSecureFieldChange}
                onValidityChange={handleSavedSecurityCodeValidityChange}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="saved-card-installments"
              className="block text-xs font-medium text-ink-secondary"
            >
              Parcelas
            </label>
            <select
              id="saved-card-installments"
              value={selectedInstallments}
              onChange={(e) => setSelectedInstallments(Number(e.target.value))}
              className="mt-1.5 h-11 w-full rounded-xl border border-hairline bg-white px-3.5 text-sm text-ink outline-none transition-colors focus:border-cobalt"
            >
              {installmentOptions.map((opt) => (
                <option key={opt.installments} value={opt.installments}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : (
        /* New card minimal form: Número -> Validade -> CVV -> Titular -> CPF */
        <div className="space-y-3.5">
          {/* 1. Número do cartão */}
          <div>
            <div className="flex items-center justify-between">
              <label className="block text-xs font-medium text-ink-secondary">
                Número do cartão
              </label>
              {brandLabel && (
                <span className="rounded-full bg-subtle px-2 py-0.5 font-mono text-[11px] font-medium text-ink">
                  {brandLabel}
                </span>
              )}
            </div>
            <div
              className={`mp-secure-field mt-1.5 ${
                errorState?.field === "cardNumber" ? "!border-red-500" : ""
              }`}
            >
              <CardNumber
                placeholder="0000 0000 0000 0000"
                enableLuhnValidation={true}
                style={FIELD_STYLE}
                onReady={handleCardNumberReady}
                onBinChange={handleCardNumberBinChange}
                onChange={handleSecureFieldChange}
                onValidityChange={handleCardNumberValidityChange}
              />
            </div>
          </div>

          {/* 2. Validade + 3. CVV */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-ink-secondary">
                Validade
              </label>
              <div
                className={`mp-secure-field mt-1.5 ${
                  errorState?.field === "expirationDate" ? "!border-red-500" : ""
                }`}
              >
                <ExpirationDate
                  mode="short"
                  placeholder="MM/AA"
                  style={FIELD_STYLE}
                  onChange={handleSecureFieldChange}
                  onValidityChange={handleExpirationValidityChange}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-ink-secondary">
                CVV
              </label>
              <div
                className={`mp-secure-field mt-1.5 ${
                  errorState?.field === "securityCode" ? "!border-red-500" : ""
                }`}
              >
                <SecurityCode
                  key={`new-cvv-${cvvResetKey}`}
                  placeholder="CVV"
                  style={FIELD_STYLE}
                  onChange={handleSecureFieldChange}
                  onValidityChange={handleSecurityCodeValidityChange}
                />
              </div>
            </div>
          </div>

          {/* 4. Nome do titular (pré-preenchido pelo comprador e editável) */}
          <div>
            <label
              htmlFor="card-holder-name"
              className="block text-xs font-medium text-ink-secondary"
            >
              Nome do titular
            </label>
            <input
              ref={cardholderInputRef}
              id="card-holder-name"
              type="text"
              autoComplete="cc-name"
              value={cardholderName}
              onChange={(e) => {
                invalidatePendingToken();
                setCardholderNameOverride(e.target.value);
              }}
              placeholder="Como impresso no cartão"
              className={`mt-1.5 h-11 w-full rounded-xl border bg-white px-3.5 text-sm uppercase text-ink outline-none transition-colors focus:border-cobalt ${
                errorState?.field === "cardholderName"
                  ? "border-red-500"
                  : "border-hairline"
              }`}
            />
          </div>

          {/* 5. CPF/CNPJ do titular (pré-preenchido pelo comprador e editável) */}
          <div>
            <div className="flex items-center justify-between">
              <label
                htmlFor="card-holder-doc"
                className="block text-xs font-medium text-ink-secondary"
              >
                {docType} do titular
              </label>
              <button
                id="toggle-doc-type-link"
                type="button"
                onClick={() => {
                  invalidatePendingToken();
                  const next = docType === "CPF" ? "CNPJ" : "CPF";
                  setDocTypeOverride(next);
                  setDocNumberOverride(formatDocInput(docNumber, next));
                }}
                className="text-[11px] font-medium text-ink-muted underline-offset-2 hover:text-cobalt hover:underline"
              >
                {docType === "CPF" ? "Usar CNPJ" : "Usar CPF"}
              </button>
            </div>
            <input
              ref={docInputRef}
              id="card-holder-doc"
              type="text"
              inputMode="numeric"
              value={docNumber}
              onChange={(e) => {
                invalidatePendingToken();
                setDocNumberOverride(formatDocInput(e.target.value, docType));
              }}
              placeholder={
                docType === "CPF" ? "000.000.000-00" : "00.000.000/0000-00"
              }
              className="mt-1.5 h-11 w-full rounded-xl border border-hairline bg-white px-3.5 font-mono text-sm text-ink outline-none transition-colors focus:border-cobalt"
            />
          </div>

          {/* Parcelas: 1x pré-selecionado, máx 6 por env, valor da parcela na opção */}
          <div>
            <label
              htmlFor="card-installments-select"
              className="block text-xs font-medium text-ink-secondary"
            >
              Parcelas
            </label>
            <select
              id="card-installments-select"
              value={selectedInstallments}
              onChange={(e) => setSelectedInstallments(Number(e.target.value))}
              className="mt-1.5 h-11 w-full rounded-xl border border-hairline bg-white px-3.5 text-sm text-ink outline-none transition-colors focus:border-cobalt"
            >
              {installmentOptions.map((opt) => (
                <option key={opt.installments} value={opt.installments}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {allowSavedCards && (
          <label className="flex cursor-pointer items-center gap-2.5 pt-1 text-xs text-ink-secondary">
            <input
              id="save-card-checkbox"
              type="checkbox"
              checked={saveCard}
              onChange={(e) => setSaveCard(e.target.checked)}
              className="h-4 w-4 rounded border-hairline accent-cobalt"
            />
            <span>Salvar cartão para próximas compras</span>
          </label>
          )}
        </div>
      )}

      {/* Repeat approval feedback */}
      {repeatBanner && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs font-medium text-emerald-900"
        >
          {repeatBanner}
        </div>
      )}

      {/* Structured error feedback with optional Pix fallback */}
      {errorState && (
        <div
          role="alert"
          className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-900"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <span className="font-medium">{errorState.message}</span>
          </div>

          {errorState.offerPix && onSwitchToPix && (
            <button
              id="fallback-pay-with-pix-btn"
              type="button"
              onClick={onSwitchToPix}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-accent px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700"
            >
              <QrCode className="h-3.5 w-3.5" />
              <span>Pagar com Pix</span>
            </button>
          )}
        </div>
      )}

      {/* Mobile payment bar with room for the device safe area (disabled ONLY during submit) */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-hairline bg-card/95 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 backdrop-blur-sm sm:sticky sm:inset-x-auto sm:-mx-2 sm:px-2 sm:pb-2">
        <div className={showPayAndRepeat ? "grid grid-cols-1 gap-2 sm:grid-cols-2" : ""}>
          <button
            id="card-pay-button"
            type="button"
            disabled={submitting}
            onClick={() => void executePayment("pay")}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-cobalt px-5 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#1236be] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Processando...</span>
              </>
            ) : (
              <>
                <Lock className="h-4 w-4" />
                <span>Pagar {formatBrlFromCents(amountCents)}</span>
              </>
            )}
          </button>

          {showPayAndRepeat && (
            <button
              id="card-pay-and-repeat-button"
              type="button"
              disabled={submitting}
              onClick={() => void executePayment("pay_and_repeat")}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-ink bg-ink px-5 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-ink/85 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span>Pagar e repetir</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
