import { chromium } from 'playwright';

const URL = process.env.URL ?? 'http://localhost:2430/builder-3d';

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  // ループを含むコースを注入
  await page.evaluate(() => {
    (window as unknown as { __builder3d: { setPieces: (k: string[]) => void } }).__builder3d
      .setPieces(['station', 'lift', 'down', 'straight', 'loop', 'straight', 'brake']);
  });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: '/tmp/builder3d-loop.png' });

  // ゼロGロール + レイブン
  await page.evaluate(() => {
    (window as unknown as { __builder3d: { setPieces: (k: string[]) => void } }).__builder3d
      .setPieces(['station', 'lift', 'down', 'zero_g_roll', 'straight', 'raven_r', 'straight', 'brake']);
  });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: '/tmp/builder3d-roll.png' });

  await browser.close();
  console.log('saved: /tmp/builder3d-loop.png, /tmp/builder3d-roll.png');
})();
