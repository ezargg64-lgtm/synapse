"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AUTH_CHANGE_EVENT, notifyAuthChange } from "./types";
import { Icon, LiveIndicator, SynapseMark } from "./ui";

const NAV_ITEMS = [
  { href: "/", label: "Brain", icon: "brain" },
  { href: "/activity", label: "Activity", icon: "activity" },
  { href: "/agents", label: "Agents", icon: "agents" },
  { href: "/connect", label: "Connect", icon: "connect" },
] as const;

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

  // The login screen carries its own brand lockup; no chrome before sign-in.
  if (isLogin && !username) return null;

  const brand = (
    <Link
      href="/"
      className="synapse-press flex shrink-0 min-h-[40px] items-center gap-2.5 rounded-[8px] pr-2 text-fg"
    >
      <SynapseMark className="h-[22px] w-[22px]" />
      <span className="text-[15px] font-semibold leading-none tracking-[-0.02em]">Synapse</span>
    </Link>
  );

  const logoutButton = (compact: boolean) => (
    <button
      type="button"
      onClick={handleLogout}
      disabled={loggingOut}
      className={`ui-btn ui-btn-ghost ui-btn-sm ${compact ? "!px-2.5" : ""}`}
      title={username ? `Signed in as ${username}` : undefined}
      aria-label="Log out"
    >
      <Icon name="logout" className="h-[15px] w-[15px]" />
      <span className={compact ? "sr-only" : ""}>{loggingOut ? "Signing out…" : "Log out"}</span>
    </button>
  );

  return (
    <header
      className={
        isBrain
          ? "fixed top-0 left-0 right-0 z-40 w-full border-b border-line bg-[rgba(6,11,11,0.55)] backdrop-blur-xl backdrop-saturate-150"
          : "sticky top-0 z-30 w-full border-b border-line bg-[rgba(6,11,11,0.72)] backdrop-blur-xl backdrop-saturate-150"
      }
    >
      <div
        className={`mx-auto flex flex-col sm:flex-row sm:h-[60px] items-stretch sm:items-center justify-between gap-0 sm:gap-4 min-w-0 ${
          isBrain ? "max-w-none px-3 sm:px-5" : "max-w-6xl px-4 sm:px-6"
        }`}
      >
        <div className="flex h-14 sm:h-auto items-center justify-between gap-2 min-w-0 sm:flex-1">
          {brand}
          {username && <div className="sm:hidden">{logoutButton(true)}</div>}
        </div>

        {username && (
          <nav aria-label="Main navigation" className="pb-2.5 sm:pb-0 min-w-0">
            <div className="ui-segmented grid w-full grid-cols-4 sm:flex sm:w-auto">
              {NAV_ITEMS.map((item) => {
                const active = isActive(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className="ui-segment !min-h-[34px] sm:!px-3.5 !text-[13px]"
                  >
                    <Icon
                      name={item.icon}
                      className={`h-[15px] w-[15px] ${active ? "text-teal" : "opacity-70"}`}
                    />
                    <span className="max-[380px]:sr-only">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </nav>
        )}

        <div className="hidden sm:flex items-center justify-end gap-2 shrink-0 sm:flex-1">
          {isBrain && username && <LiveIndicator />}
          {username && (
            <span className="hidden md:inline-flex items-center gap-2 pl-1 text-xs text-fg-3">
              <span className="h-4 w-px bg-line-strong" aria-hidden="true" />
              {username}
            </span>
          )}
          {username && logoutButton(false)}
        </div>
      </div>
    </header>
  );
}
