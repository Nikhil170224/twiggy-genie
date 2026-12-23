import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { authSuccessResponse } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/errors";
import { parseProfileInput, readOptionalJsonObject } from "@/lib/profile";

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const body = await readOptionalJsonObject(request);
    const merged: Record<string, unknown> = {
      name: "Demo Guest",
      city: "Delhi",
      diet: "veg",
      allergens: ["peanut"],
      default_budget: 500,
      address: "Connaught Place, Delhi",
      ...body,
    };
    const profile = parseProfileInput(merged, { partial: false });

    const user = await db.user.create({
      data: {
        email: `demo-${randomUUID()}@internal.twiggy.local`,
        passwordHash: null,
        name: profile.name ?? "Demo Guest",
        city: profile.city ?? "Delhi",
        address: profile.address ?? "Connaught Place, Delhi",
        lat: profile.lat ?? null,
        lng: profile.lng ?? null,
        diet: profile.diet ?? "veg",
        allergens: profile.allergens ?? ["peanut"],
        defaultBudget: profile.defaultBudget ?? 500,
        isEvalUser: false,
      },
    });

    return await authSuccessResponse(user, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
