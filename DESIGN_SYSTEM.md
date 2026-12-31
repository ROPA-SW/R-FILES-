# R-FILES Design System (Pass 2)

Centralized design tokens live in `src/styles/theme.css` with base rules in `src/styles/global.css` and component styling in `src/styles/components.css`. No external UI framework or heavy animation library is required.

## Principles

1. **Calm, low-border surfaces:** Depth comes from subtle tonal separation (`--bg`, `--surface`, `--surface-elevated`, `--surface-muted`) and light hairline borders (`--border`), avoiding boxes-inside-boxes.
2. **Easy future theming:** Changing color, radius, shadow, or font tokens in `src/styles/theme.css` updates the entire app in both light and dark modes (`[data-theme='dark']`).
3. **Lightweight GPU-accelerated motion:** Short CSS transitions (`140ms–300ms`) using `cubic-bezier(0.2, 0.8, 0.2, 1)` on `transform` and `opacity`. Full `prefers-reduced-motion` override disables animations automatically.

## Core Tokens

- **Surfaces:** `--bg`, `--surface`, `--surface-elevated`, `--surface-muted`, `--surface-hover`, `--surface-active`
- **Typography:** `--font-sans`, `--font-mono`
- **Ink:** `--text`, `--text-secondary`, `--text-muted`, `--text-on-accent`
- **Accents & Status:** `--accent`, `--accent-soft`, `--accent-ring`, `--danger`, `--success`, `--warning`
- **Radii:** `--radius-xs` (6px), `--radius-sm` (8px), `--radius-md` (12px), `--radius-lg` (16px), `--radius-xl` (20px), `--radius-pill`
- **Motion:** `--ease-out`, `--dur-fast` (140ms), `--dur-base` (220ms), `--dur-slow` (300ms)
