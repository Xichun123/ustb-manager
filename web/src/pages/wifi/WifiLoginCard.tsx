import { useEffect, useRef, useState } from "react";
import { ActionIcon, Checkbox, TextInput } from "@mantine/core";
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
  const captchaInputRef = useRef<HTMLInputElement>(null);
  const prevCaptchaRequiredRef = useRef(false);

  const captchaRequired = Boolean(challenge?.captchaRequired);
  useEffect(() => {
    if (captchaRequired && !prevCaptchaRequiredRef.current) {
      captchaInputRef.current?.focus();
    }
    prevCaptchaRequiredRef.current = captchaRequired;
  }, [captchaRequired]);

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
    <Card className="mx-auto w-full max-w-lg">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
      >
        <div className="space-y-3">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
              登录校园网自助服务
            </h2>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              登录后管理设备，查看月度账单与充值记录。
            </p>
          </div>

          <div
            role="group"
            aria-label="校园网连接通道"
            className="apple-pills grid w-full grid-cols-2"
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
                : "使用校园网账号密码，经学校 WebVPN 自动完成双步认证。"}
          </p>
        </div>

        <div className="space-y-3.5">
          <TextInput
            id="wifi-account"
            label="上网账号"
            name="wifiAccount"
            aria-label="上网账号"
            autoComplete="username"
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="none"
            enterKeyHint="next"
            required
            withAsterisk={false}
            size="md"
            radius="lg"
            value={account}
            onChange={(e) => onAccountChange(e.currentTarget.value)}
            placeholder="学号"
            styles={{
              label: { fontSize: "12px", fontWeight: 500, color: "var(--text-secondary)", marginBottom: "6px" },
              input: { fontVariantNumeric: "tabular-nums" },
            }}
          />

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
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
                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg px-2 font-medium text-[var(--text-muted)] transition-colors duration-150 ease-out hover:bg-[var(--bg-hover)] hover:text-[var(--danger-text)] md:min-h-7 md:min-w-0 md:px-1.5"
                  >
                    清除
                  </button>
                </div>
              )}
            </div>
            <TextInput
              id="wifi-password"
              type={showPassword ? "text" : "password"}
              name="wifiPassword"
              aria-label="校园网密码"
              autoComplete="current-password"
              enterKeyHint={challenge?.captchaRequired ? "next" : "done"}
              required={!usingSavedPassword}
              size="md"
              radius="lg"
              value={password}
              onChange={(e) => onPasswordChange(e.currentTarget.value)}
              placeholder={
                usingSavedPassword ? "已记住密码，留空即可登录" : "校园网密码"
              }
              rightSectionWidth={46}
              rightSection={
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  size={34}
                  radius="md"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "隐藏密码" : "显示密码"}
                  className="text-[var(--text-muted)] transition-colors duration-150 ease-out hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] max-md:size-11 max-md:min-h-11 max-md:min-w-11"
                >
                  {showPassword ? <IconEyeOff size={16} /> : <IconEye size={16} />}
                </ActionIcon>
              }
            />
          </div>

          {challenge?.captchaRequired && (
            <div>
              <label
                htmlFor="wifi-captcha"
                className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]"
              >
                图形验证码
              </label>
              <div className="flex items-center gap-2.5">
                <TextInput
                  ref={captchaInputRef}
                  id="wifi-captcha"
                  type="text"
                  name="wifiCaptcha"
                  aria-label="图形验证码"
                  autoComplete="off"
                  spellCheck={false}
                  autoCapitalize="none"
                  enterKeyHint="done"
                  required
                  size="md"
                  radius="lg"
                  value={captcha}
                  onChange={(e) => onCaptchaChange(e.currentTarget.value)}
                  placeholder="图形验证码"
                  className="flex-1"
                />
                <button
                  type="button"
                  onClick={onRefreshCaptcha}
                  disabled={challengeLoading || submitting}
                  aria-label="刷新图形验证码"
                  title="点击刷新验证码"
                  className="flex h-11 w-28 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--border-strong)] bg-white"
                >
                  {challenge.captchaBase64 ? (
                    <img
                      src={challenge.captchaBase64}
                      alt="图形验证码"
                      className={`h-full w-full object-contain transition-opacity duration-150 ease-out ${
                        challengeLoading ? "opacity-50" : ""
                      }`}
                    />
                  ) : (
                    <span className="text-xs text-[#525257]">刷新</span>
                  )}
                </button>
              </div>
            </div>
          )}

          <Checkbox
            id="wifi-remember"
            name="wifiRemember"
            size="sm"
            radius="sm"
            checked={remember}
            onChange={(e) => onRememberChange(e.currentTarget.checked)}
            label={
              runtimeMode === "web-server"
                ? "记住密码（会话内加密保存，免重复输入）"
                : "记住密码（本机加密保存，过期自动重连）"
            }
            className="flex min-h-11 w-full items-center md:min-h-8"
            styles={{
              body: { alignItems: "center", minHeight: "inherit", width: "100%" },
              labelWrapper: { display: "flex", alignItems: "center", minHeight: "inherit" },
              label: {
                display: "inline-flex",
                alignItems: "center",
                minHeight: "inherit",
                fontSize: "12px",
                lineHeight: "1.5",
                color: "var(--text-secondary)",
                cursor: "pointer",
                paddingBlock: "6px",
              },
            }}
          />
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
