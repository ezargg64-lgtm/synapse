import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  SESSION_COOKIE,
  createSessionToken,
  sessionCookieOptions,
  verifyOwnerCredentials,
} from "@/lib/auth";
import { handleError, jsonError, readJson } from "@/lib/http";

const loginSchema = z.object({
  username: z.string().trim().min(1).max(100),
  password: z.string().min(1).max(500),
});

export async function POST(req: NextRequest) {
  const parsed = loginSchema.safeParse(await readJson(req));
  if (!parsed.success) return jsonError(400, "username and password are required");

  try {
    const { username, password } = parsed.data;
    if (!(await verifyOwnerCredentials(username, password))) {
      return jsonError(401, "Invalid username or password");
    }
    const res = NextResponse.json({ username });
    res.cookies.set(SESSION_COOKIE, createSessionToken(username), sessionCookieOptions);
    return res;
  } catch (err) {
    return handleError(err, "auth/login");
  }
}
