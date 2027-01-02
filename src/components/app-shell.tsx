"use client";
import { useEffect, useState } from "react";
import { useAuth } from "@clerk/nextjs";
import { useQueryClient } from "@tanstack/react-query";
import { SideNav } from "@/components/layout/side-nav";
import { BiasModule } from "@/components/bias/bias-module";
import { ScreenerModule } from "@/components/screener/screener-module";
import { AnalyticsModule } from "@/components/analytics/analytics-module";
import { TrackRecordModule } from "@/components/track/track-record-module";
import { SettingsDialog } from "@/components/settings/settings-dialog";
import { useAppStore } from "@/stores/app-store";
import { usePrefs } from "@/lib/prefs/prefs";
import { appTheme, themeVars } from "@/lib/prefs/app-themes";
import { hydrate } from "@/lib/prefs/sync";
import { fetchScreener, SCREENER_KEEP_MS, SCREENER_KEY } from "@/lib/screener/fetch";
import { warmStart } from "@/lib/warm-start";
import { readSetupLink, useSetups } from "@/lib/prefs/setups";
import { IncomingSetupDialog } from "@/components/settings/setups-menu";
import { BootSplash } from "@/components/layout/boot-splash";
import { MakoTour } from "@/components/layout/mako-tour";

const PAGES = ["screener", "terminal", "analytics"];

/** `signedInAs`: the user the server just checked, so loading settings doesn't wait for Clerk's script. */
export function AppShell({ signedInAs }: { signedInAs?: string }) {
  const { activeModule, setActiveModule, setBiasCoin } = useAppStore();
  const clerk = useAuth();
  const queryClient = useQueryClient();
  const userId = clerk.isLoaded ? clerk.userId : signedInAs;
  const isLoaded = clerk.isLoaded || !!signedInAs;
  const loadPrefs = usePrefs((s) => s.load);
  // Applying a setup bumps this so the Terminal remounts and re-reads its saved state.
  const setupEpoch = useSetups((s) => s.epoch);
  // Modules read their saved settings from browser storage when they mount,
  // so they wait until the account's settings have been pulled in (≤3.5s).
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!isLoaded || ready) return;
    let dead = false;
    if (userId) warmStart(queryClient, userId);
    (userId ? hydrate(userId) : Promise.resolve()).finally(() => {
      if (dead) return;
      loadPrefs();
      useSetups.getState().load();
      // The handle shown in the account menu must be the one actually claimed on the server.
      if (userId) {
        fetch("/api/handle", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .then((j) => {
            if (!j) return;
            const h = (j.handle as string | null) ?? "";
            if (usePrefs.getState().profile.handle !== h) usePrefs.getState().update((s) => ({ ...s, profile: { ...s.profile, handle: h } }));
          })
          .catch(() => { /* keep what's there */ });
      }
      const { trading } = usePrefs.getState();
      const q = new URLSearchParams(window.location.search);
      // Hidden route: the track record isn't in the rail yet — open it with /?track.
      // Shared chart links (/?chart=BTC&tf=15m) open the Terminal on that coin; the Terminal reads tf.
      const coin = q.get("chart");
      // A shared setup link (/?setup=…): ask to save a copy, then drop it from the address bar.
      const setupParam = q.get("setup");
      if (setupParam) {
        void readSetupLink(setupParam).then((s) => { if (s) useSetups.getState().setIncoming(s); });
        window.history.replaceState(null, "", window.location.pathname);
      }
      // Back from the crypto checkout (/?plan=paid or /?plan=open): show the Plan tab.
      if (q.has("plan")) {
        usePrefs.getState().openSettings("plan");
        window.history.replaceState(null, "", window.location.pathname);
      }
      if (q.has("track")) setActiveModule("track");
      else if (coin && /^[A-Za-z0-9]{1,20}$/.test(coin)) { setBiasCoin(coin); setActiveModule("terminal"); }
      else {
        let start: string = trading.start;
        if (start === "last") { try { start = localStorage.getItem("mako:nav:module") ?? "screener"; } catch { start = "screener"; } }
        if (PAGES.includes(start)) setActiveModule(start);
        // Put the coin in place before the page mounts, or it loads BTC first and then the right one.
        try {
          const c = (start === "terminal" && trading.coin) || localStorage.getItem("mako:bias:coin");
          if (c && c !== useAppStore.getState().biasCoin) setBiasCoin(c);
        } catch { /* ignore */ }
      }
      setReady(true);
    });
    return () => { dead = true; };
  }, [isLoaded, userId, ready, queryClient, loadPrefs, setActiveModule, setBiasCoin]);

  // Load the Screener quietly once the first page has settled, so opening it doesn't wait.
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => void queryClient.prefetchQuery({ queryKey: SCREENER_KEY, queryFn: fetchScreener, staleTime: 30_000, gcTime: SCREENER_KEEP_MS }), 3_000);
    return () => clearTimeout(t);
  }, [ready, queryClient]);

  // Mako palette as CSS variables on <html> (every colour token reads them).
  useEffect(() => {
    const root = document.documentElement;
    // Always the Mako palette, silver and default radius (themes / accents / radius dropped 8 Dec).
    const mako = appTheme("mako");
    for (const [k, v] of Object.entries(themeVars(mako, mako.accent, "default"))) root.style.setProperty(k, v);
    root.style.colorScheme = "dark";
  }, []);

  // Loading screen covers the boot (auth + account settings), then the app opens on the start page.
  return (
    <div className="h-screen flex flex-col overflow-hidden">
      <div className="flex flex-1 overflow-hidden">
        <SideNav />
        {/* Floating panels: modules lay themselves out as rounded cards with
            8px gaps; the darker void shows between them. */}
        <main className="flex-1 flex flex-col overflow-hidden py-2 pr-2">
          {!ready && <div className="flex-1 ds-card-panel" />}
          {ready && activeModule === "screener" && <div key="screener" className="mako-page flex-1 flex flex-col min-h-0"><ScreenerModule /></div>}
          {ready && activeModule === "terminal" && <div key="terminal" className="mako-page flex-1 flex flex-col min-h-0"><BiasModule key={setupEpoch} /></div>}
          {ready && activeModule === "analytics" && <div key="analytics" className="mako-page flex-1 flex flex-col overflow-hidden ds-card-panel"><AnalyticsModule /></div>}
          {ready && activeModule === "track" && <div className="flex-1 flex flex-col overflow-hidden ds-card-panel"><TrackRecordModule /></div>}
        </main>
      </div>
      <SettingsDialog />
      <IncomingSetupDialog onOpenTerminal={() => setActiveModule("terminal")} />
      <MakoTour ready={ready} />
      <BootSplash ready={ready} />
    </div>
  );
}
