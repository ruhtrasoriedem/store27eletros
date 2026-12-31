"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  FREE_SHIPPING_THRESHOLD_CENTS,
  STANDARD_SHIPPING_CENTS,
} from "@/lib/catalog";
import type { CartItem, Product } from "@/types/store";

const STORAGE_KEY = "store27eletros_cart_v1";
const CART_EVENT = "store27-cart-updated";
const EMPTY_ITEMS: CartItem[] = [];

let cachedRaw: string | null = null;
let cachedParsed: CartItem[] = EMPTY_ITEMS;

function readCartFromStorage(): CartItem[] {
  if (typeof window === "undefined") return EMPTY_ITEMS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === cachedRaw) return cachedParsed;
    cachedRaw = raw;
    if (!raw) {
      cachedParsed = EMPTY_ITEMS;
      return cachedParsed;
    }
    const parsed = JSON.parse(raw) as CartItem[];
    cachedParsed = Array.isArray(parsed)
      ? parsed.filter(
          (entry) =>
            entry &&
            entry.product &&
            typeof entry.product.id === "string" &&
            typeof entry.quantity === "number" &&
            entry.quantity > 0
        )
      : EMPTY_ITEMS;
    return cachedParsed;
  } catch {
    return EMPTY_ITEMS;
  }
}

function writeCartToStorage(nextItems: CartItem[]) {
  if (typeof window === "undefined") return;
  try {
    const serialized = JSON.stringify(nextItems);
    cachedRaw = serialized;
    cachedParsed = nextItems;
    window.localStorage.setItem(STORAGE_KEY, serialized);
    window.dispatchEvent(new Event(CART_EVENT));
  } catch {
    // Ignore storage quota errors
  }
}

function subscribeToCart(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  const handler = () => callback();
  window.addEventListener("storage", handler);
  window.addEventListener(CART_EVENT, handler);
  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener(CART_EVENT, handler);
  };
}

function subscribeHydration() {
  return () => {};
}

interface CartContextValue {
  items: CartItem[];
  hydrated: boolean;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  addItem: (product: Product, quantity?: number) => void;
  updateQuantity: (productId: string, quantity: number) => void;
  removeItem: (productId: string) => void;
  clearCart: () => void;
  itemCount: number;
  subtotalCents: number;
  shippingCents: number;
  totalCents: number;
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const items = useSyncExternalStore(
    subscribeToCart,
    readCartFromStorage,
    () => EMPTY_ITEMS
  );
  const hydrated = useSyncExternalStore(
    subscribeHydration,
    () => true,
    () => false
  );
  const [drawerOpen, setDrawerOpen] = useState(false);

  const addItem = useCallback((product: Product, quantity = 1) => {
    const current = readCartFromStorage();
    const existing = current.find((item) => item.product.id === product.id);
    const next = existing
      ? current.map((item) =>
          item.product.id === product.id
            ? { ...item, product, quantity: Math.min(20, item.quantity + quantity) }
            : item
        )
      : [
          ...current,
          { product, quantity: Math.min(20, Math.max(1, quantity)) },
        ];
    writeCartToStorage(next);
    setDrawerOpen(true);
  }, []);

  const updateQuantity = useCallback((productId: string, quantity: number) => {
    const current = readCartFromStorage();
    if (quantity <= 0) {
      writeCartToStorage(current.filter((item) => item.product.id !== productId));
      return;
    }
    const clamped = Math.min(20, quantity);
    writeCartToStorage(
      current.map((item) =>
        item.product.id === productId ? { ...item, quantity: clamped } : item
      )
    );
  }, []);

  const removeItem = useCallback((productId: string) => {
    const current = readCartFromStorage();
    writeCartToStorage(current.filter((item) => item.product.id !== productId));
  }, []);

  const clearCart = useCallback(() => {
    writeCartToStorage([]);
  }, []);

  const value = useMemo<CartContextValue>(() => {
    const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
    const subtotalCents = items.reduce(
      (sum, item) => sum + item.product.price_cents * item.quantity,
      0
    );
    const shippingCents =
      subtotalCents === 0 || subtotalCents >= FREE_SHIPPING_THRESHOLD_CENTS
        ? 0
        : STANDARD_SHIPPING_CENTS;
    const totalCents = subtotalCents + shippingCents;

    return {
      items,
      hydrated,
      drawerOpen,
      setDrawerOpen,
      addItem,
      updateQuantity,
      removeItem,
      clearCart,
      itemCount,
      subtotalCents,
      shippingCents,
      totalCents,
    };
  }, [
    items,
    hydrated,
    drawerOpen,
    addItem,
    updateQuantity,
    removeItem,
    clearCart,
  ]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error("useCart deve ser usado dentro de CartProvider.");
  }
  return ctx;
}
