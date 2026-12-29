import { Table } from "@mantine/core";
import { Badge } from "../../components/UI";
import { IconChevronRight } from "../../components/Icons";
import { gradeKey, scoreToneClass } from "../../lib/grades";
import { termLabel } from "../../lib/schedule";
import type { GradeItem } from "../../lib/transport";
import { cn } from "../../lib/utils";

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
      <Table
        horizontalSpacing="md"
        verticalSpacing="sm"
        tabularNums
        className="grades-table w-full text-left text-sm [&_th]:whitespace-nowrap"
      >
        <Table.Thead>
          <Table.Tr className="border-b border-[var(--border-subtle)] text-xs font-medium text-[var(--text-muted)]">
            <Table.Th className="py-2.5 pl-5 pr-3 font-medium">课程名称</Table.Th>
            <Table.Th className="px-3 py-2.5 font-medium">性质</Table.Th>
            <Table.Th className="px-3 py-2.5 text-right font-medium">学分</Table.Th>
            <Table.Th className="px-3 py-2.5 text-right font-medium">单科排名</Table.Th>
            <Table.Th className="py-2.5 pl-3 pr-5 text-right font-medium">总评成绩</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody className="divide-y divide-[var(--border-subtle)]">
          {rows.map((item) => {
            const rowId = gradeKey(item);
            const isActive = activeId === rowId;
            return (
              <Table.Tr
                key={rowId}
                onClick={() => onPick(rowId)}
                className={cn(
                  "group cursor-pointer transition-colors duration-150 ease-out",
                  isActive ? "bg-[var(--brand-soft)]" : "hover:bg-[var(--bg-subtle)]/75"
                )}
              >
                <Table.Td className="py-3.5 pl-5 pr-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-expanded={isActive}
                      onClick={(e) => {
                        e.stopPropagation();
                        onPick(rowId);
                      }}
                      aria-label={[
                        item.courseName,
                        item.rank
                          ? `单科排名 ${item.rank}${item.rankTotal ? ` / ${item.rankTotal}` : ""}`
                          : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      className={cn(
                        "text-left",
                        isActive
                          ? "font-semibold text-[var(--brand-ink)]"
                          : "font-medium text-[var(--text-primary)]"
                      )}
                    >
                      {item.courseName}
                    </button>
                    {item.passed === false && <Badge tone="rose">未通过</Badge>}
                  </div>
                  {item.courseCode && (
                    <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                      {item.courseCode}
                      {item.examAttempt ? ` · ${item.examAttempt}` : ""}
                    </div>
                  )}
                </Table.Td>
                <Table.Td className="px-3 py-3.5 text-xs text-[var(--text-secondary)]">
                  <span className="inline-block w-max max-w-24">{item.courseNature || "—"}</span>
                </Table.Td>
                <Table.Td className="px-3 py-3.5 text-right text-xs text-[var(--text-secondary)] tabular-nums">
                  {item.credit.toFixed(1)}
                </Table.Td>
                <Table.Td className="px-3 py-3.5 text-right text-xs whitespace-nowrap text-[var(--text-secondary)] tabular-nums">
                  {item.rank != null && item.rank > 0 ? (
                    <span className="relative inline-block">
                      <span className="sr-only">单科排名 </span>
                      {item.rank}
                      {rankText(item)}
                    </span>
                  ) : (
                    "—"
                  )}
                </Table.Td>
                <Table.Td className="py-3.5 pl-3 pr-5 text-right tabular-nums">
                  <span className="inline-flex items-center justify-end gap-1.5">
                    <span
                      className={`text-base font-semibold ${scoreToneClass(item.score, item.passed)}`}
                    >
                      {item.score || "—"}
                    </span>
                    <IconChevronRight
                      size={15}
                      aria-hidden="true"
                      className={cn(
                        "shrink-0 transition-[opacity,transform,color] duration-150 ease-out",
                        isActive
                          ? "text-[var(--brand-ink)] opacity-100"
                          : "text-[var(--text-muted)] opacity-0 group-hover:translate-x-0.5 group-hover:opacity-100"
                      )}
                    />
                  </span>
                </Table.Td>
              </Table.Tr>
            );
          })}
        </Table.Tbody>
      </Table>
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
            className={cn(
              "group flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors duration-150 ease-out",
              isActive ? "bg-[var(--brand-soft)]" : "hover:bg-[var(--bg-subtle)]/75",
              deferred && "list-row-deferred"
            )}
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    "break-words text-sm font-semibold",
                    isActive ? "text-[var(--brand-ink)]" : "text-[var(--text-primary)]"
                  )}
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
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-subtle)]/55 px-4 py-2.5 text-xs font-medium text-[var(--text-secondary)] sm:px-5">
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
