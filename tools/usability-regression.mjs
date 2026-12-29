// Run each check on a freshly loaded app in an isolated Playwright context.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export const checks = {
  async R03(page) {
    const key = "clay-room-project-v1";
    const create = async () => {
      await page.click("#new");
      await page.selectOption("#quality", "low");
      await page.click("#create");
    };
    await page.fill("#title", "내 작업");
    await page.press("#title", "Tab");
    await page.evaluate(k => {
      function rename(title) {
        const doc = JSON.parse(localStorage.getItem(k));
        doc.objects.find(o => o.id === doc.activeId).title = title;
        localStorage.setItem(k, JSON.stringify(doc));
      }
      rename("먼저 저장한 작업");
      window.confirm = text => {
        // The storage event can arrive just after a native confirmation returns.
        if (text.includes("먼저 저장한 작업")) setTimeout(() => rename("최신 작업"), 0);
        return true;
      };
    }, key);
    await create();
    await page.waitForFunction(k => localStorage.getItem(k)?.includes("최신 작업"), key);
    await page.waitForFunction(() => document.body.innerText.includes("교체를 중단") ||
      document.querySelector("#title").value !== "내 작업");
    assert.equal(await page.inputValue("#title"), "내 작업");
    assert.equal(await page.isVisible("#open-latest"), true);
    await create();
    await page.waitForFunction(k => !localStorage.getItem(k).includes("최신 작업"), key);
    assert.notEqual(await page.inputValue("#title"), "내 작업");
  },
  async M05(page) {
    for (const id of ["new","add-object"]) {
      const trigger = page.locator("#" + id);
      await trigger.waitFor({state:"visible"});
      // WebKit touch activation does not necessarily focus the tapped button.
      await trigger.evaluate(button => { document.activeElement.blur(); button.click(); });
      await page.locator("dialog[open]").waitFor({state:"visible"});
      await page.keyboard.press("Escape");
      await page.locator("dialog[open]").waitFor({state:"detached"});
      await page.evaluate(() => new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
      assert.equal(await page.evaluate(() => document.activeElement.id), id);
    }
  },
  async K11(page) {
    await page.fill("#title","저장 검사");
    await page.press("#title","Tab");
    const field=page.locator("#roughness"),save=page.locator("#save");
    const files=[];
    page.on("download",file=>files.push(file));
    await field.fill("2");
    await save.click();
    assert.equal(await field.inputValue(),"2","Keep the invalid input available for correction");
    assert.ok(await field.evaluate(f=>document.activeElement===f));
    await field.press("Control+s");
    await field.fill("0.7");
    const [file]=await Promise.all([page.waitForEvent("download"),save.click()]);
    const doc=JSON.parse(await readFile(await file.path(),"utf8"));
    assert.equal(doc.objects[0].material.roughness,0.7);
    assert.equal(files.length,1);
  },
  async J02(page) {
    await page.fill("#title", "수치 저장 확인");
    await page.locator("#title").press("Tab");
    const field = page.locator("#roughness");
    const readValue = doc => doc.objects[0].material.roughness;
    const files = [];
    page.on("download", file => files.push(file));
    await page.waitForFunction(() => document.querySelector("#storage-status").textContent.includes("저장됨"));
    await field.fill("2");
    assert.doesNotMatch(await page.innerText("#storage-status"), /저장됨/);
    await field.press("Control+s");
    assert.equal(await field.inputValue(), "2");
    assert.ok(await page.evaluate(() => !dispatchEvent(new Event("beforeunload", {cancelable:true}))));
    await field.fill("0.23");
    await field.dispatchEvent("keydown", {key:"s",ctrlKey:true,isComposing:true});
    for (const key of ["Control+s", "Meta+s"]) {
      const [file] = await Promise.all([page.waitForEvent("download"), field.press(key)]);
      assert.equal(readValue(JSON.parse(await readFile(await file.path(), "utf8"))), 0.23);
    }
    assert.equal(files.length, 2);
    await page.waitForFunction(() => document.querySelector("#storage-status").textContent.includes("저장됨"));
    await page.reload();
    assert.equal(Number(await field.inputValue()), 0.23);
  },
};
