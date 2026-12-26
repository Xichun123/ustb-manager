import type { ReactNode } from "react";
import { IconBack } from "./Icons";
import { Button } from "./ui/button";

export interface SubHeaderProps {
  title: string;
  subtitle?: ReactNode;
  onBack?: () => void;
  right?: ReactNode;
}

export function SubHeader({ title, subtitle, onBack, right }: SubHeaderProps) {
  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex min-w-0 items-center gap-2.5">
        {onBack && (
          <Button
            variant="ghost"
            size="icon"
            onClick={onBack}
            className="shrink-0 md:hidden"
            aria-label="返回"
          >
            <IconBack size={19} />
          </Button>
        )}
        <div className="min-w-0">
          <h1>{title}</h1>
          {subtitle && (
            <p className="mt-1 truncate text-xs text-[var(--text-muted)] sm:text-[13px]">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </header>
  );
}
