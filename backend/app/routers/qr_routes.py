import base64
from datetime import datetime, timezone
from io import BytesIO

import jwt
from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError
import qrcode
from app.database import db
from app.dependencies import teacher_or_admin, get_current_user
from app.services.qr_service import create_session_qr_token, verify_session_qr_token
from app.services.attendance_service import (
    build_attendance_record,
    student_matches_course_section,
)

router=APIRouter(prefix="/api/qr",tags=["QR Attendance"])

class QRScan(BaseModel):
    token: str = Field(min_length=10, max_length=2048)

@router.post("/session/{session_id}/generate")
def generate_qr(session_id:str,user=Depends(teacher_or_admin)):
    if not ObjectId.is_valid(session_id): raise HTTPException(400,"Invalid session ID")
    session=db.sessions.find_one({"_id":ObjectId(session_id),"status":"open"})
    if not session: raise HTTPException(404,"Open session not found")
    if session.get("method") != "qr":
        raise HTTPException(400, "This session is not configured for QR attendance")
    if user["role"]=="teacher" and session["created_by"]!=str(user["_id"]):
        raise HTTPException(403,"Not your session")
    token = create_session_qr_token(session_id)
    image = qrcode.make(token)
    buffer = BytesIO()
    image.save(buffer, format="PNG")
    qr_image = "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")
    return {"token":token,"qr_code":qr_image,"expires_in_minutes":2}

@router.post("/scan")
def scan_qr(data:QRScan,user=Depends(get_current_user)):
    if user["role"]!="student": raise HTTPException(403,"Student account required")
    try:
        payload=verify_session_qr_token(data.token)
    except (jwt.InvalidTokenError, ValueError):
        raise HTTPException(400,"QR token invalid or expired")
    session_id=payload["session_id"]
    if not ObjectId.is_valid(session_id):
        raise HTTPException(400,"QR token contains an invalid session")
    session=db.sessions.find_one({"_id":ObjectId(session_id),"status":"open"})
    if not session: raise HTTPException(404,"Attendance session is closed")
    if session.get("method") != "qr":
        raise HTTPException(400,"Session is not configured for QR attendance")
    student_id = user.get("student_id")
    if not student_id or not ObjectId.is_valid(student_id):
        raise HTTPException(403,"Student profile is unavailable")
    student = db.students.find_one({
        "_id": ObjectId(student_id),
        "is_active": {"$ne": False},
    })
    if not student:
        raise HTTPException(403,"Student profile is inactive")
    course = db.courses.find_one({"_id":ObjectId(session["course_id"])}, {"student_ids":1})
    if not course or student_id not in course.get("student_ids", []):
        raise HTTPException(403,"Student is not enrolled in this course")
    if not student_matches_course_section(student, course):
        raise HTTPException(403, "Student is not enrolled in this course section")
    try:
        db.attendance.insert_one(build_attendance_record(
            session_id=session_id,
            session=session,
            course=course,
            student=student,
            student_id=student_id,
            status="present",
            method="qr",
            marked_by=str(user["_id"]),
        ))
    except DuplicateKeyError:
        raise HTTPException(
            409,
            "Your attendance has already been marked for this course today.",
        )
    return {"message":"QR attendance recorded"}
