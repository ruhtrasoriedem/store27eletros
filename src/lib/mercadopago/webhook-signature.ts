import crypto from "node:crypto";

export interface WebhookSignatureInput {
  xSignature: string | null | undefined;
  xRequestId: string | null | undefined;
  dataId: string | null | undefined;
  secret: string | null | undefined;
}

export interface WebhookSignatureResult {
  valid: boolean;
  reason?: string;
  ts?: string;
  manifest?: string;
}

/**
 * Parses Mercado Pago `x-signature` header (`ts=<timestamp>,v1=<hex_hmac>`).
 */
export function parseMercadoPagoSignatureHeader(
  headerValue: string | null | undefined
): { ts: string | null; v1: string | null } {
  if (!headerValue) {
    return { ts: null, v1: null };
  }

  let ts: string | null = null;
  let v1: string | null = null;

  for (const part of headerValue.split(",")) {
    const separatorIndex = part.indexOf("=");
    if (separatorIndex === -1) continue;

    const key = part.slice(0, separatorIndex).trim().toLowerCase();
    const value = part.slice(separatorIndex + 1).trim();
    if (!value) continue;

    if (key === "ts") {
      ts = value;
    } else if (key === "v1") {
      v1 = value.toLowerCase();
    }
  }

  return { ts, v1 };
}

/**
 * Builds the official Mercado Pago Orders API webhook signature manifest:
 * `id:<data.id_lowercase>;request-id:<x-request-id>;ts:<ts>;`
 * Any absent field is omitted from the manifest per Mercado Pago documentation.
 */
export function buildMercadoPagoWebhookManifest(params: {
  dataId?: string | null;
  xRequestId?: string | null;
  ts?: string | null;
}): string {
  const segments: string[] = [];

  if (params.dataId && params.dataId.trim().length > 0) {
    // Official Mercado Pago Orders docs: alphanumeric data.id MUST be lowercased
    segments.push(`id:${params.dataId.trim().toLowerCase()};`);
  }
  if (params.xRequestId && params.xRequestId.trim().length > 0) {
    segments.push(`request-id:${params.xRequestId.trim()};`);
  }
  if (params.ts && params.ts.trim().length > 0) {
    segments.push(`ts:${params.ts.trim()};`);
  }

  return segments.join("");
}

/**
 * Validates Mercado Pago `x-signature` HMAC-SHA256 using constant-time comparison.
 */
export function validateMercadoPagoWebhookSignature(
  input: WebhookSignatureInput
): WebhookSignatureResult {
  const secret = input.secret?.trim();
  if (!secret) {
    return { valid: false, reason: "MERCADO_PAGO_WEBHOOK_SECRET não configurado." };
  }

  const { ts, v1 } = parseMercadoPagoSignatureHeader(input.xSignature);
  if (!ts || !v1) {
    return { valid: false, reason: "Header x-signature ausente ou malformado." };
  }

  if (!/^[0-9a-f]{64}$/.test(v1)) {
    return { valid: false, reason: "Hash v1 inválido no header x-signature." };
  }

  const manifest = buildMercadoPagoWebhookManifest({
    dataId: input.dataId,
    xRequestId: input.xRequestId,
    ts,
  });

  if (!manifest) {
    return { valid: false, reason: "Manifesto vazio para validação de assinatura." };
  }

  const expectedHex = crypto
    .createHmac("sha256", secret)
    .update(manifest)
    .digest("hex");

  const expectedBuf = Buffer.from(expectedHex, "hex");
  const receivedBuf = Buffer.from(v1, "hex");

  if (expectedBuf.length !== receivedBuf.length) {
    return { valid: false, reason: "Assinatura HMAC inválida.", ts, manifest };
  }

  const matches = crypto.timingSafeEqual(expectedBuf, receivedBuf);
  // The panel simulator can sign the original case. Verify the full HMAC
  // over that exact ID too, retaining the request ID and timestamp.
  const original = input.dataId?.trim();
  if (!matches && original && /^[a-zA-Z0-9_-]+$/.test(original) && original !== original.toLowerCase()) {
    const exactManifest = manifest.replace(/^id:[^;]+;/, "id:" + original + ";");
    const exactDigest = crypto.createHmac("sha256", secret).update(exactManifest).digest();
    if (crypto.timingSafeEqual(exactDigest, receivedBuf)) {
      return { valid: true, ts, manifest: exactManifest };
    }
  }
  return matches
    ? { valid: true, ts, manifest }
    : { valid: false, reason: "Assinatura HMAC não confere.", ts, manifest };
}

/**
 * Computes a deterministic idempotency key for incoming webhook notifications.
 */
export function buildWebhookEventKey(params: {
  notificationId?: string | number | null;
  xRequestId?: string | null;
  topic?: string | null;
  action?: string | null;
  dataId?: string | null;
  rawBodyHash?: string | null;
}): string {
  const idPart =
    params.notificationId !== undefined && params.notificationId !== null
      ? String(params.notificationId).trim()
      : "";
  const reqPart = params.xRequestId?.trim() ?? "";
  const actionPart = params.action?.trim() ?? params.topic?.trim() ?? "order";
  const dataPart = params.dataId?.trim().toLowerCase() ?? "unknown";

  if (idPart) {
    return `mp:${idPart}:${actionPart}:${dataPart}`;
  }
  if (reqPart) {
    return `req:${reqPart}:${actionPart}:${dataPart}`;
  }
  const fallbackHash = params.rawBodyHash?.slice(0, 24) ?? "nohash";
  return `body:${actionPart}:${dataPart}:${fallbackHash}`;
}
