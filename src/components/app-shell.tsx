"use client";
import { useEffect, useState } from "react";
import { useAuth } from "@clerk/nextjs";
import { SideNav } from "@/components/layout/side-nav";
import { BiasModule } from "@/components/bias/bias-module";
import { ScreenerModule } from "@/components/screener/screener-module";
import { AnalyticsModule } from "@/components/analytics/analytics-module";
import { TrackRecordModule } from "@/components/track/track-record-module";
import { SettingsDialog } from "@/components/settings/settings-dialog";
import { useAppStore } from "@/stores/app-store";
import { resolveAccent, usePrefs } from "@/lib/prefs/prefs";
import { appTheme, themeVars } from "@/lib/prefs/app-themes";
import { hydrate } from "@/lib/prefs/sync";
import { readSetupLink, useSetups } from "@/lib/prefs/setups";
import { IncomingSetupDialog } from "@/components/settings/setups-menu";

const PAGES = ["screener", "terminal", "analytics"];

export function AppShell() {
  const { activeModule, setActiveModule, setBiasCoin } = useAppStore();
  const { userId, isLoaded } = useAuth();
  const loadPrefs = usePrefs((s) => s.load);
  const accent = usePrefs((s) => s.accent);
  const themeId = usePrefs((s) => s.appTheme);
  const radius = usePrefs((s) => s.radius);
  // Applying a setup bumps this so the Terminal remounts and re-reads its saved state.
  const setupEpoch = useSetups((s) => s.epoch);
  // Modules read their saved settings from browser storage when they mount,
  // so they wait until the account's settings have been pulled in (≤3.5s).
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!isLoaded || ready) return;
    let dead = false;
    (userId ? hydrate(userId) : Promise.resolve()).finally(() => {
      if (dead) return;
      loadPrefs();
      useSetups.getState().load();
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
      if (q.has("track")) setActiveModule("track");
      else if (coin && /^[A-Za-z0-9]{1,20}$/.test(coin)) { setBiasCoin(coin); setActiveModule("terminal"); }
      else {
        let start: string = trading.start;
        if (start === "last") { try { start = localStorage.getItem("mako:nav:module") ?? "screener"; } catch { start = "screener"; } }
        if (PAGES.includes(start)) setActiveModule(start);
      }
      setReady(true);
    });
    return () => { dead = true; };
  }, [isLoaded, userId, ready, loadPrefs, setActiveModule, setBiasCoin]);

  // App theme + accent + corner radius: CSS variables on <html> that every colour token reads.
  useEffect(() => {
    const root = document.documentElement;
    for (const [k, v] of Object.entries(themeVars(appTheme(themeId), resolveAccent(accent, themeId), radius))) root.style.setProperty(k, v);
    root.style.colorScheme = "dark";
  }, [accent, themeId, radius]);

  // No splash / hub - app opens straight into the dashboard (v20).
  return (
    <div className="h-screen flex flex-col overflow-hidden">
      <div className="flex flex-1 overflow-hidden">
        <SideNav />
        {/* Floating panels: modules lay themselves out as rounded cards with
            8px gaps; the darker void shows between them. */}
        <main className="flex-1 flex flex-col overflow-hidden py-2 pr-2">
          {!ready && <div className="flex-1 ds-card-panel" />}
          {ready && activeModule === "screener" && <ScreenerModule />}
          {ready && activeModule === "terminal" && <BiasModule key={setupEpoch} />}
          {ready && activeModule === "analytics" && <div className="flex-1 flex flex-col overflow-hidden ds-card-panel"><AnalyticsModule /></div>}
          {ready && activeModule === "track" && <div className="flex-1 flex flex-col overflow-hidden ds-card-panel"><TrackRecordModule /></div>}
        </main>
      </div>
      <SettingsDialog />
      <IncomingSetupDialog onOpenTerminal={() => setActiveModule("terminal")} />
    </div>
  );
}
