import { useRef, useState } from "react";
import { useTerminal } from "../store/terminal";
import { VERB_LIST } from "../lib/commands";

/**
 * Bloomberg-style command line. Grammar handled in lib/commands.ts.
 * Up/Down walks history, Tab completes, Enter executes.
 */
export default function CommandBar() {
  const [value, setValue] = useState("");
  const [histIdx, setHistIdx] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const { exec, cmdMsg, history, watchlist } = useTerminal();

  // "/" now belongs to the search palette (TradingView convention); the
  // command line is reachable via click/Tab. No global hotkey here.

  const suggestions = (() => {
    const v = value.trim().toUpperCase();
    if (!v) return [];
    const pool = [...VERB_LIST, ...watchlist];
    return pool.filter((t) => t.startsWith(v) && t !== v).slice(0, 8);
  })();

  const run = () => {
    const raw = value.trim();
    if (!raw) return;
    exec(raw);
    setValue("");
    setHistIdx(-1);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") run();
    else if (e.key === "Escape") {
      setValue("");
      inputRef.current?.blur();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const next = Math.min(histIdx + 1, history.length - 1);
      if (next >= 0 && history[next]) {
        setHistIdx(next);
        setValue(history[next]);
      }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = histIdx - 1;
      setHistIdx(next);
      setValue(next >= 0 ? history[next] ?? "" : "");
    } else if (e.key === "Tab" && suggestions.length) {
      e.preventDefault();
      setValue(suggestions[0]);
    }
  };

  return (
    <div className="flex items-center gap-3 border-b border-obsidian-line bg-obsidian-panel px-3 py-1.5">
      <span className="select-none text-term font-semibold">●</span>
      <span className="select-none text-amber font-semibold tracking-widest">QUANT//TERMINAL</span>
      <button
        onClick={() => useTerminal.getState().openPalette(true)}
        className="ml-2 shrink-0 border border-obsidian-line px-2 py-0.5 text-2xs uppercase tracking-wider text-ink-mid hover:border-term/60 hover:text-term"
        title="Instant symbol search (Ctrl+K / /)"
      >
        SEARCH <kbd className="text-2xs text-ink-low">Ctrl+K</kbd>
      </button>
      <div className="relative ml-2 flex flex-1 items-center">
        <span className="mr-2 select-none text-term font-bold">&gt;</span>
        <input
          ref={inputRef}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={onKeyDown}
          spellCheck={false}
          autoComplete="off"
          placeholder="AAPL DES · GP BBCA.JK · OPT TSLA · SIM · AN · WEI · PORT ADD AAPL 100 190 · HELP   ( Ctrl+K to search )"
          className="num w-full bg-transparent text-sm text-ink-hi caret-amber outline-none placeholder:text-ink-low"
        />
        {suggestions.length > 0 && (
          <div className="absolute left-4 top-6 z-50 w-56 border border-obsidian-line bg-obsidian-elev shadow-lg">
            {suggestions.map((s) => (
              <button
                key={s}
                onMouseDown={(e) => {
                  e.preventDefault();
                  setValue(s);
                  inputRef.current?.focus();
                }}
                className="block w-full px-2 py-0.5 text-left text-xs text-ink-mid hover:bg-obsidian-soft hover:text-amber"
              >
                {s}
              </button>
            ))}
          </div>
        )}
      </div>
      {cmdMsg && (
        <span className="shrink-0 border border-amber-dim/60 bg-amber-dim/10 px-2 py-0.5 text-2xs uppercase tracking-wider text-amber">
          {cmdMsg}
        </span>
      )}
    </div>
  );
}
