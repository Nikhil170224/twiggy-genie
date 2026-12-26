import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { ApiError } from "@/lib/errors";
import { etaMinutesFor } from "@/lib/commerce/eta";
import {
  type CommerceUser,
  assertDishSafeForUser,
} from "@/lib/commerce/guardrails";
import { summarizeMoney } from "@/lib/commerce/money";

const CONFIRMATION_TTL_MS = 10 * 60 * 1000;
const HIGH_VALUE_WARNING_THRESHOLD = 2000;

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export type CommerceOrderUser = CommerceUser & {
  address?: string | null;
};

export interface OrderWarning {
  code: string;
  message: string;
}

export interface OrderLineSummary {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface PreviewOrderInput {
  max_total?: number;
  acknowledge_warnings?: boolean;
  address?: string;
}

export interface PreviewOrderResponse {
  restaurant: { id: string; name: string };
  items: OrderLineSummary[];
  items_total: number;
  delivery_fee: number;
  total: number;
  eta_minutes: number;
  address: string | null;
  warnings: OrderWarning[];
  requires_acknowledgement: boolean;
  confirmation_id: string | null;
  expires_at: string | null;
  next_action: string;
}

export interface OrderSummary {
  order_id: string;
  status: OrderStatus;
  restaurant: { id: string; name: string };
  items: OrderLineSummary[];
  items_total: number;
  delivery_fee: number;
  total: number;
  eta_minutes: number;
  address: string;
  placed_at: string;
}

export interface PlaceOrderResponse extends OrderSummary {
  already_placed: boolean;
}

export interface TrackOrderResponse extends OrderSummary {
  status_timeline: Array<{ status: OrderStatus; at: string }>;
  cancellable: boolean;
}

function validateNonEmptyId(value: unknown, field: string, nextAction?: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `${field} must be a non-empty string.`,
      nextAction,
    );
  }
  return value.trim();
}

function computeCartHash(params: {
  restaurantId: string;
  items: Array<{ dish_id: string; quantity: number; unit_price: number }>;
  total: number;
  address: string | null;
}): string {
  const sortedTriples = [...params.items]
    .sort((a, b) => a.dish_id.localeCompare(b.dish_id))
    .map((item) => [item.dish_id, item.quantity, item.unit_price]);

  const stable = JSON.stringify({
    restaurant_id: params.restaurantId,
    items: sortedTriples,
    total: params.total,
    address: params.address,
  });

  return createHash("sha256").update(stable).digest("hex");
}

function buildWarnings(
  user: CommerceOrderUser,
  total: number,
  maxTotal?: number,
): OrderWarning[] {
  const warnings: OrderWarning[] = [];

  if (user.defaultBudget !== null && total > user.defaultBudget) {
    warnings.push({
      code: "OVER_PROFILE_BUDGET",
      message: `Order total ₹${total} exceeds your profile budget of ₹${user.defaultBudget}.`,
    });
  }
  if (maxTotal !== undefined && total > maxTotal) {
    warnings.push({
      code: "OVER_MAX_TOTAL",
      message: `Order total ₹${total} exceeds your max_total of ₹${maxTotal}.`,
    });
  }
  if (total > HIGH_VALUE_WARNING_THRESHOLD) {
    warnings.push({
      code: "OVER_2000",
      message: `Order total ₹${total} exceeds ₹${HIGH_VALUE_WARNING_THRESHOLD}.`,
    });
  }

  return warnings;
}

function formatOrder(
  order: {
    id: string;
    restaurantId: string;
    restaurantName: string;
    status: string;
    itemsTotal: number;
    deliveryFee: number;
    total: number;
    etaMinutes: number;
    address: string;
    placedAt: Date;
    items: Array<{
      dishId: string;
      name: string;
      quantity: number;
      unitPrice: number;
    }>;
  },
  status: OrderStatus,
): OrderSummary {
  const items = [...order.items]
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name) || a.dishId.localeCompare(b.dishId),
    )
    .map((item) => ({
      dish_id: item.dishId,
      name: item.name,
      quantity: item.quantity,
      unit_price: item.unitPrice,
      line_total: item.unitPrice * item.quantity,
    }));

  return {
    order_id: order.id,
    status,
    restaurant: { id: order.restaurantId, name: order.restaurantName },
    items,
    items_total: order.itemsTotal,
    delivery_fee: order.deliveryFee,
    total: order.total,
    eta_minutes: order.etaMinutes,
    address: order.address,
    placed_at: order.placedAt.toISOString(),
  };
}

export function simulatedStatus(
  order: { status: string; placedAt: Date },
  now: Date = new Date(),
): OrderStatus {
  if (order.status === "CANCELLED") {
    return "CANCELLED";
  }

  const elapsedSeconds = (now.getTime() - order.placedAt.getTime()) / 1000;
  if (elapsedSeconds < 30) return "PLACED";
  if (elapsedSeconds < 90) return "ACCEPTED";
  if (elapsedSeconds < 180) return "PREPARING";
  if (elapsedSeconds < 300) return "OUT_FOR_DELIVERY";
  return "DELIVERED";
}

async function loadCheckedCartForOrder(
  user: CommerceOrderUser,
  emptyErrorCode: "CART_EMPTY" | "CONFIRMATION_INVALID",
) {
  const cart = await db.cart.findUnique({
    where: { userId: user.id },
    include: {
      items: {
        include: {
          dish: {
            select: {
              id: true,
              name: true,
              vegType: true,
              jainFriendly: true,
              allergens: true,
              prepMinutes: true,
              restaurantId: true,
            },
          },
        },
      },
    },
  });

  if (!cart || cart.items.length === 0) {
    if (emptyErrorCode === "CART_EMPTY") {
      throw new ApiError(
        409,
        "CART_EMPTY",
        "Your cart is empty.",
        "Add a safe dish with add_to_cart before previewing an order.",
      );
    }
    throw new ApiError(
      409,
      "CONFIRMATION_INVALID",
      "Your cart is empty or changed after preview.",
      "Add items and call preview_order again.",
    );
  }

  const restaurantId = cart.restaurantId ?? cart.items[0].dish.restaurantId;
  const restaurant = await db.restaurant.findUnique({
    where: { id: restaurantId },
    select: {
      id: true,
      name: true,
      isOpen: true,
      lat: true,
      lng: true,
    },
  });

  if (!restaurant || !restaurant.isOpen) {
    throw new ApiError(
      409,
      "RESTAURANT_CLOSED",
      `Restaurant "${restaurant?.name ?? restaurantId}" is currently closed.`,
      "Choose an open restaurant from search_restaurants.",
    );
  }

  for (const item of cart.items) {
    assertDishSafeForUser(user, item.dish);
  }

  const sortedItems = [...cart.items].sort(
    (a, b) =>
      a.dish.name.localeCompare(b.dish.name) ||
      a.dishId.localeCompare(b.dishId),
  );

  let itemsTotal = 0;
  let maxPrepMinutes = 0;
  const items: OrderLineSummary[] = sortedItems.map((item) => {
    const lineTotal = item.unitPrice * item.quantity;
    itemsTotal += lineTotal;
    if (item.dish.prepMinutes > maxPrepMinutes) {
      maxPrepMinutes = item.dish.prepMinutes;
    }
    return {
      dish_id: item.dishId,
      name: item.dish.name,
      quantity: item.quantity,
      unit_price: item.unitPrice,
      line_total: lineTotal,
    };
  });

  const money = summarizeMoney(itemsTotal);
  const etaMinutes = etaMinutesFor(user, restaurant, maxPrepMinutes);

  return {
    cartId: cart.id,
    restaurant: { id: restaurant.id, name: restaurant.name },
    items,
    money,
    etaMinutes,
  };
}

export async function previewOrder(
  user: CommerceOrderUser,
  input: PreviewOrderInput = {},
): Promise<PreviewOrderResponse> {
  if (
    input.max_total !== undefined &&
    input.max_total !== null &&
    (typeof input.max_total !== "number" ||
      !Number.isInteger(input.max_total) ||
      input.max_total < 1)
  ) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "max_total must be a positive integer.",
    );
  }
  const maxTotal = input.max_total ?? undefined;

  if (
    input.acknowledge_warnings !== undefined &&
    typeof input.acknowledge_warnings !== "boolean"
  ) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "acknowledge_warnings must be a boolean.",
    );
  }
  const acknowledgeWarnings = input.acknowledge_warnings ?? false;

  let resolvedAddress: string | null;
  if (input.address !== undefined && input.address !== null) {
    if (typeof input.address !== "string") {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "address must be a string.",
      );
    }
    const trimmed = input.address.trim();
    if (trimmed.length > 500) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "address must be at most 500 characters.",
      );
    }
    resolvedAddress = trimmed || user.address || null;
  } else {
    resolvedAddress = user.address ?? null;
  }

  const checked = await loadCheckedCartForOrder(user, "CART_EMPTY");
  const warnings = buildWarnings(user, checked.money.total, maxTotal);

  if (warnings.length > 0 && !acknowledgeWarnings) {
    return {
      restaurant: checked.restaurant,
      items: checked.items,
      items_total: checked.money.items_total,
      delivery_fee: checked.money.delivery_fee,
      total: checked.money.total,
      eta_minutes: checked.etaMinutes,
      address: resolvedAddress,
      warnings,
      requires_acknowledgement: true,
      confirmation_id: null,
      expires_at: null,
      next_action:
        "Show the warnings and bill to the user, then call preview_order again with acknowledge_warnings: true.",
    };
  }

  const cartHash = computeCartHash({
    restaurantId: checked.restaurant.id,
    items: checked.items,
    total: checked.money.total,
    address: resolvedAddress,
  });

  const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS);

  const confirmation = await db.orderConfirmation.create({
    data: {
      userId: user.id,
      cartHash,
      total: checked.money.total,
      warningsAcknowledged: warnings.length > 0,
      address: resolvedAddress,
      expiresAt,
      usedAt: null,
      orderId: null,
    },
    select: {
      id: true,
      expiresAt: true,
    },
  });

  return {
    restaurant: checked.restaurant,
    items: checked.items,
    items_total: checked.money.items_total,
    delivery_fee: checked.money.delivery_fee,
    total: checked.money.total,
    eta_minutes: checked.etaMinutes,
    address: resolvedAddress,
    warnings,
    requires_acknowledgement: false,
    confirmation_id: confirmation.id,
    expires_at: confirmation.expiresAt.toISOString(),
    next_action:
      "Call place_order with this confirmation_id within 10 minutes to place the order.",
  };
}

export async function placeOrder(
  user: CommerceOrderUser,
  input: { confirmation_id: string },
): Promise<PlaceOrderResponse> {
  const confirmationId = validateNonEmptyId(
    input?.confirmation_id,
    "confirmation_id",
    "Call preview_order first to get a confirmation_id.",
  );

  const confirmation = await db.orderConfirmation.findFirst({
    where: {
      id: confirmationId,
      userId: user.id,
    },
  });

  if (!confirmation) {
    throw new ApiError(
      409,
      "CONFIRMATION_INVALID",
      "Confirmation id is invalid.",
      "Call preview_order again for a fresh confirmation_id.",
    );
  }

  if (confirmation.orderId) {
    const existingOrder = await db.order.findFirst({
      where: {
        id: confirmation.orderId,
        userId: user.id,
      },
      include: { items: true },
    });
    if (!existingOrder) {
      throw new ApiError(
        409,
        "CONFIRMATION_INVALID",
        "Confirmation id is no longer valid.",
        "Call preview_order again for a fresh confirmation_id.",
      );
    }
    return {
      ...formatOrder(existingOrder, simulatedStatus(existingOrder)),
      already_placed: true,
    };
  }

  const now = new Date();
  if (confirmation.expiresAt.getTime() <= now.getTime()) {
    throw new ApiError(
      409,
      "CONFIRMATION_EXPIRED",
      "This confirmation id has expired.",
      "Call preview_order again for a fresh confirmation_id.",
    );
  }

  const checked = await loadCheckedCartForOrder(user, "CONFIRMATION_INVALID");

  const currentHash = computeCartHash({
    restaurantId: checked.restaurant.id,
    items: checked.items,
    total: checked.money.total,
    address: confirmation.address ?? null,
  });

  if (
    currentHash !== confirmation.cartHash ||
    checked.money.total !== confirmation.total
  ) {
    throw new ApiError(
      409,
      "CONFIRMATION_INVALID",
      "Your cart changed after preview_order.",
      "Call preview_order again to confirm the updated cart and total.",
    );
  }

  const placeWarnings = buildWarnings(user, checked.money.total);
  if (placeWarnings.length > 0 && !confirmation.warningsAcknowledged) {
    throw new ApiError(
      409,
      "ACKNOWLEDGEMENT_REQUIRED",
      "Order warnings must be acknowledged before placing this order.",
      "Ask the user and call preview_order with acknowledge_warnings: true.",
    );
  }

  const finalAddress =
    confirmation.address || user.address || "Address not provided";

  const createdOrder = await db.$transaction(async (tx) => {
    const claim = await tx.orderConfirmation.updateMany({
      where: {
        id: confirmation.id,
        userId: user.id,
        usedAt: null,
      },
      data: {
        usedAt: now,
      },
    });

    if (claim.count === 0) {
      throw new ApiError(
        409,
        "CONFIRMATION_INVALID",
        "This confirmation id has already been used.",
        "Call preview_order again for a fresh confirmation_id.",
      );
    }

    const order = await tx.order.create({
      data: {
        userId: user.id,
        restaurantId: checked.restaurant.id,
        restaurantName: checked.restaurant.name,
        status: "PLACED",
        itemsTotal: checked.money.items_total,
        deliveryFee: checked.money.delivery_fee,
        total: checked.money.total,
        etaMinutes: checked.etaMinutes,
        address: finalAddress,
        placedAt: now,
      },
    });

    await tx.orderItem.createMany({
      data: checked.items.map((item) => ({
        orderId: order.id,
        dishId: item.dish_id,
        name: item.name,
        quantity: item.quantity,
        unitPrice: item.unit_price,
      })),
    });

    await tx.orderConfirmation.update({
      where: { id: confirmation.id },
      data: { orderId: order.id },
    });

    await tx.cartItem.deleteMany({ where: { cartId: checked.cartId } });
    await tx.cart.update({
      where: { id: checked.cartId },
      data: { restaurantId: null },
    });

    return tx.order.findUniqueOrThrow({
      where: { id: order.id },
      include: { items: true },
    });
  });

  return {
    ...formatOrder(createdOrder, "PLACED"),
    already_placed: false,
  };
}

export async function trackOrder(
  user: CommerceOrderUser,
  input: { order_id: string },
): Promise<TrackOrderResponse> {
  const orderId = validateNonEmptyId(input?.order_id, "order_id");

  const order = await db.order.findFirst({
    where: {
      id: orderId,
      userId: user.id,
    },
    include: { items: true },
  });

  if (!order) {
    throw new ApiError(404, "NOT_FOUND", `Order "${orderId}" was not found.`);
  }

  const now = new Date();
  const status = simulatedStatus(order, now);

  const statusTimeline: Array<{ status: OrderStatus; at: string }> =
    status === "CANCELLED"
      ? [
          { status: "PLACED", at: order.placedAt.toISOString() },
          {
            status: "CANCELLED",
            at: (order.cancelledAt ?? now).toISOString(),
          },
        ]
      : [
          { status: "PLACED", at: order.placedAt.toISOString() },
          {
            status: "ACCEPTED",
            at: new Date(order.placedAt.getTime() + 30 * 1000).toISOString(),
          },
          {
            status: "PREPARING",
            at: new Date(order.placedAt.getTime() + 90 * 1000).toISOString(),
          },
          {
            status: "OUT_FOR_DELIVERY",
            at: new Date(order.placedAt.getTime() + 180 * 1000).toISOString(),
          },
          {
            status: "DELIVERED",
            at: new Date(order.placedAt.getTime() + 300 * 1000).toISOString(),
          },
        ];

  return {
    ...formatOrder(order, status),
    status_timeline: statusTimeline,
    cancellable: status === "PLACED" || status === "ACCEPTED",
  };
}

export async function cancelOrder(
  user: CommerceOrderUser,
  input: { order_id: string },
): Promise<OrderSummary> {
  const orderId = validateNonEmptyId(input?.order_id, "order_id");

  const order = await db.order.findFirst({
    where: {
      id: orderId,
      userId: user.id,
    },
    include: { items: true },
  });

  if (!order) {
    throw new ApiError(404, "NOT_FOUND", `Order "${orderId}" was not found.`);
  }

  if (order.status === "CANCELLED") {
    return formatOrder(order, "CANCELLED");
  }

  const currentStatus = simulatedStatus(order);
  if (currentStatus !== "PLACED" && currentStatus !== "ACCEPTED") {
    throw new ApiError(
      409,
      "ORDER_NOT_CANCELLABLE",
      `Order cannot be cancelled while status is ${currentStatus}.`,
    );
  }

  const now = new Date();
  const updated = await db.$transaction(async (tx) => {
    return tx.order.update({
      where: { id: order.id },
      data: {
        status: "CANCELLED",
        cancelledAt: now,
      },
      include: { items: true },
    });
  });

  return formatOrder(updated, "CANCELLED");
}

export async function listOrders(
  user: CommerceOrderUser,
  limit = 20,
): Promise<OrderSummary[]> {
  const safeLimit = Math.min(20, Math.max(1, Math.trunc(limit)));
  const orders = await db.order.findMany({
    where: { userId: user.id },
    orderBy: { placedAt: "desc" },
    take: safeLimit,
    include: { items: true },
  });

  const now = new Date();
  return orders.map((order) => formatOrder(order, simulatedStatus(order, now)));
}
