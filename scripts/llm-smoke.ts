import "dotenv/config";
import { createGoogle } from "@ai-sdk/google";
import { createMCPClient } from "@ai-sdk/mcp";
import { generateText, isStepCount, type ToolSet } from "ai";

const baseUrl = (process.env.APP_URL || "http://localhost:3000").replace(
  /\/+$/,
  "",
);
const apiKey = process.env.GEMINI_API_KEY;
const modelId = process.env.LLM_MODEL || "gemini-3.5-flash-lite";

async function main() {
  if (!apiKey || !apiKey.trim()) {
    console.error("FAIL GEMINI_API_KEY is missing.");
    process.exitCode = 1;
    return;
  }

  const tokenRes = await fetch(`${baseUrl}/api/eval/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      city: "Delhi",
      diet: "veg",
      allergens: ["peanut"],
      default_budget: 500,
    }),
  });
  if (!tokenRes.ok) {
    throw new Error(`POST /api/eval/token failed with HTTP ${tokenRes.status}`);
  }
  const tokenData = (await tokenRes.json()) as { token?: string };
  if (!tokenData.token) {
    throw new Error("Eval token missing from response.");
  }

  const google = createGoogle({ apiKey });
  const client = await createMCPClient({
    transport: {
      type: "http",
      url: `${baseUrl}/mcp`,
      headers: {
        Authorization: `Bearer ${tokenData.token}`,
      },
    },
  });

  try {
    const tools = await client.tools();
    const result = await generateText({
      model: google(modelId),
      tools: tools as unknown as ToolSet,
      stopWhen: isStepCount(5),
      instructions:
        "You are Twiggy Genie. Use the tools. Never invent restaurants, dishes, or prices.",
      prompt:
        "Find me a good veg restaurant in Delhi under my budget and tell me its name, rating, and cheapest safe dish. Do not order anything.",
    });

    const toolNames: string[] = [];
    for (const step of result.steps ?? []) {
      for (const tc of step.toolCalls ?? []) {
        if (tc.toolName) toolNames.push(tc.toolName);
      }
    }

    const calledSearch = toolNames.includes("search_restaurants");
    const hasText = Boolean(result.text && result.text.trim().length > 0);

    if (calledSearch) {
      console.log(`PASS tool called: search_restaurants (all: ${toolNames.join(", ")})`);
    } else {
      console.error(`FAIL expected search_restaurants tool call (got: ${toolNames.join(", ") || "none"})`);
      process.exitCode = 1;
    }

    if (hasText) {
      console.log("PASS final text is non-empty");
      console.log(`Response: ${result.text.trim()}`);
    } else {
      console.error("FAIL final text is empty");
      process.exitCode = 1;
    }
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error("FAIL llm-smoke:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
