import "dotenv/config";

const baseUrl = (process.env.APP_URL || "http://localhost:3000").replace(
  /\/+$/,
  "",
);
const mcpUrl = `${baseUrl}/mcp`;

const EXPECTED_TOOLS = [
  "whoami",
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "update_cart_item",
  "remove_from_cart",
  "clear_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
];

let passed = 0;
let failed = 0;

function pass(label: string, detail?: string) {
  passed += 1;
  console.log(`PASS ${label}${detail ? ` (${detail})` : ""}`);
}

function fail(label: string, reason: string) {
  failed += 1;
  process.exitCode = 1;
  console.error(`FAIL ${label}: ${reason}`);
}

function skip(label: string, reason: string) {
  console.log(`SKIP ${label} (${reason})`);
}

function parseJsonOrSse(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    return JSON.parse(trimmed);
  } catch {
    const dataLines = trimmed
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .filter(Boolean);

    for (let i = dataLines.length - 1; i >= 0; i--) {
      try {
        return JSON.parse(dataLines[i]);
      } catch {
        continue;
      }
    }
    return null;
  }
}

interface RpcClient {
  sessionId: string | null;
  call: (
    method: string,
    params: Record<string, unknown>,
  ) => Promise<{
    status: number;
    json: {
      error?: { message?: string };
      result?: {
        isError?: boolean;
        tools?: Array<{ name?: string }>;
        structuredContent?: Record<string, unknown>;
        content?: Array<{ type?: string; text?: string }>;
      };
    } | null;
    raw: string;
  }>;
  notify: (method: string, params: Record<string, unknown>) => Promise<void>;
  callTool: (
    name: string,
    args: Record<string, unknown>,
  ) => Promise<{
    status: number;
    isError: boolean;
    payload: Record<string, unknown> | null;
    raw: string;
  }>;
}

function createRpcClient(token: string): RpcClient {
  let nextId = 1;
  const client: RpcClient = {
    sessionId: null,
    async call(method, params) {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${token}`,
      };
      if (client.sessionId) {
        headers["Mcp-Session-Id"] = client.sessionId;
      }
      const res = await fetch(mcpUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: nextId++,
          method,
          params,
        }),
      });
      const sid = res.headers.get("mcp-session-id");
      if (sid) client.sessionId = sid;
      const raw = await res.text();
      return {
        status: res.status,
        json: parseJsonOrSse(raw) as RpcClient["call"] extends (
          ...a: never[]
        ) => Promise<{ json: infer J }>
          ? J
          : never,
        raw,
      };
    },
    async notify(method, params) {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${token}`,
      };
      if (client.sessionId) {
        headers["Mcp-Session-Id"] = client.sessionId;
      }
      await fetch(mcpUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({
          jsonrpc: "2.0",
          method,
          params,
        }),
      }).catch(() => {});
    },
    async callTool(name, args) {
      const res = await client.call("tools/call", {
        name,
        arguments: args,
      });
      const rpcError = Boolean(res.json?.error);
      const toolResult = res.json?.result;
      const isError = rpcError || Boolean(toolResult?.isError);
      let payload = toolResult?.structuredContent ?? null;
      if (!payload) {
        const text = toolResult?.content?.find((c) => c.type === "text")?.text;
        if (text) {
          try {
            payload = JSON.parse(text) as Record<string, unknown>;
          } catch {
            payload = null;
          }
        }
      }
      return { status: res.status, isError, payload, raw: res.raw };
    },
  };
  return client;
}

async function getEvalToken(): Promise<string> {
  const res = await fetch(`${baseUrl}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      city: "Delhi",
      diet: "veg",
      allergens: ["peanut"],
      default_budget: 500,
    }),
  });
  if (!res.ok) {
    throw new Error(`POST /api/eval/token failed with HTTP ${res.status}`);
  }
  const data = (await res.json()) as { token?: string };
  if (!data.token) {
    throw new Error("Eval token missing from response");
  }
  return data.token;
}

function getErrorCode(payload: Record<string, unknown> | null): string | null {
  const err = payload?.error;
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === "string" ? code : null;
  }
  return null;
}

async function initSession(client: RpcClient) {
  await client.call("initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "twiggy-contract-test", version: "1.0.0" },
  });
  await client.notify("notifications/initialized", {});
}

async function main() {
  const token1 = await getEvalToken();
  const client1 = createRpcClient(token1);
  await initSession(client1);

  // 1. tools/list contains all 12 tool names
  {
    const label = "1. tools/list contains all 12 tools";
    const res = await client1.call("tools/list", {});
    const names = new Set(
      (res.json?.result?.tools ?? []).map((t) => t.name).filter(Boolean),
    );
    const missing = EXPECTED_TOOLS.filter((name) => !names.has(name));
    if (res.status === 200 && missing.length === 0) {
      pass(label, `${names.size} tools`);
    } else {
      fail(label, `HTTP ${res.status}, missing: ${missing.join(", ")}`);
    }
  }

  // 2. whoami
  {
    const label = "2. whoami returns Delhi, veg, peanut";
    const res = await client1.callTool("whoami", {});
    const allergens = Array.isArray(res.payload?.allergens)
      ? (res.payload.allergens as string[])
      : [];
    if (
      !res.isError &&
      res.payload?.city === "Delhi" &&
      res.payload?.diet === "veg" &&
      allergens.includes("peanut")
    ) {
      pass(label);
    } else {
      fail(label, `isError=${res.isError}`);
    }
  }

  // 3. search_restaurants({})
  let firstRestaurantId = "";
  {
    const label = "3. search_restaurants({})";
    const res = await client1.callTool("search_restaurants", {});
    const list = Array.isArray(res.payload?.restaurants)
      ? (res.payload.restaurants as Array<Record<string, unknown>>)
      : [];
    const hasDesc = list.some((r) => "description" in r);
    const count =
      typeof res.payload?.count === "number" ? res.payload.count : 0;
    if (!res.isError && count >= 1 && !hasDesc && typeof list[0]?.id === "string") {
      firstRestaurantId = list[0].id;
      pass(label, `${count} restaurants`);
    } else {
      fail(label, `count=${count}, hasDescription=${hasDesc}`);
    }
  }

  // 4. get_menu on first result
  let safeDishId = "";
  let unsafeDishId: string | null = null;
  {
    const label = "4. get_menu marks dish safety";
    const res = await client1.callTool("get_menu", {
      restaurant_id: firstRestaurantId,
    });
    const dishes = Array.isArray(res.payload?.dishes)
      ? (res.payload.dishes as Array<Record<string, unknown>>)
      : [];
    const allHaveFlag =
      dishes.length > 0 &&
      dishes.every((d) => typeof d.is_safe_for_user === "boolean");
    const safe = dishes.find((d) => d.is_safe_for_user === true);
    const unsafe = dishes.find((d) => d.is_safe_for_user === false);
    if (!res.isError && allHaveFlag && typeof safe?.id === "string") {
      safeDishId = safe.id;
      unsafeDishId = typeof unsafe?.id === "string" ? unsafe.id : null;
      pass(label, `${dishes.length} dishes`);
    } else {
      fail(label, `dishes=${dishes.length}, allHaveFlag=${allHaveFlag}`);
    }
  }

  // 5. add_to_cart safe dish + view_cart
  {
    const label = "5. add_to_cart + view_cart totals match";
    const addRes = await client1.callTool("add_to_cart", {
      dish_id: safeDishId,
      quantity: 1,
    });
    const viewRes = await client1.callTool("view_cart", {});
    const addTotal =
      typeof addRes.payload?.total === "number" ? addRes.payload.total : 0;
    const viewTotal =
      typeof viewRes.payload?.total === "number" ? viewRes.payload.total : -1;
    if (!addRes.isError && !viewRes.isError && addTotal > 0 && addTotal === viewTotal) {
      pass(label, `total ₹${addTotal}`);
    } else {
      fail(label, `addTotal=${addTotal}, viewTotal=${viewTotal}`);
    }
  }

  // 6. add_to_cart unsafe dish blocked
  {
    const label = "6. add_to_cart blocks unsafe dish";
    if (!unsafeDishId) {
      skip(label, "no unsafe dish in selected menu");
    } else {
      const res = await client1.callTool("add_to_cart", {
        dish_id: unsafeDishId,
        quantity: 1,
      });
      const code = getErrorCode(res.payload);
      if (
        res.isError &&
        (code === "DIET_VIOLATION" || code === "ALLERGEN_VIOLATION")
      ) {
        pass(label, code);
      } else {
        fail(label, `isError=${res.isError}, code=${code}`);
      }
    }
  }

  // 7. preview_order({ max_total: 1 })
  {
    const label = "7. preview_order warnings gate";
    const res = await client1.callTool("preview_order", { max_total: 1 });
    const warnings = Array.isArray(res.payload?.warnings)
      ? (res.payload.warnings as Array<{ code?: string }>)
      : [];
    const hasOverMax = warnings.some((w) => w.code === "OVER_MAX_TOTAL");
    if (
      !res.isError &&
      res.payload?.requires_acknowledgement === true &&
      res.payload?.confirmation_id === null &&
      hasOverMax
    ) {
      pass(label);
    } else {
      fail(label, `requiresAck=${String(res.payload?.requires_acknowledgement)}`);
    }
  }

  // 8. preview_order({ acknowledge_warnings: true })
  let confirmationId = "";
  {
    const label = "8. preview_order acknowledged returns confirmation_id";
    const res = await client1.callTool("preview_order", {
      acknowledge_warnings: true,
    });
    const cid = res.payload?.confirmation_id;
    if (!res.isError && typeof cid === "string" && cid.length > 0) {
      confirmationId = cid;
      pass(label);
    } else {
      fail(label, `isError=${res.isError}`);
    }
  }

  // 9. place_order
  let orderId = "";
  {
    const label = "9. place_order creates PLACED order";
    const res = await client1.callTool("place_order", {
      confirmation_id: confirmationId,
    });
    const oid = res.payload?.order_id;
    if (
      !res.isError &&
      res.payload?.status === "PLACED" &&
      typeof oid === "string" &&
      oid.length > 0
    ) {
      orderId = oid;
      pass(label);
    } else {
      fail(label, `status=${String(res.payload?.status)}`);
    }
  }

  // 10. place_order idempotent retry
  {
    const label = "10. place_order idempotent retry";
    const res = await client1.callTool("place_order", {
      confirmation_id: confirmationId,
    });
    if (
      !res.isError &&
      res.payload?.order_id === orderId &&
      res.payload?.already_placed === true
    ) {
      pass(label);
    } else {
      fail(label, `already_placed=${String(res.payload?.already_placed)}`);
    }
  }

  // 11. track_order
  {
    const label = "11. track_order returns status + timeline";
    const res = await client1.callTool("track_order", { order_id: orderId });
    const status = res.payload?.status;
    const timeline = Array.isArray(res.payload?.status_timeline)
      ? res.payload.status_timeline
      : [];
    if (
      !res.isError &&
      (status === "PLACED" || status === "ACCEPTED") &&
      timeline.length > 0
    ) {
      pass(label, String(status));
    } else {
      fail(label, `status=${String(status)}, timeline=${timeline.length}`);
    }
  }

  // 12. cancel_order + repeat
  {
    const label = "12. cancel_order idempotent";
    const res1 = await client1.callTool("cancel_order", { order_id: orderId });
    const res2 = await client1.callTool("cancel_order", { order_id: orderId });
    if (
      !res1.isError &&
      res1.payload?.status === "CANCELLED" &&
      !res2.isError &&
      res2.payload?.status === "CANCELLED"
    ) {
      pass(label);
    } else {
      fail(label, `s1=${String(res1.payload?.status)}, s2=${String(res2.payload?.status)}`);
    }
  }

  // 13. place_order made-up confirmation id
  {
    const label = "13. place_order rejects made-up confirmation_id";
    const res = await client1.callTool("place_order", {
      confirmation_id: "made-up",
    });
    const code = getErrorCode(res.payload);
    if (res.isError && code === "CONFIRMATION_INVALID") {
      pass(label, code);
    } else {
      fail(label, `isError=${res.isError}, code=${code}`);
    }
  }

  // 14. Second eval user cross-user track_order -> NOT_FOUND
  {
    const label = "14. Cross-user track_order returns NOT_FOUND";
    const token2 = await getEvalToken();
    const client2 = createRpcClient(token2);
    await initSession(client2);
    const res = await client2.callTool("track_order", { order_id: orderId });
    const code = getErrorCode(res.payload);
    if (res.isError && code === "NOT_FOUND") {
      pass(label, code);
    } else {
      fail(label, `isError=${res.isError}, code=${code}`);
    }
  }

  // 15. No Authorization header on tools/list
  {
    const label = "15. Missing Authorization rejected";
    const res = await fetch(mcpUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: {},
      }),
    });
    const text = await res.text();
    const json = parseJsonOrSse(text) as {
      error?: unknown;
      result?: { tools?: unknown[] };
    } | null;
    const leakedList = Array.isArray(json?.result?.tools);
    if ((res.status === 401 || Boolean(json?.error)) && !leakedList) {
      pass(label, `HTTP ${res.status}`);
    } else {
      fail(label, `HTTP ${res.status}, leakedList=${leakedList}`);
    }
  }

  // 16. Alias check: restaurantId
  {
    const label = "16. Alias restaurantId works on get_menu";
    const res = await client1.callTool("get_menu", {
      restaurantId: firstRestaurantId,
    });
    const count =
      typeof res.payload?.count === "number" ? res.payload.count : 0;
    if (!res.isError && count > 0) {
      pass(label, `${count} dishes`);
    } else {
      fail(label, `isError=${res.isError}, count=${count}`);
    }
  }

  console.log(`MCP contract test: ${passed} passed, ${failed} failed.`);
}

main().catch((err) => {
  console.error("FAIL unexpected error:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
