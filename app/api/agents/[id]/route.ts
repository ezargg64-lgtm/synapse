import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { revokeAgent } from "@/lib/agents";
import { handleError, jsonError, ownerGuard } from "@/lib/http";

const idSchema = z.uuid();

export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/agents/[id]">) {
  const denied = ownerGuard(req);
  if (denied) return denied;

  const { id } = await ctx.params;
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return jsonError(400, "Invalid agent id");

  try {
    const agent = await revokeAgent(parsed.data);
    if (!agent) return jsonError(404, "Agent not found");
    return NextResponse.json({ agent });
  } catch (err) {
    return handleError(err, "api/agents/[id] DELETE");
  }
}
