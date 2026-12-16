import type { ITheme } from '@xterm/xterm';

/**
 * xterm draws on a canvas, so it needs literal colours rather than CSS
 * variables. Read them from the KubeSwift design tokens on the element: the
 * terminal panels set data-theme="dark", so the tokens resolve to their dark
 * values in both console themes. The fallbacks are those same token values,
 * for environments without computed styles (unit tests).
 */
export function terminalTheme(el: Element): ITheme {
  const css = getComputedStyle(el);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    background: v('--code', '#04060D'),
    foreground: v('--code-ink', '#F3F4F7'),
    cursor: v('--signal', '#DCE351'),
    cursorAccent: v('--code', '#04060D'),
    selectionBackground: 'rgba(220, 227, 81, 0.25)',
  };
}

/** The terminal font: IBM Plex Mono from the design tokens, then system monospace. */
export const TERMINAL_FONT = "'IBM Plex Mono', ui-monospace, Menlo, Consolas, monospace";
