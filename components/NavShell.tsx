"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AUTH_CHANGE_EVENT, notifyAuthChange } from "./types";

const NAV_ITEMS = [
  { href: "/", label: "Brain" },
  { href: "/activity", label: "Activity" },
  { href: "/agents", label: "Agents" },
  { href: "/connect", label: "Connect" },
];

export default function NavShell() {
  const pathname = usePathname();
  const router = useRouter();
  const [username, setUsername] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const checkSession = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { username?: string };
        setUsername(data.username ?? "owner");
      } else {
        setUsername(null);
      }
    } catch {
      setUsername(null);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const res = await fetch("/api/auth/me", { cache: "no-store" });
        if (!active) return;
        if (res.ok) {
          const data = (await res.json()) as { username?: string };
          if (active) setUsername(data.username ?? "owner");
        } else {
          setUsername(null);
        }
      } catch {
        if (active) setUsername(null);
      }
    };
    void run();

    const onAuthChange = () => {
      void checkSession();
    };
    window.addEventListener(AUTH_CHANGE_EVENT, onAuthChange);
    return () => {
      active = false;
      window.removeEventListener(AUTH_CHANGE_EVENT, onAuthChange);
    };
  }, [pathname, checkSession]);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      setUsername(null);
      setLoggingOut(false);
      notifyAuthChange();
      router.replace("/login");
    }
  };

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/" || pathname.startsWith("/notes/");
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  return (
    <header className="sticky top-0 z-30 w-full bg-dark text-white border-b border-teal/25">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-1.5 sm:gap-3 px-2.5 sm:px-6 min-w-0">
        <Link
          href="/"
          className="synapse-press flex shrink-0 items-center gap-1.5 sm:gap-2 rounded-lg py-1 pr-1 font-semibold tracking-tight text-white hover:opacity-90"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="h-5 w-5 sm:h-6 sm:w-6 shrink-0"
            fill="none"
          >
            <line x1="6" y1="7" x2="18" y2="6" stroke="#7CB3AE" strokeWidth="1.75" />
            <line x1="6" y1="7" x2="12" y2="18" stroke="#7CB3AE" strokeWidth="1.75" />
            <line x1="18" y1="6" x2="12" y2="18" stroke="#24B3A7" strokeWidth="1.75" />
            <circle cx="6" cy="7" r="3.2" fill="#24B3A7" />
            <circle cx="18" cy="6" r="2.8" fill="#F2AA31" />
            <circle cx="12" cy="18" r="3" fill="#7CB3AE" />
          </svg>
          <span className="text-sm sm:text-[15px] leading-none">Synapse</span>
        </Link>

        <nav aria-label="Main navigation" className="flex items-center gap-0.5 sm:gap-1.5 min-w-0">
          {NAV_ITEMS.map((item) => {
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`synapse-press whitespace-nowrap rounded-md px-2 sm:px-2.5 py-1.5 text-[11px] sm:text-sm font-medium ${
                  active
                    ? "bg-teal text-ink"
                    : "text-white hover:bg-white/10"
                }`}
              >
                {item.label}
              </Link>
            );
          })}

          {username && (
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="synapse-press ml-0.5 sm:ml-1 whitespace-nowrap rounded-md border border-light/40 px-1.5 sm:px-2.5 py-1.5 text-[11px] sm:text-sm font-medium text-white hover:bg-white/10 disabled:opacity-60 cursor-pointer"
              title={`Signed in as ${username}`}
            >
              {loggingOut ? "..." : "Out"}
              <span className="hidden sm:inline"> · log out</span>
            </button>
          )}
        </nav>
      </div>
    </header>
  );
}
