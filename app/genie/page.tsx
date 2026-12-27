"use client";

import Link from "next/link";
import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";

interface UserProfile {
  id: string;
  email: string;
  name: string | null;
  city: string;
  diet: string;
  allergens: string[];
  default_budget: number | null;
}

interface CartItem {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

interface CartWarning {
  code: string;
  message: string;
}

interface CartSummary {
  restaurant: { id: string; name: string } | null;
  items: CartItem[];
  items_total: number;
  delivery_fee: number;
  total: number;
  eta_minutes: number | null;
  warnings: CartWarning[];
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

type DisplayItem =
  | { id: string; kind: "user"; text: string }
  | { id: string; kind: "assistant"; text: string }
  | {
    id: string;
    kind: "tool";
    tool: string;
    summary: string;
    pending: boolean;
    ok?: boolean;
  };

interface PendingConfirmation {
  confirmation_id: string;
  total: number;
}

interface PendingAcknowledgement {
  total: number;
}

interface LastOrder {
  order_id: string;
  status: string;
  total: number | null;
  eta_minutes: number | null;
  restaurant?: { id: string; name: string };
  items?: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
}

interface OrderHistoryItem {
  order_id: string;
  status: string;
  restaurant: { id: string; name: string };
  items: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
  total: number;
  eta_minutes: number;
  placed_at: string;
}

function formatShortDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const SUGGESTIONS = [
  "Something spicy and veg under ₹300",
  "Bhai kuch tasty khana hai, budget 400 ke andar",
  "Order something nice",
];

function formatProfileLine(p: UserProfile): string {
  const parts: string[] = [p.city, p.diet];
  if (p.allergens.length > 0) {
    parts.push(p.allergens.map((a) => `no ${a}`).join(", "));
  } else {
    parts.push("no allergies set");
  }
  if (p.default_budget !== null) {
    parts.push(`budget ₹${p.default_budget}`);
  }
  return parts.join(" · ");
}

export default function GeniePage() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [displayItems, setDisplayItems] = useState<DisplayItem[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [cartRefreshing, setCartRefreshing] = useState(false);
  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmation | null>(null);
  const [pendingAcknowledgement, setPendingAcknowledgement] =
    useState<PendingAcknowledgement | null>(null);
  const [lastOrder, setLastOrder] = useState<LastOrder | null>(null);
  const [orderStatus, setOrderStatus] = useState<string | null>(null);
  const [orderHistory, setOrderHistory] = useState<OrderHistoryItem[]>([]);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState<OrderHistoryItem | null>(
    null,
  );
  const [cancellingOrder, setCancellingOrder] = useState(false);

  const idCounter = useRef(1);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const [lastUserText, setLastUserText] = useState<string | null>(null);
  const nextId = () => `item-${idCounter.current++}`;

  const fetchCart = useCallback(async () => {
    try {
      const res = await fetch("/api/cart");
      if (!res.ok) return;
      const data = (await res.json().catch(() => ({}))) as {
        cart?: CartSummary;
      };
      if (data.cart) setCart(data.cart);
    } catch {
      // Ignore transient cart refresh errors.
    }
  }, []);

  const fetchOrders = useCallback(async () => {
    try {
      const res = await fetch("/api/orders");
      if (!res.ok) return;
      const data = (await res.json().catch(() => ({}))) as {
        orders?: OrderHistoryItem[];
      };
      if (Array.isArray(data.orders)) {
        setOrderHistory(data.orders);
      }
    } catch {
      // Ignore transient order history fetch errors.
    }
  }, []);

  const handleRefreshCart = useCallback(async () => {
    setCartRefreshing(true);
    try {
      await fetchCart();
    } finally {
      setCartRefreshing(false);
    }
  }, [fetchCart]);

  const loadSession = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me");
      if (res.status === 401) {
        setProfile(null);
        return;
      }
      if (!res.ok) {
        setProfile(null);
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        user?: UserProfile;
      };
      if (data.user) {
        setProfile(data.user);
        await Promise.all([fetchCart(), fetchOrders()]);
      }
    } finally {
      setAuthChecked(true);
    }
  }, [fetchCart, fetchOrders]);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [displayItems, busy]);

  useEffect(() => {
    if (!lastOrder) return;
    const orderId = lastOrder.order_id;
    let active = true;

    async function fetchOrderSnapshot() {
      try {
        const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}`);
        if (!res.ok || !active) return;
        const data = (await res.json().catch(() => ({}))) as {
          order?: {
            status?: string;
            total?: number;
            eta_minutes?: number;
            restaurant?: { id: string; name: string };
            items?: Array<{
              dish_id: string;
              name: string;
              quantity: number;
              unit_price: number;
              line_total: number;
            }>;
          };
        };
        const o = data.order;
        if (!o || !active) return;
        if (typeof o.status === "string") {
          setOrderStatus(o.status);
        }
        setLastOrder((prev) => {
          if (!prev || prev.order_id !== orderId) return prev;
          const nextStatus =
            typeof o.status === "string" ? o.status : prev.status;
          const nextTotal =
            typeof o.total === "number" ? o.total : prev.total;
          const nextEta =
            typeof o.eta_minutes === "number"
              ? o.eta_minutes
              : prev.eta_minutes;
          if (
            prev.restaurant &&
            prev.items &&
            prev.status === nextStatus &&
            prev.total === nextTotal &&
            prev.eta_minutes === nextEta
          ) {
            return prev;
          }
          return {
            ...prev,
            status: nextStatus,
            total: nextTotal,
            eta_minutes: nextEta,
            restaurant: o.restaurant ?? prev.restaurant,
            items: Array.isArray(o.items) ? o.items : prev.items,
          };
        });
        if (o.status === "DELIVERED" || o.status === "CANCELLED") {
          clearInterval(interval);
        }
      } catch {
        // Ignore transient poll errors.
      }
    }

    const currentStatus = orderStatus ?? lastOrder.status;
    if (!lastOrder.restaurant || !lastOrder.items) {
      fetchOrderSnapshot();
    }
    if (currentStatus === "DELIVERED" || currentStatus === "CANCELLED") {
      return () => {
        active = false;
      };
    }

    let polls = 0;
    const maxPolls = 72;
    const interval = setInterval(() => {
      polls += 1;
      if (polls > maxPolls) {
        clearInterval(interval);
        return;
      }
      fetchOrderSnapshot();
    }, 5000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [lastOrder, orderStatus]);

  useEffect(() => {
    if (!selectedOrder) return;
    if (
      selectedOrder.status === "DELIVERED" ||
      selectedOrder.status === "CANCELLED"
    ) {
      return;
    }

    const orderId = selectedOrder.order_id;
    let active = true;

    async function pollSelectedOrder() {
      try {
        const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}`);
        if (!res.ok || !active) return;
        const data = (await res.json().catch(() => ({}))) as {
          order?: { status?: string };
        };
        const nextStatus = data.order?.status;
        if (typeof nextStatus !== "string" || !active) return;
        setSelectedOrder((prev) => {
          if (!prev || prev.order_id !== orderId || prev.status === nextStatus) {
            return prev;
          }
          return { ...prev, status: nextStatus };
        });
        if (nextStatus === "DELIVERED" || nextStatus === "CANCELLED") {
          clearInterval(interval);
        }
      } catch {
        // Ignore transient poll errors.
      }
    }

    const interval = setInterval(pollSelectedOrder, 5000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [selectedOrder]);

  async function handleCancelSelectedOrder(orderId: string) {
    setCancellingOrder(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/orders/${encodeURIComponent(orderId)}/cancel`,
        { method: "POST" },
      );
      const data = (await res.json().catch(() => ({}))) as {
        order?: { status?: string };
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(data?.error?.message ?? "Could not cancel order.");
        return;
      }
      const nextStatus = data.order?.status;
      if (typeof nextStatus === "string") {
        setSelectedOrder((prev) =>
          prev && prev.order_id === orderId
            ? { ...prev, status: nextStatus }
            : prev,
        );
      }
      fetchOrders();
    } catch {
      setError("Network error while cancelling order.");
    } finally {
      setCancellingOrder(false);
    }
  }

  async function handleDemoGuest() {
    setDemoLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        setError("Could not start demo session. Please try again.");
        return;
      }
      await loadSession();
    } catch {
      setError("Network error while starting demo session.");
    } finally {
      setDemoLoading(false);
    }
  }

  async function sendTurn(text: string, isRetry: boolean) {
    const trimmed = text.trim();
    if (!trimmed || busy || !profile) return;

    setError(null);
    setBusy(true);
    setLastUserText(trimmed);

    const historyToSend: ChatMessage[] = (() => {
      const base = isRetry
        ? [...messages]
        : [...messages, { role: "user" as const, content: trimmed }];
      if (isRetry) {
        while (base.length > 0 && base[base.length - 1].role === "assistant") {
          base.pop();
        }
      }
      const recent = base.slice(-24);
      while (recent.length > 0 && recent[0].role === "assistant") {
        recent.shift();
      }
      return recent;
    })();

    if (!isRetry) {
      setMessages(historyToSend);
      setDisplayItems((prev) => [
        ...prev,
        { id: nextId(), kind: "user", text: trimmed },
      ]);
      setInput("");
    }

    const assistantId = nextId();
    setDisplayItems((prev) => [
      ...prev,
      { id: assistantId, kind: "assistant", text: "" },
    ]);

    const confirmationToSend = pendingConfirmation;
    const acknowledgementToSend = pendingAcknowledgement;
    setPendingConfirmation(null);
    setPendingAcknowledgement(null);

    let assistantText = "";
    let sawError = false;
    let finished = false;

    const finalize = () => {
      if (finished) return;
      finished = true;
      setBusy(false);

      if (assistantText.trim().length > 0 && !sawError) {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: assistantText },
        ]);
      } else if (!sawError) {
        setError("Genie did not reply. Please try again.");
      }

      fetchCart();
    };

    try {
      const body: Record<string, unknown> = { messages: historyToSend };
      if (confirmationToSend) {
        body.pending_confirmation = {
          confirmation_id: confirmationToSend.confirmation_id,
        };
      }
      if (acknowledgementToSend) {
        body.pending_acknowledgement = {
          total: acknowledgementToSend.total,
        };
      }

      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!res.ok || !res.body) {
        const errData = (await res.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        sawError = true;
        setError(
          errData?.error?.message ?? "Could not reach Genie. Please try again.",
        );
        setDisplayItems((prev) => prev.filter((item) => item.id !== assistantId));
        setBusy(false);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      const handleEvent = (ev: Record<string, unknown>) => {
        switch (ev.type) {
          case "text-delta": {
            if (typeof ev.text === "string" && ev.text) {
              assistantText += ev.text;
              const delta = ev.text;
              setDisplayItems((prev) =>
                prev.map((item) =>
                  item.id === assistantId && item.kind === "assistant"
                    ? { ...item, text: item.text + delta }
                    : item,
                ),
              );
            }
            break;
          }
          case "tool-call": {
            const tool = typeof ev.tool === "string" ? ev.tool : "tool";
            const summary =
              typeof ev.summary === "string" ? ev.summary : `Using ${tool}…`;
            setDisplayItems((prev) => [
              ...prev,
              { id: nextId(), kind: "tool", tool, summary, pending: true },
            ]);
            break;
          }
          case "tool-result": {
            const tool = typeof ev.tool === "string" ? ev.tool : "tool";
            const summary = typeof ev.summary === "string" ? ev.summary : "Done";
            const ok = Boolean(ev.ok);
            setDisplayItems((prev) => {
              const idx = [...prev]
                .map((item, i) => ({ item, i }))
                .reverse()
                .find(
                  ({ item }) =>
                    item.kind === "tool" && item.tool === tool && item.pending,
                )?.i;
              if (idx !== undefined) {
                return prev.map((item, i) =>
                  i === idx && item.kind === "tool"
                    ? { ...item, summary, pending: false, ok }
                    : item,
                );
              }
              return [
                ...prev,
                { id: nextId(), kind: "tool", tool, summary, pending: false, ok },
              ];
            });
            if (tool === "cancel_order" && ok) {
              fetchOrders();
            }
            break;
          }
          case "confirmation": {
            if (
              typeof ev.confirmation_id === "string" &&
              typeof ev.total === "number"
            ) {
              setPendingConfirmation({
                confirmation_id: ev.confirmation_id,
                total: ev.total,
              });
            }
            break;
          }
          case "ack-required": {
            if (typeof ev.total === "number") {
              setPendingAcknowledgement({ total: ev.total });
            }
            break;
          }
          case "cart-changed": {
            fetchCart();
            break;
          }
          case "order-placed": {
            if (typeof ev.order_id === "string") {
              const status =
                typeof ev.status === "string" ? ev.status : "PLACED";
              setLastOrder({
                order_id: ev.order_id,
                status,
                total: typeof ev.total === "number" ? ev.total : null,
                eta_minutes:
                  typeof ev.eta_minutes === "number" ? ev.eta_minutes : null,
              });
              setOrderStatus(status);
              setPendingConfirmation(null);
              setPendingAcknowledgement(null);
              fetchOrders();
            }
            break;
          }
          case "error": {
            sawError = true;
            setError(
              typeof ev.message === "string"
                ? ev.message
                : "Something went wrong. Please try again.",
            );
            break;
          }
          case "done": {
            finalize();
            break;
          }
          default:
            break;
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          const trimmedLine = line.trim();
          if (!trimmedLine) continue;
          try {
            const parsed = JSON.parse(trimmedLine);
            if (parsed && typeof parsed === "object") {
              handleEvent(parsed as Record<string, unknown>);
            }
          } catch {
            // Ignore malformed NDJSON lines.
          }
        }
      }

      if (buffer.trim()) {
        try {
          const parsed = JSON.parse(buffer.trim());
          if (parsed && typeof parsed === "object") {
            handleEvent(parsed as Record<string, unknown>);
          }
        } catch {
          // Ignore trailing partial line.
        }
      }

      finalize();
    } catch {
      sawError = true;
      setError("Could not reach Genie. Please try again.");
      setBusy(false);
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendTurn(input, false);
    }
  }

  const hasAssistantTextInCurrentTurn =
    displayItems.length > 0 &&
    displayItems.some(
      (item, idx) =>
        idx === displayItems.length - 1 &&
        item.kind === "assistant" &&
        item.text.length > 0,
    );

  return (
    <div className="flex min-h-screen flex-col bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-50">
      <header className="border-b border-zinc-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight">Twiggy Genie</h1>
            {profile && (
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                {formatProfileLine(profile)}
              </p>
            )}
          </div>
          <nav className="flex items-center gap-4 text-sm">
            <Link href="/" className="underline">
              Home
            </Link>
            {profile ? (
              <Link href="/profile" className="underline">
                Profile
              </Link>
            ) : (
              <>
                <Link href="/login" className="underline">
                  Login
                </Link>
                <Link href="/signup" className="underline">
                  Sign up
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      {authChecked && !profile && (
        <section className="mx-auto mt-6 w-full max-w-xl rounded-lg border border-zinc-200 bg-white p-6 text-center dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="text-lg font-semibold">Start ordering with Genie</h2>
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
            Continue as a demo guest (Delhi · veg · no peanut · budget ₹500) or
            sign in with your account.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleDemoGuest}
              disabled={demoLoading}
              className="rounded bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
            >
              {demoLoading ? "Starting…" : "Continue as demo guest"}
            </button>
            <Link
              href="/login"
              className="rounded border border-zinc-300 px-4 py-2 text-sm font-medium dark:border-zinc-700"
            >
              Login
            </Link>
            <Link
              href="/signup"
              className="rounded border border-zinc-300 px-4 py-2 text-sm font-medium dark:border-zinc-700"
            >
              Sign up
            </Link>
          </div>
        </section>
      )}

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 p-4 md:flex-row">
        <section className="flex min-h-[60vh] flex-1 flex-col rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {displayItems.length === 0 && (
              <p className="text-sm text-zinc-500 dark:text-zinc-400">
                Tell Genie what you feel like eating.
              </p>
            )}

            {displayItems.map((item) => {
              if (item.kind === "user") {
                return (
                  <div key={item.id} className="flex justify-end">
                    <div className="max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-zinc-900 px-4 py-2 text-sm text-white dark:bg-zinc-100 dark:text-zinc-900">
                      {item.text}
                    </div>
                  </div>
                );
              }
              if (item.kind === "tool") {
                return (
                  <div key={item.id} className="flex justify-start">
                    <span className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-xs text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                      {item.pending ? (
                        <span className="h-2 w-2 animate-pulse rounded-full bg-amber-500" />
                      ) : item.ok ? (
                        <span className="text-green-600 dark:text-green-400">
                          ✓
                        </span>
                      ) : (
                        <span className="text-red-600 dark:text-red-400">✗</span>
                      )}
                      <span>{item.summary}</span>
                    </span>
                  </div>
                );
              }
              if (!item.text) return null;
              return (
                <div key={item.id} className="flex justify-start">
                  <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-bl-sm bg-zinc-100 px-4 py-2 text-sm text-zinc-900 dark:bg-zinc-800 dark:text-zinc-50">
                    {item.text}
                  </div>
                </div>
              );
            })}

            {busy && !hasAssistantTextInCurrentTurn && (
              <div className="flex justify-start">
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Genie is thinking…
                </p>
              </div>
            )}

            <div ref={bottomRef} />
          </div>

          {error && (
            <div className="mx-4 mb-2 flex items-start justify-between gap-3 rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
              <span>{error}</span>
              <div className="flex shrink-0 items-center gap-2">
                {lastUserText && (
                  <button
                    type="button"
                    onClick={() => sendTurn(lastUserText, true)}
                    disabled={busy}
                    className="rounded border border-red-400 px-2 py-1 text-xs font-medium disabled:opacity-50"
                  >
                    Retry
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Dismiss error"
                  onClick={() => setError(null)}
                  className="cursor-pointer rounded px-1.5 py-0.5 text-sm leading-none hover:bg-red-100 dark:hover:bg-red-900/60"
                >
                  ×
                </button>
              </div>
            </div>
          )}

          <div className="border-t border-zinc-200 p-3 dark:border-zinc-800">
            <div className="mb-2 flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={busy || !profile}
                  onClick={() => sendTurn(s, false)}
                  className="rounded-full border border-zinc-300 px-3 py-1 text-xs text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  {s}
                </button>
              ))}
            </div>

            <div className="flex gap-2">
              <textarea
                rows={2}
                value={input}
                disabled={busy || !profile}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={
                  profile
                    ? "Ask Genie to find or order food…"
                    : "Start as demo guest or log in first"
                }
                className="flex-1 resize-none rounded border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
              />
              <button
                type="button"
                disabled={busy || !profile || !input.trim()}
                onClick={() => sendTurn(input, false)}
                className="self-end rounded bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
              >
                Send
              </button>
            </div>
          </div>
        </section>

        <aside className="flex w-full flex-col gap-4 md:w-80">
          <div className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Cart</h2>
              <button
                type="button"
                onClick={handleRefreshCart}
                disabled={!profile || cartRefreshing}
                className="cursor-pointer rounded border border-zinc-300 px-2 py-1 text-xs font-medium hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
              >
                {cartRefreshing ? "Refreshing..." : "Refresh"}
              </button>
            </div>

            {!cart || cart.items.length === 0 ? (
              <p className="mt-3 text-sm text-zinc-500 dark:text-zinc-400">
                Your cart is empty
              </p>
            ) : (
              <div className="mt-3 space-y-2 text-sm">
                {cart.restaurant && (
                  <p className="font-medium">{cart.restaurant.name}</p>
                )}
                <ul className="space-y-1 border-b border-zinc-200 pb-2 dark:border-zinc-800">
                  {cart.items.map((item) => (
                    <li
                      key={item.dish_id}
                      className="flex items-center justify-between gap-2"
                    >
                      <span>
                        {item.quantity} × {item.name}
                      </span>
                      <span>₹{item.line_total}</span>
                    </li>
                  ))}
                </ul>
                <div className="flex justify-between text-xs text-zinc-600 dark:text-zinc-400">
                  <span>Items total</span>
                  <span>₹{cart.items_total}</span>
                </div>
                <div className="flex justify-between text-xs text-zinc-600 dark:text-zinc-400">
                  <span>Delivery fee</span>
                  <span>₹{cart.delivery_fee}</span>
                </div>
                <div className="flex justify-between font-semibold">
                  <span>Total</span>
                  <span>₹{cart.total}</span>
                </div>
                {cart.eta_minutes !== null && (
                  <p className="text-xs text-zinc-600 dark:text-zinc-400">
                    ETA: {cart.eta_minutes} min
                  </p>
                )}
                {cart.warnings.length > 0 && (
                  <ul className="space-y-1 pt-1">
                    {cart.warnings.map((w) => (
                      <li
                        key={w.code}
                        className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                      >
                        {w.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          {lastOrder && (
            <div className="rounded-lg border border-zinc-200 bg-white p-4 text-sm dark:border-zinc-800 dark:bg-zinc-900">
              <h2 className="font-semibold">Latest Order</h2>
              <p className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">
                ID: {lastOrder.order_id.slice(0, 12)}
              </p>
              {lastOrder.restaurant && (
                <p className="mt-1 font-medium">{lastOrder.restaurant.name}</p>
              )}
              {lastOrder.items && lastOrder.items.length > 0 && (
                <ul className="mt-2 space-y-1 border-b border-zinc-200 pb-2 text-xs dark:border-zinc-800">
                  {lastOrder.items.map((item) => (
                    <li key={item.dish_id}>
                      {item.name} × {item.quantity}
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 font-medium">
                Status: {orderStatus ?? lastOrder.status}
              </p>
              {lastOrder.total !== null && (
                <p className="mt-1 text-xs">Total: ₹{lastOrder.total}</p>
              )}
              {lastOrder.eta_minutes !== null && (
                <p className="mt-1 text-xs">
                  ETA: {lastOrder.eta_minutes} min
                </p>
              )}
            </div>
          )}

          <div className="rounded-lg border border-zinc-200 bg-white p-4 text-sm dark:border-zinc-800 dark:bg-zinc-900">
            <button
              type="button"
              onClick={() => setHistoryOpen((open) => !open)}
              aria-expanded={historyOpen}
              className="flex w-full cursor-pointer items-center justify-between text-left font-semibold"
            >
              <span>Previous Orders ({orderHistory.length})</span>
              <span className="text-xs text-zinc-500 dark:text-zinc-400">
                {historyOpen ? "−" : "+"}
              </span>
            </button>
            {historyOpen &&
              (orderHistory.length === 0 ? (
                <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
                  No previous orders yet.
                </p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {orderHistory.map((order) => (
                    <li
                      key={order.order_id}
                      onClick={() => setSelectedOrder(order)}
                      className="cursor-pointer rounded border-b border-zinc-200 px-1 pb-2 pt-1 last:border-b-0 last:pb-1 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-800/60"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium">
                          {order.restaurant.name}
                        </span>
                        <span className="text-xs font-medium">{order.status}</span>
                      </div>
                      <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                        {order.items
                          .map((i) => `${i.name} × ${i.quantity}`)
                          .join(", ")}
                      </p>
                      <div className="mt-1 flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
                        <span>₹{order.total}</span>
                        <span>{formatShortDateTime(order.placed_at)}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              ))}
          </div>
        </aside>
      </main>

      {selectedOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setSelectedOrder(null)}
        >
          <div
            className="w-full max-w-md rounded-lg border border-zinc-200 bg-white p-5 text-sm shadow-lg dark:border-zinc-800 dark:bg-zinc-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold">
                  {selectedOrder.restaurant.name}
                </h2>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  Order ID: {selectedOrder.order_id}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close order details"
                onClick={() => setSelectedOrder(null)}
                className="cursor-pointer rounded border border-zinc-300 px-2 py-0.5 text-xs font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
              >
                X
              </button>
            </div>

            <div className="mt-3 flex items-center justify-between text-xs">
              <span className="font-medium">
                Status: {selectedOrder.status}
              </span>
              <span className="text-zinc-500 dark:text-zinc-400">
                {formatShortDateTime(selectedOrder.placed_at)}
              </span>
            </div>

            <ul className="mt-3 space-y-1 border-y border-zinc-200 py-3 text-xs dark:border-zinc-800">
              {selectedOrder.items.map((item) => (
                <li
                  key={item.dish_id}
                  className="flex items-center justify-between gap-2"
                >
                  <span>
                    {item.name} × {item.quantity}
                  </span>
                  <span>₹{item.line_total}</span>
                </li>
              ))}
            </ul>

            <div className="mt-3 space-y-1 text-xs">
              <div className="flex justify-between text-sm font-semibold">
                <span>Total</span>
                <span>₹{selectedOrder.total}</span>
              </div>
              <p className="text-zinc-600 dark:text-zinc-400">
                ETA: {selectedOrder.eta_minutes} min
              </p>
            </div>

            {(selectedOrder.status === "PLACED" ||
              selectedOrder.status === "ACCEPTED") && (
              <button
                type="button"
                disabled={cancellingOrder}
                onClick={() => handleCancelSelectedOrder(selectedOrder.order_id)}
                className="mt-4 w-full cursor-pointer rounded border border-red-300 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-red-900 dark:bg-red-950 dark:text-red-300 dark:hover:bg-red-900/60"
              >
                {cancellingOrder ? "Cancelling..." : "Cancel order"}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
