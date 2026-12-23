# 习知 HabitLearner — DESIGN.md

Semantic design system for AI agents and humans. Sources distilled:
stitch-skills (taste-design), awesome-design-md, Impeccable (anti-slop),
shadcn/ui + tweakcn (semantic tokens), Leonardo + chroma.js (contrast
targets), Open Props (scales), Lucide (icons), Magic UI (motion restraint).

## Identity
Neutral black/white/gray workbench (mobile-aligned, 2026-12-23 去铜色),
not a SaaS dashboard. Page `#f4f4f5`, ink `#18181b`, one accent:
near-black `#18181b` (light) / near-white `#fafafa` (dark), soft gray
`#52525b` / `#a1a1aa`, soft gray fill `#f4f4f5`. Hierarchy from gray
scale, weight and borders. No warm/brand hue; semantic status colors
(success/warning/error) and user-picked colors are exempt.
Blue/purple gradients are banned.

## Tokens (src/styles/main.css :root, HSL channels)
Use semantic names, never raw palette in new code:
`background foreground card popover primary secondary muted
muted-foreground accent accent-foreground destructive border input ring`.
Tailwind: `bg-background text-foreground bg-card text-muted-foreground
border-border ring-ring`. Legacy `--workbench-*` vars alias the same values.
Radius: `--radius .75rem`; panels 1rem, controls 12px, pills only for
primary actions/chips. Spacing `--size-1..7` (4px base). Shadows
`--shadow-1..3`, zinc-tinted `rgb(24 24 27)`.
Motion: `--duration-fast 150ms`, `--duration-normal 240ms`,
`--ease-out cubic-bezier(.16,1,.3,1)`. Respect prefers-reduced-motion.

## Contrast (WCAG AA, verified)
Body text >= 4.5:1, large text/icons >= 3:1.
accent `#18181b` on page `#f4f4f5` = 16.1:1; dark accent `#fafafa`
on `#09090b` = 19.1:1; accent-foreground flips with mode
(`--workbench-accent-foreground`) so accent-filled controls stay legible.
Status: success-600 `#15803d`, warning-600 `#b45309`, error-600 `#dc2626`
(all >= 4.5:1 on white). Status must never be gray-only or color-only:
pair with icon + text. Placeholder is zinc-500, not zinc-400.

## Icons
Lucide only, via `components/ui/AppIcon.vue`. 24 grid, stroke 1.75,
sizes 14/16/18/20. No emoji as UI icons (user-chosen habit icons exempt).
No new hand-drawn inline SVG for actions.

## Anti-slop rules (Impeccable)
- No purple/blue gradient, no gradient text, no shine-sweep hover.
- Glassmorphism is seasoning: blur 12px, saturate <=130%, surface alpha
  >= .88. Content panels are near-solid.
- No scale-on-hover for inputs/icons, no translate-x list items,
  no bounce except pet/celebration.
- One accent, one radius family, one shadow family per screen.
- Hierarchy from size/weight/space, not from decoration.
- Magic UI-style animated effects only on landing/celebration, never
  in the daily workbench loop.

## Typography
Geist Sans / PingFang SC. Page title 24/600 tracking-tight, section 18/600,
body 14-15/1.65, meta 11-12 muted. Eyebrow labels 11px, letter-spacing
.18em, uppercase, muted — sparingly (max one per panel).
