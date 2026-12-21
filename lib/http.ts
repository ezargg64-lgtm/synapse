import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import { requireOwner } from "./auth";

export function jsonError(status: number, error: string, extra?: Record<string, unknown>) {
  return NextResponse.json({ error, ...extra }, { status });
}

export function unauthorized() {
  return jsonError(401, "Unauthorized");
}

/** Returns a 401 response when the owner session is missing, otherwise null. */
export function ownerGuard(req: NextRequest): NextResponse | null {
  return requireOwner(req) ? null : unauthorized();
}

/** Parse a JSON body; returns undefined when the body is missing or invalid. */
export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return undefined;
  }
}

/** Map thrown errors to JSON responses: zod -> 400, everything else -> 500. */
export function handleError(err: unknown, context: string) {
  if (err instanceof ZodError) {
    return jsonError(400, "Invalid input", {
      issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[${context}]`, message);
  return jsonError(500, "Internal server error");
}
