import { NextResponse } from "next/server";
import { authSuccessResponse, verifyPassword } from "@/lib/auth";
import { db } from "@/lib/db";
import { ApiError, errorResponse } from "@/lib/errors";
import { readJsonObject } from "@/lib/profile";

const INVALID_CREDENTIALS_ERROR = () =>
  new ApiError(
    401,
    "INVALID_CREDENTIALS",
    "Invalid email or password.",
    "Check your credentials and try again.",
  );

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const body = await readJsonObject(request);
    if (typeof body.email !== "string" || typeof body.password !== "string") {
      throw INVALID_CREDENTIALS_ERROR();
    }

    const email = body.email.trim().toLowerCase();
    if (!email || !body.password) {
      throw INVALID_CREDENTIALS_ERROR();
    }

    const user = await db.user.findUnique({ where: { email } });
    if (!user || !user.passwordHash) {
      throw INVALID_CREDENTIALS_ERROR();
    }

    const valid = await verifyPassword(body.password, user.passwordHash);
    if (!valid) {
      throw INVALID_CREDENTIALS_ERROR();
    }

    return await authSuccessResponse(user, 200);
  } catch (error) {
    return errorResponse(error);
  }
}
