import "dotenv/config";
import { randomUUID } from "node:crypto";
import { addToCart, updateCartItem, viewCart } from "../lib/commerce/cart";
import { getMenu } from "../lib/commerce/menu";
import {
  cancelOrder,
  placeOrder,
  previewOrder,
  simulatedStatus,
  trackOrder,
} from "../lib/commerce/orders";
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
  const mainEmail = `phase4-main-${suffix}@internal.twiggy.local`;
  const secondEmail = `phase4-second-${suffix}@internal.twiggy.local`;

  let mainUserId: string | null = null;
  let secondUserId: string | null = null;

  try {
    let mainUser = await db.user.create({
      data: {
        email: mainEmail,
        passwordHash: null,
        name: "Phase 4 Main",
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
        name: "Phase 4 Second",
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

    // Pick a safe dish dynamically in Delhi.
    const search = await searchRestaurants(mainUser, { veg_only: true, limit: 10 });
    assert(search.restaurants.length > 0, "No open Delhi veg restaurant found");
    const menu = await getMenu(mainUser, {
      restaurant_id: search.restaurants[0].id,
      safe_only: true,
    });
    assert(menu.dishes.length > 0, "No safe dish found");
    const safeDish = menu.dishes[0];

    // 1. Preview with empty cart -> CART_EMPTY
    try {
      const code = await expectApiError(() => previewOrder(mainUser, {}), ["CART_EMPTY"]);
      pass("1. Empty cart preview blocked", code);
    } catch (err) {
      fail("1. Empty cart preview blocked", err);
    }

    // 2. Add safe dish; preview with max_total: 1 -> requires_acknowledgement
    try {
      await addToCart(mainUser, { dish_id: safeDish.id, quantity: 1 });
      const preview = await previewOrder(mainUser, { max_total: 1 });
      assert(preview.requires_acknowledgement === true, "Expected requires_acknowledgement true");
      assert(preview.confirmation_id === null, "Expected confirmation_id null");
      assert(
        preview.warnings.some((w) => w.code === "OVER_MAX_TOTAL"),
        "Expected OVER_MAX_TOTAL warning",
      );
      pass("2. Preview warnings gate", `${preview.warnings.length} warning(s)`);
    } catch (err) {
      fail("2. Preview warnings gate", err);
    }

    // 3. Preview again with acknowledge_warnings: true
    let firstConfId = "";
    try {
      const preview = await previewOrder(mainUser, {
        max_total: 1,
        acknowledge_warnings: true,
      });
      assert(preview.requires_acknowledgement === false, "Expected requires_acknowledgement false");
      assert(typeof preview.confirmation_id === "string" && preview.confirmation_id.length > 0, "Expected confirmation_id");
      assert(typeof preview.expires_at === "string", "Expected expires_at");
      const diffMs = new Date(preview.expires_at!).getTime() - Date.now();
      assert(diffMs > 8 * 60 * 1000 && diffMs <= 10.5 * 60 * 1000, "Expected ~10m expiry");
      firstConfId = preview.confirmation_id!;
      pass("3. Preview acknowledged issues confirmation");
    } catch (err) {
      fail("3. Preview acknowledged issues confirmation", err);
    }

    // 4. Change cart quantity, then place with old confirmation -> CONFIRMATION_INVALID
    let freshPreviewTotal = 0;
    let freshConfId = "";
    try {
      await updateCartItem(mainUser, { dish_id: safeDish.id, quantity: 2 });
      const code = await expectApiError(
        () => placeOrder(mainUser, { confirmation_id: firstConfId }),
        ["CONFIRMATION_INVALID"],
      );
      const fresh = await previewOrder(mainUser, { acknowledge_warnings: true });
      assert(fresh.confirmation_id !== null, "Expected fresh confirmation_id");
      freshConfId = fresh.confirmation_id!;
      freshPreviewTotal = fresh.total;
      pass("4. Cart change invalidates confirmation", code);
    } catch (err) {
      fail("4. Cart change invalidates confirmation", err);
    }

    // 5. Place with fresh confirmation -> PLACED, cart empty
    let order1Id = "";
    try {
      const placed = await placeOrder(mainUser, { confirmation_id: freshConfId });
      assert(placed.status === "PLACED", `Expected PLACED, got ${placed.status}`);
      assert(placed.already_placed === false, "Expected already_placed false");
      assert(placed.total === freshPreviewTotal, "Total mismatch vs preview");
      const cartAfter = await viewCart(mainUser);
      assert(cartAfter.items.length === 0, "Cart should be empty after place");
      order1Id = placed.order_id;
      pass("5. placeOrder succeeds and empties cart", `total ₹${placed.total}`);
    } catch (err) {
      fail("5. placeOrder succeeds and empties cart", err);
    }

    // 6. Place again with same confirmation -> idempotent
    try {
      const retry = await placeOrder(mainUser, { confirmation_id: freshConfId });
      assert(retry.order_id === order1Id, "Expected same order_id");
      assert(retry.already_placed === true, "Expected already_placed true");
      const count = await db.order.count({ where: { userId: mainUser.id } });
      assert(count === 1, `Expected 1 order row, got ${count}`);
      pass("6. placeOrder idempotent retry");
    } catch (err) {
      fail("6. placeOrder idempotent retry", err);
    }

    // 7. Track own order
    try {
      const tracked = await trackOrder(mainUser, { order_id: order1Id });
      assert(tracked.status === "PLACED", "Expected PLACED");
      assert(tracked.status_timeline.length === 5, "Expected 5 timeline stages");
      assert(tracked.cancellable === true, "Expected cancellable true");
      pass("7. trackOrder own order");
    } catch (err) {
      fail("7. trackOrder own order", err);
    }

    // 8. Second user isolation
    try {
      const trackCode = await expectApiError(
        () => trackOrder(secondUser, { order_id: order1Id }),
        ["NOT_FOUND"],
      );
      const cancelCode = await expectApiError(
        () => cancelOrder(secondUser, { order_id: order1Id }),
        ["NOT_FOUND"],
      );
      pass("8. Cross-user track/cancel return NOT_FOUND", `${trackCode}/${cancelCode}`);
    } catch (err) {
      fail("8. Cross-user track/cancel return NOT_FOUND", err);
    }

    // 9. Cancel own order in PLACED + idempotent cancel
    try {
      const cancelled1 = await cancelOrder(mainUser, { order_id: order1Id });
      assert(cancelled1.status === "CANCELLED", "Expected CANCELLED");
      const cancelled2 = await cancelOrder(mainUser, { order_id: order1Id });
      assert(cancelled2.status === "CANCELLED", "Expected CANCELLED on repeat");
      pass("9. cancelOrder in PLACED + idempotent");
    } catch (err) {
      fail("9. cancelOrder in PLACED + idempotent", err);
    }

    // 10. Backdated order lifecycle
    try {
      await addToCart(mainUser, { dish_id: safeDish.id, quantity: 1 });
      const prev2 = await previewOrder(mainUser, { acknowledge_warnings: true });
      const order2 = await placeOrder(mainUser, {
        confirmation_id: prev2.confirmation_id!,
      });

      await db.order.update({
        where: { id: order2.order_id },
        data: { placedAt: new Date(Date.now() - 2 * 60 * 1000) },
      });
      const trackedPrep = await trackOrder(mainUser, { order_id: order2.order_id });
      assert(trackedPrep.status === "PREPARING", `Expected PREPARING, got ${trackedPrep.status}`);
      const cancelCode = await expectApiError(
        () => cancelOrder(mainUser, { order_id: order2.order_id }),
        ["ORDER_NOT_CANCELLABLE"],
      );

      await db.order.update({
        where: { id: order2.order_id },
        data: { placedAt: new Date(Date.now() - 10 * 60 * 1000) },
      });
      const trackedDeliv = await trackOrder(mainUser, { order_id: order2.order_id });
      assert(trackedDeliv.status === "DELIVERED", `Expected DELIVERED, got ${trackedDeliv.status}`);
      pass("10. Backdated order PREPARING/un-cancellable/DELIVERED", cancelCode);
    } catch (err) {
      fail("10. Backdated order PREPARING/un-cancellable/DELIVERED", err);
    }

    // 11. Simulator unit checks
    try {
      const now = new Date();
      const at = (sec: number) => new Date(now.getTime() - sec * 1000);
      assert(simulatedStatus({ status: "PLACED", placedAt: at(10) }, now) === "PLACED", "10s");
      assert(simulatedStatus({ status: "PLACED", placedAt: at(60) }, now) === "ACCEPTED", "60s");
      assert(simulatedStatus({ status: "PLACED", placedAt: at(120) }, now) === "PREPARING", "2m");
      assert(simulatedStatus({ status: "PLACED", placedAt: at(240) }, now) === "OUT_FOR_DELIVERY", "4m");
      assert(simulatedStatus({ status: "PLACED", placedAt: at(360) }, now) === "DELIVERED", "6m");
      assert(simulatedStatus({ status: "CANCELLED", placedAt: at(360) }, now) === "CANCELLED", "CANCELLED wins");
      pass("11. Simulator unit checks");
    } catch (err) {
      fail("11. Simulator unit checks", err);
    }

    // 12. Expired confirmation
    try {
      await addToCart(mainUser, { dish_id: safeDish.id, quantity: 1 });
      const prev3 = await previewOrder(mainUser, { acknowledge_warnings: true });
      await db.orderConfirmation.update({
        where: { id: prev3.confirmation_id! },
        data: { expiresAt: new Date(Date.now() - 60 * 1000) },
      });
      const code = await expectApiError(
        () => placeOrder(mainUser, { confirmation_id: prev3.confirmation_id! }),
        ["CONFIRMATION_EXPIRED"],
      );
      pass("12. Expired confirmation rejected", code);
    } catch (err) {
      fail("12. Expired confirmation rejected", err);
    }

    // 13. Made-up and empty confirmation_id
    try {
      const fakeCode = await expectApiError(
        () => placeOrder(mainUser, { confirmation_id: "nonexistent-conf-id" }),
        ["CONFIRMATION_INVALID"],
      );
      const emptyCode = await expectApiError(
        () => placeOrder(mainUser, { confirmation_id: "" }),
        ["VALIDATION_ERROR"],
      );
      pass("13. Invalid/empty confirmation_id rejected", `${fakeCode}/${emptyCode}`);
    } catch (err) {
      fail("13. Invalid/empty confirmation_id rejected", err);
    }

    // 14. Over-budget gate (total > 500)
    try {
      const neededQty = Math.min(20, Math.ceil(501 / safeDish.price));
      await updateCartItem(mainUser, { dish_id: safeDish.id, quantity: neededQty });
      const prev = await previewOrder(mainUser, {});
      assert(prev.total > 500, `Expected total > 500, got ${prev.total}`);
      assert(prev.requires_acknowledgement === true, "Expected requires_acknowledgement true");
      assert(prev.confirmation_id === null, "Expected confirmation_id null");
      assert(
        prev.warnings.some((w) => w.code === "OVER_PROFILE_BUDGET"),
        "Expected OVER_PROFILE_BUDGET warning",
      );
      pass("14. Over-budget gate", `total ₹${prev.total}`);
    } catch (err) {
      fail("14. Over-budget gate", err);
    }

    // 15. Safety re-check at place time
    try {
      await updateCartItem(mainUser, { dish_id: safeDish.id, quantity: 1 });
      const prev = await previewOrder(mainUser, { acknowledge_warnings: true });
      const ordersBefore = await db.order.count({ where: { userId: mainUser.id } });

      // Pick a word from the dish name to trigger the allergen keyword safety net.
      const dishWord =
        safeDish.name
          .toLowerCase()
          .replace(/[^a-z\s]/g, " ")
          .split(/\s+/)
          .find((w) => w.length >= 4) ?? safeDish.name.toLowerCase();

      mainUser = await db.user.update({
        where: { id: mainUser.id },
        data: { allergens: ["peanut", dishWord] },
      });

      const code = await expectApiError(
        () => placeOrder(mainUser, { confirmation_id: prev.confirmation_id! }),
        ["ALLERGEN_VIOLATION", "DIET_VIOLATION"],
      );
      const ordersAfter = await db.order.count({ where: { userId: mainUser.id } });
      assert(ordersAfter === ordersBefore, "No order should be created on safety failure");

      mainUser = await db.user.update({
        where: { id: mainUser.id },
        data: { allergens: ["peanut"] },
      });
      pass("15. Safety re-check blocks place", code);
    } catch (err) {
      mainUser = await db.user.update({
        where: { id: mainUser.id },
        data: { allergens: ["peanut"] },
      });
      fail("15. Safety re-check blocks place", err);
    }

    // 16. Address snapshot
    try {
      const testAddress = "Test Address, Delhi";
      const prev = await previewOrder(mainUser, {
        address: testAddress,
        acknowledge_warnings: true,
      });
      const placed = await placeOrder(mainUser, {
        confirmation_id: prev.confirmation_id!,
      });
      assert(placed.address === testAddress, `Expected "${testAddress}", got "${placed.address}"`);
      pass("16. Address snapshot preserved");
    } catch (err) {
      fail("16. Address snapshot preserved", err);
    }
  } finally {
    const ids = [mainUserId, secondUserId].filter(
      (id): id is string => typeof id === "string",
    );
    if (ids.length > 0) {
      const orders = await db.order.findMany({
        where: { userId: { in: ids } },
        select: { id: true },
      });
      const orderIds = orders.map((o) => o.id);
      if (orderIds.length > 0) {
        await db.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
        await db.order.deleteMany({ where: { id: { in: orderIds } } });
      }
      await db.orderConfirmation.deleteMany({ where: { userId: { in: ids } } });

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
