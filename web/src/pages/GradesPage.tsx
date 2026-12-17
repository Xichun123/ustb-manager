import { useCallback, useEffect, useState } from "react";
import {
  api,
  type GradeComponent,
  type GradePage,
  type GradeSummary,
  type TermOption,
} from "../lib/transport";
import { Badge, Card, EmptyState, ErrorBanner, MetricTile, Modal } from "../components/UI";

export function GradesPage({ onSessionExpired }: { onSessionExpired: () => void }) {
  const [terms, setTerms] = useState<TermOption[]>([]);
  const [termCode, setTermCode] = useState("");
  const [keyword, setKeyword] = useState("");
  const [summary, setSummary] = useState<GradeSummary | null>(null);
  const [page, setPage] = useState<GradePage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [detailCourse, setDetailCourse] = useState<{
    name: string;
    components: GradeComponent[] | null;
    error?: string;
    loading: boolean;
  } | null>(null);

  useEffect(() => {
    void api.getTerms().then(setTerms).catch(() => {});
    void api.getGradeSummary().then(setSummary).catch(() => {});
  }, []);

  const loadGrades = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const selected = terms.find((t) => t.code === termCode);
      const res = await api.getGrades(
        selected?.year ?? "",
        selected?.semester ?? "",
        keyword.trim(),
        1,
        100
      );
      setPage(res);
    } catch (e: unknown) {
      const err = e as { isSessionExpired?: boolean; message?: string };
      if (err?.isSessionExpired) {
        onSessionExpired();
        return;
      }
      setError(err?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }, [termCode, terms, keyword, onSessionExpired]);

  useEffect(() => {
    void loadGrades();
  }, [loadGrades]);

  const openComponents = async (taskId: string, gradeId: string, courseName: string) => {
    setDetailCourse({ name: courseName, components: null, loading: true });
    try {
      const comps = await api.getGradeComponents(taskId, gradeId);
      setDetailCourse({ name: courseName, components: comps, loading: false });
    } catch (e) {
      setDetailCourse({
        name: courseName,
        components: [],
        error: e instanceof Error ? e.message : String(e),
        loading: false,
      });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">成绩查询</h1>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          绩点严格遵循教务系统官方口径，点击单科可查看评分组成明细
        </p>
      </div>

      {summary && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MetricTile
            label="官方 GPA"
            value={summary.officialGpa != null ? summary.officialGpa.toFixed(2) : "教务暂未公布"}
            accent={summary.officialGpa != null}
          />
          <MetricTile
            label="专业排名"
            value={
              summary.officialRank != null
                ? summary.rankTotal
                  ? `${summary.officialRank} / ${summary.rankTotal}`
                  : `${summary.officialRank}`
                : "—"
            }
          />
          <MetricTile label="已获学分" value={summary.earnedCredits.toFixed(1)} />
          <MetricTile
            label="通过 / 未通过"
            value={`${summary.passedCourses} / ${summary.failedCourses}`}
          />
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <select
          name="gradeTerm"
          aria-label="筛选成绩学期"
          value={termCode}
          onChange={(e) => setTermCode(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium outline-none dark:border-slate-700 dark:bg-slate-900"
        >
          <option value="">全部学期</option>
          {terms.map((t) => (
            <option key={t.code} value={t.code}>
              {t.name}
            </option>
          ))}
        </select>

        <input
          name="gradeKeyword"
          aria-label="搜索课程名或代码"
          type="search"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          placeholder="搜索课程名称"
          className="min-w-[180px] flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900"
        />
      </div>

      {error && <ErrorBanner message={error} onRetry={loadGrades} />}

      <Card className="p-0 overflow-hidden">
        {loading ? (
          <div className="py-12 text-center text-xs text-slate-400">正在加载成绩…</div>
        ) : !page || page.items.length === 0 ? (
          <div className="p-5">
            <EmptyState title="暂无符合条件的成绩记录" />
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {page.items.map((item) => (
              <button
                key={item.id || `${item.term}-${item.courseCode}`}
                type="button"
                onClick={() => openComponents(item.taskId, item.id, item.courseName)}
                className="flex w-full items-center justify-between gap-4 px-4 py-3.5 text-left transition hover:bg-slate-50/90 dark:hover:bg-slate-800/40"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium">{item.courseName}</span>
                    {item.courseNature && <Badge>{item.courseNature}</Badge>}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400 tabular-nums">
                    <span>{item.term}</span>
                    <span>·</span>
                    <span>{item.credit.toFixed(1)} 学分</span>
                    {item.rank != null && (
                      <>
                        <span>·</span>
                        <span>
                          单科排名 {item.rank}
                          {item.rankTotal ? `/${item.rankTotal}` : ""}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <div
                    className={`text-lg font-semibold ${
                      item.passed === false
                        ? "text-rose-600 dark:text-rose-400"
                        : "text-slate-900 dark:text-slate-100"
                    }`}
                  >
                    {item.score || "—"}
                  </div>
                  <div className="text-[11px] text-slate-400">{item.examAttempt || "成绩"}</div>
                </div>
              </button>
            ))}
          </div>
        )}
      </Card>

      {detailCourse && (
        <Modal onClose={() => setDetailCourse(null)} className="w-full max-w-sm">
          <h3 className="text-base font-semibold">{detailCourse.name}</h3>
          <p className="mt-0.5 text-xs text-slate-400">评分组成明细</p>

          <div className="mt-4 max-h-[60vh] overflow-y-auto overscroll-contain">
            {detailCourse.loading ? (
              <div className="py-6 text-center text-xs text-slate-400">正在查询…</div>
            ) : detailCourse.error ? (
              <ErrorBanner message={detailCourse.error} />
            ) : !detailCourse.components || detailCourse.components.length === 0 ? (
              <EmptyState title="暂无评分组成明细" />
            ) : (
              <div className="space-y-2">
                {detailCourse.components.map((c, idx) => (
                  <div
                    key={`${c.name}-${idx}`}
                    className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm dark:bg-slate-900"
                  >
                    <div>
                      <div className="font-medium">{c.name || "分项"}</div>
                      {c.weight != null && (
                        <div className="text-xs text-slate-400 tabular-nums">
                          占比 {c.weight}%
                        </div>
                      )}
                    </div>
                    <div className="font-semibold tabular-nums">
                      {c.score ?? "—"}
                      {c.maxScore != null && (
                        <span className="text-xs font-normal text-slate-400">
                          {" "}
                          / {c.maxScore}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setDetailCourse(null)}
            className="mt-5 w-full rounded-xl bg-slate-900 py-2 text-xs font-medium text-white dark:bg-slate-100 dark:text-slate-900"
          >
            关闭
          </button>
        </Modal>
      )}
    </div>
  );
}
