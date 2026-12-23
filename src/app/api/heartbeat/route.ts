import { NextRequest, NextResponse } from "next/server";
import { ensureSchema, sql } from "@/lib/db";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!process.env.AGENT_TOKEN || token !== process.env.AGENT_TOKEN) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const b = await req.json();
    const required = ["serverId","hostname","cpuPercent","memoryPercent","memoryUsedMb","memoryTotalMb","diskPercent","diskUsedGb","diskTotalGb","load1","uptimeSeconds"];
    if (required.some((k) => b[k] === undefined)) return NextResponse.json({ error: "Payload tidak lengkap" }, { status: 400 });
    await ensureSchema();
    await sql!`INSERT INTO server_metrics (server_id,hostname,cpu_percent,memory_percent,memory_used_mb,memory_total_mb,disk_percent,disk_used_gb,disk_total_gb,load_1,uptime_seconds,services,ssh_sessions)
      VALUES (${String(b.serverId)},${String(b.hostname)},${Number(b.cpuPercent)},${Number(b.memoryPercent)},${Number(b.memoryUsedMb)},${Number(b.memoryTotalMb)},${Number(b.diskPercent)},${Number(b.diskUsedGb)},${Number(b.diskTotalGb)},${Number(b.load1)},${Number(b.uptimeSeconds)},${sql!.json(b.services || {})},${sql!.json(Array.isArray(b.sshSessions) ? b.sshSessions : [])})`;
    await sql!`DELETE FROM server_metrics WHERE created_at < NOW() - INTERVAL '7 days'`;
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Gagal menyimpan metrik" }, { status: 500 });
  }
}
