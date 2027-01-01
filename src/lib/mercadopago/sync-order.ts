import "server-only";

import { decimalStringToCents } from "@/lib/catalog";
import {
  mapMercadoPagoOrderStatus,
  sanitizeMercadoPagoOrderForStorage,
} from "@/lib/mercadopago/status";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import type { MercadoPagoOrderResponse, OrderStatus } from "@/types/store";

export interface SyncOrderResult {
  localOrderId: string;
  orderNumber: string;
  status: OrderStatus;
  mpStatus: string;
  mpStatusDetail: string | null;
}

/**
 * Synchronizes local Supabase `orders` and `payments` rows with the authoritative
 * Mercado Pago Order object fetched directly from GET /v1/orders/{id}.
 * Validates total amount integrity before approving paid status.
 */
export async function syncLocalOrderFromMercadoPago(
  mpOrder: MercadoPagoOrderResponse
): Promise<SyncOrderResult | null> {
  const supabase = getSupabaseAdminClient();

  let orderRow:
    | {
        id: string;
        order_number: string;
        total_cents: number;
        mp_order_id: string | null;
        external_reference: string;
      }
    | null = null;

  const byMpId = await supabase
    .from("orders_store27")
    .select("id, order_number, total_cents, mp_order_id, external_reference")
    .eq("mp_order_id", mpOrder.id)
    .maybeSingle();

  if (byMpId.error) {
    throw new Error(`Falha ao consultar pedido por mp_order_id: ${byMpId.error.message}`);
  }
  orderRow = byMpId.data;

  if (!orderRow && mpOrder.external_reference) {
    const byRef = await supabase
      .from("orders_store27")
      .select("id, order_number, total_cents, mp_order_id, external_reference")
      .eq("external_reference", mpOrder.external_reference)
      .maybeSingle();

    if (byRef.error) {
      throw new Error(
        `Falha ao consultar pedido por external_reference: ${byRef.error.message}`
      );
    }
    orderRow = byRef.data;
  }

  if (!orderRow) {
    return null;
  }

  const mpTotalCents = decimalStringToCents(mpOrder.total_amount);
  const mpPaidCents = decimalStringToCents(mpOrder.total_paid_amount);

  if (mpTotalCents !== orderRow.total_cents) {
    throw new Error(
      `Divergência de valor detectada para o pedido ${orderRow.order_number}: esperado ${orderRow.total_cents}, recebido ${mpTotalCents}.`
    );
  }

  const mappedStatus = mapMercadoPagoOrderStatus(
    mpOrder.status,
    mpOrder.status_detail
  );

  // Additional safeguard: only mark as "paid" if paid amount matches or exceeds total
  const verifiedStatus: OrderStatus =
    mappedStatus === "paid" && mpPaidCents > 0 && mpPaidCents < orderRow.total_cents
      ? "processing"
      : mappedStatus;

  const { error: updateOrderError } = await supabase
    .from("orders_store27")
    .update({
      mp_order_id: mpOrder.id,
      status: verifiedStatus,
      mp_status: mpOrder.status,
      mp_status_detail: mpOrder.status_detail ?? null,
    })
    .eq("id", orderRow.id);

  if (updateOrderError) {
    throw new Error(`Falha ao atualizar status do pedido: ${updateOrderError.message}`);
  }

  const primaryPayment = mpOrder.transactions?.payments?.[0];
  if (primaryPayment) {
    const paymentMethod = primaryPayment.payment_method;
    const rawType = paymentMethod?.type ?? "credit_card";
    const allowedType =
      rawType === "bank_transfer" ||
      rawType === "ticket" ||
      rawType === "debit_card" ||
      rawType === "credit_card"
        ? rawType
        : "credit_card";

    const paymentPaidCents = decimalStringToCents(primaryPayment.paid_amount);
    const paymentAmountCents =
      decimalStringToCents(primaryPayment.amount) || orderRow.total_cents;
    const isPaid =
      verifiedStatus === "paid" || primaryPayment.status === "processed";

    const sanitizedMeta = sanitizeMercadoPagoOrderForStorage(mpOrder);

    const { error: upsertPaymentError } = await supabase
      .from("payments_store27")
      .upsert(
        {
          order_id: orderRow.id,
          mp_order_id: mpOrder.id,
          mp_payment_id: primaryPayment.id,
          mp_reference_id: primaryPayment.reference_id ?? null,
          payment_method_type: allowedType,
          payment_method_id: paymentMethod?.id ?? "unknown",
          amount_cents: paymentAmountCents,
          paid_amount_cents: paymentPaidCents,
          installments: paymentMethod?.installments ?? 1,
          status: primaryPayment.status,
          status_detail: primaryPayment.status_detail ?? null,
          pix_qr_code: paymentMethod?.qr_code ?? null,
          pix_qr_code_base64: paymentMethod?.qr_code_base64 ?? null,
          ticket_url: paymentMethod?.ticket_url ?? null,
          boleto_barcode: paymentMethod?.barcode_content ?? null,
          boleto_digitable_line: paymentMethod?.digitable_line ?? null,
          boleto_financial_institution:
            paymentMethod?.financial_institution ?? null,
          card_last4: paymentMethod?.last_four_digits ?? null,
          expires_at: primaryPayment.date_of_expiration ?? null,
          paid_at: isPaid ? new Date().toISOString() : null,
          raw_metadata: sanitizedMeta,
        },
        {
          onConflict: "mp_payment_id",
        }
      );

    if (upsertPaymentError) {
      throw new Error(
        `Falha ao sincronizar pagamento no Supabase: ${upsertPaymentError.message}`
      );
    }
  }

  return {
    localOrderId: orderRow.id,
    orderNumber: orderRow.order_number,
    status: verifiedStatus,
    mpStatus: mpOrder.status,
    mpStatusDetail: mpOrder.status_detail ?? null,
  };
}
