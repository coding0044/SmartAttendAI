import { AlertCircle, CheckCircle2, LoaderCircle } from "lucide-react";

export function Button({ children, variant = "primary", className = "", type = "button", ...props }) {
  return (
    <button className={`button button-${variant} ${className}`} type={type} {...props}>
      {props.disabled && props.loading ? <LoaderCircle size={16} className="spin" /> : null}
      {children}
    </button>
  );
}

export function PageTitle({ eyebrow, title, description, actions }) {
  return (
    <div className="page-title">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="title-actions">{actions}</div>}
    </div>
  );
}

export function Notice({ type = "error", children, onDismiss }) {
  const Icon = type === "success" ? CheckCircle2 : AlertCircle;
  return (
    <div className={`notice notice-${type}`} role="status">
      <Icon size={17} />
      <span>{children}</span>
      {onDismiss && <button className="notice-close" onClick={onDismiss} aria-label="Dismiss">×</button>}
    </div>
  );
}

export function Loading({ label = "Loading data…" }) {
  return <div className="loading-state"><LoaderCircle className="spin" size={20} />{label}</div>;
}

export function EmptyState({ title = "Nothing to show yet", children }) {
  return <div className="empty-state"><div className="empty-mark">—</div><strong>{title}</strong>{children && <p>{children}</p>}</div>;
}

export function Field({ label, hint, children, className = "" }) {
  return <label className={`field ${className}`}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

export function StatusPill({ value }) {
  const normalized = String(value || "unknown").toLowerCase();
  return <span className={`status-pill status-${normalized.replaceAll(" ", "-")}`}>{normalized}</span>;
}

export function StatCard({ label, value, detail, icon: Icon, tone = "blue" }) {
  return (
    <div className="stat-card">
      <div className={`stat-icon tone-${tone}`}><Icon size={19} /></div>
      <div className="stat-copy"><span>{label}</span><strong>{value ?? "—"}</strong>{detail && <small>{detail}</small>}</div>
    </div>
  );
}

export function Modal({ title, children, onClose }) {
  return <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <section className="modal-card" role="dialog" aria-modal="true" aria-label={title}>
      <header className="modal-header"><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close">×</button></header>
      {children}
    </section>
  </div>;
}
