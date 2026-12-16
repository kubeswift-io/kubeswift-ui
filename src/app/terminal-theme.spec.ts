import { describe, expect, it } from 'vitest';
import { terminalTheme } from './terminal-theme';

describe('terminalTheme', () => {
  it('reads the colours from the design tokens on the element', () => {
    const el = document.createElement('div');
    el.style.setProperty('--code', '#000001');
    el.style.setProperty('--code-ink', '#000002');
    el.style.setProperty('--signal', '#000003');
    document.body.appendChild(el);
    const t = terminalTheme(el);
    expect(t.background).toBe('#000001');
    expect(t.foreground).toBe('#000002');
    expect(t.cursor).toBe('#000003');
    el.remove();
  });

  it('falls back to the dark token values when no tokens are set', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const t = terminalTheme(el);
    expect(t.background).toBe('#04060D');
    expect(t.foreground).toBe('#F3F4F7');
    el.remove();
  });
});
