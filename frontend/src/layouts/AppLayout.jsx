import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Activity, BookOpen, ChartNoAxesCombined, ChevronLeft, ChevronRight, CircleUserRound,
  GraduationCap, LayoutDashboard, LogOut, Menu, QrCode, ScanFace, Settings2, Users, X,
} from "lucide-react";
import { useRef, useState } from "react";
import { useAuth, roleHome } from "../context/AuthContext";
import { errorMessage } from "../services/api";
import { useNotifications } from "../components/ui";
import AuthTransition from "../components/AuthTransition";

const linksByRole = {
  admin: [
    ["Dashboard", "/admin/dashboard", LayoutDashboard],
    ["Students", "/admin/students", GraduationCap],
    ["Teachers", "/admin/teachers", Users],
    ["Courses", "/admin/courses", BookOpen],
    ["Attendance", "/admin/attendance", Activity],
    ["Analytics", "/admin/analytics", ChartNoAxesCombined],
    ["QR attendance", "/admin/qr", QrCode],
    ["Face recognition", "/admin/face", ScanFace],
    ["User access", "/admin/users", Settings2],
    ["My profile", "/admin/profile", CircleUserRound],
  ],
  teacher: [
    ["Dashboard", "/teacher/dashboard", LayoutDashboard],
    ["My courses", "/teacher/courses", BookOpen],
    ["Attendance", "/teacher/attendance", Activity],
    ["Reports", "/teacher/analytics", ChartNoAxesCombined],
    ["QR attendance", "/teacher/qr", QrCode],
    ["Face recognition", "/teacher/face", ScanFace],
    ["My profile", "/teacher/profile", CircleUserRound],
  ],
  student: [
    ["Dashboard", "/student/dashboard", LayoutDashboard],
    ["My courses", "/student/courses", BookOpen],
    ["Attendance history", "/student/attendance", Activity],
    ["Scan QR", "/student/qr", QrCode],
    ["Face recognition", "/student/face", ScanFace],
    ["My profile", "/student/profile", CircleUserRound],
  ],
};

export default function AppLayout() {
  const { user, logout } = useAuth();
  const notify = useNotifications();
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [logoutStage, setLogoutStage] = useState("");
  const logoutInProgress = useRef(false);
  const links = linksByRole[user?.role] || [];
  const initials = (user?.name || "U").split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  const isDashboard = location.pathname.endsWith("/dashboard");

  const signOut = async () => {
    if (logoutInProgress.current) return;
    logoutInProgress.current = true;
    setLogoutStage("signing-out");
    await new Promise((resolve) => window.setTimeout(resolve, 420));
    try {
      await logout();
      notify.success("Signed out successfully");
    } catch (requestError) {
      notify.warning("Signed out on this device", errorMessage(requestError));
    } finally {
      setLogoutStage("complete");
      await new Promise((resolve) => window.setTimeout(resolve, 680));
      navigate("/login", { replace: true });
    }
  };

  return (
    <div className={`app-shell ${isDashboard ? "dashboard-entering" : ""} ${logoutStage ? "logging-out" : ""}`}>
      {open && <button aria-label="Close menu" className="mobile-scrim" onClick={() => setOpen(false)} />}
      <aside className={`sidebar ${open ? "sidebar-open" : ""} ${collapsed ? "sidebar-collapsed" : ""}`}>
        <div className="brand-lockup">
          <div className="brand-mark"><GraduationCap size={23} /></div>
          <div><strong>SmartAttend</strong><small>UNIVERSITY PORTAL</small></div>
          <button className="sidebar-collapse-toggle" onClick={() => setCollapsed((value) => !value)} aria-label={collapsed ? "Expand navigation" : "Collapse navigation"} title={collapsed ? "Expand navigation" : "Collapse navigation"}>{collapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}</button>
          <button className="sidebar-close" onClick={() => setOpen(false)} aria-label="Close navigation"><X size={19} /></button>
        </div>
        <div className="nav-section-label">WORKSPACE</div>
        <nav className="side-nav">
          {links.map(([label, to, Icon]) => (
            <NavLink key={to} to={to} title={collapsed ? label : undefined} onClick={() => setOpen(false)} className={({ isActive }) => `nav-link ${isActive ? "nav-link-active" : ""}`}>
              <Icon size={18} strokeWidth={1.8} /><span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="profile-chip">
            <div className="avatar">{initials}</div>
            <div className="profile-chip-text"><strong>{user?.name}</strong><span>{user?.role}</span></div>
            <button className="icon-button signout-icon" onClick={signOut} title="Sign out" aria-label="Sign out"><LogOut size={17} /></button>
          </div>
        </div>
      </aside>
      <main className="main-shell">
        <header className="topbar">
          <button className="menu-toggle" onClick={() => setOpen(true)} aria-label="Open navigation"><Menu size={21} /></button>
          <div className="breadcrumb">SmartAttend <span>/</span> <b>{user?.role} workspace</b></div>
          <div className="topbar-right">
            <span className="topbar-date">{new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(new Date())}</span>
            <div className="avatar avatar-small">{initials}</div>
          </div>
        </header>
        <div className="page-content"><Outlet /></div>
        <footer className="app-footer"><span>SmartAttend AI</span><span>University attendance management</span></footer>
      </main>
      {logoutStage && <AuthTransition type="logout" stage={logoutStage} />}
    </div>
  );
}
