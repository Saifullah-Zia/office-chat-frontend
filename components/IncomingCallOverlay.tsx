"use client";

import { useEffect } from "react";
import { Phone, PhoneOff, Video } from "lucide-react";
import { CallSignal, CallType } from "@/types/call";
import Avatar from "./Avatar";

interface IncomingCallOverlayProps {
  signal: CallSignal;
  callType: CallType;
  onAccept: () => void;
  onReject: () => void;
}

export default function IncomingCallOverlay({
  signal,
  callType,
  onAccept,
  onReject,
}: IncomingCallOverlayProps) {
  const isVideo = (signal.callType ?? callType) === "VIDEO";

  // Trigger mobile vibration pattern
  useEffect(() => {
    if (typeof window !== "undefined" && "vibrate" in navigator) {
      try {
        navigator.vibrate([300, 200, 300, 200, 500]);
      } catch {}
    }
  }, []);

  return (
    <div className="ico-backdrop">
      <div className="ico-card" role="alertdialog" aria-live="assertive" aria-label={`Incoming call from ${signal.fromUserName}`}>
        <div className="ico-pulse-ring">
          <Avatar userId={signal.fromUserId} name={signal.fromUserName} size={96} />
        </div>

        <h3 className="ico-caller">{signal.fromUserName}</h3>
        <p className="ico-sub">
          {signal.isGroup
            ? `Group ${isVideo ? "video" : "voice"} call · ${signal.groupName ?? "Group"}`
            : `Incoming ${isVideo ? "Video" : "Voice"} Call...`}
        </p>

        <div className="ico-actions">
          <div className="ico-act">
          <button
            type="button"
            className="ico-btn ico-btn--reject"
            onClick={onReject}
            title="Decline"
            aria-label="Decline call"
          >
            <PhoneOff size={26} />
          </button>
          <span>Decline</span>
          </div>

          <div className="ico-act">
          <button
            type="button"
            className="ico-btn ico-btn--accept"
            onClick={onAccept}
            title="Answer"
            aria-label="Answer call"
          >
            {isVideo ? <Video size={26} /> : <Phone size={26} />}
          </button>
          <span>Accept</span>
          </div>
        </div>
      </div>

      <style>{`
        .ico-backdrop {
          position: fixed; inset: 0; z-index: 1000;
          background: rgba(3, 10, 7, 0.55);
          backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
          display: flex; align-items: center; justify-content: center;
          padding: 1.5rem; animation: jc-rise 0.25s ease both;
        }
        .ico-card {
          width: 100%; max-width: 360px;
          background:
            radial-gradient(22rem 14rem at 50% 0%, rgba(38,179,160,0.35), transparent 70%),
            linear-gradient(180deg, #10241c, #07150f);
          border: 1px solid rgba(255,255,255,0.08);
          border-radius: 32px; padding: 2.75rem 1.5rem 2.25rem;
          display: flex; flex-direction: column; align-items: center;
          box-shadow: 0 40px 90px -20px rgba(0, 0, 0, 0.7);
          text-align: center; color: #fff;
        }
        .ico-pulse-ring {
          position: relative; margin-bottom: 1.5rem;
          border-radius: 50%; padding: 6px; background: rgba(38, 179, 160, 0.22);
          animation: ringPulse 1.6s ease-out infinite;
        }
        @keyframes ringPulse {
          0% { box-shadow: 0 0 0 0 rgba(38, 179, 160, 0.45), 0 0 0 0 rgba(38, 179, 160, 0.25); }
          70% { box-shadow: 0 0 0 18px rgba(38, 179, 160, 0), 0 0 0 36px rgba(38, 179, 160, 0); }
          100% { box-shadow: 0 0 0 0 rgba(38, 179, 160, 0), 0 0 0 0 rgba(38, 179, 160, 0); }
        }
        .ico-caller { font-size: 1.6rem; font-weight: 800; letter-spacing: -0.01em; color: #fff; margin: 0 0 0.35rem; }
        .ico-sub { font-size: 0.92rem; color: rgba(255,255,255,0.62); margin: 0 0 2.5rem; }
        .ico-actions { display: flex; align-items: flex-start; justify-content: center; gap: 3.5rem; }
        .ico-act { display: flex; flex-direction: column; align-items: center; gap: 0.6rem; font-size: 0.82rem; font-weight: 600; color: rgba(255,255,255,0.8); }
        .ico-btn {
          width: 66px; height: 66px; border-radius: 50%; border: none;
          display: flex; align-items: center; justify-content: center;
          color: white; cursor: pointer; transition: transform 0.15s, filter 0.15s;
        }
        .ico-btn:hover { transform: scale(1.07); filter: brightness(1.08); }
        .ico-btn:active { transform: scale(0.96); }
        .ico-btn--reject { background: #f04a4c; box-shadow: 0 12px 28px -8px rgba(240,74,76,0.7); }
        .ico-btn--accept { background: linear-gradient(135deg, #26b3a0, #168575); box-shadow: 0 12px 28px -8px rgba(38,179,160,0.75); animation: icoNudge 1.6s ease-in-out infinite; }
        @keyframes icoNudge { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }
        @media (max-width: 768px) {
          .ico-backdrop { padding: 0; }
          .ico-card { max-width: none; height: 100%; border-radius: 0; border: none; justify-content: center; padding: calc(3rem + env(safe-area-inset-top)) 1.5rem calc(3rem + env(safe-area-inset-bottom)); }
          .ico-sub { margin-bottom: auto; }
          .ico-pulse-ring { margin-top: auto; }
        }
        @media (prefers-reduced-motion: reduce) { .ico-pulse-ring, .ico-btn--accept { animation: none; } }
      `}</style>
    </div>
  );
}
