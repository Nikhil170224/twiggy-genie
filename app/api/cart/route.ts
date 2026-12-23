import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { viewCart } from "@/lib/commerce/cart";
import { errorResponse } from "@/lib/errors";

export async function GET(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const cart = await viewCart(user);
    return NextResponse.json({ cart }, { status: 200 });
  } catch (error) {
    return errorResponse(error);
  }
}
