"use client";

import { useEffect, useState } from "react";
import { CreditCard, Loader2, Trash2 } from "lucide-react";
import type { SavedCardSelection } from "@/components/checkout/CardPaymentForm";

interface SavedCardsListProps {
  email: string;
  selectedCardId: string | null;
  onSelectCard: (card: SavedCardSelection | null) => void;
  refreshKey?: number;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SavedCardsList({
  email,
  selectedCardId,
  onSelectCard,
  refreshKey = 0,
}: SavedCardsListProps) {
  const [cards, setCards] = useState<SavedCardSelection[]>([]);
  const [loading, setLoading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    const cleanEmail = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(cleanEmail)) {
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setDeleteError(null);
      try {
        const res = await fetch(
          `/api/customers/cards?email=${encodeURIComponent(cleanEmail)}`,
          { cache: "no-store" }
        );
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          customerId?: string | null;
          cards?: SavedCardSelection[];
        };
        if (cancelled) return;
        const fetched = Array.isArray(data.cards) ? data.cards : [];
        setCards(fetched);
      } catch {
        // Silently keep new-card flow usable if lookup fails
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [email, refreshKey]);

  const cleanEmail = email.trim().toLowerCase();
  const visibleCards = EMAIL_PATTERN.test(cleanEmail) ? cards : [];

  const handleDeleteCard = async (card: SavedCardSelection) => {
    setDeletingId(card.cardId);
    setDeleteError(null);
    try {
      const params = new URLSearchParams({
        customerId: card.customerId,
        email: cleanEmail,
      });
      const res = await fetch(
        `/api/customers/cards/${encodeURIComponent(card.cardId)}?${params.toString()}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || "Não foi possível excluir o cartão.");
      }

      setCards((prev) => prev.filter((item) => item.cardId !== card.cardId));
      if (selectedCardId === card.cardId) {
        onSelectCard(null);
      }
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : "Erro ao excluir cartão salvo."
      );
    } finally {
      setDeletingId(null);
    }
  };

  if (loading && visibleCards.length === 0) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-hairline bg-canvas px-3.5 py-2.5 text-xs text-ink-secondary">
        <Loader2 className="h-3.5 w-3.5 animate-spin text-cobalt" />
        <span>Verificando cartões salvos...</span>
      </div>
    );
  }

  if (visibleCards.length === 0) {
    return null;
  }

  return (
    <div className="space-y-2.5" aria-label="Cartões salvos">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-ink">Cartões salvos</p>
        {selectedCardId && (
          <button
            id="saved-cards-use-other-btn"
            type="button"
            onClick={() => onSelectCard(null)}
            className="text-xs font-medium text-cobalt underline-offset-2 hover:underline"
          >
            Usar outro cartão
          </button>
        )}
      </div>

      <ul className="space-y-2">
        {visibleCards.map((card) => {
          const isSelected = selectedCardId === card.cardId;
          const isDeleting = deletingId === card.cardId;
          const expLabel = `${String(card.expirationMonth).padStart(2, "0")}/${String(card.expirationYear).slice(-2)}`;

          return (
            <li
              key={card.cardId}
              className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-3 transition-colors ${
                isSelected
                  ? "border-cobalt bg-cobalt/5"
                  : "border-hairline bg-canvas hover:border-ink/30"
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectCard(card)}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                    isSelected ? "border-cobalt" : "border-ink-muted"
                  }`}
                >
                  {isSelected && (
                    <span className="h-2 w-2 rounded-full bg-cobalt" />
                  )}
                </span>
                <CreditCard className="h-4 w-4 shrink-0 text-ink-secondary" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-ink">
                    {card.brand} •••• {card.lastFour}
                  </p>
                  <p className="font-mono text-[11px] text-ink-muted">
                    Validade {expLabel}
                  </p>
                </div>
              </button>

              <button
                type="button"
                disabled={isDeleting}
                onClick={() => void handleDeleteCard(card)}
                aria-label={`Excluir cartão final ${card.lastFour}`}
                className="rounded-lg p-1.5 text-ink-muted transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
              >
                {isDeleting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
              </button>
            </li>
          );
        })}
      </ul>

      {deleteError && (
        <p className="text-xs text-red-600" role="alert">
          {deleteError}
        </p>
      )}
    </div>
  );
}
