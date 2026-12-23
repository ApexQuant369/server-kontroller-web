import { NextResponse } from "next/server";
import { cookieName } from "@/lib/auth";
export async function POST() { const r = NextResponse.json({ ok: true }); r.cookies.set(cookieName, "", { maxAge: 0, path: "/" }); return r; }
