import { NextResponse, type NextRequest } from "next/server";
import { handleError, jsonError, ownerGuard } from "@/lib/http";
import { activityLimitSchema, recentActivity } from "@/lib/notes";

export async function GET(req: NextRequest) {
  const denied = ownerGuard(req);
  if (denied) return denied;

  const parsed = activityLimitSchema.safeParse(req.nextUrl.searchParams.get("limit") ?? undefined);
  if (!parsed.success) return jsonError(400, "limit must be an integer between 1 and 200");

  try {
    return NextResponse.json({ activity: await recentActivity(parsed.data) });
  } catch (err) {
    return handleError(err, "api/activity");
  }
}
