import { chromium } from 'playwright';

const URL = process.env.URL ?? 'http://localhost:2430/builder-3d';
const OUT = process.env.OUT ?? '/tmp/builder3d.png';

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: OUT, fullPage: false });
  await browser.close();
  console.log('saved:', OUT);
})();
