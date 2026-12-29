import { TextInput } from "@mantine/core";
import { Button } from "../../components/ui/button";
import type { SMSLoginState } from "./useSMSLogin";

export function SMSLoginForm({ sms }: { sms: SMSLoginState }) {
  const { challenge, busy, cooldownSec } = sms;
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        void sms.verify();
      }}
    >
      <TextInput
        id="login-phone"
        label="绑定手机号"
        type="tel"
        autoComplete="tel"
        enterKeyHint="next"
        radius="lg"
        size="sm"
        value={sms.phone}
        onChange={(e) => sms.setPhone(e.currentTarget.value)}
        placeholder="输入统一认证绑定手机号"
        styles={{
          label: { fontSize: "12px", fontWeight: 500, color: "var(--text-secondary)", marginBottom: "4px" },
        }}
      />

      {!challenge && !busy && (
        <Button variant="link" size="sm" onClick={() => void sms.loadPuzzle()}>
          重新加载拼图
        </Button>
      )}

      {challenge && (
        <div className="space-y-2 rounded-2xl bg-[var(--bg-subtle)]/70 p-3">
          <div className="flex items-center justify-between gap-2 text-xs leading-5 text-[var(--text-secondary)]">
            <span>拖动滑块对齐缺口后发送短信</span>
            <button
              type="button"
              onClick={() => void sms.loadPuzzle()}
              disabled={busy}
              className="-my-2 -mr-2 inline-flex min-h-11 shrink-0 items-center px-2 font-medium text-[var(--brand-ink)] hover:underline md:my-0 md:mr-0 md:min-h-0 md:px-0 md:py-0.5"
            >
              换一张
            </button>
          </div>
          <div
            className="mx-auto w-full space-y-1.5"
            style={{ maxWidth: `calc(124px * ${sms.puzzleAspect})` }}
          >
            <div
              ref={sms.puzzleBoxRef}
              className="relative w-full overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
            >
              <img
                ref={sms.bgImgRef}
                src={challenge.originalImageBase64}
                alt="拼图背景"
                onLoad={sms.syncSliderBounds}
                className="block h-auto w-full select-none"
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
              className="h-11 w-full cursor-pointer accent-[var(--brand)] md:h-6"
            />
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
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

      <TextInput
        id="login-sms-code"
        label="短信验证码"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        enterKeyHint="done"
        radius="lg"
        size="sm"
        value={sms.code}
        onChange={(e) => sms.setCode(e.currentTarget.value)}
        placeholder="6 位验证码"
        styles={{
          label: { fontSize: "12px", fontWeight: 500, color: "var(--text-secondary)", marginBottom: "4px" },
          input: { fontVariantNumeric: "tabular-nums" },
        }}
      />

      <Button
        type="submit"
        size="lg"
        disabled={busy || !sms.code.trim()}
        className="w-full"
      >
        登录教务系统
      </Button>
    </form>
  );
}
