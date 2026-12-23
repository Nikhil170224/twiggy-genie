import "dotenv/config";
import { randomUUID } from "node:crypto";
import {
  addToCart,
  clearCart,
  removeFromCart,
  updateCartItem,
  viewCart,
} from "../lib/commerce/cart";
import { distanceKm, travelMinutes } from "../lib/commerce/eta";
import { getDishSafety } from "../lib/commerce/guardrails";
import { getMenu } from "../lib/commerce/menu";
import { deliveryFeeFor } from "../lib/commerce/money";
import { searchRestaurants } from "../lib/commerce/search";
import { db } from "../lib/db";
import { ApiError } from "../lib/errors";

function pass(label: string, detail?: string) {
  console.log(`PASS ${label}${detail ? ` (${detail})` : ""}`);
}

function fail(label: string, err: unknown) {
  if (err instanceof ApiError) {
    console.error(`FAIL ${label} [${err.code}] ${err.message}`);
  } else if (err instanceof Error) {
    console.error(`FAIL ${label} ${err.message}`);
  } else {
    console.error(`FAIL ${label} ${String(err)}`);
  }
  process.exitCode = 1;
}

function skip(label: string, reason: string) {
  console.log(`SKIP ${label} (${reason})`);
}

function assert(cond: boolean, message: string) {
  if (!cond) throw new Error(message);
}

async function expectApiError(
  fn: () => Promise<unknown>,
  allowedCodes: string[],
): Promise<string> {
  try {
    await fn();
    throw new Error(`Expected ApiError(${allowedCodes.join("|")}) but succeeded.`);
  } catch (err) {
    if (err instanceof ApiError && allowedCodes.includes(err.code)) {
      return err.code;
    }
    throw err;
  }
}

async function main() {
  const suffix = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const mainEmail = `phase3-main-${suffix}@internal.twiggy.local`;
  const secondEmail = `phase3-second-${suffix}@internal.twiggy.local`;

  let mainUserId: string | null = null;
  let secondUserId: string | null = null;

  try {
    const mainUser = await db.user.create({
      data: {
        email: mainEmail,
        passwordHash: null,
        name: "Phase 3 Main",
        city: "Delhi",
        address: "Connaught Place, Delhi",
        lat: 28.6139,
        lng: 77.209,
        diet: "veg",
        allergens: ["peanut"],
        defaultBudget: 500,
        isEvalUser: true,
      },
    });
    mainUserId = mainUser.id;

    const secondUser = await db.user.create({
      data: {
        email: secondEmail,
        passwordHash: null,
        name: "Phase 3 Second",
        city: "Delhi",
        address: "Connaught Place, Delhi",
        lat: 28.6139,
        lng: 77.209,
        diet: "veg",
        allergens: [],
        defaultBudget: 500,
        isEvalUser: true,
      },
    });
    secondUserId = secondUser.id;

    // 1. Money boundaries
    try {
      assert(deliveryFeeFor(0) === 0, "deliveryFeeFor(0) should be 0");
      assert(deliveryFeeFor(498) === 30, "deliveryFeeFor(498) should be 30");
      assert(deliveryFeeFor(499) === 0, "deliveryFeeFor(499) should be 0");
      pass("1. Money boundaries");
    } catch (err) {
      fail("1. Money boundaries", err);
    }

    // 2. ETA helpers
    try {
      const zeroDist = distanceKm(28.6139, 77.209, 28.6139, 77.209);
      assert(zeroDist === 0, `Expected 0 km, got ${zeroDist}`);
      assert(travelMinutes(0) === 0, "Expected 0 travel minutes");

      const nonZeroDist = distanceKm(28.6139, 77.209, 28.7041, 77.1025);
      assert(nonZeroDist > 0, "Expected non-zero distance");
      assert(
        Math.round(nonZeroDist * 10) / 10 === nonZeroDist,
        "Distance should be rounded to 1 decimal",
      );
      assert(
        travelMinutes(nonZeroDist) === Math.ceil(nonZeroDist * 3),
        "Travel minutes mismatch",
      );
      pass("2. ETA helpers", `${nonZeroDist} km`);
    } catch (err) {
      fail("2. ETA helpers", err);
    }

    // 3. Diet matrix
    try {
      assert(
        !getDishSafety(
          { diet: "veg", allergens: [] },
          { name: "Boiled Egg", vegType: "egg", jainFriendly: false, allergens: [] },
        ).is_safe_for_user,
        "veg should reject egg",
      );
      assert(
        !getDishSafety(
          { diet: "veg", allergens: [] },
          { name: "Chicken Curry", vegType: "nonveg", jainFriendly: false, allergens: [] },
        ).is_safe_for_user,
        "veg should reject nonveg",
      );
      assert(
        !getDishSafety(
          { diet: "jain", allergens: [] },
          { name: "Aloo Curry", vegType: "veg", jainFriendly: false, allergens: [] },
        ).is_safe_for_user,
        "jain should reject non-jain veg",
      );
      assert(
        getDishSafety(
          { diet: "eggetarian", allergens: [] },
          { name: "Boiled Egg", vegType: "egg", jainFriendly: false, allergens: [] },
        ).is_safe_for_user,
        "eggetarian should accept egg",
      );
      assert(
        getDishSafety(
          { diet: "nonveg", allergens: [] },
          { name: "Chicken Curry", vegType: "nonveg", jainFriendly: false, allergens: [] },
        ).is_safe_for_user,
        "nonveg should accept nonveg",
      );
      pass("3. Diet matrix");
    } catch (err) {
      fail("3. Diet matrix", err);
    }

    // 4. Allergen keyword safety net
    try {
      assert(
        !getDishSafety(
          { diet: "veg", allergens: ["dairy"] },
          { name: "Shahi Paneer", vegType: "veg", jainFriendly: false, allergens: [] },
        ).is_safe_for_user,
        "dairy should reject Paneer by name",
      );
      assert(
        !getDishSafety(
          { diet: "nonveg", allergens: ["shellfish"] },
          { name: "Crispy Prawn Fry", vegType: "nonveg", jainFriendly: false, allergens: [] },
        ).is_safe_for_user,
        "shellfish should reject Prawn by name",
      );
      assert(
        getDishSafety(
          { diet: "veg", allergens: ["egg"] },
          { name: "Veggie Delight Bowl", vegType: "veg", jainFriendly: false, allergens: [] },
        ).is_safe_for_user,
        "egg must not match veggie",
      );
      pass("4. Allergen keyword safety net");
    } catch (err) {
      fail("4. Allergen keyword safety net", err);
    }

    // 5. searchRestaurants default
    let defaultResults: Awaited<ReturnType<typeof searchRestaurants>> | null =
      null;
    try {
      defaultResults = await searchRestaurants(mainUser, {});
      assert(
        defaultResults.count >= 1 && defaultResults.count <= 10,
        `Expected 1..10 results, got ${defaultResults.count}`,
      );
      for (const r of defaultResults.restaurants) {
        assert(r.city === "Delhi" && r.is_open, "Expected open Delhi restaurant");
        assert(!("description" in r), "description must not be returned");
        assert("eta_minutes" in r, "Missing eta_minutes");
        assert("distance_km" in r, "Missing distance_km");
        assert("safe_dish_count" in r, "Missing safe_dish_count");
        assert("cheapest_safe_dish" in r, "Missing cheapest_safe_dish");
      }
      pass("5. searchRestaurants default", `${defaultResults.count} results`);
    } catch (err) {
      fail("5. searchRestaurants default", err);
    }

    // 6. searchRestaurants filters + sort eta
    try {
      const res = await searchRestaurants(mainUser, {
        veg_only: true,
        max_dish_price: 300,
        min_rating: 0,
        max_eta_minutes: 120,
        sort: "eta",
        limit: 5,
      });
      assert(res.count <= 5, `Expected <=5 results, got ${res.count}`);
      let prevEta = -1;
      for (const r of res.restaurants) {
        assert(r.is_open, "Expected open restaurant");
        assert(r.safe_dish_count >= 1, "Expected safe_dish_count >= 1");
        assert(
          r.cheapest_safe_dish !== null && r.cheapest_safe_dish.price <= 300,
          "Expected cheapest safe dish <= 300",
        );
        const eta = r.eta_minutes;
        if (eta === null || eta > 120) {
          throw new Error("Expected eta_minutes <= 120");
        }
        assert(eta >= prevEta, "ETA sort must be non-decreasing");
        prevEta = eta;
      }
      pass("6. searchRestaurants filtered sort=eta", `${res.count} results`);
    } catch (err) {
      fail("6. searchRestaurants filtered sort=eta", err);
    }

    // 7. searchRestaurants sort price
    try {
      const res = await searchRestaurants(mainUser, { sort: "price", limit: 10 });
      let prevPrice: number | null = null;
      for (const r of res.restaurants) {
        const p = r.cheapest_safe_dish?.price ?? null;
        if (p !== null && prevPrice !== null) {
          assert(p >= prevPrice, "Price sort must be non-decreasing");
        }
        if (p !== null) prevPrice = p;
      }
      pass("7. searchRestaurants sort=price", `${res.count} results`);
    } catch (err) {
      fail("7. searchRestaurants sort=price", err);
    }

    // 8. Select safe restaurant & dish dynamically
    let chosenRestaurantId = "";
    let safeDishId = "";
    let safeDishPrice = 0;
    try {
      const candidates =
        defaultResults?.restaurants.filter((r) => r.safe_dish_count > 0) ?? [];
      assert(candidates.length > 0, "No open Delhi restaurant with safe dishes");
      chosenRestaurantId = candidates[0].id;
      const menuCheck = await getMenu(mainUser, {
        restaurant_id: chosenRestaurantId,
        safe_only: true,
      });
      assert(menuCheck.dishes.length > 0, "Expected at least one safe dish");
      safeDishId = menuCheck.dishes[0].id;
      safeDishPrice = menuCheck.dishes[0].price;
      pass("8. Dynamic safe dish selection", safeDishId);
    } catch (err) {
      fail("8. Dynamic safe dish selection", err);
    }

    // 9. getMenu full
    try {
      const menu = await getMenu(mainUser, { restaurant_id: chosenRestaurantId });
      assert(!("description" in menu.restaurant), "description must not be returned");
      assert(menu.dishes.length > 0, "Expected dishes");
      for (const d of menu.dishes) {
        assert(typeof d.is_safe_for_user === "boolean", "Missing is_safe_for_user");
        assert(Array.isArray(d.unsafe_reasons), "Missing unsafe_reasons");
      }
      pass("9. getMenu full", `${menu.count} dishes`);
    } catch (err) {
      fail("9. getMenu full", err);
    }

    // 10. getMenu safe_only
    try {
      const menu = await getMenu(mainUser, {
        restaurant_id: chosenRestaurantId,
        safe_only: true,
      });
      assert(
        menu.dishes.every((d) => d.is_safe_for_user),
        "safe_only must only return safe dishes",
      );
      pass("10. getMenu safe_only", `${menu.count} safe dishes`);
    } catch (err) {
      fail("10. getMenu safe_only", err);
    }

    // 11. addToCart safe dish quantity 2
    let cartTotalAfterAdd = 0;
    try {
      const cart = await addToCart(mainUser, { dish_id: safeDishId, quantity: 2 });
      assert(cart.items.length === 1, "Expected 1 cart line");
      assert(cart.items[0].quantity === 2, "Expected quantity 2");
      const expectedLineTotal = safeDishPrice * 2;
      const expectedFee = deliveryFeeFor(expectedLineTotal);
      assert(
        cart.items[0].line_total === expectedLineTotal,
        "line_total mismatch",
      );
      assert(cart.items_total === expectedLineTotal, "items_total mismatch");
      assert(cart.delivery_fee === expectedFee, "delivery_fee mismatch");
      assert(
        cart.total === expectedLineTotal + expectedFee,
        "total mismatch",
      );
      assert(cart.eta_minutes !== null, "Expected eta_minutes");
      cartTotalAfterAdd = cart.total;
      pass("11. addToCart safe dish qty 2", `total ₹${cart.total}`);
    } catch (err) {
      fail("11. addToCart safe dish qty 2", err);
    }

    // 12. viewCart matches
    try {
      const cart = await viewCart(mainUser);
      assert(cart.restaurant?.id === chosenRestaurantId, "restaurant mismatch");
      assert(cart.items.length === 1 && cart.items[0].dish_id === safeDishId, "item mismatch");
      assert(cart.total === cartTotalAfterAdd, "total mismatch");
      pass("12. viewCart matches cart");
    } catch (err) {
      fail("12. viewCart matches cart", err);
    }

    // 13. User isolation
    try {
      const cart2 = await viewCart(secondUser);
      assert(cart2.restaurant === null, "second user restaurant should be null");
      assert(cart2.items.length === 0, "second user cart should be empty");
      assert(cart2.total === 0, "second user total should be 0");
      pass("13. User isolation");
    } catch (err) {
      fail("13. User isolation", err);
    }

    // 14. Unsafe dish rejected and cart unchanged
    try {
      const candidateUnsafe = await db.dish.findMany({
        where: { restaurant: { isOpen: true } },
        select: {
          id: true,
          name: true,
          vegType: true,
          jainFriendly: true,
          allergens: true,
        },
        take: 200,
      });
      const unsafeDish = candidateUnsafe.find(
        (d) => !getDishSafety(mainUser, d).is_safe_for_user,
      );
      assert(Boolean(unsafeDish), "No unsafe dish found in open restaurants");
      const code = await expectApiError(
        () => addToCart(mainUser, { dish_id: unsafeDish!.id, quantity: 1 }),
        ["DIET_VIOLATION", "ALLERGEN_VIOLATION"],
      );
      const after = await viewCart(mainUser);
      assert(after.total === cartTotalAfterAdd, "Cart total changed on blocked add");
      pass("14. Unsafe dish hard-blocked", code);
    } catch (err) {
      fail("14. Unsafe dish hard-blocked", err);
    }

    // 15. Different restaurant mismatch
    try {
      const otherRestaurants = await db.restaurant.findMany({
        where: {
          city: "Delhi",
          isOpen: true,
          id: { not: chosenRestaurantId },
        },
        select: {
          id: true,
          dishes: {
            select: {
              id: true,
              name: true,
              vegType: true,
              jainFriendly: true,
              allergens: true,
            },
          },
        },
        take: 20,
      });
      let otherSafeDishId: string | null = null;
      for (const r of otherRestaurants) {
        const found = r.dishes.find(
          (d) => getDishSafety(mainUser, d).is_safe_for_user,
        );
        if (found) {
          otherSafeDishId = found.id;
          break;
        }
      }
      assert(Boolean(otherSafeDishId), "No safe dish found in another open Delhi restaurant");
      const code = await expectApiError(
        () => addToCart(mainUser, { dish_id: otherSafeDishId!, quantity: 1 }),
        ["CART_RESTAURANT_MISMATCH"],
      );
      pass("15. Different restaurant mismatch", code);
    } catch (err) {
      fail("15. Different restaurant mismatch", err);
    }

    // 16. Closed restaurant blocked (SKIP if none exists)
    try {
      const closedDishes = await db.dish.findMany({
        where: { restaurant: { isOpen: false } },
        select: {
          id: true,
          name: true,
          vegType: true,
          jainFriendly: true,
          allergens: true,
        },
        take: 200,
      });
      const safeClosedDish = closedDishes.find(
        (d) => getDishSafety(mainUser, d).is_safe_for_user,
      );
      if (!safeClosedDish) {
        skip("16. Closed restaurant blocked", "no safe dish in closed restaurants");
      } else {
        const code = await expectApiError(
          () => addToCart(mainUser, { dish_id: safeClosedDish.id, quantity: 1 }),
          ["RESTAURANT_CLOSED"],
        );
        pass("16. Closed restaurant blocked", code);
      }
    } catch (err) {
      fail("16. Closed restaurant blocked", err);
    }

    // 17. Quantity validation
    try {
      await expectApiError(
        () => addToCart(mainUser, { dish_id: safeDishId, quantity: 0 }),
        ["VALIDATION_ERROR"],
      );
      await expectApiError(
        () => addToCart(mainUser, { dish_id: safeDishId, quantity: 21 }),
        ["VALIDATION_ERROR"],
      );
      await expectApiError(
        () => updateCartItem(mainUser, { dish_id: safeDishId, quantity: 51 }),
        ["QUANTITY_LIMIT", "VALIDATION_ERROR"],
      );
      pass("17. Quantity validation");
    } catch (err) {
      fail("17. Quantity validation", err);
    }

    // 18. updateCartItem sets quantity to 1
    try {
      const updated = await updateCartItem(mainUser, {
        dish_id: safeDishId,
        quantity: 1,
      });
      assert(updated.items.length === 1 && updated.items[0].quantity === 1, "Expected qty 1");
      assert(updated.items_total === safeDishPrice, "Expected updated items_total");
      assert(
        updated.total === safeDishPrice + deliveryFeeFor(safeDishPrice),
        "Expected updated total",
      );
      pass("18. updateCartItem qty 1", `total ₹${updated.total}`);
    } catch (err) {
      fail("18. updateCartItem qty 1", err);
    }

    // 19. removeFromCart
    try {
      const after = await removeFromCart(mainUser, { dish_id: safeDishId });
      assert(after.restaurant === null && after.items.length === 0 && after.total === 0, "Expected empty cart");
      pass("19. removeFromCart returns empty");
    } catch (err) {
      fail("19. removeFromCart returns empty", err);
    }

    // 20. clearCart idempotent
    try {
      await addToCart(mainUser, { dish_id: safeDishId, quantity: 1 });
      const cleared1 = await clearCart(mainUser);
      assert(cleared1.restaurant === null && cleared1.items.length === 0, "Expected empty after clear 1");
      const cleared2 = await clearCart(mainUser);
      assert(cleared2.restaurant === null && cleared2.items.length === 0, "Expected empty after clear 2");
      pass("20. clearCart idempotent");
    } catch (err) {
      fail("20. clearCart idempotent", err);
    }
  } finally {
    const ids = [mainUserId, secondUserId].filter(
      (id): id is string => typeof id === "string",
    );
    if (ids.length > 0) {
      const carts = await db.cart.findMany({
        where: { userId: { in: ids } },
        select: { id: true },
      });
      const cartIds = carts.map((c) => c.id);
      if (cartIds.length > 0) {
        await db.cartItem.deleteMany({ where: { cartId: { in: cartIds } } });
        await db.cart.deleteMany({ where: { id: { in: cartIds } } });
      }
      await db.user.deleteMany({ where: { id: { in: ids } } });
    }
    await db.$disconnect();
  }
}

main().catch((err) => {
  console.error("FAIL unexpected error:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
