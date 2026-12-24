import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  addToCart,
  clearCart,
  removeFromCart,
  updateCartItem,
  viewCart,
} from "@/lib/commerce/cart";
import { getMenu } from "@/lib/commerce/menu";
import {
  cancelOrder,
  placeOrder,
  previewOrder,
  trackOrder,
} from "@/lib/commerce/orders";
import { searchRestaurants } from "@/lib/commerce/search";
import { db } from "@/lib/db";
import { ApiError, formatErrorBody } from "@/lib/errors";
import type { User } from "@/lib/generated/prisma";
import { toPublicUser } from "@/lib/profile";

type ToolContext = {
  http?: {
    authInfo?: {
      extra?: Record<string, unknown>;
    };
  };
};

function mcpErrorResult(error: unknown) {
  const { body } = formatErrorBody(error);
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: JSON.stringify(body) }],
  };
}

function mcpSuccessResult<T extends Record<string, unknown>>(output: T) {
  return {
    structuredContent: output,
    content: [{ type: "text" as const, text: JSON.stringify(output) }],
  };
}

function resolveIdAlias(
  snake: string | undefined,
  camel: string | undefined,
  snakeName: string,
  camelName: string,
): string {
  if (snake !== undefined && camel !== undefined && snake !== camel) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `Conflicting values provided for ${snakeName} and ${camelName}.`,
    );
  }
  const value = snake ?? camel;
  if (typeof value !== "string" || !value.trim()) {
    throw new ApiError(400, "VALIDATION_ERROR", `${snakeName} is required.`);
  }
  return value.trim();
}

async function loadAuthenticatedUser(ctx: ToolContext): Promise<User> {
  const userId = ctx.http?.authInfo?.extra?.userId;
  if (typeof userId !== "string" || !userId) {
    throw new ApiError(
      401,
      "UNAUTHORIZED",
      "Valid bearer token authentication is required.",
      "Obtain a fresh token via /api/auth/login or /api/eval/token.",
    );
  }

  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) {
    throw new ApiError(
      401,
      "UNAUTHORIZED",
      "Valid bearer token authentication is required.",
      "Obtain a fresh token via /api/auth/login or /api/eval/token.",
    );
  }

  return user;
}

async function runAuthedTool<T extends Record<string, unknown>>(
  ctx: ToolContext,
  fn: (user: User) => Promise<T>,
) {
  try {
    const user = await loadAuthenticatedUser(ctx);
    const result = await fn(user);
    return mcpSuccessResult(result);
  } catch (error) {
    return mcpErrorResult(error);
  }
}

const warningSchema = z.object({
  code: z.string(),
  message: z.string(),
});

const restaurantRefSchema = z.object({
  id: z.string(),
  name: z.string(),
});

const lineItemSchema = z.object({
  dish_id: z.string(),
  name: z.string(),
  quantity: z.number().int(),
  unit_price: z.number().int(),
  line_total: z.number().int(),
});

const cartSummaryOutputSchema = z.object({
  restaurant: restaurantRefSchema.nullable(),
  items: z.array(lineItemSchema),
  items_total: z.number().int(),
  delivery_fee: z.number().int(),
  total: z.number().int(),
  eta_minutes: z.number().int().nullable(),
  warnings: z.array(warningSchema),
});

const orderSummaryShape = {
  order_id: z.string(),
  status: z.string(),
  restaurant: restaurantRefSchema,
  items: z.array(lineItemSchema),
  items_total: z.number().int(),
  delivery_fee: z.number().int(),
  total: z.number().int(),
  eta_minutes: z.number().int(),
  address: z.string(),
  placed_at: z.string(),
};

const whoamiOutputSchema = z.object({
  user_id: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  city: z.string(),
  diet: z.string(),
  allergens: z.array(z.string()),
  default_budget: z.number().int().nullable(),
  is_eval_user: z.boolean(),
});

const searchRestaurantsOutputSchema = z.object({
  restaurants: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      city: z.string(),
      cuisine: z.string(),
      rating: z.number(),
      price_band: z.number().int(),
      is_open: z.boolean(),
      eta_minutes: z.number().int().nullable(),
      distance_km: z.number(),
      safe_dish_count: z.number().int(),
      cheapest_safe_dish: z
        .object({
          id: z.string(),
          name: z.string(),
          price: z.number().int(),
        })
        .nullable(),
    }),
  ),
  count: z.number().int(),
});

const getMenuOutputSchema = z.object({
  restaurant: z.object({
    id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
    rating: z.number(),
    price_band: z.number().int(),
    is_open: z.boolean(),
    open_hours: z.string(),
    distance_km: z.number(),
    eta_minutes: z.number().int().nullable(),
    safe_dish_count: z.number().int(),
  }),
  dishes: z.array(
    z.object({
      id: z.string(),
      restaurant_id: z.string(),
      name: z.string(),
      veg_type: z.string(),
      jain_friendly: z.boolean(),
      spice_level: z.number().int(),
      allergens: z.array(z.string()),
      price: z.number().int(),
      prep_minutes: z.number().int(),
      rating: z.number(),
      is_safe_for_user: z.boolean(),
      unsafe_reasons: z.array(z.string()),
    }),
  ),
  count: z.number().int(),
});

const previewOrderOutputSchema = z.object({
  restaurant: restaurantRefSchema,
  items: z.array(lineItemSchema),
  items_total: z.number().int(),
  delivery_fee: z.number().int(),
  total: z.number().int(),
  eta_minutes: z.number().int(),
  address: z.string().nullable(),
  warnings: z.array(warningSchema),
  requires_acknowledgement: z.boolean(),
  confirmation_id: z.string().nullable(),
  expires_at: z.string().nullable(),
  next_action: z.string(),
});

const placeOrderOutputSchema = z.object({
  ...orderSummaryShape,
  already_placed: z.boolean(),
});

const trackOrderOutputSchema = z.object({
  ...orderSummaryShape,
  status_timeline: z.array(
    z.object({
      status: z.string(),
      at: z.string(),
    }),
  ),
  cancellable: z.boolean(),
});

const cancelOrderOutputSchema = z.object(orderSummaryShape);

export function registerTwiggyTools(server: McpServer) {
  // 1. whoami
  server.registerTool(
    "whoami",
    {
      title: "Who am I",
      description:
        "Return the authenticated Twiggy user's profile. Use this to verify MCP bearer-token authentication.",
      inputSchema: z.object({}),
      outputSchema: whoamiOutputSchema,
    },
    async (_args, ctx) =>
      runAuthedTool(ctx as ToolContext, async (user) => {
        const pub = toPublicUser(user);
        return {
          user_id: pub.id,
          email: pub.email,
          name: pub.name,
          city: pub.city,
          diet: pub.diet,
          allergens: pub.allergens,
          default_budget: pub.default_budget,
          is_eval_user: pub.is_eval_user,
        };
      }),
  );

  // 2. search_restaurants
  server.registerTool(
    "search_restaurants",
    {
      title: "Search restaurants",
      description:
        "Search restaurants matching optional filters. city defaults to the user's profile city; results only count dishes safe for this user's diet and allergens; call get_menu next to see dishes.",
      inputSchema: z.object({
        query: z.string().optional(),
        city: z.string().optional(),
        cuisine: z.string().optional(),
        veg_only: z.boolean().optional(),
        max_dish_price: z.number().int().optional(),
        min_rating: z.number().optional(),
        max_eta_minutes: z.number().int().optional(),
        open_only: z.boolean().optional(),
        sort: z.enum(["rating", "eta", "price"]).optional(),
        limit: z.number().int().optional(),
      }),
      outputSchema: searchRestaurantsOutputSchema,
    },
    async (args, ctx) =>
      runAuthedTool(ctx as ToolContext, async (user) => {
        const res = await searchRestaurants(user, args);
        return { ...res };
      }),
  );

  // 3. get_menu
  server.registerTool(
    "get_menu",
    {
      title: "Get menu",
      description:
        "Fetch a restaurant's menu. every dish is marked is_safe_for_user with unsafe_reasons; never add a dish marked unsafe — add_to_cart will block it in code anyway.",
      inputSchema: z.object({
        restaurant_id: z.string().optional(),
        restaurantId: z.string().optional(),
        safe_only: z.boolean().optional(),
        max_price: z.number().int().optional(),
        max_spice: z.number().int().optional(),
        query: z.string().optional(),
      }),
      outputSchema: getMenuOutputSchema,
    },
    async (args, ctx) =>
      runAuthedTool(ctx as ToolContext, async (user) => {
        const restaurantId = resolveIdAlias(
          args.restaurant_id,
          args.restaurantId,
          "restaurant_id",
          "restaurantId",
        );
        const res = await getMenu(user, {
          restaurant_id: restaurantId,
          safe_only: args.safe_only,
          max_price: args.max_price,
          max_spice: args.max_spice,
          query: args.query,
        });
        return { ...res };
      }),
  );

  // 4. add_to_cart
  server.registerTool(
    "add_to_cart",
    {
      title: "Add to cart",
      description:
        "Add a safe dish to the user's cart. one restaurant per cart; closed restaurant, diet and allergen violations are hard-blocked by the backend.",
      inputSchema: z.object({
        dish_id: z.string().optional(),
        dishId: z.string().optional(),
        quantity: z.number().int().optional(),
      }),
      outputSchema: cartSummaryOutputSchema,
    },
    async (args, ctx) =>
      runAuthedTool(ctx as ToolContext, async (user) => {
        const dishId = resolveIdAlias(
          args.dish_id,
          args.dishId,
          "dish_id",
          "dishId",
        );
        const res = await addToCart(user, {
          dish_id: dishId,
          quantity: args.quantity,
        });
        return { ...res };
      }),
  );

  // 5. update_cart_item
  server.registerTool(
    "update_cart_item",
    {
      title: "Update cart item",
      description:
        "Set the exact quantity of a dish already in the cart. Quantity 0 removes the line.",
      inputSchema: z.object({
        dish_id: z.string().optional(),
        dishId: z.string().optional(),
        quantity: z.number().int(),
      }),
      outputSchema: cartSummaryOutputSchema,
    },
    async (args, ctx) =>
      runAuthedTool(ctx as ToolContext, async (user) => {
        const dishId = resolveIdAlias(
          args.dish_id,
          args.dishId,
          "dish_id",
          "dishId",
        );
        const res = await updateCartItem(user, {
          dish_id: dishId,
          quantity: args.quantity,
        });
        return { ...res };
      }),
  );

  // 6. remove_from_cart
  server.registerTool(
    "remove_from_cart",
    {
      title: "Remove from cart",
      description:
        "Remove a single dish line from the user's cart and return the updated cart summary.",
      inputSchema: z.object({
        dish_id: z.string().optional(),
        dishId: z.string().optional(),
      }),
      outputSchema: cartSummaryOutputSchema,
    },
    async (args, ctx) =>
      runAuthedTool(ctx as ToolContext, async (user) => {
        const dishId = resolveIdAlias(
          args.dish_id,
          args.dishId,
          "dish_id",
          "dishId",
        );
        const res = await removeFromCart(user, { dish_id: dishId });
        return { ...res };
      }),
  );

  // 7. clear_cart
  server.registerTool(
    "clear_cart",
    {
      title: "Clear cart",
      description:
        "Remove all items from the user's cart so items can be ordered from another restaurant.",
      inputSchema: z.object({}),
      outputSchema: cartSummaryOutputSchema,
    },
    async (_args, ctx) =>
      runAuthedTool(ctx as ToolContext, async (user) => {
        const res = await clearCart(user);
        return { ...res };
      }),
  );

  // 8. view_cart
  server.registerTool(
    "view_cart",
    {
      title: "View cart",
      description:
        "Return the user's current cart, itemized totals, delivery fee, ETA, and any budget warnings.",
      inputSchema: z.object({}),
      outputSchema: cartSummaryOutputSchema,
    },
    async (_args, ctx) =>
      runAuthedTool(ctx as ToolContext, async (user) => {
        const res = await viewCart(user);
        return { ...res };
      }),
  );

  // 9. preview_order
  server.registerTool(
    "preview_order",
    {
      title: "Preview order",
      description:
        "Preview the order bill and enforce warnings before placing. Two-step flow: preview first and show the user the full bill; if requires_acknowledgement is true there is NO confirmation_id — ask the user, then preview again with acknowledge_warnings: true; only a preview with a confirmation_id can be placed, within 10 minutes.",
      inputSchema: z.object({
        max_total: z.number().int().optional(),
        acknowledge_warnings: z.boolean().optional(),
        address: z.string().optional(),
      }),
      outputSchema: previewOrderOutputSchema,
    },
    async (args, ctx) =>
      runAuthedTool(ctx as ToolContext, async (user) => {
        const res = await previewOrder(user, args);
        return { ...res };
      }),
  );

  // 10. place_order
  server.registerTool(
    "place_order",
    {
      title: "Place order",
      description:
        "Place an order using a valid confirmation_id. Requires the confirmation_id from preview_order; never place without the user approving the previewed bill; retrying with the same confirmation_id is safe and returns already_placed: true instead of a duplicate order.",
      inputSchema: z.object({
        confirmation_id: z.string().optional(),
        confirmationId: z.string().optional(),
      }),
      outputSchema: placeOrderOutputSchema,
    },
    async (args, ctx) =>
      runAuthedTool(ctx as ToolContext, async (user) => {
        const confirmationId = resolveIdAlias(
          args.confirmation_id,
          args.confirmationId,
          "confirmation_id",
          "confirmationId",
        );
        const res = await placeOrder(user, { confirmation_id: confirmationId });
        return { ...res };
      }),
  );

  // 11. track_order
  server.registerTool(
    "track_order",
    {
      title: "Track order",
      description:
        "Return the current simulated status, timeline, and cancellability of one of the user's orders.",
      inputSchema: z.object({
        order_id: z.string().optional(),
        orderId: z.string().optional(),
      }),
      outputSchema: trackOrderOutputSchema,
    },
    async (args, ctx) =>
      runAuthedTool(ctx as ToolContext, async (user) => {
        const orderId = resolveIdAlias(
          args.order_id,
          args.orderId,
          "order_id",
          "orderId",
        );
        const res = await trackOrder(user, { order_id: orderId });
        return { ...res };
      }),
  );

  // 12. cancel_order
  server.registerTool(
    "cancel_order",
    {
      title: "Cancel order",
      description:
        "Cancel an order owned by the authenticated user. Cancellation only works before preparation starts; the backend returns ORDER_NOT_CANCELLABLE otherwise.",
      inputSchema: z.object({
        order_id: z.string().optional(),
        orderId: z.string().optional(),
      }),
      outputSchema: cancelOrderOutputSchema,
    },
    async (args, ctx) =>
      runAuthedTool(ctx as ToolContext, async (user) => {
        const orderId = resolveIdAlias(
          args.order_id,
          args.orderId,
          "order_id",
          "orderId",
        );
        const res = await cancelOrder(user, { order_id: orderId });
        return { ...res };
      }),
  );
}
