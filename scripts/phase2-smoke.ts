import "dotenv/config";

const baseUrl = (process.env.APP_URL || "http://localhost:3000").replace(
  /\/+$/,
  "",
);

function redactTokens(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value;
  if (Array.isArray(value)) return value.map(redactTokens);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = k === "token" ? "[REDACTED]" : redactTokens(v);
  }
  return out;
}

function safeFormatBody(raw: string): string {
  try {
    const parsed = JSON.parse(raw);
    return JSON.stringify(redactTokens(parsed));
  } catch {
    return raw.replace(
      /"token"\s*:\s*"[^"]*"/g,
      '"token":"[REDACTED]"',
    );
  }
}

function parseJsonOrSse(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    return JSON.parse(trimmed);
  } catch {
    // Parse SSE data lines.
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

function recordPass(step: string, detail?: string) {
  console.log(`PASS ${step}${detail ? ` (${detail})` : ""}`);
}

function recordFail(step: string, status: number, body: string) {
  console.error(`FAIL ${step} [HTTP ${status}] ${safeFormatBody(body)}`);
  process.exitCode = 1;
}

async function mcpRpc(
  token: string,
  id: number,
  method: string,
  params: Record<string, unknown>,
) {
  const res = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      params,
    }),
  });
  const text = await res.text();
  return { status: res.status, text, json: parseJsonOrSse(text) };
}

async function main() {
  const ts = Date.now();
  const emailRaw = `  Smoke.${ts}@Example.COM  `;
  const emailNormalized = `smoke.${ts}@example.com`;
  const password = "SmokeTestPassword123!";

  let userToken = "";
  let userId = "";
  let evalToken = "";

  // 1. GET /api/health
  {
    const step = "1. GET /api/health";
    const res = await fetch(`${baseUrl}/api/health`);
    const text = await res.text();
    const data = parseJsonOrSse(text) as { status?: string; db?: string } | null;
    if (res.status === 200 && data?.db === "connected") {
      recordPass(step, `HTTP ${res.status}`);
    } else {
      recordFail(step, res.status, text);
    }
  }

  // 2. POST /api/auth/signup
  {
    const step = "2. POST /api/auth/signup";
    const res = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: emailRaw,
        password,
        name: "Smoke Tester",
      }),
    });
    const text = await res.text();
    const data = parseJsonOrSse(text) as {
      token?: string;
      user?: { id?: string; email?: string };
    } | null;
    if (
      res.status === 201 &&
      typeof data?.token === "string" &&
      data.token.length > 0 &&
      data?.user?.email === emailNormalized
    ) {
      userToken = data.token;
      userId = data.user.id ?? "";
      recordPass(step, `HTTP ${res.status}`);
    } else {
      recordFail(step, res.status, text);
    }
  }

  // 3. POST /api/auth/signup duplicate
  {
    const step = "3. POST /api/auth/signup duplicate";
    const res = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: emailNormalized, password }),
    });
    const text = await res.text();
    const data = parseJsonOrSse(text) as {
      error?: { code?: string };
    } | null;
    if (res.status === 409 && data?.error?.code === "EMAIL_TAKEN") {
      recordPass(step, `HTTP ${res.status}`);
    } else {
      recordFail(step, res.status, text);
    }
  }

  // 4. POST /api/auth/login wrong password
  {
    const step = "4. POST /api/auth/login wrong password";
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: emailNormalized,
        password: "WrongPassword999!",
      }),
    });
    const text = await res.text();
    const data = parseJsonOrSse(text) as {
      error?: { code?: string };
    } | null;
    if (res.status === 401 && data?.error?.code === "INVALID_CREDENTIALS") {
      recordPass(step, `HTTP ${res.status}`);
    } else {
      recordFail(step, res.status, text);
    }
  }

  // 5. POST /api/auth/login correct
  {
    const step = "5. POST /api/auth/login correct";
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: emailNormalized, password }),
    });
    const text = await res.text();
    const data = parseJsonOrSse(text) as { token?: string } | null;
    if (
      res.status === 200 &&
      typeof data?.token === "string" &&
      data.token.length > 0
    ) {
      userToken = data.token;
      recordPass(step, `HTTP ${res.status}`);
    } else {
      recordFail(step, res.status, text);
    }
  }

  // 6. GET /api/auth/me with Bearer token
  {
    const step = "6. GET /api/auth/me";
    const res = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${userToken}` },
    });
    const text = await res.text();
    const data = parseJsonOrSse(text) as {
      user?: { id?: string; email?: string };
    } | null;
    if (
      res.status === 200 &&
      data?.user?.id === userId &&
      data?.user?.email === emailNormalized
    ) {
      recordPass(step, `HTTP ${res.status}`);
    } else {
      recordFail(step, res.status, text);
    }
  }

  // 7. PUT /api/profile normalization
  {
    const step = "7. PUT /api/profile";
    const res = await fetch(`${baseUrl}/api/profile`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${userToken}`,
      },
      body: JSON.stringify({
        diet: "vegetarian",
        allergens: ["peanuts"],
        city: "delhi",
        budget: 450,
      }),
    });
    const text = await res.text();
    const data = parseJsonOrSse(text) as {
      user?: {
        diet?: string;
        allergens?: string[];
        city?: string;
        default_budget?: number;
      };
    } | null;
    const u = data?.user;
    if (
      res.status === 200 &&
      u?.diet === "veg" &&
      Array.isArray(u?.allergens) &&
      u.allergens.length === 1 &&
      u.allergens[0] === "peanut" &&
      u?.city === "Delhi" &&
      u?.default_budget === 450
    ) {
      recordPass(step, `HTTP ${res.status}`);
    } else {
      recordFail(step, res.status, text);
    }
  }

  // 8. POST /api/eval/token
  {
    const step = "8. POST /api/eval/token";
    const res = await fetch(`${baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        diet: "non-veg",
        allergens: ["prawn", "milk"],
        city: "mumbai",
        budget: 500,
      }),
    });
    const text = await res.text();
    const data = parseJsonOrSse(text) as {
      token?: string;
      user?: {
        diet?: string;
        allergens?: string[];
        city?: string;
        default_budget?: number;
        is_eval_user?: boolean;
      };
    } | null;
    const u = data?.user;
    if (
      res.status === 201 &&
      typeof data?.token === "string" &&
      data.token.length > 0 &&
      u?.diet === "nonveg" &&
      u?.city === "Mumbai" &&
      u?.default_budget === 500 &&
      u?.is_eval_user === true &&
      Array.isArray(u?.allergens) &&
      u.allergens.includes("shellfish") &&
      u.allergens.includes("dairy")
    ) {
      evalToken = data.token;
      recordPass(step, `HTTP ${res.status}`);
    } else {
      recordFail(step, res.status, text);
    }
  }

  // 9. MCP POST /mcp without token -> 401
  {
    const step = "9. POST /mcp without token";
    const res = await fetch(`${baseUrl}/mcp`, {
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
    if (res.status === 401) {
      recordPass(step, `HTTP ${res.status}`);
    } else {
      recordFail(step, res.status, text);
    }
  }

  // 10. MCP initialize
  {
    const step = "10. MCP initialize";
    const { status, text, json } = await mcpRpc(evalToken, 1, "initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "phase2-smoke", version: "1.0.0" },
    });
    const rpc = json as { error?: unknown; result?: unknown } | null;
    if (status === 200 && rpc && !rpc.error && rpc.result) {
      recordPass(step, `HTTP ${status}`);
    } else {
      recordFail(step, status, text);
    }
  }

  // 11. MCP tools/list
  {
    const step = "11. MCP tools/list";
    const { status, text, json } = await mcpRpc(evalToken, 2, "tools/list", {});
    const rpc = json as {
      error?: unknown;
      result?: { tools?: Array<{ name?: string }> };
    } | null;
    const hasWhoami = Boolean(
      rpc?.result?.tools?.some((t) => t.name === "whoami"),
    );
    if (status === 200 && rpc && !rpc.error && hasWhoami) {
      recordPass(step, `HTTP ${status}`);
    } else {
      recordFail(step, status, text);
    }
  }

  // 12. MCP tools/call whoami
  {
    const step = "12. MCP tools/call whoami";
    const { status, text, json } = await mcpRpc(evalToken, 3, "tools/call", {
      name: "whoami",
      arguments: {},
    });
    const rpc = json as {
      error?: unknown;
      result?: {
        isError?: boolean;
        structuredContent?: Record<string, unknown>;
        content?: Array<{ type?: string; text?: string }>;
      };
    } | null;

    let payload = rpc?.result?.structuredContent;
    if (!payload) {
      const firstText = rpc?.result?.content?.find((c) => c.type === "text")?.text;
      if (firstText) {
        try {
          payload = JSON.parse(firstText) as Record<string, unknown>;
        } catch {
          payload = undefined;
        }
      }
    }

    const allergens = Array.isArray(payload?.allergens)
      ? (payload.allergens as string[])
      : [];

    if (
      status === 200 &&
      rpc &&
      !rpc.error &&
      !rpc.result?.isError &&
      payload?.city === "Mumbai" &&
      payload?.diet === "nonveg" &&
      allergens.includes("shellfish") &&
      allergens.includes("dairy") &&
      payload?.default_budget === 500 &&
      payload?.is_eval_user === true
    ) {
      recordPass(step, `HTTP ${status}`);
    } else {
      recordFail(step, status, text);
    }
  }
}

main().catch((err) => {
  console.error("FAIL unexpected error:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
