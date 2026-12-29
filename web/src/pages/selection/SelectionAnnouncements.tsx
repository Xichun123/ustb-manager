import { useState } from "react";
import type { SelectionAnnouncement } from "../../lib/transport";
import { IconChevronDown } from "../../components/Icons";

export function SelectionAnnouncements({
  announcements,
}: {
  announcements: readonly SelectionAnnouncement[];
}) {
  const [open, setOpen] = useState(false);

  if (announcements.length === 0) return null;

  const firstTitle = announcements[0]?.title?.trim();

  return (
    <section
      aria-label="选课通知"
      className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/80"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 w-full items-center gap-2.5 px-4 py-2 text-left text-xs font-medium text-[var(--text-secondary)] transition-colors duration-150 ease-out hover:bg-[var(--bg-hover)]/60 hover:text-[var(--text-primary)] sm:px-5"
      >
        <span className="shrink-0 font-semibold text-[var(--brand-ink)]">
          选课通知（{announcements.length} 条）
        </span>
        {!open && firstTitle && (
          <span className="min-w-0 flex-1 truncate text-[var(--text-muted)]">{firstTitle}</span>
        )}
        <IconChevronDown
          size={15}
          className={`ml-auto shrink-0 text-[var(--text-muted)] transition-transform duration-150 ease-out ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <ul className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] px-4 wrap-anywhere sm:px-5">
          {announcements.map((item, idx) => (
            <li key={`${item.title}-${idx}`} className="space-y-1 py-3 text-xs">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <strong className="font-semibold text-[var(--text-primary)] wrap-anywhere">
                  {item.title || "选课通知"}
                </strong>
                {item.time && (
                  <span className="shrink-0 text-[var(--text-muted)] tabular-nums">
                    {item.time}
                  </span>
                )}
              </div>
              {item.content && (
                <p className="whitespace-pre-wrap leading-relaxed text-[var(--text-secondary)] wrap-anywhere">
                  {item.content}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
