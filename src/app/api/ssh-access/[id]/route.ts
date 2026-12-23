import { NextRequest, NextResponse } from "next/server";
import { cookieName, validSession } from "@/lib/auth";
import { ensureSchema, sql } from "@/lib/db";

const authorized = (req: NextRequest) =>
  validSession(req.cookies.get(cookieName)?.value);

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!authorized(req))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await context.params;
  const body = await req.json().catch(() => ({}));
  const expiresAt = body.expiresAt
    ? new Date(body.expiresAt)
    : new Date(Date.now() + 30 * 86400000);
  if (!Number.isFinite(expiresAt.getTime()) || expiresAt <= new Date())
    return NextResponse.json(
      { error: "Masa berlaku tidak valid" },
      { status: 400 },
    );
  await ensureSchema();
  const rows =
    await sql!`SELECT server_id,status FROM ssh_access WHERE id=${id}`;
  if (!rows.length)
    return NextResponse.json(
      { error: "Akses tidak ditemukan" },
      { status: 404 },
    );
  if (rows[0].status === "revoked")
    return NextResponse.json(
      { error: "Akses yang sudah dicabut tidak dapat diperpanjang" },
      { status: 409 },
    );
  await sql!.begin(async (tx) => {
    await tx`UPDATE ssh_access SET expires_at=${expiresAt.toISOString()},status='pending_grant',updated_at=NOW(),last_error=NULL WHERE id=${id}`;
    await tx`INSERT INTO ssh_commands (access_id,server_id,action) VALUES (${id},${rows[0].server_id},'grant')`;
  });
  return NextResponse.json({ ok: true, expiresAt: expiresAt.toISOString() });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!authorized(req))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await context.params;
  await ensureSchema();
  const rows =
    await sql!`SELECT server_id,status FROM ssh_access WHERE id=${id}`;
  if (!rows.length)
    return NextResponse.json(
      { error: "Akses tidak ditemukan" },
      { status: 404 },
    );
  if (["pending_revoke", "revoked"].includes(rows[0].status))
    return NextResponse.json({ ok: true });
  await sql!.begin(async (tx) => {
    await tx`UPDATE ssh_access SET status='pending_revoke',updated_at=NOW(),last_error=NULL WHERE id=${id}`;
    await tx`INSERT INTO ssh_commands (access_id,server_id,action) VALUES (${id},${rows[0].server_id},'revoke')`;
  });
  return NextResponse.json({ ok: true });
}
