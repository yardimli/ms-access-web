# UI color conventions

Define theme colors in `assets/theme.css`. Components should use semantic variables instead of choosing colors separately for light and dark mode:

| Role | Variable |
| --- | --- |
| Main text | `--acacia-text` |
| Secondary/help text | `--acacia-muted` |
| Disabled text | `--acacia-disabled` |
| Main background / input | `--acacia-bg` |
| Toolbar / secondary surface | `--acacia-surface`, `--acacia-surface-2` |
| Panel | `--acacia-panel` |
| Border | `--acacia-border` |
| Hover / focus background | `--acacia-hover` |
| Selection | `--acacia-selection` |
| Accent text / links | `--acacia-accent-text`, `--acacia-link` |
| Error text / background | `--acacia-error-text`, `--acacia-error-bg` |

Set foreground and background together where a component establishes a new surface. Child labels should inherit text color or use a text token. Do not fix an unreadable child by changing only its parent's background.

Keep intentional artwork, brand surfaces with white text, and user-selected color swatches separate from UI text colors. `--acacia-accent` is a surface/brand color; use `--acacia-accent-text` for readable text on ordinary surfaces.

Use tokens in the base component rule rather than adding another dark-only override. Existing overrides in `theme.css` remain for components not yet migrated; remove them only when their replacement is checked in both themes.

Run `tests/dark-contrast-browser.cjs` against a local PHP server. It checks normal, hover and keyboard-focus text in Home menus (font, size, More, Selection), validation/memo menus and secondary-text components. Enabled text must reach 4.5:1 contrast. Add new menu/surface combinations to this coverage as they are introduced.
