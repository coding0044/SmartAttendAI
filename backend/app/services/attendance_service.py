import os
from datetime import datetime, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from bson import ObjectId
from app.database import db


def attendance_timezone() -> ZoneInfo:
    name = os.getenv("ATTENDANCE_TIMEZONE", "UTC")
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise RuntimeError("ATTENDANCE_TIMEZONE must be a valid IANA timezone") from exc


def build_attendance_record(
    *,
    session_id: str,
    session: dict,
    course: dict,
    student: dict,
    student_id: str,
    status: str,
    method: str,
    marked_by: str,
) -> dict:
    marked_at = datetime.now(timezone.utc)
    return {
        "session_id": session_id,
        "course_id": session["course_id"],
        "student_id": student_id,
        "teacher_id": course.get("teacher_id"),
        "class_id": student.get("class_id"),
        "section_id": student.get("section_id"),
        "attendance_date": marked_at.astimezone(attendance_timezone()).date().isoformat(),
        "status": status,
        "method": method,
        "marked_by": marked_by,
        "marked_at": marked_at,
    }


def student_matches_course_section(student: dict, course: dict) -> bool:
    for field in ("class_id", "section_id"):
        expected = course.get(field)
        if expected is not None and student.get(field) != expected:
            return False
    return True


def attendance_summary(course_id: str):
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
    present = sum(1 for row in records if row.get("status") in {"present", "late"})
    course = db.courses.find_one({"_id": ObjectId(course_id)}, {"student_ids": 1})
    expected = len(closed_session_ids) * len(course.get("student_ids", [])) if course else 0
    return {
        "course_id": course_id,
        "closed_sessions": len(closed_session_ids),
        "attendance_records": len(records),
        "present_records": present,
        "attendance_percentage": round(present / expected * 100, 2) if expected else 0.0,
    }
