import { useState } from "react";
import { ShieldCheck, UserRoundCog } from "lucide-react";
import { usersApi, errorMessage } from "../services/api";
import useAsync from "../hooks/useAsync";
import { EmptyState, Loading, Notice, PageTitle, StatusPill, useNotifications } from "../components/ui";

export default function UsersPage() {
  const { data: users, loading, error, reload } = useAsync(async () => (await usersApi.list()).data.users || [], []);
  const [actionError, setActionError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [message, setMessage] = useState("");
  const notify = useNotifications();

  const change = async (user, field, value) => {
    setBusyId(user.id);
    setActionError("");
    setMessage("");
    try {
      if (field === "role") await usersApi.role(user.id, value);
      else await usersApi.status(user.id, value);
      setMessage("Account access updated. The account's existing sessions have been revoked.");
      notify.success(field === "role" ? "User role updated" : "Account access updated", "Existing sessions have been revoked.");
    } catch (requestError) {
      const detail = errorMessage(requestError);
      setActionError(detail);
      notify.error("Could not update user access", detail);
      setBusyId("");
      return;
    }
    try {
      await reload();
    } catch (requestError) {
      const detail = errorMessage(requestError);
      setActionError(detail);
      notify.warning("Access updated, but the user list could not refresh", detail);
    } finally {
      setBusyId("");
    }
  };

  return <div className="stack-lg">
    <PageTitle eyebrow="ADMINISTRATION" title="User access" description="Review account status and assign roles only to users with an eligible active profile." />
    {actionError && <Notice>{actionError}</Notice>}{message && <Notice type="success">{message}</Notice>}
    <section className="panel table-panel">
      {loading ? <Loading /> : error ? <Notice>{error}</Notice> : !users?.length ? <EmptyState title="No user accounts found" /> :
        <div className="table-scroll"><table><thead><tr><th>User</th><th>Current role</th><th>Account status</th><th>Role management</th><th>Access</th></tr></thead><tbody>
          {users.map((user) => <tr key={user.id}><td><div className="person-cell"><span className="avatar avatar-table">{user.name?.slice(0, 1).toUpperCase()}</span><span><strong>{user.name}</strong><small>{user.email}</small></span></div></td><td><StatusPill value={user.role} /></td><td><StatusPill value={user.is_active ? "active" : "inactive"} /></td>
            <td><select className="table-select" aria-label={`Role for ${user.name}`} value={user.role} disabled={busyId === user.id} onChange={(event) => change(user, "role", event.target.value)}><option value="student">Student</option><option value="teacher">Teacher</option><option value="admin">Admin</option></select></td>
            <td><button className={`button ${user.is_active ? "button-secondary" : "button-primary"} button-sm`} disabled={busyId === user.id} onClick={() => change(user, "status", !user.is_active)}><ShieldCheck size={15} />{user.is_active ? "Deactivate" : "Activate"}</button></td>
          </tr>)}
        </tbody></table></div>}
    </section>
    <div className="info-note"><UserRoundCog size={17} /> Changing roles requires an active linked student or teacher profile. The API revokes tokens when role or status changes. Your own role and active status cannot be changed here.</div>
  </div>;
}
