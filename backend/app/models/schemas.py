from pydantic import BaseModel, EmailStr, Field
from typing import Literal, Optional

class StudentCreate(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    roll_number: str = Field(min_length=1, max_length=40)
    department: str
    semester: int = Field(ge=1, le=12)

class StudentUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2)
    email: Optional[EmailStr] = None
    roll_number: Optional[str] = None
    department: Optional[str] = None
    semester: Optional[int] = Field(default=None, ge=1, le=12)

class StudentSelfUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    email: Optional[EmailStr] = None

class StudentRegister(StudentCreate):
    password: str = Field(min_length=8, max_length=128)

class LoginInput(BaseModel):
    email: EmailStr
    password: str

class TeacherCreate(BaseModel):
    name: str = Field(min_length=2)
    email: EmailStr
    employee_id: str
    department: str
    password: str = Field(min_length=8, max_length=128)

class TeacherUpdate(BaseModel):
    name: Optional[str] = None
    email: Optional[EmailStr] = None
    employee_id: Optional[str] = None
    department: Optional[str] = None
    is_active: Optional[bool] = None

class CourseCreate(BaseModel):
    course_code: str
    title: str
    department: str
    semester: int = Field(ge=1)
    teacher_id: Optional[str] = None

class CourseUpdate(BaseModel):
    course_code: Optional[str] = None
    title: Optional[str] = None
    department: Optional[str] = None
    semester: Optional[int] = Field(default=None, ge=1)
    teacher_id: Optional[str] = None

class SessionCreate(BaseModel):
    course_id: str
    title: Optional[str] = "Class attendance"
    method: Literal["manual", "qr", "face"] = "manual"

class AttendanceMark(BaseModel):
    student_id: str
    status: Literal["present", "absent", "late"] = "present"
    method: Literal["manual", "qr", "face"] = "manual"

class AttendanceUpdate(BaseModel):
    status: Literal["present", "absent", "late"]

class UserUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    email: Optional[EmailStr] = None

class AccountStatusUpdate(BaseModel):
    is_active: bool

class RoleUpdate(BaseModel):
    role: Literal["admin", "teacher", "student"]
