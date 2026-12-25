# UI (Web)

The web app looks like the same product as the phone. The phone's `design/specs/mobile/global/ui.md`
is authoritative for theme and color tokens; this file says only what carries over and what a
desktop adds.

## Theme and colors

- Theme follows the system by default, with the same `System | Light | Dark` choice as the phone.
- The same semantic tokens and values as the phone: `background`, `surface`, `textPrimary`,
  `textSecondary`, `border`, `bannerError`, in light and dark.
- Type accents follow the phone: Activity, Condition and Outcome keep their colors, so a person who
  uses both recognises an entry's type at a glance.

## Icons

The same icons as the phone, by the same names (Ionicons), so a feature spec names one icon for both
targets.

## Spacing and type

- The phone's spacing scale (4, 8, 12, 16, 20, 24) and type sizes, so the two read alike.
- Body text is sized for reading at a desk, not at arm's length; long comments and documents wrap at a
  comfortable line length rather than the window's full width.

## Desktop layout

- **Navigation rail** on the left at wide widths, a menu button at narrow ones (`navigation.md`).
- **Two panes** where a list and its detail are both useful — History and an entry, History and a
  graph — side by side at wide widths, one at a time at narrow ones (`global/general.md`).
- Pointer affordances a phone lacks: hover states on rows and actions, and visible keyboard focus on
  every control.
