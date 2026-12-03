"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronRight, ExternalLink, Lightbulb, Loader2, RefreshCw } from "lucide-react";
import { apiErrorMessage, apiGet } from "@/lib/api";

interface Usage {
  memoryGbMinutes: number; vcpuMinutes: number; egressGb: number; volumeGbMinutes: number;
  memoryCost: number; cpuCost: number; egressCost: number; volumeCost: number; total: number;
}
interface ServiceCost { id: string; name: string; soFar: Usage }
interface ProjectCost { id: string; name: string; services: ServiceCost[]; soFar: Usage; estimatedMonth: number }
interface Report {
  configured: boolean;
  workspace: string | null;
  plan: string | null;
  planFee: number;
  periodStart: string | null;
  periodEnd: string | null;
  railwayCurrentUsage: number | null;
  projects: ProjectCost[];
  usedSoFar: number;
  estimatedMonth: number;
  estimatedBill: number;
  tips: string[];
  fetchedAt: string;
}

const usd = (n: number) => (n < 0.01 && n > 0 ? "< $0.01" : `$${n.toFixed(2)}`);
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString([], { day: "numeric", month: "short" }) : "—");

/** Admin Panel → Hosting cost: what Railway charges this month, per project and service. */
export default function AdminHostingCost() {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<Set<string>>(() => new Set());

  const load = useCallback(async (refresh: boolean) => {
    setLoading(true);
    setError(null);
    try {
      const r = await apiGet<Report>("/api/admin/hosting-cost", refresh ? { refresh: true } : undefined);
      setReport(r);
    } catch (err) {
      setError(apiErrorMessage(err) ?? "Couldn't load the hosting cost.");
    } finally {
      setLoading(false);
    }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(false); }, [load]);

  const toggle = (id: string) =>
    setOpen((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  if (loading && !report) {
    return <div className="hc"><p className="hc-muted"><Loader2 size={15} className="spin" /> Asking Railway…</p>{style}</div>;
  }

  if (report && !report.configured) {
    return (
      <div className="hc">
        <div className="hc-card">
          <h3 className="hc-title">Connect Railway to see the cost</h3>
          <ol className="hc-steps">
            <li>Railway → your profile picture → <b>Account Settings → Tokens</b>.</li>
            <li>Under <b>Workspace tokens</b> (or <b>Create Token</b>), pick your workspace, name it <code>jcat-cost</code>, and create it.</li>
            <li>Railway → the <b>office-chat-backend</b> service → <b>Variables</b>: add <code>RAILWAY_API_TOKEN</code> with that token, and <code>RAILWAY_WORKSPACE_ID</code> with the workspace&apos;s ID (workspace <b>Settings → General</b>).</li>
            <li>Deploy, then open this page again.</li>
          </ol>
          <p className="hc-muted">The token is only used to read usage. It stays in Railway&apos;s variables and never reaches the browser.</p>
        </div>
        {style}
      </div>
    );
  }

  return (
    <div className="hc">
      <div className="hc-head">
        <div>
          <h3 className="hc-title">Railway {report?.plan ? `· ${report.plan[0]}${report.plan.slice(1).toLowerCase()} plan` : ""}</h3>
          {report && (
            <p className="hc-muted">
              Billing period {day(report.periodStart)} – {day(report.periodEnd)} · updated {new Date(report.fetchedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            </p>
          )}
        </div>
        <div className="hc-actions">
          <a className="hc-link" href="https://railway.com/workspace/usage" target="_blank" rel="noopener noreferrer">
            Railway usage <ExternalLink size={13} />
          </a>
          <button type="button" className="hc-btn" onClick={() => void load(true)} disabled={loading} title="Ask Railway again (at most once a minute)">
            <RefreshCw size={14} className={loading ? "spin" : ""} /> Refresh
          </button>
        </div>
      </div>

      {error && <p className="hc-error">{error}</p>}

      {report && (<>
        <div className="hc-tiles">
          <div className="hc-tile">
            <span className="hc-tile-value">{usd(report.usedSoFar)}</span>
            <span className="hc-tile-label">Used so far this month</span>
          </div>
          <div className="hc-tile">
            <span className="hc-tile-value">{usd(report.estimatedMonth)}</span>
            <span className="hc-tile-label">Estimated usage by month end</span>
          </div>
          <div className="hc-tile hc-tile--main">
            <span className="hc-tile-value">{usd(report.estimatedBill)}</span>
            <span className="hc-tile-label">
              Estimated bill{report.planFee > 0 ? ` (plan fee $${report.planFee.toFixed(0)} includes $${report.planFee.toFixed(0)} of usage)` : ""}
            </span>
          </div>
        </div>

        {report.tips.length > 0 && (
          <div className="hc-card">
            <h4 className="hc-subtitle"><Lightbulb size={15} /> What to improve</h4>
            <ul className="hc-tips">{report.tips.map((t) => <li key={t}>{t}</li>)}</ul>
          </div>
        )}

        <div className="hc-card">
          <h4 className="hc-subtitle">By project</h4>
          {report.projects.length === 0 && <p className="hc-muted">No usage yet this month.</p>}
          <div className="hc-table" role="table">
            <div className="hc-row hc-row--head" role="row">
              <span role="columnheader">Project / service</span>
              <span role="columnheader">Memory</span>
              <span role="columnheader">CPU</span>
              <span role="columnheader">Network</span>
              <span role="columnheader">Volume</span>
              <span role="columnheader">So far</span>
              <span role="columnheader">Month (est.)</span>
            </div>
            {report.projects.map((p) => (
              <div key={p.id} role="rowgroup">
                <button type="button" className="hc-row hc-row--project" role="row" onClick={() => toggle(p.id)} aria-expanded={open.has(p.id)}>
                  <span className="hc-name">{open.has(p.id) ? <ChevronDown size={14} /> : <ChevronRight size={14} />} {p.name}</span>
                  <span>{usd(p.soFar.memoryCost)}</span>
                  <span>{usd(p.soFar.cpuCost)}</span>
                  <span>{usd(p.soFar.egressCost)}</span>
                  <span>{usd(p.soFar.volumeCost)}</span>
                  <span>{usd(p.soFar.total)}</span>
                  <b>{usd(p.estimatedMonth)}</b>
                </button>
                {open.has(p.id) && p.services.map((s) => (
                  <div key={s.id || "other"} className="hc-row hc-row--service" role="row">
                    <span className="hc-name">{s.name}</span>
                    <span title={`${Math.round(s.soFar.memoryGbMinutes)} GB-minutes`}>{usd(s.soFar.memoryCost)}</span>
                    <span title={`${s.soFar.vcpuMinutes.toFixed(1)} vCPU-minutes`}>{usd(s.soFar.cpuCost)}</span>
                    <span title={`${s.soFar.egressGb.toFixed(2)} GB out`}>{usd(s.soFar.egressCost)}</span>
                    <span title={`${Math.round(s.soFar.volumeGbMinutes)} GB-minutes`}>{usd(s.soFar.volumeCost)}</span>
                    <span>{usd(s.soFar.total)}</span>
                    <span />
                  </div>
                ))}
              </div>
            ))}
          </div>
          <p className="hc-muted hc-foot">
            Worked out from Railway&apos;s usage and its published prices; Railway&apos;s own invoice is final.
            {report.railwayCurrentUsage != null && ` Railway's own running total: ${usd(report.railwayCurrentUsage)}.`}
            {" "}Cloudflare R2 (files and backups) and Vercel are separate, and free at the current size.
          </p>
        </div>
      </>)}
      {style}
    </div>
  );
}

const style = (
  <style>{`
    .hc { padding: 1rem 1.25rem 1.5rem; display: flex; flex-direction: column; gap: 0.9rem; overflow-y: auto; }
    .hc-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 0.75rem; flex-wrap: wrap; }
    .hc-title { margin: 0; font-size: 1rem; font-weight: 700; color: var(--text-primary); }
    .hc-subtitle { margin: 0 0 0.6rem; font-size: 0.85rem; font-weight: 700; color: var(--text-primary); display: flex; align-items: center; gap: 0.35rem; }
    .hc-muted { margin: 0.2rem 0 0; font-size: 0.78rem; color: var(--text-muted); display: flex; align-items: center; gap: 0.35rem; flex-wrap: wrap; }
    .hc-error { margin: 0; padding: 0.6rem 0.75rem; border-radius: 10px; background: var(--danger-soft, #fef2f2); color: var(--danger, #b91c1c); font-size: 0.82rem; }
    .hc-actions { display: flex; align-items: center; gap: 0.5rem; }
    .hc-link { display: inline-flex; align-items: center; gap: 0.25rem; font-size: 0.8rem; color: var(--accent); text-decoration: none; font-weight: 600; }
    .hc-btn { display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.4rem 0.75rem; border-radius: 8px; border: 1px solid var(--border); background: var(--bg-secondary); color: var(--text-secondary); font-size: 0.8rem; font-weight: 600; cursor: pointer; }
    .hc-btn:disabled { opacity: 0.6; cursor: default; }
    .hc-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 0.5rem; }
    .hc-tile { background: var(--bg-secondary); border: 1px solid var(--border); border-radius: 12px; padding: 0.7rem 0.8rem; display: flex; flex-direction: column; gap: 0.15rem; }
    .hc-tile--main { border-color: var(--accent); background: var(--accent-soft); }
    .hc-tile-value { font-size: 1.35rem; font-weight: 800; color: var(--text-primary); font-variant-numeric: tabular-nums; }
    .hc-tile-label { font-size: 0.72rem; color: var(--text-muted); font-weight: 600; }
    .hc-card { background: var(--bg-secondary); border: 1px solid var(--border); border-radius: 12px; padding: 0.85rem; }
    .hc-tips { margin: 0; padding-left: 1.1rem; display: flex; flex-direction: column; gap: 0.45rem; font-size: 0.82rem; color: var(--text-secondary); line-height: 1.45; }
    .hc-steps { margin: 0.6rem 0; padding-left: 1.2rem; display: flex; flex-direction: column; gap: 0.4rem; font-size: 0.84rem; color: var(--text-secondary); line-height: 1.45; }
    .hc-steps code { background: var(--bg-tertiary); padding: 0 0.3rem; border-radius: 4px; font-size: 0.8rem; }
    .hc-table { overflow-x: auto; }
    .hc-row {
      display: grid; grid-template-columns: minmax(150px, 2fr) repeat(6, minmax(64px, 1fr)); gap: 0.4rem; align-items: center;
      padding: 0.45rem 0.4rem; font-size: 0.8rem; color: var(--text-secondary); font-variant-numeric: tabular-nums; min-width: 560px;
    }
    .hc-row > span:not(.hc-name), .hc-row > b { text-align: right; }
    .hc-row--head { font-size: 0.7rem; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; border-bottom: 1px solid var(--border); }
    .hc-row--project { width: 100%; border: none; background: none; cursor: pointer; font: inherit; font-size: 0.82rem; color: var(--text-primary); border-bottom: 1px solid var(--border-subtle); text-align: left; }
    .hc-row--project:hover { background: var(--bg-hover); }
    .hc-row--project b { color: var(--text-primary); }
    .hc-row--service { font-size: 0.76rem; color: var(--text-muted); }
    .hc-row--service .hc-name { padding-left: 1.4rem; }
    .hc-name { display: flex; align-items: center; gap: 0.3rem; font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .hc-foot { margin-top: 0.6rem; display: block; }
  `}</style>
);
