export type CardErrorField =
  | "cardNumber"
  | "expirationDate"
  | "securityCode"
  | "cardholderName"
  | "identificationNumber"
  | null;

export interface StructuredCheckoutError {
  code: string;
  message: string;
  field: CardErrorField;
  retryWithSameToken: boolean;
  offerPix: boolean;
}

/**
 * Maps Mercado Pago Orders/Card `status_detail` into structured client feedback
 * with exact PT-BR messages, target field for focus, and Pix fallback flag.
 */
export function mapCardStatusDetailError(
  statusDetail: string | null | undefined
): StructuredCheckoutError {
  const normalized = (statusDetail ?? "").trim().toLowerCase();

  switch (normalized) {
    case "cc_rejected_bad_filled_security_code":
    case "bad_filled_security_code":
      return {
        code: "cc_rejected_bad_filled_security_code",
        message: "CVV não confere",
        field: "securityCode",
        retryWithSameToken: false,
        offerPix: false,
      };
    case "cc_rejected_bad_filled_date":
    case "bad_filled_date":
      return {
        code: "cc_rejected_bad_filled_date",
        message: "Validade não confere",
        field: "expirationDate",
        retryWithSameToken: false,
        offerPix: false,
      };
    case "cc_rejected_bad_filled_cardholder_name":
    case "bad_filled_cardholder_name":
      return {
        code: "cc_rejected_bad_filled_cardholder_name",
        message: "Nome do titular diferente do cadastro no banco",
        field: "cardholderName",
        retryWithSameToken: false,
        offerPix: false,
      };
    case "cc_rejected_bad_filled_other":
    case "bad_filled_other":
    case "bad_filled_card_data":
      return {
        code: "cc_rejected_bad_filled_other",
        message: "Confira número, validade e CVV",
        field: "cardNumber",
        retryWithSameToken: false,
        offerPix: false,
      };
    case "cc_rejected_call_for_authorize":
    case "call_for_authorize":
    case "required_call_for_authorize":
    case "rejected_by_issuer":
      return {
        code: "cc_rejected_call_for_authorize",
        message: "Titular precisa liberar no app do banco",
        field: null,
        retryWithSameToken: false,
        offerPix: false,
      };
    case "cc_rejected_insufficient_amount":
    case "insufficient_amount":
    case "card_insufficient_amount":
    case "amount_limit_exceeded":
      return {
        code: "cc_rejected_insufficient_amount",
        message: "Limite insuficiente",
        field: null,
        retryWithSameToken: false,
        offerPix: true,
      };
    case "cc_rejected_high_risk":
    case "high_risk":
      return {
        code: "cc_rejected_high_risk",
        message: "Recusado pelo antifraude",
        field: null,
        retryWithSameToken: false,
        offerPix: true,
      };
    default:
      return {
        code: normalized || "cc_rejected_other_reason",
        message: "Confira número, validade e CVV",
        field: "cardNumber",
        retryWithSameToken: false,
        offerPix: false,
      };
  }
}

export function buildRetryableCheckoutError(
  code: string,
  message: string
): StructuredCheckoutError {
  return {
    code,
    message,
    field: null,
    retryWithSameToken: true,
    offerPix: false,
  };
}
