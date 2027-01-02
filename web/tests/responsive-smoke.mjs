import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';

const VIEWPORTS = [
  { width: 2560, height: 1440 },
  { width: 1920, height: 1080 },
  { width: 1280, height: 800 },
  { width: 812, height: 375 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
  { width: 375, height: 812 },
  { width: 320, height: 568 },
  { width: 280, height: 653 },
];

import net from 'node:net';

const REQUESTED_PORT = Number(process.env.SMOKE_PORT || 0);
const DIST_DIR = resolve(process.cwd(), 'dist');

async function resolvePort() {
  if (REQUESTED_PORT > 0) return REQUESTED_PORT;
  return new Promise((resolvePortNum, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 4179;
      srv.close((err) => (err ? reject(err) : resolvePortNum(port)));
    });
  });
}

function findFallbackExecutable() {
  if (process.env.PLAYWRIGHT_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_EXECUTABLE_PATH;
  }
  const defaultPath = chromium.executablePath();
  if (existsSync(defaultPath)) return undefined;

  const cacheDir =
    process.platform === 'win32'
      ? join(process.env.LOCALAPPDATA || '', 'ms-playwright')
      : join(process.env.HOME || '', '.cache', 'ms-playwright');

  if (!existsSync(cacheDir)) return undefined;

  const entries = readdirSync(cacheDir).filter((name) => name.startsWith('chromium_headless_shell-'));
  entries.sort().reverse();
  for (const dir of entries) {
    const candidate =
      process.platform === 'win32'
        ? join(cacheDir, dir, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe')
        : join(cacheDir, dir, 'chrome-linux', 'headless_shell');
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for preview server at ${url}`);
}

async function waitNextFrames(page) {
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
}

async function clickIfVisible(locator, page) {
  if ((await locator.count()) === 0) return false;
  const first = locator.first();
  if (!(await first.isVisible())) return false;
  await first.click();
  await waitNextFrames(page);
  return true;
}

async function detectOverflows(page, viewportLabel, stateLabel) {
  return page.evaluate(
    ({ vpLabel, stLabel }) => {
      const SCROLL_SELECTOR =
        '[data-scroll-container], .table-wrap, .eval-chart-scroll, .standings-heatmap-wrap, .dash-spark-strip, .eval-rail-list, .eval-kpi-strip, .tracker-round-strip, .pred-podium-stage, .pred-constructor-strip, .standings-h2h-grid, .standings-chart-legend, .pitwall-session-rail, .whatif-driver-list';
      const SKIP_TAGS = new Set([
        'HTML',
        'BODY',
        'HEAD',
        'SCRIPT',
        'STYLE',
        'META',
        'LINK',
        'TITLE',
        'PATH',
        'LINE',
        'RECT',
        'CIRCLE',
        'POLYGON',
        'POLYLINE',
        'TEXT',
        'TSPAN',
        'G',
        'DEFS',
        'PATTERN',
        'CLIPPATH',
      ]);

      const vw = window.innerWidth;
      const results = [];
      const all = document.querySelectorAll('*');

      for (const el of all) {
        if (SKIP_TAGS.has(el.tagName.toUpperCase())) continue;

        // Ignore elements inside designated scroll containers
        const scrollAncestor = el.parentElement?.closest(SCROLL_SELECTOR);
        if (scrollAncestor) continue;

        const style = window.getComputedStyle(el);
        if (
          style.display === 'none' ||
          style.visibility === 'hidden' ||
          parseFloat(style.opacity || '1') === 0
        ) {
          continue;
        }

        const rect = el.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) continue;

        const panel = el.closest('.panel');
        const panelRect =
          panel && panel !== el ? panel.getBoundingClientRect() : null;

        let overflowPx = 0;
        let boundType = '';
        let boundWidth = vw;

        const vpRightOverflow = rect.right - vw;
        const vpLeftOverflow = -rect.left;
        if (vpRightOverflow > 1 || vpLeftOverflow > 1) {
          const ov = Math.max(vpRightOverflow, vpLeftOverflow);
          if (ov > overflowPx) {
            overflowPx = ov;
            boundType = vpRightOverflow > vpLeftOverflow ? 'viewport-right' : 'viewport-left';
            boundWidth = vw;
          }
        }

        if (panelRect) {
          const pRightOverflow = rect.right - panelRect.right;
          const pLeftOverflow = panelRect.left - rect.left;
          if (pRightOverflow > 1 || pLeftOverflow > 1) {
            const ov = Math.max(pRightOverflow, pLeftOverflow);
            if (ov > overflowPx) {
              overflowPx = ov;
              boundType = pRightOverflow > pLeftOverflow ? 'panel-right' : 'panel-left';
              boundWidth = Math.round(panelRect.width);
            }
          }
        }

        if (overflowPx > 1) {
          const tag = el.tagName.toLowerCase();
          const idPart = el.id ? `#${el.id}` : '';
          const clsStr =
            typeof el.className === 'string'
              ? el.className
                  .trim()
                  .split(/\s+/)
                  .filter(Boolean)
                  .slice(0, 3)
                  .map((c) => `.${c}`)
                  .join('')
              : '';
          const selector = `${tag}${idPart}${clsStr}`;
          const text = (el.textContent || '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 40);

          results.push({
            viewport: vpLabel,
            state: stLabel,
            selector,
            text,
            elWidth: Math.round(rect.width),
            boundWidth,
            boundType,
            overflowPx: Math.round(overflowPx * 10) / 10,
          });
        }
      }

      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: vw,
        items: results,
      };
    },
    { vpLabel: viewportLabel, stLabel: stateLabel },
  );
}

async function main() {
  if (!existsSync(DIST_DIR)) {
    throw new Error('dist/ not found. Run "npm run build" first.');
  }

  const port = await resolvePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const viteBin = resolve(process.cwd(), 'node_modules', 'vite', 'bin', 'vite.js');
  const server = spawn(
    process.execPath,
    [viteBin, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
    { stdio: 'pipe' },
  );

  let serverLogs = '';
  server.stderr?.on('data', (chunk) => {
    serverLogs += String(chunk);
  });

  const allFindings = [];
  const docOverflows = [];
  const pageErrors = [];
  const consoleErrors = [];
  const statesRun = new Set();
  let browser;

  try {
    await waitForServer(baseUrl);
    const executablePath = findFallbackExecutable();
    browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
    });
    const context = await browser.newContext();
    const page = await context.newPage();

    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    // Serve local web/public/data/* (since vite build prunes manifest & predictions from dist/data)
    const PUBLIC_DATA_DIR = resolve(process.cwd(), 'public', 'data');
    await page.route('**/data/**', async (route) => {
      const file = route.request().url().split('/data/')[1]?.split('?')[0];
      if (file) {
        const localPath = join(PUBLIC_DATA_DIR, file);
        if (existsSync(localPath)) {
          const body = readFileSync(localPath, 'utf-8');
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            headers: { 'access-control-allow-origin': '*' },
            body,
          });
          return;
        }
      }
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: '{}',
      });
    });

    await page.goto(baseUrl, { waitUntil: 'networkidle' });

    const measure = async (vpLabel, stateLabel) => {
      statesRun.add(stateLabel);
      const res = await detectOverflows(page, vpLabel, stateLabel);
      if (res.scrollWidth > res.innerWidth) {
        docOverflows.push(`${vpLabel} [${stateLabel}]: scrollWidth (${res.scrollWidth}) > innerWidth (${res.innerWidth})`);
      }
      for (const item of res.items) {
        allFindings.push(item);
      }
    };

    for (const vp of VIEWPORTS) {
      const vpLabel = `${vp.width}x${vp.height}`;
      await page.setViewportSize(vp);

      // 1. Circuit tab
      await page.locator('#nav-tab-dashboard').click();
      await page.locator('h1.view-h1 >> visible=true').first().waitFor({ state: 'visible' });
      await waitNextFrames(page);
      await measure(vpLabel, 'Circuit / Default');

      if (await clickIfVisible(page.locator('.dash-spark-col').nth(2), page, 200)) {
        await measure(vpLabel, 'Circuit / Spark Bar');
      }

      // 2. Prediction tab
      await page.locator('#nav-tab-predict').click();
      await page.locator('h1.view-h1 >> visible=true').first().waitFor({ state: 'visible' });
      await waitNextFrames(page);
      await clickIfVisible(page.getByRole('button', { name: 'TABLE', exact: true }), page, 200);
      await measure(vpLabel, 'Prediction / TABLE');

      if (await clickIfVisible(page.getByRole('button', { name: 'SPLIT', exact: true }), page, 220)) {
        await measure(vpLabel, 'Prediction / SPLIT (FLOW)');
        for (const lens of ['ODDS', 'FOCUS', 'STINTS', 'PULSE']) {
          if (await clickIfVisible(page.getByRole('tab', { name: lens, exact: true }), page, 160)) {
            await measure(vpLabel, `Prediction / SPLIT (${lens})`);
          }
        }
      }

      await clickIfVisible(page.getByRole('button', { name: 'TABLE', exact: true }), page, 200);
      if (await clickIfVisible(page.locator('tr.pred-row-clickable').first(), page, 200)) {
        await measure(vpLabel, 'Prediction / Row Expanded');
      }

      if (await clickIfVisible(page.locator('button.whatif-sim-btn'), page, 200)) {
        await measure(vpLabel, 'Prediction / WHAT-IF Open');

        // Verify .whatif-driver-list last row is not clipped when scrolled to bottom
        const whatIfLastRowClip = await page.evaluate(() => {
          const list = document.querySelector('.whatif-driver-list');
          const rows = list?.querySelectorAll('.whatif-driver-row');
          if (!list || !rows || rows.length === 0) return null;
          list.scrollTop = list.scrollHeight;
          const listRect = list.getBoundingClientRect();
          const lastRect = rows[rows.length - 1].getBoundingClientRect();
          const clipPx = Math.round((lastRect.bottom - listRect.bottom) * 10) / 10;
          return clipPx > 1 ? clipPx : 0;
        });
        if (whatIfLastRowClip && whatIfLastRowClip > 0) {
          allFindings.push({
            viewport: vpLabel,
            state: 'Prediction / WHAT-IF Open',
            selector: '.whatif-driver-list .whatif-driver-row:last-child',
            text: 'Last driver row bottom clipped',
            elWidth: 0,
            boundWidth: 0,
            boundType: 'scroll-bottom',
            overflowPx: whatIfLastRowClip,
          });
        }

        if (await clickIfVisible(page.getByRole('button', { name: 'Rain Chaos', exact: true }), page, 200)) {
          await measure(vpLabel, 'Prediction / WHAT-IF Rain Chaos');
        }
        if (await clickIfVisible(page.getByRole('button', { name: 'Pole DNF', exact: true }), page, 200)) {
          await measure(vpLabel, 'Prediction / WHAT-IF Pole DNF');
        }
        if (await clickIfVisible(page.getByRole('button', { name: 'Reverse Top-6', exact: true }), page, 200)) {
          await measure(vpLabel, 'Prediction / WHAT-IF Reverse Top-6');
        }
        if (await clickIfVisible(page.getByRole('button', { name: 'SPLIT', exact: true }), page, 220)) {
          await measure(vpLabel, 'Prediction / WHAT-IF + SPLIT');
          await clickIfVisible(page.getByRole('button', { name: 'TABLE', exact: true }), page, 160);
        }
        await clickIfVisible(page.getByRole('button', { name: 'Reset All', exact: true }), page, 150);
        await clickIfVisible(page.locator('button.whatif-sim-btn'), page, 150);
      }

      // Assert mobile nav tabs (320px–380px) are not horizontally clipped
      if (vp.width <= 380) {
        const navClips = await page.evaluate(() => {
          const btns = Array.from(document.querySelectorAll('.topbar .seg-btn'));
          return btns
            .filter((b) => b.scrollWidth > b.clientWidth + 1)
            .map((b) => ({
              text: (b.textContent || '').trim(),
              scrollWidth: b.scrollWidth,
              clientWidth: b.clientWidth,
            }));
        });
        for (const c of navClips) {
          allFindings.push({
            viewport: vpLabel,
            state: 'Topbar Mobile Nav',
            selector: '.topbar .seg-btn',
            text: c.text,
            elWidth: c.scrollWidth,
            boundWidth: c.clientWidth,
            boundType: 'nav-clip',
            overflowPx: c.scrollWidth - c.clientWidth,
          });
        }
      }

      // 3. Evaluation tab
      await page.locator('#nav-tab-evaluations').click();
      await page.locator('h1.view-h1 >> visible=true').first().waitFor({ state: 'visible' });
      await waitNextFrames(page);
      await clickIfVisible(page.getByRole('button', { name: 'BASELINE', exact: true }), page, 200);
      await measure(vpLabel, 'Evaluation / BASELINE');

      if (await clickIfVisible(page.getByRole('button', { name: 'SCATTER', exact: true }), page, 200)) {
        await measure(vpLabel, 'Evaluation / SCATTER');
      }

      if (await clickIfVisible(page.getByRole('button', { name: 'RELIABILITY', exact: true }), page, 200)) {
        await measure(vpLabel, 'Evaluation / RELIABILITY');
      }

      if (await clickIfVisible(page.getByRole('button', { name: /SHOW ROUND LOG/i }), page, 220)) {
        await measure(vpLabel, 'Evaluation / Round Log');
      }

      if (vp.width === 1280 || vp.width === 375) {
        const stripVisible = await page.evaluate(() => {
          const el = document.querySelector('.tracker-round-strip');
          if (!el) return null;
          return getComputedStyle(el).display !== 'none';
        });
        const expectedVisible = vp.width === 375;
        if (stripVisible !== null && stripVisible !== expectedVisible) {
          allFindings.push({
            viewport: vpLabel,
            state: 'Evaluation / Tracker Strip',
            selector: '.tracker-round-strip',
            text: `expected display !== none to be ${expectedVisible}, got ${stripVisible}`,
            elWidth: vp.width,
            boundWidth: vp.width,
            boundType: 'visibility-mismatch',
            overflowPx: 1,
          });
        }
      }

      // 4. Standings tab
      await page.locator('#nav-tab-standings').click();
      await page.locator('h1.view-h1 >> visible=true').first().waitFor({ state: 'visible' });
      await waitNextFrames(page);
      await clickIfVisible(page.getByRole('tab', { name: 'WDC (Drivers)' }), page, 200);
      await measure(vpLabel, 'Standings / WDC');

      if (await clickIfVisible(page.getByRole('tab', { name: 'WCC (Constructors)' }), page, 200)) {
        await measure(vpLabel, 'Standings / WCC');
      }

      if (await clickIfVisible(page.getByRole('tab', { name: 'SPRINT', exact: true }), page, 200)) {
        await measure(vpLabel, 'Standings / SPRINT');
      }

      await clickIfVisible(page.getByRole('tab', { name: 'WDC (Drivers)' }), page, 200);
      if (await clickIfVisible(page.getByRole('button', { name: /^ALL \(\d+\)$/ }), page, 200)) {
        await measure(vpLabel, 'Standings / ALL Cohort');
      }

      if (await clickIfVisible(page.getByRole('button', { name: 'POSITIONS', exact: true }), page, 200)) {
        await measure(vpLabel, 'Standings / POSITIONS');
      }

      if (await clickIfVisible(page.getByRole('button', { name: 'SHOW MATRIX', exact: true }), page, 220)) {
        await measure(vpLabel, 'Standings / SHOW MATRIX');
      }

      const reliabilityCheck = await page.evaluate(() => {
        const hasScatterBtn = Array.from(document.querySelectorAll('button')).some((b) =>
          (b.textContent || '').includes('DNF SCATTER'),
        );
        const relPanel = Array.from(document.querySelectorAll('.panel')).find((p) =>
          (p.textContent || '').includes('Constructor Reliability'),
        );
        const hasTable = Boolean(relPanel && relPanel.querySelector('table.timing-table'));
        return { hasScatterBtn, hasTable };
      });
      if (reliabilityCheck.hasScatterBtn || !reliabilityCheck.hasTable) {
        allFindings.push({
          viewport: vpLabel,
          state: 'Standings / Reliability Table',
          selector: '.panel (Constructor Reliability)',
          text: `hasScatterBtn=${reliabilityCheck.hasScatterBtn}, hasTable=${reliabilityCheck.hasTable}`,
          elWidth: vp.width,
          boundWidth: vp.width,
          boundType: 'reliability-table-check',
          overflowPx: 1,
        });
      }

      // 5. About view (via footer link)
      const aboutLink = page.locator('.site-footer-links a', { hasText: 'About' }).first();
      if (await aboutLink.isVisible()) {
        await aboutLink.click();
        await page.locator('h1.about-h1').waitFor({ state: 'visible' });
        await waitNextFrames(page);
        await measure(vpLabel, 'About / Default');
      }
    }

    // Deduplicate by viewport + state + selector + boundType
    const dedupMap = new Map();
    for (const f of allFindings) {
      const key = `${f.viewport}|${f.state}|${f.selector}|${f.boundType}`;
      const existing = dedupMap.get(key);
      if (!existing || f.overflowPx > existing.overflowPx) {
        dedupMap.set(key, f);
      }
    }
    const deduped = Array.from(dedupMap.values());

    console.log(`States audited: ${[...statesRun].join(', ')}`);
    console.log(`Document overflows: ${docOverflows.length}`);
    console.log(`Element bounding-box overflows (deduped): ${deduped.length}`);
    console.log(`Page errors: ${pageErrors.length}`);
    console.log(`Console errors: ${consoleErrors.length}`);

    if (docOverflows.length > 0) {
      console.log('\n=== DOCUMENT OVERFLOWS ===');
      for (const d of docOverflows) console.log(`  - ${d}`);
    }

    if (deduped.length > 0) {
      console.log('\n=== ELEMENT OVERFLOWS TABLE ===');
      console.log('| Viewport | Tab / Mode | Selector | Text | Width vs Bound | Overflow px |');
      console.log('| :--- | :--- | :--- | :--- | :--- | :--- |');
      for (const f of deduped) {
        console.log(
          `| ${f.viewport} | ${f.state} | \`${f.selector}\` | ${f.text || '—'} | ${f.elWidth}px vs ${f.boundWidth}px (${f.boundType}) | ${f.overflowPx}px |`,
        );
      }
    }

    if (pageErrors.length > 0) {
      console.log('\n=== PAGE ERRORS ===');
      for (const e of pageErrors) console.log(`  - ${e}`);
    }
    if (consoleErrors.length > 0) {
      console.log('\n=== CONSOLE ERRORS ===');
      for (const e of consoleErrors) console.log(`  - ${e}`);
    }

    if (deduped.length > 0 || docOverflows.length > 0 || pageErrors.length > 0 || consoleErrors.length > 0) {
      process.exitCode = 1;
    } else {
      console.log(
        `\nResponsive DOM audit PASSED: ${VIEWPORTS.length} viewports x ${statesRun.size} states, 0 overflows, 0 errors.`,
      );
    }
  } finally {
    if (browser) await browser.close();
    if (!server.killed) {
      if (process.platform === 'win32' && server.pid) {
        spawn('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
      } else {
        server.kill('SIGTERM');
      }
    }
    if (process.exitCode && serverLogs) {
      console.error(serverLogs);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
