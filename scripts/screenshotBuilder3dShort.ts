import { chromium } from 'playwright';

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto('http://localhost:2430/builder-3d', { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  // 駅+リフト+くだり だけの短い未完成コース
  await page.evaluate(() => {
    (window as unknown as { __builder3d: { setPieces: (k: string[]) => void } }).__builder3d
      .setPieces(['station', 'lift', 'down']);
  });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: '/tmp/builder3d-short.png' });

  // 試運転ボタンのリンク先
  const href = await page.getAttribute('a:has-text("試運転")', 'href');
  console.log('試運転 URL:', href?.substring(0, 80) + '...');

  // 実際に試運転してみる
  if (href) {
    await page.goto('http://localhost:2430' + href, { waitUntil: 'networkidle' });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: '/tmp/builder3d-simulator.png' });
  }

  await browser.close();
  console.log('saved: /tmp/builder3d-short.png, /tmp/builder3d-simulator.png');
})();
