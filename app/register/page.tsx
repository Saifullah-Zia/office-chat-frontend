"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { apiPost } from "@/lib/api";
import { saveAuth, isAuthenticated } from "@/lib/auth";
import { AuthResponse, RegisterRequest } from "@/types";

export default function RegisterPage() {
  const router = useRouter();
  const [form, setForm] = useState<RegisterRequest>({
    name: "",
    email: "",
    password: "",
    role: "ADMIN",
  });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [mounted, setMounted] = useState(false);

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);
    try {
      const data = await apiPost<AuthResponse>("/api/auth/register", form);
      saveAuth(data.token, {
        userId: data.userId,
        name: data.name,
        email: data.email,
        role: data.role,
      });
      window.location.href = "/";
    } catch (err: unknown) {
      const e_ = err as {
        response?: { status?: number; data?: { error?: string; message?: string } };
      };
      const serverMsg = e_?.response?.data?.error ?? e_?.response?.data?.message;
      if (serverMsg) {
        setError(serverMsg);
      } else if (e_?.response?.status === 403) {
        setError("Registration is locked. An admin account already exists.");
      } else {
        setError("Registration failed. Please check your details.");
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
        <h2>Create the first admin</h2>
        <p>Set up your JCAT Connect workspace</p>
      </div>
      <div className="login-card">
        <span className="login-handle" aria-hidden />

        {error && <div className="error-alert">{error}</div>}

        <form onSubmit={handleSubmit} className="login-form">
          <div className="field-group">
            <label htmlFor="reg-name">Full Name</label>
            <input id="reg-name" name="name" type="text" required placeholder="System Admin" value={form.name} onChange={handleChange} />
          </div>
          <div className="field-group">
            <label htmlFor="reg-email">Email Address</label>
            <input id="reg-email" name="email" type="email" required placeholder="admin@company.com" value={form.email} onChange={handleChange} />
          </div>
          <div className="field-group">
            <label htmlFor="reg-password">Password</label>
            <div className="password-wrapper">
              <input id="reg-password" name="password" type={showPassword ? "text" : "password"} required placeholder="••••••••" value={form.password} onChange={handleChange} />
              <button type="button" className="eye-btn" onClick={() => setShowPassword(!showPassword)} tabIndex={-1}>
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>
          <button type="submit" disabled={isLoading} className="submit-btn">
            {isLoading ? (<><Loader2 size={18} className="spinner" /> Creating Admin...</>) : "Initialize Organization"}
          </button>
        </form>

        <div className="login-footer">
          <p>Already have an account? <Link href="/login">Sign In</Link></p>
        </div>
      </div>

    </div>
  );
}
