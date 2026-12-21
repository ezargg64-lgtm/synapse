"use client";

import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { isValidSlug, slugify } from "@/lib/wikilinks";

const WIKILINK_RE = /\[\[([^\[\]|\n]+)(?:\|([^\[\]\n]*))?\]\]/g;

/**
 * Convert [[slug]] and [[slug|label]] to internal Markdown links [label](/notes/slug)
 * while leaving fenced code blocks and inline code spans untouched.
 */
function transformWikilinks(markdown: string): string {
  // Split out fenced code blocks first
  const fenceParts = markdown.split(/(```[\s\S]*?```)/g);
  return fenceParts
    .map((part, i) => {
      if (i % 2 === 1) return part; // fenced code block
      // Split out inline code spans
      const inlineParts = part.split(/(`[^`\n]*`)/g);
      return inlineParts
        .map((seg, j) => {
          if (j % 2 === 1) return seg; // inline code
          return seg.replace(WIKILINK_RE, (full, rawTarget: string, rawLabel?: string) => {
            const target = rawTarget.trim();
            const slug = isValidSlug(target) ? target : slugify(target);
            if (!isValidSlug(slug)) return full;
            const label = rawLabel?.trim() || target;
            const safeLabel = label.replace(/([\[\]])/g, "\\$1");
            return `[${safeLabel}](/notes/${encodeURIComponent(slug)})`;
          });
        })
        .join("");
    })
    .join("");
}

function isSafeHref(href: string | undefined): boolean {
  if (!href) return false;
  if (href.startsWith("/") && !href.startsWith("//")) return true;
  if (href.startsWith("#")) return true;
  try {
    const parsed = new URL(href);
    return parsed.protocol === "https:" || parsed.protocol === "http:" || parsed.protocol === "mailto:";
  } catch {
    return false;
  }
}

export default function MarkdownView({ content }: { content: string }) {
  const transformed = transformWikilinks(content);

  return (
    <div className="synapse-md">
      {/* No rehype-raw: raw HTML is intentionally escaped to prevent XSS */}
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => {
            if (!isSafeHref(href)) {
              return <span>{children}</span>;
            }
            if (href && href.startsWith("/notes/")) {
              return (
                <Link
                  href={href}
                  className="font-medium text-dark bg-teal/20 hover:bg-teal/40 rounded px-1 py-0.5 underline decoration-teal underline-offset-2 transition-colors duration-200 ease-out"
                >
                  {children}
                </Link>
              );
            }
            if (href && href.startsWith("/")) {
              return (
                <Link
                  href={href}
                  className="font-medium text-dark underline decoration-teal underline-offset-2 hover:opacity-80"
                >
                  {children}
                </Link>
              );
            }
            return (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-dark underline decoration-accent underline-offset-2 hover:opacity-80"
              >
                {children}
              </a>
            );
          },
        }}
      >
        {transformed}
      </ReactMarkdown>
    </div>
  );
}
