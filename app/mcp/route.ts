import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { parseBearerToken, verifyUserToken } from "@/lib/auth";
import { db } from "@/lib/db";
import { registerTwiggyTools } from "@/lib/mcp/tools";

const handler = createMcpHandler((server) => {
  registerTwiggyTools(server);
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
