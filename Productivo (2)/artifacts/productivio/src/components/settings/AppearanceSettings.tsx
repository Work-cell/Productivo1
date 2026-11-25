import { ACCENTS, useTheme } from '@/lib/theme-provider';
import type { ThemeMode } from '@/lib/theme';
import { Check, Monitor, Moon, Sun } from 'lucide-react';

const MODES: Array<{ id: ThemeMode; label: string; hint: string; Icon: typeof Sun }> = [
  { id: 'light', label: 'Light', hint: 'Cream paper', Icon: Sun },
  { id: 'dark', label: 'Dark', hint: 'Low light', Icon: Moon },
  { id: 'system', label: 'System', hint: 'Match device', Icon: Monitor },
];

/**
 * Theme and accent controls.
 *
 * Both are pure presentation: they read and write two storage keys and touch
 * no planner data, so nothing here can affect scheduling.
 */
export default function AppearanceSettings() {
  const { mode, resolved, accent, setMode, setAccent } = useTheme();

  return (
    <section className="surface rounded-2xl p-5 sm:p-6" data-testid="section-appearance">
      <div className="mb-3 flex items-start gap-3">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-secondary text-primary">
          {resolved === 'dark' ? <Moon size={18} /> : <Sun size={18} />}
        </span>
        <div>
          <h3 className="font-display text-lg font-bold tracking-[-.03em]">Appearance</h3>
          <p className="text-xs text-muted-foreground">How the workspace looks. Your planner data is unaffected.</p>
        </div>
      </div>

      <div className="divide-y divide-border">
        <div className="py-4">
          <p className="text-sm font-bold" id="theme-mode-label">
            Theme
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {mode === 'system'
              ? `Following your device, which is currently ${resolved}.`
              : `${resolved === 'dark' ? 'Dark' : 'Light'} mode, whatever your device uses.`}
          </p>
          <div
            role="radiogroup"
            aria-labelledby="theme-mode-label"
            className="mt-3 grid gap-2 sm:grid-cols-3"
          >
            {MODES.map(({ id, label, hint, Icon }) => {
              const active = mode === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setMode(id)}
                  className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 ${
                    active
                      ? 'border-primary bg-secondary'
                      : 'border-border bg-card hover:bg-secondary/60'
                  }`}
                  data-testid={`button-theme-${id}`}
                >
                  <Icon size={16} className={active ? 'text-primary' : 'text-muted-foreground'} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-bold">{label}</span>
                    <span className="block text-[10px] text-muted-foreground">{hint}</span>
                  </span>
                  {active && <Check size={14} className="shrink-0 text-primary" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </div>

        <div className="py-4">
          <p className="text-sm font-bold" id="accent-label">
            Accent colour
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Used for buttons, highlights, and the focus ring.
          </p>
          <div role="radiogroup" aria-labelledby="accent-label" className="mt-3 flex flex-wrap gap-2">
            {ACCENTS.map(option => {
              const active = accent === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  aria-label={`${option.label} accent`}
                  title={option.label}
                  onClick={() => setAccent(option.id)}
                  className={`grid h-9 w-9 place-items-center rounded-full ring-offset-2 ring-offset-card transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/40 ${
                    active ? 'ring-2 ring-foreground' : 'hover:ring-2 hover:ring-border'
                  }`}
                  style={{ backgroundColor: option.swatch }}
                  data-testid={`button-accent-${option.id}`}
                >
                  {active && <Check size={15} strokeWidth={3} className="text-white" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[10px] text-muted-foreground">
            Saved in this browser. It does not change your planner data.
          </p>
        </div>
      </div>
    </section>
  );
}
