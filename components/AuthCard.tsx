import type { ReactNode } from "react";

/** Centered card for the small account pages (change, forgot and reset password). */
export default function AuthCard({ icon, title, subtitle, children }: {
  icon: ReactNode;
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="auc login-shell">
      <div className="login-header">
        <div className="auc-icon-lg">{icon}</div>
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      <div className="auc-card login-card">
        <span className="login-handle" aria-hidden />
        {children}
      </div>
      <style>{`
        .auc-link { margin-top: 1rem; display: inline-flex; align-items: center; gap: 0.35rem; background: none; border: none; color: var(--accent); font-size: 0.84rem; font-weight: 600; cursor: pointer; padding: 0; text-decoration: none; }
        .auc-field { display: flex; flex-direction: column; gap: 0.25rem; font-size: 0.8rem; font-weight: 600; color: var(--text-secondary); margin-bottom: 0.75rem; }
        .auc-field input { padding: 0.85rem 1.05rem; border-radius: 16px; border: 1.5px solid transparent; background: var(--bg-secondary); color: var(--text-primary); font: inherit; font-weight: 400; font-size: 0.92rem; }
        .auc-field input:focus { outline: none; border-color: var(--accent); background: var(--bg-primary); box-shadow: 0 0 0 4px var(--accent-soft); }
        .auc-btn { width: 100%; display: inline-flex; align-items: center; justify-content: center; gap: 0.4rem; padding: 0.9rem 1rem; border-radius: 999px; border: none; background: var(--accent-gradient, var(--accent)); color: #fff; font-weight: 700; font-size: 0.95rem; box-shadow: 0 10px 24px -8px rgba(32,160,144,0.6); cursor: pointer; }
        .auc-btn:disabled { opacity: 0.55; cursor: not-allowed; }
        .auc-ok { margin: 0; padding: 0.85rem 1rem; border-radius: 14px; background: var(--success-soft, #dcfce7); color: var(--success-text, #166534); font-size: 0.86rem; line-height: 1.45; }
        .auc-error { margin: 0 0 0.75rem; font-size: 0.82rem; color: var(--danger); }
      `}</style>
    </main>
  );
}
