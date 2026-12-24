import { type GenieMessage, runGenieTurn } from "@/lib/agent/genie";
import { getTokenFromRequest, requireUser } from "@/lib/auth";
import { ApiError, errorResponse } from "@/lib/errors";
import { readJsonObject, toPublicUser } from "@/lib/profile";

export const maxDuration = 60;

const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const rateLimitBuckets = new Map<string, number[]>();

function checkRateLimit(userId: string): void {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const recent = (rateLimitBuckets.get(userId) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= RATE_LIMIT_MAX) {
    rateLimitBuckets.set(userId, recent);
    throw new ApiError(
      429,
      "RATE_LIMITED",
      "Too many messages. Please wait a minute.",
      "Wait 60 seconds and send again.",
    );
  }
  recent.push(now);
  rateLimitBuckets.set(userId, recent);
}

function validateMessages(raw: unknown): GenieMessage[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 30) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "messages must be an array of 1 to 30 items.",
      "Send a non-empty conversation ending with a user message.",
    );
  }

  const messages: GenieMessage[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Each message must be an object with role and content.",
        "Fix the message format and try again.",
      );
    }
    const obj = item as Record<string, unknown>;
    if (obj.role !== "user" && obj.role !== "assistant") {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        'Message role must be "user" or "assistant".',
        "Fix the message role and try again.",
      );
    }
    if (typeof obj.content !== "string") {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Message content must be a string.",
        "Send a text message and try again.",
      );
    }
    const trimmed = obj.content.trim();
    if (trimmed.length < 1 || trimmed.length > 2000) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Each message content must be between 1 and 2000 characters.",
        "Shorten or fill in your message and try again.",
      );
    }
    messages.push({ role: obj.role, content: trimmed });
  }

  if (messages[messages.length - 1].role !== "user") {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "The last message must have role \"user\".",
      "Append a user message before calling /api/chat.",
    );
  }

  return messages;
}

function validatePendingConfirmation(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "pending_confirmation must be an object.",
    );
  }
  const id = (raw as Record<string, unknown>).confirmation_id;
  if (typeof id !== "string" || id.length < 1 || id.length > 200) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "pending_confirmation.confirmation_id must be a string (1..200 chars).",
    );
  }
  return id;
}

function validatePendingAcknowledgement(raw: unknown): number | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "pending_acknowledgement must be an object.",
    );
  }
  const total = (raw as Record<string, unknown>).total;
  if (typeof total !== "number" || !Number.isFinite(total) || total <= 0) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "pending_acknowledgement.total must be a positive finite number.",
    );
  }
  return total;
}

export async function POST(request: Request): Promise<Response> {
  let profile: {
    id: string;
    name: string | null;
    city: string;
    diet: string;
    allergens: string[];
    default_budget: number | null;
  };
  let token: string;
  let messages: GenieMessage[];
  let pendingConfirmationId: string | null;
  let pendingAcknowledgementTotal: number | null;

  try {
    const user = await requireUser(request);
    const maybeToken = await getTokenFromRequest(request);
    if (!maybeToken) {
      throw new ApiError(
        401,
        "UNAUTHORIZED",
        "Authentication required.",
        "Log in or supply an Authorization: Bearer <token> header.",
      );
    }
    token = maybeToken;

    const pub = toPublicUser(user);
    profile = {
      id: pub.id,
      name: pub.name,
      city: pub.city,
      diet: pub.diet,
      allergens: pub.allergens,
      default_budget: pub.default_budget,
    };

    const body = await readJsonObject(request);
    messages = validateMessages(body.messages);
    pendingConfirmationId = validatePendingConfirmation(
      body.pending_confirmation,
    );
    pendingAcknowledgementTotal = validatePendingAcknowledgement(
      body.pending_acknowledgement,
    );

    checkRateLimit(user.id);
  } catch (error) {
    return errorResponse(error);
  }

  const encoder = new TextEncoder();
  const baseUrl = new URL(request.url).origin;

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: unknown) => {
        controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };

      try {
        await runGenieTurn({
          user: profile,
          token,
          baseUrl,
          messages,
          pendingConfirmationId,
          pendingAcknowledgementTotal,
          onEvent: send,
        });
      } catch {
        send({
          type: "error",
          message: "Something went wrong. Please try again.",
        });
        send({ type: "done" });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
