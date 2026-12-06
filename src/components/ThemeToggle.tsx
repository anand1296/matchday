import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "../hooks/useTheme.tsx";

const LABEL = { system: "Auto", light: "Light", dark: "Dark" } as const;
const ICON = { system: Monitor, light: Sun, dark: Moon } as const;

/** Cycles Auto (follow the device) → Light → Dark. */
export default function ThemeToggle() {
  const { preference, cycle } = useTheme();
  const Icon = ICON[preference];
  return (
    <button
      type="button"
      onClick={cycle}
      data-testid="theme-toggle"
      title={`Theme: ${LABEL[preference]}. Click to change.`}
      aria-label={`Theme: ${LABEL[preference]}. Click to change.`}
      className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-gray-600 hover:bg-gray-100 hover:text-gray-900"
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
      <span className="hidden sm:inline">{LABEL[preference]}</span>
    </button>
  );
}
