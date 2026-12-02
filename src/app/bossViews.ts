/**
 * What the player SEES of a boss (docs/PROMPT6-LOG.md S29): the column of the Ink Warden with the warnings of its attacks, and its bar. They are
 * cosmetic and the first room has no boss, so they travel in a chunk of their own — fetched with the effects, once the first frame is up — and
 * the cold start of R1 does not carry them. The boss itself (its simulation) is in the main chunk: it never waits for its picture.
 */
export { BossView, type BossLike } from '@/render/BossView';
export { GuardianView, type GuardianLike } from '@/render/GuardianView';
/** The canopies of crystal in the chamber of a boss (docs/PROMPT26-LOG.md F3.7): only a boss's room has them, so they are drawn by code that travels with the bosses'. */
export { PieceView, type PieceLike } from '@/render/PieceView';
export { BossBarView } from '@/ui/hud/BossBarView';
