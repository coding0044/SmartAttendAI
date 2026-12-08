from contextlib import asynccontextmanager
import os
import logging

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pymongo.errors import PyMongoError

from app.database import (
    test_connection,
    create_indexes,
    migrate_legacy_attendance_dates,
)

from app.routers import (
    auth_routes,
    student_routes,
    teacher_routes,
    course_routes,
    attendance_routes,
    user_routes,
    qr_routes,
    face_routes,
)

from app.services.attendance_service import attendance_timezone
from app.services import face_service


logger = logging.getLogger(__name__)


# ------------------------------------------
# Application Lifespan
# ------------------------------------------

@asynccontextmanager
async def lifespan(_app: FastAPI):

    attendance_timezone()

    test_connection()

    migrate_legacy_attendance_dates()

    create_indexes()

    if not face_service.is_configured():
        logger.error(
            "Face recognition is unavailable. Check "
            "FACE_ENCRYPTION_KEY, installed face runtime, "
            "and FACE_MODEL_ROOT model files."
        )

    yield


# ------------------------------------------
# FastAPI Application
# ------------------------------------------

app = FastAPI(
    title="SmartAttend AI",
    description="AI-Based Smart Attendance Management System",
    version="1.0.0",
    lifespan=lifespan,
)


@app.exception_handler(PyMongoError)
async def handle_database_error(_request: Request, exc: PyMongoError):
    logger.exception("MongoDB request failed", exc_info=exc)
    return JSONResponse(
        status_code=503,
        content={"detail": "Database is temporarily unavailable; try again shortly."},
    )


# ------------------------------------------
# CORS Configuration
# ------------------------------------------

DEFAULT_ORIGINS = [
    "https://smart-attend-ai-rouge.vercel.app",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
]

configured_origins = os.getenv("CORS_ORIGINS")

if configured_origins:
    cors_origins = [
        origin.strip().rstrip("/")
        for origin in configured_origins.split(",")
        if origin.strip()
    ]
else:
    cors_origins = DEFAULT_ORIGINS

if "*" in cors_origins:
    raise RuntimeError(
        "CORS_ORIGINS must contain explicit frontend origins."
    )

logger.info("Configured CORS origins: %s", cors_origins)

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ------------------------------------------
# Register Existing Routers
# ------------------------------------------

routers = [
    auth_routes,
    student_routes,
    teacher_routes,
    course_routes,
    attendance_routes,
    user_routes,
    qr_routes,
    face_routes,
]

for module in routers:
    app.include_router(module.router)


# ------------------------------------------
# Root Endpoint
# ------------------------------------------

@app.get("/")
def home():
    return {
        "status": "success",
        "message": "SmartAttend AI Backend is Running",
    }


# ------------------------------------------
# Health Check
# ------------------------------------------

@app.get("/health")
def health():
    return {
        "status": "healthy",
        "application": "SmartAttend AI",
    }


# ------------------------------------------
# API Information
# ------------------------------------------

@app.get("/api")
def api_info():
    return {
        "project": "SmartAttend AI",
        "version": "1.0.0",
        "documentation": "/docs",
        "modules": [
            "Authentication",
            "Students",
            "Teachers",
            "Courses",
            "Attendance",
            "QR",
            "Face AI",
        ],
    }