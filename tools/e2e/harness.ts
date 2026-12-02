import { existsSync } from 'node:fs';
import { chromium, type Browser, type BrowserContext, type Page, type ConsoleMessage } from 'playwright-core';
import { createServer, preview, type PreviewServer, type ViteDevServer } from 'vite';
import { startCoverage } from './coverage';

/**
 * The Chromium to drive: `TROID_CHROMIUM` when it is set; the one preinstalled in the cloud container when it is there; else the one Playwright installed (`npx playwright-core install chromium`, which is what
 * the CI job does) — `undefined` lets `chromium.launch` find it.
 */
export const CHROMIUM_PATH: string | undefined = process.env.TROID_CHROMIUM ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);

export interface DevServer {
  url: string;
  close(): Promise<void>;
}

/** Starts a Vite dev server on a free port for the duration of a script. */
export async function startServer(): Promise<DevServer> {
  const server: ViteDevServer = await createServer({
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 5199, strictPort: false },
  });
  await server.listen();
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error('Vite did not report a local URL');
  return { url: url.replace(/\/$/, ''), close: () => server.close() };
}

/** Serves the PRODUCTION build (`dist/`, or the folder asked for: the package for a store is in `dist-store/`) — proves relative base paths and copied assets work. */
export async function startPreview(outDir?: string): Promise<DevServer> {
  const server: PreviewServer = await preview({
    logLevel: 'error',
    ...(outDir ? { build: { outDir } } : {}),
    preview: { host: '127.0.0.1', port: 5198, strictPort: false },
  });
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error('Vite preview did not report a local URL');
  return { url: url.replace(/\/$/, ''), close: () => new Promise((res) => server.httpServer.close(() => res())) };
}

export async function launchBrowser(): Promise<Browser> {
  return chromium.launch({
    ...(CHROMIUM_PATH ? { executablePath: CHROMIUM_PATH } : {}),
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
}

export interface OpenOptions {
  width?: number;
  height?: number;
  dpr?: number;
  touch?: boolean;
  /** Runs on the new context BEFORE the page is navigated: where a scenario installs what the page's very first requests must find (served files, listeners). */
  prepare?: (context: BrowserContext) => Promise<void>;
  /** Whether `ctx.open` waits for the cosmetic chunks (the effects, the views of a boss, the rigs, the overlays, the sound) to be in. A scenario that REFUSES one of them says `false`: it would be waiting for what it has made not come. */
  waitForCosmetics?: boolean;
}

export interface OpenedPage {
  page: Page;
  /** console.error / pageerror / failed requests collected since load. */
  errors: string[];
  warnings: string[];
}

/** iPhone-class landscape by default: the size every visual decision is validated at. */
export async function openPage(browser: Browser, url: string, opts: OpenOptions = {}): Promise<OpenedPage> {
  const context = await browser.newContext({
    viewport: { width: opts.width ?? 844, height: opts.height ?? 390 },
    deviceScaleFactor: opts.dpr ?? 1,
    hasTouch: opts.touch ?? false,
    isMobile: opts.touch ?? false,
  });
  await opts.prepare?.(context);
  const page = await context.newPage();
  await startCoverage(page, new URL(url).origin); // (`TROID_COVERAGE=<dir>`: the profiler is on from the first byte the page loads, and survives the page being loaded again; otherwise nothing)
  const errors: string[] = [];
  const warnings: string[] = [];
  page.on('console', (m: ConsoleMessage) => {
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
    else if (m.type() === 'warning') warnings.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) => {
    const reason = r.failure()?.errorText ?? '';
    if (reason.includes('ERR_ABORTED')) return; // navigation / HMR reload aborting in-flight module fetches
    errors.push(`requestfailed: ${r.url()} ${reason}`);
  });
  await page.goto(url, { waitUntil: 'load' });
  return { page, errors, warnings };
}
