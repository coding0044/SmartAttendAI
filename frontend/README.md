# SmartAttend AI frontend

## Requirements

- Node.js 20 or newer and npm
- The existing FastAPI backend and MongoDB configuration

## Configure and run

From PowerShell:

```powershell
cd frontend
npm install
Copy-Item .env.example .env
npm run dev
```

The Vite development server uses `http://localhost:3000`, matching the backend's default CORS origin. Set `VITE_API_BASE_URL` in `frontend/.env` to the FastAPI origin if it differs:

```env
VITE_API_BASE_URL=http://127.0.0.1:8000
```

Do not place backend secrets, database URLs, or JWT signing keys in frontend environment variables. `VITE_*` values are public in the browser bundle.

For Vercel, configure `VITE_API_BASE_URL` as a project environment variable with the deployed FastAPI HTTPS origin (the Render service URL in production). The localhost fallback is used only by Vite development builds; production API requests show a configuration error if this variable is missing.

## Initial administrator

The frontend does not create administrator accounts. Configure the backend environment, start MongoDB, and run the existing one-time bootstrap from the `backend` directory:

```powershell
python -m app.bootstrap_admin
```

The backend prompts for the initial administrator's email and password; it does not use a default credential. Then sign in at `http://localhost:3000/login`.

## Account creation and access

- An administrator creates teacher accounts from **Teachers → Add teacher**. The initial password is entered by the admin and must be shared with the teacher through a secure channel.
- An administrator can create a student account from **Students → Add student**. This uses the backend's existing student registration endpoint so the student profile and sign-in are linked.
- Students can also use **Create a student account** on the login screen, using the enrollment details the backend requires.
- Teacher and student accounts sign in with their university email and assigned password. The backend determines the user's role and the frontend routes to the matching dashboard.

## Implemented API limitations

- Face enrollment and attendance use the existing authenticated FastAPI routes. A student can upload a JPEG/PNG profile image or capture a camera frame; the backend processes it and stores only an encrypted face embedding. The original image is not retained.
- The backend has no session-list endpoint or student course catalog endpoint. The active attendance session is retained in the current browser session; students see their enrolled courses only.
- The student API returns attendance records but not total eligible sessions, so a student attendance percentage cannot be calculated accurately and is not estimated.
- Attendance analytics are generated from backend records and course summaries; empty backend data is shown as empty rather than replaced with sample statistics.
