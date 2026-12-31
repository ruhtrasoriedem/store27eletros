import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { decimalStringToCents } from "@/lib/catalog";
import {
  ConfigurationError,
  getMercadoPagoServerConfig,
} from "@/lib/mercadopago/config";
import {
  createMercadoPagoOrder,
  MercadoPagoOrdersApiError,
} from "@/lib/mercadopago/orders";
import { buildMercadoPagoOrderPayload } from "@/lib/mercadopago/payload";
import {
  mapMercadoPagoOrderStatus,
  sanitizeMercadoPagoOrderForStorage,
} from "@/lib/mercadopago/status";
import {
  calculateAuthoritativeOrderTotals,
  PricingValidationError,
} from "@/lib/pricing";
import {
  generateOrderAccessToken,
  generateOrderNumber,
  sanitizeErrorMessage,
} from "@/lib/security";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import {
  checkoutRequestSchema,
  containsForbiddenRawCardFields,
} from "@/lib/validation/checkout";
import type { CheckoutResponsePayload, Product } from "@/types/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Corpo JSON inválido.", code: "INVALID_JSON" },
      { status: 400 }
    );
  }

  // Hard security block: raw card numbers or CVVs must NEVER hit the backend.
  if (containsForbiddenRawCardFields(rawBody)) {
    return NextResponse.json(
      {
        error:
          "Dados sensíveis de cartão não podem ser enviados ao servidor. Utilize a tokenização via MercadoPago.js V2.",
        code: "FORBIDDEN_RAW_CARD_DATA",
      },
      { status: 400 }
    );
  }

  const parsed = checkoutRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Dados do checkout inválidos.",
        code: "VALIDATION_ERROR",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 400 }
    );
  }

  const checkoutInput = parsed.data;
  const headerIdempotency = request.headers.get("x-idempotency-key")?.trim();
  const idempotencyKey =
    checkoutInput.idempotencyKey ||
    (headerIdempotency && /^[A-Za-z0-9_-]{16,64}$/.test(headerIdempotency)
      ? headerIdempotency
      : crypto.randomUUID());

  try {
    // Verify required server configuration upfront before creating DB records
    const mpConfig = getMercadoPagoServerConfig();
    const supabase = getSupabaseAdminClient();

    // Prevent duplicate checkout submissions using idempotency key
    const existingOrderLookup = await supabase
      .from("orders")
      .select("id, order_number, mp_order_id, status")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();

    if (existingOrderLookup.error) {
      throw new Error(existingOrderLookup.error.message);
    }

    if (existingOrderLookup.data) {
      return NextResponse.json(
        {
          error:
            "Esta tentativa de pagamento já foi registrada. Aguarde a confirmação ou gere um novo pedido.",
          code: "DUPLICATE_IDEMPOTENCY_KEY",
          orderNumber: existingOrderLookup.data.order_number,
        },
        { status: 409 }
      );
    }

    // Fetch authoritative products exclusively from Supabase (never trust frontend prices)
    const productIds = Array.from(
      new Set(checkoutInput.items.map((item) => item.productId))
    );

    const { data: dbProducts, error: productsError } = await supabase
      .from("products")
      .select(
        "id, slug, sku, name, short_description, description, category, price_cents, compare_at_price_cents, currency, stock_quantity, image_url, specs, featured, active"
      )
      .in("id", productIds);

    if (productsError) {
      throw new Error(`Falha ao carregar produtos no banco: ${productsError.message}`);
    }

    const totals = calculateAuthoritativeOrderTotals(
      checkoutInput.items,
      (dbProducts ?? []) as Product[]
    );

    const orderNumber = generateOrderNumber();
    const externalReference = crypto.randomUUID();
    const { rawToken, tokenHash } = generateOrderAccessToken();
    const docLast4 = checkoutInput.payer.identificationNumber.slice(-4);

    // Persist local order first so external_reference is traceable before hitting Mercado Pago
    const { data: createdOrder, error: createOrderError } = await supabase
      .from("orders")
      .insert({
        order_number: orderNumber,
        external_reference: externalReference,
        environment: mpConfig.environment,
        status: "pending",
        subtotal_cents: totals.subtotalCents,
        shipping_cents: totals.shippingCents,
        total_cents: totals.totalCents,
        currency: "BRL",
        customer_name: `${checkoutInput.payer.firstName} ${checkoutInput.payer.lastName}`.trim(),
        customer_email: checkoutInput.payer.email,
        customer_doc_type: checkoutInput.payer.identificationType,
        customer_doc_last4: docLast4,
        customer_phone: checkoutInput.payer.phone ?? null,
        shipping_address: checkoutInput.payer.address,
        access_token_hash: tokenHash,
        idempotency_key: idempotencyKey,
      })
      .select("id, order_number, external_reference")
      .single();

    if (createOrderError || !createdOrder) {
      throw new Error(
        `Falha ao criar pedido no Supabase: ${createOrderError?.message ?? "sem retorno"}`
      );
    }

    const { error: itemsInsertError } = await supabase.from("order_items").insert(
      totals.lines.map((line) => ({
        order_id: createdOrder.id,
        product_id: line.productId,
        product_sku: line.productSku,
        product_name: line.productName,
        unit_price_cents: line.unitPriceCents,
        quantity: line.quantity,
        line_total_cents: line.lineTotalCents,
      }))
    );

    if (itemsInsertError) {
      await supabase.from("orders").delete().eq("id", createdOrder.id);
      throw new Error(`Falha ao salvar itens do pedido: ${itemsInsertError.message}`);
    }

    const mpPayload = buildMercadoPagoOrderPayload({
      externalReference,
      orderNumber,
      totals,
      request: checkoutInput,
    });

    let mpResult: Awaited<ReturnType<typeof createMercadoPagoOrder>>;
    try {
      mpResult = await createMercadoPagoOrder(mpPayload, idempotencyKey);
    } catch (mpError) {
      await supabase
        .from("orders")
        .update({
          status: "failed",
          mp_status: "failed",
          mp_status_detail: sanitizeErrorMessage(mpError).slice(0, 120),
        })
        .eq("id", createdOrder.id);
      throw mpError;
    }

    const { order: mpOrder, environment } = mpResult;
    const mappedStatus = mapMercadoPagoOrderStatus(
      mpOrder.status,
      mpOrder.status_detail
    );
    const primaryPayment = mpOrder.transactions?.payments?.[0];
    const pm = primaryPayment?.payment_method;

    const { error: updateOrderError } = await supabase
      .from("orders")
      .update({
        mp_order_id: mpOrder.id,
        status: mappedStatus,
        mp_status: mpOrder.status,
        mp_status_detail: mpOrder.status_detail ?? null,
      })
      .eq("id", createdOrder.id);

    if (updateOrderError) {
      throw new Error(
        `Pedido criado no Mercado Pago (${mpOrder.id}), mas falhou ao atualizar banco: ${updateOrderError.message}`
      );
    }

    const resolvedPaymentType =
      checkoutInput.paymentMethod === "pix"
        ? "bank_transfer"
        : checkoutInput.paymentMethod === "boleto"
          ? "ticket"
          : "credit_card";

    const resolvedPaymentMethodId =
      pm?.id ||
      (checkoutInput.paymentMethod === "credit_card"
        ? checkoutInput.card!.paymentMethodId
        : checkoutInput.paymentMethod);

    const resolvedInstallments =
      pm?.installments ||
      (checkoutInput.paymentMethod === "credit_card"
        ? checkoutInput.card!.installments
        : 1);

    const paidAmountCents = decimalStringToCents(primaryPayment?.paid_amount);
    const isPaidNow = mappedStatus === "paid";

    const { error: paymentInsertError } = await supabase.from("payments").insert({
      order_id: createdOrder.id,
      mp_order_id: mpOrder.id,
      mp_payment_id: primaryPayment?.id ?? null,
      mp_reference_id: primaryPayment?.reference_id ?? null,
      payment_method_type: resolvedPaymentType,
      payment_method_id: resolvedPaymentMethodId,
      amount_cents: totals.totalCents,
      paid_amount_cents: paidAmountCents,
      installments: resolvedInstallments,
      status: primaryPayment?.status ?? mpOrder.status,
      status_detail: primaryPayment?.status_detail ?? mpOrder.status_detail ?? null,
      pix_qr_code: pm?.qr_code ?? null,
      pix_qr_code_base64: pm?.qr_code_base64 ?? null,
      ticket_url: pm?.ticket_url ?? null,
      boleto_barcode: pm?.barcode_content ?? null,
      boleto_digitable_line: pm?.digitable_line ?? null,
      boleto_financial_institution: pm?.financial_institution ?? null,
      card_last4: pm?.last_four_digits ?? checkoutInput.card?.last4 ?? null,
      expires_at: primaryPayment?.date_of_expiration ?? null,
      paid_at: isPaidNow ? new Date().toISOString() : null,
      raw_metadata: sanitizeMercadoPagoOrderForStorage(mpOrder),
    });

    if (paymentInsertError) {
      throw new Error(
        `Falha ao registrar pagamento no Supabase: ${paymentInsertError.message}`
      );
    }

    const responseBody: CheckoutResponsePayload = {
      orderId: createdOrder.id,
      orderNumber: createdOrder.order_number,
      mpOrderId: mpOrder.id,
      accessToken: rawToken,
      environment,
      status: mappedStatus,
      mpStatus: mpOrder.status,
      mpStatusDetail: mpOrder.status_detail ?? null,
      subtotalCents: totals.subtotalCents,
      shippingCents: totals.shippingCents,
      totalCents: totals.totalCents,
      payment: {
        mpPaymentId: primaryPayment?.id ?? null,
        method: checkoutInput.paymentMethod,
        paymentMethodId: resolvedPaymentMethodId,
        installments: resolvedInstallments,
        status: primaryPayment?.status ?? mpOrder.status,
        statusDetail: primaryPayment?.status_detail ?? mpOrder.status_detail ?? null,
        ...(checkoutInput.paymentMethod === "pix"
          ? {
              pix: {
                qrCode: pm?.qr_code ?? null,
                qrCodeBase64: pm?.qr_code_base64 ?? null,
                ticketUrl: pm?.ticket_url ?? null,
                expiresAt: primaryPayment?.date_of_expiration ?? null,
              },
            }
          : {}),
        ...(checkoutInput.paymentMethod === "boleto"
          ? {
              boleto: {
                ticketUrl: pm?.ticket_url ?? null,
                barcodeContent: pm?.barcode_content ?? null,
                digitableLine: pm?.digitable_line ?? null,
                financialInstitution: pm?.financial_institution ?? null,
                expiresAt: primaryPayment?.date_of_expiration ?? null,
              },
            }
          : {}),
      },
    };

    return NextResponse.json(responseBody, {
      status: 201,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof ConfigurationError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode }
      );
    }

    if (error instanceof PricingValidationError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode }
      );
    }

    if (error instanceof MercadoPagoOrdersApiError) {
      const clientStatus =
        error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 502;
      return NextResponse.json(
        {
          error: error.message,
          code: "MERCADO_PAGO_ORDERS_ERROR",
          details: error.mpErrors.map((e) => ({
            code: e.code,
            message: e.message,
          })),
        },
        { status: clientStatus }
      );
    }

    return NextResponse.json(
      {
        error: sanitizeErrorMessage(error),
        code: "CHECKOUT_INTERNAL_ERROR",
      },
      { status: 500 }
    );
  }
}
