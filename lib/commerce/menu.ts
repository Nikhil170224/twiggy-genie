import { db } from "@/lib/db";
import { ApiError } from "@/lib/errors";
import { distanceKm, etaMinutesFor, userCoordinates } from "@/lib/commerce/eta";
import { type CommerceUser, getDishSafety } from "@/lib/commerce/guardrails";

export interface GetMenuInput {
  restaurant_id: string;
  safe_only?: boolean;
  max_price?: number;
  max_spice?: number;
  query?: string;
}

export interface MenuDishResult {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  is_safe_for_user: boolean;
  unsafe_reasons: string[];
}

export interface GetMenuResponse {
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    rating: number;
    price_band: number;
    is_open: boolean;
    open_hours: string;
    distance_km: number;
    eta_minutes: number | null;
    safe_dish_count: number;
  };
  dishes: MenuDishResult[];
  count: number;
}

export async function getMenu(
  user: CommerceUser,
  input: GetMenuInput,
): Promise<GetMenuResponse> {
  if (
    typeof input?.restaurant_id !== "string" ||
    !input.restaurant_id.trim()
  ) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "restaurant_id must be a non-empty string.",
    );
  }
  const restaurantId = input.restaurant_id.trim();

  if (input.safe_only !== undefined && typeof input.safe_only !== "boolean") {
    throw new ApiError(400, "VALIDATION_ERROR", "safe_only must be a boolean.");
  }
  const safeOnly = input.safe_only ?? false;

  if (
    input.max_price !== undefined &&
    input.max_price !== null &&
    (typeof input.max_price !== "number" ||
      !Number.isInteger(input.max_price) ||
      input.max_price < 1)
  ) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "max_price must be a positive integer.",
    );
  }
  const maxPrice = input.max_price ?? undefined;

  if (
    input.max_spice !== undefined &&
    input.max_spice !== null &&
    (typeof input.max_spice !== "number" ||
      !Number.isInteger(input.max_spice) ||
      input.max_spice < 1 ||
      input.max_spice > 5)
  ) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "max_spice must be an integer between 1 and 5.",
    );
  }
  const maxSpice = input.max_spice ?? undefined;

  let queryLower: string | undefined;
  if (input.query !== undefined && input.query !== null) {
    if (typeof input.query !== "string") {
      throw new ApiError(400, "VALIDATION_ERROR", "query must be a string.");
    }
    const trimmed = input.query.trim();
    if (trimmed.length > 100) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "query must be at most 100 characters.",
      );
    }
    queryLower = trimmed ? trimmed.toLowerCase() : undefined;
  }

  const restaurant = await db.restaurant.findUnique({
    where: { id: restaurantId },
    select: {
      id: true,
      name: true,
      city: true,
      cuisine: true,
      rating: true,
      priceBand: true,
      isOpen: true,
      openHours: true,
      lat: true,
      lng: true,
      dishes: {
        select: {
          id: true,
          restaurantId: true,
          name: true,
          vegType: true,
          jainFriendly: true,
          spiceLevel: true,
          allergens: true,
          price: true,
          prepMinutes: true,
          rating: true,
        },
      },
    },
  });

  if (!restaurant) {
    throw new ApiError(
      404,
      "NOT_FOUND",
      `Restaurant "${restaurantId}" was not found.`,
      "Call search_restaurants first to find a valid restaurant id.",
    );
  }

  let safeDishCount = 0;
  let fastestPrepMinutes: number | null = null;

  const markedDishes: MenuDishResult[] = restaurant.dishes.map((d) => {
    const safety = getDishSafety(user, d);
    if (safety.is_safe_for_user) {
      safeDishCount += 1;
      if (fastestPrepMinutes === null || d.prepMinutes < fastestPrepMinutes) {
        fastestPrepMinutes = d.prepMinutes;
      }
    }

    return {
      id: d.id,
      restaurant_id: d.restaurantId,
      name: d.name,
      veg_type: d.vegType,
      jain_friendly: d.jainFriendly,
      spice_level: d.spiceLevel,
      allergens: d.allergens,
      price: d.price,
      prep_minutes: d.prepMinutes,
      rating: d.rating,
      is_safe_for_user: safety.is_safe_for_user,
      unsafe_reasons: safety.unsafe_reasons,
    };
  });

  const userCoords = userCoordinates(user);
  const distKm = distanceKm(
    userCoords.lat,
    userCoords.lng,
    restaurant.lat,
    restaurant.lng,
  );
  const restaurantEta =
    fastestPrepMinutes !== null
      ? etaMinutesFor(user, restaurant, fastestPrepMinutes)
      : null;

  const filtered = markedDishes.filter((d) => {
    if (safeOnly && !d.is_safe_for_user) return false;
    if (maxPrice !== undefined && d.price > maxPrice) return false;
    if (maxSpice !== undefined && d.spice_level > maxSpice) return false;
    if (queryLower && !d.name.toLowerCase().includes(queryLower)) return false;
    return true;
  });

  filtered.sort((a, b) => {
    if (a.is_safe_for_user !== b.is_safe_for_user) {
      return a.is_safe_for_user ? -1 : 1;
    }
    return (
      b.rating - a.rating ||
      a.price - b.price ||
      a.name.localeCompare(b.name)
    );
  });

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      rating: restaurant.rating,
      price_band: restaurant.priceBand,
      is_open: restaurant.isOpen,
      open_hours: restaurant.openHours,
      distance_km: distKm,
      eta_minutes: restaurantEta,
      safe_dish_count: safeDishCount,
    },
    dishes: filtered,
    count: filtered.length,
  };
}
