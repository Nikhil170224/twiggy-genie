import { ApiError } from "@/lib/errors";
import type { User } from "@/lib/generated/prisma";

export const CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;

export type City = (typeof CITIES)[number];

export const CITY_CENTRES: Record<City, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

const DIET_MAP: Record<string, string> = {
  veg: "veg",
  vegetarian: "veg",
  jain: "jain",
  eggetarian: "eggetarian",
  egg: "eggetarian",
  nonveg: "nonveg",
  "non-veg": "nonveg",
  non_vegetarian: "nonveg",
  "non-vegetarian": "nonveg",
};

const ALLERGEN_SYNONYMS: Record<string, string> = {
  peanuts: "peanut",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  milk: "dairy",
  wheat: "gluten",
  soya: "soy",
  almond: "tree_nut",
  almonds: "tree_nut",
  cashew: "tree_nut",
  cashews: "tree_nut",
};

export function normalizeDiet(value: unknown): string {
  if (typeof value !== "string") {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Invalid diet. Valid values: veg, jain, eggetarian, nonveg.",
    );
  }
  const normalized = DIET_MAP[value.trim().toLowerCase()];
  if (!normalized) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Invalid diet. Valid values: veg, jain, eggetarian, nonveg.",
    );
  }
  return normalized;
}

export function normalizeCity(value: unknown): City {
  if (typeof value !== "string") {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `Invalid city. Valid cities: ${CITIES.join(", ")}.`,
    );
  }
  const needle = value.trim().toLowerCase();
  const match = CITIES.find((c) => c.toLowerCase() === needle);
  if (!match) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `Invalid city. Valid cities: ${CITIES.join(", ")}.`,
    );
  }
  return match;
}

export function normalizeAllergens(value: unknown): string[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Allergens must be an array of strings.",
    );
  }

  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of value) {
    const cleaned = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (!cleaned) continue;
    const canonical = ALLERGEN_SYNONYMS[cleaned] ?? cleaned;
    if (!seen.has(canonical)) {
      seen.add(canonical);
      result.push(canonical);
    }
  }

  return result;
}

export function normalizeBudget(value: unknown): number | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > 100000
  ) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Budget must be an integer between 1 and 100000 rupees.",
    );
  }
  return value;
}

function normalizeOptionalString(
  value: unknown,
  field: string,
  maxLength: number,
): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== "string") {
    throw new ApiError(400, "VALIDATION_ERROR", `${field} must be a string.`);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.length > maxLength) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `${field} must be at most ${maxLength} characters.`,
    );
  }
  return trimmed;
}

function normalizeCoord(
  value: unknown,
  field: "lat" | "lng",
  min: number,
  max: number,
): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  ) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `${field} must be a number between ${min} and ${max}.`,
    );
  }
  return value;
}

export interface ParsedProfileInput {
  name?: string | null;
  city?: City;
  diet?: string;
  allergens?: string[];
  address?: string | null;
  defaultBudget?: number | null;
  lat?: number;
  lng?: number;
}

export function parseProfileInput(
  body: Record<string, unknown>,
  options: { partial: boolean },
): ParsedProfileInput {
  const hasKey = (key: string) =>
    Object.prototype.hasOwnProperty.call(body, key);

  const hasLat = hasKey("lat") && body.lat !== undefined && body.lat !== null;
  const hasLng = hasKey("lng") && body.lng !== undefined && body.lng !== null;

  if (options.partial) {
    const out: ParsedProfileInput = {};

    if (hasKey("name")) {
      out.name = normalizeOptionalString(body.name, "name", 120);
    }
    if (hasKey("city") && body.city !== undefined) {
      out.city = normalizeCity(body.city);
      if (!hasLat && !hasLng) {
        const centre = CITY_CENTRES[out.city];
        out.lat = centre.lat;
        out.lng = centre.lng;
      }
    }
    if (hasKey("diet") && body.diet !== undefined) {
      out.diet = normalizeDiet(body.diet);
    }
    if (hasKey("allergens") && body.allergens !== undefined) {
      out.allergens = normalizeAllergens(body.allergens);
    }
    if (hasKey("address")) {
      out.address = normalizeOptionalString(body.address, "address", 300);
    }
    if (hasKey("default_budget")) {
      out.defaultBudget = normalizeBudget(body.default_budget);
    } else if (hasKey("budget")) {
      out.defaultBudget = normalizeBudget(body.budget);
    }
    if (hasLat) {
      out.lat = normalizeCoord(body.lat, "lat", -90, 90);
    }
    if (hasLng) {
      out.lng = normalizeCoord(body.lng, "lng", -180, 180);
    }

    return out;
  }

  const city =
    hasKey("city") && body.city !== undefined && body.city !== null && body.city !== ""
      ? normalizeCity(body.city)
      : "Delhi";

  const centre = CITY_CENTRES[city];
  const diet =
    hasKey("diet") && body.diet !== undefined && body.diet !== null && body.diet !== ""
      ? normalizeDiet(body.diet)
      : "nonveg";

  const budgetRaw = hasKey("default_budget") ? body.default_budget : body.budget;

  return {
    name: hasKey("name") ? normalizeOptionalString(body.name, "name", 120) : null,
    city,
    diet,
    allergens: hasKey("allergens") ? normalizeAllergens(body.allergens) : [],
    address: hasKey("address")
      ? normalizeOptionalString(body.address, "address", 300)
      : null,
    defaultBudget: normalizeBudget(budgetRaw),
    lat: hasLat ? normalizeCoord(body.lat, "lat", -90, 90) : centre.lat,
    lng: hasLng ? normalizeCoord(body.lng, "lng", -180, 180) : centre.lng,
  };
}

export interface PublicUser {
  id: string;
  email: string;
  name: string | null;
  city: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
  diet: string;
  allergens: string[];
  default_budget: number | null;
  is_eval_user: boolean;
  created_at: Date;
}

export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name === "" ? null : user.name,
    city: user.city,
    address: user.address,
    lat: user.lat,
    lng: user.lng,
    diet: user.diet,
    allergens: user.allergens,
    default_budget: user.defaultBudget,
    is_eval_user: user.isEvalUser,
    created_at: user.createdAt,
  };
}

export async function readJsonObject(
  request: Request,
): Promise<Record<string, unknown>> {
  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Request body must be a valid JSON object.",
    );
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Request body must be a JSON object.",
    );
  }
  return parsed as Record<string, unknown>;
}

export async function readOptionalJsonObject(
  request: Request,
): Promise<Record<string, unknown>> {
  let text: string;
  try {
    text = await request.text();
  } catch {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Request body could not be read.",
    );
  }
  if (!text.trim()) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Request body must be a valid JSON object.",
    );
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Request body must be a JSON object.",
    );
  }
  return parsed as Record<string, unknown>;
}
