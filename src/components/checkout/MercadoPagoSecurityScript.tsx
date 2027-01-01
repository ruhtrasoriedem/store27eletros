"use client";

import { useEffect } from "react";

const MP_SECURITY_SCRIPT_SRC = "https://www.mercadopago.com/v2/security.js";

interface MercadoPagoSecurityWindow extends Window {
  MP_DEVICE_SESSION_ID?: string;
}

/**
 * Returns the authentic Mercado Pago Device Session ID populated by
 * security.js / MercadoPago.js V2. Never fabricates a synthetic UUID,
 * because Mercado Pago antifraud expects its own generated session token.
 */
export function getMercadoPagoDeviceSessionId(): string | undefined {
  if (typeof window === "undefined") return undefined;
  const raw = (window as MercadoPagoSecurityWindow).MP_DEVICE_SESSION_ID;
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

interface MercadoPagoSecurityScriptProps {
  view: "home" | "search" | "item" | "checkout";
}

/**
 * Loads official Mercado Pago Device Fingerprint script:
 * <script src="https://www.mercadopago.com/v2/security.js" view="checkout"></script>
 * Sets window.MP_DEVICE_SESSION_ID for X-Meli-Session-Id header.
 */
export function MercadoPagoSecurityScript({
  view,
}: MercadoPagoSecurityScriptProps) {
  useEffect(() => {
    if (typeof document === "undefined") return;

    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${MP_SECURITY_SCRIPT_SRC}"]`
    );
    if (existing) {
      existing.setAttribute("view", view);
      return;
    }

    const script = document.createElement("script");
    script.src = MP_SECURITY_SCRIPT_SRC;
    script.async = true;
    script.setAttribute("view", view);
    document.head.appendChild(script);
  }, [view]);

  return null;
}
