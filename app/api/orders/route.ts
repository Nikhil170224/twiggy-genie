import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { listOrders } from "@/lib/commerce/orders";
import { errorResponse } from "@/lib/errors";

export async function GET(request: Request): Promise<NextResponse> {
  try {
    const user = await requireUser(request);
    const orders = await listOrders(user, 20);
    return NextResponse.json(
      {
        orders: orders.map((o) => ({
          order_id: o.order_id,
          status: o.status,
          restaurant: o.restaurant,
          items: o.items,
          total: o.total,
          eta_minutes: o.eta_minutes,
          placed_at: o.placed_at,
        })),
      },
      { status: 200 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
