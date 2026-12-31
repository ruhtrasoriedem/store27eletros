import type { MercadoPagoOrderResponse, OrderStatus } from "@/types/store";

/**
 * Maps official Mercado Pago Orders API statuses to Store27 Eletros order statuses.
 * Reference: https://www.mercadopago.com.br/developers/pt/docs/checkout-api-orders/payment-management/status/order-status
 */
export function mapMercadoPagoOrderStatus(
  mpStatus: string | null | undefined,
  mpStatusDetail?: string | null
): OrderStatus {
  const normalizedStatus = (mpStatus ?? "").toLowerCase();
  const normalizedDetail = (mpStatusDetail ?? "").toLowerCase();

  switch (normalizedStatus) {
    case "created":
      return "pending";
    case "action_required":
      return "awaiting_payment";
    case "processing":
      return "processing";
    case "processed":
      if (normalizedDetail === "partially_refunded") {
        return "partially_refunded";
      }
      return "paid";
    case "failed":
      return "failed";
    case "canceled":
    case "cancelled":
      return "canceled";
    case "refunded":
      return "refunded";
    case "charged_back":
      return "charged_back";
    default:
      return "pending";
  }
}

export interface StatusPresentation {
  label: string;
  description: string;
  tone: "neutral" | "info" | "warning" | "success" | "danger";
}

export function getOrderStatusPresentation(
  status: OrderStatus,
  mpStatusDetail?: string | null
): StatusPresentation {
  switch (status) {
    case "paid":
      return {
        label: "Pagamento aprovado",
        description: "Seu pagamento foi confirmado pelo Mercado Pago e o pedido está em preparação.",
        tone: "success",
      };
    case "awaiting_payment":
      if (mpStatusDetail === "waiting_transfer") {
        return {
          label: "Aguardando pagamento Pix",
          description: "Escaneie o QR Code ou utilize o Pix Copia e Cola no aplicativo do seu banco.",
          tone: "warning",
        };
      }
      return {
        label: "Aguardando pagamento",
        description: "Finalize o pagamento dentro do prazo para confirmarmos automaticamente seu pedido.",
        tone: "warning",
      };
    case "processing":
      return {
        label: "Em análise",
        description: "O Mercado Pago está validando a transação. O status será atualizado automaticamente.",
        tone: "info",
      };
    case "failed":
      return {
        label: "Pagamento recusado",
        description: getFailureDetailMessage(mpStatusDetail),
        tone: "danger",
      };
    case "canceled":
      return {
        label: "Pedido cancelado",
        description:
          mpStatusDetail === "expired"
            ? "O prazo de pagamento expirou e o pedido foi cancelado automaticamente."
            : "Este pedido foi cancelado e nenhuma cobrança foi efetivada.",
        tone: "danger",
      };
    case "refunded":
    case "partially_refunded":
      return {
        label: status === "refunded" ? "Reembolsado" : "Reembolso parcial",
        description: "O valor foi estornado através do Mercado Pago.",
        tone: "neutral",
      };
    case "charged_back":
      return {
        label: "Em contestação",
        description: "Há uma contestação em andamento junto à instituição financeira.",
        tone: "danger",
      };
    default:
      return {
        label: "Pedido criado",
        description: "Aguardando inicialização da transação.",
        tone: "neutral",
      };
  }
}

function getFailureDetailMessage(detail?: string | null): string {
  switch ((detail ?? "").toLowerCase()) {
    case "insufficient_amount":
    case "cc_rejected_insufficient_amount":
      return "Saldo ou limite insuficiente no cartão selecionado. Tente outro cartão ou pague via Pix.";
    case "bad_filled_security_code":
    case "cc_rejected_bad_filled_security_code":
      return "Código de segurança (CVV) incorreto. Verifique os dados e tente novamente.";
    case "bad_filled_date":
    case "cc_rejected_bad_filled_date":
      return "Data de validade do cartão inválida. Revise os dados e tente novamente.";
    case "call_for_authorize":
    case "cc_rejected_call_for_authorize":
      return "O emissor solicitou autorização prévia para esta compra. Contate seu banco ou use Pix.";
    case "invalid_installments":
      return "Número de parcelas não aceito pelo emissor do cartão.";
    case "expired":
      return "O tempo limite da transação expirou. Tente iniciar um novo pagamento.";
    default:
      return "Não foi possível aprovar o pagamento. Revise os dados ou escolha outro meio de pagamento.";
  }
}

/**
 * Removes sensitive transient fields (such as card token) from Mercado Pago
 * order responses before persisting diagnostic metadata in Supabase.
 */
export function sanitizeMercadoPagoOrderForStorage(
  order: MercadoPagoOrderResponse
): Record<string, unknown> {
  const sanitizedPayments = (order.transactions?.payments ?? []).map((payment) => {
    const pm = payment.payment_method
      ? {
          id: payment.payment_method.id,
          type: payment.payment_method.type,
          installments: payment.payment_method.installments,
          financial_institution: payment.payment_method.financial_institution,
          last_four_digits: payment.payment_method.last_four_digits,
          has_qr_code: Boolean(payment.payment_method.qr_code),
          has_ticket_url: Boolean(payment.payment_method.ticket_url),
        }
      : undefined;

    return {
      id: payment.id,
      reference_id: payment.reference_id,
      amount: payment.amount,
      paid_amount: payment.paid_amount,
      status: payment.status,
      status_detail: payment.status_detail,
      date_of_expiration: payment.date_of_expiration,
      payment_method: pm,
    };
  });

  return {
    id: order.id,
    type: order.type,
    processing_mode: order.processing_mode,
    external_reference: order.external_reference,
    total_amount: order.total_amount,
    total_paid_amount: order.total_paid_amount,
    country_code: order.country_code,
    status: order.status,
    status_detail: order.status_detail,
    capture_mode: order.capture_mode,
    created_date: order.created_date,
    last_updated_date: order.last_updated_date,
    application_id: order.integration_data?.application_id,
    payments: sanitizedPayments,
  };
}
