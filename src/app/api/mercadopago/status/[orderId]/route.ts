import { NextResponse, type NextRequest } from "next/server";
import { getMercadoPagoOrderById } from "@/lib/mercadopago/orders";
import { syncLocalOrderFromMercadoPago } from "@/lib/mercadopago/sync-order";
import { sanitizeErrorMessage, verifyOrderAccessToken } from "@/lib/security";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/server";
import type {
  MercadoPagoPaymentType,
  OrderStatus,
  OrderStatusResponsePayload,
} from "@/types/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const NON_FINAL_STATUSES = new Set<OrderStatus>([
  "pending",
  "awaiting_payment",
  "processing",
]);

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ orderId: string }> }
) {
  const { orderId } = await context.params;
  if (!UUID_REGEX.test(orderId)) {
    return NextResponse.json(
      { error: "Identificador de pedido inválido.", code: "INVALID_ORDER_ID" },
      { status: 400 }
    );
  }

  const providedToken =
    request.headers.get("x-order-token") ||
    request.nextUrl.searchParams.get("token");

  if (!providedToken) {
    return NextResponse.json(
      {
        error: "Token de acesso do pedido é obrigatório.",
        code: "ORDER_TOKEN_REQUIRED",
      },
      { status: 401 }
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      {
        error: "Supabase não configurado no servidor.",
        code: "MISSING_CONFIGURATION",
      },
      { status: 503 }
    );
  }

  try {
    const supabase = getSupabaseAdminClient();

    const { data: orderRow, error: orderError } = await supabase
      .from("orders_store27")
      .select(
        "id, order_number, mp_order_id, environment, status, mp_status, mp_status_detail, subtotal_cents, shipping_cents, total_cents, customer_name, customer_email, access_token_hash, created_at, updated_at"
      )
      .eq("id", orderId)
      .maybeSingle();

    if (orderError) {
      throw new Error(orderError.message);
    }

    if (!orderRow) {
      return NextResponse.json(
        { error: "Pedido não encontrado.", code: "ORDER_NOT_FOUND" },
        { status: 404 }
      );
    }

    // Strict ownership verification using constant-time SHA-256 hash comparison
    if (!verifyOrderAccessToken(providedToken, orderRow.access_token_hash)) {
      return NextResponse.json(
        {
          error: "Acesso não autorizado a este pedido.",
          code: "FORBIDDEN_ORDER_ACCESS",
        },
        { status: 403 }
      );
    }

    // Reconcile directly with Mercado Pago Orders API when order is still open
    const shouldRefresh =
      request.nextUrl.searchParams.get("refresh") !== "false" &&
      Boolean(orderRow.mp_order_id) &&
      NON_FINAL_STATUSES.has(orderRow.status as OrderStatus);

    if (shouldRefresh && orderRow.mp_order_id) {
      try {
        const freshMpOrder = await getMercadoPagoOrderById(orderRow.mp_order_id);
        await syncLocalOrderFromMercadoPago(freshMpOrder);
      } catch {
        // Fallback gracefully to persisted Supabase state if MP is momentarily unavailable
      }
    }

    const [freshOrderQuery, itemsQuery, paymentQuery] = await Promise.all([
      supabase
        .from("orders_store27")
        .select(
          "id, order_number, mp_order_id, environment, status, mp_status, mp_status_detail, subtotal_cents, shipping_cents, total_cents, customer_name, customer_email, created_at, updated_at"
        )
        .eq("id", orderId)
        .single(),
      supabase
        .from("order_items_store27")
        .select(
          "product_id, product_sku, product_name, unit_price_cents, quantity, line_total_cents"
        )
        .eq("order_id", orderId)
        .order("created_at", { ascending: true }),
      supabase
        .from("payments_store27")
        .select(
          "mp_payment_id, payment_method_type, payment_method_id, installments, status, status_detail, pix_qr_code, pix_qr_code_base64, ticket_url, boleto_barcode, boleto_digitable_line, boleto_financial_institution, expires_at, paid_at"
        )
        .eq("order_id", orderId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    if (freshOrderQuery.error || !freshOrderQuery.data) {
      throw new Error(freshOrderQuery.error?.message ?? "Erro ao reler pedido.");
    }

    const latestOrder = freshOrderQuery.data;
    const latestPayment = paymentQuery.data;

    const payload: OrderStatusResponsePayload = {
      orderId: latestOrder.id,
      orderNumber: latestOrder.order_number,
      mpOrderId: latestOrder.mp_order_id,
      environment: latestOrder.environment as "test" | "production",
      status: latestOrder.status as OrderStatus,
      mpStatus: latestOrder.mp_status,
      mpStatusDetail: latestOrder.mp_status_detail,
      subtotalCents: latestOrder.subtotal_cents,
      shippingCents: latestOrder.shipping_cents,
      totalCents: latestOrder.total_cents,
      customerName: latestOrder.customer_name,
      customerEmail: latestOrder.customer_email,
      createdAt: latestOrder.created_at,
      updatedAt: latestOrder.updated_at,
      items: (itemsQuery.data ?? []).map((item) => ({
        productId: item.product_id,
        productSku: item.product_sku,
        productName: item.product_name,
        unitPriceCents: item.unit_price_cents,
        quantity: item.quantity,
        lineTotalCents: item.line_total_cents,
      })),
      payment: latestPayment
        ? {
            mpPaymentId: latestPayment.mp_payment_id,
            paymentMethodType:
              latestPayment.payment_method_type as MercadoPagoPaymentType,
            paymentMethodId: latestPayment.payment_method_id,
            installments: latestPayment.installments,
            status: latestPayment.status,
            statusDetail: latestPayment.status_detail,
            pixQrCode: latestPayment.pix_qr_code,
            pixQrCodeBase64: latestPayment.pix_qr_code_base64,
            ticketUrl: latestPayment.ticket_url,
            boletoBarcode: latestPayment.boleto_barcode,
            boletoDigitableLine: latestPayment.boleto_digitable_line,
            boletoFinancialInstitution: latestPayment.boleto_financial_institution,
            expiresAt: latestPayment.expires_at,
            paidAt: latestPayment.paid_at,
          }
        : null,
    };

    return NextResponse.json(payload, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: sanitizeErrorMessage(error),
        code: "ORDER_STATUS_ERROR",
      },
      { status: 500 }
    );
  }
}
