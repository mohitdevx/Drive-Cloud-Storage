/**
 * Centralized Apple-inspired Design System.
 * All UI components import semantic tokens from `theme` rather than using raw colors.
 * Underlying values are bound to CSS variables in `src/app/globals.css` for fast Tailwind v4 rendering.
 */
export const theme = {
  layout: {
    page: "min-h-screen bg-surface-canvas text-ink-primary font-sans selection:bg-accent-soft selection:text-accent-primary",
    container: "mx-auto max-w-6xl px-5 sm:px-8",
    header:
      "sticky top-0 z-30 border-b border-hairline bg-surface-glass backdrop-blur-xl supports-[backdrop-filter]:bg-surface-glass",
    main: "mx-auto max-w-6xl px-5 sm:px-8 py-8 space-y-7",
  },

  surfaces: {
    card: "rounded-2xl border border-hairline bg-surface-card shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_rgba(0,0,0,0.04)]",
    cardSubtle: "rounded-xl border border-hairline bg-surface-subtle",
    row: "rounded-xl border border-hairline bg-surface-card/70 hover:bg-surface-hover transition-colors duration-150",
    codeBlock: "rounded-xl border border-hairline bg-surface-subtle p-3.5 font-mono text-xs text-ink-secondary",
    tableHeader: "border-b border-hairline bg-surface-subtle/80 text-[11px] font-semibold uppercase tracking-wider text-ink-tertiary",
  },

  text: {
    title: "text-lg font-semibold tracking-[-0.02em] text-ink-primary",
    heading: "text-sm font-semibold tracking-[-0.01em] text-ink-primary",
    body: "text-sm text-ink-secondary",
    muted: "text-xs text-ink-tertiary",
    link: "text-accent-primary hover:underline font-medium transition-colors",
  },

  nav: {
    segmentedTrack:
      "inline-flex flex-wrap items-center gap-1 rounded-xl border border-hairline bg-surface-subtle p-1",
    segmentedItemActive:
      "inline-flex items-center gap-2 rounded-lg bg-surface-card px-3.5 py-1.5 text-xs font-semibold text-ink-primary shadow-sm transition-all",
    segmentedItemIdle:
      "inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium text-ink-tertiary hover:text-ink-primary transition-all",
  },

  buttons: {
    primary:
      "inline-flex items-center justify-center gap-1.5 rounded-full bg-accent-primary hover:bg-accent-hover disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-all cursor-pointer",
    secondary:
      "inline-flex items-center justify-center gap-1.5 rounded-full border border-hairline bg-surface-card hover:bg-surface-hover px-3.5 py-1.5 text-xs font-medium text-ink-primary transition-all cursor-pointer",
    dangerGhost:
      "inline-flex items-center justify-center gap-1 rounded-full border border-status-danger/25 bg-status-danger/8 hover:bg-status-danger/15 px-2.5 py-1 text-xs font-medium text-status-danger transition-all cursor-pointer",
    trackActive:
      "rounded-full bg-status-success/12 border border-status-success/30 px-3 py-1 text-xs font-semibold text-status-success transition-all cursor-pointer",
    trackIdle:
      "rounded-full border border-hairline bg-surface-subtle hover:bg-surface-hover px-3 py-1 text-xs font-medium text-ink-secondary transition-all cursor-pointer",
  },

  inputs: {
    field:
      "w-full rounded-xl border border-hairline bg-surface-card px-3.5 py-2.5 text-sm text-ink-primary placeholder:text-ink-tertiary focus:border-accent-primary focus:ring-2 focus:ring-accent-soft focus:outline-none transition-all",
    compact:
      "rounded-full border border-hairline bg-surface-card px-3.5 py-1.5 text-xs text-ink-primary placeholder:text-ink-tertiary focus:border-accent-primary focus:ring-2 focus:ring-accent-soft focus:outline-none transition-all",
  },

  badges: {
    success:
      "inline-flex items-center gap-1.5 rounded-full bg-status-success/12 border border-status-success/25 px-3 py-1 text-xs font-medium text-status-success",
    neutral:
      "inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface-subtle px-3 py-1 text-xs font-medium text-ink-secondary",
    dangerBox:
      "rounded-xl border border-status-danger/25 bg-status-danger/10 px-3.5 py-2.5 text-xs text-status-danger",
    iconBox:
      "h-9 w-9 rounded-xl bg-accent-soft border border-accent-primary/20 flex items-center justify-center text-accent-primary",
  },

  progress: {
    track: "h-2 w-full overflow-hidden rounded-full bg-surface-subtle border border-hairline",
    fill: "h-full rounded-full bg-accent-primary transition-all duration-150 ease-out",
  },
} as const;
