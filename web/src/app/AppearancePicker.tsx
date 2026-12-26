import { useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import type { ThemeMode } from "../lib/transport";
import { appearances } from "../lib/navigation";
import { Button } from "../components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "../components/ui/popover";

export function AppearancePicker({
  mode,
  onChange,
}: {
  mode: ThemeMode;
  onChange: (mode: ThemeMode) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = appearances.find((option) => option.key === mode) ?? appearances[0];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          aria-label={`切换外观，当前${current.label}`}
          className="w-full px-2 text-[var(--text-secondary)] lg:justify-start lg:gap-3 lg:px-3"
        >
          <current.icon size={18} />
          <span className="hidden lg:block">{current.label}</span>
          <ChevronsUpDown size={15} className="ml-auto hidden lg:block" />
        </Button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" aria-label="选择外观" className="w-48 p-1.5">
        {appearances.map(({ key, label, icon: Icon }) => (
          <Button
            key={key}
            variant="ghost"
            aria-pressed={mode === key}
            onClick={() => {
              onChange(key);
              setOpen(false);
            }}
            className="w-full justify-start px-3 text-foreground aria-pressed:bg-secondary aria-pressed:text-secondary-foreground"
          >
            <Icon size={17} /> {label}
            {mode === key && <Check size={16} className="ml-auto" />}
          </Button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
