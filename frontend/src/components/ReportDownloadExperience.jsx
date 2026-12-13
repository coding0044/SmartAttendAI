import { useEffect, useRef, useState } from "react";
import { Check, Download, FileText } from "lucide-react";

const RING_CIRCUMFERENCE = 2 * Math.PI * 68;

function ParachuteDocument({ format }) {
  const isPdf = format === "pdf";
  return <div className="report-parachute" aria-hidden="true">
    <svg className="report-chute" viewBox="0 0 120 62">
      <defs>
        <clipPath id="parachute-canopy">
          <path d="M5 43C11 20 30 6 60 5c30 1 49 15 55 38H5Z" />
        </clipPath>
      </defs>
      <path d="M5 43C11 20 30 6 60 5c30 1 49 15 55 38H5Z" fill="#fff" stroke="#d7dce2" strokeWidth="2" />
      <g clipPath="url(#parachute-canopy)" fill="#e94747">
        <path d="M8 44 20 12l18-6-10 38Z" />
        <path d="m49 44 4-39h15l4 39Z" />
        <path d="m91 44-10-38 18 6 13 32Z" />
      </g>
      <path d="M5 43h110M20 13l40 31M100 13 60 44M53 7l7 37M67 7l-7 37" fill="none" stroke="#fff" strokeWidth="2" />
      <path d="M9 45 42 57m69-12L78 57" fill="none" stroke="#9ba5b1" strokeWidth="1.5" />
    </svg>
    <div className="report-document">
      <span className="report-document-fold" />
      {isPdf
        ? <span className="report-pdf-mark">PDF</span>
        : <FileText size={17} className="report-file-mark" />}
      <i /><i /><i />
    </div>
  </div>;
}

export default function ReportDownloadExperience({ active, prepared, error, format, onDownload, attempt }) {
  const [progress, setProgress] = useState(0);
  const preparedRef = useRef(prepared);
  preparedRef.current = prepared;

  useEffect(() => {
    if (!active || error) {
      setProgress(0);
      return undefined;
    }

    const startedAt = performance.now();
    setProgress(0);
    const timer = window.setInterval(() => {
      const elapsed = performance.now() - startedAt;
      const next = elapsed < 1600
        ? Math.min(81, Math.round((elapsed / 1200) * 81))
        : preparedRef.current
          ? Math.min(100, 81 + Math.round(((elapsed - 1600) / 300) * 19))
          : 81;
      setProgress(next);
    }, 30);
    return () => window.clearInterval(timer);
  }, [active, attempt, error]);

  if (!active && !error) return null;

  const ready = Boolean(prepared) && progress === 100 && !error;
  const phase = error ? "error" : ready ? "ready" : progress >= 51 ? "descent" : "prepare";

  return <section className={`report-download-experience report-${phase}`} aria-live="polite">
    <div className="report-download-scene">
      {!error && <ParachuteDocument format={format} />}
      <div className="report-progress-ring" role="img" aria-label={error ? "Report generation failed" : `Report preparation ${progress}%`}>
        <svg viewBox="0 0 160 160" aria-hidden="true">
          <circle className="report-ring-track" cx="80" cy="80" r="68" />
          {!ready && !error && <circle
            className={`report-ring-progress ${progress >= 51 && progress < 81 ? "report-ring-warm" : ""} ${progress >= 81 ? "report-ring-complete" : ""}`}
            cx="80" cy="80" r="68"
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={RING_CIRCUMFERENCE * (1 - progress / 100)}
          />}
        </svg>
        <span className={`report-ring-center ${ready ? "report-ring-center-ready" : ""} ${error ? "report-ring-center-error" : ""}`}>
          {ready ? <Check size={30} /> : error ? <span className="report-error-mark">!</span> : <i className="report-check-mark" />}
        </span>
        <strong>{error ? "!" : `${progress}%`}</strong>
      </div>
    </div>
    <h2>{error ? "Report could not be prepared" : ready ? "Your report is ready" : "Preparing your report"}</h2>
    <p>{error || (ready ? "Your file is ready to download." : `Creating your ${format.toUpperCase()} attendance report…`)}</p>
    {ready && <button className="report-download-button" type="button" onClick={onDownload}>
      <Download size={17} /> Download
    </button>}
  </section>;
}
