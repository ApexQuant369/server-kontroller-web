import { NextRequest, NextResponse } from "next/server";
import { ensureSchema, sql } from "@/lib/db";

const authenticated = (req: NextRequest) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") === process.env.AGENT_TOKEN;
export async function GET(req: NextRequest) {
  if (!authenticated(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const serverId = req.nextUrl.searchParams.get("serverId") || "";
  await ensureSchema();
  const rows = await sql!`UPDATE cleanup_commands SET status='running' WHERE id=(SELECT id FROM cleanup_commands WHERE server_id=${serverId} AND status='pending' ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id,action`;
  return NextResponse.json({ command: rows[0] || null });
}
export async function POST(req: NextRequest) {
  if (!authenticated(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json();
  const commandId = Number(body.commandId), ok = body.ok === true;
  if (!Number.isSafeInteger(commandId)) return NextResponse.json({ error: "commandId tidak valid" }, { status: 400 });
  await ensureSchema();
  await sql!`UPDATE cleanup_commands SET status=${ok ? "completed" : "failed"},result=${ok ? sql!.json(body.result || {}) : null},error=${ok ? null : String(body.error || "Cleanup gagal").slice(0,2000)},completed_at=NOW() WHERE id=${commandId} AND status='running'`;
  return NextResponse.json({ ok: true });
}
