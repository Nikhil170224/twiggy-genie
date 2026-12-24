// Server-only module: never import from client code.
import { createGoogle } from "@ai-sdk/google";
import { createMCPClient } from "@ai-sdk/mcp";
import { isStepCount, streamText, type ToolSet } from "ai";
import { buildGenieInstructions } from "./prompt";
import { db } from "@/lib/db";

export type GenieMessage = { role: "user" | "assistant"; content: string };

export type GenieEvent =
  | { type: "text-delta"; text: string }
  | { type: "tool-call"; tool: string; summary: string }
  | { type: "tool-result"; tool: string; summary: string; ok: boolean }
  | {
      type: "confirmation";
      confirmation_id: string;
      total: number;
      expires_at: string | null;
    }
  | { type: "ack-required"; total: number; warning_codes: string[] }
  | { type: "cart-changed" }
  | {
      type: "order-placed";
      order_id: string;
      status: string;
      total: number | null;
      eta_minutes: number | null;
    }
  | { type: "error"; message: string }
  | { type: "done" };

const CART_MUTATING_TOOLS = new Set([
  "add_to_cart",
  "update_cart_item",
  "remove_from_cart",
  "clear_cart",
  "preview_order",
  "place_order",
  "cancel_order",
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractPayload(output: unknown): Record<string, unknown> {
  if (!isPlainObject(output)) return {};

  if (isPlainObject(output.structuredContent)) {
    return output.structuredContent;
  }

  if (Array.isArray(output.content)) {
    const textItem = output.content.find(
      (item) =>
        isPlainObject(item) &&
        item.type === "text" &&
        typeof item.text === "string",
    ) as { text?: string } | undefined;

    if (textItem?.text) {
      try {
        const parsed = JSON.parse(textItem.text);
        if (isPlainObject(parsed)) return parsed;
      } catch {
        return {};
      }
    }
  }

  return output;
}

function callSummary(tool: string): string {
  switch (tool) {
    case "whoami":
      return "Checking your profile…";
    case "search_restaurants":
      return "Searching restaurants…";
    case "get_menu":
      return "Reading the menu…";
    case "add_to_cart":
      return "Adding to your cart…";
    case "update_cart_item":
      return "Updating your cart…";
    case "remove_from_cart":
      return "Removing from your cart…";
    case "clear_cart":
      return "Clearing your cart…";
    case "view_cart":
      return "Checking your cart…";
    case "preview_order":
      return "Preparing your bill…";
    case "place_order":
      return "Placing your order…";
    case "track_order":
      return "Tracking your order…";
    case "cancel_order":
      return "Cancelling your order…";
    default:
      return `Using ${tool}…`;
  }
}

function resultSummary(
  tool: string,
  payload: Record<string, unknown>,
  ok: boolean,
): string {
  if (!ok) {
    const errObj = isPlainObject(payload.error) ? payload.error : null;
    const msg =
      errObj && typeof errObj.message === "string"
        ? errObj.message.trim()
        : "";
    if (msg && msg.length <= 160) {
      return msg;
    }
    return "That step was blocked by a safety rule";
  }

  switch (tool) {
    case "search_restaurants": {
      const count =
        typeof payload.count === "number"
          ? payload.count
          : Array.isArray(payload.restaurants)
            ? payload.restaurants.length
            : 0;
      return `Found ${count} restaurants`;
    }
    case "get_menu": {
      const count =
        typeof payload.count === "number"
          ? payload.count
          : Array.isArray(payload.dishes)
            ? payload.dishes.length
            : 0;
      return `Menu loaded — ${count} dishes, unsafe ones marked`;
    }
    case "add_to_cart":
    case "update_cart_item":
    case "remove_from_cart":
    case "view_cart":
      return `Cart total ₹${payload.total ?? 0}`;
    case "clear_cart":
      return "Cart cleared";
    case "preview_order":
      if (typeof payload.confirmation_id === "string") {
        return `Bill ready — total ₹${payload.total ?? 0}`;
      }
      if (payload.requires_acknowledgement === true) {
        return `Bill ₹${payload.total ?? 0} needs your approval`;
      }
      return "Bill ready";
    case "place_order":
      return `Order placed — ₹${payload.total ?? 0}`;
    case "track_order":
      return `Order status: ${String(payload.status ?? "unknown")}`;
    case "cancel_order":
      return `Order ${String(payload.status ?? "updated")}`;
    case "whoami":
      return "Profile loaded";
    default:
      return "Done";
  }
}

function safeErrorMessage(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  const lower = raw.toLowerCase();
  if (
    lower.includes("429") ||
    lower.includes("resource_exhausted") ||
    lower.includes("quota")
  ) {
    return "Genie is getting too many requests right now. Please wait a minute and try again.";
  }
  return "Something went wrong while talking to Genie. Please try again.";
}

export async function runGenieTurn(input: {
  user: {
    id: string;
    city: string;
    diet: string;
    allergens: string[];
    default_budget: number | null;
    name: string | null;
  };
  token: string;
  baseUrl: string;
  messages: GenieMessage[];
  pendingConfirmationId: string | null;
  pendingAcknowledgementTotal: number | null;
  onEvent: (event: GenieEvent) => void;
}): Promise<{ text: string; toolCalls: string[] }> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    input.onEvent({
      type: "error",
      message: "Genie is not configured yet. Please try again later.",
    });
    input.onEvent({ type: "done" });
    return { text: "", toolCalls: [] };
  }

  let accumulatedText = "";
  const toolCalls: string[] = [];
  let client: Awaited<ReturnType<typeof createMCPClient>> | null = null;

  try {
    let pendingConfirmation: { confirmation_id: string; total: number } | null =
      null;
    if (input.pendingConfirmationId) {
      const row = await db.orderConfirmation.findFirst({
        where: {
          id: input.pendingConfirmationId,
          userId: input.user.id,
          usedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: { id: true, total: true },
      });
      if (row) {
        pendingConfirmation = { confirmation_id: row.id, total: row.total };
      }
    }

    const pendingAcknowledgement =
      pendingConfirmation === null &&
      typeof input.pendingAcknowledgementTotal === "number" &&
      Number.isFinite(input.pendingAcknowledgementTotal) &&
      input.pendingAcknowledgementTotal > 0
        ? { total: input.pendingAcknowledgementTotal }
        : null;

    const cleanBase = input.baseUrl.replace(/\/+$/, "");
    client = await createMCPClient({
      transport: {
        type: "http",
        url: `${cleanBase}/mcp`,
        headers: {
          Authorization: `Bearer ${input.token}`,
        },
      },
    });
    const tools = await client.tools();

    const google = createGoogle({ apiKey });
    const modelId = process.env.LLM_MODEL || "gemini-3.5-flash-lite";

    const result = streamText({
      model: google(modelId),
      instructions: buildGenieInstructions({
        profile: input.user,
        pendingConfirmation,
        pendingAcknowledgement,
      }),
      messages: input.messages,
      tools: tools as unknown as ToolSet,
      stopWhen: isStepCount(10),
      onError: () => {},
    });

    for await (const part of result.stream) {
      const p = part as unknown as Record<string, unknown>;
      const type = p.type;

      switch (type) {
        case "text-delta": {
          const text =
            typeof p.text === "string"
              ? p.text
              : typeof p.textDelta === "string"
                ? p.textDelta
                : "";
          if (text) {
            accumulatedText += text;
            input.onEvent({ type: "text-delta", text });
          }
          break;
        }
        case "tool-call": {
          const tool = String(p.toolName ?? "tool");
          toolCalls.push(tool);
          input.onEvent({ type: "tool-call", tool, summary: callSummary(tool) });
          break;
        }
        case "tool-result": {
          const tool = String(p.toolName ?? "tool");
          const payload = extractPayload(p.output ?? p.result);
          const ok = !(payload.error && typeof payload.error === "object");

          input.onEvent({
            type: "tool-result",
            tool,
            ok,
            summary: resultSummary(tool, payload, ok),
          });

          if (ok) {
            if (
              tool === "preview_order" &&
              typeof payload.confirmation_id === "string" &&
              typeof payload.total === "number"
            ) {
              input.onEvent({
                type: "confirmation",
                confirmation_id: payload.confirmation_id,
                total: payload.total,
                expires_at:
                  typeof payload.expires_at === "string"
                    ? payload.expires_at
                    : null,
              });
            }

            if (
              tool === "preview_order" &&
              payload.requires_acknowledgement === true &&
              typeof payload.total === "number"
            ) {
              const warningCodes = Array.isArray(payload.warnings)
                ? payload.warnings
                    .map((w) =>
                      isPlainObject(w) && typeof w.code === "string"
                        ? w.code
                        : null,
                    )
                    .filter((c): c is string => c !== null)
                : [];
              input.onEvent({
                type: "ack-required",
                total: payload.total,
                warning_codes: warningCodes,
              });
            }

            if (
              tool === "place_order" &&
              typeof payload.order_id === "string"
            ) {
              input.onEvent({
                type: "order-placed",
                order_id: payload.order_id,
                status:
                  typeof payload.status === "string"
                    ? payload.status
                    : "PLACED",
                total:
                  typeof payload.total === "number" ? payload.total : null,
                eta_minutes:
                  typeof payload.eta_minutes === "number"
                    ? payload.eta_minutes
                    : null,
              });
            }

            if (CART_MUTATING_TOOLS.has(tool)) {
              input.onEvent({ type: "cart-changed" });
            }
          }
          break;
        }
        case "tool-error": {
          input.onEvent({
            type: "tool-result",
            tool: String(p.toolName ?? "tool"),
            ok: false,
            summary: "That step failed — Genie will try another way",
          });
          break;
        }
        case "error": {
          input.onEvent({
            type: "error",
            message: safeErrorMessage(p.error),
          });
          break;
        }
        default:
          break;
      }
    }
  } catch (error) {
    input.onEvent({
      type: "error",
      message: safeErrorMessage(error),
    });
  } finally {
    if (client) {
      await client.close().catch(() => {});
    }
    input.onEvent({ type: "done" });
  }

  return { text: accumulatedText, toolCalls };
}
