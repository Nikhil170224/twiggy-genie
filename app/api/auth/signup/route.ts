import { NextResponse } from "next/server";
import { authSuccessResponse, hashPassword } from "@/lib/auth";
import { db } from "@/lib/db";
import { ApiError, errorResponse } from "@/lib/errors";
import { parseProfileInput, readJsonObject } from "@/lib/profile";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(value: unknown): string {
  if (typeof value !== "string") {
    throw new ApiError(400, "VALIDATION_ERROR", "Email is required.");
  }
  const email = value.trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Please provide a valid email address (max 254 characters).",
    );
  }
  return email;
}

function validatePassword(value: unknown): string {
  if (typeof value !== "string" || value.length < 8 || value.length > 72) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Password must be between 8 and 72 characters.",
    );
  }
  return value;
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const body = await readJsonObject(request);
    const email = normalizeEmail(body.email);
    const password = validatePassword(body.password);
    const profile = parseProfileInput(body, { partial: false });

    const existing = await db.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing) {
      throw new ApiError(
        409,
        "EMAIL_TAKEN",
        "An account with this email already exists.",
        "Log in instead or use a different email address.",
      );
    }

    const passwordHash = await hashPassword(password);

    const user = await db.user.create({
      data: {
        email,
        passwordHash,
        name: profile.name ?? "",
        city: profile.city ?? "Delhi",
        address: profile.address ?? null,
        lat: profile.lat ?? null,
        lng: profile.lng ?? null,
        diet: profile.diet ?? "nonveg",
        allergens: profile.allergens ?? [],
        defaultBudget: profile.defaultBudget ?? null,
        isEvalUser: false,
      },
    });

    return await authSuccessResponse(user, 201);
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: unknown }).code === "P2002"
    ) {
      return errorResponse(
        new ApiError(
          409,
          "EMAIL_TAKEN",
          "An account with this email already exists.",
          "Log in instead or use a different email address.",
        ),
      );
    }
    return errorResponse(error);
  }
}
