import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { authSuccessResponse } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/errors";
import { parseProfileInput, readOptionalJsonObject } from "@/lib/profile";

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const body = await readOptionalJsonObject(request);
    const profile = parseProfileInput(body, { partial: false });

    const user = await db.user.create({
      data: {
        email: `eval-${randomUUID()}@internal.twiggy.local`,
        passwordHash: null,
        name: profile.name ?? "",
        city: profile.city ?? "Delhi",
        address: profile.address ?? null,
        lat: profile.lat ?? null,
        lng: profile.lng ?? null,
        diet: profile.diet ?? "nonveg",
        allergens: profile.allergens ?? [],
        defaultBudget: profile.defaultBudget ?? null,
        isEvalUser: true,
      },
    });

    return await authSuccessResponse(user, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
