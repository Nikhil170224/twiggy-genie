import { ApiError } from "@/lib/errors";
import { normalizeAllergens, normalizeDiet } from "@/lib/profile";

export interface CommerceUser {
  id: string;
  city: string;
  diet: string;
  allergens: string[];
  lat: number | null;
  lng: number | null;
  defaultBudget: number | null;
}

export interface DishSafetyInput {
  name: string;
  vegType: string;
  jainFriendly: boolean;
  allergens: string[];
}

export interface DishSafetyResult {
  is_safe_for_user: boolean;
  unsafe_reasons: string[];
}

const ALLERGEN_KEYWORDS: Record<string, string[]> = {
  peanut: ["peanut", "groundnut"],
  tree_nut: [
    "almond",
    "cashew",
    "walnut",
    "pistachio",
    "hazelnut",
    "pecan",
    "macadamia",
    "brazil nut",
    "pine nut",
  ],
  dairy: [
    "milk",
    "cheese",
    "paneer",
    "butter",
    "cream",
    "curd",
    "yogurt",
    "yoghurt",
    "ghee",
    "whey",
    "mozzarella",
    "parmesan",
    "cheddar",
  ],
  gluten: [
    "wheat",
    "maida",
    "bread",
    "bun",
    "pasta",
    "pizza",
    "burger",
    "sandwich",
    "cake",
    "biscuit",
    "cookie",
    "flour",
    "roti",
    "naan",
    "paratha",
    "semolina",
    "barley",
    "rye",
  ],
  soy: ["soy", "soya", "tofu", "edamame", "miso"],
  egg: ["egg", "omelette", "omelet", "mayonnaise", "mayo"],
  shellfish: [
    "prawn",
    "shrimp",
    "crab",
    "lobster",
    "clam",
    "mussel",
    "oyster",
    "scallop",
    "squid",
    "calamari",
  ],
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesKeyword(dishName: string, keyword: string): boolean {
  const words = keyword.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return false;
  const phrase = words.map(escapeRegExp).join("\\s+");
  const pattern = new RegExp(`\\b${phrase}s?\\b`, "i");
  return pattern.test(dishName);
}

function isDietAllowed(
  userDiet: string,
  vegType: string,
  jainFriendly: boolean,
): boolean {
  const normalizedVegType = vegType.trim().toLowerCase();

  switch (userDiet) {
    case "veg":
      return normalizedVegType === "veg";
    case "jain":
      return normalizedVegType === "veg" && jainFriendly === true;
    case "eggetarian":
      return normalizedVegType === "veg" || normalizedVegType === "egg";
    case "nonveg":
      return (
        normalizedVegType === "veg" ||
        normalizedVegType === "egg" ||
        normalizedVegType === "nonveg"
      );
    default:
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Invalid diet. Valid values: veg, jain, eggetarian, nonveg.",
      );
  }
}

export function getDishSafety(
  user: Pick<CommerceUser, "diet" | "allergens">,
  dish: DishSafetyInput,
): DishSafetyResult {
  const diet = normalizeDiet(user.diet);
  const userAllergens = normalizeAllergens(user.allergens);
  const dishAllergens = new Set(normalizeAllergens(dish.allergens));

  const reasons: string[] = [];

  if (!isDietAllowed(diet, dish.vegType, dish.jainFriendly)) {
    reasons.push("DIET_VIOLATION");
  }

  for (const allergen of userAllergens) {
    const listedMatch = dishAllergens.has(allergen);
    const keywords = ALLERGEN_KEYWORDS[allergen] ?? [
      allergen.replace(/_/g, " "),
    ];
    const nameMatch = keywords.some((kw) => matchesKeyword(dish.name, kw));

    if (listedMatch || nameMatch) {
      reasons.push(`ALLERGEN_VIOLATION:${allergen}`);
    }
  }

  return {
    is_safe_for_user: reasons.length === 0,
    unsafe_reasons: reasons,
  };
}

export function assertDishSafeForUser(
  user: Pick<CommerceUser, "diet" | "allergens">,
  dish: DishSafetyInput,
): void {
  const safety = getDishSafety(user, dish);
  if (safety.is_safe_for_user) {
    return;
  }

  if (safety.unsafe_reasons.includes("DIET_VIOLATION")) {
    throw new ApiError(
      422,
      "DIET_VIOLATION",
      `"${dish.name}" was not added because it violates your ${normalizeDiet(user.diet)} diet.`,
      "Choose a safe dish from get_menu.",
    );
  }

  const allergenReasons = safety.unsafe_reasons
    .filter((r) => r.startsWith("ALLERGEN_VIOLATION:"))
    .map((r) => r.slice("ALLERGEN_VIOLATION:".length));

  throw new ApiError(
    422,
    "ALLERGEN_VIOLATION",
    `"${dish.name}" was not added because it may contain allergen(s): ${allergenReasons.join(", ")}.`,
    "Choose a safe dish from get_menu.",
  );
}
