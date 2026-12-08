import importlib
from pathlib import Path

from app.services.face_service import _get_analyzer, model_root
from scripts.download_face_model import download_model


def main() -> None:
    expected_root = Path(__file__).resolve().parent / ".insightface"
    if model_root().resolve() != expected_root.resolve():
        raise RuntimeError(
            "Vercel packages model files from backend/.insightface. "
            "Unset FACE_MODEL_ROOT or set it to .insightface."
        )

    download_model()
    importlib.import_module("skimage.transform")
    _get_analyzer()
    print("Verified buffalo_l detector and recognition models with CPUExecutionProvider.")


if __name__ == "__main__":
    main()
