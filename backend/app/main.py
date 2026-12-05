from contextlib import asynccontextmanager
import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.database import test_connection, create_indexes
from app.routers import (
    auth_routes, student_routes, teacher_routes, course_routes,
    attendance_routes, user_routes, qr_routes, face_routes
)

@asynccontextmanager
async def lifespan(_app: FastAPI):
    test_connection()
    create_indexes()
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
