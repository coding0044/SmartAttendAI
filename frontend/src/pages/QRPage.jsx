import { useEffect, useRef, useState } from "react";
import { BrowserQRCodeReader } from "@zxing/browser";
import { Camera, CameraOff, CheckCircle2, Copy, QrCode, RefreshCw, ScanLine } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { attendanceApi, coursesApi, errorMessage, qrApi } from "../services/api";
import { Button, EmptyState, Field, Loading, Notice, PageTitle } from "../components/ui";

const sessionStorageKey = (userId) => `smartattend_active_session_${userId}`;

export default function QRPage() {
  const { user } = useAuth();
  return user.role === "student" ? <QRStudent /> : <QRStaff user={user} />;
}

function QRStaff({ user }) {
  const [session, setSession] = useState(null);
  const [qr, setQr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    try { setSession(JSON.parse(sessionStorage.getItem(sessionStorageKey(user.id)) || "null")); }
    catch { sessionStorage.removeItem(sessionStorageKey(user.id)); }
  }, [user.id]);

  const generate = async () => {
    if (!session) return;
    setBusy(true); setError(""); setMessage(""); setQr(null);
    try {
      const response = await qrApi.generate(session.id);
      setQr(response.data);
      setMessage(`QR code generated; it expires in ${response.data.expires_in_minutes} minutes.`);
    } catch (requestError) { setError(errorMessage(requestError)); }
    finally { setBusy(false); }
  };
  const copyToken = async () => {
    try {
      await navigator.clipboard.writeText(qr.token);
      setMessage("QR token copied.");
    } catch {
      setError("Clipboard access was denied by your browser.");
    }
  };

  return <div className="stack-lg">
    <PageTitle eyebrow="QR ATTENDANCE" title="Session QR code" description="Generate a short-lived code for students to record attendance in an open QR session." />
    {error && <Notice>{error}</Notice>}{message && <Notice type="success">{message}</Notice>}
    {session ? <section className="qr-workspace">
      <div className="panel qr-session-card"><div className="qr-icon"><QrCode size={24} /></div><div className="eyebrow">OPEN {session.method?.toUpperCase()} SESSION</div><h2>{session.course_name || "Course attendance"}</h2><p>Students enrolled in this course can scan the code using their student account.</p><div className="qr-session-id">Session ID <code>{session.id}</code></div>{session.method === "qr" ? <Button onClick={generate} disabled={busy}><RefreshCw size={16} className={busy ? "spin" : ""} />{busy ? "Generating…" : qr ? "Generate a new code" : "Generate QR code"}</Button> : <div className="info-note">This session uses manual attendance. Close it and open a new session with the QR method to generate a code.</div>}</div>
      <div className="panel qr-display-card">{qr ? <><img className="qr-image" src={qr.qr_code} alt="Attendance session QR code" /><strong>Scan to mark attendance</strong><span>Valid for {qr.expires_in_minutes} minutes</span><Button variant="secondary" onClick={copyToken}><Copy size={15} /> Copy token</Button></> : <EmptyState title="QR code not generated">A new secure code is created when you press the button.</EmptyState>}</div>
    </section> : <section className="panel"><EmptyState title="No QR session is open">Open a course attendance session with the QR method from the Attendance page first.</EmptyState><p className="center-note">The backend does not expose a session-list endpoint, so only a session opened in this browser session can be used here.</p></section>}
  </div>;
}

function QRStudent() {
  const videoRef = useRef(null);
  const controlsRef = useRef(null);
  const [token, setToken] = useState("");
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);

  const stopCamera = () => {
    controlsRef.current?.stop();
    controlsRef.current = null;
    setScanning(false);
  };
  useEffect(() => () => controlsRef.current?.stop(), []);

  const startCamera = async () => {
    setError(""); setMessage("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Camera access requires HTTPS or localhost and a browser that supports media devices.");
      return;
    }
    try {
      const reader = new BrowserQRCodeReader();
      const controls = await reader.decodeFromVideoDevice(undefined, videoRef.current, (result) => {
        if (result) {
          setToken(result.getText());
          setMessage("QR code detected. Confirm below to record attendance.");
          controls.stop();
          controlsRef.current = null;
          setScanning(false);
        }
      });
      controlsRef.current = controls;
      setScanning(true);
    } catch (cameraError) {
      setError(cameraError.name === "NotAllowedError" ? "Camera permission was denied. Allow camera access or paste the QR token." : cameraError.message || "Unable to start the camera.");
      setScanning(false);
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true); setError(""); setMessage(""); setSuccess(false);
    try {
      const response = await qrApi.scan(token.trim());
      setMessage(response.data.message || "Attendance recorded successfully.");
      setSuccess(true);
      setToken("");
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally { setBusy(false); }
  };

  return <div className="stack-lg">
    <PageTitle eyebrow="QR ATTENDANCE" title="Scan class QR code" description="Scan the code displayed by your instructor or paste its token to record your attendance." />
    {error && <Notice>{error}</Notice>}{message && <Notice type="success">{message}</Notice>}
    <div className="qr-student-grid">
      <section className="panel scanner-panel">
        <div className="panel-heading"><div><h2>Camera scanner</h2><p>Your camera is only used to read the QR code.</p></div><ScanLine size={20} className="muted-icon" /></div>
        <div className="video-frame">{!scanning && <div className="camera-idle"><Camera size={30} /><span>Camera preview</span><small>Permission is requested only when you start scanning.</small></div>}<video ref={videoRef} className={`scanner-video ${scanning ? "" : "video-hidden"}`} muted playsInline /></div>
        <div className="camera-actions">{!scanning ? <Button onClick={startCamera}><Camera size={16} /> Start camera</Button> : <Button variant="secondary" onClick={stopCamera}><CameraOff size={16} /> Stop camera</Button>}</div>
        <div className="info-note">Camera scanning is provided by your browser. The decoded token is sent to the existing authenticated QR scan endpoint only after you confirm.</div>
      </section>
      <section className="panel scan-token-panel">
        <div className="panel-heading"><div><h2>Confirm attendance</h2><p>Token validation and duplicate handling happen on the backend.</p></div></div>
        <form onSubmit={submit} className="stack-md">
          <Field label="QR token"><textarea required minLength="10" maxLength="2048" rows="7" value={token} onChange={(event) => setToken(event.target.value)} placeholder="Scan a QR code or paste the token here" /></Field>
          <Button type="submit" disabled={busy || !token.trim()}>{busy ? "Submitting…" : "Submit attendance"}<span>→</span></Button>
        </form>
        {success && <div className="scan-success"><CheckCircle2 size={19} /><span>Attendance recorded by the backend.</span></div>}
      </section>
    </div>
  </div>;
}
