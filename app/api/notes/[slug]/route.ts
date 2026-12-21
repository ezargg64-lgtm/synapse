import { NextResponse, type NextRequest } from "next/server";
import { handleError, jsonError, ownerGuard } from "@/lib/http";
import { getBacklinks, noteActivity, readNote, slugSchema } from "@/lib/notes";

export async function GET(req: NextRequest, ctx: RouteContext<"/api/notes/[slug]">) {
  const denied = ownerGuard(req);
  if (denied) return denied;

  const { slug: rawSlug } = await ctx.params;
  const parsed = slugSchema.safeParse(rawSlug);
  if (!parsed.success) return jsonError(400, "Invalid slug");

  try {
    const note = await readNote(parsed.data);
    if (!note) return jsonError(404, "Note not found");
    const [backlinks, touches] = await Promise.all([getBacklinks(note.slug), noteActivity(note.id, 20)]);
    return NextResponse.json({ note, backlinks, touches });
  } catch (err) {
    return handleError(err, "api/notes/[slug]");
  }
}
