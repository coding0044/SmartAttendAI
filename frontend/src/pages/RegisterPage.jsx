import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, GraduationCap, LoaderCircle } from "lucide-react";
import { studentsApi, errorMessage } from "../services/api";
import { Field, Notice } from "../components/ui";

export default function RegisterPage() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [form, setForm] = useState({ name: "", email: "", roll_number: "", department: "", semester: "1", password: "" });
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await studentsApi.createAccount({ ...form, semester: Number(form.semester) });
      setSuccess("Account created. You can now sign in with your university email.");
      setTimeout(() => navigate("/login", { replace: true }), 1200);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  return <div className="login-shell register-shell">
    <div className="login-aside"><div className="login-brand"><span className="brand-mark"><GraduationCap size={24} /></span><b>SmartAttend</b></div><div className="login-aside-content"><div className="login-kicker">STUDENT ACCESS</div><h1>Your campus,<br /><span>all in one place.</span></h1><p>Create a student sign-in using your existing university enrollment details.</p></div><div className="login-aside-footer">SmartAttend AI <span>·</span> University management</div></div>
    <main className="login-main"><section className="login-card register-card">
      <Link to="/login" className="back-link"><ArrowLeft size={16} /> Back to sign in</Link>
      <div className="login-heading"><span className="eyebrow">STUDENT REGISTRATION</span><h2>Create your account</h2><p>Use the details held by your university.</p></div>
      {error && <Notice>{error}</Notice>}{success && <Notice type="success">{success}</Notice>}
      <form className="login-form register-form" onSubmit={submit}>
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
