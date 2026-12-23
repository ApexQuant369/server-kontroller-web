import { NextRequest, NextResponse } from "next/server";
import { cookieName, validSession } from "@/lib/auth";
import { ensureSchema, sql } from "@/lib/db";

export const dynamic = "force-dynamic";
const authorized = (req: NextRequest) => validSession(req.cookies.get(cookieName)?.value);

export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await ensureSchema();
  const serverId = req.nextUrl.searchParams.get("serverId") || "";
  const rows = await sql!`SELECT id,server_id,action,status,result,error,created_at,completed_at FROM cleanup_commands WHERE server_id=${serverId} ORDER BY created_at DESC LIMIT 1`;
  return NextResponse.json({ cleanup: rows[0] || null });
}

export async function POST(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json();
  const serverId = String(body.serverId || "");
  const action = body.action === "clean" ? "clean" : body.action === "scan" ? "scan" : "";
  if (!serverId || !action) return NextResponse.json({ error: "Perintah tidak valid" }, { status: 400 });
  await ensureSchema();
  const pending = await sql!`SELECT id FROM cleanup_commands WHERE server_id=${serverId} AND status IN ('pending','running') LIMIT 1`;
  if (pending.length) return NextResponse.json({ error: "Cleanup sebelumnya masih berjalan" }, { status: 409 });
  if (action === "clean") {
    const preview = await sql!`SELECT completed_at FROM cleanup_commands WHERE server_id=${serverId} AND action='scan' AND status='completed' AND completed_at > NOW() - INTERVAL '10 minutes' ORDER BY completed_at DESC LIMIT 1`;
    if (!preview.length) return NextResponse.json({ error: "Scan ulang sebelum membersihkan" }, { status: 409 });
  }
  const rows = await sql!`INSERT INTO cleanup_commands(server_id,action) VALUES(${serverId},${action}) RETURNING id,status,action,created_at`;
  return NextResponse.json({ cleanup: rows[0] }, { status: 202 });
}
