import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { cancelOrder } from "@/lib/commerce/orders";
import { errorResponse } from "@/lib/errors";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const { id } = await context.params;
    const order = await cancelOrder(user, { order_id: id });
    return NextResponse.json({ order }, { status: 200 });
  } catch (error) {
    return errorResponse(error);
  }
}
