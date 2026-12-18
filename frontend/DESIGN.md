# 习知 HabitLearner — DESIGN.md

Semantic design system for AI agents and humans. Sources distilled:
stitch-skills (taste-design), awesome-design-md, Impeccable (anti-slop),
shadcn/ui + tweakcn (semantic tokens), Leonardo + chroma.js (contrast
targets), Open Props (scales), Lucide (icons), Magic UI (motion restraint).

## Identity
Warm paper workbench, not a SaaS dashboard. Page `#f7f6f3`, ink `#18181b`,
one accent: warm bronze `#7a5f3d` (light) / `#c9a877` (dark). No second
brand hue. Blue/purple gradients are banned.

## Tokens (src/styles/main.css :root, HSL channels)
Use semantic names, never raw palette in new code:
`background foreground card popover primary secondary muted
muted-foreground accent accent-foreground destructive border input ring`.
Tailwind: `bg-background text-foreground bg-card text-muted-foreground
border-border ring-ring`. Legacy `--workbench-*` vars alias the same values.
Radius: `--radius .75rem`; panels 1rem, controls 12px, pills only for
primary actions/chips. Spacing `--size-1..7` (4px base). Shadows
`--shadow-1..3`, warm-tinted `rgb(41 37 32)`, never pure-black drop shadows.
Motion: `--duration-fast 150ms`, `--duration-normal 240ms`,
`--ease-out cubic-bezier(.16,1,.3,1)`. Respect prefers-reduced-motion.

## Contrast (WCAG AA, verified)
Body text >= 4.5:1, large text/icons >= 3:1.
muted-foreground `#5c5952` = 6.46:1 on page; accent 5.50:1;
dark muted `#b8b4ac` 9.21:1; dark accent 8.48:1.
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
