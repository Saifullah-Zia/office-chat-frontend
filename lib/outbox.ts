import { AxiosError } from "axios";
import { apiPost, apiErrorMessage } from "@/lib/api";
import { useStore } from "@/lib/store";
import { showToast } from "@/lib/toast";
import type { MessageResponse, PendingMessage } from "@/types";

/**
 * The outbox: every chat message goes through here so a weak or dropped connection never loses it.
 *
 * - queueMessage() shows the message at once (clock icon) and starts sending.
 * - Each message carries a random clientId; the server returns the first copy for a repeat, so
 *   retrying after a lost reply can never post it twice.
 * - Connection problems (no reply, server down, rate limit) keep it waiting and retry with growing
 *   gaps, and right away when the browser comes back online or the socket reconnects.
 * - A refusal from the server (blocked, too long…) marks it "Not sent" with Retry / Delete.
 * - Sends go one at a time, oldest first, so messages keep their order.
 * - The outbox is kept in this browser (lib/store.ts), so a reload doesn't lose it either.
 */

/** Delays between automatic retries; the last one repeats. */
const RETRY_DELAYS_MS = [2_000, 5_000, 10_000, 30_000];
/** After this many tries while the browser says it's online, show "Not sent" (it still retries when the connection returns). */
const ATTEMPTS_BEFORE_FAILED = 4;

let running = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let started = false;

export function newClientId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Show the message straight away and send it in the background. */
export function queueMessage(p: Omit<PendingMessage, "clientId" | "createdAt" | "status" | "attempts">): void {
  useStore.getState().addPending({
    ...p,
    clientId: newClientId(),
    createdAt: new Date().toISOString(),
    status: "sending",
    attempts: 0,
  });
  void flushOutbox();
}

/** "Retry" on a message that wasn't sent. */
export function retryPending(clientId: string): void {
  useStore.getState().updatePending(clientId, { status: "sending", error: undefined, attempts: 0 });
  void flushOutbox();
}

export function discardPending(clientId: string): void {
  useStore.getState().removePending(clientId);
}

/** Hook up the automatic retries (browser back online, app back in view). Safe to call more than once. */
export function startOutbox(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  window.addEventListener("online", () => retryAllNow());
  window.addEventListener("jcat:socket-connected", () => retryAllNow());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") retryAllNow();
  });
  void flushOutbox(); // anything left from before a reload
}

/** The connection is back: retry everything waiting, including ones marked "Not sent" for a network reason. */
export function retryAllNow(): void {
  const { outbox, updatePending } = useStore.getState();
  for (const p of outbox) {
    if (p.status === "failed" && !p.error) updatePending(p.clientId, { status: "sending", attempts: 0 });
  }
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  void flushOutbox();
}

type Outcome = "sent" | "retry-later" | "refused" | "cancelled";

/** Is this a connection problem worth retrying (vs. the server saying no)? */
function isTransient(err: unknown): boolean {
  const ax = err as AxiosError;
  if (!ax?.response) return true; // no reply at all: offline, timeout, DNS, server restarting
  const status = ax.response.status;
  return status >= 500 || status === 429 || status === 408;
}

async function sendOne(p: PendingMessage): Promise<Outcome> {
  const { updatePending, removePending, addMessage } = useStore.getState();
  const body = {
    conversationId: p.conversationId,
    content: p.content,
    attachmentId: p.attachmentId,
    clientId: p.clientId,
    ...(p.dlpConfirmed ? { dlpConfirmed: true } : {}),
  };
  try {
    const sent = await apiPost<MessageResponse>(`/api/conversations/${p.conversationId}/messages`, body);
    removePending(p.clientId);
    addMessage(sent);
    return "sent";
  } catch (err) {
    const status = (err as AxiosError)?.response?.status;
    // Data-loss prevention: ask once, remember the answer for any later retry.
    if (status === 428) {
      const ok = window.confirm(apiErrorMessage(err) ?? "This message may contain sensitive data. Send anyway?");
      if (!ok) {
        removePending(p.clientId);
        // Give the text back to edit: to the open chat, and as the draft if it isn't open.
        useStore.getState().setDraft(p.conversationId, p.content);
        window.dispatchEvent(new CustomEvent("jcat:send-cancelled", { detail: { conversationId: p.conversationId, content: p.content } }));
        return "cancelled";
      }
      updatePending(p.clientId, { dlpConfirmed: true });
      return sendOne({ ...p, dlpConfirmed: true });
    }
    if (isTransient(err)) {
      const attempts = p.attempts + 1;
      const online = typeof navigator === "undefined" || navigator.onLine;
      updatePending(p.clientId, {
        attempts,
        // Offline: keep the clock, it'll go when the connection returns. Online but still failing: say so.
        status: online && attempts >= ATTEMPTS_BEFORE_FAILED ? "failed" : "sending",
      });
      return "retry-later";
    }
    updatePending(p.clientId, { status: "failed", error: apiErrorMessage(err) ?? "Message not sent." });
    return "refused";
  }
}

/** Send what's waiting, oldest first. Stops at the first connection problem so order is kept. */
export async function flushOutbox(): Promise<void> {
  if (running) return;
  running = true;
  let stuck: PendingMessage | null = null;
  try {
    for (;;) {
      // Everything except messages the server refused (those wait for Retry / Delete).
      const next = useStore.getState().outbox.find((p) => !p.error);
      if (!next) break;
      const outcome = await sendOne(next);
      if (outcome === "retry-later") {
        stuck = useStore.getState().outbox.find((p) => p.clientId === next.clientId) ?? null;
        break;
      }
      if (outcome === "refused") {
        showToast(useStore.getState().outbox.find((p) => p.clientId === next.clientId)?.error ?? "Message not sent.");
      }
    }
  } finally {
    running = false;
  }
  if (stuck && !retryTimer) {
    const delay = RETRY_DELAYS_MS[Math.min(stuck.attempts - 1, RETRY_DELAYS_MS.length - 1)] ?? 2_000;
    // Keeps going in the background, even after it shows "Not sent" (every 30 s at most).
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void flushOutbox();
    }, delay);
  }
}
