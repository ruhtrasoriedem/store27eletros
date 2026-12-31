import Link from "next/link";
import { Lock } from "lucide-react";

export function StoreFooter() {
  return (
    <footer className="mt-auto border-t border-hairline bg-card">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-5 py-12 sm:px-8 md:flex-row md:items-end md:justify-between">
        <div className="space-y-3">
          <div className="flex items-baseline gap-2">
            <span className="text-lg font-bold tracking-[-0.03em] text-ink">
              Store27
            </span>
            <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink-secondary">
              Eletros
            </span>
          </div>
          <p className="max-w-md text-sm leading-relaxed text-ink-secondary">
            Eletrônicos selecionados com engenharia de precisão e pagamento
            transparente nativo via API de Orders do Mercado Pago Brasil.
          </p>
        </div>

        <div className="flex flex-col gap-3 text-sm text-ink-secondary md:items-end">
          <div className="inline-flex items-center gap-2 font-mono text-xs text-ink">
            <Lock className="h-3.5 w-3.5 text-emerald-accent" />
            <span>Pix · Cartão até 12x · Boleto Bancário · PCI Tokenizado</span>
          </div>
          <div className="flex items-center gap-5 text-xs">
            <Link href="/#catalogo" className="hover:text-ink">
              Produtos
            </Link>
            <Link href="/checkout" className="hover:text-ink">
              Checkout Transparente
            </Link>
            <span className="text-ink-muted">
              © {new Date().getFullYear()} Store27 Eletros
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}
