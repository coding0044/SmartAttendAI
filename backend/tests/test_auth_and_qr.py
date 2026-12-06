import base64
from datetime import datetime, timedelta, timezone
import unittest
from unittest.mock import Mock, patch

import jwt
from bson import ObjectId
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from pymongo.errors import DuplicateKeyError

from app.dependencies import get_current_user
from app.routers.qr_routes import QRScan, generate_qr, scan_qr
from app.services.auth_service import (
    ALGORITHM,
    SECRET,
    create_token,
    hash_password,
    verify_password,
)
from app.services.qr_service import create_session_qr_token, verify_session_qr_token


class AuthenticationTests(unittest.TestCase):
    def test_password_hash_verifies_without_storing_plaintext(self):
        password = "a-long-test-password"
        password_hash = hash_password(password)

        self.assertNotEqual(password_hash, password)
        self.assertTrue(verify_password(password, password_hash))
        self.assertFalse(verify_password("wrong-password", password_hash))

    def test_database_role_overrides_role_claim_in_token(self):
        user_id = str(ObjectId())
        token = create_token(user_id, "admin")
        user = {
            "_id": ObjectId(user_id),
            "role": "student",
            "is_active": True,
            "token_version": 0,
        }
        credentials = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)

        database = Mock()
        database.users.find_one.return_value = user
        with patch("app.dependencies.db", database):
            self.assertEqual(get_current_user(credentials)["role"], "student")

    def test_revoked_token_and_missing_credentials_are_rejected(self):
        user_id = ObjectId()
        token = create_token(str(user_id), "student", token_version=0)
        user = {
            "_id": user_id,
            "role": "student",
            "is_active": True,
            "token_version": 1,
        }
        credentials = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)

        database = Mock()
        database.users.find_one.return_value = user
        with patch("app.dependencies.db", database):
            with self.assertRaises(HTTPException) as raised:
                get_current_user(credentials)
        self.assertEqual(raised.exception.status_code, 401)

        with self.assertRaises(HTTPException) as raised:
            get_current_user(None)
        self.assertEqual(raised.exception.status_code, 401)


class QRTokenTests(unittest.TestCase):
    def test_qr_tokens_are_unique_and_expiration_is_enforced(self):
        session_id = str(ObjectId())
        first = create_session_qr_token(session_id)
        second = create_session_qr_token(session_id)

        self.assertNotEqual(first, second)
        self.assertEqual(verify_session_qr_token(first)["session_id"], session_id)

        expired = jwt.encode(
            {
                "typ": "attendance_qr",
                "session_id": session_id,
                "jti": "expired-token",
                "exp": datetime.now(timezone.utc) - timedelta(seconds=1),
            },
            SECRET,
            algorithm=ALGORITHM,
        )
        with self.assertRaises(jwt.ExpiredSignatureError):
            verify_session_qr_token(expired)

    def test_non_qr_access_token_cannot_be_used_as_qr(self):
        token = create_token(str(ObjectId()), "student")
        with self.assertRaises(ValueError):
            verify_session_qr_token(token)

    def test_generate_qr_returns_a_png_data_url(self):
        session_id = str(ObjectId())
        database = Mock()
        database.sessions.find_one.return_value = {
            "method": "qr",
            "status": "open",
            "created_by": str(ObjectId()),
        }

        with patch("app.routers.qr_routes.db", database):
            response = generate_qr(
                session_id,
                {"role": "admin", "_id": ObjectId()},
            )

        self.assertTrue(response["qr_code"].startswith("data:image/png;base64,"))
        image_bytes = base64.b64decode(response["qr_code"].split(",", 1)[1])
        self.assertTrue(image_bytes.startswith(b"\x89PNG\r\n\x1a\n"))
        self.assertEqual(verify_session_qr_token(response["token"])["session_id"], session_id)

    def test_qr_scan_records_attendance_and_maps_duplicates(self):
        session_id = str(ObjectId())
        student_id = str(ObjectId())
        user = {
            "_id": ObjectId(),
            "role": "student",
            "student_id": student_id,
        }
        session = {"course_id": str(ObjectId()), "method": "qr"}
        token = create_session_qr_token(session_id)
        database = Mock()
        database.sessions.find_one.return_value = session
        database.students.find_one.return_value = {"_id": ObjectId(student_id)}
        database.courses.find_one.return_value = {"student_ids": [student_id]}

        with patch("app.routers.qr_routes.db", database):
            result = scan_qr(QRScan(token=token), user)
        self.assertEqual(result["message"], "QR attendance recorded")
        record = database.attendance.insert_one.call_args.args[0]
        self.assertEqual(record["method"], "qr")
        self.assertEqual(record["course_id"], session["course_id"])
        self.assertEqual(record["student_id"], student_id)
        self.assertIn("attendance_date", record)

        database.attendance.insert_one.side_effect = DuplicateKeyError("duplicate")
        with patch("app.routers.qr_routes.db", database):
            with self.assertRaises(HTTPException) as raised:
                scan_qr(QRScan(token=token), user)
        self.assertEqual(raised.exception.status_code, 409)


if __name__ == "__main__":
    unittest.main()
