from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from app.database import db
from app.dependencies import admin_only, get_current_user
from app.models.schemas import AccountStatusUpdate, RoleUpdate, UserUpdate

router=APIRouter(prefix="/api/users",tags=["Users"])

def _public_user(user):
    return {
        "id": str(user["_id"]),
        "name": user.get("name"),
        "email": user.get("email"),
        "role": user.get("role"),
        "student_id": user.get("student_id"),
        "teacher_id": user.get("teacher_id"),
        "is_active": user.get("is_active", False),
        "created_at": user.get("created_at"),
    }

@router.get("/me")
def get_my_user_profile(user=Depends(get_current_user)):
    return _public_user(user)

@router.get("/dashboard")
def admin_dashboard(admin=Depends(admin_only)):
    return {
        "users": db.users.count_documents({}),
        "active_users": db.users.count_documents({"is_active": True}),
        "students": db.users.count_documents({"role": "student"}),
        "teachers": db.users.count_documents({"role": "teacher"}),
        "admins": db.users.count_documents({"role": "admin"}),
        "courses": db.courses.count_documents({"is_active": {"$ne": False}}),
        "attendance_records": db.attendance.count_documents({}),
        "open_sessions": db.sessions.count_documents({"status": "open"}),
    }

@router.get("/")
def list_users(admin=Depends(admin_only)):
    users = [_public_user(x) for x in db.users.find({})]
    return {"total":len(users),"users":users}

@router.get("/{user_id}")
def get_user(user_id: str, admin=Depends(admin_only)):
    if not ObjectId.is_valid(user_id):
        raise HTTPException(400, "Invalid user ID")
    user = db.users.find_one({"_id": ObjectId(user_id)})
    if not user:
        raise HTTPException(404, "User not found")
    return _public_user(user)

@router.put("/{user_id}")
def update_user(user_id: str, data: UserUpdate, admin=Depends(admin_only)):
    if not ObjectId.is_valid(user_id):
        raise HTTPException(400, "Invalid user ID")
    user = db.users.find_one({"_id": ObjectId(user_id)})
    if not user:
        raise HTTPException(404, "User not found")
    changes = data.model_dump(exclude_unset=True, exclude_none=True)
    if "email" in changes:
        changes["email"] = str(changes["email"]).lower()
        if db.users.find_one({"email": changes["email"], "_id": {"$ne": user["_id"]}}):
            raise HTTPException(409, "Email already registered")
        if db.students.find_one({"email": changes["email"]}):
            raise HTTPException(409, "Email already registered")
        if db.teachers.find_one({"email": changes["email"]}):
            raise HTTPException(409, "Email already registered")
    if not changes:
        raise HTTPException(400, "No fields supplied")
    db.users.update_one({"_id": user["_id"]}, {"$set": changes})
    for collection, field in ((db.students, "student_id"), (db.teachers, "teacher_id")):
        linked_id = user.get(field)
        if linked_id:
            collection.update_one(
                {"_id": ObjectId(linked_id)},
                {"$set": {key: value for key, value in changes.items() if key in {"name", "email"}}},
            )
    return {"message": "User updated"}

@router.patch("/{user_id}/status")
def update_user_status(
    user_id: str,
    data: AccountStatusUpdate,
    admin=Depends(admin_only),
):
    if not ObjectId.is_valid(user_id):
        raise HTTPException(400, "Invalid user ID")
    object_id = ObjectId(user_id)
    if object_id == admin["_id"] and not data.is_active:
        raise HTTPException(400, "You cannot deactivate your own account")
    user = db.users.find_one({"_id": object_id})
    if not user:
        raise HTTPException(404, "User not found")
    db.users.update_one(
        {"_id": object_id},
        {"$set": {"is_active": data.is_active}, "$inc": {"token_version": 1}},
    )
    if user.get("student_id"):
        db.students.update_one(
            {"_id": ObjectId(user["student_id"])},
            {"$set": {"is_active": data.is_active}},
        )
    if user.get("teacher_id"):
        db.teachers.update_one(
            {"_id": ObjectId(user["teacher_id"])},
            {"$set": {"is_active": data.is_active}},
        )
    return {"message": "User activated" if data.is_active else "User deactivated"}

@router.patch("/{user_id}/role")
def update_user_role(
    user_id: str,
    data: RoleUpdate,
    admin=Depends(admin_only),
):
    if not ObjectId.is_valid(user_id):
        raise HTTPException(400, "Invalid user ID")
    object_id = ObjectId(user_id)
    if object_id == admin["_id"]:
        raise HTTPException(400, "You cannot change your own role")
    user = db.users.find_one({"_id": object_id})
    if not user:
        raise HTTPException(404, "User not found")
    if data.role == "student":
        if not user.get("student_id") or not db.students.find_one({
            "_id": ObjectId(user["student_id"]),
            "is_active": {"$ne": False},
        }):
            raise HTTPException(400, "User has no active student profile")
    if data.role == "teacher":
        if not user.get("teacher_id") or not db.teachers.find_one({
            "_id": ObjectId(user["teacher_id"]),
            "is_active": {"$ne": False},
        }):
            raise HTTPException(400, "User has no active teacher profile")
    db.users.update_one(
        {"_id": object_id},
        {"$set": {"role": data.role}, "$inc": {"token_version": 1}},
    )
    return {"message": "User role updated; existing access tokens have been revoked"}
