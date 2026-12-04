import { Suspense, lazy, useEffect } from "react";
import CommandBar from "./components/CommandBar";
import CommandPalette from "./components/CommandPalette";
import TickerTape from "./components/TickerTape";
import Watchlist from "./components/Watchlist";
import ChartPanel from "./components/ChartPanel";
import StatusBar from "./components/StatusBar";
import { useLiveStream } from "./hooks/useLiveStream";
import { useTerminal, ViewId } from "./store/terminal";

// Lazy panels: each function module ships as its own chunk — faster first paint.
const DesPanel = lazy(() => import("./components/DesPanel"));
const FundamentalsPanel = lazy(() => import("./components/FundamentalsPanel"));
const NewsPanel = lazy(() => import("./components/NewsPanel"));
const MacroPanel = lazy(() => import("./components/MacroPanel"));
const PortfolioPanel = lazy(() => import("./components/PortfolioPanel"));
const ScreenerPanel = lazy(() => import("./components/ScreenerPanel"));
const HelpPanel = lazy(() => import("./components/HelpPanel"));
const OptionsPanel = lazy(() => import("./components/OptionsPanel"));
const SimPanel = lazy(() => import("./components/SimPanel"));
const AnalyticsPanel = lazy(() => import("./components/AnalyticsPanel"));

const TABS: { id: ViewId; label: string }[] = [
  { id: "DES", label: "DES" },
  { id: "FA", label: "FA" },
  { id: "CHART", label: "GP" },
  { id: "OPT", label: "OPT" },
  { id: "SIM", label: "SIM" },
  { id: "AN", label: "AN" },
  { id: "NEWS", label: "NEWS" },
  { id: "PORT", label: "PORT" },
  { id: "WEI", label: "WEI" },
  { id: "SCR", label: "SCR" },
  { id: "HELP", label: "HELP" },
];

function Loading() {
  return <div className="p-2 text-xs text-amber">LOADING MODULE…</div>;
}

function ActivePanel() {
  const view = useTerminal((s) => s.view);
  switch (view) {
    case "DES":
      return <DesPanel />;
    case "FA":
      return <FundamentalsPanel />;
    case "NEWS":
      return <NewsPanel />;
    case "WEI":
      return <MacroPanel />;
    case "PORT":
      return <PortfolioPanel />;
    case "SCR":
      return <ScreenerPanel />;
    case "OPT":
      return <OptionsPanel />;
    case "SIM":
      return <SimPanel />;
    case "AN":
      return <AnalyticsPanel />;
    case "HELP":
      return <HelpPanel />;
    default:
      return <HelpPanel />;
  }
}

export default function App() {
  const view = useTerminal((s) => s.view);
  const setView = useTerminal((s) => s.setView);
  const loadWatchlist = useTerminal((s) => s.loadWatchlist);
  useLiveStream();

  useEffect(() => {
    loadWatchlist();
  }, [loadWatchlist]);

  const chartFull = view === "CHART";

  return (
    <div className="grid h-screen grid-rows-[auto_auto_minmax(0,1fr)_auto] bg-obsidian font-mono text-ink-hi">
      <CommandBar />
      <TickerTape />

      <main className="grid min-h-0 grid-cols-[248px_minmax(0,1fr)]">
        <Watchlist />

        <section className="flex min-h-0 flex-col">
          {!chartFull && (
            <div className="h-[44%] min-h-0">
              <ChartPanel full={false} />
            </div>
          )}
          <div className={`flex min-h-0 flex-1 flex-col ${chartFull ? "" : "border-t-2 border-amber-dim/40"}`}>
            {/* function dock tabs */}
            <div className="flex items-center border-b border-obsidian-line bg-obsidian-panel">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setView(t.id)}
                  className={`border-r border-obsidian-line px-2.5 py-1 text-2xs uppercase tracking-widest ${
                    view === t.id
                      ? "bg-obsidian-elev text-amber shadow-[inset_0_-2px_0_0_#FFB300]"
                      : "text-ink-low hover:text-ink-mid"
                  }`}
                >
                  {t.label}
                </button>
              ))}
              <span className="hidden px-3 text-2xs text-ink-low md:inline">
                {chartFull ? "GP FULLSCREEN — pick a tab to dock a function" : "FUNCTION DOCK"}
              </span>
              <button
                onClick={() => useTerminal.getState().openPalette(true)}
                className="ml-auto mr-2 border border-obsidian-line px-2 py-0.5 text-2xs text-ink-low hover:border-term/60 hover:text-term"
                title="Instant symbol search"
              >
                SEARCH <span className="text-ink-low">Ctrl+K</span>
              </button>
            </div>
            {chartFull ? (
              <div className="flex min-h-0 flex-1 flex-col">
                <ChartPanel full />
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col">
                <Suspense fallback={<Loading />}>
                  <ActivePanel />
                </Suspense>
              </div>
            )}
          </div>
        </section>
      </main>

      <StatusBar />
      <CommandPalette />
    </div>
  );
}
