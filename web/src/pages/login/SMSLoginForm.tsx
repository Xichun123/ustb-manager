import { Button } from "../../components/ui/button";
import type { SMSLoginState } from "./useSMSLogin";

export function SMSLoginForm({ sms }: { sms: SMSLoginState }) {
  const { challenge, busy, cooldownSec } = sms;
  return (
    <form
      className="space-y-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        void sms.verify();
      }}
    >
      <div>
        <label
          htmlFor="login-phone"
          className="block text-xs font-medium text-[var(--text-secondary)]"
        >
          绑定手机号
        </label>
        <input
          id="login-phone"
          type="tel"
          autoComplete="tel"
          enterKeyHint="next"
          value={sms.phone}
          onChange={(e) => sms.setPhone(e.target.value)}
          placeholder="输入统一认证绑定手机号"
          className="ui-input mt-1.5 w-full px-3.5 py-2"
        />
      </div>

      {!challenge && !busy && (
        <button
          type="button"
          className="min-h-10 text-sm text-[var(--brand-ink)]"
          onClick={() => void sms.loadPuzzle()}
        >
          重新加载拼图
        </button>
      )}
      {challenge && (
        <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 p-3">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>拖动滑块对齐缺口后发送短信</span>
            <button
              type="button"
              onClick={() => void sms.loadPuzzle()}
              disabled={busy}
              className="min-h-9 shrink-0 font-medium text-[var(--brand-ink)] hover:underline"
            >
              换一张
            </button>
          </div>
          <div
            ref={sms.puzzleBoxRef}
            className="relative h-32 w-full overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
          >
            <img
              ref={sms.bgImgRef}
              src={challenge.originalImageBase64}
              alt="拼图背景"
              onLoad={sms.syncSliderBounds}
              className="block h-full w-full object-fill select-none"
            />
            <img
              ref={sms.jigsawImgRef}
              src={challenge.jigsawImageBase64}
              alt="拼图滑块"
              onLoad={sms.syncSliderBounds}
              style={{ transform: `translateX(${sms.sliderX}px)` }}
              className="pointer-events-none absolute top-0 left-0 h-full w-auto select-none"
            />
          </div>
          <input
            type="range"
            aria-label="拼图滑块位置"
            min={0}
            max={sms.maxSliderX}
            value={Math.min(sms.sliderX, sms.maxSliderX)}
            onChange={(e) => sms.setSliderX(Number(e.target.value))}
            className="h-8 w-full cursor-pointer accent-[var(--brand)]"
          />
          <Button
            type="button"
            variant="secondary"
            onClick={() => void sms.sendCode()}
            disabled={busy || cooldownSec > 0}
            className="w-full"
          >
            {cooldownSec > 0
              ? `重新发送验证码（${cooldownSec}s）`
              : sms.sent
                ? "重新发送验证码"
                : "完成拼图并发送验证码"}
          </Button>
        </div>
      )}

      <div>
        <label
          htmlFor="login-sms-code"
          className="block text-xs font-medium text-[var(--text-secondary)]"
        >
          短信验证码
        </label>
        <input
          id="login-sms-code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          enterKeyHint="done"
          value={sms.code}
          onChange={(e) => sms.setCode(e.target.value)}
          placeholder="输入 6 位短信验证码"
          className="ui-input mt-1.5 w-full px-3.5 py-2 tabular-nums"
        />
      </div>

      <Button type="submit" size="lg" disabled={busy || !sms.code.trim()} className="w-full">
        登录教务系统
      </Button>
    </form>
  );
}
