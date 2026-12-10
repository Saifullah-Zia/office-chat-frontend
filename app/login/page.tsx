"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { apiPost } from "@/lib/api";
import { saveAuth, isAuthenticated } from "@/lib/auth";
import { AuthResponse, LoginRequest } from "@/types";

export default function LoginPage() {
  const router = useRouter();
  const [form, setForm] = useState<LoginRequest>({ email: "", password: "" });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [mounted, setMounted] = useState(false);

  // If already logged in, redirect to chat
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mark client mount for hydration-safe rendering
    setMounted(true);
    if (isAuthenticated()) {
      router.replace("/");
    }
  }, [router]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  // Two-step verification: after the password, the server asks for an authenticator code.
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");

  const finishLogin = (data: AuthResponse) => {
    saveAuth(data.token, {
      userId: data.userId,
      name: data.name,
      email: data.email,
      role: data.role,
    });
    window.location.href = data.mustChangePassword ? "/change-password" : "/";
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaToken) return;
    setError(null);
    setIsLoading(true);
    try {
      finishLogin(await apiPost<AuthResponse>("/api/auth/login/verify", { mfaToken, code: mfaCode.trim() }));
    } catch (err: unknown) {
      const data = (err as { response?: { status?: number; data?: { error?: string } } })?.response;
      setError(data?.data?.error ?? "That code didn't work. Please try again.");
      if (data?.status === 401 && data?.data?.error?.includes("expired")) {
        setMfaToken(null);
        setMfaCode("");
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);
    try {
      const data = await apiPost<AuthResponse>("/api/auth/login", form);

      if (data.mfaRequired && data.mfaToken) {
        setMfaToken(data.mfaToken);
        return;
      }

      // Save token + user to localStorage FIRST
      saveAuth(data.token, {
        userId: data.userId,
        name: data.name,
        email: data.email,
        role: data.role,
      });

      // Then navigate — full reload ensures clean state
      window.location.href = data.mustChangePassword ? "/change-password" : "/";
    } catch (err: unknown) {
      const e_ = err as {
        response?: { status?: number; data?: { error?: string; message?: string } };
      };
      const serverMsg = e_?.response?.data?.error ?? e_?.response?.data?.message;
      if (serverMsg) {
        setError(serverMsg);
      } else if (e_?.response?.status === 401 || e_?.response?.status === 403) {
        setError("Invalid email or password.");
      } else {
        setError("Login failed. Please check your connection.");
      }
    } finally {
      setIsLoading(false);
    }
  };

  if (!mounted) return null;

  return (
    <div className="login-shell">
      <div className="login-header">
        {/* eslint-disable-next-line @next/next/no-img-element -- tiny static logo */}
        <img src="/jcat-icon-192.png" alt="" width={64} height={64} className="login-logo" />
        <h2>{mfaToken ? "Two-step verification" : "Welcome back"}</h2>
        <p>{mfaToken ? "One more step to keep your account safe" : "Sign in to JCAT Connect to reach your team"}</p>
      </div>
      <div className="login-card">
        <span className="login-handle" aria-hidden />

        {error && <div className="error-alert">{error}</div>}

        {mfaToken ? (
          <form onSubmit={handleVerify} className="login-form">
            <div className="field-group">
              <label htmlFor="login-code">Verification code</label>
              <input
                id="login-code"
                name="code"
                inputMode="text"
                autoComplete="one-time-code"
                autoFocus
                required
                maxLength={12}
                placeholder="123456"
                value={mfaCode}
                onChange={(e) => { setError(null); setMfaCode(e.target.value); }}
              />
              <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", margin: "0.4rem 0 0" }}>
                Open your authenticator app and enter the 6-digit code for JCAT Connect. Lost your phone? Enter one of your recovery codes.
              </p>
            </div>
            <button type="submit" disabled={isLoading || mfaCode.trim().length < 6} className="submit-btn">
              {isLoading ? <><Loader2 size={18} className="spinner" /> Verifying...</> : "Verify and sign in"}
            </button>
            <button
              type="button"
              className="submit-btn"
              style={{ background: "transparent", color: "var(--text-muted)", boxShadow: "none" }}
              onClick={() => { setMfaToken(null); setMfaCode(""); setError(null); }}
            >
              Use a different account
            </button>
          </form>
        ) : (
        <form onSubmit={handleSubmit} className="login-form">
          <div className="field-group">
            <label htmlFor="login-email">Email Address</label>
            <input
              id="login-email"
              name="email"
              type="email"
              required
              placeholder="you@company.com"
              value={form.email}
              onChange={handleChange}
            />
          </div>

          <div className="field-group">
            <div className="password-label-row">
              <label htmlFor="login-password">Password</label>
              <Link href="/forgot-password" className="forgot-link">Forgot password?</Link>
            </div>
            <div className="password-wrapper">
              <input
                id="login-password"
                name="password"
                type={showPassword ? "text" : "password"}
                required
                placeholder="••••••••"
                value={form.password}
                onChange={handleChange}
              />
              <button
                type="button"
                className="eye-btn"
                onClick={() => setShowPassword(!showPassword)}
                tabIndex={-1}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          <button type="submit" disabled={isLoading} className="submit-btn">
            {isLoading ? (
              <>
                <Loader2 size={18} className="spinner" />
                Signing in...
              </>
            ) : (
              "Sign In"
            )}
          </button>
        </form>
        )}

        <div className="login-footer">
          <p>
            First time setup?{" "}
            <Link href="/register">Create Admin Account</Link>
          </p>
        </div>
      </div>

    </div>
  );
}
