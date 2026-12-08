import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MessageResponse } from "@/types";

// The network layer is faked; everything else (store, outbox) is the real code.
const apiPost = vi.fn();
vi.mock("@/lib/api", () => ({
  apiPost: (...args: unknown[]) => apiPost(...args),
  apiErrorMessage: (err: { response?: { data?: { error?: string } } }) => err?.response?.data?.error ?? null,
  apiGet: vi.fn(),
  apiDelete: vi.fn(),
}));
vi.mock("@/lib/toast", () => ({ showToast: vi.fn() }));

const { useStore } = await import("@/lib/store");
const { queueMessage, flushOutbox, retryPending, discardPending, retryAllNow } = await import("@/lib/outbox");

const CONV = 7;

function reply(id: number, body: { content: string; clientId: string }): MessageResponse {
  return {
    id, conversationId: CONV, senderId: 1, senderName: "Me", content: body.content, type: "TEXT",
    createdAt: new Date().toISOString(), attachments: [], read: false, delivered: true, clientId: body.clientId,
  } as MessageResponse;
}
const networkDown = () => Object.assign(new Error("Network Error"), { response: undefined });
const httpError = (status: number, error?: string) => Object.assign(new Error(`HTTP ${status}`), { response: { status, data: { error } } });
const flush = async () => { await flushOutbox(); await Promise.resolve(); };

beforeEach(async () => {
  vi.useFakeTimers();
  apiPost.mockReset();
  localStorage.clear();
  useStore.setState({ userId: 1, outbox: [], messagesByConv: { [CONV]: [] }, conversations: [], drafts: {} });
  retryAllNow(); // drop a retry timer left by the previous test (the outbox is empty, so nothing is sent)
});

describe("outbox", () => {
  it("shows the message at once, then swaps it for the real one", async () => {
    let resolve!: (v: MessageResponse) => void;
    apiPost.mockImplementation((_url, body) => new Promise((r) => { resolve = () => r(reply(100, body)); }));

    queueMessage({ conversationId: CONV, content: "hello" });
    expect(useStore.getState().outbox).toMatchObject([{ content: "hello", status: "sending" }]);

    resolve(undefined as never);
    await vi.runAllTimersAsync();
    expect(useStore.getState().outbox).toEqual([]);
    expect(useStore.getState().messagesByConv[CONV].map((m) => m.content)).toEqual(["hello"]);
  });

  it("sends a clientId, and the same one again on every retry (so the server can't save it twice)", async () => {
    apiPost.mockRejectedValueOnce(networkDown()).mockImplementation((_u, body) => Promise.resolve(reply(1, body)));
    queueMessage({ conversationId: CONV, content: "x" });
    await flush();
    await vi.advanceTimersByTimeAsync(2_000); // first automatic retry

    expect(apiPost).toHaveBeenCalledTimes(2);
    const ids = apiPost.mock.calls.map((c) => c[1].clientId);
    expect(ids[0]).toBeTruthy();
    expect(ids[1]).toBe(ids[0]);
    expect(useStore.getState().outbox).toEqual([]);
  });

  it("keeps waiting while offline and sends when the connection returns", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    apiPost.mockRejectedValue(networkDown());
    queueMessage({ conversationId: CONV, content: "offline msg" });
    for (let i = 0; i < 6; i++) await vi.advanceTimersByTimeAsync(30_000);
    // Offline never turns into "Not sent": it's still the clock.
    expect(useStore.getState().outbox[0].status).toBe("sending");

    apiPost.mockReset().mockImplementation((_u, body) => Promise.resolve(reply(5, body)));
    retryAllNow(); // what the "online" / socket-reconnect events call
    await vi.runOnlyPendingTimersAsync();
    expect(useStore.getState().outbox).toEqual([]);
    expect(useStore.getState().messagesByConv[CONV]).toHaveLength(1);
  });

  it("online but still failing: shows 'Not sent' after a few tries", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    apiPost.mockRejectedValue(httpError(503));
    queueMessage({ conversationId: CONV, content: "x" });
    for (let i = 0; i < 4; i++) await vi.advanceTimersByTimeAsync(30_000);
    const p = useStore.getState().outbox[0];
    expect(p.status).toBe("failed");
    expect(p.error).toBeUndefined(); // a connection problem, so it keeps retrying in the background
  });

  it("a refusal from the server is shown with its reason and not retried by itself", async () => {
    apiPost.mockRejectedValue(httpError(403, "You can't send messages in this chat"));
    queueMessage({ conversationId: CONV, content: "x" });
    await flush();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(apiPost).toHaveBeenCalledTimes(1);
    expect(useStore.getState().outbox[0]).toMatchObject({ status: "failed", error: "You can't send messages in this chat" });

    // Retry sends it again; Delete removes it.
    apiPost.mockReset().mockImplementation((_u, body) => Promise.resolve(reply(9, body)));
    retryPending(useStore.getState().outbox[0].clientId);
    await flush();
    expect(useStore.getState().outbox).toEqual([]);

    apiPost.mockReset().mockRejectedValue(httpError(400, "Too long"));
    queueMessage({ conversationId: CONV, content: "y" });
    await flush();
    discardPending(useStore.getState().outbox[0].clientId);
    expect(useStore.getState().outbox).toEqual([]);
  });

  it("keeps the order: a later message never overtakes one that is waiting", async () => {
    const sent: string[] = [];
    apiPost.mockRejectedValueOnce(networkDown()).mockImplementation((_u, body) => { sent.push(body.content); return Promise.resolve(reply(sent.length, body)); });
    queueMessage({ conversationId: CONV, content: "first" });
    queueMessage({ conversationId: CONV, content: "second" });
    await vi.runAllTimersAsync();
    expect(sent).toEqual(["first", "second"]);
  });

  it("the real copy arriving over the socket first removes the placeholder (no double)", () => {
    useStore.getState().addPending({ clientId: "abc12345", conversationId: CONV, content: "hi", createdAt: "", status: "sending", attempts: 0 });
    useStore.getState().addMessage(reply(50, { content: "hi", clientId: "abc12345" }));
    expect(useStore.getState().outbox).toEqual([]);
    expect(useStore.getState().messagesByConv[CONV]).toHaveLength(1);
  });

  it("survives a reload (kept in this browser per user)", () => {
    queueMessage({ conversationId: CONV, content: "keep me" });
    const saved = JSON.parse(localStorage.getItem("office_outbox_1") ?? "[]");
    expect(saved[0].content).toBe("keep me");
  });

  it("sensitive-data warning: 'send anyway' resends with the confirmation; cancel gives the text back", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    apiPost.mockRejectedValueOnce(httpError(428, "Looks like a card number")).mockImplementation((_u, body) => Promise.resolve(reply(3, body)));
    queueMessage({ conversationId: CONV, content: "4111 1111 1111 1111" });
    await flush();
    expect(confirm).toHaveBeenCalledOnce();
    expect(apiPost.mock.calls[1][1].dlpConfirmed).toBe(true);
    expect(useStore.getState().outbox).toEqual([]);

    confirm.mockReturnValue(false);
    apiPost.mockReset().mockRejectedValue(httpError(428, "Looks like a card number"));
    const handBack = vi.fn();
    window.addEventListener("jcat:send-cancelled", handBack);
    queueMessage({ conversationId: CONV, content: "secret" });
    await flush();
    expect(useStore.getState().outbox).toEqual([]);
    expect(handBack).toHaveBeenCalledOnce();
    expect(useStore.getState().drafts[CONV]).toBe("secret");
  });
});
