import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Edit3, LoaderCircle, Plus, Search, UserRoundX } from "lucide-react";
import { studentsApi, teachersApi } from "../services/api";
import useAsync from "../hooks/useAsync";
import { Button, EmptyState, Loading, Notice, PageTitle, StatusPill, useNotifications } from "../components/ui";
import { errorMessage } from "../services/api";

export default function PeoplePage({ kind }) {
  const isStudent = kind === "students";
  const loader = async () => {
    const response = isStudent ? await studentsApi.list() : await teachersApi.list();
    return response.data[isStudent ? "students" : "teachers"] || [];
  };
  const { data: people, loading, error, reload } = useAsync(loader, [kind]);
  const [query, setQuery] = useState("");
  const [actionError, setActionError] = useState("");
  const [busyId, setBusyId] = useState("");
  const notify = useNotifications();
  const visible = useMemo(() => (people || []).filter((person) =>
    [person.name, person.email, person.roll_number, person.employee_id, person.department]
      .filter(Boolean).join(" ").toLowerCase().includes(query.toLowerCase())), [people, query]);
  const title = isStudent ? "Students" : "Teachers";

  const deactivate = async (person) => {
    if (!window.confirm(`Deactivate ${person.name}'s account? They will no longer be able to sign in.`)) return;
    setBusyId(person._id);
    setActionError("");
    try {
      if (isStudent) await studentsApi.deactivate(person._id);
      else await teachersApi.deactivate(person._id);
      notify({ type: "success", title: `${isStudent ? "Student" : "Teacher"} deactivated`, message: `${person.name}'s account was deactivated.` });
    } catch (requestError) {
      const message = errorMessage(requestError);
      setActionError(message);
      notify.error(`Could not deactivate ${isStudent ? "student" : "teacher"}`, message);
      setBusyId("");
      return;
    }
    try {
      await reload();
    } catch (requestError) {
      const message = errorMessage(requestError);
      setActionError(message);
      notify.warning("Account deactivated, but the list could not refresh", message);
    } finally {
      setBusyId("");
    }
  };

  return <div className="stack-lg">
    <PageTitle eyebrow="PEOPLE MANAGEMENT" title={title} description={isStudent ? "Create student logins, review enrollment details, and update student records." : "Manage faculty profiles and authorized teacher accounts."} actions={<Link className="button button-primary" to={`/${isStudent ? "admin/students" : "admin/teachers"}/new`}><Plus size={17} /> Add {isStudent ? "student" : "teacher"}</Link>} />
    {actionError && <Notice>{actionError}</Notice>}
    <section className="panel table-panel">
      <div className="list-toolbar"><div className="search-field"><Search size={17} /><input placeholder={`Search ${title.toLowerCase()}…`} value={query} onChange={(event) => setQuery(event.target.value)} /></div><span className="result-count">{visible.length} {visible.length === 1 ? "record" : "records"}</span></div>
      {loading ? <Loading /> : error ? <Notice>{error}</Notice> : visible.length === 0 ? <EmptyState title={people?.length ? "No matching records" : `No ${title.toLowerCase()} yet`}>Create an account to see it listed here.</EmptyState> :
        <div className="table-scroll"><table><thead><tr><th>Name</th><th>{isStudent ? "Roll number" : "Employee ID"}</th><th>Email</th><th>Department</th>{isStudent && <th>Semester</th>}<th>Status</th><th className="actions-col">Actions</th></tr></thead><tbody>
          {visible.map((person) => <tr key={person._id}>
            <td><div className="person-cell"><span className="avatar avatar-table">{person.name?.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span><strong>{person.name}</strong></div></td>
            <td>{isStudent ? person.roll_number : person.employee_id}</td><td>{person.email}</td><td>{person.department}</td>
            {isStudent && <td>{person.semester}</td>}
            <td><StatusPill value={person.is_active === false ? "inactive" : "active"} /></td>
            <td className="row-actions"><Link className="icon-button" to={`/admin/${kind}/${person._id}/edit`} title="Edit"><Edit3 size={16} /></Link><Button variant="icon-danger" disabled={busyId === person._id || person.is_active === false} onClick={() => deactivate(person)} title="Deactivate">{busyId === person._id ? <LoaderCircle size={16} className="spin" /> : <UserRoundX size={16} />}</Button></td>
          </tr>)}
        </tbody></table></div>}
    </section>
  </div>;
}
