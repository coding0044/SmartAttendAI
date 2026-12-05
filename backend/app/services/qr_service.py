from uuid import uuid4
from datetime import datetime, timedelta, timezone
import jwt
from app.services.auth_service import ALGORITHM, SECRET

def create_session_qr_token(session_id:str, expires_minutes:int=2):
    if not 1 <= expires_minutes <= 30:
        raise ValueError("QR token expiry must be between 1 and 30 minutes")
    now=datetime.now(timezone.utc)
    return jwt.encode({
        "typ":"attendance_qr",
        "session_id":session_id,
        "jti":str(uuid4()),
        "iat":now,
        "exp":now+timedelta(minutes=expires_minutes)
    },SECRET,algorithm=ALGORITHM)

def verify_session_qr_token(token:str):
    payload=jwt.decode(token,SECRET,algorithms=[ALGORITHM])
    if payload.get("typ")!="attendance_qr":
        raise ValueError("Not an attendance QR token")
    if not payload.get("jti") or not payload.get("session_id"):
        raise ValueError("Incomplete attendance QR token")
    return payload
