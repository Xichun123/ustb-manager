import { useEffect, useMemo, useState } from "react";
import { Paper } from "@mantine/core";
import { Button } from "../components/ui/button";
import { EmptyState } from "../components/UI";
import {
  filterAndSortCourses,
  groupCourses,
  type SelectionSortMode,
} from "../lib/selection";
import type { SelectionCoursePage } from "../lib/transport";
import {
  CourseRow,
  SelectionChevron,
  type SelectionRowActions,
} from "./selection/CourseRow";
import type { CourseHistoryState } from "./selection/useSelectionHistory";

export type { CourseHistoryState };

const LABELS = { pending: "待选课程", selected: "本次已选", passed: "已修通过" } as const;
const DEFERRED_ROW_START = 12;

export function SelectionResults({
  courses,
  searching,
  onlyAvailable = false,
  sort = "default",
  onResetAvailableOnly,
  history,
  ...actions
}: SelectionRowActions & {
  courses: SelectionCoursePage;
  searching: boolean;
  onlyAvailable?: boolean;
  sort?: SelectionSortMode;
  onResetAvailableOnly?: () => void;
  history: CourseHistoryState;
}) {
  const processedItems = useMemo(
    () => filterAndSortCourses(courses.items, { onlyAvailable, sort }),
    [courses.items, onlyAvailable, sort]
  );
  const groups = useMemo(() => groupCourses(processedItems), [processedItems]);

  const [expanded, setExpanded] = useState({
    pending: true,
    selected: searching,
    passed: searching,
  });

  useEffect(() => {
    setExpanded({
      pending: true,
      selected: searching,
      passed: searching,
    });
  }, [searching]);

  const paged = courses.total > courses.pageSize;
  const filteredOutCount = courses.items.length - processedItems.length;

  if (processedItems.length === 0 && onlyAvailable && courses.items.length > 0) {
    return (
      <EmptyState
        title="本页暂无有余量的课程"
        detail={`已隐藏本页 ${filteredOutCount} 门已满课程`}
        action={
          onResetAvailableOnly && (
            <Button variant="outline" size="sm" onClick={onResetAvailableOnly}>
              显示全部课程
            </Button>
          )
        }
      />
    );
  }

  return (
    <>
      {(paged || filteredOutCount > 0) && (
        <p className="px-1 text-xs text-[var(--text-muted)] tabular-nums">
          {[
            paged ? `共 ${courses.total} 条，以下按本页课程分组` : "",
            filteredOutCount > 0 ? `已隐藏 ${filteredOutCount} 门已满课程` : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
      {!groups.pending.length && !searching && (
        <p className="px-1 text-sm text-[var(--text-secondary)]">
          {paged ? "本页" : "当前筛选条件下"}没有待选课程，可展开下方分组查看。
        </p>
      )}
      {(["pending", "selected", "passed"] as const).map((kind) => {
        const rows = groups[kind];
        if (!rows.length) return null;
        const open = expanded[kind];
        return (
          <Paper
            component="section"
            key={kind}
            data-apple-card="true"
            radius={20}
            className="overflow-hidden"
          >
            <h2>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => {
                  setExpanded((prev) => ({ ...prev, [kind]: !prev[kind] }));
                  if (kind === "passed" && !open && rows.some((c) => c.courseCode)) {
                    history.load();
                  }
                }}
                className="flex min-h-13 w-full items-center gap-2 px-4 py-3 text-left text-sm font-semibold text-[var(--text-primary)] transition-colors duration-150 ease-out hover:bg-[var(--bg-subtle)]/60 sm:px-6"
              >
                <span>{LABELS[kind]}</span>
                <span className="text-xs font-normal text-[var(--text-muted)] tabular-nums">
                  · {rows.length} 门
                </span>
                <span className="ml-auto">
                  <SelectionChevron open={open} />
                </span>
              </button>
            </h2>
            {open && (
              <ul className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] px-4 sm:px-6">
                {rows.map((c, index) => (
                  <CourseRow
                    key={
                      c.actionId
                        ? `${c.actionId}:${c.courseCode}`
                        : `${c.courseCode}:${c.courseName}:${index}`
                    }
                    course={c}
                    completed={kind === "passed"}
                    deferred={index >= DEFERRED_ROW_START}
                    history={history}
                    onManage={actions.onManage}
                    onSessionExpired={actions.onSessionExpired}
                    onPreflight={actions.onPreflight}
                    onSelect={actions.onSelect}
                  />
                ))}
              </ul>
            )}
          </Paper>
        );
      })}
    </>
  );
}
