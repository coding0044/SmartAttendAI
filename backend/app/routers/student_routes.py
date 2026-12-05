import re
from datetime import datetime, timezone
from bson import ObjectId
from fastapi import APIRouter, HTTPException, Depends
from app.database import db
from app.models.schemas import StudentCreate, StudentSelfUpdate, StudentUpdate
from app.dependencies import admin_only, get_current_user

router = APIRouter(prefix="/api/students", tags=["Students"])

def serialize(doc):
    result = dict(doc)
    result["_id"] = str(result["_id"])
    return result

@router.post("/")
def create_student(data: StudentCreate, admin=Depends(admin_only)):
    item = data.model_dump()
    item["email"] = str(data.email).lower()
    if (
        db.students.find_one({"$or":[{"email":item["email"]},{"roll_number":item["roll_number"]}]})
        or db.users.find_one({"email":item["email"]})
        or db.teachers.find_one({"email":item["email"]})
    ):
        raise HTTPException(409, "Email or roll number already exists")
    result = db.students.insert_one(item)
    return {"message":"Student created","student_id":str(result.inserted_id)}

@router.get("/")
def list_students(
    q: str | None = None,
    department: str | None = None,
    semester: int | None = None,
    admin=Depends(admin_only),
):
    query = {}
    if q:
        pattern = re.escape(q.strip())
        query["$or"] = [
            {"name": {"$regex": pattern, "$options": "i"}},
            {"email": {"$regex": pattern, "$options": "i"}},
            {"roll_number": {"$regex": pattern, "$options": "i"}},
        ]
    if department:
        query["department"] = department
    if semester is not None:
        query["semester"] = semester
    rows = [serialize(x) for x in db.students.find(query).sort("name", 1)]
    return {"total":len(rows), "students":rows}

@router.get("/me")
def get_my_student_profile(user=Depends(get_current_user)):
    if user.get("role") != "student" or not user.get("student_id"):
        raise HTTPException(403, "Student account required")
    if not ObjectId.is_valid(user["student_id"]):
        raise HTTPException(404, "Student profile not found")
    student = db.students.find_one({"_id": ObjectId(user["student_id"])})
    if not student:
        raise HTTPException(404, "Student profile not found")
    return serialize(student)

@router.put("/me")
def update_my_student_profile(
    data: StudentSelfUpdate,
    user=Depends(get_current_user),
):
    if user.get("role") != "student" or not user.get("student_id"):
        raise HTTPException(403, "Student account required")
    if not ObjectId.is_valid(user["student_id"]):
        raise HTTPException(404, "Student profile not found")
    student_id = ObjectId(user["student_id"])
    changes = data.model_dump(exclude_unset=True, exclude_none=True)
    if "email" in changes:
        changes["email"] = str(changes["email"]).lower()
        if db.users.find_one({"email": changes["email"], "_id": {"$ne": user["_id"]}}):
            raise HTTPException(409, "Email already registered")
        if db.students.find_one({"email": changes["email"], "_id": {"$ne": student_id}}):
            raise HTTPException(409, "Email already registered")
        if db.teachers.find_one({"email": changes["email"]}):
            raise HTTPException(409, "Email already registered")
        db.users.update_one({"_id": user["_id"]}, {"$set": {"email": changes["email"]}})
    if not changes:
        raise HTTPException(400, "No fields supplied")
    result = db.students.update_one({"_id": student_id}, {"$set": changes})
    if not result.matched_count:
        raise HTTPException(404, "Student profile not found")
    if "name" in changes:
        db.users.update_one({"_id": user["_id"]}, {"$set": {"name": changes["name"]}})
    return {"message": "Student profile updated"}

@router.get("/{student_id}")
def get_student(student_id: str, user=Depends(get_current_user)):
    if not ObjectId.is_valid(student_id):
        raise HTTPException(400, "Invalid student ID")
    if user["role"] == "student" and user.get("student_id") != student_id:
        raise HTTPException(403, "You can only view your own profile")
    if user["role"] == "teacher":
        assigned = db.courses.find_one({
            "teacher_id": user.get("teacher_id"),
            "student_ids": student_id,
        })
        if not assigned:
            raise HTTPException(403, "Student is not enrolled in one of your courses")
    elif user["role"] not in {"student", "admin"}:
        raise HTTPException(403, "Insufficient permissions")
    row = db.students.find_one({"_id":ObjectId(student_id)})
    if not row: raise HTTPException(404, "Student not found")
    return serialize(row)

@router.put("/{student_id}")
def update_student(student_id: str, data: StudentUpdate, admin=Depends(admin_only)):
    if not ObjectId.is_valid(student_id): raise HTTPException(400, "Invalid student ID")
    changes = data.model_dump(exclude_unset=True, exclude_none=True)
    if "email" in changes: changes["email"] = str(changes["email"]).lower()
    if not changes: raise HTTPException(400, "No fields supplied")
    for field in ("email","roll_number"):
        if field in changes and db.students.find_one({
            field:changes[field], "_id":{"$ne":ObjectId(student_id)}
        }): raise HTTPException(409, f"{field} already exists")
    linked_user = db.users.find_one({"student_id": student_id})
    if "email" in changes and db.users.find_one({
        "email": changes["email"],
        **({"_id": {"$ne": linked_user["_id"]}} if linked_user else {}),
    }):
        raise HTTPException(409, "Email already registered")
    if "email" in changes and db.teachers.find_one({"email": changes["email"]}):
        raise HTTPException(409, "Email already registered")
    result = db.students.update_one({"_id":ObjectId(student_id)}, {"$set":changes})
    if not result.matched_count: raise HTTPException(404, "Student not found")
    if linked_user:
        user_changes = {key: changes[key] for key in ("email", "name") if key in changes}
        if user_changes:
            db.users.update_one({"_id": linked_user["_id"]}, {"$set": user_changes})
    return {"message":"Student updated"}

@router.delete("/{student_id}")
def delete_student(student_id: str, admin=Depends(admin_only)):
    if not ObjectId.is_valid(student_id): raise HTTPException(400, "Invalid student ID")
    result = db.students.update_one(
        {"_id":ObjectId(student_id)},
        {"$set":{"is_active":False, "deactivated_at":datetime.now(timezone.utc)}},
    )
    if not result.matched_count: raise HTTPException(404, "Student not found")
    template = db.face_templates.find_one(
        {"student_id": student_id},
        {"consent.version": 1},
    )
    if template:
        db.face_consent_audit.insert_one({
            "student_id": student_id,
            "action": "administrative_deletion",
            "version": template.get("consent", {}).get("version", "unknown"),
            "recorded_at": datetime.now(timezone.utc),
            "actor_user_id": str(admin["_id"]),
        })
    db.face_templates.delete_one({"student_id": student_id})
    db.users.update_one(
        {"student_id":student_id},
        {"$set":{"is_active":False}, "$inc":{"token_version":1}},
    )
    return {"message":"Student and linked login deactivated"}
