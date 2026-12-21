"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

type AuthState =
  | { status: "checking" }
  | { status: "authenticated"; username: string }
  | { status: "error"; message: string };

export default function AuthGuard({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState<AuthState>({ status: "checking" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const verify = async () => {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        if (!active) return;
        if (res.status === 401) {
          router.replace("/login");
          return;
        }
        if (!res.ok) {
          setState({ status: "error", message: "Could not verify session." });
          return;
        }
        const data = (await res.json()) as { username?: string };
        if (active) {
          setState({ status: "authenticated", username: data.username ?? "owner" });
        }
      } catch {
        if (active) {
          setState({ status: "error", message: "Network error checking session." });
        }
      }
    };
    void verify();
    return () => {
      active = false;
    };
  }, [router, attempt]);

  if (state.status === "checking") {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="flex items-center gap-2.5 rounded-lg border border-border bg-surface px-4 py-3 text-sm text-ink/80">
          <span className="h-2.5 w-2.5 rounded-full bg-teal synapse-live-dot" />
          <span>Checking session…</span>
        </div>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="mx-auto mt-12 max-w-md rounded-xl border border-border bg-surface p-6 text-center synapse-enter">
        <p className="text-sm font-medium text-ink">{state.message}</p>
        <button
          type="button"
          onClick={() => {
            setState({ status: "checking" });
            setAttempt((n) => n + 1);
          }}
          className="synapse-press mt-4 rounded-lg bg-teal px-4 py-2 text-sm font-semibold text-ink hover:opacity-90 cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  return <>{children}</>;
}

/**
 * Returns a client-side epoch timestamp updated on an interval.
 * Starts at null during SSR/prerender to satisfy Next.js 16 Cache Components
 * (avoids calling Date.now() during prerender).
 */
export function useNow(intervalMs = 15_000): number | null {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const update = () => setNow(Date.now());
    const initial = window.setTimeout(update, 0);
    const id = window.setInterval(update, intervalMs);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(id);
    };
  }, [intervalMs]);

  return now;
}
