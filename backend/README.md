# SmartAttend AI Backend

## Setup

From PowerShell:

```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

InsightFace builds a native extension on Windows. Install the Visual Studio C++ Build Tools (including the MSVC C++ workload) if pip reports that no compatible wheel is available. Configure `MONGODB_URL`, a random `JWT_SECRET_KEY` with at least 32 characters, and exact frontend origins in `.env`.

Generate a separate encryption key for biometric templates:

```powershell
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

Set that value as `FACE_ENCRYPTION_KEY`. Keep it outside source control and use a managed secret store in production. Losing or rotating this key without re-enrolling/migrating templates makes existing encrypted embeddings unreadable. Do not copy `.env.example` secrets into production.

## Install and configure the recognition model

The backend uses InsightFace `buffalo_l` (SCRFD face detection and ArcFace `w600k_r50` embeddings) with ONNX Runtime's CPU provider. From the activated backend environment, run:

```powershell
python -m app.setup_face_model
```

This downloads and initializes the model pack into `.insightface\models\buffalo_l` by default. To use another protected local path, set `FACE_MODEL_ROOT` in `.env` before running setup and the server. Keep model files out of source control.

**Model licensing:** InsightFace's Python code and pretrained model weights have separate terms. The published `buffalo_l` weights are restricted to non-commercial research use; review the [official license notice](https://github.com/deepinsight/insightface/blob/master/python-package/README.md#license) and obtain suitable rights before deployment. This integration is configured for `buffalo_l`; using different weights requires adapting and validating the model adapter rather than simply changing the model directory. Do not deploy these weights unless their terms permit your use.

Face API calls return HTTP 503 when the encryption key, runtime dependencies, or model files are missing; they do not return placeholder matches. `GET /api/face/status` reports whether local configuration is present.

## Biometric and attendance flow

1. A student signs into their own account, reviews the consent notice, and explicitly opts in before capturing an enrollment image. The API accepts one face, validates JPEG/PNG content, image size, detector confidence, face size, and brightness, then stores only the encrypted 512-value embedding in MongoDB. The original image is not persisted. A separate audit collection records consent grants and withdrawals with the consent version, timestamp, and actor ID.
2. The student can withdraw at any time from the Face Recognition page. This deletes their template. Enrollment records include the consent version, time, and student account ID.
3. An administrator or assigned teacher opens a `Face recognition` attendance session. The teacher scans a student using the authenticated camera UI. The recognition endpoint only compares templates for active students in that session's course; accepted matches create a `face` attendance record. MongoDB's unique `(session_id, student_id)` index prevents duplicates. Manual attendance APIs cannot claim a face match.

The detector score threshold is `0.8`, the cosine similarity threshold defaults to `0.5` and can be changed with `FACE_MATCH_THRESHOLD`, and the minimum separation between the top two candidates is `0.05`. `FACE_CONSENT_VERSION` defaults to `v1`. Similarity is not a probability. These are starting values, not a validated accuracy claim; calibrate them on an appropriately consented, representative set before use. The implementation rejects uncertain/ambiguous matches and never records attendance for them.

This pipeline does **not** include liveness or presentation-attack detection. A still image or replay may be accepted as a face match; face recognition alone is not proof of physical presence. Use a trained, validated liveness mechanism and a documented retention/deletion policy before relying on this for consequential attendance decisions. Provide manual/QR alternatives and secure all traffic with HTTPS outside localhost.

Biometric templates are kept in a dedicated MongoDB collection and encrypted with Fernet authenticated encryption. Access is limited to the student's own enrollment/withdrawal and staff recognition routes; the normal student, course, and attendance APIs do not expose embeddings. Student deactivation also removes the associated template. Restrict MongoDB and encryption-key access, protect backups, and delete templates when no longer needed.

## Create the initial administrator

After MongoDB is reachable and `.env` is configured:

```powershell
python -m app.bootstrap_admin
```

This command prompts for a validated email and a 12-character-minimum password; there is no public admin-registration endpoint.

## Run and API docs

```powershell
uvicorn app.main:app --reload
```

The API is available at `http://127.0.0.1:8000`; Swagger UI is at `http://127.0.0.1:8000/docs`. Authenticate with `POST /api/auth/login` and send the returned token as `Authorization: Bearer <token>`. `POST /api/auth/logout` revokes all access tokens for that account.

The browser camera requires HTTPS or localhost, and the backend rejects biometric image requests over non-local HTTP. When TLS terminates at a reverse proxy, configure Uvicorn to trust forwarded headers only from that proxy so the application receives the verified HTTPS scheme. Student enrollment uses `POST /api/face/enroll` with `{ "image": "data:image/jpeg;base64,...", "consent": true }`; withdrawal uses `DELETE /api/face/enroll`. Staff recognition uses `POST /api/face/recognize` with the camera image and an open `face` session ID.

## Tests

```powershell
python -m unittest discover -s tests -v
```

The focused face tests exercise image validation, encrypted-template handling, matching thresholds, role/session restrictions, and duplicate attendance. Running the application also requires a reachable MongoDB instance and the configured recognition model.
