import { NextResponse, type NextRequest } from "next/server";
import { ConfigurationError } from "@/lib/mercadopago/config";
import {
  deleteMercadoPagoCustomerCard,
  MercadoPagoCustomersApiError,
  searchMercadoPagoCustomerByEmail,
} from "@/lib/mercadopago/customers";
import { sanitizeErrorMessage } from "@/lib/security";
import { getSupabaseAdminClient, isSupabaseConfigured } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ cardId: string }> }
) {
  if (process.env.VERCEL_ENV === "production" || (!process.env.VERCEL_ENV && process.env.NODE_ENV === "production")) {
    return NextResponse.json({ error: "Cartões salvos indisponíveis." }, { status: 403 });
  }
  const { cardId } = await context.params;
  if (!cardId || !/^[A-Za-z0-9_-]{4,80}$/.test(cardId)) {
    return NextResponse.json(
      { error: "cardId inválido.", code: "INVALID_CARD_ID" },
      { status: 400 }
    );
  }

  try {
    let mpCustomerId = request.nextUrl.searchParams.get("customerId")?.trim() || "";
    const emailParam = request.nextUrl.searchParams.get("email")?.trim().toLowerCase() || "";

    if (!mpCustomerId && isSupabaseConfigured()) {
      const supabase = getSupabaseAdminClient();
      const { data } = await supabase
        .from("saved_cards_store27")
        .select("mp_customer_id")
        .eq("mp_card_id", cardId)
        .maybeSingle();

      if (data?.mp_customer_id) {
        mpCustomerId = String(data.mp_customer_id);
      }
    }

    if (!mpCustomerId && emailParam) {
      const found = await searchMercadoPagoCustomerByEmail(emailParam);
      if (found?.id) {
        mpCustomerId = found.id;
      }
    }

    if (!mpCustomerId) {
      return NextResponse.json(
        {
          error: "Cliente do cartão não encontrado para exclusão.",
          code: "CUSTOMER_NOT_FOUND",
        },
        { status: 404 }
      );
    }

    await deleteMercadoPagoCustomerCard(mpCustomerId, cardId);

    if (isSupabaseConfigured()) {
      const supabase = getSupabaseAdminClient();
      const { error: deleteError } = await supabase
        .from("saved_cards_store27")
        .delete()
        .eq("mp_card_id", cardId);

      if (deleteError) {
        throw new Error(`Falha ao remover cartão no banco: ${deleteError.message}`);
      }
    }

    return NextResponse.json(
      { deleted: true, cardId },
      { status: 200, headers: { "Cache-Control": "no-store" } }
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
      { error: sanitizeErrorMessage(error), code: "DELETE_CARD_ERROR" },
      { status: 500 }
    );
  }
}
