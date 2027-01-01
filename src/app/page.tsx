import { MercadoPagoSecurityScript } from "@/components/checkout/MercadoPagoSecurityScript";
import { StorefrontClient } from "@/components/storefront/StorefrontClient";
import { resolveRuntimeEnvironment } from "@/lib/mercadopago/config";
import { listStorefrontProducts } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [{ products, source }] = await Promise.all([listStorefrontProducts()]);
  const environment = resolveRuntimeEnvironment(
    process.env.MERCADO_PAGO_ACCESS_TOKEN
  );

  return (
    <>
      <MercadoPagoSecurityScript view="home" />
      <StorefrontClient
        products={products}
        catalogSource={source}
        environment={environment}
      />
    </>
  );
}
