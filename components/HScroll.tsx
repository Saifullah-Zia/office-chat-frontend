"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

/**
 * A row that scrolls sideways with every input a desktop has:
 * arrow buttons (shown only while there is more to see), the mouse wheel,
 * and click-and-drag. Touch screens keep their normal swipe.
 */
export default function HScroll({
  className,
  label,
  children,
}: {
  className?: string;
  label?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 2);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    for (const child of Array.from(el.children)) ro.observe(child);
    const mo = new MutationObserver(measure);
    mo.observe(el, { childList: true });

    // A plain mouse wheel scrolls up/down; turn that into sideways movement
    // while the row has somewhere to go.
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (el.scrollWidth <= el.clientWidth) return;
      const atStart = el.scrollLeft <= 0 && e.deltaY < 0;
      const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 && e.deltaY > 0;
      if (atStart || atEnd) return;
      e.preventDefault();
      el.scrollLeft += e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      ro.disconnect();
      mo.disconnect();
      el.removeEventListener("wheel", onWheel);
    };
  }, [measure]);

  // Click-and-drag with the mouse; a real drag swallows the click that ends it.
  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse" || e.button !== 0 || !ref.current) return;
    drag.current = { x: e.clientX, left: ref.current.scrollLeft, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const el = ref.current;
    if (!d || !el) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) < 5) return;
    if (!d.moved) {
      d.moved = true;
      el.setPointerCapture(e.pointerId);
      el.classList.add("hs-dragging");
    }
    el.scrollLeft = d.left - dx;
  };
  const endDrag = (e: React.PointerEvent) => {
    const el = ref.current;
    if (el?.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    el?.classList.remove("hs-dragging");
    if (drag.current?.moved) {
      // Keep the button under the cursor from firing.
      const stop = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener("click", stop, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 0);
    }
    drag.current = null;
  };

  const page = (dir: 1 | -1) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: dir * Math.max(120, el.clientWidth * 0.75), behavior: "smooth" });
  };

  return (
    <div className="hs">
      <div
        ref={ref}
        className={`hs-track ${className ?? ""}`}
        role="list"
        aria-label={label}
        onScroll={measure}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDragStart={(e) => e.preventDefault()}
      >
        {children}
      </div>
      {canLeft && (
        <button type="button" className="hs-arrow hs-arrow--left" onClick={() => page(-1)} aria-label="Scroll left" tabIndex={-1}>
          <ChevronLeft size={16} strokeWidth={2.5} />
        </button>
      )}
      {canRight && (
        <button type="button" className="hs-arrow hs-arrow--right" onClick={() => page(1)} aria-label="Scroll right" tabIndex={-1}>
          <ChevronRight size={16} strokeWidth={2.5} />
        </button>
      )}
      <style>{`
        .hs { position:relative; }
        .hs-track { scroll-behavior:auto; }
        .hs-track.hs-dragging { cursor:grabbing; user-select:none; }
        .hs-track.hs-dragging * { pointer-events:none; }
        .hs-arrow {
          position:absolute;top:calc(50% - 10px);transform:translateY(-50%);z-index:2;width:30px;height:30px;border-radius:50%;
          display:none;align-items:center;justify-content:center;cursor:pointer;
          background:var(--bg-primary);color:var(--text-primary);border:1px solid var(--border);
          box-shadow:0 6px 16px -6px rgba(3,10,7,0.35);transition:transform 0.15s, background 0.15s, color 0.15s;
        }
        .hs-arrow:hover { background:var(--accent);color:#fff;border-color:var(--accent); }
        .hs-arrow--left { left:-4px; }
        .hs-arrow--right { right:-4px; }
        @media (hover:hover) and (pointer:fine) {
          .hs-arrow { display:flex; }
          .hs::before, .hs::after { content:"";position:absolute;top:0;bottom:0;width:28px;pointer-events:none;z-index:1;opacity:0;transition:opacity 0.2s; }
          .hs::before { left:0;background:linear-gradient(90deg, var(--bg-primary), transparent); }
          .hs::after { right:0;background:linear-gradient(270deg, var(--bg-primary), transparent); }
          .hs:has(.hs-arrow--left)::before, .hs:has(.hs-arrow--right)::after { opacity:1; }
        }
      `}</style>
    </div>
  );
}
