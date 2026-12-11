import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Activity, AlertCircle, AlertTriangle, CheckCircle2, Info, LoaderCircle, X } from "lucide-react";

const NotificationContext = createContext(null);

export function NotificationProvider({ children }) {
  const [notifications, setNotifications] = useState([]);
  const notificationKeys = useRef(new Map());
  const keyTimers = useRef(new Map());
  const notify = useCallback((notification) => {
    if (notification.key && notificationKeys.current.has(notification.key)) return;
    const id = `${Date.now()}-${Math.random()}`;
    if (notification.key) {
      notificationKeys.current.set(notification.key, true);
      keyTimers.current.set(notification.key, window.setTimeout(() => {
        notificationKeys.current.delete(notification.key);
        keyTimers.current.delete(notification.key);
      }, 30000));
    }
    setNotifications((current) => {
      return [...current, { ...notification, id }];
    });
    return id;
  }, []);
  const dismiss = useCallback((id) => {
    setNotifications((current) => current.filter((notification) => notification.id !== id));
  }, []);
  useEffect(() => () => keyTimers.current.forEach((timer) => window.clearTimeout(timer)), []);

  return <NotificationContext.Provider value={notify}>
    {children}
    <div className="notification-stack" aria-live="polite" aria-label="Notifications">
      {notifications.map((notification) => <NotificationToast key={notification.id} notification={notification} onDismiss={dismiss} />)}
    </div>
  </NotificationContext.Provider>;
}

function NotificationToast({ notification, onDismiss }) {
  const { id, type = "info", title, message } = notification;
  const Icon = type === "success" ? CheckCircle2 : type === "error" ? AlertCircle : type === "warning" ? AlertTriangle : type === "attendance" ? Activity : Info;
  useEffect(() => {
    const timer = window.setTimeout(() => onDismiss(id), type === "attendance" ? 9000 : 6500);
    return () => window.clearTimeout(timer);
  }, [id, onDismiss, type]);

  return <section className={`notification-toast notification-${type}`} role="status">
    <span className="notification-icon"><Icon size={18} /></span>
    <span className="notification-copy"><strong>{title}</strong>{message && <small>{message}</small>}</span>
    <button className="notification-close" type="button" onClick={() => onDismiss(id)} aria-label="Dismiss notification"><X size={15} /></button>
  </section>;
}

export function useNotifications() {
  const notify = useContext(NotificationContext);
  if (!notify) throw new Error("useNotifications must be used within NotificationProvider");
  return notify;
}

export function Button({ children, variant = "primary", className = "", type = "button", loading = false, ...props }) {
  return (
    <button className={`button button-${variant} ${className}`} type={type} {...props}>
      {loading ? <LoaderCircle size={16} className="spin" /> : null}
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
  const Icon = type === "success" ? CheckCircle2 : type === "warning" ? AlertTriangle : type === "info" ? Info : AlertCircle;
  return (
    <div className={`notice notice-${type}`} role="status">
      <Icon size={17} />
      <span>{children}</span>
      {onDismiss && <button className="notice-close" onClick={onDismiss} aria-label="Dismiss">×</button>}
    </div>
  );
}

export function Loading({ label = "Loading data…", fullScreen = false }) {
  const [progress, setProgress] = useState(1);

  useEffect(() => {
    const startedAt = performance.now();
    let frame = 0;
    const advance = (now) => {
      setProgress(Math.min(94, Math.round(1 + 94 * (1 - Math.exp(-(now - startedAt) / 4500)))));
      frame = requestAnimationFrame(advance);
    };
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, []);

  return <div className={`loading-state ${fullScreen ? "loading-state-screen" : ""}`} role="status" aria-live="polite">
    <div className="loading-mark"><span className="brand-mark"><LoaderCircle className="spin" size={19} /></span></div>
    <strong>{label}</strong>
    <div className="operation-progress-track"><span style={{ width: `${progress}%` }} /></div>
    <small>{progress}% · Connecting to your workspace</small>
  </div>;
}

export function OperationFeedback({ progress, status = "loading", title, detail, steps: operationSteps }) {
  const steps = operationSteps || ["Initializing secure connection…", "Verifying your request…", "Checking account permissions…", "Preparing your workspace…"];
  const message = detail || steps[Math.min(steps.length - 1, Math.floor(progress / 25))];
  const Icon = status === "success" ? CheckCircle2 : status === "error" ? AlertCircle : LoaderCircle;
  const showProgress = status !== "error";

  return <div className={`operation-feedback operation-${status}`} role="status" aria-live="polite">
    <div className="operation-copy">
      <span className="operation-icon"><Icon size={19} className={status === "loading" ? "spin" : ""} /></span>
      <span><strong>{title}</strong><small>{message}</small></span>
      {showProgress && <b>{progress}%</b>}
    </div>
    {showProgress && <div className="operation-progress-track"><span style={{ width: `${progress}%` }} /></div>}
  </div>;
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
  const [displayValue, setDisplayValue] = useState(value);

  useEffect(() => {
    if (typeof value !== "number" || value <= 0) {
      setDisplayValue(value);
      return undefined;
    }
    let frame = 0;
    const startedAt = performance.now();
    const animate = (now) => {
      const progress = Math.min(1, (now - startedAt) / 650);
      const eased = 1 - ((1 - progress) ** 3);
      setDisplayValue(Math.round(value * eased));
      if (progress < 1) frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [value]);

  return (
    <div className="stat-card">
      <div className={`stat-icon tone-${tone}`}><Icon size={19} /></div>
      <div className="stat-copy"><span>{label}</span><strong>{displayValue ?? "—"}</strong>{detail && <small>{detail}</small>}</div>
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
