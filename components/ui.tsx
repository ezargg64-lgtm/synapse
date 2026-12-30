import type { CSSProperties, ReactNode } from "react";
import { safeHexColor } from "./types";

/** Brand mark: three linked neurons in the locked palette. */
export function SynapseMark({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none">
      <line x1="6" y1="7" x2="18" y2="6" stroke="#7CB3AE" strokeWidth="1.6" strokeOpacity="0.8" />
      <line x1="6" y1="7" x2="12" y2="18" stroke="#7CB3AE" strokeWidth="1.6" strokeOpacity="0.8" />
      <line x1="18" y1="6" x2="12" y2="18" stroke="#24B3A7" strokeWidth="1.6" strokeOpacity="0.9" />
      <circle cx="6" cy="7" r="3.2" fill="#24B3A7" />
      <circle cx="18" cy="6" r="2.8" fill="#F2AA31" />
      <circle cx="12" cy="18" r="3" fill="#7CB3AE" />
    </svg>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0 space-y-2.5">
        <p className="ui-eyebrow">{eyebrow}</p>
        <h1 className="ui-title">{title}</h1>
        {description ? <p className="ui-subtitle">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/** Agent identity: initial on a disc tinted with the agent's signal color. */
export function AgentAvatar({
  name,
  color,
  size = "md",
}: {
  name: string;
  color?: string | null;
  size?: "sm" | "md" | "lg";
}) {
  const initial = (name.trim()[0] ?? "?").toUpperCase();
  const sizeClass = size === "sm" ? "ui-avatar-sm" : size === "lg" ? "ui-avatar-lg" : "";
  return (
    <span
      aria-hidden="true"
      className={`ui-avatar ${sizeClass}`}
      style={{ "--c": safeHexColor(color, "#7CB3AE") } as CSSProperties}
    >
      {initial}
    </span>
  );
}

const ACTION_TINT: Record<string, string> = {
  write: "#F2AA31",
  delete: "#F2AA31",
  read: "#24B3A7",
};

export function ActionBadge({ action }: { action: string }) {
  return (
    <span className="ui-badge" style={{ "--c": ACTION_TINT[action] ?? "#7CB3AE" } as CSSProperties}>
      {action}
    </span>
  );
}

export function LiveIndicator({ label = "Live" }: { label?: string }) {
  return (
    <span className="ui-pill">
      <span className="synapse-live" />
      {label}
    </span>
  );
}

type IconName = "brain" | "activity" | "agents" | "connect" | "logout" | "arrow-left" | "copy" | "check" | "reset" | "close" | "external" | "key";

const ICON_PATHS: Record<IconName, ReactNode> = {
  brain: (
    <>
      <circle cx="12" cy="12" r="2.5" />
      <circle cx="5" cy="6" r="1.8" />
      <circle cx="19" cy="7" r="1.8" />
      <circle cx="7" cy="19" r="1.8" />
      <path d="M6.4 7.2 10 10.4M17.5 8 14.2 10.8M8.3 17.7l2-3.6" />
    </>
  ),
  activity: <path d="M3 12h4l2.5-6 5 12L17 12h4" />,
  agents: (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 19a5.5 5.5 0 0 1 11 0" />
      <path d="M16 5.2a3.2 3.2 0 0 1 0 5.6M18 14.2a5.5 5.5 0 0 1 2.5 4.8" />
    </>
  ),
  connect: (
    <>
      <path d="M9 7V3M15 7V3" />
      <path d="M6.5 7h11v4a5.5 5.5 0 0 1-11 0V7Z" />
      <path d="M12 16.5V21" />
    </>
  ),
  logout: (
    <>
      <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" />
      <path d="M10 16l-4-4 4-4M6 12h10" />
    </>
  ),
  "arrow-left": <path d="M19 12H5M11 6l-6 6 6 6" />,
  copy: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2.5" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </>
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  reset: (
    <>
      <path d="M4 12a8 8 0 1 0 2.4-5.7" />
      <path d="M4 4v4.5h4.5" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6 6 18" />,
  external: (
    <>
      <path d="M14 4h6v6M20 4l-9 9" />
      <path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
    </>
  ),
  key: (
    <>
      <circle cx="8" cy="15" r="4" />
      <path d="m11 12 8-8M16 7l2.5 2.5M14 9l2 2" />
    </>
  ),
};

export function Icon({ name, className = "h-4 w-4" }: { name: IconName; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {ICON_PATHS[name]}
    </svg>
  );
}
