import type { Metadata } from "next";
import { OrderStatusClient } from "@/components/order/OrderStatusClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Status do Pedido",
  description:
    "Acompanhe em tempo real a confirmação do seu pagamento na Store27 Eletros.",
};

export default async function OrderStatusPage({
  params,
  searchParams,
}: {
  params: Promise<{ orderId: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const [{ orderId }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams,
  ]);

  return (
    <OrderStatusClient
      orderId={orderId}
      token={resolvedSearchParams.token ?? ""}
    />
  );
}
