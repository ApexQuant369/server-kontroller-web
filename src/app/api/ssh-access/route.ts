import { NextRequest, NextResponse } from "next/server";
import { cookieName, validSession } from "@/lib/auth";
import { ensureSchema, sql } from "@/lib/db";
import {
  fingerprint,
  newAccessId,
  normalizeLinuxUser,
  normalizePublicKey,
} from "@/lib/ssh-access";

export const dynamic = "force-dynamic";
const allowed = (req: NextRequest) =>
  validSession(req.cookies.get(cookieName)?.value);

export async function GET(req: NextRequest) {
  if (!allowed(req))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await ensureSchema();
  const access =
    await sql!`SELECT id,server_id,ssh_host,ssh_port,contractor_name,contractor_email,linux_user,fingerprint,expires_at,status,last_error,created_at,activated_at,revoked_at,updated_at FROM ssh_access ORDER BY created_at DESC LIMIT 200`;
  return NextResponse.json({ access });
}

export async function POST(req: NextRequest) {
  if (!allowed(req))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const body = await req.json();
    const serverId = String(body.serverId || "").trim();
    const sshHost = String(body.sshHost || "").trim();
    const sshPort = Number(body.sshPort || 22);
    const name = String(body.contractorName || "").trim();
    const email = String(body.contractorEmail || "").trim();
    const user = normalizeLinuxUser(body.linuxUser || name);
    const key = normalizePublicKey(body.publicKey);
    const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;
    if (!serverId || !sshHost || !name)
      throw new Error("Server, host SSH, dan nama kontraktor wajib diisi");
    if (!Number.isInteger(sshPort) || sshPort < 1 || sshPort > 65535)
      throw new Error("Port SSH tidak valid");
    if (
      expiresAt &&
      (!Number.isFinite(expiresAt.getTime()) || expiresAt <= new Date())
    )
      throw new Error("Masa berlaku harus di masa depan");
    await ensureSchema();
    const duplicate =
      await sql!`SELECT id FROM ssh_access WHERE fingerprint=${fingerprint(key)} AND status IN ('pending_grant','active') LIMIT 1`;
    if (duplicate.length)
      throw new Error("Public key ini sudah aktif atau sedang diproses");
    const id = newAccessId();
    await sql!.begin(async (tx) => {
      await tx`INSERT INTO ssh_access (id,server_id,ssh_host,ssh_port,contractor_name,contractor_email,linux_user,public_key,fingerprint,expires_at) VALUES (${id},${serverId},${sshHost},${sshPort},${name},${email},${user},${key},${fingerprint(key)},${expiresAt?.toISOString() || null})`;
      await tx`INSERT INTO ssh_commands (access_id,server_id,action) VALUES (${id},${serverId},'grant')`;
    });
    return NextResponse.json(
      { ok: true, id, linuxUser: user },
      { status: 201 },
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Gagal membuat akses" },
      { status: 400 },
    );
  }
}
