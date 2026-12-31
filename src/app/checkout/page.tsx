import type { Metadata } from "next";
import { CheckoutClient } from "@/components/checkout/CheckoutClient";
import { resolveRuntimeEnvironment } from "@/lib/mercadopago/config";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Checkout Transparente",
  description:
    "Finalize sua compra na Store27 Eletros com Pix, Cartão de Crédito em até 12x ou Boleto bancário via API de Orders do Mercado Pago.",
};

export default function CheckoutPage() {
  const publicKey = process.env.NEXT_PUBLIC_MERCADO_PAGO_PUBLIC_KEY?.trim() ?? "";
  const environment = resolveRuntimeEnvironment(
    process.env.MERCADO_PAGO_ACCESS_TOKEN
  );

  return <CheckoutClient publicKey={publicKey} environment={environment} />;
}
