"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, AlertTriangle, Loader2, ShieldCheck, Database } from "lucide-react";
import { apiErrorMessage, apiGet, apiPost } from "@/lib/api";

interface Backup { key: string; sizeBytes: number; savedAt: string | null }
interface Verification { ok: boolean; tables: number; tablesWithData: number; message: string }
interface Status {
  configured: boolean;
  bucket: string | null;
  todayPresent: boolean;
  latest: Backup | null;
  dailyCount: number;
  monthlyCount: number;
  recent: Backup[];
  verification: Verification | null;
  checkedAt: string;
}

const size = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
const dayOf = (key: string) => key.match(/(\d{4}-\d{2}(-\d{2})?)\.dump$/)?.[1] ?? key;

/**
 * Admin Panel → Backups: proves the newest nightly backup can actually be restored
 * (the server downloads it and reads it with pg_restore; the live database isn't touched).
 */
export default function AdminBackups() {
  const [status, setStatus] = useState<Status | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Show the last result, if this server already ran a check (cheap: no download).
  useEffect(() => {
    apiGet<Status | "">("/api/admin/backups/status").then((s) => { if (s) setStatus(s); }).catch(() => {});
  }, []);

  const check = async () => {
    setChecking(true);
    setError(null);
    try {
      setStatus(await apiPost<Status>("/api/admin/backups/check"));
    } catch (err) {
      setError(apiErrorMessage(err) ?? "The check didn't finish. Try again in a minute.");
    } finally {
      setChecking(false);
    }
  };

  const v = status?.verification;
  const healthy = !!status?.configured && status.todayPresent && !!v?.ok;

  return (
    <div className="bk">
      <div className="bk-head">
        <div>
          <h3 className="bk-title">Database backups</h3>
          <p className="bk-muted">A copy is saved every night at 3:00 AM to Cloudflare R2: daily ones kept 30 days, monthly ones a year.</p>
        </div>
        <button type="button" className="bk-btn" onClick={check} disabled={checking}>
          {checking ? <Loader2 size={14} className="spin" /> : <ShieldCheck size={14} />}
          {checking ? "Checking…" : "Check latest backup"}
        </button>
      </div>

      {error && <p className="bk-error">{error}</p>}

      {!status && !error && (
        <p className="bk-muted">Press <b>Check latest backup</b>: the server downloads the newest backup and reads it the way a restore would. Takes a few seconds.</p>
      )}

      {status && !status.configured && (
        <div className="bk-card bk-card--warn">
          <AlertTriangle size={18} />
          <div>
            <b>Backups are off.</b> In Railway → office-chat-backend → Variables, set <code>R2_BACKUP_BUCKET</code> (and the R2 keys).
          </div>
        </div>
      )}

      {status?.configured && (
        <>
          <div className={`bk-card ${healthy ? "bk-card--ok" : "bk-card--warn"}`}>
            {healthy ? <CheckCircle2 size={20} /> : <AlertTriangle size={20} />}
            <div>
              <b>
                {healthy
                  ? "Backups are working. The newest one can be restored."
                  : !status.latest
                    ? "No backups found yet."
                    : !v?.ok
                      ? "The newest backup can't be read!"
                      : "Today's backup is missing."}
              </b>
              {v && <div className="bk-sub">{v.message}</div>}
              {status.latest && !status.todayPresent && (
                <div className="bk-sub">
                  The newest is from {dayOf(status.latest.key)}. Today&apos;s runs at 3:00 AM, or right after a deploy. If this lasts more
                  than a day, look for &quot;DATABASE BACKUP FAILED&quot; in the Railway logs.
                </div>
              )}
            </div>
          </div>

          <div className="bk-tiles">
            <div className="bk-tile"><span className="bk-tile-value">{status.latest ? dayOf(status.latest.key) : "—"}</span><span className="bk-tile-label">Newest backup</span></div>
            <div className="bk-tile"><span className="bk-tile-value">{status.latest ? size(status.latest.sizeBytes) : "—"}</span><span className="bk-tile-label">Its size</span></div>
            <div className="bk-tile"><span className="bk-tile-value">{status.dailyCount}</span><span className="bk-tile-label">Daily copies</span></div>
            <div className="bk-tile"><span className="bk-tile-value">{status.monthlyCount}</span><span className="bk-tile-label">Monthly copies</span></div>
          </div>

          {status.recent.length > 0 && (
            <div className="bk-card bk-card--plain">
              <p className="bk-subtitle"><Database size={14} /> Recent backups</p>
              <div className="bk-list">
                {status.recent.map((b) => (
                  <div key={b.key} className="bk-row">
                    <span>{dayOf(b.key)}</span>
                    <span className="bk-muted-inline">{size(b.sizeBytes)}</span>
                    <span className="bk-muted-inline">saved {when(b.savedAt)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          <p className="bk-muted">Checked {when(status.checkedAt)} · bucket {status.bucket}. To restore, see &quot;Database backups&quot; in DEPLOY-RAILWAY.md.</p>
        </>
      )}

      <style>{`
        .bk { padding: 1rem 1.25rem 1.5rem; display: flex; flex-direction: column; gap: 0.9rem; overflow-y: auto; }
        .bk-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 0.75rem; flex-wrap: wrap; }
        .bk-title { margin: 0; font-size: 1rem; font-weight: 700; color: var(--text-primary); }
        .bk-muted { margin: 0.2rem 0 0; font-size: 0.78rem; color: var(--text-muted); line-height: 1.45; }
        .bk-muted-inline { color: var(--text-muted); }
        .bk-error { margin: 0; padding: 0.6rem 0.75rem; border-radius: 10px; background: var(--danger-soft, #fef2f2); color: var(--danger, #b91c1c); font-size: 0.82rem; }
        .bk-btn { display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.45rem 0.85rem; border-radius: 8px; border: 1px solid var(--accent); background: var(--accent); color: #fff; font-size: 0.8rem; font-weight: 600; cursor: pointer; }
        .bk-btn:disabled { opacity: 0.7; cursor: default; }
        .bk-card { display: flex; gap: 0.65rem; align-items: flex-start; border-radius: 12px; padding: 0.85rem; font-size: 0.85rem; border: 1px solid var(--border); background: var(--bg-secondary); color: var(--text-primary); }
        .bk-card--ok { border-color: #22c55e; background: rgba(34, 197, 94, 0.08); }
        .bk-card--ok > svg { color: #16a34a; flex-shrink: 0; }
        .bk-card--warn { border-color: #f59e0b; background: rgba(245, 158, 11, 0.1); }
        .bk-card--warn > svg { color: #d97706; flex-shrink: 0; }
        .bk-card--plain { flex-direction: column; gap: 0.4rem; }
        .bk-card code { font-size: 0.8rem; }
        .bk-sub { margin-top: 0.25rem; font-size: 0.8rem; color: var(--text-secondary); line-height: 1.45; }
        .bk-subtitle { margin: 0; font-size: 0.85rem; font-weight: 700; display: flex; align-items: center; gap: 0.35rem; }
        .bk-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 0.5rem; }
        .bk-tile { background: var(--bg-secondary); border: 1px solid var(--border); border-radius: 12px; padding: 0.7rem 0.8rem; display: flex; flex-direction: column; gap: 0.15rem; }
        .bk-tile-value { font-size: 1.1rem; font-weight: 800; color: var(--text-primary); font-variant-numeric: tabular-nums; }
        .bk-tile-label { font-size: 0.72rem; color: var(--text-muted); font-weight: 600; }
        .bk-list { display: flex; flex-direction: column; width: 100%; }
        .bk-row { display: grid; grid-template-columns: 1fr auto auto; gap: 0.9rem; font-size: 0.8rem; padding: 0.35rem 0; border-bottom: 1px solid var(--border-subtle, var(--border)); }
        .bk-row:last-child { border-bottom: none; }
        .spin { animation: bk-spin 1s linear infinite; }
        @keyframes bk-spin { to { transform: rotate(360deg); } }
      `}</style>
    </div>
  );
}
