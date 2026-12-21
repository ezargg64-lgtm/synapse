import { NextResponse, type NextRequest } from "next/server";
import { handleError, ownerGuard } from "@/lib/http";
import { getGraph } from "@/lib/notes";

export async function GET(req: NextRequest) {
  const denied = ownerGuard(req);
  if (denied) return denied;

  try {
    return NextResponse.json(await getGraph());
  } catch (err) {
    return handleError(err, "api/graph");
  }
}
