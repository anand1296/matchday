import { useEffect } from "react";

/**
 * Sets the browser tab title. `null` gives the home title; `undefined` leaves it to a child page
 * that knows its own name (a tournament sets its name once loaded).
 */
export function usePageTitle(title: string | null | undefined) {
  useEffect(() => {
    if (title === undefined) return;
    document.title = title ? `${title} · Matchday` : "Matchday: tournaments for every game";
  }, [title]);
}
