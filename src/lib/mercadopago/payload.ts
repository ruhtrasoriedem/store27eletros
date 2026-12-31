import { centsToDecimalString } from "@/lib/catalog";
import type { CalculatedOrderTotals } from "@/lib/pricing";
import type { ValidatedCheckoutRequest } from "@/lib/validation/checkout";

export interface MercadoPagoOrderCreateRequest {
  type: "online";
  processing_mode: "automatic";
  total_amount: string;
  external_reference: string;
  description: string;
  payer: {
    email: string;
    first_name: string;
    last_name: string;
    identification: {
      type: "CPF" | "CNPJ";
      number: string;
    };
    address?: {
      zip_code: string;
      street_name: string;
      street_number: string;
      neighborhood: string;
      city: string;
      state: string;
      complement?: string;
    };
  };
  config: {
    location: {
      state_id: string;
    };
  };
  items: Array<{
    title: string;
    unit_price: string;
    quantity: number;
    external_code: string;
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
          };
    }>;
  };
}

/**
 * Builds an official Mercado Pago Orders API (POST /v1/orders) payload.
 * Guarantees exact reconciliation: total_amount === sum(items) === payments[0].amount.
 * Never sets top-level `expiration_time` in automatic mode (per official MP spec).
 */
export function buildMercadoPagoOrderPayload(params: {
  externalReference: string;
  orderNumber: string;
  totals: CalculatedOrderTotals;
  request: ValidatedCheckoutRequest;
}): MercadoPagoOrderCreateRequest {
  const { externalReference, orderNumber, totals, request } = params;
  const totalAmount = centsToDecimalString(totals.totalCents);

  const items: MercadoPagoOrderCreateRequest["items"] = totals.lines.map((line) => ({
    title: line.productName.slice(0, 256),
    unit_price: centsToDecimalString(line.unitPriceCents),
    quantity: line.quantity,
    external_code: line.productSku,
  }));

  // Orders API requires sum(unit_price * quantity) === total_amount when items are sent.
  if (totals.shippingCents > 0) {
    items.push({
      title: "Frete Expresso Brasil",
      unit_price: centsToDecimalString(totals.shippingCents),
      quantity: 1,
      external_code: "S27-SHIPPING",
    });
  }

  const payerAddress = {
    zip_code: request.payer.address.zipCode,
    street_name: request.payer.address.streetName,
    street_number: request.payer.address.streetNumber || "S/N",
    neighborhood: request.payer.address.neighborhood,
    city: request.payer.address.city,
    state: request.payer.address.state,
    ...(request.payer.address.complement
      ? { complement: request.payer.address.complement }
      : {}),
  };

  let paymentEntry: MercadoPagoOrderCreateRequest["transactions"]["payments"][number];

  if (request.paymentMethod === "pix") {
    paymentEntry = {
      amount: totalAmount,
      expiration_time: "PT30M",
      payment_method: {
        id: "pix",
        type: "bank_transfer",
      },
    };
  } else if (request.paymentMethod === "boleto") {
    paymentEntry = {
      amount: totalAmount,
      expiration_time: "P3D",
      payment_method: {
        id: "boleto",
        type: "ticket",
      },
    };
  } else {
    if (!request.card) {
      throw new Error("Token do cartão ausente para pagamento via cartão de crédito.");
    }
    paymentEntry = {
      amount: totalAmount,
      payment_method: {
        id: request.card.paymentMethodId,
        type: "credit_card",
        token: request.card.token,
        installments: request.card.installments,
      },
    };
  }

  return {
    type: "online",
    processing_mode: "automatic",
    total_amount: totalAmount,
    external_reference: externalReference,
    description: `Store27 Eletros - Pedido ${orderNumber}`,
    payer: {
      email: request.payer.email,
      first_name: request.payer.firstName,
      last_name: request.payer.lastName,
      identification: {
        type: request.payer.identificationType,
        number: request.payer.identificationNumber,
      },
      address: payerAddress,
    },
    config: {
      location: {
        state_id: `BR-${request.payer.address.state}`,
      },
    },
    items,
    transactions: {
      payments: [paymentEntry],
    },
  };
}
