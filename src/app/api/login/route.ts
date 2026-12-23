import { NextRequest, NextResponse } from "next/server";
import { cookieName, makeSession } from "@/lib/auth";

export async function POST(req: NextRequest) {
  const { password } = await req.json();
  if (!process.env.ADMIN_PASSWORD || password !== process.env.ADMIN_PASSWORD) return NextResponse.json({ error: "Password salah" }, { status: 401 });
  const session = makeSession();
  const response = NextResponse.json({ ok: true });
  response.cookies.set(cookieName, session.value, { httpOnly: true, secure: true, sameSite: "strict", path: "/", maxAge: session.maxAge });
  return response;
}
