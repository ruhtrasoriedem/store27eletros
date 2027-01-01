import {
  FREE_SHIPPING_THRESHOLD_CENTS,
  STANDARD_SHIPPING_CENTS,
} from "@/lib/catalog";
import type { Product } from "@/types/store";

export interface RequestedCartLine {
  productId: string;
  quantity: number;
}

export interface CalculatedOrderLine {
  productId: string;
  productSku: string;
  productName: string;
  productDescription?: string;
  productCategory?: string;
  productImageUrl?: string;
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
}

export interface CalculatedOrderTotals {
  lines: CalculatedOrderLine[];
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
}

export class PricingValidationError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(message: string, code = "PRICING_ERROR", statusCode = 400) {
    super(message);
    this.name = "PricingValidationError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

/**
 * Aggregates duplicate product IDs and calculates authoritative server-side totals.
 * Prices come exclusively from database product records; frontend totals are ignored.
 */
export function calculateAuthoritativeOrderTotals(
  requestedItems: RequestedCartLine[],
  authoritativeProducts: Product[]
): CalculatedOrderTotals {
  if (!requestedItems.length) {
    throw new PricingValidationError(
      "O carrinho está vazio. Adicione ao menos um produto.",
      "EMPTY_CART",
      400
    );
  }

  const mergedQuantities = new Map<string, number>();
  for (const item of requestedItems) {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new PricingValidationError(
        "Quantidade de produto inválida.",
        "INVALID_QUANTITY",
        400
      );
    }
    const nextQty = (mergedQuantities.get(item.productId) ?? 0) + item.quantity;
    if (nextQty > 20) {
      throw new PricingValidationError(
        "Quantidade máxima por item excedida (limite de 20 unidades).",
        "QUANTITY_LIMIT_EXCEEDED",
        400
      );
    }
    mergedQuantities.set(item.productId, nextQty);
  }

  const productById = new Map(authoritativeProducts.map((product) => [product.id, product]));
  const lines: CalculatedOrderLine[] = [];
  let subtotalCents = 0;

  for (const [productId, quantity] of mergedQuantities.entries()) {
    const product = productById.get(productId);
    if (!product || !product.active) {
      throw new PricingValidationError(
        "Um ou mais produtos selecionados não estão mais disponíveis.",
        "PRODUCT_UNAVAILABLE",
        404
      );
    }

    if (!Number.isInteger(product.price_cents) || product.price_cents <= 0) {
      throw new PricingValidationError(
        `Preço inválido configurado para o produto ${product.sku}.`,
        "INVALID_PRODUCT_PRICE",
        500
      );
    }

    if (product.stock_quantity < quantity) {
      throw new PricingValidationError(
        `Estoque insuficiente para ${product.name} (disponível: ${product.stock_quantity}).`,
        "INSUFFICIENT_STOCK",
        409
      );
    }

    const lineTotalCents = product.price_cents * quantity;
    subtotalCents += lineTotalCents;

    lines.push({
      productId: product.id,
      productSku: product.sku,
      productName: product.name,
      productDescription: product.short_description || product.description || product.name,
      productCategory: product.category,
      productImageUrl: product.image_url,
      unitPriceCents: product.price_cents,
      quantity,
      lineTotalCents,
    });
  }

  const shippingCents =
    subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS ? 0 : STANDARD_SHIPPING_CENTS;
  const totalCents = subtotalCents + shippingCents;

  return {
    lines,
    subtotalCents,
    shippingCents,
    totalCents,
  };
}
