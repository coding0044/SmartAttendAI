import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Activity, AlertCircle, AlertTriangle, CheckCircle2, Info, LoaderCircle, X } from "lucide-react";

const NotificationContext = createContext(null);
const NOTIFICATION_DURATIONS = { success: 3000, info: 4000, warning: 4000, error: 5000, attendance: 4500 };
const MAX_VISIBLE_NOTIFICATIONS = 4;
const NOTIFICATION_EXIT_MS = 220;

export function NotificationProvider({ children }) {
  const [notifications, setNotifications] = useState([]);
  const recentNotifications = useRef(new Map());
  const exitTimers = useRef(new Map());
  const notify = useCallback((notification) => {
    const type = Object.hasOwn(NOTIFICATION_DURATIONS, notification.type) ? notification.type : "info";
    const title = notification.title || notification.message || "Notification";
    const message = notification.title ? notification.message : "";
    const signature = notification.key ? `key:${notification.key}` : `${type}:${title}:${message || ""}`;
    const now = Date.now();
    for (const [key, expiresAt] of recentNotifications.current) {
      if (expiresAt <= now) recentNotifications.current.delete(key);
    }
    if ((recentNotifications.current.get(signature) || 0) > now) return undefined;
    recentNotifications.current.set(signature, now + (notification.key ? 30000 : 2500));

    const id = `${Date.now()}-${Math.random()}`;
    const duration = Math.max(1000, Number(notification.duration) || NOTIFICATION_DURATIONS[type]);
    setNotifications((current) => {
      return [{ ...notification, type, title, message, duration, id }, ...current.filter((item) => !item.exiting)].slice(0, MAX_VISIBLE_NOTIFICATIONS);
    });
    return id;
  }, []);
  const dismiss = useCallback((id) => {
    setNotifications((current) => current.map((notification) => notification.id === id
      ? { ...notification, exiting: true }
      : notification));
    if (exitTimers.current.has(id)) return;
    exitTimers.current.set(id, window.setTimeout(() => {
      setNotifications((current) => current.filter((notification) => notification.id !== id));
      exitTimers.current.delete(id);
    }, NOTIFICATION_EXIT_MS));
  }, []);
  const updateNotification = useCallback((id, updates) => {
    setNotifications((current) => current.map((notification) => {
      if (notification.id !== id || notification.exiting) return notification;
      const type = Object.hasOwn(NOTIFICATION_DURATIONS, updates.type) ? updates.type : notification.type;
      return {
        ...notification,
        ...updates,
        type,
        duration: Math.max(1000, Number(updates.duration) || NOTIFICATION_DURATIONS[type]),
      };
    }));
  }, []);
  const notificationApi = useMemo(() => {
    const send = (notification) => notify(notification);
    send.dismiss = dismiss;
    send.update = updateNotification;
    for (const type of Object.keys(NOTIFICATION_DURATIONS)) {
      send[type] = (title, message, options = {}) => notify(typeof title === "object"
        ? { ...title, type }
        : { ...options, type, title, message });
    }
    return send;
  }, [dismiss, notify, updateNotification]);

  useEffect(() => {
    const handleUnauthorized = () => notificationApi.info(
      "Session expired",
      "Please sign in again to continue.",
      { key: "session-expired" },
    );
    window.addEventListener("smartattend:unauthorized", handleUnauthorized);
    return () => window.removeEventListener("smartattend:unauthorized", handleUnauthorized);
  }, [notificationApi]);

  useEffect(() => () => exitTimers.current.forEach((timer) => window.clearTimeout(timer)), []);

  return <NotificationContext.Provider value={notificationApi}>
    {children}
    <div className="notification-stack" role="region" aria-live="polite" aria-label="Notifications">
      {notifications.map((notification) => <NotificationToast key={notification.id} notification={notification} onDismiss={dismiss} />)}
    </div>
  </NotificationContext.Provider>;
}

function NotificationToast({ notification, onDismiss }) {
  const { id, type = "info", title, message, duration, exiting } = notification;
  const Icon = type === "success" ? CheckCircle2 : type === "error" ? AlertCircle : type === "warning" ? AlertTriangle : type === "attendance" ? Activity : Info;
  const [progress, setProgress] = useState(1);
  const [paused, setPaused] = useState(false);
  const remaining = useRef(duration);
  const startedAt = useRef(0);
  const timeout = useRef(0);
  const interval = useRef(0);
  const pausedRef = useRef(false);

  useEffect(() => {
    if (exiting) return undefined;
    const begin = (timeLeft) => {
      startedAt.current = performance.now();
      timeout.current = window.setTimeout(() => onDismiss(id), timeLeft);
      interval.current = window.setInterval(() => {
        const next = Math.max(0, remaining.current - (performance.now() - startedAt.current));
        setProgress(next / duration);
      }, 50);
    };
    remaining.current = duration;
    begin(duration);
    return () => {
      window.clearTimeout(timeout.current);
      window.clearInterval(interval.current);
    };
  }, [duration, exiting, id, onDismiss]);

  const pause = () => {
    if (pausedRef.current || exiting) return;
    remaining.current = Math.max(0, remaining.current - (performance.now() - startedAt.current));
    pausedRef.current = true;
    window.clearTimeout(timeout.current);
    window.clearInterval(interval.current);
    setProgress(remaining.current / duration);
    setPaused(true);
  };
  const resume = () => {
    if (!pausedRef.current || exiting) return;
    pausedRef.current = false;
    setPaused(false);
    startedAt.current = performance.now();
    timeout.current = window.setTimeout(() => onDismiss(id), remaining.current);
    interval.current = window.setInterval(() => {
      const next = Math.max(0, remaining.current - (performance.now() - startedAt.current));
      setProgress(next / duration);
    }, 50);
  };

  return <section
    className={`notification-toast notification-${type} ${paused ? "notification-paused" : ""} ${exiting ? "notification-exiting" : ""}`}
    role={type === "error" ? "alert" : "status"}
    onMouseEnter={pause}
    onMouseLeave={resume}
    onFocusCapture={pause}
    onBlurCapture={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) resume();
    }}
  >
    <span className="notification-icon"><Icon size={18} /></span>
    <span className="notification-copy"><strong>{title}</strong>{message && <small>{message}</small>}</span>
    <button className="notification-close" type="button" onClick={() => onDismiss(id)} aria-label="Dismiss notification"><X size={15} /></button>
    <span className="notification-progress" aria-hidden="true"><i style={{ transform: `scaleX(${progress})` }} /></span>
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
