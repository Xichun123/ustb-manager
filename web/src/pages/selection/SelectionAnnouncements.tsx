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
      className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-card"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-10 w-full items-center gap-2 px-3.5 py-2 text-left text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
      >
        <span className="shrink-0 font-semibold text-[var(--brand-ink)]">
          选课通知（{announcements.length} 条）
        </span>
        {!open && firstTitle && (
          <span className="min-w-0 flex-1 truncate text-[var(--text-muted)]">{firstTitle}</span>
        )}
        <IconChevronDown
          size={15}
          className={`ml-auto shrink-0 text-[var(--text-muted)] transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <ul className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] px-3.5">
          {announcements.map((item, idx) => (
            <li key={`${item.title}-${idx}`} className="space-y-1 py-2.5 text-xs">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <strong className="font-semibold text-[var(--text-primary)]">
                  {item.title || "选课通知"}
                </strong>
                {item.time && (
                  <span className="shrink-0 text-[var(--text-muted)] tabular-nums">
                    {item.time}
                  </span>
                )}
              </div>
              {item.content && (
                <p className="whitespace-pre-wrap leading-relaxed text-[var(--text-secondary)]">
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
