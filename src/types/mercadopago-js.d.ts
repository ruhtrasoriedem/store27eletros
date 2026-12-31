export interface MercadoPagoFieldInstance {
  mount: (containerId: string) => MercadoPagoFieldInstance;
  unmount: () => void;
  update: (options: Record<string, unknown>) => void;
  on: (event: string, callback: (data: Record<string, unknown>) => void) => void;
}

export interface MercadoPagoPaymentMethodItem {
  id: string;
  name: string;
  payment_type_id: string;
  thumbnail?: string;
  secure_thumbnail?: string;
  additional_info_needed?: string[];
  issuer?: {
    id: string | number;
    name: string;
  };
  settings?: Array<{
    card_number?: Record<string, unknown>;
    security_code?: Record<string, unknown>;
  }>;
}

export interface MercadoPagoIssuerItem {
  id: string | number;
  name: string;
  thumbnail?: string;
}

export interface MercadoPagoPayerCost {
  installments: number;
  installment_rate: number;
  recommended_message: string;
  installment_amount: number;
  total_amount: number;
}

export interface MercadoPagoInstallmentGroup {
  payment_method_id: string;
  payment_type_id: string;
  payer_costs: MercadoPagoPayerCost[];
}

export interface MercadoPagoIdentificationType {
  id: string;
  name: string;
  type: string;
  min_length: number;
  max_length: number;
}

export interface MercadoPagoSDKInstance {
  fields: {
    create: (
      fieldType: "cardNumber" | "expirationDate" | "securityCode",
      options?: Record<string, unknown>
    ) => MercadoPagoFieldInstance;
    createCardToken: (options: {
      cardholderName: string;
      identificationType: string;
      identificationNumber: string;
    }) => Promise<{ id: string; last_four_digits?: string }>;
  };
  getIdentificationTypes: () => Promise<MercadoPagoIdentificationType[]>;
  getPaymentMethods: (options: {
    bin: string;
  }) => Promise<{ results: MercadoPagoPaymentMethodItem[] }>;
  getIssuers: (options: {
    paymentMethodId: string;
    bin: string;
  }) => Promise<MercadoPagoIssuerItem[]>;
  getInstallments: (options: {
    amount: string;
    bin: string;
    paymentTypeId?: string;
  }) => Promise<MercadoPagoInstallmentGroup[]>;
}

declare global {
  interface Window {
    MercadoPago?: new (
      publicKey: string,
      options?: { locale?: string }
    ) => MercadoPagoSDKInstance;
  }
}
