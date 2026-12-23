import { ApiError } from "@/lib/errors";

export const FREE_DELIVERY_THRESHOLD = 499;
export const STANDARD_DELIVERY_FEE = 30;

export function deliveryFeeFor(itemsTotal: number): number {
  if (!Number.isInteger(itemsTotal) || itemsTotal < 0) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "items_total must be a non-negative integer amount in rupees.",
    );
  }
  if (itemsTotal === 0) return 0;
  if (itemsTotal >= FREE_DELIVERY_THRESHOLD) return 0;
  return STANDARD_DELIVERY_FEE;
}

export interface MoneySummary {
  items_total: number;
  delivery_fee: number;
  total: number;
}

export function summarizeMoney(itemsTotal: number): MoneySummary {
  const deliveryFee = deliveryFeeFor(itemsTotal);
  return {
    items_total: itemsTotal,
    delivery_fee: deliveryFee,
    total: itemsTotal + deliveryFee,
  };
}
