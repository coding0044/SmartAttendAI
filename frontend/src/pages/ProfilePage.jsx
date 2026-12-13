import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { studentsApi, teachersApi, usersApi, errorMessage } from "../services/api";
import { Button, Field, Loading, Notice, PageTitle, StatusPill, useNotifications } from "../components/ui";

export default function ProfilePage() {
  const { user, refreshUser } = useAuth();
  const notify = useNotifications();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [form, setForm] = useState({ name: "", email: "" });

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const requests = [usersApi.me()];
        if (user.role === "student") requests.push(studentsApi.me());
        if (user.role === "teacher") requests.push(teachersApi.me());
        const responses = await Promise.all(requests);
        const merged = { ...responses[0].data, ...(responses[1]?.data || {}) };
        if (active) {
          setProfile(merged);
          setForm({ name: merged.name || "", email: merged.email || "" });
        }
      } catch (requestError) {
        if (active) setError(errorMessage(requestError));
      } finally { if (active) setLoading(false); }
    };
    load();
    return () => { active = false; };
  }, [user.role]);

  const save = async (event) => {
    event.preventDefault();
    setBusy(true); setError(""); setMessage("");
    try {
      await studentsApi.updateMe(form);
      setProfile((current) => ({ ...current, ...form }));
      setMessage("Profile updated.");
      notify.success("Profile updated successfully");
    } catch (requestError) {
      const message = errorMessage(requestError);
      setError(message);
      notify.error("Profile update failed", message);
      setBusy(false);
      return;
    }

    try {
      await refreshUser();
    } catch (requestError) {
      const detail = errorMessage(requestError);
      setError(detail);
      notify.warning("Profile saved, but session details could not refresh", detail);
    } finally { setBusy(false); }
  };

  if (loading) return <Loading label="Loading your profile…" />;
  const name = profile?.name || "University user";
  const initials = name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return <div className="stack-lg">
    <PageTitle eyebrow="ACCOUNT" title="My profile" description="Personal account and role-specific university profile details." />
    {error && <Notice>{error}</Notice>}{message && <Notice type="success">{message}</Notice>}
    {profile && <section className="panel profile-header-card"><div className="avatar avatar-profile">{initials}</div><div><h2>{name}</h2><p>{profile.email}</p><StatusPill value={user.role} /></div></section>}
    {user.role === "student" ? <section className="panel form-panel"><div className="panel-heading"><div><h2>Personal information</h2><p>Name and email are editable through your student profile endpoint.</p></div></div><form className="form-grid" onSubmit={save} onInvalidCapture={() => notify.warning("Please complete all required fields", "Enter a valid name and email address.")}><Field label="Full name"><input required minLength="2" maxLength="100" value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} /></Field><Field label="Email address"><input type="email" required value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} /></Field><div className="form-actions"><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save profile"}</Button></div></form></section> :
      <section className="panel profile-details"><div className="panel-heading"><div><h2>University information</h2><p>Information linked to your active account.</p></div></div><dl className="detail-grid"><Detail label="Full name" value={profile?.name} /><Detail label="Email" value={profile?.email} /><Detail label="Role" value={profile?.role} /><Detail label="Department" value={profile?.department} /><Detail label={user.role === "teacher" ? "Employee ID" : "Roll number"} value={user.role === "teacher" ? profile?.employee_id : profile?.roll_number} />{user.role === "student" && <Detail label="Semester" value={profile?.semester} />}</dl>{user.role === "teacher" && <div className="info-note">The teacher API provides profile read and admin-managed update endpoints; self-editing is not supported.</div>}</section>}
  </div>;
}

function Detail({ label, value }) {
  return <div><dt>{label}</dt><dd>{value ?? "—"}</dd></div>;
}
