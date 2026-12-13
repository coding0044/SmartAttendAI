import { useMemo, useState } from "react";
import { BookOpen, Edit3, Plus, Search, Trash2, Users } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { coursesApi, studentsApi, teachersApi, errorMessage } from "../services/api";
import useAsync from "../hooks/useAsync";
import { Button, EmptyState, Field, Loading, Modal, Notice, PageTitle, StatusPill, useNotifications } from "../components/ui";

const blankCourse = { course_code: "", title: "", department: "", semester: "1", teacher_id: "" };

export default function CoursesPage() {
  const { user } = useAuth();
  const isAdmin = user.role === "admin";
  const isStudent = user.role === "student";
  const notify = useNotifications();
  const { data: courses, loading, error, reload } = useAsync(async () => (await coursesApi.list()).data.courses || [], [user.role]);
  const { data: teachers } = useAsync(async () => isAdmin ? (await teachersApi.list()).data.teachers || [] : [], [isAdmin]);
  const [dialog, setDialog] = useState(null);
  const [form, setForm] = useState(blankCourse);
  const [roster, setRoster] = useState([]);
  const [students, setStudents] = useState([]);
  const [studentId, setStudentId] = useState("");
  const [query, setQuery] = useState("");
  const [errorMessageText, setErrorMessageText] = useState("");
  const [busy, setBusy] = useState(false);
  const visible = useMemo(() => (courses || []).filter((course) =>
    `${course.title} ${course.course_code} ${course.department}`.toLowerCase().includes(query.toLowerCase())), [courses, query]);

  const openNew = () => { setErrorMessageText(""); setForm(blankCourse); setDialog({ type: "form" }); };
  const openEdit = (course) => {
    setErrorMessageText("");
    setForm({ course_code: course.course_code || "", title: course.title || "", department: course.department || "", semester: String(course.semester || 1), teacher_id: course.teacher_id || "" });
    setDialog({ type: "form", course });
  };
  const saveCourse = async (event) => {
    event.preventDefault();
    setBusy(true);
    setErrorMessageText("");
    try {
      const payload = { ...form, semester: Number(form.semester), teacher_id: form.teacher_id || null };
      if (dialog.course) await coursesApi.update(dialog.course._id, payload);
      else await coursesApi.create(payload);
      setDialog(null);
      notify.success(dialog.course ? "Course updated" : "Course created");
      try {
        await reload();
      } catch (requestError) {
        const detail = errorMessage(requestError);
        setErrorMessageText(detail);
        notify.warning("Course saved, but the list could not refresh", detail);
      }
    } catch (requestError) {
      const detail = errorMessage(requestError);
      setErrorMessageText(detail);
      notify.error("Could not save course", detail);
    } finally {
      setBusy(false);
    }
  };
  const deactivate = async (course) => {
    if (!window.confirm(`Deactivate ${course.course_code} — ${course.title}?`)) return;
    setErrorMessageText("");
    try {
      await coursesApi.deactivate(course._id);
      notify.success("Course deactivated", `${course.course_code} — ${course.title}`);
      try {
        await reload();
      } catch (requestError) {
        const detail = errorMessage(requestError);
        setErrorMessageText(detail);
        notify.warning("Course deactivated, but the list could not refresh", detail);
      }
    } catch (requestError) {
      const detail = errorMessage(requestError);
      setErrorMessageText(detail);
      notify.error("Could not deactivate course", detail);
    }
  };
  const openRoster = async (course) => {
    setBusy(true);
    setErrorMessageText("");
    try {
      const [rosterResponse, studentResponse] = await Promise.all([
        coursesApi.students(course._id),
        isAdmin ? studentsApi.list() : Promise.resolve({ data: { students: [] } }),
      ]);
      setRoster(rosterResponse.data.students || []);
      setStudents(studentResponse.data.students || []);
      setStudentId("");
      setDialog({ type: "roster", course });
    } catch (requestError) {
      const detail = errorMessage(requestError);
      setErrorMessageText(detail);
      notify.error("Could not load course roster", detail);
    } finally {
      setBusy(false);
    }
  };
  const enroll = async () => {
    if (!studentId || !dialog?.course) return;
    setBusy(true);
    setErrorMessageText("");
    try {
      await coursesApi.enroll(dialog.course._id, studentId);
      notify.success("Student enrolled in course");
      setStudentId("");
      try {
        const response = await coursesApi.students(dialog.course._id);
        setRoster(response.data.students || []);
      } catch (requestError) {
        const detail = errorMessage(requestError);
        setErrorMessageText(detail);
        notify.warning("Student enrolled, but the roster could not refresh", detail);
      }
    } catch (requestError) {
      const detail = errorMessage(requestError);
      setErrorMessageText(detail);
      notify.error("Could not enroll student", detail);
    } finally {
      setBusy(false);
    }
  };
  const unenroll = async (student) => {
    setBusy(true);
    setErrorMessageText("");
    try {
      await coursesApi.unenroll(dialog.course._id, student._id);
      setRoster((current) => current.filter((entry) => entry._id !== student._id));
      notify.success("Student removed from course", student.name);
    } catch (requestError) {
      const detail = errorMessage(requestError);
      setErrorMessageText(detail);
      notify.error("Could not remove student", detail);
    } finally {
      setBusy(false);
    }
  };

  return <div className="stack-lg">
    <PageTitle eyebrow="COURSE MANAGEMENT" title={isStudent ? "My courses" : isAdmin ? "Courses" : "Assigned courses"} description={isStudent ? "Courses currently enrolled to your student account." : isAdmin ? "Create courses, assign instructors, and manage course rosters." : "Your assigned teaching courses and enrolled students."} actions={isAdmin && <Button onClick={openNew}><Plus size={17} /> Add course</Button>} />
    {errorMessageText && <Notice>{errorMessageText}</Notice>}
    {isStudent && <div className="info-note">Your API returns only courses you are already enrolled in. Ask an administrator to add you to a course; no public course catalog endpoint is available.</div>}
    <section className="panel table-panel">
      {!isStudent && <div className="list-toolbar"><div className="search-field"><Search size={17} /><input placeholder="Search courses…" value={query} onChange={(event) => setQuery(event.target.value)} /></div><span className="result-count">{visible.length} courses</span></div>}
      {loading ? <Loading /> : error ? <Notice>{error}</Notice> : visible.length === 0 ? <EmptyState title="No courses found">{isStudent ? "Your enrolled courses will appear here." : "Add a course or adjust your search."}</EmptyState> :
        <div className="table-scroll"><table><thead><tr><th>Course</th><th>Department</th><th>Semester</th><th>Instructor</th>{isAdmin && <th>Students</th>}<th>Status</th>{(isAdmin || user.role === "teacher") && <th className="actions-col">Actions</th>}</tr></thead><tbody>
          {visible.map((course) => <tr key={course._id}><td><div className="course-cell"><span className="course-initial"><BookOpen size={16} /></span><span><strong>{course.title}</strong><small>{course.course_code}</small></span></div></td><td>{course.department}</td><td>{course.semester}</td><td>{isAdmin ? (teachers || []).find((teacher) => teacher._id === course.teacher_id)?.name || "Unassigned" : user.role === "teacher" ? "Assigned to you" : "—"}</td>
            {isAdmin && <td>{course.student_ids?.length ?? "—"}</td>}<td><StatusPill value={course.is_active === false ? "inactive" : "active"} /></td>
            {(isAdmin || user.role === "teacher") && <td className="row-actions"><button className="icon-button" title="View roster" onClick={() => openRoster(course)}><Users size={16} /></button>{isAdmin && <><button className="icon-button" title="Edit course" onClick={() => openEdit(course)}><Edit3 size={16} /></button><button className="icon-button danger-icon" title="Deactivate course" onClick={() => deactivate(course)}><Trash2 size={16} /></button></>}</td>}
          </tr>)}
        </tbody></table></div>}
    </section>

    {dialog?.type === "form" && <Modal title={dialog.course ? "Edit course" : "Create course"} onClose={() => setDialog(null)}>
      {errorMessageText && <Notice>{errorMessageText}</Notice>}
      <form className="form-grid modal-form" onSubmit={saveCourse} onInvalidCapture={() => notify.warning("Please complete all required fields", "Course code, title, department, and semester are required.")}>
        <Field label="Course code"><input required value={form.course_code} onChange={(event) => setForm((v) => ({ ...v, course_code: event.target.value }))} /></Field>
        <Field label="Course title"><input required value={form.title} onChange={(event) => setForm((v) => ({ ...v, title: event.target.value }))} /></Field>
        <Field label="Department"><input required value={form.department} onChange={(event) => setForm((v) => ({ ...v, department: event.target.value }))} /></Field>
        <Field label="Semester"><input required type="number" min="1" value={form.semester} onChange={(event) => setForm((v) => ({ ...v, semester: event.target.value }))} /></Field>
        <Field label="Assigned teacher"><select value={form.teacher_id} onChange={(event) => setForm((v) => ({ ...v, teacher_id: event.target.value }))}><option value="">Unassigned</option>{(teachers || []).filter((teacher) => teacher.is_active !== false).map((teacher) => <option key={teacher._id} value={teacher._id}>{teacher.name} · {teacher.employee_id}</option>)}</select></Field>
        <div className="form-actions"><Button type="submit" disabled={busy}>{busy ? "Saving…" : dialog.course ? "Save changes" : "Create course"}</Button><Button variant="secondary" onClick={() => setDialog(null)}>Cancel</Button></div>
      </form>
    </Modal>}
    {dialog?.type === "roster" && <Modal title={`${dialog.course.course_code} roster`} onClose={() => setDialog(null)}>
      {errorMessageText && <Notice>{errorMessageText}</Notice>}
      {isAdmin && <div className="enroll-row"><select value={studentId} onChange={(event) => setStudentId(event.target.value)}><option value="">Choose an active student</option>{students.filter((student) => student.is_active !== false && !roster.some((person) => person._id === student._id)).map((student) => <option key={student._id} value={student._id}>{student.name} · {student.roll_number}</option>)}</select><Button disabled={!studentId || busy} onClick={enroll}><Plus size={15} /> Enroll</Button></div>}
      {roster.length ? <div className="roster-list">{roster.map((student) => <div className="roster-item" key={student._id}><span className="avatar avatar-table">{student.name?.slice(0, 1)}</span><div><strong>{student.name}</strong><small>{student.roll_number} · {student.department}</small></div>{isAdmin && <button className="icon-button danger-icon" title="Remove from course" disabled={busy} onClick={() => unenroll(student)}><Trash2 size={15} /></button>}</div>)}</div> : <EmptyState title="No students enrolled">This course roster is currently empty.</EmptyState>}
    </Modal>}
  </div>;
}
