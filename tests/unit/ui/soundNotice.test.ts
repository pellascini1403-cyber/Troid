// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTranslator, CATALOGS } from '@/i18n';
import { OVERLAY_CATALOGS } from '@/i18n/overlayCatalogs';
import { SoundNotice } from '@/ui/overlays/SoundNotice';

/**
 * THE LINE THAT SAYS WHY THERE IS NO SOUND (docs/PROMPT26-LOG.md F2.5): closed until the page wants it, a polite status that no key and no click can reach, in the language of the player, and gone the moment it is not wanted.
 */
describe('the notice that says why there is no sound', () => {
  let host: HTMLDivElement;
  let notice: SoundNotice;
  const tr = createTranslator(CATALOGS, 'es');
  for (const [lang, entries] of Object.entries(OVERLAY_CATALOGS)) tr.extend(lang, entries);

  beforeEach(() => {
    document.body.innerHTML = '';
    document.head.innerHTML = '';
    tr.setLocale('es');
    host = document.createElement('div');
    document.body.appendChild(host);
    notice = new SoundNotice(host, tr);
  });
  afterEach(() => notice.dispose());

  const line = (): HTMLElement => host.querySelector('[data-testid="sound-notice"]') as HTMLElement;

  it('is closed until the page wants it, and a polite status line (it is read once, it takes no press)', () => {
    expect(notice.isOpen).toBe(false);
    expect(line().dataset['open']).toBe('0');
    expect(line().getAttribute('role')).toBe('status');
    expect(line().getAttribute('aria-live')).toBe('polite');
    expect(line().querySelector('button'), 'a hint, not a button').toBeNull();
  });

  it('shows when the page wants it and goes the moment it does not', () => {
    notice.want(true);
    expect(notice.isOpen).toBe(true);
    expect(line().dataset['open']).toBe('1');
    notice.want(false);
    expect(notice.isOpen).toBe(false);
  });

  it('says what to do, in both languages: the browser does not count a pad button; press a key or touch the screen', () => {
    expect(line().textContent).toMatch(/botón del mando/);
    expect(line().textContent).toMatch(/tecla o toca la pantalla/);
    tr.setLocale('en');
    expect(line().textContent).toMatch(/gamepad button/);
    expect(line().textContent).toMatch(/key or touch the screen/);
  });

  it('is taken away with the page: nothing is left in the document', () => {
    notice.dispose();
    expect(host.querySelector('[data-testid="sound-notice"]')).toBeNull();
  });
});
