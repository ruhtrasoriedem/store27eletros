import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ConfigurationError } from "@/lib/mercadopago/config";
import {
  createOrFindMercadoPagoCustomer,
  MercadoPagoCustomersApiError,
} from "@/lib/mercadopago/customers";
import { sanitizeErrorMessage } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createCustomerSchema = z.object({
  email: z.string().trim().toLowerCase().email("Informe um e-mail válido.").max(120),
  first_name: z.string().trim().max(60).optional(),
  last_name: z.string().trim().max(60).optional(),
  firstName: z.string().trim().max(60).optional(),
  lastName: z.string().trim().max(60).optional(),
  identification: z
    .object({
      type: z.string().trim().min(2).max(10),
      number: z.string().trim().min(4).max(24),
    })
    .optional(),
});

export async function POST(request: NextRequest) {
  if (process.env.VERCEL_ENV === "production" || (!process.env.VERCEL_ENV && process.env.NODE_ENV === "production")) {
    return NextResponse.json({ error: "Cartões salvos indisponíveis." }, { status: 403 });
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

  const parsed = createCustomerSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message || "Dados de cliente inválidos.",
        code: "VALIDATION_ERROR",
      },
      { status: 400 }
    );
  }

  try {
    const data = parsed.data;
    const customerId = await createOrFindMercadoPagoCustomer({
      email: data.email,
      firstName: data.first_name ?? data.firstName,
      lastName: data.last_name ?? data.lastName,
      identification: data.identification,
    });

    return NextResponse.json(
      { customerId },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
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
      { error: sanitizeErrorMessage(error), code: "CUSTOMER_CREATE_ERROR" },
      { status: 500 }
    );
  }
}
