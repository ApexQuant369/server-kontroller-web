import { NextRequest, NextResponse } from "next/server";
import { ensureSchema, sql } from "@/lib/db";

const authenticated = (req: NextRequest) => {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  return Boolean(process.env.AGENT_TOKEN && token === process.env.AGENT_TOKEN);
};

export async function GET(req: NextRequest) {
  if (!authenticated(req))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const serverId = req.nextUrl.searchParams.get("serverId") || "";
  if (!serverId)
    return NextResponse.json(
      { error: "serverId wajib diisi" },
      { status: 400 },
    );
  await ensureSchema();
  // Turn expired active grants into explicit revoke commands. The agent polls
  // every minute, so expiry remains enforced even on OpenSSH versions where
  // the authorized_keys expiry-time option rejects an otherwise valid key.
  await sql!.begin(async (tx) => {
    const expired = await tx`UPDATE ssh_access SET status='pending_revoke',updated_at=NOW() WHERE server_id=${serverId} AND status='active' AND expires_at IS NOT NULL AND expires_at <= NOW() RETURNING id,server_id`;
    for (const access of expired)
      await tx`INSERT INTO ssh_commands(access_id,server_id,action) VALUES(${access.id},${access.server_id},'revoke')`;
  });
  const commands =
    await sql!`SELECT c.id,c.action,a.id AS access_id,a.linux_user,a.public_key,a.expires_at FROM ssh_commands c JOIN ssh_access a ON a.id=c.access_id WHERE c.server_id=${serverId} AND c.status='pending' ORDER BY c.created_at ASC LIMIT 20`;
  return NextResponse.json({ commands });
}

export async function POST(req: NextRequest) {
  if (!authenticated(req))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json();
  const commandId = Number(body.commandId);
  const ok = body.ok === true;
  const result = String(body.result || "").slice(0, 2000);
  if (!Number.isSafeInteger(commandId))
    return NextResponse.json(
      { error: "commandId tidak valid" },
      { status: 400 },
    );
  await ensureSchema();
  const rows =
    await sql!`SELECT access_id,action FROM ssh_commands WHERE id=${commandId} AND status='pending'`;
  if (!rows.length) return NextResponse.json({ ok: true });
  await sql!.begin(async (tx) => {
    await tx`UPDATE ssh_commands SET status=${ok ? "completed" : "failed"},result=${result},completed_at=NOW() WHERE id=${commandId} AND status='pending'`;
    if (ok && rows[0].action === "grant")
      await tx`UPDATE ssh_access SET status='active',activated_at=NOW(),updated_at=NOW(),last_error=NULL WHERE id=${rows[0].access_id}`;
    else if (ok)
      await tx`UPDATE ssh_access SET status='revoked',revoked_at=NOW(),updated_at=NOW(),last_error=NULL WHERE id=${rows[0].access_id}`;
    else
      await tx`UPDATE ssh_access SET status='failed',updated_at=NOW(),last_error=${result || "Perintah agent gagal"} WHERE id=${rows[0].access_id}`;
  });
  return NextResponse.json({ ok: true });
}
