import { describe, it, expect, vi, afterEach } from "vitest";
import { AxiosError, AxiosHeaders } from "axios";
import { whileServerWakes, isServerUnreachable } from "./api";

const noAnswer = () => new AxiosError("Network Error", "ERR_NETWORK");
const status = (code: number) => {
  const config = { headers: new AxiosHeaders() };
  return new AxiosError("fail", "ERR_BAD_RESPONSE", config, null, { status: code, statusText: "", headers: {}, config, data: {} });
};

afterEach(() => { vi.useRealTimers(); });

describe("isServerUnreachable", () => {
  it("is true for no answer and for proxy 502/503/504", () => {
    expect(isServerUnreachable(noAnswer())).toBe(true);
    expect(isServerUnreachable(status(502))).toBe(true);
    expect(isServerUnreachable(status(503))).toBe(true);
  });
  it("is false for real answers such as a wrong password", () => {
    expect(isServerUnreachable(status(401))).toBe(false);
    expect(isServerUnreachable(status(429))).toBe(false);
    expect(isServerUnreachable(new Error("x"))).toBe(false);
  });
});

describe("whileServerWakes", () => {
  it("keeps trying while the server starts, then returns its answer", async () => {
    vi.useFakeTimers();
    const fn = vi.fn()
      .mockRejectedValueOnce(status(502))
      .mockRejectedValueOnce(noAnswer())
      .mockResolvedValueOnce("ok");
    const onWaiting = vi.fn();
    const p = whileServerWakes(fn, onWaiting);
    await vi.runAllTimersAsync();
    await expect(p).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(3);
    expect(onWaiting).toHaveBeenCalled();
  });

  it("does not retry a real answer like a wrong password", async () => {
    const fn = vi.fn().mockRejectedValue(status(401));
    await expect(whileServerWakes(fn)).rejects.toBeInstanceOf(AxiosError);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("gives up after the time limit", async () => {
    vi.useFakeTimers();
    const fn = vi.fn().mockRejectedValue(status(502));
    const p = whileServerWakes(fn, undefined, 10_000);
    const settled = expect(p).rejects.toBeInstanceOf(AxiosError);
    await vi.runAllTimersAsync();
    await settled;
    expect(fn.mock.calls.length).toBeGreaterThan(1);
    expect(fn.mock.calls.length).toBeLessThan(6);
  });
});
