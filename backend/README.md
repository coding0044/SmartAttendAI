# SmartAttend AI Backend

## Setup

From PowerShell:

```powershell
cd backend
python -m venv venv
.\venv\Scripts\python.exe -m pip install --upgrade pip
.\venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
```

InsightFace builds a native extension on Windows. Install the Visual Studio C++ Build Tools (including the MSVC C++ workload) if pip reports that no compatible wheel is available. Configure `MONGODB_URL`, a random `JWT_SECRET_KEY` with at least 32 characters, `ATTENDANCE_TIMEZONE` as an IANA timezone (for example `Asia/Karachi`), and exact frontend origins in `.env`.

Generate a separate encryption key for biometric templates:

```powershell
.\venv\Scripts\python.exe -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

Set that value as `FACE_ENCRYPTION_KEY`. Keep it outside source control and use a managed secret store in production. Losing or rotating this key without re-enrolling/migrating templates makes existing encrypted embeddings unreadable. `.env.example` contains placeholders only; do not put real credentials in tracked files.

## Install and configure the recognition model

The backend uses InsightFace `buffalo_l` (SCRFD face detection and ArcFace `w600k_r50` embeddings) with ONNX Runtime's CPU provider. Only the detector (`det_10g.onnx`) and recognition (`w600k_r50.onnx`) models are needed by the enabled modules. From the activated backend environment, run:

```powershell
.\venv\Scripts\python.exe scripts\download_face_model.py
.\venv\Scripts\python.exe -m app.setup_face_model
```

The first command downloads and verifies the model archive, then extracts the required files into `.insightface\models\buffalo_l` by default. The second command initializes the model and confirms it loads. To use another protected local path, set `FACE_MODEL_ROOT` in `.env` before running either command or the server. Keep model files out of source control.

**Model licensing:** InsightFace's Python code and pretrained model weights have separate terms. The published `buffalo_l` weights are restricted to non-commercial research use; review the [official license notice](https://github.com/deepinsight/insightface/blob/master/python-package/README.md#license) and obtain suitable rights before deployment. This integration is configured for `buffalo_l`; using different weights requires adapting and validating the model adapter rather than simply changing the model directory. Do not deploy these weights unless their terms permit your use.

Face API calls return HTTP 503 when the encryption key, runtime dependencies, or model files are missing; they do not return placeholder matches. `GET /api/face/status` reports whether local configuration is present. Database selection/connection errors are returned as HTTP 503 rather than an unhandled 500; the MongoDB URI, Atlas network access rules, DNS, and deployment secrets still need to be valid.

## Biometric and attendance flow

1. A student signs into their own account, reviews the consent notice, and explicitly opts in before capturing an enrollment image. The API accepts one face, validates JPEG/PNG content, image size, detector confidence, face size, and brightness, then stores only the encrypted 512-value embedding in MongoDB. The original image is not persisted. A separate audit collection records consent grants and withdrawals with the consent version, timestamp, and actor ID.
2. The student can withdraw at any time from the Face Recognition page. This deletes their template. Enrollment records include the consent version, time, and student account ID.
3. An administrator or assigned teacher selects a course and opens a `Face recognition` attendance session. The teacher scans a student using the authenticated camera UI. The recognition endpoint matches enrolled students in that course, rejects known students outside its roster, and records accepted matches in the shared attendance collection.
4. QR, face, and manual attendance all save the university-local `attendance_date`. MongoDB enforces one record per `(course_id, student_id, attendance_date)`, even across sessions and attendance methods. Startup backfills dates for legacy records; if multiple old records already exist for one course/student/day, it preserves them and indexes the earliest record as the canonical duplicate guard.

The detector score threshold is `0.8`, the cosine similarity threshold defaults to `0.5` and can be changed with `FACE_MATCH_THRESHOLD`, and the minimum separation between the top two candidates is `0.05`. `FACE_CONSENT_VERSION` defaults to `v1`. Similarity is not a probability. These are starting values, not a validated accuracy claim; calibrate them on an appropriately consented, representative set before use. The implementation rejects uncertain/ambiguous matches and never records attendance for them.

This pipeline does **not** include liveness or presentation-attack detection. A still image or replay may be accepted as a face match; face recognition alone is not proof of physical presence. Use a trained, validated liveness mechanism and a documented retention/deletion policy before relying on this for consequential attendance decisions. Provide manual/QR alternatives and secure all traffic with HTTPS outside localhost.

Biometric templates are kept in a dedicated MongoDB collection and encrypted with Fernet authenticated encryption. Access is limited to the student's own enrollment/withdrawal and staff recognition routes; the normal student, course, and attendance APIs do not expose embeddings. Student deactivation also removes the associated template. Restrict MongoDB and encryption-key access, protect backups, and delete templates when no longer needed.

## Create the initial administrator

After MongoDB is reachable and `.env` is configured:

```powershell
.\venv\Scripts\python.exe -m app.bootstrap_admin
```

This command prompts for a validated email and a 12-character-minimum password; there is no public admin-registration endpoint.

## Run and API docs

```powershell
.\venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

The API is available at `http://127.0.0.1:8000`; Swagger UI is at `http://127.0.0.1:8000/docs`. Authenticate with `POST /api/auth/login` and send the returned token as `Authorization: Bearer <token>`. `POST /api/auth/logout` revokes all access tokens for that account.

The browser camera requires HTTPS or localhost, and the backend rejects biometric image requests over non-local HTTP. When TLS terminates at a reverse proxy, configure Uvicorn to trust forwarded headers only from that proxy so the application receives the verified HTTPS scheme. If the browser reports that no camera was found, connect or enable a camera and check both browser site permissions and the operating system's camera privacy settings. Student enrollment uses `POST /api/face/enroll` with `{ "image": "data:image/jpeg;base64,...", "consent": true }`; uploaded/captured images are processed in memory and not retained. Withdrawal uses `DELETE /api/face/enroll`. Staff recognition uses `POST /api/face/recognize` with the camera image and an open `face` session ID.

## Required environment variables

- `MONGODB_URL`: MongoDB connection string (or legacy `MONGO_URI`).
- `APP_ENV`: `development` locally; set to `production` on the deployed backend.
- `DATABASE_NAME`: existing database name.
- `JWT_SECRET_KEY`: random secret, at least 32 characters.
- `JWT_ALGORITHM`: `HS256`, `HS384`, or `HS512`.
- `ACCESS_TOKEN_EXPIRE_MINUTES`: positive integer.
- `CORS_ORIGINS`: comma-separated, explicit frontend origins.
- `ATTENDANCE_TIMEZONE`: IANA zone used to determine attendance days.
- `FACE_ENCRYPTION_KEY`: Fernet key; generate with the command above. Never expose it to Vite.
- `FACE_MODEL_ROOT`: local model directory, default `.insightface` under `backend`.
- `FACE_MATCH_THRESHOLD`, `FACE_AMBIGUITY_MARGIN`, `FACE_CONSENT_VERSION`: optional recognition settings.

The backend reads `.env` relative to the process working directory. Start it from `backend`. The tracked `.env.example` contains placeholders only: set the MongoDB URI, JWT secret, and Fernet key before starting the application. Do not copy real values into tracked files. The face runtime and required model files must be installed in the hosting environment; the API explicitly reports when they are unavailable.

## Deployment

### Vercel frontend

Create a Vercel project with the repository's `frontend` directory as its Root Directory, build command `npm run build`, and output directory `dist`. Set `VITE_API_BASE_URL` to the FastAPI backend's public HTTPS URL. Add the exact frontend deployment origin to backend `CORS_ORIGINS`. Never put MongoDB, JWT, or face-encryption secrets in `VITE_*` variables.

### FastAPI and InsightFace backend on Vercel

Create or keep a separate Vercel project with `backend` as its Root Directory. The Python 3.12 entrypoint is `app/main.py`; `requirements.txt` pins scikit-image 0.25.2, compatible with NumPy 1.26.4 (scikit-image requires NumPy >=1.24 at runtime). The checked-in `vercel.json` enables Fluid Compute, provisions the required model at build time, explicitly includes its two ONNX files and pre-staged scikit-image stubs in the function bundle, and allows up to 300 seconds for cold initialization and inference.

Vercel's Python dependency packager strips `.pyi` files from generated `_vendor` packages. The Vercel build command runs after dependencies are installed and before function packaging, so `vercel_build.py` copies the authentic scikit-image stubs from the installed distribution into `_vendor/skimage`, including the `init.pyi` filename required when the bundled package is exposed as `init.py`. The `includeFiles` glob then picks up those staged files; no generated vendor path is assumed to exist before the build step. The production face health diagnostic independently imports `skimage`, `skimage.transform`, `insightface`, and `insightface.app`, reports the actual companion stub path, and checks both model files under `FACE_MODEL_ROOT/models/buffalo_l`.

The deployment build downloads the official `buffalo_l` archive once, verifies its SHA-256, extracts only `det_10g.onnx` and `w600k_r50.onnx`, and initializes the detector and recognizer with `CPUExecutionProvider`. The build fails if a required upstream stub, dependency import, CPU provider, model file, or model initialization is broken. The model weights are not committed and are never downloaded during API requests. `FACE_MODEL_ROOT` must be unset or `.insightface` for this Vercel project.

Set these Vercel environment variables for Production and Preview as appropriate: `MONGODB_URL`, `DATABASE_NAME`, `APP_ENV=production`, `JWT_SECRET_KEY`, `CORS_ORIGINS`, and the existing `FACE_ENCRYPTION_KEY`. Keep the existing encryption key unchanged; do not put any of these secrets in the repository or frontend environment. Configure Atlas network access for the Vercel project's egress, and keep HTTPS enabled.

Vercel documents a 500 MB uncompressed standard Python function limit and a 5 GB Large Functions beta limit. The configured `VERCEL_SUPPORT_LARGE_FUNCTIONS=1` opts in, but Large Functions also require Fluid Compute with Active CPU enabled and are unavailable with BYOC; eligibility and the actual bundle size must be confirmed in the Vercel build output. If Vercel reports a bundle-size failure, enable `VERCEL_ANALYZE_BUILD_OUTPUT=1` temporarily and inspect the largest files. Fluid Compute defaults to 2 GB memory (maximum 2 GB on Hobby and 4 GB on Pro/Enterprise); memory is configured in the Vercel dashboard. The face API accepts images up to 4 MB, while the browser camera/upload code caps its JSON data URL below Vercel's standard 4.5 MB request limit.

Cold starts initialize the ONNX sessions once per function instance and cache them in that process; Vercel's temporary filesystem is not used for runtime model downloads or persistent data. Actual build bundle size, account eligibility, memory, and cold-start timing can only be confirmed by deploying on the existing Vercel project. If the required workload exceeds Vercel's applicable limits, keep the current deployment and review alternatives only with explicit approval.

The repository also retains the optional Render Blueprint at `render.yaml` and Dockerfile at `backend/Dockerfile`; they are not required for the existing Vercel backend.

`GET /health` is a liveness check only. `GET /health/face` checks MongoDB, actual InsightFace/scikit-image/ONNX Runtime/OpenCV imports, CPU provider availability, key validity, required model files, and successful `FaceAnalysis.prepare`; it returns HTTP 503 when face recognition is not ready. The first readiness check initializes and caches the model in that process; subsequent checks reuse it.

Back up MongoDB before first startup: the existing application lifespan backfills legacy attendance dates and creates indexes. The `buffalo_l` pretrained weights have separate restrictive licensing; obtain rights suitable for the intended institutional production use or substitute a separately licensed model with a validated adapter.

## Tests

```powershell
.\venv\Scripts\python.exe -m unittest discover -s tests -v
```

The focused face tests exercise image validation, encrypted-template handling, matching thresholds, role/session restrictions, and duplicate attendance. Running the application also requires a reachable MongoDB instance and the configured recognition model.
