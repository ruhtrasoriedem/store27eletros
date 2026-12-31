export type OrderStatus =
  | "pending"
  | "awaiting_payment"
  | "processing"
  | "paid"
  | "failed"
  | "canceled"
  | "refunded"
  | "partially_refunded"
  | "charged_back";

export type CheckoutPaymentMethod = "pix" | "credit_card" | "boleto";

export type MercadoPagoPaymentType =
  | "credit_card"
  | "debit_card"
  | "bank_transfer"
  | "ticket";

export interface Product {
  id: string;
  slug: string;
  sku: string;
  name: string;
  short_description: string;
  description: string;
  category: string;
  price_cents: number;
  compare_at_price_cents: number | null;
  currency: "BRL";
  stock_quantity: number;
  image_url: string;
  specs: Record<string, string>;
  featured: boolean;
  active: boolean;
}

export interface CartItem {
  product: Product;
  quantity: number;
}

export interface ShippingAddress {
  zipCode: string;
  streetName: string;
  streetNumber: string;
  complement?: string;
  neighborhood: string;
  city: string;
  state: string; // 2-letter UF (e.g. SP, RJ, MG)
}

export interface CheckoutPayerInput {
  firstName: string;
  lastName: string;
  email: string;
  identificationType: "CPF" | "CNPJ";
  identificationNumber: string;
  phone?: string;
  address: ShippingAddress;
}

export interface CheckoutCardInput {
  token: string;
  paymentMethodId: string; // brand e.g. visa, master, elo, amex, hipercard
  installments: number; // 1..12
  issuerId?: string;
  last4?: string;
}

export interface CheckoutRequestPayload {
  idempotencyKey?: string;
  items: Array<{
    productId: string;
    quantity: number;
  }>;
  paymentMethod: CheckoutPaymentMethod;
  payer: CheckoutPayerInput;
  card?: CheckoutCardInput;
}

export interface CheckoutResponsePayload {
  orderId: string;
  orderNumber: string;
  mpOrderId: string;
  accessToken: string;
  environment: "test" | "production";
  status: OrderStatus;
  mpStatus: string;
  mpStatusDetail: string | null;
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
  payment: {
    mpPaymentId: string | null;
    method: CheckoutPaymentMethod;
    paymentMethodId: string;
    installments: number;
    status: string;
    statusDetail: string | null;
    pix?: {
      qrCode: string | null;
      qrCodeBase64: string | null;
      ticketUrl: string | null;
      expiresAt: string | null;
    };
    boleto?: {
      ticketUrl: string | null;
      barcodeContent: string | null;
      digitableLine: string | null;
      financialInstitution: string | null;
      expiresAt: string | null;
    };
  };
}

export interface OrderStatusResponsePayload {
  orderId: string;
  orderNumber: string;
  mpOrderId: string | null;
  environment: "test" | "production";
  status: OrderStatus;
  mpStatus: string | null;
  mpStatusDetail: string | null;
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
  customerName: string;
  customerEmail: string;
  createdAt: string;
  updatedAt: string;
  items: Array<{
    productId: string;
    productSku: string;
    productName: string;
    unitPriceCents: number;
    quantity: number;
    lineTotalCents: number;
  }>;
  payment: {
    mpPaymentId: string | null;
    paymentMethodType: MercadoPagoPaymentType;
    paymentMethodId: string;
    installments: number;
    status: string;
    statusDetail: string | null;
    pixQrCode: string | null;
    pixQrCodeBase64: string | null;
    ticketUrl: string | null;
    boletoBarcode: string | null;
    boletoDigitableLine: string | null;
    boletoFinancialInstitution: string | null;
    expiresAt: string | null;
    paidAt: string | null;
  } | null;
}

export interface MercadoPagoOrderPaymentResponse {
  id: string;
  reference_id?: string;
  amount: string;
  paid_amount?: string;
  status: string;
  status_detail?: string;
  expiration_time?: string;
  date_of_expiration?: string;
  payment_method?: {
    id?: string;
    type?: MercadoPagoPaymentType | string;
    token?: string;
    installments?: number;
    ticket_url?: string;
    qr_code?: string;
    qr_code_base64?: string;
    barcode_content?: string;
    digitable_line?: string;
    financial_institution?: string;
    last_four_digits?: string;
  };
}

export interface MercadoPagoOrderResponse {
  id: string;
  type: string;
  processing_mode: string;
  external_reference?: string;
  total_amount: string;
  total_paid_amount?: string;
  country_code?: string;
  status: string;
  status_detail?: string;
  capture_mode?: string;
  created_date?: string;
  last_updated_date?: string;
  integration_data?: {
    application_id?: string;
  };
  transactions?: {
    payments?: MercadoPagoOrderPaymentResponse[];
  };
}
