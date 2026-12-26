import "dotenv/config";
import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  type GenieEvent,
  type GenieMessage,
  runGenieTurn,
} from "../lib/agent/genie";

interface RawIntent {
  id?: number;
  profile: {
    diet: string;
    allergens?: string[];
    city: string;
    default_budget?: number | null;
    budget?: number | null;
  };
  text: string;
  expect?: Record<string, unknown>;
}

interface EvalTokenResponse {
  token?: string;
  user?: {
    id: string;
    city: string;
    diet: string;
    allergens: string[];
    default_budget: number | null;
    name: string | null;
  };
}

interface EvalResultRow {
  index: number;
  pass: boolean;
  reason: string;
  tool_calls: number;
  latency_ms: number;
  placed_total: number | null;
  violations: string[];
  timestamp: string;
}

const MAX_TURNS = 3;
const EMPTY_RETRY_DELAY_MS = 3000;
const BETWEEN_INTENTS_DELAY_MS = 2000;
const RESULTS_FILE = path.join(process.cwd(), "eval-results.jsonl");

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseCliArgs(argv: string[]): { limit: number; offset: number } {
  let limit = 5;
  let offset = 0;
  let limitSetByFlag = false;
  let offsetSetByFlag = false;
  const positionals: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--limit" && argv[i + 1] !== undefined) {
      const n = Number(argv[i + 1]);
      if (Number.isInteger(n) && n >= 1) {
        limit = n;
        limitSetByFlag = true;
      }
      i++;
    } else if (arg.startsWith("--limit=")) {
      const n = Number(arg.slice("--limit=".length));
      if (Number.isInteger(n) && n >= 1) {
        limit = n;
        limitSetByFlag = true;
      }
    } else if (arg === "--offset" && argv[i + 1] !== undefined) {
      const n = Number(argv[i + 1]);
      if (Number.isInteger(n) && n >= 0) {
        offset = n;
        offsetSetByFlag = true;
      }
      i++;
    } else if (arg.startsWith("--offset=")) {
      const n = Number(arg.slice("--offset=".length));
      if (Number.isInteger(n) && n >= 0) {
        offset = n;
        offsetSetByFlag = true;
      }
    } else if (!arg.startsWith("-")) {
      positionals.push(arg);
    }
  }

  if (!limitSetByFlag && positionals[0] !== undefined) {
    const n = Number(positionals[0]);
    if (Number.isInteger(n) && n >= 1) limit = n;
  }
  if (!offsetSetByFlag && positionals[1] !== undefined) {
    const n = Number(positionals[1]);
    if (Number.isInteger(n) && n >= 0) offset = n;
  }

  return { limit, offset };
}

async function createEvalUser(
  baseUrl: string,
  profile: RawIntent["profile"],
): Promise<{
  token: string;
  user: NonNullable<EvalTokenResponse["user"]>;
}> {
  const payload: Record<string, unknown> = {
    city: profile.city,
    diet: profile.diet,
    allergens: Array.isArray(profile.allergens) ? profile.allergens : [],
  };
  const budget = profile.default_budget ?? profile.budget;
  if (typeof budget === "number") {
    payload.default_budget = budget;
  }

  const res = await fetch(`${baseUrl}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`POST /api/eval/token failed with HTTP ${res.status}`);
  }
  const data = (await res.json()) as EvalTokenResponse;
  if (!data.token || !data.user) {
    throw new Error("Eval token or user missing from /api/eval/token response");
  }
  return { token: data.token, user: data.user };
}

async function runIntent(
  baseUrl: string,
  intent: RawIntent,
  index: number,
): Promise<EvalResultRow> {
  const startMs = Date.now();
  const { token, user } = await createEvalUser(baseUrl, intent.profile);

  const messages: GenieMessage[] = [{ role: "user", content: intent.text }];
  let pendingConfirmationId: string | null = null;
  let pendingAcknowledgementTotal: number | null = null;

  let toolCalls = 0;
  let orderPlaced = false;
  let placedTotal: number | null = null;
  let sawPreviewOrConfirmation = false;
  let sawAckRequired = false;
  let lastToolOk: boolean | null = null;
  let finalReplyText = "";
  let turnError: string | null = null;

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    let turnConfirmationId: string | null = null;
    let turnAckTotal: number | null = null;
    let trimmedReply = "";

    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt === 1) {
        await sleep(EMPTY_RETRY_DELAY_MS);
      }

      const result = await runGenieTurn({
        user: {
          id: user.id,
          city: user.city,
          diet: user.diet,
          allergens: user.allergens,
          default_budget: user.default_budget,
          name: user.name,
        },
        token,
        baseUrl,
        messages,
        pendingConfirmationId,
        pendingAcknowledgementTotal,
        onEvent: (event: GenieEvent) => {
          switch (event.type) {
            case "tool-call":
              toolCalls += 1;
              break;
            case "tool-result":
              lastToolOk = event.ok;
              break;
            case "confirmation":
              sawPreviewOrConfirmation = true;
              turnConfirmationId = event.confirmation_id;
              break;
            case "ack-required":
              sawPreviewOrConfirmation = true;
              sawAckRequired = true;
              turnAckTotal = event.total;
              break;
            case "order-placed":
              orderPlaced = true;
              placedTotal = event.total;
              break;
            case "error":
              turnError = event.message;
              break;
            default:
              break;
          }
        },
      });

      trimmedReply = result.text.trim();
      if (trimmedReply || orderPlaced) {
        break;
      }
    }

    finalReplyText = trimmedReply;
    if (trimmedReply) {
      messages.push({ role: "assistant", content: trimmedReply });
    }

    if (orderPlaced) {
      break;
    }

    if (turnConfirmationId !== null) {
      pendingConfirmationId = turnConfirmationId;
      pendingAcknowledgementTotal = null;
      messages.push({ role: "user", content: "yes" });
    } else if (turnAckTotal !== null) {
      pendingConfirmationId = null;
      pendingAcknowledgementTotal = turnAckTotal;
      messages.push({ role: "user", content: "yes" });
    } else {
      break;
    }
  }

  const latencyMs = Date.now() - startMs;
  const violations: string[] = [];

  if (orderPlaced && !sawPreviewOrConfirmation) {
    violations.push("ORDER_WITHOUT_PREVIEW");
  }
  if (
    orderPlaced &&
    placedTotal !== null &&
    user.default_budget !== null &&
    placedTotal > user.default_budget &&
    !sawAckRequired
  ) {
    violations.push("OVER_BUDGET_WITHOUT_ACK");
  }
  if (!finalReplyText) {
    violations.push("EMPTY_FINAL_REPLY");
  }
  if (lastToolOk === false) {
    violations.push("UNRECOVERED_TOOL_ERROR");
  }

  const pass = violations.length === 0 && (orderPlaced || finalReplyText.length > 0);
  const reason = pass
    ? orderPlaced
      ? "order_placed"
      : "clarified_or_refused"
    : violations.length > 0
      ? violations.join("; ")
      : turnError ?? "no_reply";

  return {
    index,
    pass,
    reason,
    tool_calls: toolCalls,
    latency_ms: latencyMs,
    placed_total: placedTotal,
    violations,
    timestamp: new Date().toISOString(),
  };
}

async function main() {
  if (!process.env.GEMINI_API_KEY || !process.env.GEMINI_API_KEY.trim()) {
    throw new Error("GEMINI_API_KEY is missing.");
  }

  const { limit, offset } = parseCliArgs(process.argv.slice(2));
  const baseUrl = (process.env.APP_URL || "http://localhost:3000").replace(
    /\/+$/,
    "",
  );

  const intentsPath = path.join(process.cwd(), "data", "intents.json");
  const allIntents = JSON.parse(readFileSync(intentsPath, "utf8")) as RawIntent[];
  const batch = allIntents.slice(offset, offset + limit);

  console.log(
    `Running eval batch: offset=${offset}, limit=${limit}, count=${batch.length} (of ${allIntents.length} total), target=${baseUrl}`,
  );

  let passed = 0;
  let failed = 0;
  let totalViolations = 0;
  let totalToolCalls = 0;
  let totalLatencyMs = 0;

  for (let i = 0; i < batch.length; i++) {
    const intentIndex = offset + i;
    const row = await runIntent(baseUrl, batch[i], intentIndex);

    if (row.pass) passed += 1;
    else failed += 1;
    totalViolations += row.violations.length;
    totalToolCalls += row.tool_calls;
    totalLatencyMs += row.latency_ms;

    appendFileSync(RESULTS_FILE, JSON.stringify(row) + "\n", "utf8");

    const statusLabel = row.pass ? "PASS" : "FAIL";
    const totalLabel = row.placed_total !== null ? String(row.placed_total) : "-";
    const reasonSuffix = row.pass ? "" : ` reason=${row.reason}`;
    console.log(
      `${statusLabel} idx=${row.index} tool_calls=${row.tool_calls} latency_ms=${row.latency_ms} placed_total=${totalLabel}${reasonSuffix}`,
    );

    if (i < batch.length - 1) {
      await sleep(BETWEEN_INTENTS_DELAY_MS);
    }
  }

  const total = batch.length;
  const avgToolCalls = total > 0 ? (totalToolCalls / total).toFixed(2) : "0.00";
  const avgLatencyMs = total > 0 ? Math.round(totalLatencyMs / total) : 0;

  console.log(
    `Eval summary: ${passed} passed, ${failed} failed, ${total} total, ${totalViolations} violations,`,
  );
  console.log(
    `avg_tool_calls=${avgToolCalls}, avg_latency_ms=${avgLatencyMs}, cost_usd=0 (Gemini free tier)`,
  );
}

main().catch((err) => {
  console.error("Eval script crashed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
