import assert from "node:assert/strict";

const key = "clay-room-project-v1";

async function storedScene(page) {
  return page.evaluate(key => localStorage.getItem(key), key);
}

async function centerOf(canvas) {
  await canvas.scrollIntoViewIfNeeded();
  const rect = await canvas.boundingBox();
  return { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
}

// Wait for delivery of coalesced touch events before reading the transform.
async function touchDriver(context, page) {
  const client = await context.newCDPSession(page);
  return async (type, points) => {
    await client.send("Input.dispatchTouchEvent", { type, touchPoints: points });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };
}

export async function verifyGestures(browser, baseURL) {
  const results = [];
  async function check(name, touch, action) {
    const context = await browser.newContext({
      viewport: touch ? { width: 390, height: 844 } : { width: 1280, height: 900 },
      isMobile: touch, hasTouch: touch, deviceScaleFactor: touch ? 2 : 1
    });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.goto(baseURL);
      await page.locator("#new").click();
      await page.locator("#shape").selectOption("sphere");
      await page.locator("#quality").selectOption("low");
      await page.locator("#create").click();
      await page.waitForFunction(() => document.querySelector("#title").value === "새 조각");
      await page.locator('[data-view="front"]').click();
      const canvas = page.locator("#viewport canvas");
      const before = await storedScene(page);
      assert.ok(before);
      await action({page, canvas, context, before});
      assert.deepEqual(errors, []);
      results.push({ name, status: "PASS" });
    } catch (error) {
      results.push({ name, status: "FAIL", error: error.message.split("\n")[0] });
    } finally {
      await context.close();
    }
  }

  await check("view preset hands the next keyboard command to the canvas", false, async ({page, canvas}) => {
    assert.ok(await canvas.evaluate(node => node === document.activeElement));
    await page.keyboard.press("g");
    assert.equal(await page.locator('[data-tool="move"]').getAttribute("aria-pressed"), "true");
  });

  await check("Escape discards an active brush stroke without creating an undo step", false, async ({page, canvas, before}) => {
    await page.locator('[data-tool="add"]').click();
    const {x,y} = await centerOf(canvas);
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x+16,y+2,{steps:4});
    await page.keyboard.press("Escape");
    await page.mouse.up();
    assert.equal(await storedScene(page), before);
    assert.ok(await page.locator("#undo").isDisabled());
    await page.mouse.click(x,y);
    assert.notEqual(await storedScene(page), before);
    await page.locator("#undo").click();
    assert.equal(await storedScene(page), before);
  });

  await check("object drag stays with the finger that started it", true, async ({page, canvas, context, before}) => {
    await page.locator('[data-tool="move"]').tap();
    const {x,y} = await centerOf(canvas);
    const send = await touchDriver(context, page);
    const first = dx => ({id:1,x:x+dx,y});
    const second = dx => ({id:2,x:x+dx,y:y+8});
    const position = () => page.locator("#position0").inputValue();
    await send("touchStart",[first(0)]);
    await send("touchMove",[first(13)]);
    const initial = await position();
    assert.notEqual(Number(initial),0);
    await send("touchStart",[first(13),second(-25)]);
    await send("touchMove",[first(13),second(46)]);
    assert.equal(await position(),initial);
    await send("touchMove",[first(24),second(46)]);
    assert.notEqual(await position(),initial);
    await send("touchEnd",[]);
    await page.locator("#undo").tap();
    assert.equal(await storedScene(page),before);
    assert.ok(await page.locator("#undo").isDisabled());
  });

  await check("an interrupted touch stroke keeps the saved mesh and document history", true, async ({page, canvas, context, before}) => {
    await page.locator('[data-tool="add"]').tap();
    const {x,y} = await centerOf(canvas);
    const send = await touchDriver(context, page);
    await send("touchStart",[{id:1,x,y}]);
    await send("touchMove",[{id:1,x:x+15,y}]);
    await send("touchCancel",[]);
    assert.equal(await storedScene(page),before);
    assert.ok(await page.locator("#undo").isDisabled());
  });
  return results;
}
