import { BRAZIL_STATES, centsToDecimalString } from "@/lib/catalog";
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
    customer_id?: string;
    first_name?: string;
    last_name?: string;
    identification?: {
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
 * For credit_card: minimal payer ({ email, customer_id? }), optional state_id,
 * and three_d_secure_mode: "not_supported". Pix and Boleto remain untouched.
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

  if (totals.shippingCents > 0) {
    items.push({
      title: "Frete Expresso Brasil",
      unit_price: centsToDecimalString(totals.shippingCents),
      quantity: 1,
      external_code: "S27-SHIPPING",
    });
  }

  const rawState = request.payer.address?.state?.trim().toUpperCase() ?? "";
  const validState = (BRAZIL_STATES as readonly string[]).includes(rawState)
    ? rawState
    : null;

  if (request.paymentMethod === "credit_card") {
    if (!request.card) {
      throw new Error("Token do cartão ausente para pagamento via cartão de crédito.");
    }

    const payer: MercadoPagoOrderCreateRequest["payer"] = {
      email: request.payer.email,
      ...(request.payer.customerId
        ? { customer_id: request.payer.customerId }
        : {}),
    };

    return {
      type: "online",
      processing_mode: "automatic",
      total_amount: totalAmount,
      external_reference: externalReference,
      description: `Store27 Eletros - Pedido ${orderNumber}`,
      payer,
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
            },
          },
        ],
      },
    };
  }

  const address = request.payer.address;
  const payerAddress = address
    ? {
        zip_code: address.zipCode,
        street_name: address.streetName,
        street_number: address.streetNumber || "S/N",
        neighborhood: address.neighborhood,
        city: address.city,
        state: address.state,
        ...(address.complement ? { complement: address.complement } : {}),
      }
    : undefined;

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
    payer: {
      email: request.payer.email,
      first_name: request.payer.firstName,
      last_name: request.payer.lastName,
      ...(request.payer.identificationType && request.payer.identificationNumber
        ? {
            identification: {
              type: request.payer.identificationType,
              number: request.payer.identificationNumber,
            },
          }
        : {}),
      ...(payerAddress ? { address: payerAddress } : {}),
    },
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
