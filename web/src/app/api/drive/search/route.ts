import { ilike, desc } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { fileIndex } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const q = (request.nextUrl.searchParams.get("q") || "").trim();
  if (!q) {
    const recent = await db
      .select()
      .from(fileIndex)
      .orderBy(desc(fileIndex.indexedAt))
      .limit(50);
    return NextResponse.json({ files: recent });
  }

  const results = await db
    .select()
    .from(fileIndex)
    .where(ilike(fileIndex.name, `%${q}%`))
    .orderBy(desc(fileIndex.indexedAt))
    .limit(50);

  return NextResponse.json({ files: results });
}
