"use client";

import { useMemo } from "react";
import { useStore } from "@/lib/store";
import { apiUrl } from "@/lib/media";

interface AvatarProps {
  src?: string | null;
  /** Looks up this user's current photo (kept live in the store), so callers needn't pass src. */
  userId?: number | null;
  name: string;
  size?: number;
  online?: boolean;
  className?: string;
}

// Soft pastel circles with deep-toned initials (calmer and more premium than saturated blocks).
const PALETTE = [
  ["#ffe3a3", "#7a4a00"], // honey
  ["#f9d3dc", "#8a1f3d"], // blush
  ["#d9d6fb", "#3b2f99"], // lavender
  ["#cdeee6", "#0d5f53"], // mint
  ["#d4e8fb", "#174a7c"], // sky
  ["#fbdccb", "#86391a"], // peach
  ["#e2e8e6", "#2c3a36"], // stone
  ["#e8d9f7", "#5a2a86"], // lilac
];

function nameToIndex(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) & 0xffffffff;
  return Math.abs(h) % PALETTE.length;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return (parts[0][0] ?? "?").toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function Avatar({ src, userId, name, size = 36, online, className = "" }: AvatarProps) {
  const storePhoto = useStore((s) => (userId ? s.users.find((u) => u.id === userId)?.profilePicUrl : null));
  const photo = storePhoto ?? src;
  const [bg, fg] = useMemo(() => PALETTE[nameToIndex(name)], [name]);
  const text = useMemo(() => initials(name), [name]);
  const fontSize = Math.max(10, Math.round(size * 0.38));
  const badgeSize = Math.round(size * 0.28);

  return (
    <div
      className={`av-wrap ${className}`}
      style={{ width: size, height: size }}
      aria-label={name}
      role="img"
    >
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={apiUrl(photo)} alt={name} className="av-img" width={size} height={size} />
      ) : (
        <div
          className="av-init"
          style={{ background: bg, color: fg, fontSize }}
        >
          {text}
        </div>
      )}

      {online !== undefined && (
        <span
          className={`av-dot ${online ? "av-dot--online" : "av-dot--offline"}`}
          style={{ width: badgeSize, height: badgeSize }}
          aria-label={online ? "Online" : "Offline"}
        />
      )}

      <style>{`
        .av-wrap {
          position: relative;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .av-img {
          width: 100%; height: 100%;
          border-radius: 50%; object-fit: cover;
        }
        .av-init {
          width: 100%; height: 100%;
          border-radius: 50%;
          display: flex; align-items: center; justify-content: center;
          font-weight: 700; letter-spacing: 0.01em;
          user-select: none;
        }
        .av-dot {
          position: absolute;
          bottom: 1px; right: 1px;
          border-radius: 50%;
          border: 2px solid var(--bg-primary, #fff);
          box-sizing: content-box;
        }
        .av-dot--online  { background: var(--online, #12d16e); }
        .av-dot--offline { background: var(--text-faint, #a4acaa); }
      `}</style>
    </div>
  );
}
