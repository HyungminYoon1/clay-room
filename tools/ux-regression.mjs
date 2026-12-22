// Playwright checks. Supply a fresh page at the app root for each case.
import assert from "node:assert/strict";

export const checks = {
  async W10(page) {
    await page.locator('#add-object').click();
    await page.locator('#add-shape').selectOption('sphere');
    await page.locator('#add-dialog [value=add]').click();
    await page.locator('#object-count').filter({hasText:'2 / 8'}).waitFor();
    const status = await page.locator('#storage-status').innerText();
    if (!status.includes('자동 저장됨')) {
      assert.match(await page.locator('header').innerText(),/3\.5\s*MB/);
      assert.match(await page.locator('header').innerText(),/파일.*저장/);
    }
  },
  async W15(page) {
    const title = await page.locator('#title').inputValue();
    await page.locator('#open').setInputFiles({name:'broken.json',mimeType:'application/json',buffer:Buffer.from('{"bad":')});
    await page.locator('#status').filter({hasText:/JSON|파일|프로젝트/}).waitFor();
    assert.match(await page.locator('#status').innerText(),/기존.*유지/);
    assert.equal(await page.locator('#title').inputValue(),title);
  },
  async W16(page) {
    await page.locator('#add-object').click();
    await page.locator('#add-shape').selectOption('sphere');
    await page.locator('#add-dialog [value=add]').click();
    await page.locator('#object-count').filter({hasText:'2 / 8'}).waitFor();
    const download = page.waitForEvent('download');
    await page.locator('#save').click();
    const path = await (await download).path();
    await page.locator('#undo').click();
    await page.locator('#object-count').filter({hasText:'1 / 8'}).waitFor();
    page.removeAllListeners('dialog');
    page.once('dialog',dialog=>dialog.accept());
    await page.locator('#open').setInputFiles(path);
    await page.locator('#object-count').filter({hasText:'2 / 8'}).waitFor();
    assert.match(await page.locator('#status').innerText(),/불러왔/);
  }
};
