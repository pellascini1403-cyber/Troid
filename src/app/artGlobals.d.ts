/**
 * The art index the build found (`vite.config.ts`): the path of `public/art/index.json` relative to the page, or an empty string when there is none — and
 * then the game never loads the art code nor asks for a file (docs/ART-PIPELINE-2D.md, part C).
 */
declare const __TROID_ART_INDEX__: string;

/**
 * The audio index the build found (`vite.config.ts`): the path of `public/audio/index.json` relative to the page, or an empty string when there is none — and then the game has no sound files to ask for and plays
 * with none (docs/PROMPT18-LOG.md).
 */
declare const __TROID_AUDIO_INDEX__: string;

/**
 * Whether this build carries the tools of development (`vite.config.ts`): the labs (`?lab=`), the developer panel, the test hooks (`window.__troid`) and the addresses that open any room with any ability (`?room=`, `?unlock=`). `true` in
 * every build but the one for a store (`npm run build:store`, docs/PROMPT26-LOG.md F4.10), where it is the literal `false`: the bundler drops what is behind it, and the chunks that only it reached are never written.
 */
declare const __TROID_DEV_TOOLS__: boolean;
