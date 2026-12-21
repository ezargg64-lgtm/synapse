"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { notifyAuthChange } from "@/components/types";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    const checkExisting = async () => {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        if (active && res.ok) {
          router.replace("/");
        }
      } catch {
        // Stay on login page if check fails
      }
    };
    void checkExisting();
    return () => {
      active = false;
    };
  }, [router]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    if (!username.trim() || !password) {
      setError("Enter both username and password.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password }),
      });

      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(payload?.error ?? "Invalid credentials.");
        return;
      }

      notifyAuthChange();
      router.replace("/");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[72vh] w-full max-w-sm flex-col justify-center synapse-enter">
      <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-sm">
        <div className="bg-dark px-6 py-5 text-white">
          <p className="font-mono text-xs uppercase tracking-wider text-light">
            Owner access
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Sign in to Synapse
          </h1>
          <p className="mt-1 text-xs text-white/80">
            One shared brain for your AI agents.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-6" noValidate>
          <div className="space-y-1.5">
            <label htmlFor="username" className="block text-xs font-medium text-ink">
              Username
            </label>
            <input
              id="username"
              name="username"
              type="text"
              autoComplete="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded-lg border border-border bg-canvas-bg px-3 py-2 text-sm text-ink outline-none focus:border-teal focus:ring-2 focus:ring-teal/25"
              placeholder="owner"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="password" className="block text-xs font-medium text-ink">
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-border bg-canvas-bg px-3 py-2 text-sm text-ink outline-none focus:border-teal focus:ring-2 focus:ring-teal/25"
              placeholder="••••••••"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg bg-accent px-3 py-2 text-xs font-medium text-ink synapse-fade-in"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="synapse-press w-full rounded-lg bg-teal px-4 py-2.5 text-sm font-semibold text-ink hover:opacity-90 disabled:opacity-60 cursor-pointer"
          >
            {submitting ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </div>
    </div>
  );
}
