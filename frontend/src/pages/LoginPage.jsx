import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff, GraduationCap, LoaderCircle, LockKeyhole, Mail, ShieldCheck } from "lucide-react";
import { useAuth, roleHome } from "../context/AuthContext";
import { Notice } from "../components/ui";
import { errorMessage } from "../services/api";

export default function LoginPage() {
  const { user, ready, login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const location = useLocation();

  if (ready && user) return <Navigate to={roleHome(user.role)} replace />;

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const profile = await login({ email: email.trim(), password });
      const intendedPath = location.state?.from?.pathname;
      const rolePrefix = `/${profile.role}/`;
      navigate(intendedPath?.startsWith(rolePrefix) ? intendedPath : roleHome(profile.role), { replace: true });
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-shell">
      <div className="login-aside">
        <div className="login-brand"><span className="brand-mark"><GraduationCap size={24} /></span><b>SmartAttend</b></div>
        <div className="login-aside-content">
          <div className="login-kicker">A BETTER CAMPUS DAY</div>
          <h1>Attendance,<br /><span>thoughtfully managed.</span></h1>
          <p>One secure workspace for university teams, teaching staff, and students.</p>
          <div className="login-assurance"><ShieldCheck size={18} /><span>Secure access based on your university role</span></div>
        </div>
        <div className="login-aside-footer">SmartAttend AI <span>·</span> University management</div>
      </div>
      <main className="login-main">
        <section className="login-card">
          <div className="login-heading"><span className="login-mobile-mark"><GraduationCap size={21} /></span><span className="eyebrow">WELCOME BACK</span><h2>Sign in to your account</h2><p>Use your university email and password to continue.</p></div>
          {error && <Notice>{error}</Notice>}
          <form onSubmit={submit} className="login-form">
            <label className="field"><span>Email address</span><div className="input-icon-wrap"><Mail size={17} /><input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@university.edu" /></div></label>
            <label className="field"><span>Password</span><div className="input-icon-wrap"><LockKeyhole size={17} /><input type={visible ? "text" : "password"} autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter your password" /><button className="password-toggle" type="button" aria-label={visible ? "Hide password" : "Show password"} onClick={() => setVisible((value) => !value)}>{visible ? <EyeOff size={17} /> : <Eye size={17} />}</button></div></label>
            <button type="submit" className="button button-primary login-submit" disabled={busy}>{busy && <LoaderCircle size={17} className="spin" />}{busy ? "Signing in…" : "Sign in"}<span>→</span></button>
          </form>
          <div className="login-divider"><span>ACCOUNT ACCESS</span></div>
          <p className="login-footnote">Student self-registration is available to eligible students. <Link to="/register">Create a student account</Link></p>
          <p className="login-help">Need access? Contact your university administrator.</p>
        </section>
      </main>
    </div>
  );
}
