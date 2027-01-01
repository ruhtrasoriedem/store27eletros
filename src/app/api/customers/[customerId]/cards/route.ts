import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ConfigurationError } from "@/lib/mercadopago/config";
import {
  MercadoPagoCustomersApiError,
  saveMercadoPagoCustomerCard,
} from "@/lib/mercadopago/customers";
import { sanitizeErrorMessage } from "@/lib/security";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const saveCardSchema = z.object({
  token: z.string().trim().min(16, "Token de cartão inválido.").max(64),
  email: z.string().trim().toLowerCase().email("E-mail inválido.").max(120).optional(),
  cardholderName: z.string().trim().max(120).optional(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ customerId: string }> }
) {
  if (process.env.VERCEL_ENV === "production" || (!process.env.VERCEL_ENV && process.env.NODE_ENV === "production")) {
    return NextResponse.json({ error: "Cartões salvos indisponíveis." }, { status: 403 });
  }
  const { customerId } = await context.params;
  if (!customerId || !/^[A-Za-z0-9_-]{4,80}$/.test(customerId)) {
    return NextResponse.json(
      { error: "customerId inválido.", code: "INVALID_CUSTOMER_ID" },
      { status: 400 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Corpo JSON inválido.", code: "INVALID_JSON" },
      { status: 400 }
    );
  }

  const parsed = saveCardSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message || "Dados inválidos para salvar cartão.",
        code: "VALIDATION_ERROR",
      },
      { status: 400 }
    );
  }

  try {
    const mpCard = await saveMercadoPagoCustomerCard(customerId, parsed.data.token);

    const recordPayload = {
      customer_email: parsed.data.email ?? "",
      mp_customer_id: customerId,
      mp_card_id: String(mpCard.id),
      cardholder_name:
        parsed.data.cardholderName || mpCard.cardholder?.name || null,
      payment_method_id: mpCard.payment_method?.id || "credit_card",
      last_four_digits: mpCard.last_four_digits,
      expiration_month: mpCard.expiration_month,
      expiration_year: mpCard.expiration_year,
      issuer_id: mpCard.issuer?.id ? String(mpCard.issuer.id) : null,
    };

    let savedRecord: Record<string, unknown> = recordPayload;

    if (isSupabaseConfigured()) {
      const supabase = getSupabaseAdminClient();
      const { data, error } = await supabase
        .from("saved_cards_store27")
        .upsert(recordPayload, { onConflict: "mp_card_id" })
        .select(
          "id, customer_email, mp_customer_id, mp_card_id, cardholder_name, payment_method_id, last_four_digits, expiration_month, expiration_year, issuer_id, created_at"
        )
        .single();

      if (error) {
        throw new Error(`Falha ao persistir cartão salvo: ${error.message}`);
      }
      if (data) {
        savedRecord = data;
      }
    }

    return NextResponse.json(
      {
        card: {
          cardId: String(mpCard.id),
          customerId,
          brand: mpCard.payment_method?.name || mpCard.payment_method?.id || "Cartão",
          paymentMethodId: mpCard.payment_method?.id || "credit_card",
          lastFour: mpCard.last_four_digits,
          expirationMonth: mpCard.expiration_month,
          expirationYear: mpCard.expiration_year,
          securityCodeLength: mpCard.security_code?.length ?? 3,
        },
        record: savedRecord,
      },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof ConfigurationError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.statusCode }
      );
    }

    if (error instanceof MercadoPagoCustomersApiError) {
      const status =
        error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 502;
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status }
      );
    }

    return NextResponse.json(
      { error: sanitizeErrorMessage(error), code: "SAVE_CARD_ERROR" },
      { status: 500 }
    );
  }
}
