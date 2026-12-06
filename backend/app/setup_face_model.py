import os
from pathlib import Path

from dotenv import load_dotenv
from insightface.app import FaceAnalysis

# Backend directory
BACKEND_DIR = Path(__file__).resolve().parents[1]

# Load backend environment
ENV_FILE = BACKEND_DIR / ".env"
load_dotenv(ENV_FILE)

# Keep model files inside backend/.insightface
MODEL_ROOT = Path(
    os.getenv("FACE_MODEL_ROOT", str(BACKEND_DIR / ".insightface"))
).resolve()

os.environ["FACE_MODEL_ROOT"] = str(MODEL_ROOT)

print("Initializing InsightFace buffalo_l...")
print(f"Model directory: {MODEL_ROOT}")

analyzer = FaceAnalysis(
    name="buffalo_l",
    root=str(MODEL_ROOT),
    allowed_modules=["detection", "recognition"],
    providers=["CPUExecutionProvider"],
)

analyzer.prepare(ctx_id=-1, det_size=(640, 640))

model_dir = MODEL_ROOT / "models" / "buffalo_l"

required_files = [
    "det_10g.onnx",
    "w600k_r50.onnx",
]

for filename in required_files:
    file_path = model_dir / filename

    if not file_path.is_file():
        raise RuntimeError(f"Missing model file: {file_path}")

print("\nSUCCESS: InsightFace model is ready!")

for filename in required_files:
    print(f"[OK] {filename}")