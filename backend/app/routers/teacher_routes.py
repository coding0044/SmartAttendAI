from datetime import datetime, timezone
from bson import ObjectId
from fastapi import APIRouter, HTTPException, Depends
from pymongo.errors import DuplicateKeyError, PyMongoError
from app.database import db
from app.models.schemas import TeacherCreate, TeacherUpdate
from app.dependencies import admin_only, get_current_user
from app.services.auth_service import hash_password

router = APIRouter(prefix="/api/teachers", tags=["Teachers"])

@router.post("/")
def create_teacher(data: TeacherCreate, admin=Depends(admin_only)):
    email = str(data.email).lower()
    if (
        db.users.find_one({"email":email})
        or db.students.find_one({"email":email})
        or db.teachers.find_one({"$or":[{"email":email},{"employee_id":data.employee_id}]})
    ):
        raise HTTPException(409, "Email or employee ID already exists")
    password_hash = hash_password(data.password)
    result = db.teachers.insert_one({
        "name":data.name, "email":email, "employee_id":data.employee_id,
        "department":data.department, "is_active":True,
        "created_at":datetime.now(timezone.utc)
    })
    try:
        db.users.insert_one({
            "name":data.name, "email":email,
            "password_hash":password_hash,
            "role":"teacher", "teacher_id":str(result.inserted_id),
            "is_active":True, "token_version":0,
            "created_at":datetime.now(timezone.utc)
        })
    except DuplicateKeyError:
        db.teachers.delete_one({"_id":result.inserted_id})
        raise HTTPException(409, "Could not create teacher login")
    except PyMongoError as exc:
        db.teachers.delete_one({"_id":result.inserted_id})
        raise HTTPException(503, "Unable to create teacher login; try again later") from exc
    return {"message":"Teacher created","teacher_id":str(result.inserted_id)}

@router.get("/")
def list_teachers(admin=Depends(admin_only)):
    items=[]
    for x in db.teachers.find().sort("name",1):
        x["_id"]=str(x["_id"]); items.append(x)
    return {"total":len(items),"teachers":items}

@router.get("/me")
def get_my_teacher_profile(user=Depends(get_current_user)):
    if user.get("role") != "teacher" or not user.get("teacher_id"):
        raise HTTPException(403, "Teacher account required")
    teacher = db.teachers.find_one({"_id": ObjectId(user["teacher_id"])})
    if not teacher:
        raise HTTPException(404, "Teacher profile not found")
    teacher["_id"] = str(teacher["_id"])
    return teacher

@router.get("/{teacher_id}")
def get_teacher(teacher_id:str, user=Depends(get_current_user)):
    if not ObjectId.is_valid(teacher_id): raise HTTPException(400,"Invalid teacher ID")
    if user.get("role") == "teacher" and user.get("teacher_id") != teacher_id:
        raise HTTPException(403, "You can only view your own profile")
    if user.get("role") not in {"admin", "teacher"}:
        raise HTTPException(403, "Insufficient permissions")
    x=db.teachers.find_one({"_id":ObjectId(teacher_id)})
    if not x: raise HTTPException(404,"Teacher not found")
    x["_id"]=str(x["_id"]); return x

@router.get("/{teacher_id}/attendance")
def get_teacher_attendance(teacher_id: str, user=Depends(get_current_user)):
    if not ObjectId.is_valid(teacher_id):
        raise HTTPException(400, "Invalid teacher ID")
    if user.get("role") == "teacher" and user.get("teacher_id") != teacher_id:
        raise HTTPException(403, "You can only view your own attendance")
    if user.get("role") not in {"admin", "teacher"}:
        raise HTTPException(403, "Insufficient permissions")
    course_ids = [
        str(course["_id"])
        for course in db.courses.find({"teacher_id": teacher_id}, {"_id": 1})
    ]
    records = list(db.attendance.find({"course_id": {"$in": course_ids}}).sort("marked_at", -1))
    for row in records:
        row["_id"] = str(row["_id"])
    return {"total": len(records), "records": records}

@router.put("/{teacher_id}")
def update_teacher(teacher_id:str, data:TeacherUpdate, admin=Depends(admin_only)):
    if not ObjectId.is_valid(teacher_id): raise HTTPException(400,"Invalid teacher ID")
    changes=data.model_dump(exclude_unset=True,exclude_none=True)
    if "email" in changes: changes["email"]=str(changes["email"]).lower()
    if not changes: raise HTTPException(400,"No fields supplied")
    current=db.teachers.find_one({"_id":ObjectId(teacher_id)})
    if not current: raise HTTPException(404,"Teacher not found")
    linked=db.users.find_one({"teacher_id":teacher_id})
    if "email" in changes:
        if db.teachers.find_one({"email":changes["email"],"_id":{"$ne":ObjectId(teacher_id)}}):
            raise HTTPException(409,"Email already registered")
        if db.users.find_one({
            "email":changes["email"],
            **({"_id":{"$ne":linked["_id"]}} if linked else {}),
        }):
            raise HTTPException(409,"Email already registered")
        if db.students.find_one({"email":changes["email"]}):
            raise HTTPException(409,"Email already registered")
    if "employee_id" in changes and db.teachers.find_one({
        "employee_id":changes["employee_id"], "_id":{"$ne":ObjectId(teacher_id)}
    }):
        raise HTTPException(409,"Employee ID already exists")
    result=db.teachers.update_one({"_id":ObjectId(teacher_id)},{"$set":changes})
    if not result.matched_count: raise HTTPException(404,"Teacher not found")
    if linked:
        user_changes={k:v for k,v in changes.items() if k in ("name","email","is_active")}
        if user_changes:
            update = {"$set": user_changes}
            if "is_active" in user_changes:
                update["$inc"] = {"token_version": 1}
            db.users.update_one({"_id":linked["_id"]}, update)
    return {"message":"Teacher updated"}

@router.delete("/{teacher_id}")
def deactivate_teacher(teacher_id:str, admin=Depends(admin_only)):
    if not ObjectId.is_valid(teacher_id): raise HTTPException(400,"Invalid teacher ID")
    result=db.teachers.update_one({"_id":ObjectId(teacher_id)},{"$set":{"is_active":False}})
    if not result.matched_count: raise HTTPException(404,"Teacher not found")
    db.users.update_one(
        {"teacher_id":teacher_id},
        {"$set":{"is_active":False}, "$inc":{"token_version":1}},
    )
    return {"message":"Teacher and login deactivated"}
