import postgres from "postgres";

const url = process.env.DATABASE_URL;
export const sql = url ? postgres(url, { max: 1, idle_timeout: 20 }) : null;

export async function ensureSchema() {
  if (!sql) throw new Error("DATABASE_URL belum diatur");
  await sql`CREATE TABLE IF NOT EXISTS server_metrics (
    id BIGSERIAL PRIMARY KEY,
    server_id TEXT NOT NULL,
    hostname TEXT NOT NULL,
    cpu_percent DOUBLE PRECISION NOT NULL,
    memory_percent DOUBLE PRECISION NOT NULL,
    memory_used_mb BIGINT NOT NULL,
    memory_total_mb BIGINT NOT NULL,
    disk_percent DOUBLE PRECISION NOT NULL,
    disk_used_gb DOUBLE PRECISION NOT NULL,
    disk_total_gb DOUBLE PRECISION NOT NULL,
    load_1 DOUBLE PRECISION NOT NULL,
    uptime_seconds BIGINT NOT NULL,
    services JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`CREATE INDEX IF NOT EXISTS idx_metrics_server_time ON server_metrics(server_id, created_at DESC)`;
  await sql`ALTER TABLE server_metrics ADD COLUMN IF NOT EXISTS ssh_sessions JSONB NOT NULL DEFAULT '[]'::jsonb`;
  await sql`CREATE TABLE IF NOT EXISTS ssh_access (
    id TEXT PRIMARY KEY,
    server_id TEXT NOT NULL,
    contractor_name TEXT NOT NULL,
    contractor_email TEXT NOT NULL DEFAULT '',
    linux_user TEXT NOT NULL,
    public_key TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    expires_at TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'pending_grant',
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    activated_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`CREATE INDEX IF NOT EXISTS idx_ssh_access_server ON ssh_access(server_id, created_at DESC)`;
  await sql`ALTER TABLE ssh_access ADD COLUMN IF NOT EXISTS ssh_host TEXT`;
  await sql`ALTER TABLE ssh_access ADD COLUMN IF NOT EXISTS ssh_port INTEGER NOT NULL DEFAULT 22`;
  await sql`CREATE TABLE IF NOT EXISTS ssh_commands (
    id BIGSERIAL PRIMARY KEY,
    access_id TEXT NOT NULL REFERENCES ssh_access(id),
    server_id TEXT NOT NULL,
    action TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    result TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ
  )`;
  await sql`CREATE INDEX IF NOT EXISTS idx_ssh_commands_pending ON ssh_commands(server_id, status, created_at)`;
  await sql`CREATE TABLE IF NOT EXISTS cleanup_commands (
    id BIGSERIAL PRIMARY KEY,
    server_id TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('scan','clean')),
    status TEXT NOT NULL DEFAULT 'pending',
    result JSONB,
    error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ
  )`;
  await sql`CREATE INDEX IF NOT EXISTS idx_cleanup_commands_pending ON cleanup_commands(server_id, status, created_at)`;
}
