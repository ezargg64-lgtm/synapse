"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { notifyAuthChange } from "@/components/types";
import { SynapseMark } from "@/components/ui";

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
    <div className="relative flex min-h-[calc(100dvh-8rem)] w-full flex-col items-center justify-center">
      {/* Ambient neuron glow behind the lockup */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-[18%] h-[340px] w-[min(640px,100%)] -translate-x-1/2 rounded-full opacity-70 blur-3xl"
        style={{
          background:
            "radial-gradient(50% 50% at 50% 50%, rgba(36,179,167,0.22) 0%, rgba(36,179,167,0.06) 45%, transparent 72%)",
        }}
      />

      <div className="relative w-full max-w-[380px] synapse-enter">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="ui-card mb-6 grid h-14 w-14 place-items-center !rounded-[16px]">
            <SynapseMark className="h-7 w-7" />
          </div>
          <h1 className="text-[1.75rem] font-semibold leading-tight tracking-[-0.035em] text-fg">
            Sign in to Synapse
          </h1>
          <p className="mt-2 text-sm text-fg-2">One shared brain for your AI agents.</p>
        </div>

        <form onSubmit={handleSubmit} className="ui-card space-y-4 p-6" noValidate>
          <div className="space-y-1.5">
            <label htmlFor="username" className="ui-label">
              Username
            </label>
            <input
              id="username"
              name="username"
              type="text"
              autoComplete="username"
              required
              autoFocus
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="ui-input"
              placeholder="owner"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="password" className="ui-label">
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
              className="ui-input"
              placeholder="••••••••"
            />
          </div>

          {error && (
            <div role="alert" className="ui-alert synapse-fade-in">
              {error}
            </div>
          )}

          <button type="submit" disabled={submitting} className="ui-btn ui-btn-primary w-full !min-h-[44px] !text-sm">
            {submitting ? "Signing in…" : "Sign in"}
          </button>
        </form>

        <p className="mt-6 text-center font-mono text-[11px] tracking-wide text-fg-3">
          Owner access only · agents connect over MCP
        </p>
      </div>
    </div>
  );
}
