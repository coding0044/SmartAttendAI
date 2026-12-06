from contextlib import asynccontextmanager
import os
import logging
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.database import test_connection, create_indexes, migrate_legacy_attendance_dates
from app.routers import (
    auth_routes, student_routes, teacher_routes, course_routes,
    attendance_routes, user_routes, qr_routes, face_routes
)
from app.services.attendance_service import attendance_timezone
from app.services import face_service

logger = logging.getLogger(__name__)

@asynccontextmanager
async def lifespan(_app: FastAPI):
    attendance_timezone()
    test_connection()
    migrate_legacy_attendance_dates()
    create_indexes()
    if not face_service.is_configured():
        logger.error(
            "Face recognition is unavailable: verify FACE_ENCRYPTION_KEY, "
            "the installed face runtime, and FACE_MODEL_ROOT model files."
        )
    yield

app=FastAPI(
    title="SmartAttend AI",
    description="AI-Based Smart Attendance Management System",
    version="1.0.0",
    lifespan=lifespan
)

cors_origins = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",")
    if origin.strip()
]
if "*" in cors_origins:
    raise RuntimeError("CORS_ORIGINS must list explicit frontend origins")

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

for module in (
    auth_routes, student_routes, teacher_routes, course_routes,
    attendance_routes, user_routes, qr_routes, face_routes
):
    app.include_router(module.router)

@app.get("/")
def home():
    return {"status":"success","message":"SmartAttend AI Backend is Running"}

@app.get("/health")
def health():
    return {"status":"healthy","application":"SmartAttend AI"}

@app.get("/api")
def api_info():
    return {
        "project":"SmartAttend AI",
        "version":"1.0.0",
        "documentation":"/docs",
        "modules":["Authentication","Students","Teachers","Courses","Attendance","QR","Face AI"]
    }
