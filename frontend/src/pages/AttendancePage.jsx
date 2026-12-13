import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { attendanceApi, coursesApi, studentsApi, errorMessage } from "../services/api";
import useAsync from "../hooks/useAsync";
import { Button, EmptyState, Field, Loading, Notice, PageTitle, StatusPill, useNotifications } from "../components/ui";
import { Activity, CalendarCheck, Check, Clock3, Download, FileText, Play, Square, Trash2, Users } from "lucide-react";
import ReportDownloadExperience from "../components/ReportDownloadExperience";
import { downloadReportFile, prepareAttendanceCsv, prepareAttendancePdf } from "../utils/reportExports";

const sessionStorageKey = (userId) => `smartattend_active_session_${userId}`;

export default function AttendancePage() {
  const { user } = useAuth();
  return user.role === "student" ? <StudentAttendance /> : <StaffAttendance user={user} />;
}

function StaffAttendance({ user }) {
  const notify = useNotifications();
  const { data: courses, loading: coursesLoading, error: coursesError } = useAsync(async () => (await coursesApi.list()).data.courses || [], [user.role]);
  const [courseId, setCourseId] = useState("");
  const [roster, setRoster] = useState([]);
  const [records, setRecords] = useState([]);
  const [activeSession, setActiveSession] = useState(null);
  const [selected, setSelected] = useState({});
  const [status, setStatus] = useState("present");
  const [method, setMethod] = useState("manual");
  const [title, setTitle] = useState("Class attendance");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!courses?.length) return;
    setCourseId((current) => current || courses[0]._id);
  }, [courses]);

  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(sessionStorageKey(user.id)) || "null");
      setActiveSession(saved);
      if (saved?.course_id) setCourseId(saved.course_id);
    } catch {
      sessionStorage.removeItem(sessionStorageKey(user.id));
    }
  }, [user.id]);

  const loadCourse = async () => {
    if (!courseId) return;
    setLoading(true);
    setError("");
    try {
      const params = { course_id: courseId };
      if (dateFrom) params.date_from = `${dateFrom}T00:00:00`;
      if (dateTo) params.date_to = `${dateTo}T23:59:59`;
      const [rosterResponse, recordsResponse] = await Promise.all([
        coursesApi.students(courseId), attendanceApi.records(params),
      ]);
      setRoster(rosterResponse.data.students || []);
      setRecords(recordsResponse.data.records || []);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { loadCourse(); /* event-driven filters are applied by the form */ }, [courseId]);

  const studentById = useMemo(() => new Map(roster.map((student) => [student._id, student])), [roster]);
  const selectedIds = Object.keys(selected).filter((id) => selected[id]);
  const totals = useMemo(() => ({
    present: records.filter((row) => row.status === "present" || row.status === "late").length,
    absent: records.filter((row) => row.status === "absent").length,
    late: records.filter((row) => row.status === "late").length,
  }), [records]);

  const startSession = async () => {
    if (!courseId) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await attendanceApi.startSession({ course_id: courseId, title: title.trim() || "Class attendance", method });
      const session = { id: response.data.session_id, course_id: courseId, course_name: courses.find((course) => course._id === courseId)?.title || "", method };
      setActiveSession(session);
      sessionStorage.setItem(sessionStorageKey(user.id), JSON.stringify(session));
      setMessage("Attendance session opened.");
      notify.success("Attendance session started", session.course_name || "The selected course is ready for attendance.");
    } catch (requestError) {
      const detail = errorMessage(requestError);
      setError(detail);
      notify.error("Could not start attendance session", detail);
    } finally { setBusy(false); }
  };

  const closeSession = async () => {
    if (!activeSession) return;
    setBusy(true); setError(""); setMessage("");
    try {
      await attendanceApi.closeSession(activeSession.id);
      setActiveSession(null);
      sessionStorage.removeItem(sessionStorageKey(user.id));
      setMessage("Attendance session closed.");
      notify.success("Attendance session stopped");
      await loadCourse();
    } catch (requestError) {
      const detail = errorMessage(requestError);
      setError(detail);
      notify.error("Could not stop attendance session", detail);
    } finally { setBusy(false); }
  };

  const markSelected = async () => {
    if (!activeSession || selectedIds.length === 0) return;
    setBusy(true); setError(""); setMessage("");
    const results = await Promise.allSettled(selectedIds.map((student_id) =>
      attendanceApi.mark(activeSession.id, { student_id, status, method: activeSession.method })));
    const succeeded = results.filter((result) => result.status === "fulfilled").length;
    const failed = results.length - succeeded;
    if (succeeded) {
      setMessage(`Recorded ${succeeded} attendance ${succeeded === 1 ? "entry" : "entries"}.`);
      notify.success("Attendance recorded", `${succeeded} ${succeeded === 1 ? "student" : "students"} marked.`);
    }
    if (failed) {
      const reasons = results.filter((result) => result.status === "rejected").map((result) => errorMessage(result.reason));
      const detail = [...new Set(reasons)].join(" ");
      setError(detail);
      if (reasons.every((reason) => /\b(already|duplicate)\b/i.test(reason))) notify.warning("Attendance already recorded", detail);
      else notify.error("Some attendance could not be recorded", detail);
    }
    setSelected({});
    await loadCourse();
    setBusy(false);
  };

  const changeRecord = async (record, nextStatus) => {
    setError(""); setMessage("");
    try {
      await attendanceApi.update(record._id, { status: nextStatus });
      setRecords((current) => current.map((row) => row._id === record._id ? { ...row, status: nextStatus } : row));
      setMessage("Attendance record updated.");
      notify.success("Attendance updated", `Status changed to ${nextStatus}.`);
    } catch (requestError) {
      const detail = errorMessage(requestError);
      setError(detail);
      notify.error("Could not update attendance", detail);
    }
  };

  const deleteRecord = async (record) => {
    if (!window.confirm("Delete this attendance record? This cannot be undone.")) return;
    setError(""); setMessage("");
    try {
      await attendanceApi.delete(record._id);
      setRecords((current) => current.filter((row) => row._id !== record._id));
      setMessage("Attendance record deleted.");
      notify.success("Attendance record deleted");
    } catch (requestError) {
      const detail = errorMessage(requestError);
      setError(detail);
      notify.error("Could not delete attendance record", detail);
    }
  };

  if (coursesLoading) return <Loading label="Loading courses…" />;
  return <div className="stack-lg">
    <PageTitle eyebrow="ATTENDANCE MANAGEMENT" title="Attendance" description="Open a course session, record attendance, and review or correct submitted records." />
    {coursesError && <Notice>{coursesError}</Notice>}{error && <Notice>{error}</Notice>}{message && <Notice type="success">{message}</Notice>}
    {courses?.length ? <>
      <section className="panel session-panel">
        <div className="panel-heading"><div><h2>Session control</h2><p>Attendance is only accepted while a session is open.</p></div><div className={`session-indicator ${activeSession ? "is-open" : ""}`}><i />{activeSession ? "Session open" : "No active session"}</div></div>
        <div className="session-controls">
          <Field label="Course"><select value={courseId} onChange={(event) => { setCourseId(event.target.value); setSelected({}); }} disabled={Boolean(activeSession)}>{courses.map((course) => <option key={course._id} value={course._id}>{course.course_code} · {course.title}</option>)}</select></Field>
          <Field label="Session title"><input value={title} onChange={(event) => setTitle(event.target.value)} disabled={Boolean(activeSession)} /></Field>
          <Field label="Attendance method"><select value={method} onChange={(event) => setMethod(event.target.value)} disabled={Boolean(activeSession)}><option value="manual">Manual</option><option value="qr">QR code</option><option value="face">Face recognition</option></select></Field>
          {!activeSession ? <Button disabled={!courseId || busy} onClick={startSession}><Play size={16} /> Open session</Button> : <Button variant="danger" disabled={busy} onClick={closeSession}><Square size={15} /> Close session</Button>}
        </div>
        {activeSession && <div className="session-meta"><span><Activity size={15} />{activeSession.course_name || courses.find((course) => course._id === activeSession.course_id)?.title}</span><span>Method: {activeSession.method}</span><span>Session: {activeSession.id}</span></div>}
      </section>
      {activeSession?.method === "qr" && <div className="info-note">This session uses QR attendance. Generate the code from the QR attendance page, then students scan it from their own account.</div>}
      {activeSession?.method === "face" && <div className="info-note">This session uses face recognition. Open the Face Recognition page on the instructor camera to scan students who have consented and enrolled.</div>}
      <div className="stats-grid compact-stats">
        <div className="mini-stat"><span className="mini-stat-icon green"><Check size={17} /></span><span>Present / late</span><strong>{totals.present}</strong></div>
        <div className="mini-stat"><span className="mini-stat-icon rose"><Users size={17} /></span><span>Absent</span><strong>{totals.absent}</strong></div>
        <div className="mini-stat"><span className="mini-stat-icon blue"><CalendarCheck size={17} /></span><span>Records shown</span><strong>{records.length}</strong></div>
        <div className="mini-stat"><span className="mini-stat-icon amber"><Clock3 size={17} /></span><span>Enrolled</span><strong>{roster.length}</strong></div>
      </div>
      {activeSession?.method === "manual" && <section className="panel mark-panel">
        <div className="panel-heading"><div><h2>Mark attendance</h2><p>Select enrolled students to record in this session.</p></div><div className="mark-actions"><select value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Attendance status"><option value="present">Present</option><option value="absent">Absent</option><option value="late">Late</option></select><Button disabled={!selectedIds.length || busy} onClick={markSelected}><Check size={16} /> Mark selected ({selectedIds.length})</Button></div></div>
        {roster.length ? <div className="roster-grid">{roster.map((student) => <label className="select-student" key={student._id}><input type="checkbox" checked={Boolean(selected[student._id])} onChange={(event) => setSelected((current) => ({ ...current, [student._id]: event.target.checked }))} /><span className="avatar avatar-table">{student.name?.slice(0, 1)}</span><span><strong>{student.name}</strong><small>{student.roll_number}</small></span></label>)}</div> : <EmptyState title="No enrolled students">Enroll students in this course before marking attendance.</EmptyState>}
      </section>}
      <section className="panel table-panel">
        <div className="panel-heading"><div><h2>Attendance records</h2><p>Records returned by the attendance API</p></div><form className="filter-inline" onSubmit={(event) => { event.preventDefault(); loadCourse(); }}><input aria-label="From date" type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} /><span>to</span><input aria-label="To date" type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} /><Button variant="secondary" type="submit">Filter</Button></form></div>
        {loading ? <Loading /> : records.length ? <div className="table-scroll"><table><thead><tr><th>Student</th><th>Status</th><th>Method</th><th>Date and time</th><th>Update status</th>{user.role === "admin" && <th>Delete</th>}</tr></thead><tbody>
          {records.map((record) => <tr key={record._id}><td><div className="person-cell"><span className="avatar avatar-table">{studentById.get(record.student_id)?.name?.slice(0, 1) || "?"}</span><span><strong>{studentById.get(record.student_id)?.name || "Student"}</strong><small>{studentById.get(record.student_id)?.roll_number || record.student_id}</small></span></div></td><td><StatusPill value={record.status} /></td><td><span className="method-label">{record.method}</span></td><td>{record.marked_at ? new Date(record.marked_at).toLocaleString() : "—"}</td><td><select className="table-select" aria-label="Update attendance status" value={record.status} onChange={(event) => changeRecord(record, event.target.value)}><option value="present">Present</option><option value="absent">Absent</option><option value="late">Late</option></select></td>{user.role === "admin" && <td><button className="icon-button danger-icon" title="Delete attendance record" onClick={() => deleteRecord(record)}><Trash2 size={16} /></button></td>}</tr>)}
        </tbody></table></div> : <EmptyState title="No attendance records">Records will appear after students are marked or scan the session QR.</EmptyState>}
      </section>
    </> : <section className="panel"><EmptyState title="No courses assigned">Create a course as an administrator or ask your administrator to assign one.</EmptyState></section>}
    <div className="info-note"><Clock3 size={16} /> The API does not expose a session-list endpoint. Only sessions opened in this browser session can be resumed here.</div>
  </div>;
}

function StudentAttendance() {
  const notify = useNotifications();
  const { data, loading, error } = useAsync(async () => {
    const [profileResponse, coursesResponse, recordsResponse] = await Promise.all([
      studentsApi.me(),
      coursesApi.list(),
      attendanceApi.myRecords(),
    ]);
    return {
      profile: profileResponse.data,
      courses: coursesResponse.data.courses || [],
      records: recordsResponse.data.records || [],
    };
  }, []);
  const [courseId, setCourseId] = useState("all");
  const [exporting, setExporting] = useState(false);
  const [preparedFile, setPreparedFile] = useState(null);
  const [reportError, setReportError] = useState("");
  const [exportAttempt, setExportAttempt] = useState(0);
  const reportNotification = useRef(null);
  const records = (data?.records || []).filter((record) => courseId === "all" || record.course_id === courseId);
  const courseById = new Map((data?.courses || []).map((course) => [course._id, course]));
  const present = records.filter((record) => record.status === "present" || record.status === "late").length;
  const absent = records.filter((record) => record.status === "absent").length;
  const studentById = new Map(data?.profile?._id ? [[data.profile._id, data.profile]] : []);
  const exportReport = async (format) => {
    if (exporting || !records.length) return;
    setExporting(true);
    setPreparedFile(null);
    setReportError("");
    setExportAttempt((current) => current + 1);
    const filename = format === "csv" ? "smartattend-my-attendance-report.csv" : "smartattend-my-attendance-report.pdf";
    reportNotification.current = notify.info("Generating attendance report", `Preparing your ${format.toUpperCase()} report…`, { duration: 60000 });
    try {
      const blob = format === "csv" ? prepareAttendanceCsv({
        records,
        courses: data?.courses || [],
        studentById,
      }) : await prepareAttendancePdf({
        records,
        courses: data?.courses || [],
        profile: data?.profile,
        role: "student",
        studentById,
      });
      setPreparedFile({ blob, filename, format });
      const completion = {
        type: "info",
        title: "Report ready",
        message: `Your ${format.toUpperCase()} report is ready to download.`,
        duration: 60000,
      };
      if (reportNotification.current) notify.update(reportNotification.current, completion);
      else reportNotification.current = notify.info(completion);
    } catch (requestError) {
      const detail = errorMessage(requestError);
      setReportError(detail);
      if (reportNotification.current) notify.update(reportNotification.current, { type: "error", title: "Report generation failed", message: detail });
      else notify.error("Report generation failed", detail);
    } finally {
      setExporting(false);
    }
  };

  if (loading) return <Loading label="Loading your attendance…" />;
  return <div className="stack-lg">
    <PageTitle eyebrow="STUDENT RECORDS" title="Attendance history" description="A private view of attendance entries associated with your own student account." actions={<><button className="button button-secondary" onClick={() => exportReport("csv")} disabled={!records.length || exporting}><Download size={16} /> Download CSV</button><button className="button button-primary" onClick={() => exportReport("pdf")} disabled={!records.length || exporting}><FileText size={16} /> Download PDF</button></>} />
    {error && <Notice>{error}</Notice>}
    <ReportDownloadExperience
      key={exportAttempt}
      active={exporting || Boolean(preparedFile)}
      prepared={Boolean(preparedFile)}
      error={reportError}
      format={preparedFile?.format || "pdf"}
      attempt={exportAttempt}
      onDownload={() => {
        try {
          downloadReportFile(preparedFile.blob, preparedFile.filename);
          notify.dismiss(reportNotification.current);
          notify.success("Attendance report downloaded", `Your ${preparedFile.format.toUpperCase()} report is ready.`);
        } catch (downloadError) {
          const detail = errorMessage(downloadError);
          if (reportNotification.current) notify.update(reportNotification.current, { type: "error", title: "Report download failed", message: detail });
          else notify.error("Report download failed", detail);
        }
      }}
    />
    <div className="stats-grid">
      <div className="mini-stat"><span className="mini-stat-icon green"><Check size={17} /></span><span>Present / late</span><strong>{present}</strong></div>
      <div className="mini-stat"><span className="mini-stat-icon rose"><Users size={17} /></span><span>Marked absent</span><strong>{absent}</strong></div>
      <div className="mini-stat"><span className="mini-stat-icon blue"><Activity size={17} /></span><span>Records shown</span><strong>{records.length}</strong></div>
      <div className="mini-stat"><span className="mini-stat-icon amber"><BookOpenIcon /></span><span>Enrolled courses</span><strong>{data?.courses.length || 0}</strong></div>
    </div>
    <div className="info-note">Your current API returns only submitted attendance entries and does not provide total course sessions or absence-by-session data. A true attendance percentage cannot be calculated from this data.</div>
    <section className="panel table-panel"><div className="panel-heading"><div><h2>History</h2><p>Attendance records in reverse chronological order</p></div><select className="filter-select" value={courseId} onChange={(event) => setCourseId(event.target.value)}><option value="all">All courses</option>{(data?.courses || []).map((course) => <option key={course._id} value={course._id}>{course.course_code}</option>)}</select></div>
      {records.length ? <div className="table-scroll"><table><thead><tr><th>Course</th><th>Status</th><th>Method</th><th>Date and time</th></tr></thead><tbody>{records.map((record) => <tr key={record._id}><td><strong>{courseById.get(record.course_id)?.course_code || "Course"}</strong><small className="block-muted">{courseById.get(record.course_id)?.title || record.course_id}</small></td><td><StatusPill value={record.status} /></td><td><span className="method-label">{record.method}</span></td><td>{record.marked_at ? new Date(record.marked_at).toLocaleString() : "—"}</td></tr>)}</tbody></table></div> : <EmptyState title="No attendance records yet">When you attend a class or scan a course QR code, your record will appear here.</EmptyState>}
    </section>
  </div>;
}

function BookOpenIcon() {
  return <Activity size={17} />;
}
