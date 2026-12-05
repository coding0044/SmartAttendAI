import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff, ScanFace, ShieldCheck, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { errorMessage, faceApi } from "../services/api";
import { Button, EmptyState, Notice, PageTitle } from "../components/ui";

const sessionStorageKey = (userId) => `smartattend_active_session_${userId}`;

export default function FacePage() {
  const { user } = useAuth();
  return user.role === "student" ? <StudentFace /> : <StaffFace user={user} />;
}

function StudentFace() {
  const [status, setStatus] = useState(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState("success");

  const refreshStatus = async () => {
    try {
      const response = await faceApi.status();
      setStatus(response.data);
      setError("");
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  };
  useEffect(() => { refreshStatus(); }, []);

  const enroll = async (image) => {
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await faceApi.enroll({ image, consent });
      setMessage(`${response.data.message}. Consent version ${response.data.consent_version} was recorded.`);
      setMessageType("success");
      setConsent(false);
      await refreshStatus();
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally { setBusy(false); }
  };

  const withdraw = async () => {
    if (!window.confirm("Withdraw biometric consent and delete your stored face template?")) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await faceApi.withdraw();
      setMessage(response.data.deleted ? response.data.message : "No face template was stored.");
      setMessageType("success");
      await refreshStatus();
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally { setBusy(false); }
  };

  return <div className="stack-lg">
    <PageTitle eyebrow="BIOMETRIC ATTENDANCE" title="Face recognition" description="Enrollment is optional and requires your explicit consent. You can withdraw it at any time." />
    {error && <Notice>{error}</Notice>}
    {message && <Notice type={messageType}>{message}</Notice>}
    {status && !status.configured && <Notice>Recognition is not ready on this backend. Install the documented InsightFace model and configure the encryption key before enrolling.</Notice>}
    <div className="qr-student-grid">
      <section className="panel scanner-panel">
        <div className="panel-heading"><div><h2>Your enrollment</h2><p>{status?.enrolled ? "A consented face template is stored for your account." : "No face template is currently stored for your account."}</p></div><ShieldCheck size={20} className="muted-icon" /></div>
        <div className="info-note">Your camera image is sent to the authenticated backend only when you capture. The backend validates it, stores an encrypted embedding, and does not keep the original image.</div>
        <label className="consent-check">
          <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
          <span>I have read biometric notice {status?.consent_version || "v1"} and freely consent to storing my encrypted face template for attendance. I understand this is optional and I can withdraw consent later.</span>
        </label>
        <CameraCapture
          actionLabel="Capture and enroll"
          onCapture={enroll}
          disabled={!consent || busy || !status?.configured}
          busy={busy}
        />
        {status?.enrolled && <Button variant="secondary" disabled={busy} onClick={withdraw}><Trash2 size={16} /> Withdraw consent and delete template</Button>}
      </section>
      <section className="panel">
        <div className="panel-heading"><div><h2>Privacy and alternatives</h2><p>Face attendance is optional.</p></div><ScanFace size={20} className="muted-icon" /></div>
        <ul className="face-privacy-list">
          <li>Only your student account can enroll or withdraw your face.</li>
          <li>Encrypted embeddings are stored separately from your profile and are not exposed by student or attendance APIs.</li>
          <li>The camera image is processed for recognition and is not retained.</li>
          <li>Face matching does not prove liveness or physical presence. Use QR or instructor-marked attendance if you prefer.</li>
        </ul>
        <Link className="button button-secondary" to="../attendance">View attendance</Link>
      </section>
    </div>
  </div>;
}

function StaffFace({ user }) {
  const [status, setStatus] = useState(null);
  const [session, setSession] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  useEffect(() => {
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(sessionStorageKey(user.id)) || "null"); }
    catch { sessionStorage.removeItem(sessionStorageKey(user.id)); }
    setSession(saved?.method === "face" ? saved : null);
    faceApi.status()
      .then((response) => setStatus(response.data))
      .catch((requestError) => setError(errorMessage(requestError)));
  }, [user.id]);

  const recognize = async (image) => {
    if (!session) return;
    setBusy(true); setError(""); setResult(null);
    try {
      const response = await faceApi.recognize({ image, session_id: session.id });
      setResult({ ...response.data, accepted: response.data.recognized });
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally { setBusy(false); }
  };

  return <div className="stack-lg">
    <PageTitle eyebrow="BIOMETRIC ATTENDANCE" title="Face recognition" description="Scan an enrolled student's face into an open face-attendance session." />
    {error && <Notice>{error}</Notice>}
    {result && <Notice type={result.accepted ? "success" : "error"}>
      {result.message}{result.student ? ` · ${result.student.name}` : ""}
      {result.similarity !== undefined && result.similarity !== null ? ` · Similarity ${result.similarity} (threshold ${result.threshold})` : ""}
    </Notice>}
    {status && !status.configured && <Notice>Recognition is not ready. Install the documented InsightFace model and configure the encryption key before scanning.</Notice>}
    {session ? <section className="panel scanner-panel">
      <div className="panel-heading"><div><h2>{session.course_name || "Course attendance"}</h2><p>Session {session.id}. Only students enrolled in this course are considered.</p></div><ScanFace size={20} className="muted-icon" /></div>
      <div className="info-note">Use the instructor's camera with the student present. A still image or replay can be spoofed; this service does not provide liveness detection.</div>
      <CameraCapture actionLabel="Capture and recognize" onCapture={recognize} disabled={busy || !status?.configured} busy={busy} />
      <Link className="button button-secondary" to="../attendance">Manage attendance session</Link>
    </section> : <section className="panel">
      <EmptyState title="No face session is open">Open an attendance session using the Face recognition method first.</EmptyState>
      <Link className="button button-secondary" to="../attendance">Open attendance</Link>
    </section>}
  </div>;
}

function CameraCapture({ actionLabel, onCapture, disabled, busy }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [active, setActive] = useState(false);
  const [cameraError, setCameraError] = useState("");

  useEffect(() => () => streamRef.current?.getTracks().forEach((track) => track.stop()), []);

  const startCamera = async () => {
    setCameraError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("Camera access requires HTTPS or localhost and a compatible browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      streamRef.current = stream;
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      setActive(true);
    } catch (error) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setCameraError(error.name === "NotAllowedError"
        ? "Camera permission was denied. Allow camera access in your browser settings."
        : error.message || "Unable to start the camera.");
    }
  };

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setActive(false);
  };

  const capture = async () => {
    const video = videoRef.current;
    if (!video?.videoWidth || !video.videoHeight) {
      setCameraError("The camera is not providing an image yet. Try again in a moment.");
      return;
    }
    const scale = Math.min(1, 1280 / video.videoWidth, 1280 / video.videoHeight);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const context = canvas.getContext("2d");
    if (!context) {
      setCameraError("This browser could not prepare a camera image.");
      return;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    setCameraError("");
    await onCapture(canvas.toDataURL("image/jpeg", 0.9));
  };

  return <>
    {cameraError && <Notice>{cameraError}</Notice>}
    <div className="video-frame">
      {!active && <div className="camera-idle"><Camera size={30} /><span>Camera preview</span><small>Camera permission is requested only when you start the camera.</small></div>}
      <video ref={videoRef} className={`scanner-video ${active ? "" : "video-hidden"}`} muted playsInline />
    </div>
    <div className="camera-actions">
      {!active ? <Button onClick={startCamera}><Camera size={16} /> Start camera</Button> : <>
        <Button onClick={capture} disabled={disabled || busy}>{busy ? "Processing…" : actionLabel}</Button>
        <Button variant="secondary" onClick={stopCamera}><CameraOff size={16} /> Stop camera</Button>
      </>}
    </div>
  </>;
}
