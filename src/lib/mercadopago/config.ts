import "server-only";

export const DEFAULT_MERCADO_PAGO_APPLICATION_ID = "63470033331856";

export interface MercadoPagoServerConfig {
  accessToken: string;
  publicKey: string;
  webhookSecret: string;
  applicationId: string;
  environment: "test" | "production";
  siteUrl: string;
}

export class ConfigurationError extends Error {
  readonly code = "MISSING_CONFIGURATION";
  readonly statusCode = 503;

  constructor(message: string) {
    super(message);
    this.name = "ConfigurationError";
  }
}

/**
 * Separates test and production environments cleanly.
 * Production is ONLY active when deployed to Vercel Production (or NODE_ENV=production
 * without TEST- credentials). Development always runs in "test" mode so no real
 * charges are performed during development.
 */
export function resolveRuntimeEnvironment(accessToken?: string): "test" | "production" {
  const token = (accessToken ?? "").trim();
  if (token.startsWith("TEST-")) {
    return "test";
  }

  const vercelEnv = process.env.VERCEL_ENV;
  if (vercelEnv) {
    return vercelEnv === "production" ? "production" : "test";
  }

  return process.env.NODE_ENV === "production" ? "production" : "test";
}

export function getMercadoPagoApplicationId(): string {
  return (
    process.env.MERCADO_PAGO_APPLICATION_ID?.trim() ||
    DEFAULT_MERCADO_PAGO_APPLICATION_ID
  );
}

export function getMercadoPagoServerConfig(): MercadoPagoServerConfig {
  const accessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN?.trim() ?? "";
  const publicKey = process.env.NEXT_PUBLIC_MERCADO_PAGO_PUBLIC_KEY?.trim() ?? "";
  const webhookSecret = process.env.MERCADO_PAGO_WEBHOOK_SECRET?.trim() ?? "";
  const applicationId = getMercadoPagoApplicationId();
  const siteUrl =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() || "http://localhost:3000";

  if (!accessToken) {
    throw new ConfigurationError(
      "Credencial MERCADO_PAGO_ACCESS_TOKEN não configurada no servidor."
    );
  }

  if (!publicKey) {
    throw new ConfigurationError(
      "Credencial NEXT_PUBLIC_MERCADO_PAGO_PUBLIC_KEY não configurada."
    );
  }

  const environment = resolveRuntimeEnvironment(accessToken);

  return {
    accessToken,
    publicKey,
    webhookSecret,
    applicationId,
    environment,
    siteUrl,
  };
}

export function getMercadoPagoWebhookSecret(): string {
  const secret = process.env.MERCADO_PAGO_WEBHOOK_SECRET?.trim() ?? "";
  if (!secret) {
    throw new ConfigurationError(
      "Credencial MERCADO_PAGO_WEBHOOK_SECRET não configurada no servidor."
    );
  }
  return secret;
}
