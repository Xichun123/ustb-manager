import { Button } from "../../components/ui/button";
import type { CookieLoginState } from "./useCookieLogin";

export function CookieLoginForm({ cookie }: { cookie: CookieLoginState }) {
  return (
    <form
      className="space-y-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        void cookie.submit();
      }}
    >
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/80 px-3.5 py-2.5 text-xs leading-relaxed text-[var(--text-secondary)]">
        从已登录的{" "}
        <code className="font-mono font-medium text-[var(--text-primary)]">byyt.ustb.edu.cn</code>{" "}
        浏览器会话复制 Cookie，然后粘贴到下方。
      </div>
      <div>
        <label
          htmlFor="login-cookie"
          className="block text-xs font-medium text-[var(--text-secondary)]"
        >
          教务会话 Cookie
        </label>
        <textarea
          id="login-cookie"
          rows={5}
          value={cookie.text}
          onChange={(e) => cookie.setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              void cookie.submit();
            }
          }}
          placeholder="SESSION=…"
          className="ui-input mt-1.5 w-full resize-none p-3 font-mono text-xs leading-relaxed"
        />
      </div>
      <Button
        type="submit"
        size="lg"
        disabled={cookie.busy || !cookie.text.trim()}
        className="w-full"
      >
        {cookie.busy ? "校验中…" : "验证并登录"}
      </Button>
    </form>
  );
}
