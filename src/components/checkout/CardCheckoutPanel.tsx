"use client";

import { useState } from "react";
import {
  CardPaymentForm,
  type SavedCardSelection,
} from "@/components/checkout/CardPaymentForm";
import { SavedCardsList } from "@/components/checkout/SavedCardsList";
import type { CheckoutResponsePayload } from "@/types/store";

export interface CardCheckoutPanelProps {
  publicKey: string;
  amountCents: number;
  items: Array<{ productId: string; quantity: number }>;
  email: string;
  onEmailChange: (email: string) => void;
  stateUf?: string;
  maxInstallments?: number;
  onSuccess: (
    response: CheckoutResponsePayload,
    mode: "pay" | "pay_and_repeat"
  ) => void;
  onSwitchToPix?: () => void;
  allowSavedCards?: boolean;
  showPayAndRepeat?: boolean;
  hideEmailField?: boolean;
}

/**
 * Reusable card checkout module combining saved-cards listing/CVV-only token flow
 * with the min-friction CardPaymentForm and structured status_detail error handling.
 */
export function CardCheckoutPanel(props: CardCheckoutPanelProps) {
  const [selectedSavedCard, setSelectedSavedCard] =
    useState<SavedCardSelection | null>(null);
  const [refreshCardsKey, setRefreshCardsKey] = useState(0);

  return (
    <CardPaymentForm
      {...props}
      selectedSavedCard={selectedSavedCard}
      onUseAnotherCard={() => setSelectedSavedCard(null)}
      onSuccess={(res, mode) => {
        setRefreshCardsKey((k) => k + 1);
        props.onSuccess(res, mode);
      }}
      savedCardsSlot={
        <SavedCardsList
          email={props.email}
          selectedCardId={selectedSavedCard?.cardId ?? null}
          onSelectCard={(card) => setSelectedSavedCard(card)}
          refreshKey={refreshCardsKey}
        />
      }
    />
  );
}
