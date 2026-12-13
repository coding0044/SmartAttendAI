import { useRef, useState } from "react";

export default function InteractiveLamp({ isOn, onToggle }) {
  const [pull, setPull] = useState(0);
  const [dragging, setDragging] = useState(false);
  const pointerStart = useRef(0);

  const handlePointerDown = (event) => {
    event.preventDefault();
    pointerStart.current = event.clientY;
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event) => {
    if (!dragging) return;
    const amount = Math.max(0, Math.min(42, event.clientY - pointerStart.current));
    setPull(amount);
  };

  const handlePointerUp = (event) => {
    if (!dragging) return;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setPull(0);
    onToggle();
  };

  const handlePointerCancel = (event) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDragging(false);
    setPull(0);
  };

  const handleKeyDown = (event) => {
    if (!event.repeat && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      onToggle();
    }
  };

  return (
    <svg className={`lamp-illustration ${isOn ? "is-lit" : ""}`} viewBox="0 0 640 680" role="group" aria-label={`Standing lamp is ${isOn ? "on" : "off"}`}>
      <defs>
        <linearGradient id="lamp-beam" x1="0" y1="0" x2="1" y2="0.4">
          <stop offset="0" stopColor="#92b9ff" stopOpacity=".34" />
          <stop offset=".48" stopColor="#75a4f5" stopOpacity=".13" />
          <stop offset="1" stopColor="#5f91eb" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="lamp-bulb">
          <stop offset="0" stopColor="#f4f8ff" />
          <stop offset=".3" stopColor="#aac9ff" />
          <stop offset="1" stopColor="#7aa7f4" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="lamp-shade" x1="0" y1="0" x2="1" y2="0">
          <stop stopColor="#193457" />
          <stop offset=".48" stopColor="#315b91" />
          <stop offset="1" stopColor="#172d4c" />
        </linearGradient>
        <linearGradient id="lamp-metal" x1="0" y1="0" x2="1" y2="0">
          <stop stopColor="#1a2c46" />
          <stop offset=".48" stopColor="#7190ba" />
          <stop offset=".58" stopColor="#344c6b" />
          <stop offset="1" stopColor="#14243a" />
        </linearGradient>
        <filter id="lamp-blur"><feGaussianBlur stdDeviation="16" /></filter>
      </defs>
      <g className="lamp-beams">
        <path d="M310 222 640 62v390L310 246Z" fill="url(#lamp-beam)" />
        <path d="M310 224 640 152M310 229 640 314" fill="none" stroke="#88aff5" strokeOpacity=".13" strokeWidth="1" />
        <ellipse cx="433" cy="249" rx="150" ry="92" fill="#3268d4" opacity=".14" filter="url(#lamp-blur)" />
      </g>
      <ellipse className="lamp-ground-glow" cx="265" cy="635" rx="156" ry="23" />
      <ellipse cx="266" cy="642" rx="90" ry="9" fill="#030914" opacity=".8" />
      <path d="M265 614V227" fill="none" stroke="#081326" strokeWidth="18" strokeLinecap="round" opacity=".8" transform="translate(2 5)" />
      <path d="M265 614V227" fill="none" stroke="url(#lamp-metal)" strokeWidth="12" strokeLinecap="round" />
      <path d="M261 604V242" fill="none" stroke="#a9c2e6" strokeOpacity=".35" strokeWidth="1.5" />
      <path d="M225 620c17-17 63-17 80 0l17 16H207Z" fill="url(#lamp-metal)" stroke="#6681a7" strokeOpacity=".4" />
      <ellipse cx="265" cy="637" rx="58" ry="11" fill="#192d49" stroke="#6380a7" strokeOpacity=".58" />
      <ellipse cx="265" cy="634" rx="36" ry="6" fill="#283f60" />
      <path d="M191 127h148l-20 101H211Z" fill="url(#lamp-shade)" stroke="#54749f" strokeWidth="1.5" />
      <path d="M202 140h126M213 220h104" fill="none" stroke="#aec7ec" strokeOpacity=".2" />
      <ellipse cx="265" cy="228" rx="54" ry="9" fill="#182c49" stroke="#8ba8cf" strokeOpacity=".52" />
      <ellipse className="lamp-bulb-glow" cx="265" cy="231" rx="42" ry="34" fill="url(#lamp-bulb)" />
      <ellipse cx="265" cy="229" rx="12" ry="5" fill="#c6d9f7" opacity=".82" />
      <path d="M320 190v28" fill="none" stroke="#aac0de" strokeWidth="2" />
      <g
        className={`lamp-chain ${dragging ? "is-dragging" : ""}`}
        style={{ transform: `translateY(${pull}px)` }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onKeyDown={handleKeyDown}
        role="button"
        tabIndex="0"
        aria-label="Pull the chain to toggle the lamp"
        aria-pressed={isOn}
      >
        <path d="M320 218v67" fill="none" stroke="#111f32" strokeWidth="4" />
        <path d="M319 218v67" fill="none" stroke="#bed0e8" strokeWidth="1.4" strokeDasharray="2.4 4.2" />
        <ellipse cx="320" cy="292" rx="6" ry="10" fill="#182d49" stroke="#91acd0" strokeWidth="1.5" />
        <ellipse cx="318.5" cy="288" rx="1.1" ry="3" fill="#d7e5f8" opacity=".75" />
        <circle className="lamp-chain-hit-area" cx="320" cy="267" r="30" />
      </g>
    </svg>
  );
}
