import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorResponse } from "@/lib/errors";
import {
  parseProfileInput,
  readJsonObject,
  toPublicUser,
} from "@/lib/profile";

export async function PUT(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const body = await readJsonObject(request);
    const updates = parseProfileInput(body, { partial: true });

    const data: {
      name?: string;
      city?: string;
      diet?: string;
      allergens?: string[];
      address?: string | null;
      defaultBudget?: number | null;
      lat?: number | null;
      lng?: number | null;
    } = {};

    if (updates.name !== undefined) {
      data.name = updates.name ?? "";
    }
    if (updates.city !== undefined) {
      data.city = updates.city;
    }
    if (updates.diet !== undefined) {
      data.diet = updates.diet;
    }
    if (updates.allergens !== undefined) {
      data.allergens = updates.allergens;
    }
    if (updates.address !== undefined) {
      data.address = updates.address;
    }
    if (updates.defaultBudget !== undefined) {
      data.defaultBudget = updates.defaultBudget;
    }
    if (updates.lat !== undefined) {
      data.lat = updates.lat;
    }
    if (updates.lng !== undefined) {
      data.lng = updates.lng;
    }

    const updated = await db.user.update({
      where: { id: user.id },
      data,
    });

    return NextResponse.json({ user: toPublicUser(updated) });
  } catch (error) {
    return errorResponse(error);
  }
}
