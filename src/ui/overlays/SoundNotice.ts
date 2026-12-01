import { DisposableStore } from '@/core/lifecycle';
import type { Translator } from '@/i18n/translator';
import { cssHex, PALETTE } from '@/presentation/palette';
import { scaledType } from '@/ui/typeScale';

const STYLE_ID = 'troid-sound-style';
const rgba = (hex: number, a: number): string => `rgba(${(hex >> 16) & 255},${(hex >> 8) & 255},${hex & 255},${a})`;

function soundCss(): string {
  const white = cssHex(PALETTE.whiteHot);
  return `
.troid-sound { position:absolute; left:50%; bottom:calc(14px + env(safe-area-inset-bottom, 0px)); z-index:27; display:none; transform:translateX(-50%); width:max-content; max-width:min(520px, calc(100vw - 24px)); box-sizing:border-box; padding:9px 14px; border-radius:10px;
  font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; font-size:14px; line-height:1.35; text-align:center; color:${white}; background:${rgba(PALETTE.uiPanel, 0.92)}; border:1px solid ${rgba(PALETTE.energyCore, 0.6)}; pointer-events:none; }
.troid-sound[data-open="1"] { display:block; }
`;
}

/**
 * THE LINE THAT SAYS WHY THERE IS NO SOUND (DOM, docs/PROMPT26-LOG.md F2.5): a browser does not count a button of a gamepad as the gesture that lets a page make sound, so a game played with the pad alone is silent and says nothing.
 * While the page wants it (`want`: the pad is the device in use and the sound is still locked) it hangs at the bottom of the window, a status that a screen reader reads once, and it goes by itself the moment the sound wakes. It
 * takes no press (a hint, not a button) and every word is the translator's.
 */
export class SoundNotice {
  readonly root: HTMLDivElement;
  private readonly store = new DisposableStore();

  constructor(
    parent: HTMLElement,
    private readonly translator: Translator,
  ) {
    const doc = parent.ownerDocument;
    if (!doc.getElementById(STYLE_ID)) {
      const style = doc.createElement('style');
      style.id = STYLE_ID;
      style.appendChild(doc.createTextNode(scaledType(soundCss())));
      doc.head.appendChild(style);
    }
    this.root = doc.createElement('div');
    this.root.className = 'troid-sound';
    this.root.dataset['testid'] = 'sound-notice';
    this.root.dataset['open'] = '0';
    this.root.setAttribute('role', 'status');
    this.root.setAttribute('aria-live', 'polite');
    parent.appendChild(this.root);
    this.refreshTexts();
    this.store.add(translator.changed.subscribe(() => this.refreshTexts()));
  }

  get isOpen(): boolean {
    return this.root.dataset['open'] === '1';
  }

  /** The page says whether the line is wanted. */
  want(wanted: boolean): void {
    this.root.dataset['open'] = wanted ? '1' : '0';
  }

  dispose(): void {
    this.store.dispose();
    this.root.remove();
  }

  private refreshTexts(): void {
    this.root.textContent = this.translator.t('sound.locked');
  }
}
