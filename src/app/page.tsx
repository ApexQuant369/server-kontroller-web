"use client";
import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Cpu,
  Database,
  HardDrive,
  KeyRound,
  LogOut,
  MemoryStick,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";

type Session = { user: string; tty: string; since: string; source: string };
type Metric = {
  id: number;
  server_id: string;
  hostname: string;
  cpu_percent: number;
  memory_percent: number;
  memory_used_mb: number;
  memory_total_mb: number;
  disk_percent: number;
  disk_used_gb: number;
  disk_total_gb: number;
  load_1: number;
  uptime_seconds: number;
  services: Record<string, string>;
  ssh_sessions: Session[];
  created_at: string;
};
type Access = {
  id: string;
  server_id: string;
  ssh_host: string;
  ssh_port: number;
  contractor_name: string;
  contractor_email: string;
  linux_user: string;
  fingerprint: string;
  expires_at: string | null;
  status: string;
  last_error: string | null;
  created_at: string;
};
type Cleanup = { id: number; server_id: string; action: "scan"|"clean"; status: string; result?: { files: number; bytes: number; dryRun: boolean; items: { category: string; files: number; bytes: number }[]; errors?: string[] }; error?: string };
const n = (v: unknown) => Number(v || 0);
const duration = (s: number) => {
  const d = Math.floor(s / 86400),
    h = Math.floor((s % 86400) / 3600),
    m = Math.floor((s % 3600) / 60);
  return `${d}h ${h}j ${m}m`;
};

const bytes = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};
const u32 = (value: number) =>
  new Uint8Array([
    (value >>> 24) & 255,
    (value >>> 16) & 255,
    (value >>> 8) & 255,
    value & 255,
  ]);
const field = (value: Uint8Array) => bytes(u32(value.length), value);
const fromBase64Url = (value: string) =>
  Uint8Array.from(
    atob(
      value
        .replace(/-/g, "+")
        .replace(/_/g, "/")
        .padEnd(Math.ceil(value.length / 4) * 4, "="),
    ),
    (c) => c.charCodeAt(0),
  );
const toBase64 = (value: Uint8Array) => {
  let s = "";
  for (let i = 0; i < value.length; i += 8192)
    s += String.fromCharCode(...value.subarray(i, i + 8192));
  return btoa(s);
};
const pem = (label: string, value: ArrayBuffer) => {
  const body =
    toBase64(new Uint8Array(value))
      .match(/.{1,64}/g)
      ?.join("\n") || "";
  return `-----BEGIN ${label}-----\n${body}\n-----END ${label}-----\n`;
};

async function generateContractorKey(comment: string) {
  const pair = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 3072,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  if (!jwk.n || !jwk.e) throw new Error("Browser gagal mengekspor public key");
  let modulus = fromBase64Url(jwk.n);
  let exponent = fromBase64Url(jwk.e);
  if (modulus[0] & 128) modulus = bytes(new Uint8Array([0]), modulus);
  if (exponent[0] & 128) exponent = bytes(new Uint8Array([0]), exponent);
  const type = new TextEncoder().encode("ssh-rsa");
  const publicKey = `ssh-rsa ${toBase64(bytes(field(type), field(exponent), field(modulus)))} ${comment}`;
  const privateKey = pem(
    "PRIVATE KEY",
    await crypto.subtle.exportKey("pkcs8", pair.privateKey),
  );
  return { publicKey, privateKey };
}

function Gauge({
  value,
  color = "#6ee7b7",
}: {
  value: number;
  color?: string;
}) {
  return (
    <div className="bar">
      <i
        style={{
          width: `${Math.min(100, Math.max(0, value))}%`,
          background: color,
        }}
      />
    </div>
  );
}
export default function Home() {
  const [password, setPassword] = useState("");
  const [logged, setLogged] = useState<boolean | null>(null);
  const [rows, setRows] = useState<Metric[]>([]);
  const [access, setAccess] = useState<Access[]>([]);
  const [cleanups, setCleanups] = useState<Record<string, Cleanup>>({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    serverId: "",
    sshHost: "203.0.113.10",
    sshPort: "22",
    contractorName: "",
    contractorEmail: "",
    linuxUser: "",
    expiresDate: "",
    expiresTime: "23:59",
  });
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [mr, ar] = await Promise.all([
        fetch("/api/metrics", { cache: "no-store" }),
        fetch("/api/ssh-access", { cache: "no-store" }),
      ]);
      if (mr.status === 401 || ar.status === 401) { setLogged(false); return; }
      const [mj, aj] = await Promise.all([mr.json(), ar.json()]);
      if (!mr.ok || !ar.ok) throw new Error(mj.error || aj.error || "Gagal memuat data");
      setRows(mj.latest); setAccess(aj.access); setLogged(true); setError("");
      setForm((f) => ({ ...f, serverId: f.serverId || mj.latest[0]?.server_id || "" }));
      void Promise.all(mj.latest.map(async (row: Metric) => {
        const r = await fetch(`/api/cleanup?serverId=${encodeURIComponent(row.server_id)}`, { cache: "no-store" });
        if (!r.ok) return null;
        const j = await r.json(); return [row.server_id, j.cleanup] as const;
      })).then((items) => setCleanups(Object.fromEntries(items.filter((x): x is readonly [string, Cleanup] => Boolean(x?.[1]))))).catch(() => {});
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat dashboard");
      setLogged((current) => current ?? false);
    } finally { setLoading(false); }
  }, []);
  useEffect(() => {
    load();
    const id = setInterval(load, 30000);
    return () => clearInterval(id);
  }, [load]);
  async function login(e: React.FormEvent) {
    e.preventDefault();
    const r = await fetch("/api/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (r.ok) load();
    else setError("Password salah");
  }
  async function grant(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const expiresAt = new Date(`${form.expiresDate}T${form.expiresTime}`);
      if (!form.expiresDate || !form.expiresTime || !Number.isFinite(expiresAt.getTime()) || expiresAt <= new Date())
        throw new Error("Masa berlaku harus diisi dan berada di masa depan");
      const generated = await generateContractorKey(
        `${form.contractorName}@server-kontroller`,
      );
      const r = await fetch("/api/ssh-access", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...form, expiresAt: expiresAt.toISOString(), publicKey: generated.publicKey }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Gagal membuat akses");
      const JSZip = (await import("jszip")).default;
      const zip = new JSZip();
      const keyName = `hyperbot_${j.linuxUser}`;
      const target = `${j.linuxUser}@${form.sshHost}`;
      zip.file(keyName, generated.privateKey);
      zip.file(`${keyName}.pub`, generated.publicKey + "\n");
      zip.file(
        "connect.ps1",
        `$key = Join-Path $PSScriptRoot "${keyName}"\nicacls $key /inheritance:r | Out-Null\nicacls $key /grant:r "$($env:USERNAME):(R)" | Out-Null\nssh -i $key -p ${form.sshPort} ${target}\nexit $LASTEXITCODE\n`,
      );
      zip.file(
        "connect.sh",
        `#!/usr/bin/env bash\nset -e\nDIR="$(cd "$(dirname "$0")" && pwd)"\nchmod 600 "$DIR/${keyName}"\nexec ssh -i "$DIR/${keyName}" -p ${form.sshPort} ${target}\n`,
      );
      zip.file(
        "ssh-config.txt",
        `Host hyperbot-${j.linuxUser}\n    HostName ${form.sshHost}\n    Port ${form.sshPort}\n    User ${j.linuxUser}\n    IdentityFile /FULL/PATH/${keyName}\n    IdentitiesOnly yes\n`,
      );
      zip.file(
        "ACCESS.md",
        `# Akses SSH HyperBot\n\nUser: ${j.linuxUser}\nHost: ${form.sshHost}\nPort: ${form.sshPort}\nBerlaku sampai: ${expiresAt.toLocaleString("id-ID")}\n\n## Windows\n\nJalankan: \`powershell -ExecutionPolicy Bypass -File .\\connect.ps1\`\n\n## Linux/macOS\n\nJalankan: \`chmod +x ./connect.sh && ./connect.sh\`\n\n## Instruksi untuk AI/coding agent\n\nGunakan skrip koneksi atau SSH dengan IdentityFile yang tersedia. Jangan membaca, menampilkan, mengunggah, atau menyalin isi private key. Jangan mengubah konfigurasi server di luar tugas yang diberikan.\n`,
      );
      const blob = await zip.generateAsync({
        type: "blob",
        compression: "DEFLATE",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `hyperbot-access-${j.linuxUser}.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setShowForm(false);
      setForm((f) => ({
        ...f,
        contractorName: "",
        contractorEmail: "",
        linuxUser: "",
        expiresDate: "",
        expiresTime: "23:59",
      }));
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal membuat paket akses");
    } finally {
      setSaving(false);
    }
  }
  async function revoke(id: string) {
    if (
      !confirm(
        "Cabut akses ini sekarang? Sesi aktif kontraktor juga akan diputus oleh agent.",
      )
    )
      return;
    const r = await fetch(`/api/ssh-access/${id}`, { method: "DELETE" });
    const j = await r.json();
    if (!r.ok) setError(j.error || "Gagal mencabut akses");
    else await load();
  }
  async function extend(id: string) {
    if (!confirm("Perpanjang akses ini selama 30 hari dari sekarang?")) return;
    const r = await fetch(`/api/ssh-access/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    const j = await r.json();
    if (!r.ok) setError(j.error || "Gagal memperpanjang akses");
    else await load();
  }
  async function runCleanup(serverId: string, action: "scan"|"clean") {
    if (action === "clean" && !confirm("Hapus permanen semua kandidat dari hasil scan? File tidak dapat dipulihkan.")) return;
    const r = await fetch("/api/cleanup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ serverId, action }) });
    const j = await r.json();
    if (!r.ok) setError(j.error || "Gagal mengantrekan cleanup"); else { setCleanups((old) => ({ ...old, [serverId]: j.cleanup })); setError(""); }
  }
  if (logged === null)
    return (
      <main className="center">
        <RefreshCw className="spin" />
      </main>
    );
  if (!logged)
    return (
      <main className="center">
        <form className="login" onSubmit={login}>
          <div className="logo">
            <Activity /> Server Kontroller
          </div>
          <h1>Masuk ke pusat kontrol</h1>
          <p>Pantau kesehatan VPS production dari satu tempat.</p>
          <input
            autoFocus
            type="password"
            placeholder="Password admin"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button>Masuk</button>
          {error && <small className="error">{error}</small>}
        </form>
      </main>
    );
  return (
    <main>
      <header>
        <div className="logo">
          <Activity /> Server Kontroller
        </div>
        <div className="actions">
          <button className="ghost" onClick={load}>
            <RefreshCw className={loading ? "spin" : ""} /> Segarkan
          </button>
          <button
            className="icon"
            title="Keluar"
            onClick={async () => {
              await fetch("/api/logout", { method: "POST" });
              setLogged(false);
            }}
          >
            <LogOut />
          </button>
        </div>
      </header>
      <section className="hero">
        <div>
          <span className="eyebrow">INFRASTRUCTURE</span>
          <h1>Kondisi server, sekilas.</h1>
          <p>Data diperbarui otomatis setiap 30 detik.</p>
        </div>
        <div className="status">
          <i /> {rows.length} server terhubung
        </div>
      </section>
      {error && <div className="alert">{error}</div>}
      {!rows.length && !error ? (
        <div className="empty">
          <Server />
          <h2>Belum ada data</h2>
          <p>Pasang agen di VPS untuk mulai mengirim metrik.</p>
        </div>
      ) : (
        <section className="grid">
          {rows.map((x) => {
            const online =
              Date.now() - new Date(x.created_at).getTime() < 120000;
            return (
              <article className="card" key={x.server_id}>
                <div className="cardhead">
                  <div className="servericon">
                    <Server />
                  </div>
                  <div>
                    <h2>{x.hostname}</h2>
                    <span className={online ? "online" : "offline"}>
                      <i />
                      {online ? "Online" : "Offline"}
                    </span>
                  </div>
                  <time>{new Date(x.created_at).toLocaleString("id-ID")}</time>
                </div>
                <div className="metrics">
                  <div>
                    <span>
                      <Cpu /> CPU
                    </span>
                    <strong>{n(x.cpu_percent).toFixed(1)}%</strong>
                    <Gauge value={n(x.cpu_percent)} />
                  </div>
                  <div>
                    <span>
                      <MemoryStick /> RAM
                    </span>
                    <strong>{n(x.memory_percent).toFixed(1)}%</strong>
                    <Gauge value={n(x.memory_percent)} color="#60a5fa" />
                    <small>
                      {(n(x.memory_used_mb) / 1024).toFixed(1)} /{" "}
                      {(n(x.memory_total_mb) / 1024).toFixed(1)} GB
                    </small>
                  </div>
                  <div>
                    <span>
                      <HardDrive /> Disk
                    </span>
                    <strong>{n(x.disk_percent).toFixed(1)}%</strong>
                    <Gauge value={n(x.disk_percent)} color="#c084fc" />
                    <small>
                      {n(x.disk_used_gb).toFixed(1)} /{" "}
                      {n(x.disk_total_gb).toFixed(1)} GB
                    </small>
                  </div>
                </div>
                <footer>
                  <span>
                    <Database /> Load {n(x.load_1).toFixed(2)}
                  </span>
                  <span>
                    <Activity /> Uptime {duration(n(x.uptime_seconds))}
                  </span>
                  <span>
                    <Users /> {(x.ssh_sessions || []).length} SSH aktif
                  </span>
                </footer>
                {(x.ssh_sessions || []).length > 0 && (
                  <div className="sessionPanel">
                    <div className="sessionTitle"><Users /><strong>Sesi SSH aktif sekarang</strong><span>{x.ssh_sessions.length}</span></div>
                    {x.ssh_sessions.map((s, i) => {
                      const registered = access.find((a) => a.server_id === x.server_id && a.linux_user === s.user && a.status === "active");
                      const owner = s.user === "GusoPowered" || s.user === "root";
                      return <div className="sessionRow" key={`${s.tty}-${i}`}>
                        <div><b>{s.user}</b><em className={registered ? "sessionContractor" : owner ? "sessionOwner" : "sessionUnknown"}>{registered ? "Kontraktor terdaftar" : owner ? "Owner" : "Tidak dikenal"}</em></div>
                        <div><small>Asal IP</small><code>{s.source || "lokal"}</code></div>
                        <div><small>Terminal</small><code>{s.tty}</code></div>
                        <div><small>Login sejak</small><span>{s.since}</span></div>
                        <span className="sessionLive"><i /> Aktif</span>
                      </div>;
                    })}
                  </div>
                )}
                <div className="cleanupPanel">
                  <div>
                    <strong><Trash2 /> Safe cleanup</strong>
                    <small>Cache paket, rotated log, dan temp lama. Symlink serta file aktif dilewati.</small>
                  </div>
                  <button className="cleanupScan" disabled={!online || ["pending","running"].includes(cleanups[x.server_id]?.status)} onClick={() => runCleanup(x.server_id, "scan")}>{["pending","running"].includes(cleanups[x.server_id]?.status) ? "Memproses…" : "Scan sampah"}</button>
                  {cleanups[x.server_id]?.result && <div className="cleanupResult">
                    <b>{cleanups[x.server_id].result!.files} file · {formatSize(cleanups[x.server_id].result!.bytes)}</b>
                    {cleanups[x.server_id].result!.items.map((item) => <span key={item.category}>{item.category}: {item.files} ({formatSize(item.bytes)})</span>)}
                    {cleanups[x.server_id].error && <span className="error">{cleanups[x.server_id].error}</span>}
                    {cleanups[x.server_id].action === "scan" && cleanups[x.server_id].status === "completed" && cleanups[x.server_id].result!.files > 0 && <button className="cleanupDelete" onClick={() => runCleanup(x.server_id, "clean")}>Bersihkan {formatSize(cleanups[x.server_id].result!.bytes)}</button>}
                    {cleanups[x.server_id].action === "clean" && cleanups[x.server_id].status === "completed" && <span className="cleanupSuccess">Cleanup selesai.</span>}
                  </div>}
                </div>
              </article>
            );
          })}
        </section>
      )}
      <section className="accessSection">
        <div className="sectionHead">
          <div>
            <span className="eyebrow">SSH ACCESS</span>
            <h2>Kontrol akses kontraktor</h2>
            <p>Private key tetap berada di perangkat kontraktor.</p>
          </div>
          <button className="primary" onClick={() => setShowForm((v) => !v)}>
            <KeyRound /> {showForm ? "Tutup" : "Berikan akses"}
          </button>
        </div>
        {showForm && (
          <form className="accessForm" onSubmit={grant}>
            <label>
              Server
              <select
                required
                value={form.serverId}
                onChange={(e) => setForm({ ...form, serverId: e.target.value })}
              >
                <option value="">Pilih server</option>
                {rows.map((r) => (
                  <option key={r.server_id} value={r.server_id}>
                    {r.hostname} ({r.server_id})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Nama kontraktor
              <input
                required
                value={form.contractorName}
                onChange={(e) =>
                  setForm({ ...form, contractorName: e.target.value })
                }
              />
            </label>
            <label>
              Host/IP SSH
              <input
                required
                value={form.sshHost}
                onChange={(e) => setForm({ ...form, sshHost: e.target.value })}
              />
            </label>
            <label>
              Port SSH
              <input
                required
                type="number"
                min="1"
                max="65535"
                value={form.sshPort}
                onChange={(e) => setForm({ ...form, sshPort: e.target.value })}
              />
            </label>
            <label>
              Email
              <input
                type="email"
                value={form.contractorEmail}
                onChange={(e) =>
                  setForm({ ...form, contractorEmail: e.target.value })
                }
              />
            </label>
            <label>
              Username Linux
              <input
                placeholder="otomatis: contractor-nama"
                value={form.linuxUser}
                onChange={(e) =>
                  setForm({ ...form, linuxUser: e.target.value })
                }
              />
            </label>
            <div className="expiryFields">
              <label>Masa berlaku sampai
                <input type="date" required min={new Date().toISOString().slice(0,10)} value={form.expiresDate} onChange={(e) => setForm({ ...form, expiresDate: e.target.value })}/>
              </label>
              <label>Jam
                <input type="time" required value={form.expiresTime} onChange={(e) => setForm({ ...form, expiresTime: e.target.value })}/>
              </label>
            </div>
            <div className="keyNotice wide">
              <KeyRound />
              <div>
                <strong>Paket akses dibuat sekali di browser</strong>
                <small>
                  Private key masuk langsung ke ZIP dan tidak dikirim atau
                  disimpan di database.
                </small>
              </div>
            </div>
            <button className="primary wide" disabled={saving}>
              <ShieldCheck />{" "}
              {saving ? "Membuat key dan ZIP..." : "Buat dan unduh paket akses"}
            </button>
          </form>
        )}
        <div className="accessList">
          {access.length === 0 ? (
            <div className="empty small">
              <KeyRound />
              <h2>Belum ada akses kontraktor</h2>
            </div>
          ) : (
            access.map((a) => {
              const session = rows
                .find((r) => r.server_id === a.server_id)
                ?.ssh_sessions?.find((s) => s.user === a.linux_user);
              return (
                <article className="accessRow" key={a.id}>
                  <div>
                    <strong>{a.contractor_name}</strong>
                    <span
                      className={session ? "accessOnline" : "accessOffline"}
                    >
                      <i />
                      {session ? `Online dari ${session.source}` : "Offline"}
                    </span>
                    <span>{a.contractor_email || a.linux_user}</span>
                  </div>
                  <code>{a.linux_user}</code>
                  <div>
                    <span className={`badge ${a.status}`}>
                      {a.status.replace("_", " ")}
                    </span>
                    {a.last_error && (
                      <small className="error">{a.last_error}</small>
                    )}
                  </div>
                  <div>
                    <span>
                      {a.expires_at
                        ? `Berakhir ${new Date(a.expires_at).toLocaleString("id-ID")}`
                        : "Tanpa batas"}
                    </span>
                    <small>{a.fingerprint}</small>
                  </div>
                  {!["revoked", "pending_revoke"].includes(a.status) && (
                    <div className="rowActions">
                      <button
                        className="extend"
                        onClick={() => extend(a.id)}
                        title="Perpanjang 30 hari"
                      >
                        <RefreshCw />
                      </button>
                      <button
                        className="danger"
                        onClick={() => revoke(a.id)}
                        title="Cabut akses"
                      >
                        <Trash2 />
                      </button>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </section>
    </main>
  );
}

function formatSize(value: number) { if (value < 1024) return `${value} B`; const units=["KB","MB","GB","TB"]; let n=value/1024,i=0; while(n>=1024&&i<units.length-1){n/=1024;i++} return `${n.toFixed(n>=10?1:2)} ${units[i]}`; }
