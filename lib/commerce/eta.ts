import { ApiError } from "@/lib/errors";
import { CITIES, CITY_CENTRES } from "@/lib/profile";

const EARTH_RADIUS_KM = 6371;
const MINUTES_PER_KM = 3;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

function rawDistanceKm(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
): number {
  if (fromLat === toLat && fromLng === toLng) {
    return 0;
  }

  const dLat = toRadians(toLat - fromLat);
  const dLng = toRadians(toLng - fromLng);
  const lat1 = toRadians(fromLat);
  const lat2 = toRadians(toLat);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export function distanceKm(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
): number {
  const raw = rawDistanceKm(fromLat, fromLng, toLat, toLng);
  return Math.round(raw * 10) / 10;
}

export function travelMinutes(distanceKmValue: number): number {
  if (!Number.isFinite(distanceKmValue) || distanceKmValue <= 0) {
    return 0;
  }
  return Math.ceil(distanceKmValue * MINUTES_PER_KM);
}

export function userCoordinates(user: {
  city: string;
  lat: number | null;
  lng: number | null;
}): { lat: number; lng: number } {
  if (
    typeof user.lat === "number" &&
    Number.isFinite(user.lat) &&
    typeof user.lng === "number" &&
    Number.isFinite(user.lng)
  ) {
    return { lat: user.lat, lng: user.lng };
  }

  const needle = user.city.trim().toLowerCase();
  const matchedCity = CITIES.find((c) => c.toLowerCase() === needle);
  if (matchedCity) {
    return CITY_CENTRES[matchedCity];
  }

  return CITY_CENTRES.Delhi;
}

export function etaMinutesFor(
  user: { city: string; lat: number | null; lng: number | null },
  restaurant: { lat: number; lng: number },
  prepMinutes: number,
): number {
  if (!Number.isInteger(prepMinutes) || prepMinutes < 0) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "prep_minutes must be a non-negative integer.",
    );
  }
  const coords = userCoordinates(user);
  const km = rawDistanceKm(coords.lat, coords.lng, restaurant.lat, restaurant.lng);
  return prepMinutes + travelMinutes(km);
}
