import asyncio
import base64
import importlib.util
import io
import os
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import Mock, patch

import numpy as np
from bson import ObjectId
from fastapi import HTTPException
from PIL import Image
from pymongo.errors import DuplicateKeyError, ServerSelectionTimeoutError

from app.models.schemas import AttendanceMark, SessionCreate
from app.main import (
    _configured_cors_origins,
    face_readiness,
    handle_database_error,
)
from app.routers import attendance_routes, face_routes
from app.services import face_service
from app.services.attendance_service import (
    build_attendance_record,
    student_matches_course_section,
)


def image_data_url(color=(100, 120, 140), image_format="JPEG"):
    image = Image.new("RGB", (320, 320), color)
    buffer = io.BytesIO()
    image.save(buffer, format=image_format)
    content_type = "jpeg" if image_format == "JPEG" else "png"
    return f"data:image/{content_type};base64," + base64.b64encode(buffer.getvalue()).decode()


def secure_request():
    request = Mock()
    request.url.scheme = "https"
    return request


class FaceImageTests(unittest.TestCase):
    def test_decodes_supported_camera_image_to_bgr(self):
        image = face_service.decode_camera_image(image_data_url(color=(255, 0, 0)))

        self.assertEqual(image.shape, (320, 320, 3))
        self.assertLess(int(image[0, 0, 0]), 5)
        self.assertLess(int(image[0, 0, 1]), 5)
        self.assertGreater(int(image[0, 0, 2]), 245)

    def test_rejects_bad_data_url_and_oversized_dimensions(self):
        with self.assertRaises(face_service.InvalidFaceImage):
            face_service.decode_camera_image("data:image/gif;base64,ZmFrZQ==")

        large_image = Image.new("RGB", (2049, 2049), (100, 100, 100))
        buffer = io.BytesIO()
        large_image.save(buffer, format="JPEG")
        encoded = "data:image/jpeg;base64," + base64.b64encode(buffer.getvalue()).decode()
        with self.assertRaises(face_service.InvalidFaceImage):
            face_service.decode_camera_image(encoded)

    def test_extracts_only_one_confident_large_face(self):
        face = Mock()
        face.det_score = 0.9
        face.bbox = np.array([10, 10, 210, 210])
        face.normed_embedding = np.ones(512, dtype=np.float32)
        analyzer = Mock()
        analyzer.get.return_value = [face]
        with patch.object(face_service, "_get_analyzer", return_value=analyzer):
            embedding = face_service.extract_embedding(image_data_url())

        self.assertEqual(embedding.shape, (512,))
        self.assertAlmostEqual(float(np.linalg.norm(embedding)), 1.0, places=5)

        analyzer.get.return_value = [face, face]
        with patch.object(face_service, "_get_analyzer", return_value=analyzer):
            with self.assertRaises(face_service.FaceQualityError):
                face_service.extract_embedding(image_data_url())

    def test_match_threshold_and_ambiguity_prevent_weak_matches(self):
        query = np.zeros(512, dtype=np.float32)
        query[0] = 1
        near = query.copy()
        near[1] = 0.1
        with patch.dict(os.environ, {"FACE_MATCH_THRESHOLD": "0.5", "FACE_AMBIGUITY_MARGIN": "0.05"}):
            student_id, score, ambiguous = face_service.find_match(
                query, [("student-1", near)]
            )
            self.assertEqual(student_id, "student-1")
            self.assertGreater(score, 0.5)
            self.assertFalse(ambiguous)

            student_id, _, ambiguous = face_service.find_match(
                query, [("student-1", near), ("student-2", near * 0.999)]
            )
            self.assertIsNone(student_id)
            self.assertTrue(ambiguous)

            student_id, _, ambiguous = face_service.find_match(
                query, [("student-1", -query)]
            )
            self.assertIsNone(student_id)
            self.assertFalse(ambiguous)

    def test_missing_model_pack_is_a_configuration_error(self):
        with tempfile.TemporaryDirectory() as root:
            with patch.object(face_service, "model_root", return_value=Path(root)):
                with self.assertRaises(face_service.FaceServiceNotConfigured):
                    face_service._get_analyzer()

    @unittest.skipUnless(importlib.util.find_spec("cryptography"), "cryptography is not installed")
    def test_embedding_is_encrypted_and_authenticated(self):
        embedding = np.linspace(-1, 1, 512, dtype=np.float32)
        from cryptography.fernet import Fernet

        with patch.dict(os.environ, {"FACE_ENCRYPTION_KEY": Fernet.generate_key().decode()}):
            encrypted = face_service.encrypt_embedding(embedding)
            decoded = face_service.decrypt_embedding(encrypted)

        self.assertNotEqual(encrypted, base64.b64encode(embedding.tobytes()).decode())
        np.testing.assert_array_equal(decoded, embedding)

    def test_attendance_date_uses_configured_university_timezone(self):
        class FixedDateTime(datetime):
            @classmethod
            def now(cls, tz=None):
                return cls(2026, 12, 5, 20, 30, tzinfo=timezone.utc)

        with patch.dict(os.environ, {"ATTENDANCE_TIMEZONE": "Asia/Karachi"}), patch(
            "app.services.attendance_service.datetime", FixedDateTime
        ):
            record = build_attendance_record(
                session_id="session",
                session={"course_id": "course"},
                course={"teacher_id": "teacher"},
                student={"class_id": "class", "section_id": "section"},
                student_id="student",
                status="present",
                method="face",
                marked_by="teacher-user",
            )

        self.assertEqual(record["attendance_date"], "2026-12-06")
        self.assertEqual(record["teacher_id"], "teacher")
        self.assertEqual(record["class_id"], "class")
        self.assertEqual(record["section_id"], "section")
        self.assertEqual(record["marked_at"], FixedDateTime(2026, 12, 5, 20, 30, tzinfo=timezone.utc))

    def test_course_section_mismatch_is_not_eligible_for_attendance(self):
        self.assertFalse(student_matches_course_section(
            {"class_id": "class-1", "section_id": "A"},
            {"class_id": "class-1", "section_id": "B"},
        ))
        self.assertTrue(student_matches_course_section(
            {"class_id": "class-1", "section_id": "A"},
            {"class_id": "class-1", "section_id": "A"},
        ))


class FaceRouteTests(unittest.TestCase):
    def test_vercel_build_stages_authentic_scikit_image_init_stub(self):
        import skimage

        from vercel_build import stage_skimage_runtime_stubs

        source_stub = Path(skimage.__file__).with_suffix(".pyi")
        self.assertTrue(source_stub.is_file())

        with tempfile.TemporaryDirectory() as root:
            vendor_root = Path(root) / "_vendor"
            staged = stage_skimage_runtime_stubs(vendor_root)
            runtime_stub = vendor_root / "skimage" / "init.pyi"
            package_stub = vendor_root / "skimage" / "__init__.pyi"

            self.assertIn(runtime_stub, staged)
            self.assertEqual(runtime_stub.read_bytes(), source_stub.read_bytes())
            self.assertEqual(package_stub.read_bytes(), source_stub.read_bytes())

    def test_skimage_runtime_diagnostic_checks_companion_to_vendor_init(self):
        from types import SimpleNamespace

        with tempfile.TemporaryDirectory() as root:
            package_init = Path(root) / "skimage" / "init.py"
            runtime_stub = package_init.with_suffix(".pyi")
            package_init.parent.mkdir()
            package_init.write_text("", encoding="utf-8")
            runtime_stub.write_text("stub contents", encoding="utf-8")

            with patch.object(
                face_service.importlib.util,
                "find_spec",
                return_value=SimpleNamespace(origin=str(package_init)),
            ):
                status = face_service._skimage_stub_status()

        self.assertEqual(status["path"], str(runtime_stub))
        self.assertTrue(status["available"])

    def test_production_cors_requires_explicit_non_wildcard_origins(self):
        with self.assertRaisesRegex(RuntimeError, "configured in production"):
            _configured_cors_origins("production", None)

        self.assertEqual(
            _configured_cors_origins("production", "https://frontend.example"),
            ["https://frontend.example"],
        )
        self.assertEqual(
            _configured_cors_origins("development", None),
            ["http://localhost:3000", "http://127.0.0.1:3000"],
        )
        with self.assertRaisesRegex(RuntimeError, "explicit frontend origins"):
            _configured_cors_origins("production", "*")

    def test_face_health_reports_readiness_and_database_failure(self):
        healthy_checks = {
            "model": "buffalo_l",
            "dependencies": {
                "insightface": True,
                "scikit_image": True,
                "onnxruntime": True,
                "opencv": True,
            },
            "cpu_provider": True,
            "model_files": {"det_10g.onnx": True, "w600k_r50.onnx": True},
            "encryption_key_valid": True,
            "model_initialized": True,
            "ready": True,
        }
        with patch("app.main.db") as database, patch(
            "app.main.face_service.runtime_diagnostics",
            return_value=healthy_checks.copy(),
        ):
            ready = face_readiness()
        self.assertEqual(ready.status_code, 200)

        with patch("app.main.db") as database, patch(
            "app.main.face_service.runtime_diagnostics",
            return_value=healthy_checks.copy(),
        ):
            database.command.side_effect = ServerSelectionTimeoutError("timeout")
            unavailable = face_readiness()
        self.assertEqual(unavailable.status_code, 503)

    def test_analyzer_is_initialized_once_and_uses_cpu_provider(self):
        from types import ModuleType
        from types import SimpleNamespace

        analyzer = Mock()
        insightface_app = ModuleType("insightface.app")
        insightface_app.FaceAnalysis = Mock(return_value=analyzer)
        insightface = ModuleType("insightface")
        insightface.__path__ = []
        with tempfile.TemporaryDirectory() as root:
            model_dir = Path(root) / "models" / face_service.MODEL_PACK
            model_dir.mkdir(parents=True)
            for name in ("det_10g.onnx", "w600k_r50.onnx"):
                (model_dir / name).write_bytes(b"model")
            with patch.object(face_service, "model_root", return_value=Path(root)), patch.object(
                face_service, "_analyzer", None
            ), patch.dict(
                "sys.modules",
                {"insightface": insightface, "insightface.app": insightface_app},
            ), patch.object(
                face_service.importlib,
                "import_module",
                return_value=SimpleNamespace(get_available_providers=lambda: ["CPUExecutionProvider"]),
            ):
                first = face_service._get_analyzer()
                second = face_service._get_analyzer()

        self.assertIs(first, analyzer)
        self.assertIs(second, analyzer)
        insightface_app.FaceAnalysis.assert_called_once_with(
            name="buffalo_l",
            root=str(Path(root)),
            allowed_modules=["detection", "recognition"],
            providers=["CPUExecutionProvider"],
        )
        analyzer.prepare.assert_called_once_with(ctx_id=-1, det_size=(640, 640))

    def test_analyzer_rejects_missing_cpu_execution_provider(self):
        from types import SimpleNamespace

        with tempfile.TemporaryDirectory() as root:
            model_dir = Path(root) / "models" / face_service.MODEL_PACK
            model_dir.mkdir(parents=True)
            for name in face_service.REQUIRED_MODEL_FILES:
                (model_dir / name).write_bytes(b"model")
            with patch.object(face_service, "model_root", return_value=Path(root)), patch.object(
                face_service, "_analyzer", None
            ), patch.object(
                face_service.importlib,
                "import_module",
                return_value=SimpleNamespace(get_available_providers=lambda: []),
            ):
                with self.assertRaisesRegex(
                    face_service.FaceServiceNotConfigured, "CPUExecutionProvider"
                ):
                    face_service._get_analyzer()

    def test_runtime_diagnostics_reports_missing_skimage_stub(self):
        from types import SimpleNamespace

        def import_module(name):
            if name == "skimage.transform":
                raise ValueError("Cannot load imports from non-existent stub")
            if name == "onnxruntime":
                return SimpleNamespace(
                    get_available_providers=lambda: ["CPUExecutionProvider"]
                )
            return SimpleNamespace()

        with patch.object(
            face_service.importlib,
            "import_module",
            side_effect=import_module,
        ), patch.object(
            face_service,
            "_skimage_stub_status",
            return_value={"path": "/var/task/_vendor/skimage/init.pyi", "available": False},
        ):
            diagnostics = face_service.runtime_diagnostics()

        self.assertFalse(diagnostics["dependencies"]["scikit_image"])
        self.assertFalse(diagnostics["imports"]["skimage.transform"])
        self.assertFalse(diagnostics["scikit_image_stub"]["available"])
        self.assertFalse(diagnostics["ready"])

    def test_runtime_diagnostics_checks_insightface_imports_independently(self):
        from types import SimpleNamespace

        def import_module(name):
            if name == "insightface":
                raise ImportError("InsightFace import failed")
            if name == "onnxruntime":
                return SimpleNamespace(
                    get_available_providers=lambda: ["CPUExecutionProvider"]
                )
            return SimpleNamespace()

        with patch.object(
            face_service.importlib,
            "import_module",
            side_effect=import_module,
        ), patch.object(
            face_service,
            "_skimage_stub_status",
            return_value={"path": "/var/task/_vendor/skimage/init.pyi", "available": True},
        ):
            diagnostics = face_service.runtime_diagnostics()

        self.assertTrue(diagnostics["dependencies"]["scikit_image"])
        self.assertFalse(diagnostics["imports"]["insightface"])
        self.assertTrue(diagnostics["imports"]["insightface.app"])
        self.assertFalse(diagnostics["dependencies"]["insightface"])
        self.assertFalse(diagnostics["ready"])

    def test_runtime_diagnostics_requires_successful_model_initialization(self):
        from types import SimpleNamespace

        from cryptography.fernet import Fernet

        def import_module(name):
            if name == "onnxruntime":
                return SimpleNamespace(
                    get_available_providers=lambda: ["CPUExecutionProvider"]
                )
            return SimpleNamespace()

        with tempfile.TemporaryDirectory() as root:
            model_dir = Path(root) / "models" / face_service.MODEL_PACK
            model_dir.mkdir(parents=True)
            for name in face_service.REQUIRED_MODEL_FILES:
                (model_dir / name).write_bytes(b"model")

            with patch.object(face_service, "model_root", return_value=Path(root)), patch.object(
                face_service, "_analyzer", None
            ), patch.object(
                face_service.importlib, "import_module", side_effect=import_module
            ), patch.dict(
                os.environ, {"FACE_ENCRYPTION_KEY": Fernet.generate_key().decode()}
            ), patch.object(
                face_service,
                "_get_analyzer",
                side_effect=face_service.FaceServiceNotConfigured("Model initialization failed"),
            ):
                diagnostics = face_service.runtime_diagnostics()

            analyzer = Mock()

            def initialize_model():
                face_service._analyzer = analyzer
                return analyzer

            with patch.object(face_service, "_analyzer", None), patch.object(
                face_service, "_get_analyzer", side_effect=initialize_model
            ):
                ready_diagnostics = face_service.runtime_diagnostics()

        self.assertFalse(diagnostics["model_initialized"])
        self.assertFalse(diagnostics["ready"])
        self.assertTrue(ready_diagnostics["model_initialized"])
        self.assertTrue(ready_diagnostics["ready"])

    def test_unhandled_database_selection_errors_return_service_unavailable(self):
        response = asyncio.run(
            handle_database_error(
                Mock(),
                ServerSelectionTimeoutError("MongoDB selection timed out"),
            )
        )

        self.assertEqual(response.status_code, 503)
        self.assertIn("temporarily unavailable", response.body.decode())

    def test_status_reports_enrollment_and_maps_mongo_selection_failures(self):
        student_id = str(ObjectId())
        user = {"role": "student", "student_id": student_id}
        database = Mock()
        database.face_templates.find_one.return_value = {"_id": ObjectId()}

        with patch("app.routers.face_routes.db", database), patch.object(
            face_service, "is_configured", return_value=True
        ):
            result = face_routes.face_status(user)

        self.assertTrue(result["configured"])
        self.assertTrue(result["enrolled"])
        self.assertEqual(result["model"], "buffalo_l")

        database.face_templates.find_one.side_effect = ServerSelectionTimeoutError(
            "MongoDB selection timed out"
        )
        with patch("app.routers.face_routes.db", database):
            with self.assertRaises(HTTPException) as raised:
                face_routes.face_status(user)

        self.assertEqual(raised.exception.status_code, 503)
    def test_enrollment_requires_student_consent_and_stores_only_encrypted_embedding(self):
        student_id = str(ObjectId())
        user = {"_id": ObjectId(), "role": "student", "student_id": student_id}
        data = face_routes.FaceEnrollment(image=image_data_url(), consent=True)
        database = Mock()
        database.students.find_one.return_value = {"_id": ObjectId(student_id), "is_active": True}
        embedding = np.ones(512, dtype=np.float32)

        with patch("app.routers.face_routes.db", database), patch.object(
            face_service, "extract_embedding", return_value=embedding
        ), patch.object(face_service, "encrypt_embedding", return_value="ciphertext"), patch.object(
            face_service, "is_configured", return_value=True
        ):
            result = face_routes.enroll_face(data, secure_request(), user)

        stored = database.face_templates.replace_one.call_args.args[1]
        consent_event = database.face_consent_audit.insert_one.call_args.args[0]
        self.assertEqual(result["message"], "Face enrolled with your consent")
        self.assertEqual(stored["encrypted_embedding"], "ciphertext")
        self.assertNotIn("image", stored)
        self.assertEqual(stored["consent"]["granted_by"], str(user["_id"]))
        self.assertEqual(consent_event["action"], "granted")

    def test_enrollment_rejects_missing_consent_and_non_student_role(self):
        user = {"_id": ObjectId(), "role": "student", "student_id": str(ObjectId())}
        data = face_routes.FaceEnrollment(image=image_data_url(), consent=False)
        with self.assertRaises(HTTPException) as raised:
            face_routes.enroll_face(data, secure_request(), user)
        self.assertEqual(raised.exception.status_code, 400)

        data = face_routes.FaceEnrollment(image=image_data_url(), consent=True)
        with self.assertRaises(HTTPException) as raised:
            face_routes.enroll_face(data, secure_request(), {"role": "teacher"})
        self.assertEqual(raised.exception.status_code, 403)

    def test_enrollment_returns_not_configured_instead_of_fake_success(self):
        student_id = str(ObjectId())
        user = {"_id": ObjectId(), "role": "student", "student_id": student_id}
        data = face_routes.FaceEnrollment(image=image_data_url(), consent=True)
        database = Mock()
        database.students.find_one.return_value = {"_id": ObjectId(student_id), "is_active": True}

        with patch("app.routers.face_routes.db", database), patch.object(
            face_service,
            "extract_embedding",
            side_effect=face_service.FaceServiceNotConfigured("Model is not installed"),
        ):
            with self.assertRaises(HTTPException) as raised:
                face_routes.enroll_face(data, secure_request(), user)

        self.assertEqual(raised.exception.status_code, 503)
        database.face_templates.replace_one.assert_not_called()

    def test_enrollment_rejects_unavailable_runtime_before_processing(self):
        user = {"_id": ObjectId(), "role": "student", "student_id": str(ObjectId())}
        data = face_routes.FaceEnrollment(image=image_data_url(), consent=True)
        database = Mock()

        with patch("app.routers.face_routes.db", database), patch.object(
            face_service, "is_configured", return_value=False
        ), patch.object(face_service, "extract_embedding") as extract:
            with self.assertRaises(HTTPException) as raised:
                face_routes.enroll_face(data, secure_request(), user)

        self.assertEqual(raised.exception.status_code, 503)
        database.students.find_one.assert_not_called()
        extract.assert_not_called()

    def test_withdrawal_deletes_template_and_keeps_a_consent_audit_event(self):
        student_id = str(ObjectId())
        user = {"_id": ObjectId(), "role": "student", "student_id": student_id}
        database = Mock()
        database.face_templates.find_one.return_value = {
            "_id": ObjectId(),
            "consent": {"version": "v1"},
        }
        database.face_templates.delete_one.return_value.deleted_count = 1

        with patch("app.routers.face_routes.db", database):
            result = face_routes.withdraw_face_enrollment(secure_request(), user)

        event = database.face_consent_audit.insert_one.call_args.args[0]
        self.assertTrue(result["deleted"])
        self.assertEqual(event["action"], "withdrawn")
        self.assertEqual(event["version"], "v1")

    def test_recognition_records_attendance_for_only_a_roster_match(self):
        student_id = str(ObjectId())
        session_id = str(ObjectId())
        teacher_id = str(ObjectId())
        user = {"_id": ObjectId(), "role": "teacher", "teacher_id": teacher_id}
        session = {"course_id": str(ObjectId()), "method": "face", "created_by": str(user["_id"])}
        course = {"teacher_id": teacher_id, "student_ids": [student_id]}
        student = {"_id": ObjectId(student_id), "name": "Student One"}
        database = Mock()
        database.sessions.find_one.return_value = session
        database.courses.find_one.return_value = course
        database.face_templates.find.return_value = [{
            "student_id": student_id,
            "encrypted_embedding": "ciphertext",
        }]
        database.students.find.return_value = [student]
        database.attendance.insert_one.return_value.inserted_id = ObjectId()
        data = face_routes.FaceRecognition(image=image_data_url(), session_id=session_id.upper())
        embedding = np.ones(512, dtype=np.float32)

        with patch("app.routers.face_routes.db", database), patch.object(
            face_service, "extract_embedding", return_value=embedding
        ), patch.object(face_service, "decrypt_embedding", return_value=embedding), patch.object(
            face_service, "find_match", return_value=(student_id, 0.83, False)
        ):
            result = face_routes.recognize_face(data, secure_request(), user)

        self.assertTrue(result["recognized"])
        self.assertEqual(result["student"]["id"], student_id)
        record = database.attendance.insert_one.call_args.args[0]
        self.assertEqual(record["method"], "face")
        self.assertEqual(record["session_id"], session_id)
        self.assertEqual(record["teacher_id"], teacher_id)
        self.assertIn("attendance_date", record)
        self.assertNotIn("similarity", result)

    def test_recognition_handles_duplicate_and_ambiguous_matches_without_fake_success(self):
        student_id = str(ObjectId())
        session_id = str(ObjectId())
        user = {"_id": ObjectId(), "role": "admin"}
        database = Mock()
        database.sessions.find_one.return_value = {
            "course_id": str(ObjectId()), "method": "face",
        }
        database.courses.find_one.return_value = {"student_ids": [student_id]}
        database.face_templates.find.return_value = [{
            "student_id": student_id, "encrypted_embedding": "ciphertext",
        }]
        database.students.find.return_value = [{"_id": ObjectId(student_id), "name": "Student"}]
        database.attendance.insert_one.side_effect = DuplicateKeyError("duplicate")
        data = face_routes.FaceRecognition(image=image_data_url(), session_id=session_id)
        embedding = np.ones(512, dtype=np.float32)

        with patch("app.routers.face_routes.db", database), patch.object(
            face_service, "extract_embedding", return_value=embedding
        ), patch.object(face_service, "decrypt_embedding", return_value=embedding), patch.object(
            face_service, "find_match", return_value=(student_id, 0.83, False)
        ):
            with self.assertRaises(HTTPException) as raised:
                face_routes.recognize_face(data, secure_request(), user)
        self.assertEqual(raised.exception.status_code, 409)

        database.attendance.insert_one.reset_mock()
        with patch("app.routers.face_routes.db", database), patch.object(
            face_service, "extract_embedding", return_value=embedding
        ), patch.object(face_service, "decrypt_embedding", return_value=embedding), patch.object(
            face_service, "find_match", return_value=(None, 0.83, True)
        ):
            result = face_routes.recognize_face(data, secure_request(), user)
        self.assertFalse(result["recognized"])
        self.assertTrue(result["ambiguous"])
        database.attendance.insert_one.assert_not_called()

    def test_registered_student_outside_course_is_rejected_without_recording(self):
        roster_id = str(ObjectId())
        outside_id = str(ObjectId())
        session_id = str(ObjectId())
        user = {"_id": ObjectId(), "role": "admin"}
        database = Mock()
        database.sessions.find_one.return_value = {
            "course_id": str(ObjectId()), "method": "face",
        }
        database.courses.find_one.return_value = {"student_ids": [roster_id]}
        database.face_templates.find.side_effect = [
            [{"student_id": roster_id, "encrypted_embedding": "roster-ciphertext"}],
            [{"student_id": outside_id, "encrypted_embedding": "outside-ciphertext"}],
        ]
        database.students.find.side_effect = [
            [{"_id": ObjectId(roster_id), "name": "Roster student"}],
            [{"_id": ObjectId(outside_id)}],
        ]
        data = face_routes.FaceRecognition(image=image_data_url(), session_id=session_id)
        embedding = np.ones(512, dtype=np.float32)

        with patch("app.routers.face_routes.db", database), patch.object(
            face_service, "extract_embedding", return_value=embedding
        ), patch.object(face_service, "decrypt_embedding", return_value=embedding), patch.object(
            face_service,
            "find_match",
            side_effect=[(None, 0.1, False), (outside_id, 0.9, False)],
        ):
            result = face_routes.recognize_face(data, secure_request(), user)

        self.assertFalse(result["recognized"])
        self.assertEqual(result["message"], "Student is not enrolled in this course.")
        database.attendance.insert_one.assert_not_called()

    def test_unencrypted_transport_and_manual_face_marking_are_rejected(self):
        request = Mock()
        request.url.scheme = "http"
        request.url.hostname = "192.0.2.10"
        request.client.host = "192.0.2.10"
        with self.assertRaises(HTTPException) as raised:
            face_routes._require_secure_transport(request)
        self.assertEqual(raised.exception.status_code, 400)

        session_id = str(ObjectId())
        student_id = str(ObjectId())
        database = Mock()
        database.sessions.find_one.return_value = {
            "course_id": str(ObjectId()),
            "method": "face",
        }
        database.courses.find_one.return_value = {"student_ids": []}
        with patch("app.routers.attendance_routes.db", database):
            with self.assertRaises(HTTPException) as raised:
                attendance_routes.mark_attendance(
                    AttendanceMark(student_id=student_id, method="face"),
                    session_id,
                    {"_id": ObjectId(), "role": "admin"},
                )
        self.assertEqual(raised.exception.status_code, 400)
        database.students.find_one.assert_not_called()

    def test_staff_can_open_face_attendance_session(self):
        course_id = str(ObjectId())
        teacher_id = str(ObjectId())
        user = {"_id": ObjectId(), "role": "teacher", "teacher_id": teacher_id}
        database = Mock()
        database.courses.find_one.return_value = {"teacher_id": teacher_id}
        database.sessions.insert_one.return_value.inserted_id = ObjectId()

        with patch("app.routers.attendance_routes.db", database):
            result = attendance_routes.start_session(
                SessionCreate(course_id=course_id, method="face"),
                user,
            )

        self.assertTrue(result["session_id"])
        self.assertEqual(database.sessions.insert_one.call_args.args[0]["method"], "face")


if __name__ == "__main__":
    unittest.main()
