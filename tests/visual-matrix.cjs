// Browser QA against the offline delivery package. No service or user account.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.DRAGON_PLAYWRIGHT_MODULE || 'playwright');

(async () => {
  const browser = await chromium.launch({executablePath:process.env.DRAGON_CHROMIUM || undefined});
  try {
    const page = await browser.newPage();
    await page.goto(pathToFileURL(path.resolve('dist/pet.html')).href);
    await page.waitForSelector('.articulated .body-skin');
    await page.locator('#pet-drawer-btn').click();
    const motions = new Set();
    for (const form of ['sleepy','awake','awakened']) {
      const index = {sleepy:0, awake:2, awakened:4}[form];
      await page.locator('#pet-effort-chips [data-index="'+index+'"]').click();
      await page.locator('#pet-form-chips [data-form="'+form+'"]').click();
      for (const activity of ['idle','running','needs_input','completed','failed']) {
        await page.locator('#pet-activity-chips [data-activity="'+activity+'"]').click();
        const visual = await page.locator('#character-stage').evaluate(stage => ({
          form:stage.dataset.form, activity:stage.dataset.activity,
          animation:getComputedStyle(stage.querySelector('.dragon-motion-layer')).animationName,
          duration:getComputedStyle(stage.querySelector('.dragon-motion-layer')).animationDuration,
          plates:[...stage.querySelectorAll('.expression')].every(image => image.naturalWidth===1254)
        }));
        assert.equal(visual.form,form);
        assert.equal(visual.activity,activity);
        assert.ok(visual.plates);
        motions.add(visual.animation+' '+visual.duration);
      }
    }
    assert.equal(motions.size,15);
    await page.locator('#pet-pat-btn').click();
    assert.equal(await page.locator('.face-pat').evaluate(el=>getComputedStyle(el).display),'block');
    assert.equal(await page.locator('.dragon-eyes').evaluate(el=>getComputedStyle(el).visibility),'hidden');
    await page.bringToFront();
    const blink = await page.evaluate(() => new Promise((resolve, reject) => {
      const stage = document.querySelector('#character-stage');
      const observer = new MutationObserver(() => {
        if (!stage.classList.contains('blinking')) return;
        clearTimeout(timeout);
        observer.disconnect();
        resolve(getComputedStyle(stage.querySelector('.face-blink')).display);
      });
      const timeout = setTimeout(() => {
        observer.disconnect();
        reject(new Error('Blink not observed: form=' + stage.dataset.form + ', hidden=' + document.hidden));
      }, 8500);
      observer.observe(stage, {attributes:true, attributeFilter:['class']});
    }));
    assert.equal(blink,'block');
    await page.goto(pathToFileURL(path.resolve('dist/panel.html')).href);
    await page.waitForSelector('.articulated .body-skin');
    await page.locator('#play-show').click();
    await page.waitForFunction(()=>document.querySelector('#character-stage').dataset.form==='sleepy');
    await page.locator('#play-show').click();
    assert.equal(await page.locator('#play-show').getAttribute('aria-pressed'),'false');
    console.log('PASS offline panel/pet, 15 distinct form/activity motions, 6 plates, blink, pat and stop');
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
