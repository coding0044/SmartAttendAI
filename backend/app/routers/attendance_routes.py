from datetime import datetime, timezone
from bson import ObjectId
from fastapi import APIRouter, HTTPException, Depends
from pymongo.errors import DuplicateKeyError
from app.database import db
from app.models.schemas import AttendanceMark, AttendanceUpdate, SessionCreate
from app.dependencies import admin_only, teacher_or_admin, get_current_user
from app.services.attendance_service import (
    attendance_summary,
    build_attendance_record,
    student_matches_course_section,
)

router = APIRouter(tags=["Attendance"])

@router.post("/api/sessions")
def start_session(data: SessionCreate, user=Depends(teacher_or_admin)):
    if not ObjectId.is_valid(data.course_id):
        raise HTTPException(400, "Invalid course ID")
    course = db.courses.find_one({
        "_id": ObjectId(data.course_id),
        "is_active": {"$ne": False},
    })
    if not course:
        raise HTTPException(404, "Course not found")
    if user["role"] == "teacher" and course.get("teacher_id") != user.get("teacher_id"):
        raise HTTPException(403, "This course is not assigned to you")
    result = db.sessions.insert_one({
        "course_id": data.course_id,
        "title": data.title,
        "method": data.method,
        "status": "open",
        "created_by": str(user["_id"]),
        "started_at": datetime.now(timezone.utc),
    })
    return {"message": "Session started", "session_id": str(result.inserted_id)}

@router.put("/api/sessions/{session_id}/close")
def close_session(session_id: str, user=Depends(teacher_or_admin)):
    if not ObjectId.is_valid(session_id):
        raise HTTPException(400, "Invalid session ID")
    session = db.sessions.find_one({"_id": ObjectId(session_id)})
    if not session:
        raise HTTPException(404, "Session not found")
    if user["role"] == "teacher" and session["created_by"] != str(user["_id"]):
        raise HTTPException(403, "Not your session")
    if session.get("status") != "open":
        raise HTTPException(409, "Session is already closed")
    result = db.sessions.update_one(
        {"_id": ObjectId(session_id), "status": "open"},
        {"$set": {"status": "closed", "closed_at": datetime.now(timezone.utc)}},
    )
    if not result.matched_count:
        raise HTTPException(409, "Session is already closed")
    return {"message": "Session closed"}

@router.post("/api/attendance/mark")
def mark_attendance(data: AttendanceMark, session_id: str, user=Depends(teacher_or_admin)):
    if not ObjectId.is_valid(session_id) or not ObjectId.is_valid(data.student_id):
        raise HTTPException(400, "Invalid session or student ID")
    session = db.sessions.find_one({"_id": ObjectId(session_id), "status": "open"})
    if not session:
        raise HTTPException(404, "Open session not found")
    course = db.courses.find_one({"_id": ObjectId(session["course_id"])})
    if not course:
        raise HTTPException(404, "Course not found")
    if user["role"] == "teacher" and course.get("teacher_id") != user.get("teacher_id"):
        raise HTTPException(403, "This course is not assigned to you")
    if session.get("method") != data.method:
        raise HTTPException(400, "Attendance method does not match the session")
    if data.method == "face":
        raise HTTPException(400, "Face attendance must be recorded through /api/face/recognize")
    student = db.students.find_one({
        "_id": ObjectId(data.student_id),
        "is_active": {"$ne": False},
    })
    if not student:
        raise HTTPException(404, "Active student not found")
    if data.student_id not in course.get("student_ids", []):
        raise HTTPException(403, "Student is not enrolled in this course")
    if not student_matches_course_section(student, course):
        raise HTTPException(403, "Student is not enrolled in this course section")
    try:
        result = db.attendance.insert_one(build_attendance_record(
            session_id=session_id,
            session=session,
            course=course,
            student=student,
            student_id=data.student_id,
            status=data.status,
            method=data.method,
            marked_by=str(user["_id"]),
        ))
    except DuplicateKeyError:
        raise HTTPException(409, "Your attendance has already been marked for this course today.")
    return {"message": "Attendance recorded", "attendance_id": str(result.inserted_id)}

@router.get("/api/attendance")
def list_attendance(
    session_id: str | None = None,
    course_id: str | None = None,
    student_id: str | None = None,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    user=Depends(teacher_or_admin),
):
    query = {}
    if session_id:
        if not ObjectId.is_valid(session_id):
            raise HTTPException(400, "Invalid session ID")
        query["session_id"] = session_id
    if course_id:
        if not ObjectId.is_valid(course_id):
            raise HTTPException(400, "Invalid course ID")
        query["course_id"] = course_id
    if student_id:
        if not ObjectId.is_valid(student_id):
            raise HTTPException(400, "Invalid student ID")
        query["student_id"] = student_id
    if date_from or date_to:
        normalized_from = (
            date_from.replace(tzinfo=timezone.utc)
            if date_from and date_from.tzinfo is None
            else date_from.astimezone(timezone.utc) if date_from else None
        )
        normalized_to = (
            date_to.replace(tzinfo=timezone.utc)
            if date_to and date_to.tzinfo is None
            else date_to.astimezone(timezone.utc) if date_to else None
        )
        if normalized_from and normalized_to and normalized_from > normalized_to:
            raise HTTPException(400, "date_from must be earlier than or equal to date_to")
        query["marked_at"] = {}
        if normalized_from:
            query["marked_at"]["$gte"] = normalized_from
        if normalized_to:
            query["marked_at"]["$lte"] = normalized_to
    if user["role"] == "teacher":
        assigned_courses = [
            str(course["_id"])
            for course in db.courses.find({"teacher_id": user.get("teacher_id")}, {"_id": 1})
        ]
        if course_id and course_id not in assigned_courses:
            raise HTTPException(403, "This course is not assigned to you")
        query["course_id"] = course_id if course_id else {"$in": assigned_courses}
    rows = list(db.attendance.find(query).sort("marked_at", -1))
    for row in rows:
        row["_id"] = str(row["_id"])
    return {"total": len(rows), "records": rows}

@router.get("/api/attendance/my")
def my_attendance(
    course_id: str | None = None,
    user=Depends(get_current_user),
):
    if user["role"] != "student":
        raise HTTPException(403, "Student account required")
    query = {"student_id": user.get("student_id")}
    if course_id:
        if not ObjectId.is_valid(course_id):
            raise HTTPException(400, "Invalid course ID")
        query["course_id"] = course_id
    rows = list(db.attendance.find(query).sort("marked_at", -1))
    for row in rows:
        row["_id"] = str(row["_id"])
    return {"total": len(rows), "records": rows}


@router.put("/api/attendance/{attendance_id}")
def update_attendance(
    attendance_id: str,
    data: AttendanceUpdate,
    user=Depends(teacher_or_admin),
):
    if not ObjectId.is_valid(attendance_id):
        raise HTTPException(400, "Invalid attendance ID")
    record = db.attendance.find_one({"_id": ObjectId(attendance_id)})
    if not record:
        raise HTTPException(404, "Attendance record not found")
    if user["role"] == "teacher":
        course = db.courses.find_one({
            "_id": ObjectId(record["course_id"]),
            "teacher_id": user.get("teacher_id"),
        })
        if not course:
            raise HTTPException(403, "This course is not assigned to you")
    db.attendance.update_one(
        {"_id": ObjectId(attendance_id)},
        {"$set": {"status": data.status, "updated_at": datetime.now(timezone.utc)}},
    )
    return {"message": "Attendance updated"}


@router.delete("/api/attendance/{attendance_id}")
def delete_attendance(attendance_id: str, admin=Depends(admin_only)):
    if not ObjectId.is_valid(attendance_id):
        raise HTTPException(400, "Invalid attendance ID")
    result = db.attendance.delete_one({"_id": ObjectId(attendance_id)})
    if not result.deleted_count:
        raise HTTPException(404, "Attendance record not found")
    return {"message": "Attendance record deleted"}


@router.get("/api/attendance/course/{course_id}/summary")
def get_course_attendance_summary(course_id: str, user=Depends(teacher_or_admin)):
    if not ObjectId.is_valid(course_id):
        raise HTTPException(400, "Invalid course ID")
    course = db.courses.find_one({"_id": ObjectId(course_id)})
    if not course:
        raise HTTPException(404, "Course not found")
    if user["role"] == "teacher" and course.get("teacher_id") != user.get("teacher_id"):
        raise HTTPException(403, "This course is not assigned to you")
    summary = attendance_summary(course_id)
    closed_session_ids = [
        str(session["_id"])
        for session in db.sessions.find(
            {"course_id": course_id, "status": "closed"},
            {"_id": 1},
        )
    ]
    records = list(db.attendance.find({
        "course_id": course_id,
        "session_id": {"$in": closed_session_ids},
    }))
    closed_sessions = len(closed_session_ids)
    by_student = {
        student_id: {"present": 0, "total": 0}
        for student_id in course.get("student_ids", [])
    }
    for record in records:
        entry = by_student.setdefault(record["student_id"], {"present": 0, "total": 0})
        entry["total"] += 1
        if record["status"] in {"present", "late"}:
            entry["present"] += 1
    summary["students"] = [
        {
            "student_id": student_id,
            "present_sessions": counts["present"],
            "attendance_percentage": round(
                counts["present"] / closed_sessions * 100, 2
            ) if closed_sessions else 0.0,
        }
        for student_id, counts in by_student.items()
    ]
    return summary
