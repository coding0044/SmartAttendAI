import hashlib
import os
import tempfile
import urllib.request
import zipfile
from pathlib import Path

from dotenv import load_dotenv

# Backend directory: backend/
BACKEND_DIR = Path(__file__).resolve().parents[1]

load_dotenv(BACKEND_DIR / ".env")

CONFIGURED_ROOT = os.getenv("FACE_MODEL_ROOT")
MODEL_ROOT = Path(CONFIGURED_ROOT) if CONFIGURED_ROOT else BACKEND_DIR / ".insightface"
if not MODEL_ROOT.is_absolute():
    MODEL_ROOT = BACKEND_DIR / MODEL_ROOT
MODEL_DIR = MODEL_ROOT / "models" / "buffalo_l"

# Works on Windows and Linux.
ZIP_PATH = Path(tempfile.gettempdir()) / "buffalo_l.zip"

MODEL_URL = (
    "https://github.com/deepinsight/insightface/"
    "releases/download/model-zoo/buffalo_l.zip"
)

EXPECTED_SHA256 = (
    "80ffe37d8a5940d59a7384c201a2a38d4741f2f3c51eef46ebb28218a7b0ca2f"
)

REQUIRED_FILES = (
    "det_10g.onnx",
    "w600k_r50.onnx",
)


def download_model():
    if all(
        (MODEL_DIR / name).is_file() and (MODEL_DIR / name).stat().st_size > 0
        for name in REQUIRED_FILES
    ):
        print("The buffalo_l detection and recognition models already exist.")
        return

    print("Downloading official InsightFace buffalo_l model...")

    request = urllib.request.Request(
        MODEL_URL,
        headers={"User-Agent": "SmartAttend-AI"}
    )

    with urllib.request.urlopen(request, timeout=600) as response:
        with open(ZIP_PATH, "wb") as output:
            while True:
                chunk = response.read(1024 * 1024)
                if not chunk:
                    break
                output.write(chunk)

    print("Verifying model archive...")

    digest = hashlib.sha256()

    with open(ZIP_PATH, "rb") as source:
        for chunk in iter(
            lambda: source.read(1024 * 1024), b""
        ):
            digest.update(chunk)

    if digest.hexdigest() != EXPECTED_SHA256:
        raise RuntimeError(
            "Model archive SHA256 verification failed."
        )

    MODEL_DIR.mkdir(parents=True, exist_ok=True)

    print("Extracting the detection and recognition models...")

    with zipfile.ZipFile(ZIP_PATH, "r") as archive:
        for filename in REQUIRED_FILES:

            matches = [
                item for item in archive.namelist()
                if item.replace("\\", "/").endswith(
                    "/" + filename
                )
                or item.replace("\\", "/") == filename
            ]

            if not matches:
                raise RuntimeError(
                    f"{filename} was not found in buffalo_l.zip"
                )

            destination = MODEL_DIR / filename

            with archive.open(matches[0]) as source:
                with open(destination, "wb") as output:
                    while True:
                        chunk = source.read(1024 * 1024)
                        if not chunk:
                            break
                        output.write(chunk)

            print(f"[OK] {filename}")

    ZIP_PATH.unlink(missing_ok=True)

    print("SUCCESS: buffalo_l face detection and recognition models are ready.")


if __name__ == "__main__":
    download_model()