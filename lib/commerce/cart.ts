import { db } from "@/lib/db";
import { ApiError } from "@/lib/errors";
import { etaMinutesFor } from "@/lib/commerce/eta";
import {
  type CommerceUser,
  assertDishSafeForUser,
} from "@/lib/commerce/guardrails";
import { summarizeMoney } from "@/lib/commerce/money";

const MAX_ADD_QUANTITY = 20;
const MAX_LINE_QUANTITY = 50;
const HIGH_VALUE_WARNING_THRESHOLD = 2000;

export interface CartItemSummary {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface CartWarning {
  code: string;
  message: string;
}

export interface CartSummary {
  restaurant: { id: string; name: string } | null;
  items: CartItemSummary[];
  items_total: number;
  delivery_fee: number;
  total: number;
  eta_minutes: number | null;
  warnings: CartWarning[];
}

function emptyCartSummary(): CartSummary {
  return {
    restaurant: null,
    items: [],
    items_total: 0,
    delivery_fee: 0,
    total: 0,
    eta_minutes: null,
    warnings: [],
  };
}

function validateDishId(dishId: unknown): string {
  if (typeof dishId !== "string" || !dishId.trim()) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "dish_id must be a non-empty string.",
    );
  }
  return dishId.trim();
}

function buildWarnings(user: CommerceUser, total: number): CartWarning[] {
  const warnings: CartWarning[] = [];
  if (user.defaultBudget !== null && total > user.defaultBudget) {
    warnings.push({
      code: "OVER_PROFILE_BUDGET",
      message: `Order total ₹${total} exceeds your profile budget of ₹${user.defaultBudget}.`,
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

async function buildCartSummary(user: CommerceUser): Promise<CartSummary> {
  const cart = await db.cart.findUnique({
    where: { userId: user.id },
    include: {
      items: {
        include: {
          dish: {
            select: {
              id: true,
              name: true,
              prepMinutes: true,
              restaurantId: true,
            },
          },
        },
      },
    },
  });

  if (!cart || cart.items.length === 0) {
    return emptyCartSummary();
  }

  const restaurantId = cart.restaurantId ?? cart.items[0].dish.restaurantId;
  const restaurant = await db.restaurant.findUnique({
    where: { id: restaurantId },
    select: {
      id: true,
      name: true,
      lat: true,
      lng: true,
    },
  });

  const sortedItems = [...cart.items].sort(
    (a, b) =>
      a.dish.name.localeCompare(b.dish.name) ||
      a.dishId.localeCompare(b.dishId),
  );

  let itemsTotal = 0;
  let maxPrepMinutes = 0;

  const items: CartItemSummary[] = sortedItems.map((item) => {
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
  const etaMinutes = restaurant
    ? etaMinutesFor(user, restaurant, maxPrepMinutes)
    : null;

  return {
    restaurant: restaurant ? { id: restaurant.id, name: restaurant.name } : null,
    items,
    items_total: money.items_total,
    delivery_fee: money.delivery_fee,
    total: money.total,
    eta_minutes: etaMinutes,
    warnings: buildWarnings(user, money.total),
  };
}

export async function viewCart(user: CommerceUser): Promise<CartSummary> {
  return buildCartSummary(user);
}

export async function addToCart(
  user: CommerceUser,
  input: { dish_id: string; quantity?: number },
): Promise<CartSummary> {
  const dishId = validateDishId(input?.dish_id);
  const quantity = input?.quantity === undefined ? 1 : input.quantity;

  if (
    typeof quantity !== "number" ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > MAX_ADD_QUANTITY
  ) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `quantity must be an integer between 1 and ${MAX_ADD_QUANTITY}.`,
    );
  }

  const dish = await db.dish.findUnique({
    where: { id: dishId },
    select: {
      id: true,
      restaurantId: true,
      name: true,
      vegType: true,
      jainFriendly: true,
      allergens: true,
      price: true,
      restaurant: {
        select: {
          id: true,
          name: true,
          isOpen: true,
        },
      },
    },
  });

  if (!dish) {
    throw new ApiError(
      404,
      "NOT_FOUND",
      `Dish "${dishId}" was not found.`,
      "Choose a valid dish_id from get_menu.",
    );
  }

  if (!dish.restaurant.isOpen) {
    throw new ApiError(
      409,
      "RESTAURANT_CLOSED",
      `"${dish.restaurant.name}" is currently closed and cannot accept cart additions.`,
      "Choose an open restaurant from search_restaurants.",
    );
  }

  assertDishSafeForUser(user, dish);

  await db.$transaction(async (tx) => {
    let cart = await tx.cart.findUnique({
      where: { userId: user.id },
      include: { items: true },
    });

    if (!cart) {
      cart = await tx.cart.create({
        data: {
          userId: user.id,
          restaurantId: dish.restaurantId,
        },
        include: { items: true },
      });
    } else if (cart.items.length === 0) {
      if (cart.restaurantId !== dish.restaurantId) {
        await tx.cart.update({
          where: { id: cart.id },
          data: { restaurantId: dish.restaurantId },
        });
      }
    } else if (
      cart.restaurantId !== null &&
      cart.restaurantId !== dish.restaurantId
    ) {
      throw new ApiError(
        409,
        "CART_RESTAURANT_MISMATCH",
        "Your cart already contains items from another restaurant.",
        "Clear your cart before adding items from a different restaurant.",
      );
    }

    const existingItem = cart.items.find((i) => i.dishId === dish.id);
    if (existingItem) {
      const nextQuantity = existingItem.quantity + quantity;
      if (nextQuantity > MAX_LINE_QUANTITY) {
        throw new ApiError(
          422,
          "QUANTITY_LIMIT",
          `Quantity for "${dish.name}" cannot exceed ${MAX_LINE_QUANTITY} per line.`,
        );
      }
      await tx.cartItem.update({
        where: { id: existingItem.id },
        data: { quantity: nextQuantity },
      });
    } else {
      await tx.cartItem.create({
        data: {
          cartId: cart.id,
          dishId: dish.id,
          quantity,
          unitPrice: dish.price,
        },
      });
    }
  });

  return buildCartSummary(user);
}

export async function updateCartItem(
  user: CommerceUser,
  input: { dish_id: string; quantity: number },
): Promise<CartSummary> {
  const dishId = validateDishId(input?.dish_id);
  const quantity = input?.quantity;

  if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 0) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `quantity must be an integer between 0 and ${MAX_LINE_QUANTITY}.`,
    );
  }
  if (quantity > MAX_LINE_QUANTITY) {
    throw new ApiError(
      422,
      "QUANTITY_LIMIT",
      `quantity cannot exceed ${MAX_LINE_QUANTITY} per line.`,
    );
  }

  await db.$transaction(async (tx) => {
    const cart = await tx.cart.findUnique({
      where: { userId: user.id },
      include: { items: true },
    });

    if (!cart) {
      throw new ApiError(404, "NOT_FOUND", "Your cart is empty.");
    }

    const item = cart.items.find((i) => i.dishId === dishId);
    if (!item) {
      throw new ApiError(
        404,
        "NOT_FOUND",
        `Dish "${dishId}" is not in your cart.`,
      );
    }

    if (quantity === 0) {
      await tx.cartItem.delete({ where: { id: item.id } });
      if (cart.items.length === 1) {
        await tx.cart.update({
          where: { id: cart.id },
          data: { restaurantId: null },
        });
      }
    } else {
      await tx.cartItem.update({
        where: { id: item.id },
        data: { quantity },
      });
    }
  });

  return buildCartSummary(user);
}

export async function removeFromCart(
  user: CommerceUser,
  input: { dish_id: string },
): Promise<CartSummary> {
  const dishId = validateDishId(input?.dish_id);

  await db.$transaction(async (tx) => {
    const cart = await tx.cart.findUnique({
      where: { userId: user.id },
      include: { items: true },
    });

    if (!cart) {
      throw new ApiError(404, "NOT_FOUND", "Your cart is empty.");
    }

    const item = cart.items.find((i) => i.dishId === dishId);
    if (!item) {
      throw new ApiError(
        404,
        "NOT_FOUND",
        `Dish "${dishId}" is not in your cart.`,
      );
    }

    await tx.cartItem.delete({ where: { id: item.id } });
    if (cart.items.length === 1) {
      await tx.cart.update({
        where: { id: cart.id },
        data: { restaurantId: null },
      });
    }
  });

  return buildCartSummary(user);
}

export async function clearCart(user: CommerceUser): Promise<CartSummary> {
  await db.$transaction(async (tx) => {
    const cart = await tx.cart.findUnique({
      where: { userId: user.id },
      select: { id: true },
    });
    if (!cart) return;

    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    await tx.cart.update({
      where: { id: cart.id },
      data: { restaurantId: null },
    });
  });

  return emptyCartSummary();
}
