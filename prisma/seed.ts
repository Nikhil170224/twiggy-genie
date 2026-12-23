import "dotenv/config";
import { readFileSync } from "node:fs";
import path from "node:path";
import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaClient } from "../lib/generated/prisma";

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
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
}

function chunk<T>(items: T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    batches.push(items.slice(i, i + size));
  }
  return batches;
}

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL environment variable is not set");
  }

  const adapter = new PrismaNeon({ connectionString });
  const prisma = new PrismaClient({ adapter });

  try {
    const dataDir = path.join(process.cwd(), "data");
    const restaurantsRaw = JSON.parse(
      readFileSync(path.join(dataDir, "restaurants.json"), "utf8"),
    ) as RawRestaurant[];
    const dishesRaw = JSON.parse(
      readFileSync(path.join(dataDir, "dishes.json"), "utf8"),
    ) as RawDish[];

    const restaurantRows = restaurantsRaw.map((r) => ({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      description: r.description,
      lat: r.lat,
      lng: r.lng,
      rating: r.rating,
      openHours: r.open_hours,
      isOpen: r.is_open,
      priceBand: r.price_band,
    }));

    for (const batch of chunk(restaurantRows, 200)) {
      await prisma.restaurant.createMany({
        data: batch,
        skipDuplicates: true,
      });
    }

    const dishRows = dishesRaw.map((d) => ({
      id: d.id,
      restaurantId: d.restaurant_id,
      name: d.name,
      vegType: d.veg_type,
      jainFriendly: d.jain_friendly,
      spiceLevel: d.spice_level,
      allergens: d.allergens,
      price: d.price,
      prepMinutes: d.prep_minutes,
      rating: d.rating,
    }));

    for (const batch of chunk(dishRows, 500)) {
      await prisma.dish.createMany({
        data: batch,
        skipDuplicates: true,
      });
    }

    const [restaurantCount, dishCount, sampleRestaurant, sampleDish] =
      await Promise.all([
        prisma.restaurant.count(),
        prisma.dish.count(),
        prisma.restaurant.findUnique({
          where: { id: "R001" },
          select: { id: true, name: true },
        }),
        prisma.dish.findUnique({
          where: { id: "D0001" },
          select: { id: true, name: true, restaurantId: true },
        }),
      ]);

    console.log(`Restaurants: ${restaurantCount}`);
    console.log(`Dishes: ${dishCount}`);
    console.log(
      `Sample R001: ${sampleRestaurant ? `${sampleRestaurant.id} (${sampleRestaurant.name})` : "MISSING"}`,
    );
    console.log(
      `Sample D0001: ${sampleDish ? `${sampleDish.id} (${sampleDish.name}, ${sampleDish.restaurantId})` : "MISSING"}`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
