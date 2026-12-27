import { Textarea } from "@mantine/core";
import { Button } from "../../components/ui/button";
import type { CookieLoginState } from "./useCookieLogin";

export function CookieLoginForm({ cookie }: { cookie: CookieLoginState }) {
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void cookie.submit();
      }}
    >
      <div className="rounded-2xl bg-[var(--bg-subtle)]/80 px-3.5 py-2.5 text-xs leading-relaxed text-[var(--text-secondary)]">
        从已登录的{" "}
        <code className="font-mono font-semibold text-[var(--text-primary)]">byyt.ustb.edu.cn</code>{" "}
        浏览器会话复制 Cookie，然后粘贴到下方。
      </div>

      <Textarea
        id="login-cookie"
        label="教务会话 Cookie"
        rows={4}
        radius="lg"
        value={cookie.text}
        onChange={(e) => cookie.setText(e.currentTarget.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            void cookie.submit();
          }
        }}
        placeholder="SESSION=…"
        styles={{
          label: { fontSize: "12px", fontWeight: 500, color: "var(--text-secondary)", marginBottom: "6px" },
          input: {
            fontFamily: 'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Monaco, Consolas, monospace',
            fontSize: "12px",
            lineHeight: 1.6,
            resize: "none",
          },
        }}
      />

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
