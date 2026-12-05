import os
import logging
from pymongo import MongoClient, ASCENDING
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
    db.attendance.create_index([("course_id", ASCENDING), ("marked_at", ASCENDING)])
    db.attendance.create_index([("student_id", ASCENDING), ("marked_at", ASCENDING)])
    db.sessions.create_index([("course_id", ASCENDING), ("status", ASCENDING)])
    db.face_templates.create_index([("student_id", ASCENDING)], unique=True)
    db.face_consent_audit.create_index(
        [("student_id", ASCENDING), ("recorded_at", ASCENDING)]
    )
