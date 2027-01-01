import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { decimalStringToCents } from "@/lib/catalog";
import {
  buildRetryableCheckoutError,
  mapCardStatusDetailError,
} from "@/lib/mercadopago/card-errors";
import {
  ConfigurationError,
  getMercadoPagoServerConfig,
} from "@/lib/mercadopago/config";
import {
  createOrFindMercadoPagoCustomer,
  saveMercadoPagoCustomerCard,
} from "@/lib/mercadopago/customers";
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

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      {
        error: "Corpo JSON inválido.",
        code: "INVALID_JSON",
        message: "Corpo JSON inválido.",
        field: null,
        retryWithSameToken: false,
      },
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
        message:
          "Dados sensíveis de cartão não podem ser enviados ao servidor.",
        field: null,
        retryWithSameToken: false,
      },
      { status: 400 }
    );
  }

  const parsed = checkoutRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    const firstMsg = parsed.error.issues[0]?.message || "Dados do checkout inválidos.";
    return NextResponse.json(
      {
        error: firstMsg,
        code: "VALIDATION_ERROR",
        message: firstMsg,
        field: null,
        retryWithSameToken: true,
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 400 }
    );
  }

  const checkoutInput = parsed.data;
  const singlePurchaseOnly = process.env.VERCEL_ENV === "production" ||
    (!process.env.VERCEL_ENV && process.env.NODE_ENV === "production");
  if (singlePurchaseOnly && (checkoutInput.payer.customerId || checkoutInput.card?.cardId || checkoutInput.card?.saveCard)) {
    return NextResponse.json({ error: "Utilize um cartão avulso.", code: "SAVED_CARDS_DISABLED" }, { status: 403 });
  }
  const headerIdempotency = request.headers.get("x-idempotency-key")?.trim();
  const candidateKey = checkoutInput.idempotencyKey || headerIdempotency || "";
  const idempotencyKey = UUID_V4_REGEX.test(candidateKey)
    ? candidateKey
    : crypto.randomUUID();

  const deviceSessionId =
    request.headers.get("x-meli-session-id")?.trim() ||
    checkoutInput.deviceId?.trim() ||
    undefined;

  try {
    const mpConfig = getMercadoPagoServerConfig();
    const supabase = getSupabaseAdminClient();

    // Prevent duplicate checkout submissions using idempotency key
    const existingOrderLookup = await supabase
      .from("orders_store27")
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
          message:
            "Esta tentativa de pagamento já foi registrada. Aguarde a confirmação.",
          field: null,
          retryWithSameToken: false,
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
      .from("products_store27")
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

    const isCard = checkoutInput.paymentMethod === "credit_card";
    const cardholderName = checkoutInput.card?.cardholderName?.trim() || null;
    const cardholderDocType =
      checkoutInput.card?.identificationType ??
      checkoutInput.payer.identificationType ??
      null;
    const cardholderDocDigits =
      checkoutInput.card?.identificationNumber ||
      checkoutInput.payer.identificationNumber ||
      "";
    const cardholderDocLast4 = cardholderDocDigits
      ? cardholderDocDigits.slice(-4)
      : null;

    const customerName =
      `${checkoutInput.payer.firstName ?? ""} ${checkoutInput.payer.lastName ?? ""}`.trim() ||
      cardholderName ||
      checkoutInput.payer.email;
    const customerDocType =
      checkoutInput.payer.identificationType || cardholderDocType || "CPF";
    const customerDocLast4 =
      (checkoutInput.payer.identificationNumber
        ? checkoutInput.payer.identificationNumber.slice(-4)
        : cardholderDocLast4) || "0000";

    const initialMpCustomerId = checkoutInput.payer.customerId?.trim() || null;

    const { data: createdOrder, error: createOrderError } = await supabase
      .from("orders_store27")
      .insert({
        order_number: orderNumber,
        external_reference: externalReference,
        environment: mpConfig.environment,
        status: "pending",
        subtotal_cents: totals.subtotalCents,
        shipping_cents: totals.shippingCents,
        total_cents: totals.totalCents,
        currency: "BRL",
        customer_name: customerName,
        customer_email: checkoutInput.payer.email,
        customer_doc_type: customerDocType,
        customer_doc_last4: customerDocLast4,
        customer_phone: checkoutInput.payer.phone ?? null,
        shipping_address: checkoutInput.payer.address ?? {},
        cardholder_name: isCard ? cardholderName : null,
        cardholder_doc_type: isCard ? cardholderDocType : null,
        cardholder_doc_last4: isCard ? cardholderDocLast4 : null,
        mp_customer_id: initialMpCustomerId,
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

    const { error: itemsInsertError } = await supabase.from("order_items_store27").insert(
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
      await supabase.from("orders_store27").delete().eq("id", createdOrder.id);
      throw new Error(`Falha ao salvar itens do pedido: ${itemsInsertError.message}`);
    }

    const mpPayload = buildMercadoPagoOrderPayload({
      externalReference,
      orderNumber,
      totals,
      request: checkoutInput,
      siteUrl: mpConfig.siteUrl,
    });

    let mpResult: Awaited<ReturnType<typeof createMercadoPagoOrder>>;
    try {
      mpResult = await createMercadoPagoOrder(mpPayload, idempotencyKey, {
        deviceSessionId,
      });
    } catch (mpError) {
      await supabase
        .from("orders_store27")
        .update({
          status: "failed",
          mp_status: "failed",
          mp_status_detail: sanitizeErrorMessage(mpError).slice(0, 120),
        })
        .eq("id", createdOrder.id);
      throw mpError;
    }

    const { order: mpOrder, environment } = mpResult;
    const primaryPayment = mpOrder.transactions?.payments?.[0];
    const pm = primaryPayment?.payment_method;
    const effectiveStatusDetail =
      primaryPayment?.status_detail ?? mpOrder.status_detail ?? null;
    const mappedStatus = mapMercadoPagoOrderStatus(
      mpOrder.status,
      effectiveStatusDetail
    );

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

    // Save card ONLY after approved status and ONLY when saveCard === true (and not already saved)
    let persistedCustomerId = initialMpCustomerId;
    let savedCardId: string | null = null;
    if (
      isCard &&
      isPaidNow &&
      checkoutInput.card?.saveCard === true &&
      !checkoutInput.card.cardId
    ) {
      try {
        const customerId =
          persistedCustomerId ||
          (await createOrFindMercadoPagoCustomer({
            email: checkoutInput.payer.email,
            firstName: checkoutInput.payer.firstName || undefined,
            lastName: checkoutInput.payer.lastName || undefined,
          }));
        persistedCustomerId = customerId;

        const tokenForSave = checkoutInput.card.saveToken || checkoutInput.card.token;
        const savedMpCard = await saveMercadoPagoCustomerCard(
          customerId,
          tokenForSave
        );
        savedCardId = String(savedMpCard.id);

        await supabase.from("saved_cards_store27").upsert(
          {
            customer_email: checkoutInput.payer.email,
            mp_customer_id: customerId,
            mp_card_id: savedCardId,
            cardholder_name:
              cardholderName || savedMpCard.cardholder?.name || null,
            payment_method_id:
              savedMpCard.payment_method?.id || resolvedPaymentMethodId,
            last_four_digits: savedMpCard.last_four_digits,
            expiration_month: savedMpCard.expiration_month,
            expiration_year: savedMpCard.expiration_year,
            issuer_id: savedMpCard.issuer?.id
              ? String(savedMpCard.issuer.id)
              : null,
          },
          { onConflict: "mp_card_id" }
        );
      } catch {
        // Never fail an already approved payment if card saving fails
      }
    }

    const { error: updateOrderError } = await supabase
      .from("orders_store27")
      .update({
        mp_order_id: mpOrder.id,
        mp_customer_id: persistedCustomerId,
        status: mappedStatus,
        mp_status: mpOrder.status,
        mp_status_detail: effectiveStatusDetail,
      })
      .eq("id", createdOrder.id);

    if (updateOrderError) {
      throw new Error(
        `Pedido criado no Mercado Pago (${mpOrder.id}), mas falhou ao atualizar banco: ${updateOrderError.message}`
      );
    }

    const { error: paymentInsertError } = await supabase.from("payments_store27").insert({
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
      status_detail: effectiveStatusDetail,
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

    // Structured error response for rejected card transactions
    if (
      isCard &&
      (mappedStatus === "failed" || primaryPayment?.status === "failed")
    ) {
      const mappedError = mapCardStatusDetailError(effectiveStatusDetail);
      return NextResponse.json(
        {
          error: mappedError.message,
          ...mappedError,
          orderId: createdOrder.id,
          orderNumber: createdOrder.order_number,
          mpOrderId: mpOrder.id,
          accessToken: rawToken,
          status: mappedStatus,
          mpStatus: mpOrder.status,
          mpStatusDetail: effectiveStatusDetail,
        },
        { status: 422, headers: { "Cache-Control": "no-store" } }
      );
    }

    const responseBody: CheckoutResponsePayload & {
      mpCustomerId?: string | null;
      savedCardId?: string | null;
    } = {
      orderId: createdOrder.id,
      orderNumber: createdOrder.order_number,
      mpOrderId: mpOrder.id,
      accessToken: rawToken,
      environment,
      status: mappedStatus,
      mpStatus: mpOrder.status,
      mpStatusDetail: effectiveStatusDetail,
      subtotalCents: totals.subtotalCents,
      shippingCents: totals.shippingCents,
      totalCents: totals.totalCents,
      ...(persistedCustomerId ? { mpCustomerId: persistedCustomerId } : {}),
      ...(savedCardId ? { savedCardId } : {}),
      payment: {
        mpPaymentId: primaryPayment?.id ?? null,
        method: checkoutInput.paymentMethod,
        paymentMethodId: resolvedPaymentMethodId,
        installments: resolvedInstallments,
        status: primaryPayment?.status ?? mpOrder.status,
        statusDetail: effectiveStatusDetail,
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
        {
          error: error.message,
          ...buildRetryableCheckoutError(error.code, error.message),
        },
        { status: error.statusCode }
      );
    }

    if (error instanceof PricingValidationError) {
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
          message: error.message,
          field: null,
          retryWithSameToken: false,
        },
        { status: error.statusCode }
      );
    }

    if (error instanceof MercadoPagoOrdersApiError) {
      const isTransient = error.statusCode >= 500 || error.statusCode === 429;
      const clientStatus =
        error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 502;
      const detailCode = error.mpErrors[0]?.code;
      const structured =
        !isTransient && detailCode && detailCode.includes("cc_rejected")
          ? mapCardStatusDetailError(detailCode)
          : {
              code: detailCode || "MERCADO_PAGO_ORDERS_ERROR",
              message: error.message,
              field: null,
              retryWithSameToken: isTransient,
              offerPix: false,
            };

      return NextResponse.json(
        {
          error: structured.message,
          ...structured,
          details: error.mpErrors.map((e) => ({
            code: e.code,
            message: e.message,
          })),
        },
        { status: clientStatus }
      );
    }

    const safeMessage = sanitizeErrorMessage(error);
    return NextResponse.json(
      {
        error: safeMessage,
        ...buildRetryableCheckoutError("CHECKOUT_INTERNAL_ERROR", safeMessage),
      },
      { status: 500 }
    );
  }
}
