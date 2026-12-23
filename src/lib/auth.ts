import { createHmac, timingSafeEqual } from "crypto";

const maxAge = 60 * 60 * 24 * 7;
const secret = () => process.env.AUTH_SECRET || "";
export const cookieName = "server_controller_session";

export function makeSession() {
  const expires = String(Math.floor(Date.now() / 1000) + maxAge);
  const signature = createHmac("sha256", secret()).update(expires).digest("hex");
  return { value: `${expires}.${signature}`, maxAge };
}

export function validSession(value?: string) {
  if (!value || !secret()) return false;
  const [expires, signature] = value.split(".");
  if (!expires || !signature || Number(expires) < Date.now() / 1000) return false;
  const expected = createHmac("sha256", secret()).update(expires).digest("hex");
  try { return timingSafeEqual(Buffer.from(signature), Buffer.from(expected)); } catch { return false; }
}
