import { NextResponse, type NextRequest } from "next/server";
import { handleError, jsonError, ownerGuard } from "@/lib/http";
import { folderSchema, listNotes } from "@/lib/notes";

export async function GET(req: NextRequest) {
  const denied = ownerGuard(req);
  if (denied) return denied;

  const rawFolder = req.nextUrl.searchParams.get("folder");
  let folder: string | undefined;
  if (rawFolder) {
    const parsed = folderSchema.safeParse(rawFolder);
    if (!parsed.success) return jsonError(400, "Invalid folder");
    folder = parsed.data;
  }

  try {
    return NextResponse.json({ notes: await listNotes(folder) });
  } catch (err) {
    return handleError(err, "api/notes");
  }
}
