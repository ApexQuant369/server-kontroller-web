import { createHash, randomUUID } from "crypto";

export function normalizePublicKey(value: unknown) {
  const parts = String(value || "")
    .trim()
    .split(/\s+/);
  if (parts.length < 2 || !["ssh-ed25519", "ssh-rsa"].includes(parts[0]))
    throw new Error("Public key harus berformat OpenSSH Ed25519 atau RSA");
  let raw: Buffer;
  try {
    raw = Buffer.from(parts[1], "base64");
  } catch {
    throw new Error("Public key tidak valid");
  }
  if (
    !raw.length ||
    raw.toString("base64").replace(/=+$/, "") !== parts[1].replace(/=+$/, "")
  )
    throw new Error("Public key tidak valid");
  return `${parts[0]} ${parts[1]}${parts[2] ? ` ${parts.slice(2).join(" ")}` : ""}`;
}

export function fingerprint(publicKey: string) {
  const blob = Buffer.from(publicKey.split(/\s+/)[1], "base64");
  return `SHA256:${createHash("sha256").update(blob).digest("base64").replace(/=+$/, "")}`;
}

export function normalizeLinuxUser(value: unknown) {
  const suffix = String(value || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  const user = suffix.startsWith("contractor-")
    ? suffix
    : `contractor-${suffix}`;
  if (!/^contractor-[a-z0-9][a-z0-9_-]{1,20}$/.test(user))
    throw new Error("Username kontraktor tidak valid");
  return user;
}

export const newAccessId = () => randomUUID();
