import { NextResponse, type NextRequest } from "next/server";
import { getOwner } from "@/lib/auth";
import { unauthorized } from "@/lib/http";

export async function GET(req: NextRequest) {
  const username = getOwner(req);
  if (!username) return unauthorized();
  return NextResponse.json({ username });
}
