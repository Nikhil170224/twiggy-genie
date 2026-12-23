import { db } from "@/lib/db";
import { ApiError } from "@/lib/errors";
import { normalizeCity } from "@/lib/profile";
import { distanceKm, etaMinutesFor, userCoordinates } from "@/lib/commerce/eta";
import { type CommerceUser, getDishSafety } from "@/lib/commerce/guardrails";

export type SearchSort = "rating" | "eta" | "price";

export interface SearchRestaurantsInput {
  query?: string;
  city?: string;
  cuisine?: string;
  veg_only?: boolean;
  max_dish_price?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  open_only?: boolean;
  sort?: SearchSort;
  limit?: number;
}

export interface SearchRestaurantResult {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  price_band: number;
  is_open: boolean;
  eta_minutes: number | null;
  distance_km: number;
  safe_dish_count: number;
  cheapest_safe_dish: { id: string; name: string; price: number } | null;
}

export interface SearchRestaurantsResponse {
  restaurants: SearchRestaurantResult[];
  count: number;
}

function validateOptionalString(
  value: unknown,
  field: string,
  maxLength: number,
): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new ApiError(400, "VALIDATION_ERROR", `${field} must be a string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `${field} must be at most ${maxLength} characters.`,
    );
  }
  return trimmed || undefined;
}

function validateOptionalBoolean(
  value: unknown,
  field: string,
  defaultValue: boolean,
): boolean {
  if (value === undefined || value === null) return defaultValue;
  if (typeof value !== "boolean") {
    throw new ApiError(400, "VALIDATION_ERROR", `${field} must be a boolean.`);
  }
  return value;
}

function validateOptionalPositiveInt(
  value: unknown,
  field: string,
): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `${field} must be a positive integer.`,
    );
  }
  return value;
}

function validateOptionalRating(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 5
  ) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "min_rating must be a number between 0 and 5.",
    );
  }
  return value;
}

function validateSort(value: unknown): SearchSort {
  if (value === undefined || value === null) return "rating";
  if (value === "rating" || value === "eta" || value === "price") {
    return value;
  }
  throw new ApiError(
    400,
    "VALIDATION_ERROR",
    'sort must be one of "rating", "eta", or "price".',
  );
}

function validateLimit(value: unknown): number {
  if (value === undefined || value === null) return 10;
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new ApiError(400, "VALIDATION_ERROR", "limit must be an integer.");
  }
  return Math.min(20, Math.max(1, value));
}

function compareNullableAsc(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
}

export async function searchRestaurants(
  user: CommerceUser,
  input: SearchRestaurantsInput = {},
): Promise<SearchRestaurantsResponse> {
  const query = validateOptionalString(input.query, "query", 100);
  const cuisine = validateOptionalString(input.cuisine, "cuisine", 100);
  const city =
    input.city !== undefined && input.city !== null
      ? normalizeCity(input.city)
      : normalizeCity(user.city);
  const vegOnly = validateOptionalBoolean(input.veg_only, "veg_only", false);
  const openOnly = validateOptionalBoolean(input.open_only, "open_only", true);
  const maxDishPrice = validateOptionalPositiveInt(
    input.max_dish_price,
    "max_dish_price",
  );
  const minRating = validateOptionalRating(input.min_rating);
  const maxEtaMinutes = validateOptionalPositiveInt(
    input.max_eta_minutes,
    "max_eta_minutes",
  );
  const sort = validateSort(input.sort);
  const limit = validateLimit(input.limit);

  const rawRestaurants = await db.restaurant.findMany({
    where: {
      city,
      ...(openOnly ? { isOpen: true } : {}),
      ...(cuisine
        ? { cuisine: { equals: cuisine, mode: "insensitive" as const } }
        : {}),
      ...(minRating !== undefined ? { rating: { gte: minRating } } : {}),
    },
    select: {
      id: true,
      name: true,
      city: true,
      cuisine: true,
      rating: true,
      priceBand: true,
      isOpen: true,
      lat: true,
      lng: true,
      dishes: {
        select: {
          id: true,
          name: true,
          vegType: true,
          jainFriendly: true,
          allergens: true,
          price: true,
          prepMinutes: true,
        },
      },
    },
  });

  const userCoords = userCoordinates(user);
  const queryLower = query?.toLowerCase();

  const results: SearchRestaurantResult[] = [];

  for (const r of rawRestaurants) {
    const safeDishes = r.dishes.filter(
      (d) => getDishSafety(user, d).is_safe_for_user,
    );

    const safeDishCount = safeDishes.length;

    let cheapestSafeDish: { id: string; name: string; price: number } | null =
      null;
    let fastestPrepMinutes: number | null = null;

    for (const d of safeDishes) {
      if (cheapestSafeDish === null || d.price < cheapestSafeDish.price) {
        cheapestSafeDish = { id: d.id, name: d.name, price: d.price };
      }
      if (fastestPrepMinutes === null || d.prepMinutes < fastestPrepMinutes) {
        fastestPrepMinutes = d.prepMinutes;
      }
    }

    const distKm = distanceKm(userCoords.lat, userCoords.lng, r.lat, r.lng);
    const eta =
      fastestPrepMinutes !== null
        ? etaMinutesFor(user, r, fastestPrepMinutes)
        : null;

    if (vegOnly && safeDishCount < 1) continue;
    if (
      maxDishPrice !== undefined &&
      (cheapestSafeDish === null || cheapestSafeDish.price > maxDishPrice)
    ) {
      continue;
    }
    if (maxEtaMinutes !== undefined && (eta === null || eta > maxEtaMinutes)) {
      continue;
    }
    if (queryLower) {
      const nameHit = r.name.toLowerCase().includes(queryLower);
      const cuisineHit = r.cuisine.toLowerCase().includes(queryLower);
      const dishHit = safeDishes.some((d) =>
        d.name.toLowerCase().includes(queryLower),
      );
      if (!nameHit && !cuisineHit && !dishHit) continue;
    }

    results.push({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      rating: r.rating,
      price_band: r.priceBand,
      is_open: r.isOpen,
      eta_minutes: eta,
      distance_km: distKm,
      safe_dish_count: safeDishCount,
      cheapest_safe_dish: cheapestSafeDish,
    });
  }

  results.sort((a, b) => {
    if (sort === "eta") {
      return (
        compareNullableAsc(a.eta_minutes, b.eta_minutes) ||
        b.rating - a.rating ||
        a.name.localeCompare(b.name)
      );
    }
    if (sort === "price") {
      return (
        compareNullableAsc(
          a.cheapest_safe_dish?.price ?? null,
          b.cheapest_safe_dish?.price ?? null,
        ) ||
        b.rating - a.rating ||
        a.name.localeCompare(b.name)
      );
    }
    return (
      b.rating - a.rating ||
      compareNullableAsc(a.eta_minutes, b.eta_minutes) ||
      a.name.localeCompare(b.name)
    );
  });

  const limited = results.slice(0, limit);
  return {
    restaurants: limited,
    count: limited.length,
  };
}
