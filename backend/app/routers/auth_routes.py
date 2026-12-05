from datetime import datetime, timezone
from fastapi import APIRouter, HTTPException, Depends
from bson import ObjectId
from pymongo.errors import DuplicateKeyError, PyMongoError
from app.database import db
from app.models.schemas import StudentRegister, LoginInput
from app.services.auth_service import hash_password, verify_password, create_token
from app.dependencies import get_current_user

router = APIRouter(prefix="/api/auth", tags=["Authentication"])

@router.post("/register")
def register_student(data: StudentRegister):
    email = str(data.email).lower()
    if db.users.find_one({"email": email}) or db.teachers.find_one({"email": email}):
        raise HTTPException(409, "Email already registered")
    password_hash = hash_password(data.password)

    student = db.students.find_one({"$or": [
        {"email": email}, {"roll_number": data.roll_number}
    ]})
    if student and student.get("roll_number") != data.roll_number:
        raise HTTPException(409, "Email belongs to another student")
    if student and student.get("email") != email:
        raise HTTPException(409, "Roll number belongs to another student")

    if not student:
        result = db.students.insert_one({
            "name": data.name, "email": email,
            "roll_number": data.roll_number,
            "department": data.department, "semester": data.semester,
            "created_at": datetime.now(timezone.utc)
        })
        student_id = str(result.inserted_id)
    else:
        student_id = str(student["_id"])

    try:
        user_result = db.users.insert_one({
            "name": data.name, "email": email,
            "password_hash": password_hash,
            "role": "student", "student_id": student_id,
            "is_active": True, "token_version": 0,
            "created_at": datetime.now(timezone.utc)
        })
    except DuplicateKeyError:
        if not student:
            db.students.delete_one({"_id": ObjectId(student_id)})
        raise HTTPException(409, "Could not create account; check duplicate data")
    except PyMongoError as exc:
        if not student:
            db.students.delete_one({"_id": ObjectId(student_id)})
        raise HTTPException(503, "Unable to create account; try again later") from exc

    return {"message": "Student account created", "user_id": str(user_result.inserted_id)}

@router.post("/login")
def login(data: LoginInput):
    user = db.users.find_one({"email": str(data.email).lower()})
    if not user or not verify_password(data.password, user.get("password_hash", "")):
        raise HTTPException(401, "Invalid email or password")
    if not user.get("is_active", False):
        raise HTTPException(403, "Account is inactive")
    token = create_token(
        str(user["_id"]), user["role"], user.get("token_version", 0)
    )
    return {"access_token": token, "token_type": "bearer", "role": user["role"]}

@router.get("/me")
def me(user=Depends(get_current_user)):
    return {
        "id": str(user["_id"]), "name": user["name"],
        "email": user["email"], "role": user["role"],
        "student_id": user.get("student_id"),
        "teacher_id": user.get("teacher_id")
    }

@router.post("/logout")
def logout(user=Depends(get_current_user)):
    db.users.update_one(
        {"_id": user["_id"]},
        {"$inc": {"token_version": 1}}
    )
    return {"message": "Logged out; existing access tokens have been revoked"}
