import { useState } from "react";
import type { WifiLoginChallenge } from "../../lib/transport";
import { canUseSavedPassword, type WifiChannel } from "../../lib/wifi";
import { Badge, Card } from "../../components/UI";
import { Button } from "../../components/ui/button";
import { IconEye, IconEyeOff } from "../../components/Icons";

export interface WifiLoginCardProps {
  preferMode: WifiChannel;
  account: string;
  password: string;
  captcha: string;
  remember: boolean;
  wifiSaved: boolean;
  savedAccount: string;
  runtimeMode: "client-direct" | "web-server" | "";
  challenge: WifiLoginChallenge | null;
  challengeLoading: boolean;
  submitting: boolean;
  onModeChange: (mode: WifiChannel) => void;
  onAccountChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onCaptchaChange: (value: string) => void;
  onRememberChange: (value: boolean) => void;
  onRefreshCaptcha: () => void;
  onForgetSaved: () => void;
  onSubmit: () => void;
}

export function WifiLoginCard({
  preferMode,
  account,
  password,
  captcha,
  remember,
  wifiSaved,
  savedAccount,
  runtimeMode,
  challenge,
  challengeLoading,
  submitting,
  onModeChange,
  onAccountChange,
  onPasswordChange,
  onCaptchaChange,
  onRememberChange,
  onRefreshCaptcha,
  onForgetSaved,
  onSubmit,
}: WifiLoginCardProps) {
  const [showPassword, setShowPassword] = useState(false);

  const usingSavedPassword = canUseSavedPassword(
    wifiSaved,
    savedAccount,
    account,
    password
  );
  const submitDisabled =
    submitting ||
    challengeLoading ||
    !challenge ||
    !account.trim() ||
    (!password && !usingSavedPassword) ||
    (challenge.captchaRequired && !captcha.trim());

  return (
    <Card className="wifi-form mx-auto w-full max-w-lg">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <div className="space-y-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              登录校园网自助服务
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              登录后管理设备，查看月度账单与充值记录。
            </p>
          </div>

          <div
            role="group"
            aria-label="校园网连接通道"
            className="line-tabs grid grid-cols-2"
          >
            {(["direct", "webvpn"] as const).map((m) => (
              <button
                key={m}
                aria-pressed={preferMode === m}
                type="button"
                disabled={submitting}
                onClick={() => onModeChange(m)}
              >
                {m === "direct" ? "校内直连" : "校外 WebVPN"}
              </button>
            ))}
          </div>

          <p className="text-xs text-[var(--text-muted)]" role="status">
            {challengeLoading
              ? preferMode === "direct"
                ? "正在连接校内直连通道… 若在校外可直接切换至「校外 WebVPN」"
                : "正在连接校外 WebVPN 通道…"
              : preferMode === "direct"
                ? "适用于校园 Wi-Fi 和有线网络。"
                : "在校外通过学校的加密通道访问自助服务。"}
          </p>
        </div>

        <div className="space-y-3">
          <div>
            <label
              htmlFor="wifi-account"
              className="block text-xs font-medium text-[var(--text-secondary)]"
            >
              上网账号
            </label>
            <input
              id="wifi-account"
              type="text"
              name="wifiAccount"
              aria-label="上网账号"
              autoComplete="username"
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="none"
              enterKeyHint="next"
              required
              value={account}
              onChange={(e) => onAccountChange(e.target.value)}
              placeholder="学号"
              className="ui-input mt-1.5 w-full px-3.5 py-2 tabular-nums"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="wifi-password"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                校园网密码
              </label>
              {wifiSaved && account.trim() === savedAccount && (
                <div className="flex items-center gap-2 text-xs">
                  <Badge tone="emerald">已加密记住</Badge>
                  <button
                    type="button"
                    onClick={onForgetSaved}
                    className="font-medium text-[var(--text-muted)] hover:text-[var(--danger-text)]"
                  >
                    清除
                  </button>
                </div>
              )}
            </div>
            <div className="relative mt-1.5">
              <input
                id="wifi-password"
                type={showPassword ? "text" : "password"}
                name="wifiPassword"
                aria-label="校园网密码"
                autoComplete="current-password"
                enterKeyHint={challenge?.captchaRequired ? "next" : "done"}
                required={!usingSavedPassword}
                value={password}
                onChange={(e) => onPasswordChange(e.target.value)}
                placeholder={
                  usingSavedPassword
                    ? "已记住密码（留空直接登录，或输入新密码覆盖）"
                    : "校园网密码"
                }
                className="ui-input w-full py-2 pr-10 pl-3.5"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "隐藏密码" : "显示密码"}
                className="absolute top-1/2 right-1.5 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              >
                {showPassword ? <IconEyeOff size={16} /> : <IconEye size={16} />}
              </button>
            </div>
          </div>

          {challenge?.captchaRequired && (
            <div>
              <label
                htmlFor="wifi-captcha"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                图形验证码
              </label>
              <div className="mt-1.5 flex items-center gap-2.5">
                <input
                  id="wifi-captcha"
                  type="text"
                  name="wifiCaptcha"
                  aria-label="图形验证码"
                  autoComplete="off"
                  spellCheck={false}
                  autoCapitalize="none"
                  enterKeyHint="done"
                  required
                  value={captcha}
                  onChange={(e) => onCaptchaChange(e.target.value)}
                  placeholder="图形验证码"
                  className="ui-input flex-1 px-3.5 py-2"
                />
                <button
                  type="button"
                  onClick={onRefreshCaptcha}
                  disabled={challengeLoading || submitting}
                  aria-label="刷新图形验证码"
                  title="点击刷新验证码"
                  className="flex h-10 w-28 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--border-strong)] bg-white"
                >
                  {challenge.captchaBase64 ? (
                    <img
                      src={challenge.captchaBase64}
                      alt="图形验证码"
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <span className="text-xs text-slate-500">刷新</span>
                  )}
                </button>
              </div>
            </div>
          )}

          <label
            htmlFor="wifi-remember"
            className="flex cursor-pointer items-center gap-2.5 pt-0.5 text-xs text-[var(--text-secondary)] select-none"
          >
            <input
              id="wifi-remember"
              type="checkbox"
              name="wifiRemember"
              checked={remember}
              onChange={(e) => onRememberChange(e.target.checked)}
              className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--brand)]"
            />
            <span>
              {runtimeMode === "web-server"
                ? "记住密码（加密保存至当前会话，免重复输入）"
                : "记住密码（本机加密保存，会话过期后自动重连）"}
            </span>
          </label>
        </div>

        <Button size="lg" type="submit" disabled={submitDisabled} className="w-full">
          {submitting
            ? "正在登录…"
            : challengeLoading
              ? "准备登录通道…"
              : usingSavedPassword
                ? "使用已记住密码登录"
                : "登录校园网自助服务"}
        </Button>
      </form>
    </Card>
  );
}
