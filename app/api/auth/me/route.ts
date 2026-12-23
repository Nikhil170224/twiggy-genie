import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { errorResponse } from "@/lib/errors";
import { toPublicUser } from "@/lib/profile";

export async function GET(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    return NextResponse.json({ user: toPublicUser(user) });
  } catch (error) {
    return errorResponse(error);
  }
}
