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

  const isBrain = pathname === "/";
  const isLogin = pathname === "/login";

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

  // Hide navigation bar chrome before login on the login screen
  if (isLogin && !username) {
    return (
      <header className="w-full bg-[#061514] text-white border-b border-light/15">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2 font-semibold tracking-tight text-white">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-6 w-6 shrink-0"
              fill="none"
            >
              <line x1="6" y1="7" x2="18" y2="6" stroke="#7CB3AE" strokeWidth="1.75" />
              <line x1="6" y1="7" x2="12" y2="18" stroke="#7CB3AE" strokeWidth="1.75" />
              <line x1="18" y1="6" x2="12" y2="18" stroke="#24B3A7" strokeWidth="1.75" />
              <circle cx="6" cy="7" r="3.2" fill="#24B3A7" />
              <circle cx="18" cy="6" r="2.8" fill="#F2AA31" />
              <circle cx="12" cy="18" r="3" fill="#7CB3AE" />
            </svg>
            <span className="text-[15px] leading-none">Synapse</span>
          </div>
        </div>
      </header>
    );
  }

  return (
    <header
      className={
        isBrain
          ? "fixed top-0 left-0 right-0 z-40 w-full synapse-glass text-white border-x-0 border-t-0"
          : "sticky top-0 z-30 w-full bg-dark text-white border-b border-teal/25"
      }
    >
      <div
        className={`mx-auto flex flex-col sm:flex-row sm:h-14 items-stretch sm:items-center justify-between gap-0 sm:gap-3 ${
          isBrain ? "max-w-none px-3 sm:px-5" : "max-w-6xl px-3 sm:px-6"
        } min-w-0`}
      >
        <div className="flex h-12 sm:h-auto items-center justify-between gap-2 min-w-0">
          <Link
            href="/"
            className="synapse-press flex shrink-0 min-h-[40px] items-center gap-2 rounded-[8px] pr-2 font-semibold tracking-tight text-white"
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
            <span className="text-[15px] leading-none">Synapse</span>
          </Link>

          {username && (
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="synapse-press sm:hidden min-h-[40px] px-3 whitespace-nowrap rounded-[8px] border border-light/35 text-xs font-medium text-white hover:bg-white/10 disabled:opacity-60 cursor-pointer"
              title={`Signed in as ${username}`}
            >
              {loggingOut ? "Signing out…" : "Log out"}
            </button>
          )}
        </div>

        {username && (
          <nav
            aria-label="Main navigation"
            className="grid grid-cols-4 sm:flex items-center gap-1 sm:gap-1 pb-1.5 sm:pb-0 sm:rounded-[12px] sm:bg-white/5 sm:p-1 sm:border sm:border-light/15 min-w-0"
          >
            {NAV_ITEMS.map((item) => {
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`synapse-press flex min-h-[40px] sm:min-h-[34px] items-center justify-center whitespace-nowrap rounded-[8px] px-2 sm:px-3.5 text-xs sm:text-sm font-medium ${
                    active
                      ? "bg-teal text-ink"
                      : "text-white/90 hover:bg-white/10"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        )}

        <div className="hidden sm:flex items-center gap-2 shrink-0">
          {isBrain && username && (
            <span className="inline-flex min-h-[34px] items-center gap-1.5 rounded-[8px] border border-light/20 bg-white/5 px-2.5 text-xs font-medium text-white/90">
              <span className="h-2 w-2 rounded-full bg-teal synapse-live-dot" />
              Live
            </span>
          )}
          {username && (
            <button
              type="button"
              onClick={handleLogout}
              disabled={loggingOut}
              className="synapse-press min-h-[36px] whitespace-nowrap rounded-[8px] border border-light/35 px-3 text-xs sm:text-sm font-medium text-white hover:bg-white/10 disabled:opacity-60 cursor-pointer"
              title={`Signed in as ${username}`}
            >
              {loggingOut ? "Signing out…" : "Log out"}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
