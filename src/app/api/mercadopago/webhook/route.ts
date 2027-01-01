import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import {
  ConfigurationError,
  getMercadoPagoApplicationId,
  getMercadoPagoWebhookSecret,
} from "@/lib/mercadopago/config";
import { getMercadoPagoOrderById } from "@/lib/mercadopago/orders";
import { syncLocalOrderFromMercadoPago } from "@/lib/mercadopago/sync-order";
import {
  buildWebhookEventKey,
  validateMercadoPagoWebhookSignature,
} from "@/lib/mercadopago/webhook-signature";
import { sanitizeErrorMessage } from "@/lib/security";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface WebhookBodyShape {
  id?: string | number;
  type?: string;
  topic?: string;
  action?: string;
  api_version?: string;
  application_id?: string | number;
  live_mode?: boolean;
  date_created?: string;
  user_id?: string | number;
  data?: {
    id?: string;
    status?: string;
    status_detail?: string;
    external_reference?: string;
  };
}

function buildSanitizedWebhookPayload(body: WebhookBodyShape | null): Record<string, unknown> {
  if (!body || typeof body !== "object") return {};
  return {
    id: body.id ?? null,
    type: body.type ?? body.topic ?? null,
    action: body.action ?? null,
    api_version: body.api_version ?? null,
    application_id: body.application_id ?? null,
    live_mode: Boolean(body.live_mode),
    date_created: body.date_created ?? null,
    data: body.data
      ? {
          id: body.data.id ?? null,
          status: body.data.status ?? null,
          status_detail: body.data.status_detail ?? null,
          external_reference: body.data.external_reference ?? null,
        }
      : null,
  };
}

export async function POST(request: NextRequest) {
  const rawText = await request.text();
  const rawBodyHash = crypto.createHash("sha256").update(rawText).digest("hex");

  let parsedBody: WebhookBodyShape | null = null;
  if (rawText.trim()) {
    try {
      parsedBody = JSON.parse(rawText) as WebhookBodyShape;
    } catch {
      return NextResponse.json(
        { error: "Payload JSON inválido no webhook.", code: "INVALID_JSON" },
        { status: 400 }
      );
    }
  }

  const searchParams = request.nextUrl.searchParams;
  const xSignature = request.headers.get("x-signature");
  const xRequestId = request.headers.get("x-request-id");

  // Official Mercado Pago Orders webhook specification: data.id comes in query params
  const queryDataId = searchParams.get("data.id") || searchParams.get("id");
  const bodyDataId = parsedBody?.data?.id ? String(parsedBody.data.id) : null;
  const dataIdForSignature = queryDataId ?? bodyDataId;
  const mpOrderId = bodyDataId ?? queryDataId;
  if (queryDataId && bodyDataId && queryDataId.toLowerCase() !== bodyDataId.toLowerCase()) {
    return NextResponse.json({ error: "Identificador divergente." }, { status: 400 });
  }

  const topic =
    searchParams.get("type") ||
    searchParams.get("topic") ||
    parsedBody?.type ||
    parsedBody?.topic ||
    "unknown";
  const action = parsedBody?.action ?? null;
  const liveMode = Boolean(parsedBody?.live_mode);
  const sanitizedPayload = buildSanitizedWebhookPayload(parsedBody);

  let webhookSecret: string;
  try {
    webhookSecret = getMercadoPagoWebhookSecret();
  } catch (error) {
    if (error instanceof ConfigurationError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: 503 }
      );
    }
    throw error;
  }

  const signatureCheck = validateMercadoPagoWebhookSignature({
    xSignature,
    xRequestId,
    dataId: dataIdForSignature,
    secret: webhookSecret,
  });

  if (!signatureCheck.valid) {
    // Log rejected attempt safely without exposing secrets or raw headers
    if (isSupabaseConfigured()) {
      try {
        const supabase = getSupabaseAdminClient();
        const rejectedKey = `rejected:${rawBodyHash.slice(0, 24)}:${Date.now()}`;
        await supabase.from("webhook_events_store27").insert({
          event_key: rejectedKey,
          notification_id: parsedBody?.id ? String(parsedBody.id) : null,
          request_id: xRequestId,
          topic,
          action,
          mp_order_id: mpOrderId,
          live_mode: liveMode,
          signature_valid: false,
          processing_status: "rejected_signature",
          error_message: sanitizeErrorMessage(signatureCheck.reason),
          payload_sanitized: sanitizedPayload,
          processed_at: new Date().toISOString(),
        });
      } catch {
        // Avoid leaking DB details on rejected signature attempts
      }
    }

    return NextResponse.json(
      { error: "Assinatura x-signature inválida.", code: "INVALID_SIGNATURE" },
      { status: 401 }
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: "Supabase não configurado no servidor.", code: "MISSING_CONFIGURATION" },
      { status: 503 }
    );
  }

  const supabase = getSupabaseAdminClient();
  const eventKey = buildWebhookEventKey({
    notificationId: parsedBody?.id ?? null,
    xRequestId,
    topic,
    action,
    dataId: mpOrderId,
    rawBodyHash,
  });

  // Atomic idempotency insert — prevents duplicate processing under concurrent retries
  const { data: eventRow, error: insertEventError } = await supabase
    .from("webhook_events_store27")
    .insert({
      event_key: eventKey,
      notification_id: parsedBody?.id ? String(parsedBody.id) : null,
      request_id: xRequestId,
      topic,
      action,
      mp_order_id: mpOrderId,
      live_mode: liveMode,
      signature_valid: true,
      processing_status: "received",
      payload_sanitized: sanitizedPayload,
    })
    .select("id")
    .single();

  if (insertEventError) {
    // PostgreSQL unique_violation = 23505 -> duplicate webhook notification
    if (insertEventError.code === "23505") {
      return NextResponse.json(
        { received: true, duplicate: true, eventKey },
        { status: 200 }
      );
    }

    return NextResponse.json(
      {
        error: sanitizeErrorMessage(insertEventError.message),
        code: "WEBHOOK_LOG_ERROR",
      },
      { status: 500 }
    );
  }

  const webhookEventId = eventRow.id as string;

  try {
    // Validate application_id when provided by Mercado Pago
    const expectedAppId = getMercadoPagoApplicationId();
    if (
      parsedBody?.application_id &&
      String(parsedBody.application_id).trim() !== expectedAppId
    ) {
      await supabase
        .from("webhook_events_store27")
        .update({
          processing_status: "ignored",
          error_message: "application_id divergente da aplicação configurada.",
          processed_at: new Date().toISOString(),
        })
        .eq("id", webhookEventId);

      return NextResponse.json({ received: true, ignored: true }, { status: 200 });
    }

    // Only process Orders API notifications (topic "order" or action starting with "order.")
    const isOrderEvent =
      topic.toLowerCase() === "order" ||
      topic.toLowerCase() === "orders" ||
      (action ? action.toLowerCase().startsWith("order.") : false);

    if (!isOrderEvent || !mpOrderId || !/^[A-Za-z0-9_-]{8,64}$/.test(mpOrderId)) {
      await supabase
        .from("webhook_events_store27")
        .update({
          processing_status: "ignored",
          error_message: isOrderEvent
            ? "Notificação assinada sem identificador de order consultável."
            : `Tópico não tratado: ${topic}`,
          processed_at: new Date().toISOString(),
        })
        .eq("id", webhookEventId);

      return NextResponse.json({ received: true, ignored: true }, { status: 200 });
    }

    // Always query Mercado Pago Orders API directly for authoritative order state
    const authoritativeMpOrder = await getMercadoPagoOrderById(mpOrderId);
    const syncResult = await syncLocalOrderFromMercadoPago(authoritativeMpOrder);

    await supabase
      .from("webhook_events_store27")
      .update({
        processing_status: syncResult ? "processed" : "ignored",
        error_message: syncResult
          ? null
          : "Order não encontrada localmente no Supabase (possível simulação).",
        processed_at: new Date().toISOString(),
      })
      .eq("id", webhookEventId);

    return NextResponse.json(
      {
        received: true,
        processed: Boolean(syncResult),
        orderNumber: syncResult?.orderNumber ?? null,
        status: syncResult?.status ?? null,
      },
      { status: 200 }
    );
  } catch (error) {
    const safeMessage = sanitizeErrorMessage(error);

    await supabase
      .from("webhook_events_store27")
      .update({
        processing_status: "failed",
        error_message: safeMessage,
        processed_at: new Date().toISOString(),
      })
      .eq("id", webhookEventId);

    return NextResponse.json(
      {
        error: safeMessage,
        code: "WEBHOOK_PROCESSING_FAILED",
      },
      { status: 500 }
    );
  }
}
