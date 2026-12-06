import { useCallback, useEffect, useState } from "react";

export type ThemePreference = "system" | "light" | "dark";
const KEY = "matchday:theme";
const ORDER: ThemePreference[] = ["system", "light", "dark"];

const read = (): ThemePreference => {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored === "light" || stored === "dark" || stored === "system") return stored;
  } catch {
    /* storage blocked: follow the device */
  }
  return "system";
};

const systemDark = () => window.matchMedia("(prefers-color-scheme: dark)").matches;

/** Light, dark, or follow the device (the default). The choice is remembered in this browser. */
export function useTheme() {
  const [preference, setPreference] = useState<ThemePreference>(read);

  useEffect(() => {
    const apply = () => document.documentElement.classList.toggle("dark", preference === "dark" || (preference === "system" && systemDark()));
    apply();
    try {
      localStorage.setItem(KEY, preference);
    } catch {
      /* ignore */
    }
    if (preference !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [preference]);

  const cycle = useCallback(() => setPreference((p) => ORDER[(ORDER.indexOf(p) + 1) % ORDER.length]), []);
  return { preference, cycle };
}
