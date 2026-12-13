import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Check, CheckCircle2, FileImage, LoaderCircle, RotateCcw, ScanFace, ShieldCheck, Trash2, Upload, XCircle } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { attendanceApi, coursesApi, errorMessage, faceApi } from "../services/api";
import { Button, EmptyState, Notice, OperationFeedback, PageTitle, useNotifications } from "../components/ui";
import useRequestProgress from "../hooks/useRequestProgress";

const sessionStorageKey = (userId) => `smartattend_active_session_${userId}`;
const MAX_IMAGE_DATA_URL_LENGTH = 4_000_000;

function imageToDataUrl(image) {
  const width = image.videoWidth || image.naturalWidth || image.width;
  const height = image.videoHeight || image.naturalHeight || image.height;
  const scale = Math.min(1, 1280 / width, 1280 / height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser could not prepare the image.");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  for (const quality of [0.9, 0.8, 0.7, 0.6]) {
    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    if (dataUrl.length <= MAX_IMAGE_DATA_URL_LENGTH) return dataUrl;
  }
  throw new Error("The image could not be compressed enough. Choose a smaller picture.");
}

export default function FacePage() {
  const { user } = useAuth();
  return user.role === "student" ? <StudentFace /> : <StaffFace user={user} />;
}

function StudentFace() {
  const notify = useNotifications();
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

  const enroll = async (image, onUploadProgress) => {
    setBusy(true); setError(""); setMessage("");
    const uploadNotification = notify.info("Uploading profile picture", "Your image is being securely processed for face enrollment.", { duration: 60000 });
    try {
      const response = await faceApi.enroll({ image, consent }, (event) => {
        if (event.total) onUploadProgress?.(Math.round((event.loaded / event.total) * 100));
      });
      setMessage(`${response.data.message}. Consent version ${response.data.consent_version} was recorded.`);
      setMessageType("success");
      setConsent(false);
      const completion = {
        type: "success",
        title: "Profile picture processed successfully",
        message: "Your consented face enrollment was confirmed by the attendance service.",
      };
      if (uploadNotification) notify.update(uploadNotification, completion);
      else notify.success(completion);
      await refreshStatus();
      return true;
    } catch (requestError) {
      const detail = errorMessage(requestError);
      setError(detail);
      if (uploadNotification) notify.update(uploadNotification, { type: "error", title: "Face enrollment failed", message: detail });
      else notify.error("Face enrollment failed", detail);
      return false;
    } finally { setBusy(false); }
  };

  const withdraw = async () => {
    if (!window.confirm("Withdraw biometric consent and delete your stored face template?")) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await faceApi.withdraw();
      setMessage(response.data.deleted ? response.data.message : "No face template was stored.");
      setMessageType("success");
      notify.success("Biometric enrollment withdrawn", response.data.message || "Your stored face template was removed.");
      await refreshStatus();
    } catch (requestError) {
      const detail = errorMessage(requestError);
      setError(detail);
      notify.error("Could not withdraw face enrollment", detail);
    } finally { setBusy(false); }
  };

  return <div className="stack-lg">
    <PageTitle eyebrow="BIOMETRIC ATTENDANCE" title="Face recognition" description="Enrollment is optional and requires your explicit consent. You can withdraw it at any time." />
    {error && <Notice>{error}</Notice>}
    {message && <Notice type={messageType}>{message}</Notice>}
    {status && !status.configured && <Notice>Recognition is not ready on the configured API. Deploy the FastAPI backend with the buffalo_l model and FACE_ENCRYPTION_KEY, set Vercel's VITE_API_BASE_URL to that backend's HTTPS URL, and check its /health/face endpoint. Enrollment stays disabled until readiness passes.</Notice>}
    <div className="qr-student-grid">
      <section className="panel scanner-panel">
        <div className="panel-heading"><div><h2>Your enrollment</h2><p>{status?.enrolled ? "A consented face template is stored for your account." : "No face template is currently stored for your account."}</p></div><ShieldCheck size={20} className="muted-icon" /></div>
        <div className="info-note">The camera preview stays in your browser. When you capture or upload an image, it is sent over HTTPS to the authenticated backend for face processing. The original image is not saved; only an encrypted face embedding is stored.</div>
        {status && !status.enrolled && <Notice>Please upload your profile picture to enable Face Recognition Attendance.</Notice>}
        <label className="consent-check">
          <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
          <span>I have read biometric notice {status?.consent_version || "v1"} and freely consent to storing my encrypted face template for attendance. I understand this is optional and I can withdraw consent later.</span>
        </label>
        <CameraCapture
          actionLabel={status?.enrolled ? "Capture and update face" : "Capture and enroll"}
          onCapture={enroll}
          disabled={!consent || busy || !status?.configured}
          busy={busy}
          allowUpload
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
          <li>Uploaded profile pictures are processed for enrollment and are not retained by the backend.</li>
        </ul>
        <Link className="button button-secondary" to="../attendance">View attendance</Link>
      </section>
    </div>
  </div>;
}

function StaffFace({ user }) {
  const notify = useNotifications();
  const [status, setStatus] = useState(null);
  const [courses, setCourses] = useState([]);
  const [courseId, setCourseId] = useState("");
  const [session, setSession] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  useEffect(() => {
    let active = true;
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(sessionStorageKey(user.id)) || "null"); }
    catch { sessionStorage.removeItem(sessionStorageKey(user.id)); }
    if (saved?.method === "face") {
      setSession(saved);
      setCourseId(saved.course_id);
    }
    Promise.all([faceApi.status(), coursesApi.list()])
      .then(([statusResponse, coursesResponse]) => {
        if (!active) return;
        const availableCourses = coursesResponse.data.courses || [];
        setStatus(statusResponse.data);
        setCourses(availableCourses);
        setCourseId((current) => current || availableCourses[0]?._id || "");
      })
      .catch((requestError) => {
        if (active) setError(errorMessage(requestError));
      });
    return () => { active = false; };
  }, [user.id]);

  const recognize = async (image) => {
    if (!session) return;
    setBusy(true); setError(""); setResult(null);
    try {
      const response = await faceApi.recognize({ image, session_id: session.id });
      const result = { ...response.data, accepted: response.data.recognized };
      setResult(result);
      if (result.accepted) {
        notify({
          key: result.attendance_id,
          type: "success",
          title: "Attendance Marked Successfully!",
          message: result.message || "The attendance API confirmed the face recognition record.",
        });
      } else {
        notify.warning("Face was not recognized", result.message || "No attendance record was created.");
      }
    } catch (requestError) {
      const detail = errorMessage(requestError);
      setResult({ accepted: false, message: detail });
      notify.error("Face recognition failed", detail);
    } finally { setBusy(false); }
  };

  const startSession = async () => {
    if (!courseId) return;
    setBusy(true); setError(""); setResult(null);
    try {
      const response = await attendanceApi.startSession({
        course_id: courseId,
        title: "Face recognition attendance",
        method: "face",
      });
      const course = courses.find((entry) => entry._id === courseId);
      const nextSession = {
        id: response.data.session_id,
        course_id: courseId,
        course_name: course?.title || "",
        course_code: course?.course_code || "",
        method: "face",
      };
      setSession(nextSession);
      sessionStorage.setItem(sessionStorageKey(user.id), JSON.stringify(nextSession));
      notify.success("Attendance session started", course?.title || "Face recognition is ready for attendance.");
    } catch (requestError) {
      const detail = errorMessage(requestError);
      setError(detail);
      notify.error("Could not start attendance session", detail);
    } finally { setBusy(false); }
  };

  const closeSession = async () => {
    if (!session) return;
    setBusy(true); setError("");
    try {
      await attendanceApi.closeSession(session.id);
      setSession(null);
      sessionStorage.removeItem(sessionStorageKey(user.id));
      notify.success("Attendance session stopped");
    } catch (requestError) {
      const detail = errorMessage(requestError);
      setError(detail);
      notify.error("Could not stop attendance session", detail);
    } finally { setBusy(false); }
  };

  const selectedCourse = courses.find((course) => course._id === (session?.course_id || courseId));

  return <div className="stack-lg">
    <PageTitle eyebrow="BIOMETRIC ATTENDANCE" title="Face recognition" description="Select a course and recognize enrolled students into its attendance session." />
    {error && <Notice>{error}</Notice>}
    {result && <div className={`face-result ${result.accepted ? "face-result-success" : "face-result-error"}`} role="status" aria-live="polite">
      {result.accepted ? <CheckCircle2 size={22} /> : <XCircle size={22} />}
      <span>
        <strong>{result.accepted ? "Face Verified Successfully!" : result.message?.toLowerCase().includes("not registered") ? "Face Not Registered" : "Face recognition failed"}</strong>
        <small>{result.accepted ? "Attendance Marked Successfully!" : result.message}{result.student ? ` · ${result.student.name}` : ""}</small>
        {!result.accepted && result.message?.toLowerCase().includes("not registered") && <>
          <small>Your face is not registered in the system. Please contact the administrator to complete face registration.</small>
          <Link className="face-result-action" to="../attendance">Return to attendance</Link>
        </>}
      </span>
    </div>}
    {status && !status.configured && <Notice>Recognition is not ready on the configured API. Deploy the FastAPI backend with the buffalo_l model and FACE_ENCRYPTION_KEY, set Vercel's VITE_API_BASE_URL to that backend's HTTPS URL, and check its /health/face endpoint. Scanning stays disabled until readiness passes.</Notice>}
    {session ? <section className="panel scanner-panel">
      <div className="panel-heading"><div><h2>{session.course_code ? `${session.course_code} · ` : ""}{session.course_name || "Course attendance"}</h2><p>{selectedCourse?.department || "Course"}{selectedCourse?.semester ? ` · Semester ${selectedCourse.semester}` : ""}. Session {session.id}. Only active students enrolled in this course can be marked present.</p></div><ScanFace size={20} className="muted-icon" /></div>
      <div className="info-note">Use the instructor's camera with the student present. The captured frame is temporarily transmitted over HTTPS and processed without being retained. A still image or replay can be spoofed; this service does not provide liveness detection.</div>
      <CameraCapture actionLabel="Capture and recognize" onCapture={recognize} disabled={busy || !status?.configured} busy={busy} />
      <div className="camera-actions">
        <Button variant="secondary" disabled={busy} onClick={closeSession}>Close attendance session</Button>
        <Link className="button button-secondary" to="../attendance">Manage attendance</Link>
      </div>
    </section> : courses.length ? <section className="panel scanner-panel">
      <div className="panel-heading"><div><h2>Start course attendance</h2><p>Teachers see assigned courses; administrators see all active courses.</p></div><ScanFace size={20} className="muted-icon" /></div>
      <label className="field"><span>Course</span><select value={courseId} onChange={(event) => setCourseId(event.target.value)} disabled={busy}>
        {courses.map((course) => <option key={course._id} value={course._id}>{course.course_code} · {course.title}</option>)}
      </select></label>
      {selectedCourse && <div className="session-meta">
        <span>{selectedCourse.department}</span><span>Semester {selectedCourse.semester}</span>
        {selectedCourse.class_id && <span>Class {selectedCourse.class_id}</span>}
        {selectedCourse.section_id && <span>Section {selectedCourse.section_id}</span>}
      </div>}
      <Button disabled={!courseId || busy || !status?.configured} onClick={startSession}>{busy ? "Starting…" : "Start attendance"}</Button>
    </section> : <section className="panel">
      <EmptyState title="No courses available">No active course is assigned to this teacher or available to this administrator.</EmptyState>
    </section>}
  </div>;
}

function CameraCapture({ actionLabel, onCapture, disabled, busy, allowUpload = false }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const startingRef = useRef(false);
  const fileInputRef = useRef(null);
  const previewUrlRef = useRef(null);
  const preparedImageRef = useRef("");
  const [active, setActive] = useState(false);
  const [starting, setStarting] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [uploadState, setUploadState] = useState("idle");
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const requestProgress = useRequestProgress();

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
  }, []);

  const replacePreview = (url, objectUrl = false) => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = objectUrl ? url : null;
    setPreviewUrl(url);
  };

  const startCamera = async () => {
    if (startingRef.current || streamRef.current) return;
    startingRef.current = true;
    setStarting(true);
    setCameraError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("Camera access requires HTTPS or localhost and a compatible browser.");
      startingRef.current = false;
      setStarting(false);
      return;
    }
    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "user" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
      } catch (error) {
        if (!["NotFoundError", "OverconstrainedError"].includes(error.name)) throw error;
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      }
      if (!videoRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      setActive(true);
    } catch (error) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
      const cameraMessages = {
        NotAllowedError: "Camera permission was denied. Allow camera access in your browser and operating-system settings.",
        NotFoundError: "No camera was found. Connect or enable a camera, then try again.",
        DevicesNotFoundError: "No camera was found. Connect or enable a camera, then try again.",
        NotReadableError: "The camera could not be opened. Check that it is connected and not being used by another app.",
        OverconstrainedError: "No available camera supports the requested settings. Check the camera connection and try again.",
        SecurityError: "Camera access is blocked by browser security settings. Use HTTPS or localhost and allow camera access.",
      };
      setCameraError(cameraMessages[error.name] || error.message || "Unable to start the camera.");
    } finally {
      startingRef.current = false;
      setStarting(false);
    }
  };

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setActive(false);
  };

  const failUpload = (message) => {
    setUploadState("error");
    setUploadProgress(0);
    setUploadError(message);
  };

  const processImageFile = (file) => {
    if (!file) return;
    setSelectedFile({ name: file.name, size: file.size, type: file.type });
    replacePreview("");
    setCameraError("");
    setUploadError("");
    setUploadProgress(0);
    preparedImageRef.current = "";
    if (!["image/jpeg", "image/png"].includes(file.type)) {
      failUpload("Choose a JPEG or PNG image.");
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      failUpload("The image must be no larger than 4 MB.");
      return;
    }
    replacePreview(URL.createObjectURL(file), true);
    setUploadState("selected");
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        const image = new Image();
        image.onload = () => {
          try {
            const preparedImage = imageToDataUrl(image);
            preparedImageRef.current = preparedImage;
            sendForProcessing(preparedImage);
          } catch (error) {
            failUpload(error.message || "The selected image could not be prepared.");
          }
        };
        image.onerror = () => failUpload("The selected image could not be decoded.");
        image.src = reader.result;
      } else {
        failUpload("The selected image could not be read.");
      }
    };
    reader.onerror = () => failUpload("The selected image could not be read.");
    reader.readAsDataURL(file);
  };

  const uploadPicture = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    processImageFile(file);
  };

  const sendForProcessing = async (image) => {
    if (allowUpload) {
      setUploadState("uploading");
      setUploadProgress(0);
      setUploadError("");
    } else {
      requestProgress.reset();
      requestProgress.begin();
    }
    try {
      const result = await onCapture(image, (progress) => {
        setUploadProgress(Math.max(0, Math.min(100, Math.round(progress))));
      });
      if (allowUpload && result === false) {
        failUpload("Enrollment failed. Review the message above, then retry.");
        return;
      }
      if (allowUpload) {
        setUploadProgress(100);
        setUploadState("success");
      }
    } catch (error) {
      if (allowUpload) failUpload(error.message || "The recognition request could not be completed.");
      else setCameraError(error.message || "The recognition request could not be completed.");
    } finally {
      if (!allowUpload) requestProgress.finish();
    }
  };

  const capture = async () => {
    const video = videoRef.current;
    if (!video?.videoWidth || !video.videoHeight) {
      setCameraError("The camera is not providing an image yet. Try again in a moment.");
      return;
    }
    try {
      setCameraError("");
      const image = imageToDataUrl(video);
      if (allowUpload) {
        setSelectedFile({ name: "Camera capture.jpg", size: Math.round(image.length * 0.75), type: "image/jpeg" });
        replacePreview(image);
        preparedImageRef.current = image;
        setUploadState("selected");
        setUploadError("");
      }
      await sendForProcessing(image);
    } catch (error) {
      if (allowUpload) failUpload(error.message || "This browser could not prepare a camera image.");
      else setCameraError(error.message || "This browser could not prepare a camera image.");
    }
  };

  const openFilePicker = () => {
    if (!disabled && !busy) fileInputRef.current?.click();
  };
  const retryUpload = () => {
    if (preparedImageRef.current && !disabled && !busy) sendForProcessing(preparedImageRef.current);
    else openFilePicker();
  };
  const handleDrop = (event) => {
    event.preventDefault();
    setDragOver(false);
    if (!disabled && !busy) processImageFile(event.dataTransfer.files?.[0]);
  };
  const uploadStatus = uploadState === "success"
    ? "Enrollment complete"
    : uploadState === "error"
      ? "Could not enroll image"
      : uploadState === "selected"
        ? "Preparing image…"
        : uploadProgress >= 100
          ? "Processing enrollment…"
          : `Uploading${uploadProgress ? ` · ${uploadProgress}%` : "…"}`;

  return <>
    {cameraError && !(allowUpload && uploadState === "error") && <Notice>{cameraError}</Notice>}
    {allowUpload && <>
      <input
        ref={fileInputRef}
        className="basketball-file-input"
        type="file"
        accept="image/jpeg,image/png"
        capture="user"
        onChange={uploadPicture}
        disabled={disabled || busy}
        aria-label="Choose or take a JPEG or PNG image for face enrollment"
      />
      <div
        className={`basketball-dropzone ${dragOver ? "is-dragging" : ""} ${disabled || busy ? "is-disabled" : ""}`}
        role="button"
        tabIndex={disabled || busy ? -1 : 0}
        aria-disabled={disabled || busy}
        aria-label="Upload Profile Picture. Drag and drop, or take a photo."
        onClick={openFilePicker}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openFilePicker();
          }
        }}
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled && !busy) setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
      >
        <span className="basketball-upload-icon"><Upload size={23} /></span>
        <strong>Upload Profile Picture</strong>
        <span className="basketball-drop-subtitle">Drag and drop, or take a photo.</span>
        <small>Click to choose or use your device camera · JPEG or PNG · up to 4 MB</small>
      </div>
      <div className={`basketball-scene basketball-${uploadState}`} aria-label="Basketball upload animation">
        <svg className="basketball-hoop-back" viewBox="0 0 180 130" aria-hidden="true">
          <path d="M60 7h60v39H60z" fill="#fff" stroke="#aab1b9" strokeWidth="3" />
          <path d="M90 46v8M72 59l7 42 11-42 11 42 7-42" fill="none" stroke="#aeb4bb" strokeWidth="2" />
          <path d="M72 59l18 42 18-42M72 59l36 0M79 101h22" fill="none" stroke="#aeb4bb" strokeWidth="1.5" />
        </svg>
        {["one", "two", "three", "four", "five", "six"].map((particle) => (
          <i className={`basketball-particle particle-${particle}`} key={particle} />
        ))}
        {previewUrl && uploadState !== "idle" && <div className="basketball-flight-file" aria-hidden="true">
          <img src={previewUrl} alt="" />
        </div>}
        <div className="basketball-hoop-rim" aria-hidden="true" />
        {uploadState === "success" && <span className="basketball-score" aria-hidden="true">+1</span>}
      </div>
      {selectedFile && <div className={`basketball-file-card state-${uploadState}`} role="status" aria-live="polite">
        <span className="basketball-file-thumb">
          {previewUrl ? <img src={previewUrl} alt="" /> : <FileImage size={20} />}
        </span>
        <span className="basketball-file-info">
          <strong title={selectedFile.name}>{selectedFile.name}</strong>
          <small>{uploadStatus}{uploadState === "success" ? " · Encrypted face template saved; original image not retained." : ""}</small>
          <span className="basketball-progress-track"><i style={{ width: `${uploadState === "success" ? 100 : uploadProgress}%` }} /></span>
          {uploadState === "error" && <small className="basketball-file-error">{uploadError}</small>}
        </span>
        {uploadState === "success" && <span className="basketball-success-check"><Check size={17} /></span>}
        {uploadState === "uploading" && <span className="basketball-upload-percent">{uploadProgress}%</span>}
        {uploadState === "error" && <button className="basketball-retry" type="button" onClick={retryUpload} disabled={disabled || busy}><RotateCcw size={14} /> Retry</button>}
      </div>}
    </>}
    {(!allowUpload || active) && <div className={`video-frame face-video-frame ${active ? "face-scanner-active" : ""} ${busy ? "face-scanner-processing" : ""}`}>
      {!active && <div className="camera-idle"><Camera size={30} /><span>Camera preview</span><small>Camera permission is requested only when you start the camera.</small></div>}
      <video ref={videoRef} className={`scanner-video ${active ? "" : "video-hidden"}`} muted playsInline />
      {active && <><div className="face-detection-frame"><i /><i /><i /><i /></div><div className="face-scanline" /><div className="face-camera-status"><i />{busy ? "SENDING FRAME FOR RECOGNITION" : "CAMERA READY · CAPTURE TO RECOGNIZE"}</div></>}
    </div>}
    <div className={`camera-actions ${allowUpload ? "basketball-camera-actions" : ""}`}>
      {!active ? <Button onClick={startCamera} disabled={starting || busy || disabled}><Camera size={16} /> {starting ? "Starting camera…" : allowUpload ? "Take a photo with camera" : "Start camera"}</Button> : <>
        <Button onClick={capture} disabled={disabled || busy}>{busy ? "Processing…" : actionLabel}</Button>
        <Button variant="secondary" onClick={stopCamera}><CameraOff size={16} /> Stop camera</Button>
      </>}
    </div>
    {!allowUpload && busy && <OperationFeedback
      progress={requestProgress.progress}
      title="Scanning Face…"
      detail="The image is being processed by the existing recognition service…"
    />}
  </>;
}
