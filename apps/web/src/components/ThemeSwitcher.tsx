import { Palette } from "lucide-react";
import { DEVELOPER_THEMES, type DeveloperThemeId, useWorkspaceStore } from "../lib/workspaceStore";

export function ThemeSwitcher({ compact = false }: { compact?: boolean }) {
  const { developerTheme, setDeveloperTheme } = useWorkspaceStore();
  const current = DEVELOPER_THEMES.find((t) => t.id === developerTheme) ?? DEVELOPER_THEMES[0];

  return (
    <div className="inline-flex items-center gap-1.5" role="group" aria-label="Developer color palette switcher">
      {!compact && (
        <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)]">
          <Palette size={13} />
          Theme
        </span>
      )}
      <div className="inline-flex items-center rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] p-0.5 gap-0.5">
        {DEVELOPER_THEMES.map((theme) => {
          const active = theme.id === developerTheme;
          return (
            <button
              key={theme.id}
              type="button"
              onClick={() => setDeveloperTheme(theme.id as DeveloperThemeId)}
              aria-pressed={active}
              title={`${theme.label} — ${theme.description}`}
              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-medium border-0 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? "bg-[var(--bg-active)] text-[var(--text-primary)]"
                  : "bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <span
                className="w-2.5 h-2.5 rounded-full border border-white/25 shrink-0"
                style={{ backgroundColor: theme.swatch }}
                aria-hidden="true"
              />
              {!compact && <span>{theme.shortLabel}</span>}
            </button>
          );
        })}
      </div>
      {compact && (
        <span className="hidden xl:inline text-[11px] font-mono text-[var(--text-muted)] whitespace-nowrap">
          {current.shortLabel}
        </span>
      )}
    </div>
  );
}
