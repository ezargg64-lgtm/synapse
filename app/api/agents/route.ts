import { NextResponse, type NextRequest } from "next/server";
import { agentInputSchema, issueAgentKey, listAgents } from "@/lib/agents";
import { handleError, jsonError, ownerGuard, readJson } from "@/lib/http";

export async function GET(req: NextRequest) {
  const denied = ownerGuard(req);
  if (denied) return denied;

  try {
    return NextResponse.json({ agents: await listAgents() });
  } catch (err) {
    return handleError(err, "api/agents GET");
  }
}

export async function POST(req: NextRequest) {
  const denied = ownerGuard(req);
  if (denied) return denied;

  const parsed = agentInputSchema.safeParse(await readJson(req));
  if (!parsed.success) {
    return jsonError(400, parsed.error.issues[0]?.message ?? "Invalid input");
  }

  try {
    const { agent, key, created } = await issueAgentKey(parsed.data);
    // The plain key is returned exactly once; only its hash is stored.
    return NextResponse.json(
      { agent, key, created },
      { status: created ? 201 : 200, headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    return handleError(err, "api/agents POST");
  }
}
