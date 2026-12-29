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
      <Textarea
        id="login-cookie"
        label="教务会话 Cookie"
        description="粘贴已登录 byyt.ustb.edu.cn 的浏览器 Cookie"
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
          label: { fontSize: "12px", fontWeight: 500, color: "var(--text-secondary)", marginBottom: "2px" },
          description: { fontSize: "12px", color: "var(--text-muted)", marginBottom: "6px" },
          input: {
            fontFamily: "var(--font-mono)",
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
