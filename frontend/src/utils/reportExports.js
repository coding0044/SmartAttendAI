export function downloadAttendanceCsv({ records, courses = [], studentById = new Map(), filename = "smartattend-attendance-report.csv" }) {
  const courseNames = new Map(courses.map((course) => [
    course._id,
    `${course.course_code || ""}${course.course_code && course.title ? " - " : ""}${course.title || ""}`.trim(),
  ]));
  const lines = [
    ["Attendance ID", "Course", "Student", "Roll Number", "Student ID", "Status", "Method", "Marked at"],
    ...records.map((record) => {
      const student = studentById.get(record.student_id);
      return [
        record._id,
        courseNames.get(record.course_id) || record.course_id || "",
        student?.name || "",
        student?.roll_number || "",
        record.student_id || "",
        record.status || "",
        record.method || "",
        record.marked_at || "",
      ];
    }),
  ];
  const csv = lines.map((row) =>
    row.map((value) => `"${String(value ?? "").replaceAll('"', '""')}"`).join(","),
  ).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export async function downloadAttendancePdf({
  records,
  courses = [],
  profile,
  role = "student",
  studentById = new Map(),
  dateFrom,
  dateTo,
  filename = "smartattend-attendance-report.pdf",
}) {
  const [{ jsPDF }, autoTableModule] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const autoTable = autoTableModule.default || autoTableModule.autoTable || doc.autoTable;
  const courseNames = new Map(courses.map((course) => [course._id, course]));
  const present = records.filter((record) => record.status === "present").length;
  const late = records.filter((record) => record.status === "late").length;
  const absent = records.filter((record) => record.status === "absent").length;
  const total = records.length;
  const attendancePercentage = total ? Math.round(((present + late) / total) * 100) : null;

  doc.setFillColor(20, 43, 74);
  doc.rect(0, 0, 210, 34, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text("SmartAttend AI", 14, 16);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text("Attendance Report", 14, 24);
  doc.setTextColor(219, 228, 241);
  doc.text(`Generated ${new Date().toLocaleString()}`, 196, 16, { align: "right" });

  doc.setTextColor(33, 51, 77);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(`${role.charAt(0).toUpperCase() + role.slice(1)} attendance report`, 14, 44);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  const details = [
    profile?.name ? `Name: ${profile.name}` : null,
    role === "student" && profile?.roll_number ? `Roll number: ${profile.roll_number}` : null,
    role === "student" && profile?.department ? `Department: ${profile.department}` : null,
    role === "teacher" && profile?.employee_id ? `Employee ID: ${profile.employee_id}` : null,
    role === "teacher" && profile?.department ? `Department: ${profile.department}` : null,
    dateFrom || dateTo
      ? `Date range: ${dateFrom || "Start"} to ${dateTo || "End"}`
      : null,
  ].filter(Boolean);
  details.forEach((line, index) => doc.text(line, 14, 51 + (index * 5)));

  const summaryY = 51 + (details.length * 5);
  doc.setFillColor(246, 249, 253);
  doc.roundedRect(14, summaryY, 182, 22, 2, 2, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  const summaryItems = [
    `Present: ${present}`,
    `Late: ${late}`,
    `Absent: ${absent}`,
    `Records: ${total}`,
  ];
  if (attendancePercentage !== null) summaryItems.push(`Attendance: ${attendancePercentage}%`);
  summaryItems.forEach((item, index) => {
    doc.text(item, 20 + (index * 35), summaryY + 13);
  });

  const tableRows = records.map((record) => {
    const course = courseNames.get(record.course_id);
    const student = studentById.get(record.student_id);
    return [
      course ? `${course.course_code || ""}${course.course_code && course.title ? " - " : ""}${course.title || ""}`.trim() || "Course" : record.course_id || "Course",
      student?.name || "",
      student?.roll_number || record.student_id || "",
      record.status ? `${record.status.charAt(0).toUpperCase()}${record.status.slice(1)}` : "",
      record.method ? `${record.method.charAt(0).toUpperCase()}${record.method.slice(1)}` : "",
      record.marked_at ? new Date(record.marked_at).toLocaleString() : "",
    ];
  });

  autoTable(doc, {
    startY: summaryY + 30,
    head: [["Course", "Student", "Roll / ID", "Status", "Method", "Date and time"]],
    body: tableRows,
    styles: { font: "helvetica", fontSize: 8, textColor: [65, 82, 107], cellPadding: 2.4 },
    headStyles: { fillColor: [49, 104, 213], textColor: 255, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [247, 249, 252] },
    margin: { left: 14, right: 14 },
  });

  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setTextColor(145, 155, 171);
    doc.setFontSize(8);
    doc.text("SmartAttend AI - Confidential university report", 14, 290);
    doc.text(`${page} / ${pageCount}`, 196, 290, { align: "right" });
  }
  doc.save(filename);
}
