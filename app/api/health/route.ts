import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export async function GET() {
  let dbStatus: "connected" | "error" = "error";

  try {
    await db.restaurant.count();
    dbStatus = "connected";
  } catch {
    dbStatus = "error";
  }

  return NextResponse.json({
    status: "ok",
    service: "twiggy-genie",
    db: dbStatus,
  });
}
