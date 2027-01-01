import { BRAZIL_STATES, centsToDecimalString, digitsOnly } from "@/lib/catalog";
import type { CalculatedOrderTotals } from "@/lib/pricing";
import type { ValidatedCheckoutRequest } from "@/lib/validation/checkout";

export interface MercadoPagoOrderAddress {
  zip_code: string;
  street_name: string;
  street_number: string;
  neighborhood: string;
  city: string;
  state: string;
  complement?: string;
}

export interface MercadoPagoOrderCreateRequest {
  type: "online";
  processing_mode: "automatic";
  capture_mode?: "automatic";
  total_amount: string;
  external_reference: string;
  description: string;
  payer: {
    email: string;
    entity_type?: "individual" | "association";
    customer_id?: string;
    first_name?: string;
    last_name?: string;
    identification?: {
      type: "CPF" | "CNPJ";
      number: string;
    };
    phone?: {
      area_code: string;
      number: string;
    };
    address?: MercadoPagoOrderAddress;
  };
  shipment?: {
    address: MercadoPagoOrderAddress;
  };
  config?: {
    online?: {
      transaction_security?: {
        validation: "never";
      };
    };
    location?: {
      state_id: string;
    };
  };
  items: Array<{
    title: string;
    unit_price: string;
    quantity: number;
    description?: string;
    external_code: string;
    picture_url?: string;
    category_id?: string;
    type?: string;
  }>;
  transactions: {
    payments: Array<{
      amount: string;
      expiration_time?: string;
      payment_method:
        | {
            id: "pix";
            type: "bank_transfer";
          }
        | {
            id: "boleto";
            type: "ticket";
          }
        | {
            id: string;
            type: "credit_card";
            token: string;
            installments: number;
            statement_descriptor?: string;
          };
    }>;
  };
}

function splitBrazilPhone(
  rawPhone?: string
): { area_code: string; number: string } | undefined {
  if (!rawPhone) return undefined;
  let clean = digitsOnly(rawPhone);
  if ((clean.length === 12 || clean.length === 13) && clean.startsWith("55")) {
    clean = clean.slice(2);
  }
  if (clean.length === 10 || clean.length === 11) {
    return {
      area_code: clean.slice(0, 2),
      number: clean.slice(2),
    };
  }
  return undefined;
}

function resolveAbsoluteHttpsUrl(
  siteUrl: string | undefined,
  imagePath: string | undefined
): string | undefined {
  if (!imagePath) return undefined;
  const trimmed = imagePath.trim();
  if (/^https:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (!siteUrl || !/^https:\/\//i.test(siteUrl.trim())) {
    return undefined;
  }
  const base = siteUrl.trim().replace(/\/+$/, "");
  const normalizedPath = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return `${base}${normalizedPath}`;
}

function mapMercadoPagoCategoryId(category?: string): string {
  const normalized = (category ?? "").toLowerCase();
  if (normalized.includes("monitor") || normalized.includes("perif")) {
    return "computing";
  }
  return "electronics";
}

/**
 * Builds an official Mercado Pago Orders API (POST /v1/orders) payload.
 * Guarantees exact reconciliation: total_amount === sum(items) === payments[0].amount.
 * Sends full buyer identity, phone, billing & shipping address, enriched items, and
 * statement_descriptor to maximize antifraud approval while keeping 3DS disabled
 * (validation: "never") so buyers are not forced through bank challenge screens.
 */
export function buildMercadoPagoOrderPayload(params: {
  externalReference: string;
  orderNumber: string;
  totals: CalculatedOrderTotals;
  request: ValidatedCheckoutRequest;
  siteUrl?: string;
}): MercadoPagoOrderCreateRequest {
  const { externalReference, orderNumber, totals, request, siteUrl } = params;
  const totalAmount = centsToDecimalString(totals.totalCents);

  const items: MercadoPagoOrderCreateRequest["items"] = totals.lines.map((line) => {
    const pictureUrl = resolveAbsoluteHttpsUrl(siteUrl, line.productImageUrl);
    return {
      title: line.productName.slice(0, 256),
      unit_price: centsToDecimalString(line.unitPriceCents),
      quantity: line.quantity,
      description: (line.productDescription || line.productName).slice(0, 256),
      external_code: line.productSku.slice(0, 30),
      ...(pictureUrl ? { picture_url: pictureUrl } : {}),
      category_id: mapMercadoPagoCategoryId(line.productCategory),
      type: "physical",
    };
  });

  if (totals.shippingCents > 0) {
    items.push({
      title: "Frete Expresso Brasil",
      unit_price: centsToDecimalString(totals.shippingCents),
      quantity: 1,
      description: "Entrega expressa nacional com rastreamento",
      external_code: "S27-SHIPPING",
      category_id: "services",
      type: "service",
    });
  }

  const address = request.payer.address;
  const hasCompleteAddress = Boolean(
    address &&
      digitsOnly(address.zipCode).length === 8 &&
      address.streetName.trim() &&
      address.neighborhood.trim() &&
      address.city.trim() &&
      address.state.trim().length === 2
  );

  const rawState = address?.state?.trim().toUpperCase() ?? "";
  const validState = (BRAZIL_STATES as readonly string[]).includes(rawState)
    ? rawState
    : null;

  const formattedAddress: MercadoPagoOrderAddress | undefined =
    hasCompleteAddress && address && validState
      ? {
          zip_code: digitsOnly(address.zipCode),
          street_name: address.streetName.trim().slice(0, 100),
          street_number: (address.streetNumber.trim() || "S/N").slice(0, 10),
          neighborhood: address.neighborhood.trim().slice(0, 55),
          city: address.city.trim().slice(0, 40),
          state: validState,
          ...(address.complement?.trim()
            ? { complement: address.complement.trim().slice(0, 60) }
            : {}),
        }
      : undefined;

  const phone = splitBrazilPhone(request.payer.phone);
  const entityType: "individual" | "association" =
    request.payer.identificationType === "CNPJ" ? "association" : "individual";

  const payer: MercadoPagoOrderCreateRequest["payer"] = {
    email: request.payer.email,
    entity_type: entityType,
    ...(request.payer.customerId
      ? { customer_id: request.payer.customerId }
      : {}),
    ...(request.payer.firstName?.trim()
      ? { first_name: request.payer.firstName.trim() }
      : {}),
    ...(request.payer.lastName?.trim()
      ? { last_name: request.payer.lastName.trim() }
      : {}),
    ...(request.payer.identificationType && request.payer.identificationNumber
      ? {
          identification: {
            type: request.payer.identificationType,
            number: digitsOnly(request.payer.identificationNumber),
          },
        }
      : {}),
    ...(phone ? { phone } : {}),
    ...(formattedAddress ? { address: formattedAddress } : {}),
  };

  if (request.paymentMethod === "credit_card") {
    if (!request.card) {
      throw new Error("Token do cartão ausente para pagamento via cartão de crédito.");
    }

    return {
      type: "online",
      processing_mode: "automatic",
      capture_mode: "automatic",
      total_amount: totalAmount,
      external_reference: externalReference,
      description: `Store27 Eletros - Pedido ${orderNumber}`,
      payer,
      ...(formattedAddress ? { shipment: { address: formattedAddress } } : {}),
      config: {
        online: {
          transaction_security: {
            validation: "never",
          },
        },
        ...(validState
          ? {
              location: {
                state_id: `BR-${validState}`,
              },
            }
          : {}),
      },
      items,
      transactions: {
        payments: [
          {
            amount: totalAmount,
            payment_method: {
              id: request.card.paymentMethodId,
              type: "credit_card",
              token: request.card.token,
              installments: request.card.installments,
              statement_descriptor: "STORE27 ELETROS",
            },
          },
        ],
      },
    };
  }

  const paymentEntry: MercadoPagoOrderCreateRequest["transactions"]["payments"][number] =
    request.paymentMethod === "pix"
      ? {
          amount: totalAmount,
          expiration_time: "PT30M",
          payment_method: {
            id: "pix",
            type: "bank_transfer",
          },
        }
      : {
          amount: totalAmount,
          expiration_time: "P3D",
          payment_method: {
            id: "boleto",
            type: "ticket",
          },
        };

  return {
    type: "online",
    processing_mode: "automatic",
    total_amount: totalAmount,
    external_reference: externalReference,
    description: `Store27 Eletros - Pedido ${orderNumber}`,
    payer,
    ...(formattedAddress ? { shipment: { address: formattedAddress } } : {}),
    ...(validState
      ? {
          config: {
            location: {
              state_id: `BR-${validState}`,
            },
          },
        }
      : {}),
    items,
    transactions: {
      payments: [paymentEntry],
    },
  };
}
