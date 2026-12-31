import { chromium } from 'playwright';

async function run() {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  
  page.on('console', msg => {
    if (msg.type() === 'error') {
      console.log('[console.error]', msg.text());
    }
  });
  page.on('pageerror', err => {
    console.log('[pageerror]', err.message);
  });
  
  await page.goto('http://127.0.0.1:4173/');
  await page.waitForTimeout(5000);
  
  const bodyText = await page.textContent('body');
  console.log('BODY:', bodyText?.slice(0, 200));
  
  await browser.close();
}

run().catch(console.error);
