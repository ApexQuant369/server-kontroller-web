import { NextRequest, NextResponse } from "next/server";
import { validSession, cookieName } from "@/lib/auth";
import { ensureSchema, sql } from "@/lib/db";

export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  if (!validSession(req.cookies.get(cookieName)?.value)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    await ensureSchema();
    const latest = await sql!`SELECT DISTINCT ON (server_id) * FROM server_metrics ORDER BY server_id, created_at DESC`;
    const history = await sql!`SELECT server_id,cpu_percent,memory_percent,disk_percent,created_at FROM server_metrics WHERE created_at > NOW() - INTERVAL '6 hours' ORDER BY created_at ASC LIMIT 1000`;
    return NextResponse.json({ latest, history, now: new Date().toISOString() });
  } catch (error) { console.error(error); return NextResponse.json({ error: "Database belum siap" }, { status: 500 }); }
}
