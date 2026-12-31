"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Loader2,
  QrCode,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { StoreFooter } from "@/components/layout/StoreFooter";
import { StoreHeader } from "@/components/layout/StoreHeader";
import { formatBrlFromCents } from "@/lib/catalog";
import { getOrderStatusPresentation } from "@/lib/mercadopago/status";
import type {
  CheckoutResponsePayload,
  OrderStatus,
  OrderStatusResponsePayload,
} from "@/types/store";

interface OrderStatusClientProps {
  orderId: string;
  token: string;
}

const POLLABLE_STATUSES = new Set<OrderStatus>([
  "pending",
  "awaiting_payment",
  "processing",
]);

function getQrDataUri(base64: string): string {
  if (base64.startsWith("data:")) return base64;
  // PNG starts with iVBORw0KGgo; JPEG starts with /9j/
  const mime = base64.startsWith("/9j/") ? "image/jpeg" : "image/png";
  return `data:${mime};base64,${base64}`;
}

export function OrderStatusClient({ orderId, token }: OrderStatusClientProps) {
  const [order, setOrder] = useState<OrderStatusResponsePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const fetchOrderStatus = useCallback(
    async (silent = false) => {
      if (!token) {
        setError("Token de acesso do pedido ausente na URL.");
        setLoading(false);
        return;
      }

      if (!silent) setRefreshing(true);

      try {
        const response = await fetch(
          `/api/mercadopago/status/${encodeURIComponent(orderId)}`,
          {
            method: "GET",
            headers: {
              "x-order-token": token,
            },
            cache: "no-store",
          }
        );

        const data = (await response.json()) as OrderStatusResponsePayload & {
          error?: string;
        };

        if (!response.ok) {
          throw new Error(data.error || "Não foi possível consultar o pedido.");
        }

        setOrder(data);
        setError(null);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Erro ao consultar o status do pedido."
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [orderId, token]
  );

  // Hydrate initial state from sessionStorage if just redirected from checkout, then fetch live status
  useEffect(() => {
    let active = true;

    const loadInitial = async () => {
      try {
        const cached = window.sessionStorage.getItem(`store27_order_${orderId}`);
        if (cached && active) {
          const parsed = JSON.parse(cached) as CheckoutResponsePayload;
          if (parsed && parsed.orderId === orderId) {
            setOrder({
              orderId: parsed.orderId,
              orderNumber: parsed.orderNumber,
              mpOrderId: parsed.mpOrderId,
              environment: parsed.environment,
              status: parsed.status,
              mpStatus: parsed.mpStatus,
              mpStatusDetail: parsed.mpStatusDetail,
              subtotalCents: parsed.subtotalCents,
              shippingCents: parsed.shippingCents,
              totalCents: parsed.totalCents,
              customerName: "",
              customerEmail: "",
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              items: [],
              payment: {
                mpPaymentId: parsed.payment.mpPaymentId,
                paymentMethodType:
                  parsed.payment.method === "pix"
                    ? "bank_transfer"
                    : parsed.payment.method === "boleto"
                      ? "ticket"
                      : "credit_card",
                paymentMethodId: parsed.payment.paymentMethodId,
                installments: parsed.payment.installments,
                status: parsed.payment.status,
                statusDetail: parsed.payment.statusDetail,
                pixQrCode: parsed.payment.pix?.qrCode ?? null,
                pixQrCodeBase64: parsed.payment.pix?.qrCodeBase64 ?? null,
                ticketUrl:
                  parsed.payment.pix?.ticketUrl ??
                  parsed.payment.boleto?.ticketUrl ??
                  null,
                boletoBarcode: parsed.payment.boleto?.barcodeContent ?? null,
                boletoDigitableLine:
                  parsed.payment.boleto?.digitableLine ?? null,
                boletoFinancialInstitution:
                  parsed.payment.boleto?.financialInstitution ?? null,
                expiresAt:
                  parsed.payment.pix?.expiresAt ??
                  parsed.payment.boleto?.expiresAt ??
                  null,
                paidAt: null,
              },
            });
            setLoading(false);
          }
        }
      } catch {
        // Ignore storage read issues
      }

      if (active) {
        await fetchOrderStatus(false);
      }
    };

    void loadInitial();

    return () => {
      active = false;
    };
  }, [orderId, fetchOrderStatus]);

  // Automatic status polling while payment is pending/awaiting confirmation
  useEffect(() => {
    if (!order || !POLLABLE_STATUSES.has(order.status)) return;

    const timer = window.setInterval(() => {
      void fetchOrderStatus(true);
    }, 5000);

    return () => window.clearInterval(timer);
  }, [order, fetchOrderStatus]);

  const handleCopy = async (field: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const presentation = order
    ? getOrderStatusPresentation(order.status, order.mpStatusDetail)
    : null;

  return (
    <div className="flex min-h-screen flex-col">
      <StoreHeader
        environment={order?.environment ?? "test"}
        showCartButton={false}
      />

      <main className="mx-auto w-full max-w-4xl flex-1 px-5 py-10 sm:px-8">
        {loading && !order ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-hairline bg-card py-20">
            <Loader2 className="h-6 w-6 animate-spin text-cobalt" />
            <p className="mt-3 text-sm text-ink-secondary">
              Consultando status do pedido no servidor...
            </p>
          </div>
        ) : error && !order ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-8 text-center">
            <AlertCircle className="mx-auto h-8 w-8 text-red-600" />
            <h1 className="mt-3 text-lg font-semibold text-red-950">
              Não foi possível carregar o pedido
            </h1>
            <p className="mt-1 text-sm text-red-800">{error}</p>
            <Link
              href="/"
              className="mt-5 inline-flex rounded-xl bg-ink px-5 py-2.5 text-xs font-semibold text-white"
            >
              Voltar para a Store27 Eletros
            </Link>
          </div>
        ) : order && presentation ? (
          <div className="space-y-6">
            {/* Status Banner */}
            <section className="rounded-2xl border border-hairline bg-card p-6 sm:p-8">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  {presentation.tone === "success" && (
                    <CheckCircle2 className="mt-0.5 h-7 w-7 shrink-0 text-emerald-accent" />
                  )}
                  {presentation.tone === "warning" && (
                    <Clock className="mt-0.5 h-7 w-7 shrink-0 text-amber-600" />
                  )}
                  {presentation.tone === "info" && (
                    <Loader2 className="mt-0.5 h-7 w-7 shrink-0 animate-spin text-cobalt" />
                  )}
                  {presentation.tone === "danger" && (
                    <XCircle className="mt-0.5 h-7 w-7 shrink-0 text-red-600" />
                  )}
                  {presentation.tone === "neutral" && (
                    <Clock className="mt-0.5 h-7 w-7 shrink-0 text-ink-secondary" />
                  )}

                  <div>
                    <p className="font-mono text-xs uppercase tracking-[0.14em] text-ink-muted">
                      Pedido {order.orderNumber}
                    </p>
                    <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink">
                      {presentation.label}
                    </h1>
                    <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-ink-secondary">
                      {presentation.description}
                    </p>
                  </div>
                </div>

                <button
                  id="refresh-order-status-btn"
                  type="button"
                  onClick={() => void fetchOrderStatus(false)}
                  disabled={refreshing}
                  className="inline-flex items-center gap-2 rounded-xl border border-hairline bg-canvas px-4 py-2 text-xs font-medium text-ink transition-colors hover:border-ink/30 disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                  />
                  <span>Atualizar status</span>
                </button>
              </div>

              {POLLABLE_STATUSES.has(order.status) && (
                <div className="mt-5 flex items-center gap-2 rounded-xl border border-hairline bg-canvas px-4 py-2.5 text-xs text-ink-secondary">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-cobalt" />
                  <span>
                    Aguardando confirmação automática via Webhook do Mercado Pago
                    (verificando a cada 5 segundos).
                  </span>
                </div>
              )}
            </section>

            {/* PIX Payment Details */}
            {order.payment?.paymentMethodType === "bank_transfer" &&
              order.status !== "paid" &&
              (order.payment.pixQrCodeBase64 || order.payment.pixQrCode) && (
                <section className="rounded-2xl border border-hairline bg-card p-6 sm:p-8">
                  <div className="flex items-center gap-2">
                    <QrCode className="h-5 w-5 text-cobalt" />
                    <h2 className="text-base font-semibold text-ink">
                      Pague com Pix agora
                    </h2>
                  </div>

                  <div className="mt-6 grid gap-6 md:grid-cols-12 md:items-center">
                    {order.payment.pixQrCodeBase64 && (
                      <div className="flex flex-col items-center rounded-xl border border-hairline bg-white p-5 md:col-span-5">
                        <img
                          src={getQrDataUri(order.payment.pixQrCodeBase64)}
                          alt="QR Code Pix Mercado Pago"
                          className="h-52 w-52 object-contain"
                        />
                        <p className="mt-2.5 text-center text-xs text-ink-secondary">
                          Escaneie com o app do seu banco
                        </p>
                      </div>
                    )}

                    <div className="space-y-4 md:col-span-7">
                      {order.payment.pixQrCode && (
                        <div>
                          <label
                            htmlFor="pix-copy-paste"
                            className="block text-xs font-semibold text-ink"
                          >
                            Pix Copia e Cola
                          </label>
                          <textarea
                            id="pix-copy-paste"
                            readOnly
                            rows={4}
                            value={order.payment.pixQrCode}
                            className="mt-1.5 w-full rounded-xl border border-hairline bg-canvas p-3 font-mono text-xs text-ink"
                          />
                          <button
                            id="copy-pix-code-btn"
                            type="button"
                            onClick={() =>
                              handleCopy("pix", order.payment!.pixQrCode!)
                            }
                            className="mt-2.5 inline-flex items-center gap-2 rounded-xl bg-cobalt px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#1236be]"
                          >
                            {copiedField === "pix" ? (
                              <>
                                <Check className="h-4 w-4" />
                                <span>Código Pix copiado</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-4 w-4" />
                                <span>Copiar código Pix</span>
                              </>
                            )}
                          </button>
                        </div>
                      )}

                      {order.payment.ticketUrl && (
                        <a
                          href={order.payment.ticketUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-cobalt hover:underline"
                        >
                          <span>Abrir instruções no Mercado Pago</span>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  </div>
                </section>
              )}

            {/* Boleto Payment Details */}
            {order.payment?.paymentMethodType === "ticket" &&
              order.status !== "paid" && (
                <section className="rounded-2xl border border-hairline bg-card p-6 sm:p-8">
                  <div className="flex items-center gap-2">
                    <FileText className="h-5 w-5 text-cobalt" />
                    <h2 className="text-base font-semibold text-ink">
                      Boleto Bancário emitido
                    </h2>
                  </div>

                  <div className="mt-5 space-y-4">
                    {order.payment.boletoDigitableLine && (
                      <div>
                        <label
                          htmlFor="boleto-digitable-line"
                          className="block text-xs font-semibold text-ink"
                        >
                          Linha digitável
                        </label>
                        <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
                          <input
                            id="boleto-digitable-line"
                            type="text"
                            readOnly
                            value={order.payment.boletoDigitableLine}
                            className="h-11 flex-1 rounded-xl border border-hairline bg-canvas px-3.5 font-mono text-xs text-ink"
                          />
                          <button
                            id="copy-boleto-line-btn"
                            type="button"
                            onClick={() =>
                              handleCopy(
                                "boleto",
                                order.payment!.boletoDigitableLine!
                              )
                            }
                            className="inline-flex items-center justify-center gap-2 rounded-xl bg-ink px-4 py-2.5 text-xs font-semibold text-white hover:bg-ink/85"
                          >
                            {copiedField === "boleto" ? (
                              <>
                                <Check className="h-4 w-4" />
                                <span>Copiado</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-4 w-4" />
                                <span>Copiar linha</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-4 pt-2">
                      {order.payment.ticketUrl && (
                        <a
                          id="open-boleto-pdf-link"
                          href={order.payment.ticketUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 rounded-xl bg-cobalt px-5 py-3 text-xs font-semibold text-white hover:bg-[#1236be]"
                        >
                          <span>Abrir / Imprimir Boleto PDF</span>
                          <ExternalLink className="h-4 w-4" />
                        </a>
                      )}
                      {order.payment.boletoFinancialInstitution && (
                        <span className="font-mono text-xs text-ink-muted">
                          Instituição: {order.payment.boletoFinancialInstitution}
                        </span>
                      )}
                    </div>
                  </div>
                </section>
              )}

            {/* Order Items & Financial Summary */}
            <section className="rounded-2xl border border-hairline bg-card p-6 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-4">
                <h2 className="text-base font-semibold text-ink">
                  Detalhes do pedido
                </h2>
                {order.mpOrderId && (
                  <span className="font-mono text-xs text-ink-muted">
                    MP Order: {order.mpOrderId}
                  </span>
                )}
              </div>

              {order.items.length > 0 && (
                <ul className="divide-y divide-hairline py-2">
                  {order.items.map((item) => (
                    <li
                      key={`${item.productId}-${item.productSku}`}
                      className="flex items-center justify-between gap-4 py-3 text-sm"
                    >
                      <div>
                        <p className="font-medium text-ink">{item.productName}</p>
                        <p className="font-mono text-xs text-ink-muted">
                          {item.productSku} · Qtd {item.quantity} ×{" "}
                          {formatBrlFromCents(item.unitPriceCents)}
                        </p>
                      </div>
                      <span className="font-mono font-semibold text-ink">
                        {formatBrlFromCents(item.lineTotalCents)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              <div className="mt-3 space-y-2 border-t border-hairline pt-4 text-sm">
                <div className="flex justify-between text-ink-secondary">
                  <span>Subtotal</span>
                  <span className="font-mono text-ink">
                    {formatBrlFromCents(order.subtotalCents)}
                  </span>
                </div>
                <div className="flex justify-between text-ink-secondary">
                  <span>Frete</span>
                  <span className="font-mono text-ink">
                    {order.shippingCents === 0
                      ? "Grátis"
                      : formatBrlFromCents(order.shippingCents)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-hairline pt-2.5 text-base font-bold text-ink">
                  <span>Total</span>
                  <span className="font-mono">
                    {formatBrlFromCents(order.totalCents)}
                  </span>
                </div>
                {order.payment && (
                  <p className="pt-1 font-mono text-xs text-ink-muted">
                    Meio: {order.payment.paymentMethodId.toUpperCase()} ·{" "}
                    {order.payment.installments}x · Status MP:{" "}
                    {order.mpStatus ?? order.payment.status}
                    {order.mpStatusDetail ? ` (${order.mpStatusDetail})` : ""}
                  </p>
                )}
              </div>

              <div className="mt-6 flex flex-wrap gap-3">
                <Link
                  href="/"
                  className="rounded-xl border border-hairline bg-canvas px-5 py-2.5 text-xs font-semibold text-ink hover:border-ink/30"
                >
                  Continuar comprando
                </Link>
                {(order.status === "failed" || order.status === "canceled") && (
                  <Link
                    href="/checkout"
                    className="rounded-xl bg-cobalt px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1236be]"
                  >
                    Tentar outro pagamento
                  </Link>
                )}
              </div>
            </section>
          </div>
        ) : null}
      </main>

      <StoreFooter />
    </div>
  );
}
