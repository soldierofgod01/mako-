"use client";
// Commands sent to a page from outside it (the search window). If the page isn't
// open yet they wait and run when it mounts, after it has read its saved state.
import { useEffect, useRef } from "react";
import type { ChartInterval } from "@/lib/hooks/use-orderflow";
import type { PresetId } from "@/lib/screener/build";

export interface Commands {
  terminal: { tf: ChartInterval } | { indicator: string } | { study: string } | { toggle: "panel" | "book" } | { scale: "normal" | "log" | "pct" };
  analytics: { view: string };
  screener: { preset: PresetId | "favs" };
}
type Page = keyof Commands;

const queue: { [P in Page]: Commands[P][] } = { terminal: [], analytics: [], screener: [] };
const handlers: { [P in Page]?: (c: Commands[P]) => void } = {};

export function sendCommand<P extends Page>(page: P, cmd: Commands[P]) {
  const h = handlers[page];
  if (h) h(cmd);
  else queue[page].push(cmd);
}

/** Call after the effects that restore the page's saved state. */
export function useCommands<P extends Page>(page: P, run: (c: Commands[P]) => void) {
  const latest = useRef(run);
  useEffect(() => { latest.current = run; });
  useEffect(() => {
    const h = (c: Commands[P]) => latest.current(c);
    (handlers as Record<Page, unknown>)[page] = h;
    for (const c of queue[page].splice(0)) h(c);
    return () => { if ((handlers as Record<Page, unknown>)[page] === h) delete handlers[page]; };
  }, [page]);
}
