"use client";

import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { isAuthenticated } from "@/lib/auth";
import { useStore } from "@/lib/store";
import { startOutbox } from "@/lib/outbox";
import { setMonitoringUser } from "@/lib/monitor";
import Sidebar from "@/components/Sidebar";
import { useCallManager } from "@/hooks/useCallManager";
import IncomingCallOverlay from "@/components/IncomingCallOverlay";
import CallWindow from "@/components/CallWindow";
import { CallContext } from "@/context/CallContext";
import GlobalSearchModal from "@/components/GlobalSearchModal";
import Toaster from "@/components/Toaster";
import IdleLock from "@/components/IdleLock";
import PhoneReadyBanner from "@/components/PhoneReadyBanner";
import { syncPushSubscription } from "@/lib/push";
import { registerNativePush } from "@/lib/native";
import { API_BASE } from "@/lib/config";

export default function ChatLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);

  // On mount: read auth from localStorage, redirect if missing
  useEffect(() => {
    if (!isAuthenticated()) {
      // Remember an invite link so we can return to it after signing in.
      try {
        if (window.location.pathname.startsWith("/join/")) {
          sessionStorage.setItem("office_after_login", window.location.pathname);
        }
      } catch {}
      router.replace("/login");
      return;
    }
    try {
      const pending = sessionStorage.getItem("office_after_login");
      if (pending && pending.startsWith("/join/") && window.location.pathname === "/") {
        sessionStorage.removeItem("office_after_login");
        router.replace(pending);
      }
    } catch {}
    // Load user info into Zustand for components to use
    useStore.getState().loadUserFromStorage();
    // Send anything left in the outbox (e.g. typed while offline before a reload) and retry on reconnect.
    startOutbox();
    setMonitoringUser(useStore.getState().userId);

    // Request browser push notification permission
    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "default") {
      Notification.requestPermission().catch(() => {});
    }

    // Inside the Android app: register this phone for calls and notifications.
    registerNativePush();

    // eslint-disable-next-line react-hooks/set-state-in-effect -- render the app only after the session is restored from storage
    setReady(true);
  }, [router]);

  const userId = useStore((s) => s.userId);

  const userName = useStore((s) => s.userName);
  const activeConversationId = useStore((s) => s.activeConversationId);
  const pathname = usePathname() ?? "/";

  // Service worker: offline support + push notifications. In development it runs with caching off
  // (?dev=1) so it never serves stale builds, but push still works.
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    // ?api= tells the worker where the backend is (for "Decline" on a call notification).
    const api = `api=${encodeURIComponent(API_BASE)}`;
    const url = process.env.NODE_ENV === "production" ? `/sw.js?${api}` : `/sw.js?dev=1&${api}`;
    navigator.serviceWorker.register(url)
      .then(() => syncPushSubscription())
      .catch((err) => console.warn("Service worker registration failed:", err));

    // A tapped push notification asks the open window to show that chat.
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type === "open-chat" && typeof e.data.conversationId === "number") {
        useStore.getState().openChatAt(e.data.conversationId, e.data.messageId ?? null);
      }
    };
    navigator.serviceWorker.addEventListener("message", onMessage);

    // ...or, if the app was closed, opens it at /?chat=<id>.
    const params = new URLSearchParams(window.location.search);
    const chat = Number(params.get("chat"));
    if (chat > 0) {
      useStore.getState().openChatAt(chat, Number(params.get("message")) || null);
      window.history.replaceState(null, "", window.location.pathname);
    }
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);
  const {
    activeCall,
    incomingSignal,
    localStream,
    participants,
    screenShares,
    networkQuality,
    connectionUnstable,
    noiseSuppression,
    backgroundBlur,
    setNoiseSuppression,
    setBackgroundBlur,
    raisedHands,
    toggleHand,
    isMuted,
    isCamOff,
    isScreenSharing,
    initiateCall,
    initiateGroupCall,
    joinOngoingCall,
    acceptCall,
    rejectCall,
    hangup,
    toggleMute,
    toggleCamera,
    toggleScreenShare,
    switchDevice,
  } = useCallManager(userId);

  // Don't render until we've verified auth
  if (!ready) return null;

  return (
    <CallContext.Provider value={{
      initiateCall, initiateGroupCall, joinOngoingCall,
      inCall: !!activeCall, activeCallConversationId: activeCall?.conversationId ?? null,
    }}>
      <div className={`chat-layout-shell ${activeConversationId || pathname.startsWith("/join") ? "chat-layout-shell--chat-open" : ""}`}>
        <Sidebar />
        <main className="chat-layout-main">{children}</main>

        {incomingSignal && !activeCall && (
          <IncomingCallOverlay
            signal={incomingSignal}
            callType={incomingSignal.callType ?? "AUDIO"}
            onAccept={() => acceptCall(incomingSignal, incomingSignal.callType ?? "AUDIO")}
            onReject={() => rejectCall(incomingSignal)}
          />
        )}

        <GlobalSearchModal />
        <Toaster />
        <IdleLock inCall={!!activeCall} ringing={!!incomingSignal && !activeCall} />
        {!activeCall && <PhoneReadyBanner />}

        {activeCall && (
          <CallWindow
            activeCall={activeCall}
            localStream={localStream}
            participants={participants}
            screenShares={screenShares}
            networkQuality={networkQuality}
            connectionUnstable={connectionUnstable}
            noiseSuppression={noiseSuppression}
            backgroundBlur={backgroundBlur}
            onSetNoiseSuppression={setNoiseSuppression}
            onSetBackgroundBlur={setBackgroundBlur}
            myUserId={userId}
            raisedHands={raisedHands}
            onToggleHand={toggleHand}
            isMuted={isMuted}
            isCamOff={isCamOff}
            isScreenSharing={isScreenSharing}
            myName={userName ?? "You"}
            onToggleMute={toggleMute}
            onToggleCamera={toggleCamera}
            onToggleScreenShare={toggleScreenShare}
            onHangup={hangup}
            onSwitchDevice={switchDevice}
          />
        )}

        <style>{`
          .chat-layout-shell {
            display: flex;
            height: 100svh;
            width: 100vw;
            overflow: hidden;
            background: var(--bg-shell);
          }
          .chat-layout-main {
            flex: 1;
            display: flex;
            flex-direction: column;
            min-width: 0;
            height: 100%;
            overflow: hidden;
          }
          /* Phones: one pane at a time — the chat list, or the open chat. */
          @media (max-width: 768px) {
            .chat-layout-shell .sb { width: 100%; border-right: none; }
            .chat-layout-shell--chat-open .sb { display: none; }
            .chat-layout-shell:not(.chat-layout-shell--chat-open) .chat-layout-main { display: none; }
            .cid-drawer { position: absolute; inset: 0; width: 100% !important; z-index: 30; }
          }
        `}</style>
      </div>
    </CallContext.Provider>
  );
}
