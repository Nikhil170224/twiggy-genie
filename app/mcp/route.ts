import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { z } from "zod";
import { parseBearerToken, verifyUserToken } from "@/lib/auth";
import { db } from "@/lib/db";
import { ApiError, formatErrorBody } from "@/lib/errors";
import { toPublicUser } from "@/lib/profile";

function mcpUnauthorizedResult() {
  const { body } = formatErrorBody(
    new ApiError(
      401,
      "UNAUTHORIZED",
      "Valid bearer token authentication is required.",
      "Obtain a fresh token via /api/auth/login or /api/eval/token.",
    ),
  );
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: JSON.stringify(body) }],
  };
}

const whoamiOutputSchema = z.object({
  user_id: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  city: z.string(),
  diet: z.string(),
  allergens: z.array(z.string()),
  default_budget: z.number().int().nullable(),
  is_eval_user: z.boolean(),
});

const handler = createMcpHandler((server) => {
  server.registerTool(
    "whoami",
    {
      title: "Who am I",
      description:
        "Return the authenticated Twiggy user's profile. Use this to verify MCP bearer-token authentication.",
      inputSchema: z.object({}),
      outputSchema: whoamiOutputSchema,
    },
    async (_args, ctx) => {
      const userId = ctx.http?.authInfo?.extra?.userId;
      if (typeof userId !== "string" || !userId) {
        return mcpUnauthorizedResult();
      }

      const user = await db.user.findUnique({ where: { id: userId } });
      if (!user) {
        return mcpUnauthorizedResult();
      }

      const pub = toPublicUser(user);
      const output = {
        user_id: pub.id,
        email: pub.email,
        name: pub.name,
        city: pub.city,
        diet: pub.diet,
        allergens: pub.allergens,
        default_budget: pub.default_budget,
        is_eval_user: pub.is_eval_user,
      };

      return {
        structuredContent: output,
        content: [{ type: "text" as const, text: JSON.stringify(output) }],
      };
    },
  );
});

async function verifyToken(req: Request) {
  const token = parseBearerToken(req);
  if (!token) {
    return undefined;
  }

  try {
    const verified = await verifyUserToken(token);
    const user = await db.user.findUnique({
      where: { id: verified.userId },
      select: { id: true },
    });
    if (!user) {
      return undefined;
    }

    return {
      token,
      clientId: user.id,
      scopes: ["twiggy:order"],
      expiresAt: verified.expiresAt,
      extra: { userId: user.id },
    };
  } catch {
    return undefined;
  }
}

const authHandler = withMcpAuth(handler, verifyToken, { required: true });

export { authHandler as GET, authHandler as POST };
