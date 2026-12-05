import { useMemo } from "react";
import { Link } from "react-router-dom";
import {
  Activity, ArrowRight, BookOpen, CalendarDays, CheckCircle2, GraduationCap, Users,
} from "lucide-react";
import {
  CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { useAuth } from "../context/AuthContext";
import { attendanceApi, coursesApi, studentsApi, teachersApi } from "../services/api";
import useAsync from "../hooks/useAsync";
import { EmptyState, Loading, Notice, PageTitle, StatCard, StatusPill } from "../components/ui";

function daySeries(records) {
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - (6 - index));
    return { date, label: new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(date), present: 0, absent: 0 };
  });
  const map = new Map(days.map((day) => [day.date.toDateString(), day]));
  records.forEach((record) => {
    const day = map.get(new Date(record.marked_at).toDateString());
    if (day) {
      if (record.status === "present" || record.status === "late") day.present += 1;
      else if (record.status === "absent") day.absent += 1;
    }
  });
  return days;
}

export default function DashboardPage() {
  const { user } = useAuth();
  const role = user.role;
  const adminData = useAsync(async () => {
    const [stats, courses, records] = await Promise.all([
      attendanceApi.dashboard(), coursesApi.list(), attendanceApi.records(),
    ]);
    return { stats: stats.data, courses: courses.data.courses || [], records: records.data.records || [] };
  }, [role]);
  const teacherData = useAsync(async () => {
    const [courses, records, profile] = await Promise.all([
      coursesApi.list(), teachersApi.attendance(user.teacher_id), teachersApi.me(),
    ]);
    const courseList = courses.data.courses || [];
    const rosters = await Promise.all(courseList.map((course) => coursesApi.students(course._id).then((response) => response.data.students || [])));
    return { courses: courseList, records: records.data.records || [], profile: profile.data, students: rosters.flat() };
  }, [role, user.teacher_id]);
  const studentData = useAsync(async () => {
    const [profile, courses, records] = await Promise.all([
      studentsApi.me(), coursesApi.list(), attendanceApi.myRecords(),
    ]);
    return { profile: profile.data, courses: courses.data.courses || [], records: records.data.records || [] };
  }, [role]);

  const current = role === "admin" ? adminData : role === "teacher" ? teacherData : studentData;
  const data = current.data;
  const records = data?.records || [];
  const chartData = useMemo(() => daySeries(records), [records]);
  const present = records.filter((row) => row.status === "present" || row.status === "late").length;
  const absent = records.filter((row) => row.status === "absent").length;
  const greetingName = user.name?.split(" ")[0] || "there";

  if (current.loading) return <Loading label="Loading your dashboard…" />;
  if (current.error) return <><PageTitle eyebrow={`${role} workspace`} title="Dashboard" /><Notice>{current.error}</Notice><p className="muted-copy">Refresh the page after checking your backend connection.</p></>;

  const links = role === "admin"
    ? [["Manage students", "/admin/students"], ["Manage teachers", "/admin/teachers"], ["Create a course", "/admin/courses"]]
    : role === "teacher"
      ? [["Take attendance", "/teacher/attendance"], ["View reports", "/teacher/analytics"], ["QR attendance", "/teacher/qr"]]
      : [["View attendance", "/student/attendance"], ["Browse courses", "/student/courses"], ["Scan QR code", "/student/qr"]];

  return <div className="stack-lg">
    <PageTitle eyebrow={`${role.toUpperCase()} WORKSPACE`} title={`Good ${new Date().getHours() < 12 ? "morning" : "afternoon"}, ${greetingName}`} description="Here is the latest activity from your university workspace." actions={<span className="date-chip"><CalendarDays size={15} />{new Intl.DateTimeFormat(undefined, { dateStyle: "long" }).format(new Date())}</span>} />
    {role === "admin" && <AdminOverview stats={data.stats} />}
    {role === "teacher" && <div className="stats-grid">
      <StatCard label="Assigned courses" value={data.courses.length} icon={BookOpen} />
      <StatCard label="Enrolled students" value={new Set(data.students.map((student) => student._id)).size} icon={GraduationCap} tone="green" />
      <StatCard label="Attendance records" value={records.length} icon={Activity} tone="violet" />
      <StatCard label="Present / late" value={present} detail={absent ? `${absent} marked absent` : "From recorded sessions"} icon={CheckCircle2} tone="amber" />
    </div>}
    {role === "student" && <div className="stats-grid">
      <StatCard label="Enrolled courses" value={data.courses.length} icon={BookOpen} />
      <StatCard label="Attendance records" value={records.length} detail="Recorded across your courses" icon={Activity} tone="violet" />
      <StatCard label="Present / late" value={present} icon={CheckCircle2} tone="green" />
      <StatCard label="Marked absent" value={absent} detail={records.length ? "From returned attendance records" : "No records yet"} icon={Users} tone="amber" />
    </div>}
    <div className="dashboard-grid">
      <section className="panel chart-panel">
        <div className="panel-heading"><div><h2>Attendance activity</h2><p>Records from the past seven days</p></div><span className="chart-legend"><i /> Present / late</span></div>
        {records.length ? <div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><LineChart data={chartData} margin={{ top: 12, right: 12, left: -18, bottom: 0 }}><CartesianGrid stroke="#edf1f6" vertical={false} /><XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: "#8290a4", fontSize: 12 }} /><YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: "#8290a4", fontSize: 12 }} /><Tooltip contentStyle={{ border: "1px solid #e7ebf1", borderRadius: 10, boxShadow: "0 6px 20px #13294912" }} /><Line type="monotone" dataKey="present" name="Present / late" stroke="#3268d4" strokeWidth={2.5} dot={{ r: 3, fill: "#3268d4" }} activeDot={{ r: 5 }} /><Line type="monotone" dataKey="absent" name="Absent" stroke="#dc7d71" strokeWidth={2} dot={{ r: 3 }} /></LineChart></ResponsiveContainer></div> : <EmptyState title="No attendance activity yet">Chart data will appear when attendance records exist in the backend.</EmptyState>}
      </section>
      <section className="panel quick-panel">
        <div className="panel-heading"><div><h2>Quick access</h2><p>Common tasks for your role</p></div></div>
        <div className="quick-links">{links.map(([label, to]) => <Link key={to} to={to} className="quick-link"><span>{label}</span><ArrowRight size={17} /></Link>)}</div>
        {role === "student" && <div className="info-note">Attendance percentage is not available in the student API. Your recorded history is shown without estimating missing sessions.</div>}
      </section>
    </div>
    {role !== "student" && <section className="panel table-panel">
      <div className="panel-heading"><div><h2>{role === "admin" ? "Course overview" : "Your courses"}</h2><p>Courses available to your account</p></div><Link className="text-link" to={`/${role}/courses`}>View all <ArrowRight size={15} /></Link></div>
      <CourseOverview courses={data.courses} role={role} />
    </section>}
    {role === "student" && <section className="panel table-panel">
      <div className="panel-heading"><div><h2>My courses</h2><p>Your enrolled courses</p></div><Link className="text-link" to="/student/courses">View all <ArrowRight size={15} /></Link></div>
      <CourseOverview courses={data.courses} role={role} />
    </section>}
  </div>;
}

function AdminOverview({ stats }) {
  return <div className="stats-grid">
    <StatCard label="Total students" value={stats.students} detail={`${stats.active_users} active accounts`} icon={GraduationCap} />
    <StatCard label="Total teachers" value={stats.teachers} icon={Users} tone="green" />
    <StatCard label="Active courses" value={stats.courses} icon={BookOpen} tone="violet" />
    <StatCard label="Attendance records" value={stats.attendance_records} detail={`${stats.open_sessions} open sessions`} icon={Activity} tone="amber" />
  </div>;
}

function CourseOverview({ courses, role }) {
  if (!courses.length) return <EmptyState title="No courses found">Course information is loaded directly from the backend.</EmptyState>;
  return <div className="table-scroll"><table><thead><tr><th>Course</th><th>Department</th><th>Semester</th><th>Instructor</th><th>Status</th></tr></thead><tbody>
    {courses.slice(0, 6).map((course) => <tr key={course._id}><td><div className="course-cell"><span className="course-initial">{course.course_code?.slice(0, 1) || "C"}</span><span><strong>{course.title}</strong><small>{course.course_code}</small></span></div></td><td>{course.department}</td><td>{course.semester}</td><td>{course.teacher_name || (role === "teacher" ? "Assigned to you" : "—")}</td><td><StatusPill value={course.is_active === false ? "inactive" : "active"} /></td></tr>)}
  </tbody></table></div>;
}
