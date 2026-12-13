import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Check, GraduationCap, LoaderCircle } from "lucide-react";
import { studentsApi, errorMessage } from "../services/api";
import { Field, Notice, OperationFeedback, useNotifications } from "../components/ui";
import useRequestProgress from "../hooks/useRequestProgress";

export default function RegisterPage() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [registered, setRegistered] = useState(null);
  const progress = useRequestProgress();
  const notify = useNotifications();
  const redirectTimer = useRef(0);
  const [form, setForm] = useState({ name: "", email: "", roll_number: "", department: "", semester: "1", password: "" });
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));

  useEffect(() => () => window.clearTimeout(redirectTimer.current), []);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    progress.reset();
    progress.begin();
    setError("");
    setSuccess("");
    try {
      await studentsApi.createAccount({ ...form, semester: Number(form.semester) });
      progress.finish();
      setRegistered({ ...form });
      setSuccess("Account created. You can now sign in with your university email.");
      notify.success("Student account created", "You can now sign in with your university email.");
      redirectTimer.current = window.setTimeout(() => navigate("/login", { replace: true }), 1700);
    } catch (requestError) {
      progress.finish();
      const message = errorMessage(requestError);
      setError(message);
      notify.error("Registration failed", message);
    } finally {
      setBusy(false);
    }
  };

  if (registered) return <div className="login-shell register-shell">
    <div className="login-aside"><div className="login-brand"><span className="brand-mark"><GraduationCap size={24} /></span><b>SmartAttend AI</b></div><div className="login-aside-content"><div className="login-kicker">STUDENT ACCESS</div><h1>Your campus,<br /><span>all in one place.</span></h1><p>Your student workspace is ready when you are.</p></div><div className="login-aside-footer">SMARTER CAMPUSES START HERE</div></div>
    <main className="login-main"><section className="login-card registration-success registration-success-compact">
      <div className="registration-success-icon"><Check size={30} /></div><span className="eyebrow">ACCOUNT CREATED</span><h1>You're all set, {registered.name.split(" ")[0]}.</h1><p>Your student account is ready. Sign in with your university email to continue.</p>
      <div className="registered-profile-card"><div className="registered-avatar"><GraduationCap size={24} /></div><div><strong>{registered.name}</strong><span>{registered.roll_number} · {registered.department}</span><small>{registered.email}</small></div><i><Check size={16} /></i></div>
      <OperationFeedback progress={100} status="success" title="Registration complete" detail="Your account was confirmed by the registration service." />
      <Link to="/login" className="button button-primary">Continue to sign in <span>→</span></Link>
    </section></main>
  </div>;

  return <div className="login-shell register-shell">
    <div className="login-aside"><div className="login-brand"><span className="brand-mark"><GraduationCap size={24} /></span><b>SmartAttend</b></div><div className="login-aside-content"><div className="login-kicker">STUDENT ACCESS</div><h1>Your campus,<br /><span>all in one place.</span></h1><p>Create a student sign-in using your existing university enrollment details.</p></div><div className="login-aside-footer">SmartAttend AI <span>·</span> University management</div></div>
    <main className="login-main"><section className="login-card register-card">
      <Link to="/login" className="back-link"><ArrowLeft size={16} /> Back to sign in</Link>
      <div className="login-heading"><span className="eyebrow">STUDENT REGISTRATION</span><h2>Create your account</h2><p>Use the details held by your university.</p></div>
      {error && <Notice>{error}</Notice>}{success && <Notice type="success">{success}</Notice>}
      {(busy || error) && <OperationFeedback progress={progress.progress} status={error && !busy ? "error" : "loading"} title={error && !busy ? "Registration failed" : "Creating your student account"} detail={error && !busy ? error : undefined} />}
      <form className="login-form register-form" onSubmit={submit} onInvalidCapture={() => notify.warning("Please complete all required fields", "Check the student details and password requirements.")}>
        <Field label="Full name"><input required minLength="2" maxLength="100" value={form.name} onChange={set("name")} /></Field>
        <Field label="University email"><input required type="email" value={form.email} onChange={set("email")} /></Field>
        <Field label="Roll number"><input required value={form.roll_number} onChange={set("roll_number")} /></Field>
        <Field label="Department"><input required value={form.department} onChange={set("department")} /></Field>
        <Field label="Semester"><input required type="number" min="1" max="12" value={form.semester} onChange={set("semester")} /></Field>
        <Field label="Password" hint="At least 8 characters"><input required type="password" minLength="8" maxLength="128" autoComplete="new-password" value={form.password} onChange={set("password")} /></Field>
        <button className="button button-primary login-submit" type="submit" disabled={busy}>{busy && <LoaderCircle size={17} className="spin" />}{busy ? "Creating account…" : "Create student account"}<span>→</span></button>
      </form>
      <p className="login-help">Teacher and administrator accounts are created by university administrators.</p>
    </section></main>
  </div>;
}
