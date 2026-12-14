import { Check, LogOut } from "lucide-react";

const particles = Array.from({ length: 8 }, (_, index) => index + 1);

export default function AuthTransition({ type, name, stage }) {
  const isSuccess = type === "success";
  const isComplete = type === "logout" && stage === "complete";
  const Icon = isSuccess || isComplete ? Check : LogOut;
  const title = isSuccess
    ? "Welcome Back!"
    : isComplete
      ? "Successfully Logged Out"
      : "Signing You Out...";
  const message = isSuccess
    ? `Welcome, ${name}. Your workspace is ready.`
    : isComplete
      ? "Your session has been securely cleared."
      : "Closing your SmartAttend workspace securely.";

  return (
    <div className={`auth-transition auth-transition-${type} ${isComplete ? "is-complete" : ""}`} role="status" aria-live="polite" aria-atomic="true">
      <div className="auth-transition-atmosphere" aria-hidden="true">
        <span className="auth-transition-orbit" />
        <span className="auth-transition-particles">
          {particles.map((particle) => <i key={particle} className={`auth-transition-particle particle-${particle}`} />)}
        </span>
      </div>
      <section className={`auth-transition-card ${isComplete ? "is-complete" : ""}`}>
        <span className="auth-transition-icon"><Icon size={28} strokeWidth={2.2} /></span>
        <h2>{title}</h2>
        <p>{message}</p>
        <span className="auth-transition-caption">SMARTATTEND AI <i /> SECURE CAMPUS ACCESS</span>
      </section>
    </div>
  );
}
