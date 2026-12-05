from dotenv import load_dotenv

load_dotenv()

from app.services.face_service import MODEL_PACK, model_root


def main():
    from insightface.app import FaceAnalysis

    root = model_root()
    analyzer = FaceAnalysis(
        name=MODEL_PACK,
        root=str(root),
        allowed_modules=["detection", "recognition"],
        providers=["CPUExecutionProvider"],
    )
    analyzer.prepare(ctx_id=-1, det_size=(640, 640))
    print(f"Installed and initialized InsightFace {MODEL_PACK} models in {root / 'models' / MODEL_PACK}")


if __name__ == "__main__":
    main()
