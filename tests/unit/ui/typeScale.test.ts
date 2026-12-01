// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { RotateNotice } from '@/ui/overlays/RotateNotice';
import { SaveNotice } from '@/ui/overlays/SaveNotice';
import { SoundNotice } from '@/ui/overlays/SoundNotice';
import { ensureMenuStyle } from '@/ui/settings/menuStyle';
import { applyTextScale, scaledType, TEXT_SCALE_VAR } from '@/ui/typeScale';
import { CATALOGS, createTranslator } from '@/i18n';
import { OVERLAY_CATALOGS } from '@/i18n/overlayCatalogs';

/**
 * THE SIZE OF THE TEXT (docs/PROMPT26-LOG.md F2.6): one number on the page reaches every size of text of the interface, because every style passes through `scaledType` and no size in pixels is left in it.
 */
describe('the size of the text', () => {
  it('every size in pixels becomes that size times the player\'s, and nothing else is touched', () => {
    expect(scaledType('.a { font-size:13px; } .b{font-size: 11.5px}')).toBe('.a { font-size:calc(13px * var(--tz, 1)); } .b{font-size:calc(11.5px * var(--tz, 1))}');
    for (const left of ['font-size:1.2em', 'font-size:80%', 'font-size:calc(1rem + 2px)', 'font-size: inherit', 'line-height:13px', 'width:13px']) expect(scaledType(left), left).toBe(left);
  });

  it('the player\'s number is one custom property on the root: 1 is no property at all (the design as drawn)', () => {
    applyTextScale(document, 1.5);
    expect(document.documentElement.style.getPropertyValue(TEXT_SCALE_VAR)).toBe('1.5');
    expect(document.documentElement.style.getPropertyValue('font-size'), 'what is written in rem follows the root, as a percentage of the person\'s own size').toBe('150%');
    applyTextScale(document, 1.25);
    expect(document.documentElement.style.getPropertyValue('font-size')).toBe('125%');
    applyTextScale(document, 1);
    expect(document.documentElement.style.getPropertyValue(TEXT_SCALE_VAR)).toBe('');
    expect(document.documentElement.style.getPropertyValue('font-size')).toBe('');
  });

  it('the menu, the save notice, the turn notice and the sound notice leave no size in pixels unscaled', () => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    const tr = createTranslator(CATALOGS, 'es');
    for (const [lang, entries] of Object.entries(OVERLAY_CATALOGS)) tr.extend(lang, entries);
    const host = document.createElement('div');
    document.body.appendChild(host);
    ensureMenuStyle(document);
    const parts = [new SaveNotice(host, tr), new RotateNotice(host, tr), new SoundNotice(host, tr)];
    const css = [...document.head.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n');
    expect(css.length).toBeGreaterThan(2000);
    expect(css).toContain('var(--tz, 1)');
    expect(css.match(/font-size:\s*\d+(?:\.\d+)?px/g) ?? [], 'a size in pixels that nothing scales').toEqual([]);
    for (const p of parts) p.dispose();
  });
});
