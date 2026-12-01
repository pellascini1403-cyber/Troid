/**
 * THE SIZE OF THE TEXT OF THE INTERFACE (docs/PROMPT26-LOG.md F2.6): a player with poor eyesight can ask for the words of the menus, the notices, the map and the prompts to be a quarter or a half bigger. Every part of the interface writes its
 * sizes in pixels, as designed; this turns each of them into `calc(Npx * var(--tz, 1))`, where `--tz` is one number on the page (1 = as designed). So one setting reaches every text with no part of the interface knowing about it, and a part that
 * is made later gets it for free by passing its style through `scaledType`.
 *
 * Sizes in pixels are turned (`font-size: 13px`); sizes in `rem` follow the root, whose size `applyTextScale` sets as a percentage (so the size the person's own browser is set to is still the base); a size in `em` or `%` follows what it is inside of. The HUD, whose plates are fixed pictures, has its own size (`hudScale`).
 */
export const TEXT_SCALE_VAR = '--tz';

/** The style with every `font-size` in pixels scaled by the player's text size. */
export function scaledType(css: string): string {
  return css.replace(/font-size:\s*(\d+(?:\.\d+)?)px/g, `font-size:calc($1px * var(${TEXT_SCALE_VAR}, 1))`);
}

/** Puts the player's text size on the page: one custom property on the root, read by every scaled size. */
export function applyTextScale(doc: Document, scale: number): void {
  const root = doc.documentElement;
  if (scale === 1) {
    root.style.removeProperty(TEXT_SCALE_VAR);
    root.style.removeProperty('font-size');
  } else {
    root.style.setProperty(TEXT_SCALE_VAR, String(scale));
    // (what is written in `rem` — most of the menu — follows the root: a percentage of whatever size the person's own browser is set to, which a fixed number of pixels would override)
    root.style.setProperty('font-size', `${Math.round(scale * 100)}%`);
  }
}
