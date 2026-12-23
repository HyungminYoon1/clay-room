// Run each check from the app root in a fresh Playwright browser context.
import assert from "node:assert/strict";

export const checks = {
  async N06(page) {
    const title = page.locator("#title");
    // A full 32k-vertex model may exceed the browser's per-origin quota.
    await title.fill("고해상도 저장 확인");
    await title.press("Tab");
    if (await page.locator("#file-warning").isVisible()) {
      assert.match(await page.locator("#file-warning").textContent(), /저장 공간.*프로젝트 저장/);
      const [file] = await Promise.all([
        page.waitForEvent("download", {timeout:20000}),
        page.locator("#save").click({timeout:15000})
      ]);
      const {readFile} = await import("node:fs/promises");
      const model = JSON.parse(await readFile(await file.path(),"utf8"));
      assert.equal(model.objects.find(o => o.id === model.activeId).title,"고해상도 저장 확인");
      await page.locator("#new").click();
      await page.locator("#quality").selectOption("low");
      await page.locator("#create").click();
      await page.locator("#file-warning").waitFor({state:"hidden"});
    }
    await title.fill("작업 A");
    await title.press("Tab");
    // Record the status at the input event, before a slow browser can finish saving.
    await title.evaluate(el => el.addEventListener("input", () => {
      el.dataset.editStatus = document.getElementById("storage-status").textContent;
    }, {once:true}));
    await title.fill("작업 B");
    assert.doesNotMatch(await title.getAttribute("data-edit-status"), /저장됨/);
    await page.waitForFunction(() => document.querySelector("#storage-status").textContent.includes("저장됨"));
    assert.ok(await title.evaluate(el => document.activeElement === el));
    const other = await page.context().newPage();
    await other.goto(page.url());
    assert.equal(await other.locator("#title").inputValue(), "작업 B");
    await page.bringToFront();
    // Firefox fill() emits its own compositionend. Keep this composition open.
    await title.evaluate(el => {
      el.dispatchEvent(new CompositionEvent("compositionstart", {bubbles:true}));
      el.value = "작업 ㅎ";
      el.dispatchEvent(new InputEvent("input", {bubbles:true, isComposing:true}));
    });
    await page.waitForTimeout(550);
    await other.reload();
    assert.equal(await other.locator("#title").inputValue(), "작업 B");
    await title.evaluate(el => {
      el.value = "작업 한";
      el.dispatchEvent(new CompositionEvent("compositionend", {bubbles:true, data:"한"}));
    });
    await title.press("Tab");
    await page.waitForFunction(() => document.querySelector("#storage-status").textContent.includes("저장됨"));
    await other.reload();
    assert.equal(await other.locator("#title").inputValue(), "작업 한");
  },
};
