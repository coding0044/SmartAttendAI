import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { Activity, ArrowUpRight, Check, CheckCircle2, Eye, EyeOff, GraduationCap, LoaderCircle, LockKeyhole, Mail, ScanFace, ShieldCheck, Sparkles } from "lucide-react";
import { useAuth, roleHome } from "../context/AuthContext";
import { OperationFeedback } from "../components/ui";
import { errorMessage } from "../services/api";
import useRequestProgress from "../hooks/useRequestProgress";

export default function LoginPage() {
  const { user, ready, login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [error, setError] = useState("");
  const progress = useRequestProgress();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTimer = useRef(0);

  useEffect(() => () => window.clearTimeout(redirectTimer.current), []);

  if (ready && user) return <Navigate to={roleHome(user.role)} replace />;

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setAuthenticated(false);
    progress.reset();
    progress.begin();
    setError("");
    try {
      const profile = await login({ email: email.trim(), password });
      progress.finish();
      setAuthenticated(true);
      const intendedPath = location.state?.from?.pathname;
      const rolePrefix = `/${profile.role}/`;
      const destination = intendedPath?.startsWith(rolePrefix) ? intendedPath : roleHome(profile.role);
      redirectTimer.current = window.setTimeout(() => navigate(destination, { replace: true }), 1000);
    } catch (requestError) {
      progress.finish();
      const status = requestError.response?.status;
      setError(status === 401 || status === 403 ? "Invalid email or password." : errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-shell">
      <div className="login-aside">
        <div className="login-brand"><span className="brand-mark"><GraduationCap size={24} /></span><b>SmartAttend<span> AI</span></b><span className="login-brand-status"><i /> CAMPUS INTELLIGENCE</span></div>
        <div className="login-orbit-art" aria-hidden="true">
          <div className="orbit orbit-one" /><div className="orbit orbit-two" />
          <div className="art-glow" />
          <div className="attendance-visual">
            <div className="visual-topline"><span><i /> LIVE RECOGNITION</span><ScanFace size={17} /></div>
            <div className="face-visual"><div className="face-portrait"><span className="portrait-hair" /><span className="portrait-head" /><span className="portrait-neck" /><span className="portrait-shoulders" /></div><div className="face-frame frame-tl" /><div className="face-frame frame-tr" /><div className="face-frame frame-bl" /><div className="face-frame frame-br" /><div className="face-scanline" /><span className="face-match"><Check size={12} /> MATCH FOUND</span></div>
            <div className="visual-footer"><span><b>Jordan Lee</b><small>Student · CS-2048</small></span><span className="visual-confidence">98.4%<small>CONFIDENCE</small></span></div>
          </div>
          <div className="float-card float-card-qr"><span className="qr-mosaic"><i /><i /><i /><i /><i /><i /><i /><i /><i /></span><span><b>QR verified</b><small>Just now</small></span><Check size={15} /></div>
          <div className="float-card float-card-activity"><span className="activity-icon"><Activity size={17} /></span><span><b>Attendance insight</b><small>Today's check-ins</small></span><strong>+12.8%</strong></div>
          <div className="float-spark spark-one"><Sparkles size={16} /></div><div className="float-spark spark-two"><Sparkles size={12} /></div>
        </div>
        <div className="login-aside-content">
          <div className="login-kicker">THE SMARTER WAY TO SHOW UP</div>
          <h1>Attendance,<br /><span>intelligently managed.</span></h1>
          <p>One intelligent workspace that brings every campus moment into focus.</p>
          <div className="login-assurance"><ShieldCheck size={18} /><span>Secure access based on your university role</span></div>
        </div>
        <div className="login-aside-footer"><span>SMARTER CAMPUSES START HERE</span><span className="login-footer-arrow"><ArrowUpRight size={16} /></span></div>
      </div>
      <main className="login-main">
        <section className={`login-card ${error ? "login-card-error" : ""}`}>
          <div className="login-secure-label"><ShieldCheck size={14} /> SECURE CAMPUS ACCESS</div>
          <div className="login-heading"><span className="login-mobile-mark"><GraduationCap size={21} /></span><span className="eyebrow">WELCOME BACK</span><h2>Sign in to continue</h2><p>Your university workspace is one secure sign-in away.</p></div>
          <form onSubmit={submit} className="login-form">
            <label className="field"><span>Email address</span><div className={`input-icon-wrap ${error ? "input-invalid" : ""} ${/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? "input-validated" : ""}`}><Mail size={17} /><input type="email" autoComplete="username" required aria-invalid={Boolean(error)} value={email} onChange={(event) => { setEmail(event.target.value); setError(""); }} placeholder="name@university.edu" />{/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && <CheckCircle2 className="input-valid-icon" size={16} />}</div></label>
            <label className="field"><span>Password</span><div className={`input-icon-wrap ${error ? "input-invalid" : ""} ${password ? "input-validated" : ""}`}><LockKeyhole size={17} /><input type={visible ? "text" : "password"} autoComplete="current-password" required aria-invalid={Boolean(error)} value={password} onChange={(event) => { setPassword(event.target.value); setError(""); }} placeholder="Enter your password" />{password && <CheckCircle2 className="input-valid-icon" size={16} />}<button className="password-toggle" type="button" aria-label={visible ? "Hide password" : "Show password"} onClick={() => setVisible((value) => !value)}>{visible ? <EyeOff size={17} /> : <Eye size={17} />}</button></div></label>
            <button type="submit" className={`button button-primary login-submit ${authenticated ? "login-submit-success" : ""}`} disabled={busy || authenticated}>
              {busy ? <LoaderCircle size={17} className="spin" /> : authenticated ? <CheckCircle2 size={18} /> : null}
              {busy ? "Authenticating…" : authenticated ? "Login Successful!" : "Sign in"}<span>{authenticated ? <Check size={17} /> : "→"}</span>
            </button>
          </form>
          {(busy || authenticated || error) && <OperationFeedback
            progress={progress.progress}
            status={authenticated ? "success" : error ? "error" : "loading"}
            title={authenticated ? "Login Successful!" : error ? "Authentication failed" : "Securing your sign-in"}
            detail={authenticated ? "Welcome back. Opening your workspace…" : error ? error : undefined}
            steps={["Initializing secure connection…", "Verifying credentials…", "Checking account permissions…", "Preparing your workspace…"]}
          />}
          <div className="login-divider"><span>ACCOUNT ACCESS</span></div>
          <p className="login-footnote">Student self-registration is available to eligible students. <Link to="/register">Create a student account</Link></p>
          <p className="login-help">Need access? Contact your university administrator.</p>
        </section>
      </main>
    </div>
  );
}
