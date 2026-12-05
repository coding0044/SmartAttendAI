from bson import ObjectId
from app.database import db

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
