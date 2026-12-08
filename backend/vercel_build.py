import importlib
import importlib.util
from pathlib import Path
import shutil

from app.services.face_service import _get_analyzer, model_root
from scripts.download_face_model import download_model


def stage_skimage_runtime_stubs(vendor_root: Path) -> tuple[Path, ...]:
    spec = importlib.util.find_spec("skimage")
    if spec is None or spec.origin is None:
        raise RuntimeError("The installed scikit-image package could not be located.")

    source_package = Path(spec.origin).parent
    source_stubs = sorted(source_package.rglob("*.pyi"))
    package_init_stub = source_package / "__init__.pyi"
    if not package_init_stub.is_file() or package_init_stub not in source_stubs:
        raise RuntimeError(
            f"The installed scikit-image package is missing {package_init_stub.name}."
        )

    target_package = vendor_root / "skimage"
    staged: list[Path] = []
    for source_stub in source_stubs:
        destination = target_package / source_stub.relative_to(source_package)
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source_stub, destination)
        staged.append(destination)

        if source_stub.name == "__init__.pyi":
            runtime_alias = destination.with_name("init.pyi")
            shutil.copyfile(source_stub, runtime_alias)
            staged.append(runtime_alias)

    expected_runtime_stub = target_package / "init.pyi"
    if not expected_runtime_stub.is_file() or expected_runtime_stub.stat().st_size == 0:
        raise RuntimeError(
            f"Failed to stage the scikit-image runtime stub at {expected_runtime_stub}."
        )
    return tuple(staged)


def main() -> None:
    expected_root = Path(__file__).resolve().parent / ".insightface"
    if model_root().resolve() != expected_root.resolve():
        raise RuntimeError(
            "Vercel packages model files from backend/.insightface. "
            "Unset FACE_MODEL_ROOT or set it to .insightface."
        )

    staged_stubs = stage_skimage_runtime_stubs(Path(__file__).resolve().parent / "_vendor")
    download_model()
    for module_name in (
        "skimage",
        "skimage.transform",
        "insightface",
        "insightface.app",
    ):
        importlib.import_module(module_name)
    _get_analyzer()
    print(
        "Verified scikit-image and InsightFace imports, staged "
        f"{len(staged_stubs)} runtime stubs (including "
        f"{Path(__file__).resolve().parent / '_vendor' / 'skimage' / 'init.pyi'}), "
        "and initialized buffalo_l with CPUExecutionProvider."
    )


if __name__ == "__main__":
    main()
