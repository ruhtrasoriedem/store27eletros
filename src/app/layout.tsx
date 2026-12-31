import type { Metadata } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { CartProvider } from "@/components/cart/CartContext";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: {
    default: "Store27 Eletros — Eletrônicos de Precisão com Checkout Transparente",
    template: "%s | Store27 Eletros",
  },
  description:
    "Loja online brasileira de eletrônicos selecionados com pagamento transparente nativo via API de Orders do Mercado Pago: Pix, Cartão em até 12x e Boleto bancário.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="pt-BR"
      className={`${plusJakarta.variable} ${jetbrainsMono.variable} h-full`}
    >
      <body className="min-h-full flex flex-col bg-canvas text-ink">
        <CartProvider>{children}</CartProvider>
      </body>
    </html>
  );
}
