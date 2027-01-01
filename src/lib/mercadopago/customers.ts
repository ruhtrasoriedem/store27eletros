import "server-only";

import { getMercadoPagoServerConfig } from "@/lib/mercadopago/config";
import { sanitizeErrorMessage } from "@/lib/security";

const MP_CUSTOMERS_BASE_URL = "https://api.mercadopago.com/v1/customers";
const REQUEST_TIMEOUT_MS = 15_000;

export interface MercadoPagoCustomerInput {
  email: string;
  firstName?: string;
  lastName?: string;
  identification?: {
    type: string;
    number: string;
  };
}

export interface MercadoPagoCustomerCard {
  id: string;
  customer_id?: string;
  expiration_month: number;
  expiration_year: number;
  first_six_digits?: string;
  last_four_digits: string;
  payment_method: {
    id: string;
    name?: string;
    payment_type_id?: string;
    thumbnail?: string;
    secure_thumbnail?: string;
  };
  security_code?: {
    length?: number;
    card_location?: string;
  };
  issuer?: {
    id?: string | number;
    name?: string;
  };
  cardholder?: {
    name?: string;
    identification?: {
      type?: string;
      number?: string;
    };
  };
}

interface MercadoPagoCustomerErrorBody {
  message?: string;
  error?: string;
  status?: number;
  cause?: Array<{
    code?: string | number;
    description?: string;
    customer_id?: string;
  }>;
}

interface MercadoPagoCustomerSearchResponse {
  results?: Array<{
    id: string;
    email?: string;
    cards?: MercadoPagoCustomerCard[];
  }>;
}

export class MercadoPagoCustomersApiError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, statusCode: number, code = "MP_CUSTOMERS_ERROR") {
    super(message);
    this.name = "MercadoPagoCustomersApiError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...init,
      cache: "no-store",
      signal: controller.signal,
    });
  } catch (error) {
    throw new MercadoPagoCustomersApiError(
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
 * Searches a Mercado Pago customer by e-mail via GET /v1/customers/search?email=...
 */
export async function searchMercadoPagoCustomerByEmail(email: string): Promise<{
  id: string;
  cards: MercadoPagoCustomerCard[];
} | null> {
  const { accessToken } = getMercadoPagoServerConfig();
  const normalizedEmail = email.trim().toLowerCase();

  const response = await fetchWithTimeout(
    `${MP_CUSTOMERS_BASE_URL}/search?email=${encodeURIComponent(normalizedEmail)}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
    }
  );

  if (!response.ok) {
    throw new MercadoPagoCustomersApiError(
      `Falha ao consultar cliente no Mercado Pago (HTTP ${response.status}).`,
      response.status
    );
  }

  const data = (await response.json()) as MercadoPagoCustomerSearchResponse;
  const match = data.results?.[0];
  if (!match?.id) {
    return null;
  }

  return {
    id: match.id,
    cards: Array.isArray(match.cards) ? match.cards : [],
  };
}

/**
 * Creates a customer in Mercado Pago via POST /v1/customers.
 * - On HTTP 400 with cause.code === "101", reuses cause[0].customer_id.
 * - On HTTP 423 or cause code "230", waits 2s and retries once.
 */
export async function createOrFindMercadoPagoCustomer(
  input: MercadoPagoCustomerInput
): Promise<string> {
  const { accessToken } = getMercadoPagoServerConfig();
  const normalizedEmail = input.email.trim().toLowerCase();

  const payload: Record<string, unknown> = {
    email: normalizedEmail,
  };
  if (input.firstName?.trim()) {
    payload.first_name = input.firstName.trim();
  }
  if (input.lastName?.trim()) {
    payload.last_name = input.lastName.trim();
  }
  if (input.identification?.type && input.identification?.number?.trim()) {
    payload.identification = {
      type: input.identification.type.trim().toUpperCase(),
      number: input.identification.number.replace(/\D/g, ""),
    };
  }

  const sendCreate = async (): Promise<Response> =>
    fetchWithTimeout(MP_CUSTOMERS_BASE_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    });

  let response = await sendCreate();

  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (response.ok) {
      const created = (await response.json()) as { id?: string };
      if (!created.id) {
        throw new MercadoPagoCustomersApiError(
          "Mercado Pago não retornou o ID do cliente.",
          502
        );
      }
      return created.id;
    }

    let errBody: MercadoPagoCustomerErrorBody = {};
    try {
      errBody = (await response.json()) as MercadoPagoCustomerErrorBody;
    } catch {
      // keep empty error body
    }

    const causes = Array.isArray(errBody.cause) ? errBody.cause : [];
    const existingCause = causes.find((c) => String(c.code) === "101");
    if (response.status === 400 && existingCause) {
      if (existingCause.customer_id) {
        return existingCause.customer_id;
      }
      const found = await searchMercadoPagoCustomerByEmail(normalizedEmail);
      if (found?.id) {
        return found.id;
      }
    }

    const isLocked =
      response.status === 423 || causes.some((c) => String(c.code) === "230");
    if (isLocked && attempt === 0) {
      await sleep(2_000);
      response = await sendCreate();
      continue;
    }

    const errMsg = sanitizeErrorMessage(
      causes[0]?.description ||
        errBody.message ||
        `Erro ao criar cliente no Mercado Pago (HTTP ${response.status}).`
    );
    throw new MercadoPagoCustomersApiError(errMsg, response.status);
  }

  throw new MercadoPagoCustomersApiError(
    "Não foi possível criar ou localizar o cliente no Mercado Pago.",
    502
  );
}

/**
 * Associates a card token with a Mercado Pago customer via POST /v1/customers/{customerId}/cards.
 */
export async function saveMercadoPagoCustomerCard(
  customerId: string,
  token: string
): Promise<MercadoPagoCustomerCard> {
  const { accessToken } = getMercadoPagoServerConfig();

  const response = await fetchWithTimeout(
    `${MP_CUSTOMERS_BASE_URL}/${encodeURIComponent(customerId)}/cards`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ token }),
    }
  );

  if (!response.ok) {
    let msg = `Falha ao salvar cartão no Mercado Pago (HTTP ${response.status}).`;
    try {
      const body = (await response.json()) as MercadoPagoCustomerErrorBody;
      msg = sanitizeErrorMessage(
        body.cause?.[0]?.description || body.message || msg
      );
    } catch {
      // keep default
    }
    throw new MercadoPagoCustomersApiError(msg, response.status);
  }

  return (await response.json()) as MercadoPagoCustomerCard;
}

/**
 * Lists cards saved on a Mercado Pago customer via GET /v1/customers/{customerId}/cards.
 */
export async function listMercadoPagoCustomerCards(
  customerId: string
): Promise<MercadoPagoCustomerCard[]> {
  const { accessToken } = getMercadoPagoServerConfig();

  const response = await fetchWithTimeout(
    `${MP_CUSTOMERS_BASE_URL}/${encodeURIComponent(customerId)}/cards`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
    }
  );

  if (!response.ok) {
    throw new MercadoPagoCustomersApiError(
      `Falha ao listar cartões do cliente no Mercado Pago (HTTP ${response.status}).`,
      response.status
    );
  }

  const data = (await response.json()) as MercadoPagoCustomerCard[];
  return Array.isArray(data) ? data : [];
}

/**
 * Deletes a saved card on Mercado Pago via DELETE /v1/customers/{customerId}/cards/{cardId}.
 */
export async function deleteMercadoPagoCustomerCard(
  customerId: string,
  cardId: string
): Promise<void> {
  const { accessToken } = getMercadoPagoServerConfig();

  const response = await fetchWithTimeout(
    `${MP_CUSTOMERS_BASE_URL}/${encodeURIComponent(customerId)}/cards/${encodeURIComponent(cardId)}`,
    {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
    }
  );

  if (!response.ok && response.status !== 404) {
    throw new MercadoPagoCustomersApiError(
      `Falha ao remover cartão no Mercado Pago (HTTP ${response.status}).`,
      response.status
    );
  }
}
