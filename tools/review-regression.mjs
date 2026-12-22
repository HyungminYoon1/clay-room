// Run each check with a fresh Playwright page at the app root.
import assert from "node:assert/strict";

export const checks = {
  async R04(page) {
    const other = await page.context().newPage();
    await other.goto(page.url());
    const title = "A에서 보관한 작품";
    await page.locator("#title").fill(title);
    await page.locator("#title").press("Tab");
    await other.bringToFront();
    await other.waitForFunction(() => document.querySelector("#status").textContent.includes("다른 탭"));
    const messages = [];
    other.on("dialog", async d => { messages.push(d.message()); await d.dismiss(); });
    await other.locator("#new").click();
    if (await other.locator("#new-dialog").isVisible()) {
      await other.locator("#quality").selectOption("low");
      await other.locator("#create").click();
    }
    await page.reload();
    assert.equal(await page.locator("#title").inputValue(), title);
    assert.ok(messages.some(message => message.includes(title) && message.includes("다른 탭")));
    const latest = other.locator("#open-latest");
    assert.ok(await latest.isVisible(), "최신 저장본 다시 열기");
    const download = other.waitForEvent("download");
    await other.locator("#save").click();
    const copy = await download;
    assert.match(copy.suggestedFilename(), /project\.json$/);
    await copy.delete();
    other.removeAllListeners("dialog");
    other.on("dialog", d => d.accept());
    await Promise.all([other.waitForEvent("load"), latest.click()]);
    assert.equal(await other.locator("#title").inputValue(), title);
    assert.ok(await latest.isHidden());
    await other.close();
  },
  async R11(page) {
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        get() { throw new DOMException("Storage disabled", "SecurityError"); }
      });
    });
    await page.reload();
    const note = page.locator("#storage-status");
    assert.ok(await note.isVisible());
    const message = await note.innerText();
    assert.match(message, /이 탭|이번 탭|저장.*(차단|불가|없습니다|못)/);
    assert.doesNotMatch(message, /전체 삭제/);
  },
};
