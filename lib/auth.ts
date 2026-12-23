import { compare, hash } from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getJwtSecret } from "@/lib/env";
import { ApiError } from "@/lib/errors";
import type { User } from "@/lib/generated/prisma";
import { toPublicUser } from "@/lib/profile";

const JWT_ISSUER = "twiggy-genie";
const JWT_AUDIENCE = "twiggy-mcp";
const JWT_EXPIRY = "30d";
const COOKIE_NAME = "twiggy_token";
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export async function hashPassword(password: string): Promise<string> {
  return hash(password, 12);
}

export async function verifyPassword(
  password: string,
  passwordHash: string,
): Promise<boolean> {
  return compare(password, passwordHash);
}

export async function signUserToken(user: {
  id: string;
  email: string;
  isEvalUser: boolean;
}): Promise<string> {
  return new SignJWT({
    email: user.email,
    is_eval_user: user.isEvalUser,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(JWT_EXPIRY)
    .sign(getJwtSecret());
}

export interface VerifiedToken {
  userId: string;
  email: string;
  isEvalUser: boolean;
  expiresAt: number | undefined;
}

export async function verifyUserToken(token: string): Promise<VerifiedToken> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret(), {
      algorithms: ["HS256"],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });

    if (typeof payload.sub !== "string" || !payload.sub) {
      throw new Error("Missing sub claim");
    }

    return {
      userId: payload.sub,
      email: typeof payload.email === "string" ? payload.email : "",
      isEvalUser: Boolean(payload.is_eval_user),
      expiresAt: typeof payload.exp === "number" ? payload.exp : undefined,
    };
  } catch {
    throw new ApiError(
      401,
      "UNAUTHORIZED",
      "Invalid or expired authentication token.",
      "Obtain a fresh token via /api/auth/login or /api/eval/token.",
    );
  }
}

export function parseBearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;

  const trimmed = header.trim();
  if (!trimmed) return null;

  if (trimmed.toLowerCase().startsWith("bearer ")) {
    const token = trimmed.slice(7).trim();
    return token || null;
  }

  // Also accept raw "<token>" with no spaces.
  if (!/\s/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

export async function getTokenFromRequest(
  request: Request,
): Promise<string | null> {
  const bearer = parseBearerToken(request);
  if (bearer) return bearer;

  const store = await cookies();
  return store.get(COOKIE_NAME)?.value ?? null;
}

export async function requireUser(request: Request): Promise<User> {
  const token = await getTokenFromRequest(request);
  if (!token) {
    throw new ApiError(
      401,
      "UNAUTHORIZED",
      "Authentication required.",
      "Log in or supply an Authorization: Bearer <token> header.",
    );
  }

  const verified = await verifyUserToken(token);
  const user = await db.user.findUnique({ where: { id: verified.userId } });
  if (!user) {
    throw new ApiError(
      401,
      "UNAUTHORIZED",
      "User account no longer exists.",
      "Obtain a fresh token via /api/auth/login or /api/eval/token.",
    );
  }

  return user;
}

export async function setAuthCookie(token: string): Promise<void> {
  const store = await cookies();
  store.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: COOKIE_MAX_AGE_SECONDS,
  });
}

export async function authSuccessResponse(
  user: User,
  status: number,
): Promise<NextResponse> {
  const token = await signUserToken(user);
  await setAuthCookie(token);
  return NextResponse.json(
    {
      token,
      user: toPublicUser(user),
    },
    { status },
  );
}
