import base64
import binascii
import importlib
import importlib.util
import io
import logging
import os
from pathlib import Path
from threading import Lock
from typing import TypedDict

import numpy as np
from PIL import Image, ImageStat, UnidentifiedImageError

MODEL_PACK = "buffalo_l"
MAX_IMAGE_BYTES = 4 * 1024 * 1024
MAX_IMAGE_PIXELS = 4_000_000
MIN_FACE_PIXELS = 80
MATCH_THRESHOLD = 0.5
AMBIGUITY_MARGIN = 0.05
DETECTION_THRESHOLD = 0.8
REQUIRED_MODEL_FILES = ("det_10g.onnx", "w600k_r50.onnx")
_analyzer = None
_analyzer_lock = Lock()
logger = logging.getLogger(__name__)


class FaceServiceNotConfigured(RuntimeError):
    pass


class InvalidFaceImage(ValueError):
    pass


class FaceQualityError(ValueError):
    pass


class FaceDataIntegrityError(RuntimeError):
    pass


class SkimageStubStatus(TypedDict):
    path: str | None
    available: bool


def model_root() -> Path:
    configured = os.getenv("FACE_MODEL_ROOT")
    if not configured:
        return Path(__file__).resolve().parents[2] / ".insightface"
    root = Path(configured)
    return root if root.is_absolute() else Path(__file__).resolve().parents[2] / root


def _configured_match_threshold() -> float:
    value = float(os.getenv("FACE_MATCH_THRESHOLD", str(MATCH_THRESHOLD)))
    if not 0.0 < value < 1.0:
        raise RuntimeError("FACE_MATCH_THRESHOLD must be between 0 and 1")
    return value


def match_threshold() -> float:
    return _configured_match_threshold()


def _ambiguity_margin() -> float:
    value = float(os.getenv("FACE_AMBIGUITY_MARGIN", str(AMBIGUITY_MARGIN)))
    if not 0.0 <= value < 1.0:
        raise RuntimeError("FACE_AMBIGUITY_MARGIN must be at least 0 and less than 1")
    return value


def is_configured() -> bool:
    return runtime_diagnostics()["ready"]


def _model_file_status(model_dir: Path) -> dict[str, bool]:
    status = {}
    for name in REQUIRED_MODEL_FILES:
        path = model_dir / name
        try:
            status[name] = path.is_file() and path.stat().st_size > 0
        except OSError:
            status[name] = False
    return status


def _skimage_stub_status() -> SkimageStubStatus:
    try:
        spec = importlib.util.find_spec("skimage")
    except (ImportError, ValueError):
        logger.exception("Could not locate the scikit-image package")
        return {"path": None, "available": False}

    if spec is None or spec.origin is None:
        return {"path": None, "available": False}

    stub_path = Path(spec.origin).with_suffix(".pyi")
    try:
        available = stub_path.is_file() and stub_path.stat().st_size > 0
    except OSError:
        available = False
    return {"path": str(stub_path), "available": available}


def runtime_diagnostics() -> dict:
    model_dir = model_root() / "models" / MODEL_PACK
    model_files = _model_file_status(model_dir)
    imports = {}
    for module in (
        "skimage",
        "skimage.transform",
        "insightface",
        "insightface.app",
        "onnxruntime",
        "cv2",
    ):
        try:
            importlib.import_module(module)
            imports[module] = True
        except Exception:
            logger.exception("Could not import face runtime dependency %s", module)
            imports[module] = False

    scikit_image_stub = _skimage_stub_status()
    dependencies = {
        "insightface": imports["insightface"] and imports["insightface.app"],
        "scikit_image": (
            imports["skimage"]
            and imports["skimage.transform"]
            and scikit_image_stub["available"]
        ),
        "onnxruntime": imports["onnxruntime"],
        "opencv": imports["cv2"],
    }

    cpu_provider = False
    try:
        onnxruntime = importlib.import_module("onnxruntime")
        cpu_provider = "CPUExecutionProvider" in onnxruntime.get_available_providers()
    except Exception:
        logger.exception("Could not verify the ONNX Runtime CPU provider")
        dependencies["onnxruntime"] = False

    encryption_key_valid = False
    try:
        from cryptography.fernet import Fernet

        key = os.getenv("FACE_ENCRYPTION_KEY")
        if not key:
            raise FaceServiceNotConfigured("FACE_ENCRYPTION_KEY is missing")
        Fernet(key.encode("ascii"))
        _configured_match_threshold()
        _ambiguity_margin()
        encryption_key_valid = True
    except (ImportError, UnicodeEncodeError, ValueError, RuntimeError):
        encryption_key_valid = False

    prerequisites_ready = (
        all(dependencies.values())
        and cpu_provider
        and all(model_files.values())
        and scikit_image_stub["available"]
        and encryption_key_valid
    )
    if prerequisites_ready:
        try:
            _get_analyzer()
        except FaceServiceNotConfigured as exc:
            logger.warning("Face runtime is not ready: %s", exc)

    model_initialized = _analyzer is not None
    ready = prerequisites_ready and model_initialized
    return {
        "model": MODEL_PACK,
        "model_dir": str(model_dir),
        "dependencies": dependencies,
        "imports": imports,
        "scikit_image_stub": scikit_image_stub,
        "cpu_provider": cpu_provider,
        "model_files": model_files,
        "encryption_key_valid": encryption_key_valid,
        "model_initialized": model_initialized,
        "ready": ready,
    }


def _fernet():
    key = os.getenv("FACE_ENCRYPTION_KEY")
    if not key:
        raise FaceServiceNotConfigured(
            "Face encryption is not configured. Set FACE_ENCRYPTION_KEY before using face endpoints."
        )
    try:
        from cryptography.fernet import Fernet
    except ImportError as exc:
        raise FaceServiceNotConfigured(
            "The cryptography package is missing. Install backend requirements before using face endpoints."
        ) from exc
    try:
        return Fernet(key.encode("ascii"))
    except (UnicodeEncodeError, ValueError) as exc:
        raise FaceServiceNotConfigured(
            "FACE_ENCRYPTION_KEY is invalid; generate a Fernet key and configure it in the backend environment."
        ) from exc


def encrypt_embedding(embedding: np.ndarray) -> str:
    plaintext = np.asarray(embedding, dtype=np.float32).tobytes()
    return _fernet().encrypt(plaintext).decode("ascii")


def decrypt_embedding(token: str) -> np.ndarray:
    fernet = _fernet()
    from cryptography.fernet import InvalidToken

    try:
        plaintext = fernet.decrypt(token.encode("ascii"))
    except (InvalidToken, UnicodeEncodeError, ValueError) as exc:
        raise FaceDataIntegrityError("Stored biometric template could not be decrypted") from exc
    embedding = np.frombuffer(plaintext, dtype=np.float32)
    if embedding.shape != (512,) or not np.isfinite(embedding).all():
        raise FaceDataIntegrityError("Stored biometric template is invalid")
    return embedding


def decode_camera_image(data_url: str) -> np.ndarray:
    if not isinstance(data_url, str) or len(data_url) > (MAX_IMAGE_BYTES * 4 // 3) + 128:
        raise InvalidFaceImage("Image is missing or exceeds the 4 MB limit")

    try:
        header, encoded = data_url.split(",", 1)
    except ValueError as exc:
        raise InvalidFaceImage("Provide a JPEG or PNG camera image as a base64 data URL") from exc
    if header not in {"data:image/jpeg;base64", "data:image/png;base64"}:
        raise InvalidFaceImage("Only JPEG and PNG camera images are accepted")
    try:
        image_bytes = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise InvalidFaceImage("Image data is not valid base64") from exc
    if not image_bytes or len(image_bytes) > MAX_IMAGE_BYTES:
        raise InvalidFaceImage("Image is empty or exceeds the 4 MB limit")

    try:
        with Image.open(io.BytesIO(image_bytes)) as source:
            if source.format not in {"JPEG", "PNG"}:
                raise InvalidFaceImage("Only JPEG and PNG camera images are accepted")
            width, height = source.size
            if width < 160 or height < 160 or width * height > MAX_IMAGE_PIXELS:
                raise InvalidFaceImage("Image dimensions must be at least 160x160 and no more than 4 megapixels")
            source.verify()
        with Image.open(io.BytesIO(image_bytes)) as source:
            rgb_image = source.convert("RGB")
            brightness = sum(ImageStat.Stat(rgb_image).mean) / 3
            if brightness < 15:
                raise FaceQualityError("Image is too dark; move to a brighter location and try again")
            rgb = np.asarray(rgb_image)
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise InvalidFaceImage("Image contents are not a valid JPEG or PNG") from exc
    return np.ascontiguousarray(rgb[:, :, ::-1])


def _get_analyzer():
    global _analyzer
    if _analyzer is not None:
        return _analyzer

    with _analyzer_lock:
        if _analyzer is not None:
            return _analyzer

        model_dir = model_root() / "models" / MODEL_PACK
        model_files = _model_file_status(model_dir)
        missing_models = [
            name for name, available in model_files.items() if not available
        ]
        if missing_models:
            logger.error("Missing buffalo_l model assets: %s", ", ".join(missing_models))
            raise FaceServiceNotConfigured(
                "InsightFace buffalo_l detector or recognition model is unavailable. "
                f"Missing or empty model files: {', '.join(missing_models)}."
            )
        try:
            onnxruntime = importlib.import_module("onnxruntime")
            providers = onnxruntime.get_available_providers()
        except Exception as exc:
            logger.exception("ONNX Runtime could not be loaded")
            raise FaceServiceNotConfigured(
                "ONNX Runtime is unavailable. Install the backend face runtime."
            ) from exc
        if "CPUExecutionProvider" not in providers:
            raise FaceServiceNotConfigured(
                "ONNX Runtime does not provide CPUExecutionProvider."
            )
        try:
            from insightface.app import FaceAnalysis
        except Exception as exc:
            logger.exception("InsightFace runtime dependencies could not be imported")
            raise FaceServiceNotConfigured(
                "InsightFace dependencies could not be imported. Verify scikit-image, "
                "lazy-loader, ONNX Runtime, and OpenCV are installed completely."
            ) from exc

        try:
            analyzer = FaceAnalysis(
                name=MODEL_PACK,
                root=str(model_root()),
                allowed_modules=["detection", "recognition"],
                providers=["CPUExecutionProvider"],
            )
            analyzer.prepare(ctx_id=-1, det_size=(640, 640))
        except Exception as exc:
            logger.exception("Could not initialize the buffalo_l face analyzer")
            raise FaceServiceNotConfigured(
                "InsightFace could not initialize buffalo_l. Verify model files and "
                "the ONNX Runtime CPU provider."
            ) from exc
        _analyzer = analyzer
    return _analyzer


def extract_embedding(data_url: str) -> np.ndarray:
    image = decode_camera_image(data_url)
    faces = _get_analyzer().get(image)
    if not faces:
        raise FaceQualityError("No face detected; center your face in the camera and try again")
    if len(faces) != 1:
        raise FaceQualityError("Exactly one face must be visible in the camera image")

    face = faces[0]
    score = float(face.det_score)
    if not np.isfinite(score) or score < DETECTION_THRESHOLD:
        raise FaceQualityError("Face detection confidence is too low; improve lighting and face the camera")
    box = np.asarray(face.bbox, dtype=np.float32)
    if box.shape != (4,) or min(float(box[2] - box[0]), float(box[3] - box[1])) < MIN_FACE_PIXELS:
        raise FaceQualityError("Move closer to the camera so your face is at least 80 pixels wide and tall")

    embedding = np.asarray(face.normed_embedding, dtype=np.float32)
    if embedding.shape != (512,) or not np.isfinite(embedding).all():
        raise FaceDataIntegrityError("Recognition model returned an invalid embedding")
    magnitude = float(np.linalg.norm(embedding))
    if magnitude <= 0:
        raise FaceDataIntegrityError("Recognition model returned an empty embedding")
    return embedding / magnitude


def find_match(query_embedding: np.ndarray, enrolled_embeddings: list[tuple[str, np.ndarray]]):
    if not enrolled_embeddings:
        return None, None, False
    query = np.asarray(query_embedding, dtype=np.float32)
    if query.shape != (512,) or not np.isfinite(query).all():
        raise FaceDataIntegrityError("Recognition query embedding is invalid")

    scores = []
    for student_id, stored_embedding in enrolled_embeddings:
        stored = np.asarray(stored_embedding, dtype=np.float32)
        if stored.shape != (512,) or not np.isfinite(stored).all():
            raise FaceDataIntegrityError("Stored biometric template is invalid")
        similarity = float(np.dot(query, stored) / (np.linalg.norm(query) * np.linalg.norm(stored)))
        if not np.isfinite(similarity):
            raise FaceDataIntegrityError("Recognition similarity is invalid")
        scores.append((student_id, similarity))
    scores.sort(key=lambda result: result[1], reverse=True)

    best_id, best_similarity = scores[0]
    threshold = _configured_match_threshold()
    if best_similarity < threshold:
        return None, best_similarity, False
    ambiguous = len(scores) > 1 and best_similarity - scores[1][1] < _ambiguity_margin()
    if ambiguous:
        return None, best_similarity, True
    return best_id, best_similarity, False
