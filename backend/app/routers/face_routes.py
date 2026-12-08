import logging
import os
from datetime import datetime, timezone

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError, PyMongoError

from app.database import db
from app.dependencies import get_current_user
from app.services import face_service
from app.services.attendance_service import (
    build_attendance_record,
    student_matches_course_section,
)

router = APIRouter(prefix="/api/face", tags=["Face Recognition"])
logger = logging.getLogger(__name__)


class FaceEnrollment(BaseModel):
    image: str = Field(min_length=1, max_length=5_600_000)
    consent: bool


class FaceRecognition(BaseModel):
    image: str = Field(min_length=1, max_length=5_600_000)
    session_id: str = Field(min_length=24, max_length=24)


def _require_student(user: dict) -> str:
    if user.get("role") != "student":
        raise HTTPException(403, "Student account required to enroll or withdraw a face")
    student_id = user.get("student_id")
    if not student_id or not ObjectId.is_valid(student_id):
        raise HTTPException(403, "Student profile is unavailable")
    return student_id


def _require_staff(user: dict) -> None:
    if user.get("role") not in {"teacher", "admin"}:
        raise HTTPException(403, "Teacher or administrator account required")


def _require_secure_transport(request: Request) -> None:
    if request.url.scheme == "https":
        return
    client_host = request.client.host if request.client else ""
    if (
        request.url.hostname in {"localhost", "127.0.0.1", "::1"}
        and client_host in {"127.0.0.1", "::1"}
    ):
        return
    raise HTTPException(400, "Biometric image requests require HTTPS")


def _raise_service_error(exc: face_service.FaceServiceNotConfigured) -> None:
    raise HTTPException(503, str(exc)) from exc


@router.get("/status")
def face_status(user=Depends(get_current_user)):
    enrolled = False
    if user.get("role") == "student" and user.get("student_id"):
        try:
            enrolled = db.face_templates.find_one(
                {"student_id": user["student_id"], "revoked_at": {"$exists": False}},
                {"_id": 1},
            ) is not None
        except PyMongoError as exc:
            logger.exception("Could not read face enrollment status")
            raise HTTPException(503, "Face enrollment status is temporarily unavailable") from exc
    return {
        "configured": face_service.is_configured(),
        "model": face_service.MODEL_PACK,
        "consent_version": os.getenv("FACE_CONSENT_VERSION", "v1"),
        "enrolled": enrolled,
    }


@router.post("/enroll")
def enroll_face(data: FaceEnrollment, request: Request, user=Depends(get_current_user)):
    student_id = _require_student(user)
    if not data.consent:
        raise HTTPException(400, "Explicit biometric consent is required")
    _require_secure_transport(request)
    if not face_service.is_configured():
        raise HTTPException(
            503,
            "Recognition is not ready on this backend. Install the documented "
            "InsightFace model and configure the encryption key before enrolling.",
        )
    try:
        student = db.students.find_one({
            "_id": ObjectId(student_id),
            "is_active": {"$ne": False},
        })
    except PyMongoError as exc:
        logger.exception("Could not load student for face enrollment")
        raise HTTPException(503, "Face enrollment is temporarily unavailable") from exc
    if not student:
        raise HTTPException(403, "Active student profile is required to enroll")

    try:
        embedding = face_service.extract_embedding(data.image)
        encrypted = face_service.encrypt_embedding(embedding)
    except face_service.FaceServiceNotConfigured as exc:
        _raise_service_error(exc)
    except face_service.InvalidFaceImage as exc:
        raise HTTPException(422, str(exc)) from exc
    except face_service.FaceQualityError as exc:
        raise HTTPException(422, str(exc)) from exc
    except face_service.FaceDataIntegrityError as exc:
        logger.exception("Face model returned invalid enrollment data")
        raise HTTPException(500, "Face enrollment could not be completed") from exc

    now = datetime.now(timezone.utc)
    record = {
        "student_id": student_id,
        "encrypted_embedding": encrypted,
        "model": face_service.MODEL_PACK,
        "consent": {
            "version": os.getenv("FACE_CONSENT_VERSION", "v1"),
            "granted_at": now,
            "granted_by": str(user["_id"]),
        },
        "created_at": now,
        "updated_at": now,
    }
    try:
        db.face_consent_audit.insert_one({
            "student_id": student_id,
            "action": "granted",
            "version": record["consent"]["version"],
            "recorded_at": now,
            "actor_user_id": str(user["_id"]),
        })
        db.face_templates.replace_one({"student_id": student_id}, record, upsert=True)
    except PyMongoError as exc:
        logger.exception("Could not save encrypted face enrollment")
        raise HTTPException(503, "Face enrollment could not be saved; try again later") from exc
    return {
        "message": "Face enrolled with your consent",
        "consent_version": record["consent"]["version"],
    }


@router.delete("/enroll")
def withdraw_face_enrollment(request: Request, user=Depends(get_current_user)):
    student_id = _require_student(user)
    _require_secure_transport(request)
    try:
        template = db.face_templates.find_one({
            "student_id": student_id,
        })
        if not template:
            return {"message": "No face template was stored", "deleted": False}
        now = datetime.now(timezone.utc)
        db.face_templates.update_one(
            {"_id": template["_id"]},
            {"$set": {"revoked_at": now}},
        )
        db.face_consent_audit.insert_one({
            "student_id": student_id,
            "action": "withdrawn",
            "version": template.get("consent", {}).get("version", "unknown"),
            "recorded_at": now,
            "actor_user_id": str(user["_id"]),
        })
        result = db.face_templates.delete_one({"_id": template["_id"]})
    except PyMongoError as exc:
        logger.exception("Could not delete face enrollment")
        raise HTTPException(503, "Face enrollment could not be deleted; try again later") from exc
    return {
        "message": "Face enrollment withdrawn",
        "deleted": result.deleted_count == 1,
    }


@router.post("/recognize")
def recognize_face(data: FaceRecognition, request: Request, user=Depends(get_current_user)):
    _require_staff(user)
    _require_secure_transport(request)
    if not ObjectId.is_valid(data.session_id):
        raise HTTPException(400, "Invalid session ID")
    session_object_id = ObjectId(data.session_id)
    session_id = str(session_object_id)
    try:
        session = db.sessions.find_one({
            "_id": session_object_id,
            "status": "open",
        })
        if not session:
            raise HTTPException(404, "Open attendance session not found")
        if session.get("method") != "face":
            raise HTTPException(400, "Session is not configured for face attendance")
        course = db.courses.find_one({"_id": ObjectId(session["course_id"])})
        if not course:
            raise HTTPException(404, "Course not found")
        if user["role"] == "teacher" and (
            course.get("teacher_id") != user.get("teacher_id")
            or session.get("created_by") != str(user["_id"])
        ):
            raise HTTPException(403, "This face session is not assigned to you")

        roster_ids = course.get("student_ids", [])
        if not roster_ids:
            return {
                "recognized": False,
                "message": "No enrolled students are available for this course",
            }
        query_embedding = face_service.extract_embedding(data.image)
        templates = list(db.face_templates.find(
            {
                "student_id": {"$in": roster_ids},
                "model": face_service.MODEL_PACK,
                "revoked_at": {"$exists": False},
            },
            {"student_id": 1, "encrypted_embedding": 1},
        ))
        active_students = {
            str(student["_id"]): student
            for student in db.students.find({
                "_id": {"$in": [ObjectId(value) for value in roster_ids if ObjectId.is_valid(value)]},
                "is_active": {"$ne": False},
            }, {"name": 1})
        }
        active_students = {
            student_id: student
            for student_id, student in active_students.items()
            if student_matches_course_section(student, course)
        }
        candidates = [
            (
                template["student_id"],
                face_service.decrypt_embedding(template["encrypted_embedding"]),
            )
            for template in templates
            if template["student_id"] in active_students
        ]
        student_id, _, ambiguous = face_service.find_match(query_embedding, candidates)
        outside_course_match = False
        if not student_id and not ambiguous:
            outside_templates = list(db.face_templates.find(
                {
                    "student_id": {"$nin": list(active_students)},
                    "model": face_service.MODEL_PACK,
                    "revoked_at": {"$exists": False},
                },
                {"student_id": 1, "encrypted_embedding": 1},
            ))
            outside_students = {
                str(student["_id"]): student
                for student in db.students.find({
                    "_id": {
                        "$in": [
                            ObjectId(template["student_id"])
                            for template in outside_templates
                            if ObjectId.is_valid(template.get("student_id"))
                        ]
                    },
                    "is_active": {"$ne": False},
                }, {"_id": 1})
            }
            outside_candidates = [
                (
                    template["student_id"],
                    face_service.decrypt_embedding(template["encrypted_embedding"]),
                )
                for template in outside_templates
                if template["student_id"] in outside_students
            ]
            outside_id, _, outside_ambiguous = face_service.find_match(
                query_embedding,
                outside_candidates,
            )
            outside_course_match = bool(outside_id) and not outside_ambiguous
    except HTTPException:
        raise
    except face_service.FaceServiceNotConfigured as exc:
        _raise_service_error(exc)
    except face_service.InvalidFaceImage as exc:
        raise HTTPException(422, str(exc)) from exc
    except face_service.FaceQualityError as exc:
        raise HTTPException(422, str(exc)) from exc
    except face_service.FaceDataIntegrityError as exc:
        logger.exception("Face recognition data could not be validated")
        raise HTTPException(500, "Face recognition could not be completed") from exc
    except PyMongoError as exc:
        logger.exception("Face recognition database operation failed")
        raise HTTPException(503, "Face recognition is temporarily unavailable") from exc

    if not student_id:
        if outside_course_match:
            return {
                "recognized": False,
                "message": "Student is not enrolled in this course.",
                "ambiguous": False,
            }
        return {
            "recognized": False,
            "message": "Face not recognized. You are not registered."
            if not ambiguous else "The face match is ambiguous; no attendance was recorded",
            "ambiguous": ambiguous,
        }

    try:
        result = db.attendance.insert_one(build_attendance_record(
            session_id=session_id,
            session=session,
            course=course,
            student=active_students[student_id],
            student_id=student_id,
            status="present",
            method="face",
            marked_by=str(user["_id"]),
        ))
    except DuplicateKeyError as exc:
        raise HTTPException(
            409,
            "Your attendance has already been marked for this course today.",
        ) from exc
    except PyMongoError as exc:
        logger.exception("Could not record face attendance")
        raise HTTPException(503, "Face matched, but attendance could not be recorded; try again later") from exc

    return {
        "recognized": True,
        "message": "Face recognized and attendance recorded",
        "student": {
            "id": student_id,
            "name": active_students[student_id].get("name", "Student"),
        },
        "attendance_id": str(result.inserted_id),
    }
