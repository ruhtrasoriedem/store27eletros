import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ConfigurationError } from "@/lib/mercadopago/config";
import {
  listMercadoPagoCustomerCards,
  MercadoPagoCustomersApiError,
  searchMercadoPagoCustomerByEmail,
} from "@/lib/mercadopago/customers";
import { sanitizeErrorMessage } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const emailQuerySchema = z.string().trim().toLowerCase().email().max(120);

export interface SanitizedSavedCard {
  cardId: string;
  customerId: string;
  brand: string;
  paymentMethodId: string;
  lastFour: string;
  expirationMonth: number;
  expirationYear: number;
  securityCodeLength: number;
}

export async function GET(request: NextRequest) {
  if (process.env.VERCEL_ENV === "production" || (!process.env.VERCEL_ENV && process.env.NODE_ENV === "production")) {
    return NextResponse.json({ error: "Cartões salvos indisponíveis." }, { status: 403 });
  }
  const emailParam = request.nextUrl.searchParams.get("email") ?? "";
  const parsedEmail = emailQuerySchema.safeParse(emailParam);

  if (!parsedEmail.success) {
    return NextResponse.json(
      { error: "Parâmetro email inválido.", code: "INVALID_EMAIL" },
      { status: 400 }
    );
  }

  try {
    const customer = await searchMercadoPagoCustomerByEmail(parsedEmail.data);
    if (!customer) {
      return NextResponse.json(
        { customerId: null, cards: [] as SanitizedSavedCard[] },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    const rawCards =
      customer.cards.length > 0
        ? customer.cards
        : await listMercadoPagoCustomerCards(customer.id);

    const cards: SanitizedSavedCard[] = rawCards
      .filter((card) => Boolean(card?.id && card?.last_four_digits))
      .map((card) => ({
        cardId: String(card.id),
        customerId: customer.id,
        brand: card.payment_method?.name || card.payment_method?.id || "Cartão",
        paymentMethodId: card.payment_method?.id || "credit_card",
        lastFour: card.last_four_digits,
        expirationMonth: card.expiration_month,
        expirationYear: card.expiration_year,
        securityCodeLength: card.security_code?.length ?? 3,
      }));

    return NextResponse.json(
      { customerId: customer.id, cards },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof ConfigurationError) {
      return NextResponse.json(
        { customerId: null, cards: [] as SanitizedSavedCard[] },
        { status: 200, headers: { "Cache-Control": "no-store" } }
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
      { error: sanitizeErrorMessage(error), code: "LIST_SAVED_CARDS_ERROR" },
      { status: 500 }
    );
  }
}
