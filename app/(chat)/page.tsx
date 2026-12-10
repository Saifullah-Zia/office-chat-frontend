"use client";

import { useStore } from "@/lib/store";
import ChatWindow from "@/components/ChatWindow";

export default function ChatPage() {
  const activeConversationId = useStore((s) => s.activeConversationId);
  const firstName = useStore((s) => s.userName?.split(" ")[0]);

  if (!activeConversationId) {
    return (
      <div className="empty-state">
        <div className="empty-card">
          <div className="empty-icon-box">
            {/* eslint-disable-next-line @next/next/no-img-element -- tiny static logo */}
            <img src="/jcat-icon-192.png" alt="" width={76} height={76} />
          </div>
          <h2>{firstName ? `Welcome back, ${firstName}` : "Welcome back"}</h2>
          <p>Pick a conversation on the left, or start a new one to get going.</p>
          <div className="empty-keys">
            <span><kbd>Ctrl</kbd> <kbd>K</kbd> Search</span>
            <span><kbd>Shift</kbd> <kbd>Enter</kbd> New line</span>
          </div>
        </div>

        <style>{`
          .empty-state {
            display: flex; align-items: center; justify-content: center;
            height: 100%; width: 100%;
            background:
              radial-gradient(36rem 24rem at 50% 38%, var(--accent-soft), transparent 70%),
              var(--bg-primary);
          }
          .empty-card { text-align: center; max-width: 380px; padding: 2rem; animation: jc-rise 0.4s ease both; }
          .empty-icon-box {
            width: 120px; height: 120px; border-radius: 50%; margin: 0 auto 1.5rem;
            display: grid; place-items: center; background: var(--bg-primary);
            box-shadow: 0 0 0 14px color-mix(in srgb, var(--accent) 8%, transparent), 0 0 0 30px color-mix(in srgb, var(--accent) 4%, transparent), var(--shadow-md, 0 10px 30px rgba(0,0,0,0.08));
          }
          .empty-icon-box img { border-radius: 20px; }
          .empty-card h2 { font-size: 1.5rem; font-weight: 800; letter-spacing: -0.02em; color: var(--text-primary); margin: 0 0 0.5rem; }
          .empty-card p { font-size: 0.92rem; color: var(--text-muted); line-height: 1.55; margin: 0; }
          .empty-keys { margin-top: 1.5rem; display: flex; gap: 1.25rem; justify-content: center; flex-wrap: wrap; font-size: 0.78rem; color: var(--text-muted); }
          .empty-keys span { display: inline-flex; align-items: center; gap: 0.3rem; }
          .empty-keys kbd {
            font-family: inherit; font-size: 0.7rem; font-weight: 700; color: var(--text-primary);
            background: var(--bg-primary); border: 1px solid var(--border); border-bottom-width: 2px;
            padding: 2px 7px; border-radius: 7px;
          }
        `}</style>
      </div>
    );
  }

  // Keyed so each chat gets fresh local state (composer text comes from its own draft).
  return <ChatWindow key={activeConversationId} conversationId={activeConversationId} />;
}
