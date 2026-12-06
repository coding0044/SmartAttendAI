import os
import logging
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from pymongo import MongoClient, ASCENDING, UpdateOne
from dotenv import load_dotenv

load_dotenv()

MONGODB_URL = os.getenv("MONGODB_URL") or os.getenv("MONGO_URI")
DATABASE_NAME = os.getenv("DATABASE_NAME", "SmartAttendAI")

if not MONGODB_URL:
    raise RuntimeError("MONGODB_URL (or MONGO_URI) is missing from .env")

client = MongoClient(MONGODB_URL, serverSelectionTimeoutMS=5000)
db = client[DATABASE_NAME]

def test_connection():
    client.admin.command("ping")
    logging.getLogger(__name__).info("MongoDB connection verified")

def create_indexes():
    # Unique identity fields prevent accidental duplicate accounts.
    db.users.create_index([("email", ASCENDING)], unique=True)
    db.students.create_index([("email", ASCENDING)], unique=True, sparse=True)
    db.students.create_index([("roll_number", ASCENDING)], unique=True, sparse=True)
    db.teachers.create_index([("email", ASCENDING)], unique=True, sparse=True)
    db.courses.create_index([("course_code", ASCENDING)], unique=True, sparse=True)
    db.attendance.create_index(
        [("session_id", ASCENDING), ("student_id", ASCENDING)], unique=True
    )
    db.attendance.create_index(
        [("course_id", ASCENDING), ("student_id", ASCENDING), ("attendance_date", ASCENDING)],
        unique=True,
        partialFilterExpression={"attendance_date": {"$type": "string"}},
        name="unique_attendance_course_student_day",
    )
    db.attendance.create_index([("course_id", ASCENDING), ("marked_at", ASCENDING)])
    db.attendance.create_index([("student_id", ASCENDING), ("marked_at", ASCENDING)])
    db.sessions.create_index([("course_id", ASCENDING), ("status", ASCENDING)])
    db.face_templates.create_index([("student_id", ASCENDING)], unique=True)
    db.face_consent_audit.create_index(
        [("student_id", ASCENDING), ("recorded_at", ASCENDING)]
    )


def migrate_legacy_attendance_dates():
    timezone_name = os.getenv("ATTENDANCE_TIMEZONE", "UTC")
    try:
        local_timezone = ZoneInfo(timezone_name)
    except (KeyError, ValueError) as exc:
        raise RuntimeError("ATTENDANCE_TIMEZONE must be a valid IANA timezone") from exc

    cursor = db.attendance.find(
        {
            "$or": [
                {"marked_at": {"$type": "date"}},
                {"attendance_date": {"$type": "string"}},
            ],
        },
        {
            "_id": 1,
            "course_id": 1,
            "student_id": 1,
            "marked_at": 1,
            "attendance_date": 1,
            "legacy_duplicate": 1,
        },
    ).sort([("marked_at", ASCENDING), ("_id", ASCENDING)])
    seen = set()
    operations = []
    legacy_duplicates = 0
    for record in cursor:
        if not record.get("course_id") or not record.get("student_id"):
            if record.get("attendance_date") is not None:
                operations.append(UpdateOne(
                    {"_id": record["_id"]},
                    {"$unset": {"attendance_date": ""}},
                ))
            continue
        day = record.get("attendance_date")
        if not isinstance(day, str):
            marked_at = record.get("marked_at")
            if not isinstance(marked_at, datetime):
                continue
            if marked_at.tzinfo is None:
                marked_at = marked_at.replace(tzinfo=timezone.utc)
            day = marked_at.astimezone(local_timezone).date().isoformat()
        key = (record.get("course_id"), record.get("student_id"), day)
        if key in seen:
            if not record.get("legacy_duplicate"):
                legacy_duplicates += 1
            update = {}
            if record.get("attendance_date") is not None:
                update["$unset"] = {"attendance_date": ""}
            if not record.get("legacy_duplicate"):
                update["$set"] = {"legacy_duplicate": True}
            if update:
                operations.append(UpdateOne(
                    {"_id": record["_id"]},
                    update,
                ))
            continue
        seen.add(key)
        if record.get("attendance_date") != day:
            operations.append(UpdateOne(
                {"_id": record["_id"]},
                {"$set": {"attendance_date": day}},
            ))
        if len(operations) >= 500:
            db.attendance.bulk_write(operations, ordered=False)
            operations.clear()
    if operations:
        db.attendance.bulk_write(operations, ordered=False)
    if legacy_duplicates:
        logging.getLogger(__name__).warning(
            "Preserved %s legacy same-course/day duplicate attendance records; "
            "one canonical record per day was indexed",
            legacy_duplicates,
        )
