import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, LoaderCircle, Save } from "lucide-react";
import { studentsApi, teachersApi, errorMessage } from "../services/api";
import { Button, Field, Loading, Notice, PageTitle } from "../components/ui";

const emptyStudent = { name: "", email: "", roll_number: "", department: "", semester: "1", password: "" };
const emptyTeacher = { name: "", email: "", employee_id: "", department: "", password: "" };

export default function PersonFormPage({ kind }) {
  const isStudent = kind === "students";
  const { id } = useParams();
  const editing = Boolean(id);
  const navigate = useNavigate();
  const [form, setForm] = useState(isStudent ? emptyStudent : emptyTeacher);
  const [loading, setLoading] = useState(editing);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!editing) return;
    let active = true;
    const load = async () => {
      try {
        const response = isStudent ? await studentsApi.get(id) : await teachersApi.get(id);
        const person = response.data;
        if (active) setForm({
          name: person.name || "",
          email: person.email || "",
          [isStudent ? "roll_number" : "employee_id"]: person[isStudent ? "roll_number" : "employee_id"] || "",
          department: person.department || "",
          ...(isStudent ? { semester: String(person.semester || 1) } : {}),
          ...(isStudent && person.is_active === false ? { is_active: false } : {}),
        });
      } catch (requestError) {
        if (active) setError(errorMessage(requestError));
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [editing, id, isStudent]);

  const update = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (editing) {
        const payload = {
          name: form.name,
          email: form.email,
          department: form.department,
          ...(isStudent ? { roll_number: form.roll_number, semester: Number(form.semester) } : { employee_id: form.employee_id }),
        };
        if (!isStudent && form.is_active !== undefined) payload.is_active = form.is_active;
        if (isStudent) await studentsApi.update(id, payload);
        else await teachersApi.update(id, payload);
      } else if (isStudent) {
        await studentsApi.createAccount({ ...form, semester: Number(form.semester) });
      } else {
        await teachersApi.create(form);
      }
      navigate(`/admin/${kind}`, { replace: true });
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Loading label={`Loading ${isStudent ? "student" : "teacher"}…`} />;
  const title = `${editing ? "Edit" : "Add"} ${isStudent ? "student" : "teacher"}`;
  return <div className="stack-lg">
    <Link className="back-link" to={`/admin/${kind}`}><ArrowLeft size={16} /> Back to {kind}</Link>
    <PageTitle eyebrow="ACCOUNT MANAGEMENT" title={title} description={editing ? "Update profile details. Passwords cannot be changed through this endpoint." : isStudent ? "Create a student login and profile using the backend's student registration API." : "Create a faculty profile and login. Teacher creation is restricted to administrators."} />
    <section className="panel form-panel">
      {error && <Notice>{error}</Notice>}
      {editing && form.is_active === false && <Notice>Student profile is deactivated. The API does not provide a student reactivation endpoint.</Notice>}
      <form className="form-grid" onSubmit={submit}>
        <Field label="Full name"><input required minLength="2" maxLength="100" value={form.name} onChange={update("name")} /></Field>
        <Field label="Email address"><input required type="email" value={form.email} onChange={update("email")} /></Field>
        <Field label={isStudent ? "Roll number" : "Employee ID"}><input required value={form[isStudent ? "roll_number" : "employee_id"]} onChange={update(isStudent ? "roll_number" : "employee_id")} /></Field>
        <Field label="Department"><input required value={form.department} onChange={update("department")} /></Field>
        {isStudent && <Field label="Semester"><input required type="number" min="1" max="12" value={form.semester} onChange={update("semester")} /></Field>}
        {!editing && <Field label="Temporary password" hint="At least 8 characters. Share securely with the account holder."><input required type="password" autoComplete="new-password" minLength="8" maxLength="128" value={form.password} onChange={update("password")} /></Field>}
        <div className="form-actions"><Button type="submit" disabled={busy || (editing && form.is_active === false)}>{busy ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />}{busy ? "Saving…" : editing ? "Save changes" : "Create account"}</Button><Link className="button button-secondary" to={`/admin/${kind}`}>Cancel</Link></div>
      </form>
    </section>
  </div>;
}
