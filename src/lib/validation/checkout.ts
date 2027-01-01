import { z } from "zod";
import { BRAZIL_STATES, digitsOnly, isValidCnpj, isValidCpf } from "@/lib/catalog";

const FORBIDDEN_RAW_CARD_FIELDS = [
  "cardNumber",
  "card_number",
  "cvv",
  "cvc",
  "securityCode",
  "security_code",
  "expirationDate",
  "expiration_date",
  "expirationMonth",
  "expirationYear",
] as const;

const fullAddressSchema = z.object({
  zipCode: z
    .string()
    .transform((v) => digitsOnly(v))
    .refine((v) => v.length === 8, "CEP deve conter 8 dígitos."),
  streetName: z.string().trim().min(2, "Informe o logradouro.").max(100),
  streetNumber: z.string().trim().min(1, "Informe o número.").max(10),
  complement: z.string().trim().max(60).optional().default(""),
  neighborhood: z.string().trim().min(2, "Informe o bairro.").max(55),
  city: z.string().trim().min(2, "Informe a cidade.").max(40),
  state: z
    .string()
    .trim()
    .toUpperCase()
    .refine(
      (uf): uf is (typeof BRAZIL_STATES)[number] =>
        (BRAZIL_STATES as readonly string[]).includes(uf),
      "UF inválida. Use a sigla de 2 letras (ex.: SP)."
    ),
});

const optionalAddressSchema = z
  .object({
    zipCode: z.string().optional().default(""),
    streetName: z.string().trim().max(100).optional().default(""),
    streetNumber: z.string().trim().max(10).optional().default(""),
    complement: z.string().trim().max(60).optional().default(""),
    neighborhood: z.string().trim().max(55).optional().default(""),
    city: z.string().trim().max(40).optional().default(""),
    state: z.string().trim().toUpperCase().max(2).optional().default(""),
  })
  .optional();

const payerSchema = z.object({
  firstName: z.string().trim().max(60).optional().default(""),
  lastName: z.string().trim().max(60).optional().default(""),
  email: z.string().trim().toLowerCase().email("Informe um e-mail válido.").max(120),
  customerId: z.string().trim().max(80).optional(),
  identificationType: z.enum(["CPF", "CNPJ"]).optional(),
  identificationNumber: z
    .string()
    .optional()
    .transform((v) => (v ? digitsOnly(v) : "")),
  phone: z
    .string()
    .optional()
    .transform((v) => (v ? digitsOnly(v) : undefined))
    .refine((v) => !v || (v.length >= 10 && v.length <= 13), "Telefone inválido."),
  address: optionalAddressSchema,
});

const cardSchema = z
  .object({
    token: z
      .string()
      .trim()
      .min(16, "Token de cartão inválido.")
      .max(64, "Token de cartão inválido."),
    saveToken: z.string().trim().min(16).max(64).optional(),
    paymentMethodId: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9_]{2,32}$/, "Bandeira do cartão inválida."),
    installments: z
      .number()
      .int("Número de parcelas inválido.")
      .min(1, "Mínimo de 1 parcela.")
      .max(12, "Máximo de 12 parcelas."),
    issuerId: z.string().trim().max(40).optional(),
    last4: z
      .string()
      .trim()
      .regex(/^\d{4}$/)
      .optional(),
    cardId: z.string().trim().max(80).optional(),
    saveCard: z.boolean().optional().default(false),
    cardholderName: z.string().trim().max(120).optional(),
    identificationType: z.enum(["CPF", "CNPJ"]).optional(),
    identificationNumber: z
      .string()
      .optional()
      .transform((v) => (v ? digitsOnly(v) : "")),
  })
  .strict();

export const checkoutRequestSchema = z
  .object({
    idempotencyKey: z
      .string()
      .trim()
      .min(16)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/, "Chave de idempotência inválida.")
      .optional(),
    deviceId: z.string().trim().max(128).optional(),
    items: z
      .array(
        z
          .object({
            productId: z.string().uuid("ID de produto inválido."),
            quantity: z.number().int().min(1).max(20),
          })
          .strict()
      )
      .min(1, "Selecione ao menos um produto.")
      .max(20, "Limite de 20 itens por pedido."),
    paymentMethod: z.enum(["pix", "credit_card", "boleto"]),
    payer: payerSchema,
    card: cardSchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.paymentMethod === "credit_card") {
      if (!data.card) {
        ctx.addIssue({
          code: "custom",
          path: ["card"],
          message:
            "Dados tokenizados do cartão são obrigatórios para pagamento com cartão.",
        });
      }
      // Credit card min-friction: NO address, NO CEP, NO buyer name/CPF validation, NO cross-check.
      return;
    }

    if (data.card) {
      ctx.addIssue({
        code: "custom",
        path: ["card"],
        message: "Token de cartão não deve ser enviado para Pix ou Boleto.",
      });
    }

    // Pix & Boleto preserve existing strict requirements untouched
    if (!data.payer.firstName || data.payer.firstName.length < 2) {
      ctx.addIssue({
        code: "custom",
        path: ["payer", "firstName"],
        message: "Informe o nome.",
      });
    }
    if (!data.payer.lastName || data.payer.lastName.length < 2) {
      ctx.addIssue({
        code: "custom",
        path: ["payer", "lastName"],
        message: "Informe o sobrenome.",
      });
    }
    if (!data.payer.identificationType) {
      ctx.addIssue({
        code: "custom",
        path: ["payer", "identificationType"],
        message: "Informe o tipo de documento.",
      });
    } else if (
      data.payer.identificationType === "CPF" &&
      !isValidCpf(data.payer.identificationNumber)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["payer", "identificationNumber"],
        message: "CPF inválido.",
      });
    } else if (
      data.payer.identificationType === "CNPJ" &&
      !isValidCnpj(data.payer.identificationNumber)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["payer", "identificationNumber"],
        message: "CNPJ inválido.",
      });
    }

    const addressCheck = fullAddressSchema.safeParse(data.payer.address);
    if (!addressCheck.success) {
      for (const issue of addressCheck.error.issues) {
        ctx.addIssue({
          code: "custom",
          path: ["payer", "address", ...issue.path],
          message: issue.message,
        });
      }
    }
  });

export function containsForbiddenRawCardFields(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  const visited = new Set<unknown>();
  const stack: unknown[] = [payload];

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || typeof current !== "object" || visited.has(current)) continue;
    visited.add(current);

    for (const [key, value] of Object.entries(current as Record<string, unknown>)) {
      if ((FORBIDDEN_RAW_CARD_FIELDS as readonly string[]).includes(key)) {
        return true;
      }
      if (value && typeof value === "object") {
        stack.push(value);
      }
    }
  }

  return false;
}

export type ValidatedCheckoutRequest = z.infer<typeof checkoutRequestSchema>;
