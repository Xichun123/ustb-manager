import { Badge } from "../../components/UI";
import { IconChevronRight } from "../../components/Icons";
import { gradeKey, scoreToneClass } from "../../lib/grades";
import { termLabel } from "../../lib/schedule";
import type { GradeItem } from "../../lib/transport";

// Rows past this index render lazily (content-visibility) to keep long lists fast.
const DEFERRED_ROW_INDEX = 12;

interface GradeRowsProps {
  rows: GradeItem[];
  activeId?: string;
  onPick: (id: string) => void;
}

function rankText(item: GradeItem) {
  return item.rankTotal != null && item.rankTotal > 0 ? ` / ${item.rankTotal}` : "";
}

function GradeTable({ rows, activeId, onPick }: GradeRowsProps) {
  return (
    <div className="overflow-x-auto">
      <table className="grades-table w-full border-collapse text-left text-sm [&_th]:whitespace-nowrap">
        <thead>
          <tr className="border-b border-[var(--border-subtle)] text-xs font-medium text-[var(--text-muted)]">
            <th className="py-2.5 pl-5 pr-3 font-medium">课程名称</th>
            <th className="px-3 py-2.5 font-medium">性质</th>
            <th className="px-3 py-2.5 text-right font-medium">学分</th>
            <th className="px-3 py-2.5 text-right font-medium">单科排名</th>
            <th className="py-2.5 pl-3 pr-5 text-right font-medium">总评成绩</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border-subtle)]">
          {rows.map((item) => {
            const rowId = gradeKey(item);
            const isActive = activeId === rowId;
            return (
              <tr
                key={rowId}
                onClick={() => onPick(rowId)}
                className={`cursor-pointer transition-colors duration-150 ${
                  isActive ? "bg-[var(--brand-soft)]" : "hover:bg-[var(--bg-hover)]"
                }`}
              >
                <td className="py-3 pl-5 pr-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-expanded={isActive}
                      aria-label={[
                        item.courseName,
                        item.rank
                          ? `单科排名 ${item.rank}${item.rankTotal ? ` / ${item.rankTotal}` : ""}`
                          : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      className={`text-left ${
                        isActive
                          ? "font-semibold text-[var(--brand-ink)]"
                          : "font-medium text-[var(--text-primary)]"
                      }`}
                    >
                      {item.courseName}
                    </button>
                    {item.passed === false && <Badge tone="rose">未通过</Badge>}
                  </div>
                  {item.courseCode && (
                    <div className="mt-1 text-xs text-muted-foreground">
                      {item.courseCode}
                      {item.examAttempt ? ` · ${item.examAttempt}` : ""}
                    </div>
                  )}
                </td>
                <td className="px-3 py-3 text-xs text-[var(--text-secondary)]">
                  <span className="inline-block w-max max-w-24">{item.courseNature || "—"}</span>
                </td>
                <td className="px-3 py-3 text-right text-xs text-[var(--text-secondary)] tabular-nums">
                  {item.credit.toFixed(1)}
                </td>
                <td className="px-3 py-3 text-right text-xs whitespace-nowrap text-[var(--text-secondary)] tabular-nums">
                  {item.rank != null && item.rank > 0 ? `单科排名 ${item.rank}${rankText(item)}` : "—"}
                </td>
                <td className="py-3 pl-3 pr-5 text-right tabular-nums">
                  <span
                    className={`text-base font-semibold ${scoreToneClass(item.score, item.passed)}`}
                  >
                    {item.score || "—"}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function GradeList({
  rows,
  activeId,
  onPick,
  startIndex,
}: GradeRowsProps & { startIndex: number }) {
  return (
    <div className="divide-y divide-[var(--border-subtle)]">
      {rows.map((item, idx) => {
        const rowId = gradeKey(item);
        const isActive = activeId === rowId;
        const deferred = startIndex + idx >= DEFERRED_ROW_INDEX;
        return (
          <button
            key={rowId}
            type="button"
            onClick={() => onPick(rowId)}
            className={`group flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-[background-color] duration-150 ${
              isActive ? "bg-[var(--brand-soft)]" : "hover:bg-[var(--bg-hover)]"
            } ${deferred ? "list-row-deferred" : ""}`}
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`break-words text-sm font-semibold ${
                    isActive ? "text-[var(--brand-ink)]" : "text-[var(--text-primary)]"
                  }`}
                >
                  {item.courseName}
                </span>
                {item.passed === false && <Badge tone="rose">未通过</Badge>}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                {item.courseNature && <span>{item.courseNature}</span>}
                {item.courseNature && <span aria-hidden="true">·</span>}
                <span>{item.credit.toFixed(1)} 学分</span>
                {item.rank != null && item.rank > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-[var(--text-secondary)]">
                      单科排名 {item.rank}
                      {rankText(item)}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <div className="text-right tabular-nums">
                <div
                  className={`text-lg font-semibold leading-tight ${scoreToneClass(
                    item.score,
                    item.passed
                  )}`}
                >
                  {item.score || "—"}
                </div>
              </div>
              <IconChevronRight
                size={16}
                className={isActive ? "text-[var(--brand-ink)]" : "text-[var(--text-muted)]"}
              />
            </div>
          </button>
        );
      })}
    </div>
  );
}

export function GradeTermSection({
  termKey,
  rows,
  startIndex,
  tableView,
  showPageScope,
  activeId,
  onPick,
}: GradeRowsProps & {
  termKey: string;
  // Index of this section's first row across all sections on the page.
  startIndex: number;
  tableView: boolean;
  showPageScope: boolean;
}) {
  const termCredits = rows.reduce((s, r) => s + r.credit, 0);
  return (
    <section
      className={`border-b border-[var(--border-subtle)] last:border-b-0 ${
        tableView && startIndex >= DEFERRED_ROW_INDEX ? "list-row-deferred" : ""
      }`}
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/75 px-4 py-2 text-xs font-medium text-[var(--text-secondary)] sm:px-5">
        <span>{termLabel(termKey)}</span>
        <span className="tabular-nums text-[var(--text-muted)]">
          {showPageScope && "本页 "}
          {rows.length} 门 · {termCredits.toFixed(1)} 学分
        </span>
      </div>

      {tableView ? (
        <GradeTable rows={rows} activeId={activeId} onPick={onPick} />
      ) : (
        <GradeList rows={rows} activeId={activeId} onPick={onPick} startIndex={startIndex} />
      )}
    </section>
  );
}
