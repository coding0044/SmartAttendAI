from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from pymongo.errors import DuplicateKeyError
from app.database import db
from app.dependencies import admin_only, get_current_user
from app.models.schemas import CourseCreate, CourseUpdate

router = APIRouter(prefix="/api/courses", tags=["Courses"])


def _course_for_user(course_id: str, user: dict):
    if not ObjectId.is_valid(course_id):
        raise HTTPException(400, "Invalid course ID")
    course = db.courses.find_one({
        "_id": ObjectId(course_id),
        "is_active": {"$ne": False},
    })
    if not course:
        raise HTTPException(404, "Course not found")
    if user["role"] == "teacher" and course.get("teacher_id") != user.get("teacher_id"):
        raise HTTPException(403, "This course is not assigned to you")
    if user["role"] == "student" and user.get("student_id") not in course.get("student_ids", []):
        raise HTTPException(403, "You are not enrolled in this course")
    return course


@router.post("/")
def create_course(data: CourseCreate, admin=Depends(admin_only)):
    item = data.model_dump()
    if item.get("teacher_id"):
        if not ObjectId.is_valid(item["teacher_id"]) or not db.teachers.find_one({
            "_id": ObjectId(item["teacher_id"]),
            "is_active": {"$ne": False},
        }):
            raise HTTPException(404, "Teacher not found or inactive")
    if db.courses.find_one({"course_code": item["course_code"]}):
        raise HTTPException(409, "Course code already exists")
    item.update({"student_ids": [], "is_active": True})
    try:
        result = db.courses.insert_one(item)
    except DuplicateKeyError:
        raise HTTPException(409, "Course code already exists")
    return {"message": "Course created", "course_id": str(result.inserted_id)}


@router.get("/")
def list_courses(user=Depends(get_current_user)):
    query = {"is_active": {"$ne": False}}
    if user["role"] == "teacher":
        if not user.get("teacher_id"):
            raise HTTPException(403, "Teacher profile is unavailable")
        query["teacher_id"] = user.get("teacher_id")
    elif user["role"] == "student":
        if not user.get("student_id"):
            raise HTTPException(403, "Student profile is unavailable")
        query["student_ids"] = user.get("student_id")
    elif user["role"] != "admin":
        raise HTTPException(403, "Insufficient permissions")
    rows = []
    for course in db.courses.find(query).sort("title", 1):
        course["_id"] = str(course["_id"])
        if user["role"] == "student":
            course.pop("student_ids", None)
        rows.append(course)
    return {"total": len(rows), "courses": rows}


@router.get("/me")
def list_my_courses(user=Depends(get_current_user)):
    return list_courses(user)


@router.get("/{course_id}")
def get_course(course_id: str, user=Depends(get_current_user)):
    course = _course_for_user(course_id, user)
    course["_id"] = str(course["_id"])
    if user["role"] == "student":
        course.pop("student_ids", None)
    return course


@router.get("/{course_id}/students")
def list_course_students(course_id: str, user=Depends(get_current_user)):
    if user.get("role") not in {"admin", "teacher"}:
        raise HTTPException(403, "Only admins and assigned teachers can view the course roster")
    course = _course_for_user(course_id, user)
    students = list(db.students.find({
        "_id": {"$in": [ObjectId(sid) for sid in course.get("student_ids", []) if ObjectId.is_valid(sid)]}
    }).sort("name", 1))
    for student in students:
        student["_id"] = str(student["_id"])
    return {"total": len(students), "students": students}


@router.post("/{course_id}/enroll")
def enroll_self(course_id: str, user=Depends(get_current_user)):
    if user.get("role") != "student" or not user.get("student_id"):
        raise HTTPException(403, "Student account required")
    course = _course_for_user(course_id, {"role": "admin"})
    student = db.students.find_one({"_id": ObjectId(user["student_id"]), "is_active": {"$ne": False}})
    if not student:
        raise HTTPException(404, "Active student profile not found")
    if (
        student.get("department") != course.get("department")
        or student.get("semester") != course.get("semester")
    ):
        raise HTTPException(403, "Course is not available for your department and semester")
    db.courses.update_one(
        {"_id": course["_id"]},
        {"$addToSet": {"student_ids": user["student_id"]}},
    )
    return {"message": "Student enrolled"}


@router.post("/{course_id}/students/{student_id}")
def enroll_student(course_id: str, student_id: str, admin=Depends(admin_only)):
    course = _course_for_user(course_id, {"role": "admin"})
    if not ObjectId.is_valid(student_id):
        raise HTTPException(400, "Invalid student ID")
    student = db.students.find_one({"_id": ObjectId(student_id), "is_active": {"$ne": False}})
    if not student:
        raise HTTPException(404, "Active student not found")
    db.courses.update_one(
        {"_id": course["_id"]},
        {"$addToSet": {"student_ids": student_id}},
    )
    return {"message": "Student enrolled"}


@router.delete("/{course_id}/students/{student_id}")
def remove_student(course_id: str, student_id: str, admin=Depends(admin_only)):
    course = _course_for_user(course_id, {"role": "admin"})
    result = db.courses.update_one(
        {"_id": course["_id"]},
        {"$pull": {"student_ids": student_id}},
    )
    if not result.matched_count:
        raise HTTPException(404, "Course not found")
    return {"message": "Student removed from course"}


@router.put("/{course_id}")
def update_course(course_id: str, data: CourseUpdate, admin=Depends(admin_only)):
    if not ObjectId.is_valid(course_id):
        raise HTTPException(400, "Invalid course ID")
    changes = data.model_dump(exclude_unset=True)
    changes = {
        key: value
        for key, value in changes.items()
        if value is not None or key == "teacher_id"
    }
    if not changes:
        raise HTTPException(400, "No fields supplied")
    if "teacher_id" in changes:
        teacher_id = changes["teacher_id"]
        if teacher_id and (
            not ObjectId.is_valid(teacher_id)
            or not db.teachers.find_one({
                "_id": ObjectId(teacher_id),
                "is_active": {"$ne": False},
            })
        ):
            raise HTTPException(404, "Teacher not found or inactive")
    if "course_code" in changes and db.courses.find_one({
        "course_code": changes["course_code"],
        "_id": {"$ne": ObjectId(course_id)},
    }):
        raise HTTPException(409, "Course code already exists")
    try:
        result = db.courses.update_one({"_id": ObjectId(course_id)}, {"$set": changes})
    except DuplicateKeyError:
        raise HTTPException(409, "Course code already exists")
    if not result.matched_count:
        raise HTTPException(404, "Course not found")
    return {"message": "Course updated"}


@router.delete("/{course_id}")
def delete_course(course_id: str, admin=Depends(admin_only)):
    if not ObjectId.is_valid(course_id):
        raise HTTPException(400, "Invalid course ID")
    result = db.courses.update_one(
        {"_id": ObjectId(course_id)},
        {"$set": {"is_active": False}},
    )
    if not result.matched_count:
        raise HTTPException(404, "Course not found")
    return {"message": "Course deactivated"}
