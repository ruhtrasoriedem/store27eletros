import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import { FALLBACK_CATALOG_PRODUCTS, isValidCnpj, isValidCpf } from "@/lib/catalog";
import { buildMercadoPagoOrderPayload } from "@/lib/mercadopago/payload";
import {
  mapMercadoPagoOrderStatus,
  sanitizeMercadoPagoOrderForStorage,
} from "@/lib/mercadopago/status";
import {
  buildMercadoPagoWebhookManifest,
  buildWebhookEventKey,
  validateMercadoPagoWebhookSignature,
} from "@/lib/mercadopago/webhook-signature";
import {
  calculateAuthoritativeOrderTotals,
  PricingValidationError,
} from "@/lib/pricing";
import {
  generateOrderAccessToken,
  sanitizeErrorMessage,
  verifyOrderAccessToken,
} from "@/lib/security";
import {
  checkoutRequestSchema,
  containsForbiddenRawCardFields,
} from "@/lib/validation/checkout";
import { mapCardStatusDetailError } from "@/lib/mercadopago/card-errors";

describe("Mercado Pago Webhook x-signature validation", () => {
  const secret = "whsec_test_store27eletros_secret_key";

  it("validates official Orders API signature with lowercased alphanumeric data.id", () => {
    const dataId = "ORD01JQ4S4KY8HWQ6NA5PXB65B3D3";
    const xRequestId = "req-8a47f890-9f44-4d1c-b411-1234567890ab";
    const ts = "1744926093960";

    const manifest = buildMercadoPagoWebhookManifest({
      dataId,
      xRequestId,
      ts,
    });

    assert.equal(
      manifest,
      `id:${dataId.toLowerCase()};request-id:${xRequestId};ts:${ts};`
    );

    const v1 = crypto.createHmac("sha256", secret).update(manifest).digest("hex");
    const result = validateMercadoPagoWebhookSignature({
      xSignature: `ts=${ts},v1=${v1}`,
      xRequestId,
      dataId,
      secret,
    });

    assert.equal(result.valid, true);
  });

  it("omits missing fields from manifest per official docs", () => {
    const ts = "1744926093960";
    const dataId = "ORD01ABC";
    const manifest = buildMercadoPagoWebhookManifest({ dataId, ts });
    assert.equal(manifest, "id:ord01abc;ts:1744926093960;");

    const v1 = crypto.createHmac("sha256", secret).update(manifest).digest("hex");
    const result = validateMercadoPagoWebhookSignature({
      xSignature: `ts=${ts},v1=${v1}`,
      xRequestId: null,
      dataId,
      secret,
    });
    assert.equal(result.valid, true);
  });

  it("rejects tampered signature or wrong secret", () => {
    const dataId = "ORD01JQ4S4KY8HWQ6NA5PXB65B3D3";
    const xRequestId = "req-12345";
    const ts = "1744926093960";
    const manifest = `id:${dataId.toLowerCase()};request-id:${xRequestId};ts:${ts};`;
    const wrongV1 = crypto
      .createHmac("sha256", "wrong_secret")
      .update(manifest)
      .digest("hex");

    const result = validateMercadoPagoWebhookSignature({
      xSignature: `ts=${ts},v1=${wrongV1}`,
      xRequestId,
      dataId,
      secret,
    });

    assert.equal(result.valid, false);
  });

  it("produces deterministic idempotency keys for webhook deduplication", () => {
    const k1 = buildWebhookEventKey({
      notificationId: 99887766,
      xRequestId: "req-1",
      action: "order.processed",
      dataId: "ORD01ABC",
    });
    const k2 = buildWebhookEventKey({
      notificationId: "99887766",
      xRequestId: "req-2",
      action: "order.processed",
      dataId: "ord01abc",
    });
    assert.equal(k1, k2);
  });
});

describe("Authoritative backend pricing & Orders API payload builder", () => {
  it("calculates server-side totals with free shipping above R$ 499,00", () => {
    const headphones = FALLBACK_CATALOG_PRODUCTS[0]; // 129900
    const totals = calculateAuthoritativeOrderTotals(
      [{ productId: headphones.id, quantity: 2 }],
      FALLBACK_CATALOG_PRODUCTS
    );
    assert.equal(totals.subtotalCents, 259800);
    assert.equal(totals.shippingCents, 0);
    assert.equal(totals.totalCents, 259800);
  });

  it("applies shipping below R$ 499,00 and reconciles items sum with total_amount", () => {
    const charger = FALLBACK_CATALOG_PRODUCTS[4]; // 34900
    const totals = calculateAuthoritativeOrderTotals(
      [{ productId: charger.id, quantity: 1 }],
      FALLBACK_CATALOG_PRODUCTS
    );
    assert.equal(totals.subtotalCents, 34900);
    assert.equal(totals.shippingCents, 2990);
    assert.equal(totals.totalCents, 37890);

    const parsedRequest = checkoutRequestSchema.parse({
      items: [{ productId: charger.id, quantity: 1 }],
      paymentMethod: "pix",
      payer: {
        firstName: "Ana",
        lastName: "Costa",
        email: "ana@example.com",
        identificationType: "CPF",
        identificationNumber: "52998224725",
        address: {
          zipCode: "01310-100",
          streetName: "Av. Paulista",
          streetNumber: "1000",
          neighborhood: "Bela Vista",
          city: "São Paulo",
          state: "SP",
        },
      },
    });

    const mpPayload = buildMercadoPagoOrderPayload({
      externalReference: "ext-ref-1",
      orderNumber: "S27-20261231-TEST01",
      totals,
      request: parsedRequest,
    });

    assert.equal(mpPayload.type, "online");
    assert.equal(mpPayload.processing_mode, "automatic");
    assert.equal(mpPayload.total_amount, "378.90");
    assert.equal(mpPayload.transactions.payments[0].amount, "378.90");
    assert.deepEqual(mpPayload.transactions.payments[0].payment_method, {
      id: "pix",
      type: "bank_transfer",
    });

    const itemsSumCents = mpPayload.items.reduce(
      (acc, item) => acc + Math.round(Number(item.unit_price) * 100) * item.quantity,
      0
    );
    assert.equal(itemsSumCents, totals.totalCents);
  });

  it("rejects insufficient stock and inactive products", () => {
    const product = { ...FALLBACK_CATALOG_PRODUCTS[0], stock_quantity: 1 };
    assert.throws(
      () =>
        calculateAuthoritativeOrderTotals(
          [{ productId: product.id, quantity: 2 }],
          [product]
        ),
      PricingValidationError
    );
  });
});

describe("Security safeguards & status mapping", () => {
  it("detects forbidden raw card fields in nested payloads", () => {
    assert.equal(
      containsForbiddenRawCardFields({ card: { cardNumber: "4111" } }),
      true
    );
    assert.equal(
      containsForbiddenRawCardFields({ card: { cvv: "123" } }),
      true
    );
    assert.equal(
      containsForbiddenRawCardFields({
        card: { token: "tok_1234567890123456", paymentMethodId: "visa", installments: 3 },
      }),
      false
    );
  });

  it("validates Brazilian CPF and CNPJ check digits", () => {
    assert.equal(isValidCpf("52998224725"), true);
    assert.equal(isValidCpf("11111111111"), false);
    assert.equal(isValidCnpj("11222333000181"), true);
    assert.equal(isValidCnpj("11222333000199"), false);
  });

  it("verifies order ownership tokens in constant time", () => {
    const { rawToken, tokenHash } = generateOrderAccessToken();
    assert.equal(verifyOrderAccessToken(rawToken, tokenHash), true);
    assert.equal(verifyOrderAccessToken("wrong-token", tokenHash), false);
  });

  it("redacts secrets from error messages and strips card token from metadata", () => {
    const redacted = sanitizeErrorMessage(
      "Authorization: Bearer APP_USR-1234567890-abcdef failed with TEST-999999"
    );
    assert.equal(redacted.includes("APP_USR-1234567890"), false);
    assert.equal(redacted.includes("TEST-999999"), false);

    const sanitizedMeta = sanitizeMercadoPagoOrderForStorage({
      id: "ORD01TEST",
      type: "online",
      processing_mode: "automatic",
      total_amount: "100.00",
      status: "processed",
      status_detail: "accredited",
      transactions: {
        payments: [
          {
            id: "PAY01TEST",
            amount: "100.00",
            status: "processed",
            status_detail: "accredited",
            payment_method: {
              id: "visa",
              type: "credit_card",
              token: "SENSITIVE_SINGLE_USE_CARD_TOKEN",
              installments: 6,
            },
          },
        ],
      },
    });
    assert.equal(
      JSON.stringify(sanitizedMeta).includes("SENSITIVE_SINGLE_USE_CARD_TOKEN"),
      false
    );
  });

  it("maps official Mercado Pago Orders API statuses accurately", () => {
    assert.equal(mapMercadoPagoOrderStatus("created"), "pending");
    assert.equal(mapMercadoPagoOrderStatus("action_required", "waiting_transfer"), "awaiting_payment");
    assert.equal(mapMercadoPagoOrderStatus("processing", "in_review"), "processing");
    assert.equal(mapMercadoPagoOrderStatus("processed", "accredited"), "paid");
    assert.equal(mapMercadoPagoOrderStatus("processed", "partially_refunded"), "partially_refunded");
    assert.equal(mapMercadoPagoOrderStatus("failed", "expired"), "failed");
    assert.equal(mapMercadoPagoOrderStatus("canceled", "expired"), "canceled");
    assert.equal(mapMercadoPagoOrderStatus("refunded"), "refunded");
    assert.equal(mapMercadoPagoOrderStatus("charged_back"), "charged_back");
  });
});

describe("Standard credit card checkout (no 3DS challenge) & status_detail error mapping", () => {
  it("builds full official Orders API payload with payer identity, phone, billing & shipping address, enriched items, and validation: never", () => {
    const headphones = FALLBACK_CATALOG_PRODUCTS[0];
    const parsed = checkoutRequestSchema.parse({
      items: [{ productId: headphones.id, quantity: 1 }],
      paymentMethod: "credit_card",
      payer: {
        firstName: "Carlos",
        lastName: "Pereira",
        email: "comprador@exemplo.com",
        identificationType: "CPF",
        identificationNumber: "529.982.247-25",
        phone: "(11) 98765-4321",
        address: {
          zipCode: "01310-100",
          streetName: "Av. Paulista",
          streetNumber: "1000",
          complement: "Apto 101",
          neighborhood: "Bela Vista",
          city: "São Paulo",
          state: "SP",
        },
      },
      card: {
        token: "tok_abcdef0123456789abcdef0123456789",
        paymentMethodId: "master",
        installments: 12,
        saveCard: false,
        cardholderName: "CARLOS PEREIRA",
        identificationType: "CPF",
        identificationNumber: "52998224725",
      },
    });

    const totals = calculateAuthoritativeOrderTotals(
      parsed.items,
      FALLBACK_CATALOG_PRODUCTS
    );
    const mpPayload = buildMercadoPagoOrderPayload({
      externalReference: "ext-card-std",
      orderNumber: "S27-20270101-STD01",
      totals,
      request: parsed,
      siteUrl: "https://store27eletros.vercel.app",
    });

    assert.equal(mpPayload.processing_mode, "automatic");
    assert.equal(mpPayload.capture_mode, "automatic");
    assert.deepEqual(mpPayload.payer, {
      email: "comprador@exemplo.com",
      entity_type: "individual",
      first_name: "Carlos",
      last_name: "Pereira",
      identification: {
        type: "CPF",
        number: "52998224725",
      },
      phone: {
        area_code: "11",
        number: "987654321",
      },
      address: {
        zip_code: "01310100",
        street_name: "Av. Paulista",
        street_number: "1000",
        neighborhood: "Bela Vista",
        city: "São Paulo",
        state: "SP",
        complement: "Apto 101",
      },
    });
    assert.deepEqual(mpPayload.shipment, {
      address: {
        zip_code: "01310100",
        street_name: "Av. Paulista",
        street_number: "1000",
        neighborhood: "Bela Vista",
        city: "São Paulo",
        state: "SP",
        complement: "Apto 101",
      },
    });
    assert.deepEqual(mpPayload.config, {
      online: {
        transaction_security: {
          validation: "never",
        },
      },
      location: {
        state_id: "BR-SP",
      },
    });
    assert.equal(mpPayload.items[0].category_id, "electronics");
    assert.equal(mpPayload.items[0].type, "physical");
    assert.equal(
      mpPayload.items[0].picture_url,
      `https://store27eletros.vercel.app${headphones.image_url}`
    );
    assert.deepEqual(mpPayload.transactions.payments[0].payment_method, {
      id: "master",
      type: "credit_card",
      token: "tok_abcdef0123456789abcdef0123456789",
      installments: 12,
      statement_descriptor: "STORE27 ELETROS",
    });
  });

  it("rejects credit_card request missing buyer identity or address", () => {
    const headphones = FALLBACK_CATALOG_PRODUCTS[0];
    const result = checkoutRequestSchema.safeParse({
      items: [{ productId: headphones.id, quantity: 1 }],
      paymentMethod: "credit_card",
      payer: {
        email: "comprador@exemplo.com",
      },
      card: {
        token: "tok_abcdef0123456789abcdef0123456789",
        paymentMethodId: "master",
        installments: 1,
      },
    });
    assert.equal(result.success, false);
  });

  it("maps every required status_detail to exact message, focus field, and Pix offer", () => {
    assert.deepEqual(mapCardStatusDetailError("cc_rejected_bad_filled_security_code"), {
      code: "cc_rejected_bad_filled_security_code",
      message: "CVV não confere",
      field: "securityCode",
      retryWithSameToken: false,
      offerPix: false,
    });
    assert.deepEqual(mapCardStatusDetailError("cc_rejected_bad_filled_date"), {
      code: "cc_rejected_bad_filled_date",
      message: "Validade não confere",
      field: "expirationDate",
      retryWithSameToken: false,
      offerPix: false,
    });
    assert.deepEqual(mapCardStatusDetailError("cc_rejected_bad_filled_cardholder_name"), {
      code: "cc_rejected_bad_filled_cardholder_name",
      message: "Nome do titular diferente do cadastro no banco",
      field: "cardholderName",
      retryWithSameToken: false,
      offerPix: false,
    });
    assert.deepEqual(mapCardStatusDetailError("cc_rejected_bad_filled_other"), {
      code: "cc_rejected_bad_filled_other",
      message: "Confira número, validade e CVV",
      field: "cardNumber",
      retryWithSameToken: false,
      offerPix: false,
    });
    assert.deepEqual(mapCardStatusDetailError("cc_rejected_call_for_authorize"), {
      code: "cc_rejected_call_for_authorize",
      message: "Titular precisa liberar no app do banco",
      field: null,
      retryWithSameToken: false,
      offerPix: false,
    });
    assert.deepEqual(mapCardStatusDetailError("cc_rejected_insufficient_amount"), {
      code: "cc_rejected_insufficient_amount",
      message: "Limite insuficiente",
      field: null,
      retryWithSameToken: false,
      offerPix: true,
    });
    assert.deepEqual(mapCardStatusDetailError("cc_rejected_high_risk"), {
      code: "cc_rejected_high_risk",
      message: "Recusado pelo antifraude",
      field: null,
      retryWithSameToken: false,
      offerPix: true,
    });
  });
});
