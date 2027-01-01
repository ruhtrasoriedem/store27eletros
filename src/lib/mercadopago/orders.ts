import "server-only";

import { getMercadoPagoServerConfig } from "@/lib/mercadopago/config";
import type { MercadoPagoOrderCreateRequest } from "@/lib/mercadopago/payload";
import { sanitizeErrorMessage } from "@/lib/security";
import type { MercadoPagoOrderResponse } from "@/types/store";

const MERCADO_PAGO_ORDERS_BASE_URL = "https://api.mercadopago.com/v1/orders";
const REQUEST_TIMEOUT_MS = 18_000;

export interface MercadoPagoApiErrorDetail {
  code?: string;
  message?: string;
  details?: string[];
}

export class MercadoPagoOrdersApiError extends Error {
  readonly statusCode: number;
  readonly mpErrors: MercadoPagoApiErrorDetail[];
  readonly requestId: string | null;

  constructor(
    message: string,
    statusCode: number,
    mpErrors: MercadoPagoApiErrorDetail[] = [],
    requestId: string | null = null
  ) {
    super(message);
    this.name = "MercadoPagoOrdersApiError";
    this.statusCode = statusCode;
    this.mpErrors = mpErrors;
    this.requestId = requestId;
  }
}

async function parseErrorResponse(
  response: Response
): Promise<{ message: string; errors: MercadoPagoApiErrorDetail[] }> {
  try {
    const body = (await response.json()) as {
      message?: string;
      errors?: MercadoPagoApiErrorDetail[];
      error?: string;
    };

    const errors = Array.isArray(body.errors) ? body.errors : [];
    const firstDetail = errors[0]?.message || body.message || body.error;
    return {
      message: sanitizeErrorMessage(
        firstDetail || `Erro ao comunicar com a API de Orders do Mercado Pago (HTTP ${response.status}).`
      ),
      errors,
    };
  } catch {
    return {
      message: `Erro ao comunicar com a API de Orders do Mercado Pago (HTTP ${response.status}).`,
      errors: [],
    };
  }
}

/**
 * Creates and processes an Order via official Mercado Pago Orders API:
 * POST https://api.mercadopago.com/v1/orders
 * Always sends mandatory X-Idempotency-Key header.
 */
export async function createMercadoPagoOrder(
  payload: MercadoPagoOrderCreateRequest,
  idempotencyKey: string,
  options?: { deviceSessionId?: string }
): Promise<{ order: MercadoPagoOrderResponse; environment: "test" | "production" }> {
  const config = getMercadoPagoServerConfig();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const headers: Record<string, string> = {
    Authorization: `Bearer ${config.accessToken}`,
    "Content-Type": "application/json",
    Accept: "application/json",
    "X-Idempotency-Key": idempotencyKey,
  };

  const sessionId = options?.deviceSessionId?.trim();
  if (sessionId) {
    headers["X-Meli-Session-Id"] = sessionId;
  }

  try {
    const response = await fetch(MERCADO_PAGO_ORDERS_BASE_URL, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: controller.signal,
    });

    const requestId = response.headers.get("x-request-id");

    if (!response.ok) {
      const parsed = await parseErrorResponse(response);
      throw new MercadoPagoOrdersApiError(
        parsed.message,
        response.status,
        parsed.errors,
        requestId
      );
    }

    const order = (await response.json()) as MercadoPagoOrderResponse;
    return { order, environment: config.environment };
  } catch (error) {
    if (error instanceof MercadoPagoOrdersApiError) {
      throw error;
    }
    throw new MercadoPagoOrdersApiError(
      sanitizeErrorMessage(
        error instanceof Error && error.name === "AbortError"
          ? "Tempo limite excedido ao comunicar com o Mercado Pago."
          : error
      ),
      502
    );
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Fetches an Order directly from Mercado Pago Orders API:
 * GET https://api.mercadopago.com/v1/orders/{orderId}
 */
export async function getMercadoPagoOrderById(
  mpOrderId: string
): Promise<MercadoPagoOrderResponse> {
  const config = getMercadoPagoServerConfig();
  const sanitizedId = mpOrderId.trim();

  if (!/^[A-Za-z0-9_-]{8,64}$/.test(sanitizedId)) {
    throw new MercadoPagoOrdersApiError("ID da Order do Mercado Pago inválido.", 400);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(
      `${MERCADO_PAGO_ORDERS_BASE_URL}/${encodeURIComponent(sanitizedId)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${config.accessToken}`,
          Accept: "application/json",
        },
        cache: "no-store",
        signal: controller.signal,
      }
    );

    const requestId = response.headers.get("x-request-id");

    if (!response.ok) {
      const parsed = await parseErrorResponse(response);
      throw new MercadoPagoOrdersApiError(
        parsed.message,
        response.status,
        parsed.errors,
        requestId
      );
    }

    return (await response.json()) as MercadoPagoOrderResponse;
  } catch (error) {
    if (error instanceof MercadoPagoOrdersApiError) {
      throw error;
    }
    throw new MercadoPagoOrdersApiError(
      sanitizeErrorMessage(error),
      502
    );
  } finally {
    clearTimeout(timeout);
  }
}
