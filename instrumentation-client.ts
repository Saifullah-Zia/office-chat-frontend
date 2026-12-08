// Runs in the browser before the app becomes interactive (Next.js instrumentation-client).
// Error alerts load only when NEXT_PUBLIC_SENTRY_DSN is set; see lib/monitor.ts.
import { initMonitoring } from "@/lib/monitor";

try {
  void initMonitoring();
} catch {
  // Monitoring must never break the app.
}
