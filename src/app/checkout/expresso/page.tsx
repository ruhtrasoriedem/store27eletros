import type { Metadata } from "next";
import { ExpressCheckoutClient } from "@/components/checkout/ExpressCheckoutClient";
import { resolveRuntimeEnvironment } from "@/lib/mercadopago/config";
import { listStorefrontProducts } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Checkout Expresso",
  description:
    "Checkout rápido em tela única da Store27 Eletros com pagamento direto no cartão.",
};

export default async function ExpressCheckoutPage() {
  const [{ products }] = await Promise.all([listStorefrontProducts()]);
  const publicKey = process.env.NEXT_PUBLIC_MERCADO_PAGO_PUBLIC_KEY?.trim() ?? "";
  const environment = resolveRuntimeEnvironment(
    process.env.MERCADO_PAGO_ACCESS_TOKEN
  );

  return (
    <ExpressCheckoutClient
      products={products}
      publicKey={publicKey}
      environment={environment}
    />
  );
}
