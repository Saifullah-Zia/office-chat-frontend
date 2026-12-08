/**
 * Error alerts (Sentry). Off unless NEXT_PUBLIC_SENTRY_DSN is set at build time (Vercel env var);
 * then the SDK is downloaded after the page has loaded, so it never slows the first paint.
 *
 * Reports: crashes (uncaught errors / rejected promises) and server errors (HTTP 5xx) from the API.
 * Never sent: message text, file contents, passwords, tokens; only the error, the page and the
 * user's numeric id (to see whether one person or everyone is affected).
 */
type SentryLike = typeof import("@sentry/browser");

const DSN = process.env.NEXT_PUBLIC_SENTRY_DSN;
let sentry: SentryLike | null = null;
let loading: Promise<SentryLike | null> | null = null;

export function initMonitoring(): Promise<SentryLike | null> {
  if (!DSN || typeof window === "undefined") return Promise.resolve(null);
  if (!loading) {
    loading = import("@sentry/browser")
      .then((S) => {
        S.init({
          dsn: DSN,
          environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ?? "production",
          // Errors only: no performance tracing or session replay (keeps it inside the free plan).
          tracesSampleRate: 0,
          ignoreErrors: [
            "ResizeObserver loop limit exceeded",
            "ResizeObserver loop completed with undelivered notifications",
            "AbortError",
            "Network Error", // the user's own connection dropped; the outbox handles it
          ],
          beforeSend(event) {
            // Strip request bodies and query strings: they can carry message text or tokens.
            if (event.request) {
              delete event.request.data;
              if (event.request.url) event.request.url = event.request.url.split("?")[0];
            }
            return event;
          },
        });
        sentry = S;
        return S;
      })
      .catch(() => null);
  }
  return loading;
}

/** Who is affected (numeric id only). Call after login / on load; null on sign-out. */
export function setMonitoringUser(userId: number | null): void {
  void initMonitoring().then((S) => S?.setUser(userId ? { id: String(userId) } : null));
}

/** Report a server error from an API call (5xx). Message text is never included. */
export function reportApiError(method: string | undefined, url: string, status: number): void {
  if (!DSN) return;
  const path = url.split("?")[0].replace(/\/\d+(?=\/|$)/g, "/:id"); // group /conversations/12 and /13 together
  void initMonitoring().then((S) =>
    S?.captureMessage(`API ${status}: ${(method ?? "GET").toUpperCase()} ${path}`, {
      level: "error",
      fingerprint: ["api-error", String(status), path],
    }),
  );
}

/** Report a caught error that the user still saw (e.g. a failed upload). */
export function reportError(err: unknown, where: string): void {
  if (!sentry) return;
  sentry.captureException(err, { tags: { where } });
}
