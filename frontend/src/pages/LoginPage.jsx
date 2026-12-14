import { useEffect, useRef, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Activity, ArrowRight, Check, CheckCircle2, Eye, EyeOff, GraduationCap, LoaderCircle, LockKeyhole, Mail, ScanFace, ShieldCheck, Sparkles } from "lucide-react";
import { useAuth, roleHome } from "../context/AuthContext";
import { OperationFeedback, useNotifications } from "../components/ui";
import InteractiveLamp from "../components/InteractiveLamp";
import AuthTransition from "../components/AuthTransition";
import { errorMessage } from "../services/api";
import useRequestProgress from "../hooks/useRequestProgress";
import "./LoginPage.css";

const REMEMBERED_EMAIL_KEY = "smartattend_login_email";

export default function LoginPage() {
  const { user, ready, login } = useAuth();
  const [email, setEmail] = useState(() => window.localStorage.getItem(REMEMBERED_EMAIL_KEY) || "");
  const [password, setPassword] = useState("");
  const [rememberEmail, setRememberEmail] = useState(() => Boolean(window.localStorage.getItem(REMEMBERED_EMAIL_KEY)));
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [error, setError] = useState("");
  const [lampOn, setLampOn] = useState(false);
  const [loginRevealed, setLoginRevealed] = useState(false);
  const [showLoginPanel, setShowLoginPanel] = useState(false);
  const [authTransition, setAuthTransition] = useState(false);
  const [welcomeName, setWelcomeName] = useState("");
  const progress = useRequestProgress();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTimer = useRef(0);
  const hideLoginTimer = useRef(0);
  const loginInFlight = useRef(false);
  const notify = useNotifications();

  useEffect(() => () => {
    window.clearTimeout(redirectTimer.current);
    window.clearTimeout(hideLoginTimer.current);
  }, []);

  useEffect(() => {
    if (!lampOn) return undefined;

    const revealTimer = window.setTimeout(() => setLoginRevealed(true), 450);
    return () => window.clearTimeout(revealTimer);
  }, [lampOn]);

  if (ready && user && !authTransition) return <Navigate to={roleHome(user.role)} replace />;

  const submit = async (event) => {
    event.preventDefault();
    if (loginInFlight.current || authenticated) return;
    loginInFlight.current = true;
    setBusy(true);
    setAuthTransition(true);
    setAuthenticated(false);
    progress.reset();
    progress.begin();
    setError("");

    if (rememberEmail) window.localStorage.setItem(REMEMBERED_EMAIL_KEY, email.trim());
    else window.localStorage.removeItem(REMEMBERED_EMAIL_KEY);

    try {
      const profile = await login({ email: email.trim(), password });
      progress.finish();
      setAuthenticated(true);
      setWelcomeName(profile.name || email.trim().split("@")[0] || "there");
      const intendedPath = location.state?.from?.pathname;
      const rolePrefix = `/${profile.role}/`;
      const destination = intendedPath?.startsWith(rolePrefix) ? intendedPath : roleHome(profile.role);
      redirectTimer.current = window.setTimeout(() => navigate(destination, { replace: true }), 1800);
    } catch (requestError) {
      progress.finish();
      setAuthTransition(false);
      const status = requestError.response?.status;
      const message = status === 401 || status === 403 ? "Invalid email or password." : errorMessage(requestError);
      setError(message);
      notify.error("Login failed", message);
    } finally {
      loginInFlight.current = false;
      setBusy(false);
    }
  };

  const toggleLamp = () => {
    window.clearTimeout(hideLoginTimer.current);
    if (lampOn) {
      setLoginRevealed(false);
      setLampOn(false);
      hideLoginTimer.current = window.setTimeout(() => setShowLoginPanel(false), 520);
      return;
    }

    setShowLoginPanel(true);
    setLampOn(true);
  };

  const handleInvalidField = (event) => {
    const field = event.target;
    if (field.type === "email" && field.value && !field.validity.valid) {
      notify.error("Invalid email address", "Enter a valid university email address.");
      return;
    }
    notify.warning("Please complete all required fields", "Enter a valid university email and your password.");
  };

  const requestPasswordHelp = () => {
    notify.info("Password assistance", "Contact your university administrator for a password reset.");
  };

  return (
    <main className={`lamp-login-shell ${lampOn ? "lamp-is-on" : ""} ${loginRevealed ? "lamp-login-revealed" : ""}`}>
      <section className="lamp-scene" aria-label="Interactive SmartAttend lamp">
        <div className="lamp-scene-glow" aria-hidden="true" />
        <div className="lamp-scene-grain" aria-hidden="true" />
        <div className="lamp-brand">
          <span className="lamp-brand-mark"><GraduationCap size={19} /></span>
          <span>SmartAttend <b>AI</b></span>
          <span className="lamp-brand-caption">CAMPUS INTELLIGENCE</span>
        </div>
        <div className="lamp-art-wrap">
          <div className="lamp-particles" aria-hidden="true">
            {Array.from({ length: 14 }, (_, index) => <i key={index} className={`lamp-particle particle-${index + 1}`} />)}
          </div>
          <InteractiveLamp isOn={lampOn} onToggle={toggleLamp} />
          <div className="lamp-pull-instruction"><span aria-hidden="true">↓</span> Pull the switch to illuminate your workspace.</div>
          <div className="lamp-scene-copy">
            <span className="lamp-scene-eyebrow"><span /> YOUR CAMPUS, IN FOCUS</span>
            <h1>Every moment<br />counts.</h1>
            <p>One intelligent space for attendance, learning, and a smarter campus.</p>
            <div className="lamp-scene-proof"><ScanFace size={15} /><span>Smart attendance.<br /><b>Made simple.</b></span><i /><Activity size={15} /></div>
          </div>
        </div>
        <div className="lamp-scene-footer"><span>SECURE CAMPUS ACCESS</span><span>01 <i /> 03</span></div>
      </section>

      {showLoginPanel && <section className="lamp-login-panel" aria-hidden={!loginRevealed} inert={loginRevealed ? undefined : ""}>
        <div className={`lamp-login-card ${error ? "lamp-login-error" : ""}`}>
          <div className="lamp-card-brand">
            <span className="lamp-brand-mark"><GraduationCap size={19} /></span>
            <span>SmartAttend <b>AI</b></span>
          </div>
          <div className="lamp-login-secure"><ShieldCheck size={14} /> SECURE CAMPUS SIGN IN</div>
          <header className="lamp-login-heading">
            <span className="lamp-login-eyebrow">WELCOME BACK</span>
            <h2>Sign in to your<br /><span>workspace.</span></h2>
            <p>Pick up right where your campus day begins.</p>
          </header>

          <form onSubmit={submit} onInvalidCapture={handleInvalidField} className="lamp-login-form">
            <label className="lamp-field">
              <span>Email address</span>
              <div className={`lamp-input-wrap ${error ? "has-error" : ""}`}>
                <Mail size={17} aria-hidden="true" />
                <input type="email" autoComplete="username" required aria-invalid={Boolean(error)} value={email} onChange={(event) => { setEmail(event.target.value); setError(""); }} placeholder="name@university.edu" />
                {/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && <CheckCircle2 className="lamp-input-valid" size={16} aria-hidden="true" />}
              </div>
            </label>
            <label className="lamp-field">
              <span>Password</span>
              <div className={`lamp-input-wrap ${error ? "has-error" : ""}`}>
                <LockKeyhole size={17} aria-hidden="true" />
                <input type={visible ? "text" : "password"} autoComplete="current-password" required aria-invalid={Boolean(error)} value={password} onChange={(event) => { setPassword(event.target.value); setError(""); }} placeholder="Enter your password" />
                <button className="lamp-password-toggle" type="button" aria-label={visible ? "Hide password" : "Show password"} onClick={() => setVisible((value) => !value)}>{visible ? <EyeOff size={17} /> : <Eye size={17} />}</button>
              </div>
            </label>
            <div className="lamp-login-options">
              <label className="lamp-remember"><input type="checkbox" checked={rememberEmail} onChange={(event) => setRememberEmail(event.target.checked)} /><span className="lamp-checkbox" />Remember email on this device</label>
              <button className="lamp-forgot-link" type="button" onClick={requestPasswordHelp}>Forgot password?</button>
              <span className="lamp-login-role"><ShieldCheck size={13} /> Role-based access</span>
            </div>
            <button type="submit" className={`lamp-submit ${authenticated ? "is-success" : ""}`} disabled={busy || authenticated}>
              {busy ? <LoaderCircle size={17} className="spin" /> : authenticated ? <CheckCircle2 size={18} /> : <span className="lamp-submit-icon"><Sparkles size={15} /></span>}
              <span>{busy ? "Authenticating…" : authenticated ? "Login successful" : "Sign in securely"}</span>
              {authenticated ? <Check size={17} /> : <ArrowRight size={17} />}
            </button>
          </form>

          {(busy || authenticated || error) && <OperationFeedback
            progress={progress.progress}
            status={authenticated ? "success" : error ? "error" : "loading"}
            title={authenticated ? "Login Successful!" : error ? "Authentication failed" : "Securing your sign-in"}
            detail={authenticated ? "Welcome back. Opening your workspace…" : error || undefined}
            steps={["Initializing secure connection…", "Verifying credentials…", "Checking account permissions…", "Preparing your workspace…"]}
          />}
        </div>
        <footer className="lamp-panel-footer"><span><i /> ENCRYPTED CONNECTION</span><span>SMARTER CAMPUSES START HERE</span></footer>
      </section>}
      {authenticated && <AuthTransition type="success" name={welcomeName} />}
    </main>
  );
}
