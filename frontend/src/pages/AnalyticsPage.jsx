import { useMemo, useState } from "react";
import { Download, FileText, TrendingUp } from "lucide-react";
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from "recharts";
import { useAuth } from "../context/AuthContext";
import { attendanceApi, coursesApi, teachersApi, errorMessage } from "../services/api";
import useAsync from "../hooks/useAsync";
import { EmptyState, Loading, Notice, OperationFeedback, PageTitle, StatCard } from "../components/ui";
import { downloadAttendancePdf } from "../utils/reportExports";
import useRequestProgress from "../hooks/useRequestProgress";

const COLORS = ["#3268d4", "#e68e7e", "#69a890"];

function groupBy(records, keyFn) {
  const grouped = new Map();
  for (const record of records) {
    const key = keyFn(record);
    if (!key) continue;
    const row = grouped.get(key) || { label: key, present: 0, absent: 0, late: 0 };
    if (record.status === "present") row.present += 1;
    else if (record.status === "late") row.late += 1;
    else if (record.status === "absent") row.absent += 1;
    grouped.set(key, row);
  }
  return [...grouped.values()];
}

export default function AnalyticsPage() {
  const { user } = useAuth();
  const [exporting, setExporting] = useState(false);
  const [reportResult, setReportResult] = useState(null);
  const reportProgress = useRequestProgress();
  const { data, loading, error } = useAsync(async () => {
    const [courseResponse, recordsResponse] = await Promise.all([
      coursesApi.list(),
      user.role === "teacher"
        ? teachersApi.attendance(user.teacher_id)
        : attendanceApi.records(),
    ]);
    const courses = courseResponse.data.courses || [];
    const records = recordsResponse.data.records || [];
    const summaries = await Promise.all(courses.map(async (course) => {
      try {
        const [summaryResponse, rosterResponse] = await Promise.all([
          attendanceApi.summary(course._id),
          coursesApi.students(course._id),
        ]);
        return { course, summary: summaryResponse.data, enrolled: rosterResponse.data.total || 0 };
      } catch (requestError) {
        return { course, error: errorMessage(requestError) };
      }
    }));
    return { courses, records, summaries };
  }, [user.role, user.teacher_id]);

  const daily = useMemo(() => {
    if (!data) return [];
    return groupBy(data.records, (record) => record.marked_at ? new Date(record.marked_at).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");
  }, [data]);
  const monthly = useMemo(() => {
    if (!data) return [];
    return groupBy(data.records, (record) => record.marked_at ? new Date(record.marked_at).toLocaleDateString(undefined, { month: "short", year: "2-digit" }) : "");
  }, [data]);
  const courseData = (data?.summaries || []).filter((row) => row.summary).map(({ course, summary }) => ({
    course: course.course_code,
    percentage: Number(summary.attendance_percentage || 0),
    enrolled: summary.students?.length || 0,
  }));
  const recordCounts = useMemo(() => {
    const rows = data?.records || [];
    return {
      present: rows.filter((item) => item.status === "present").length,
      late: rows.filter((item) => item.status === "late").length,
      absent: rows.filter((item) => item.status === "absent").length,
    };
  }, [data]);
  const totalExpected = (data?.summaries || []).reduce((sum, row) => sum + (row.summary ? row.summary.closed_sessions * row.enrolled : 0), 0);
  const totalPresent = (data?.summaries || []).reduce((sum, row) => sum + (row.summary?.present_records || 0), 0);
  const overall = totalExpected ? Math.round((totalPresent / totalExpected) * 10000) / 100 : null;

  const downloadCsv = () => {
    const records = data?.records || [];
    const courseNames = new Map((data?.courses || []).map((course) => [course._id, `${course.course_code} - ${course.title}`]));
    const lines = [
      ["Attendance ID", "Course", "Student ID", "Status", "Method", "Marked at"],
      ...records.map((record) => [record._id, courseNames.get(record.course_id) || record.course_id, record.student_id, record.status, record.method, record.marked_at || ""]),
    ];
    const csv = lines.map((row) => row.map((value) => `"${String(value ?? "").replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "smartattend-attendance-report.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  };
  const exportReport = async (format) => {
    if (exporting || !data?.records.length) return;
    setExporting(true);
    setReportResult(null);
    reportProgress.reset();
    reportProgress.begin();
    try {
      if (format === "csv") downloadCsv();
      else await downloadAttendancePdf({
        records: data.records,
        courses: data.courses,
        profile: { name: user.name, department: user.department, employee_id: user.employee_id },
        role: user.role,
        filename: `smartattend-${user.role}-attendance-report.pdf`,
      });
      reportProgress.finish();
      setReportResult({ status: "success", title: "Report ready", detail: `${format.toUpperCase()} report downloaded successfully.` });
    } catch (requestError) {
      reportProgress.finish();
      setReportResult({ status: "error", title: "Report could not be generated", detail: errorMessage(requestError) });
    } finally {
      setExporting(false);
    }
  };

  if (loading) return <Loading label="Loading backend analytics…" />;
  return <div className="stack-lg">
    <PageTitle eyebrow="REPORTING & ANALYTICS" title="Attendance analytics" description="Charts and summaries are generated from live attendance records and course summaries." actions={<><button className="button button-secondary" onClick={() => exportReport("csv")} disabled={!data?.records.length || exporting}><Download size={16} /> Export CSV</button><button className="button button-primary" onClick={() => exportReport("pdf")} disabled={!data?.records.length || exporting}><FileText size={16} /> Download PDF</button></>} />
    {error && <Notice>{error}</Notice>}
    {exporting && <OperationFeedback progress={reportProgress.progress} title="Generating report" />}
    {!exporting && reportResult && <OperationFeedback progress={100} {...reportResult} />}
    <div className="stats-grid">
      <StatCard label="Courses" value={data?.courses.length || 0} icon={TrendingUp} />
      <StatCard label="Attendance records" value={data?.records.length || 0} icon={Download} tone="violet" />
      <StatCard label="Present / late entries" value={recordCounts.present + recordCounts.late} icon={TrendingUp} tone="green" />
      <StatCard label="Closed-session attendance" value={overall === null ? "—" : `${overall}%`} detail={overall === null ? "No closed sessions with course enrollment" : `${totalPresent} of ${totalExpected} expected entries`} icon={TrendingUp} tone="amber" />
    </div>
    <div className="analytics-grid">
      <section className="panel chart-panel"><div className="panel-heading"><div><h2>Attendance by day</h2><p>Counts grouped from actual record timestamps</p></div></div>
        {daily.length ? <div className="chart-wrap chart-tall"><ResponsiveContainer width="100%" height="100%"><BarChart data={daily} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}><CartesianGrid stroke="#edf1f6" vertical={false} /><XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: "#8290a4", fontSize: 11 }} /><YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: "#8290a4", fontSize: 11 }} /><Tooltip /><Legend /><Bar dataKey="present" name="Present" fill="#3268d4" radius={[4, 4, 0, 0]} /><Bar dataKey="late" name="Late" fill="#69a890" radius={[4, 4, 0, 0]} /><Bar dataKey="absent" name="Absent" fill="#e68e7e" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div> : <EmptyState title="No records to chart">The backend has not returned attendance records yet.</EmptyState>}
      </section>
      <section className="panel chart-panel"><div className="panel-heading"><div><h2>Present vs absent</h2><p>Breakdown of recorded statuses</p></div></div>
        {data?.records.length ? <><div className="pie-wrap"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={[{ name: "Present", value: recordCounts.present }, { name: "Late", value: recordCounts.late }, { name: "Absent", value: recordCounts.absent }].filter((item) => item.value > 0)} dataKey="value" nameKey="name" innerRadius={66} outerRadius={96} paddingAngle={3}>{COLORS.map((color, index) => <Cell key={color} fill={color} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer></div><div className="pie-legend"><span><i className="legend-blue" />Present <b>{recordCounts.present}</b></span><span><i className="legend-green" />Late <b>{recordCounts.late}</b></span><span><i className="legend-rose" />Absent <b>{recordCounts.absent}</b></span></div></> : <EmptyState title="No status data">The chart appears when attendance records exist.</EmptyState>}
      </section>
    </div>
    <div className="analytics-grid">
      <section className="panel chart-panel"><div className="panel-heading"><div><h2>Monthly attendance</h2><p>Records grouped by timestamp month</p></div></div>
        {monthly.length ? <div className="chart-wrap chart-tall"><ResponsiveContainer width="100%" height="100%"><BarChart data={monthly} margin={{ top: 10, right: 12, left: -18, bottom: 0 }}><CartesianGrid stroke="#edf1f6" vertical={false} /><XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: "#8290a4", fontSize: 11 }} /><YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: "#8290a4", fontSize: 11 }} /><Tooltip /><Bar dataKey="present" name="Present" fill="#3268d4" radius={[4, 4, 0, 0]} /><Bar dataKey="absent" name="Absent" fill="#e68e7e" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div> : <EmptyState title="No monthly data">Nothing has been recorded yet.</EmptyState>}
      </section>
      <section className="panel chart-panel"><div className="panel-heading"><div><h2>Course attendance rate</h2><p>Backend summary based on closed sessions</p></div></div>
        {courseData.length ? <div className="chart-wrap chart-tall"><ResponsiveContainer width="100%" height="100%"><BarChart data={courseData} layout="vertical" margin={{ top: 0, right: 18, left: 8, bottom: 0 }}><CartesianGrid stroke="#edf1f6" horizontal={false} /><XAxis type="number" domain={[0, 100]} unit="%" axisLine={false} tickLine={false} tick={{ fill: "#8290a4", fontSize: 11 }} /><YAxis type="category" dataKey="course" width={70} axisLine={false} tickLine={false} tick={{ fill: "#5e6d82", fontSize: 11 }} /><Tooltip formatter={(value) => `${value}%`} /><Bar dataKey="percentage" name="Attendance" fill="#3268d4" radius={[0, 5, 5, 0]} /></BarChart></ResponsiveContainer></div> : <EmptyState title="No course summaries">Close attendance sessions to make course summary data available.</EmptyState>}
      </section>
    </div>
    {data?.summaries.some((row) => row.error) && <div className="info-note">Some course summaries could not be loaded. Course summary values shown are limited to successful backend responses.</div>}
  </div>;
}
