import assert from "node:assert/strict";
import {verifyGestures} from "./gesture-browser.mjs";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {resolve} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {createRequire} from "node:module";
const root=resolve(fileURLToPath(new URL("..",import.meta.url)));
const config={"key":"clay-room-project-v1","open":"#open","state":"#storage-status","status":"#status","limit":24000000,"seed":"const m=await import('./src/scene-model.js');const p=m.project('sphere',false);p.title='EDGE fixture';p.objects[0].title='EDGE fixture';return m.encode(p);","edit":"#title","new":"#new"};
const app="clay-room";
// Each context is disposable. Storage/File shims are explicitly synthetic fixtures.
export async function runEdges(browser,baseURL,tag="final"){
  const out=resolve(root,"output/playwright/edge-20261013");await mkdir(out,{recursive:true});
  const results=[];
  let raw;
  const bootstrap=await browser.newContext();const seedPage=await bootstrap.newPage();
  await seedPage.goto(baseURL);await seedPage.locator("#title").waitFor();
  raw=await seedPage.evaluate(async()=>{const m=await import('./src/scene-model.js');const p=m.project('sphere',false);p.title='EDGE fixture';p.objects[0].title='EDGE fixture';return m.encode(p);});
  await bootstrap.close();
  const renamed=(name)=>{const p=JSON.parse(raw);p.title=name;if(p.objects)p.objects[0].title=name;return JSON.stringify(p);};
  async function fresh(mode="normal"){
    const ctx=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true});
    await ctx.addInitScript(({key,raw,mode})=>{
      const originalGet=Storage.prototype.getItem,originalSet=Storage.prototype.setItem;
      originalSet.call(localStorage,key,mode==="corrupt"?"{EDGE corrupt fixture":raw);
      for(const sibling of ["draw-desk-project-v1","score-lab-project-v1","clay-room-project-v1","web-lab-progress-v1"])
        if(sibling!==key)originalSet.call(localStorage,sibling,"EDGE sibling sentinel");
      window.__edgeRead=()=>originalGet.call(localStorage,key);
      window.__edgeSiblings=()=>["draw-desk-project-v1","score-lab-project-v1","clay-room-project-v1","web-lab-progress-v1"].filter(k=>k!==key).map(k=>originalGet.call(localStorage,k));
      if(mode==="denied")Storage.prototype.getItem=function(k){if(k===key)throw new DOMException("EDGE denied fixture","SecurityError");return originalGet.call(this,k);};
      if(mode==="quota")Storage.prototype.setItem=function(k,v){if(k===key)throw new DOMException("EDGE quota fixture","QuotaExceededError");return originalSet.call(this,k,v);};
      if(mode==="readback"){let written=false;Storage.prototype.setItem=function(k,v){if(k===key){written=true;return;}return originalSet.call(this,k,v);};Storage.prototype.getItem=function(k){if(k===key&&written)return "EDGE mismatch";return originalGet.call(this,k);};}
      const text=File.prototype.text;window.__edgeReads={};
      File.prototype.text=function(){if(this.name.startsWith("delayed-"))return new Promise(resolve=>{window.__edgeReads[this.name]=resolve;});return text.call(this);};
    },{key:config.key,raw,mode});
    const page=await ctx.newPage();page.setDefaultTimeout(8000);const errors=[];page.on("pageerror",e=>errors.push(e.message));
    page.on("dialog",d=>page.__dismiss?d.dismiss():d.accept());
    await page.goto(baseURL);await page.locator("#title").waitFor();await page.waitForFunction(()=>document.querySelector("#title").value.length>0);
    return {ctx,page,errors};
  }
  const upload=(page,name,contents)=>page.locator(config.open).setInputFiles({name,mimeType:"application/json",buffer:Buffer.from(contents)});
  const field=async(page,id,value)=>{await page.locator(id).fill(String(value));await page.locator(id).press("Tab");};
  async function check(name,fn,mode="normal"){
    const {ctx,page,errors}=await fresh(mode);
    try{await fn(page);assert.equal(JSON.stringify(await page.evaluate(()=>window.__edgeSiblings())),JSON.stringify(Array(3).fill("EDGE sibling sentinel")));assert.equal(errors.length,0,errors.join("; "));results.push({name,status:"PASS",fixture:mode});}
    catch(e){results.push({name,status:"FAIL",error:e.message,fixture:mode});}
    finally{await ctx.close();}
  }
  await check("corrupt and oversize imports are atomic",async page=>{
    const before=await page.evaluate(()=>window.__edgeRead());
    await upload(page,"bad.json","{");await page.waitForFunction(sel=>document.querySelector(sel).textContent.length>0,config.status);
    assert.equal(await page.evaluate(()=>window.__edgeRead()),before);
    const oversize=resolve(out,"oversize-fixture.json");await writeFile(oversize," ".repeat(config.limit+1));
    await page.locator(config.open).setInputFiles(oversize,{timeout:30000});
    await page.waitForFunction(sel=>document.querySelector(sel).textContent.includes("MB"),config.status);
    assert.equal(await page.evaluate(()=>window.__edgeRead()),before);
    assert.equal(await page.locator("#title").inputValue(),"EDGE fixture");
  });
  await check("cancel import and new leaves project and history intact",async page=>{
    await field(page,"#title","EDGE edited");const before=await page.evaluate(()=>window.__edgeRead());
    page.__dismiss=true;await upload(page,"valid.json",renamed("not accepted"));await page.waitForTimeout(100);
    assert.equal(await page.locator("#title").inputValue(),"EDGE edited");
    await page.locator(config.new).click();
    if(app==="draw-desk")await page.locator("#canvas-dialog").press("Escape");
    if(app==="clay-room")await page.locator("#new-dialog").press("Escape");
    assert.equal(await page.evaluate(()=>window.__edgeRead()),before);
    await page.locator("#undo").click();assert.equal(await page.locator("#title").inputValue(),"EDGE fixture");
    await page.locator("#redo").click();assert.equal(await page.locator("#title").inputValue(),"EDGE edited");
  });
  for(const mode of ["denied","quota","readback","corrupt"])await check("storage "+mode+" reports failure and retains old bytes",async page=>{
    const before=await page.evaluate(()=>window.__edgeRead());await field(page,"#title","EDGE unsaved");
    assert.equal(await page.locator("#title").inputValue(),"EDGE unsaved");assert.equal(await page.evaluate(()=>window.__edgeRead()),before);
    assert.match(await page.locator(config.state).textContent(),/불가|보존|필요/);
    const promise=page.waitForEvent("download");await page.locator(app==="draw-desk"?"#save-file":"#save").click();
    const d=await promise,path=resolve(out,tag+"-"+mode+".json");await d.saveAs(path);
    const data=JSON.parse(await readFile(path,"utf8"));assert.equal(data.objects?data.objects.find(o=>o.id===data.activeId).title:data.title,"EDGE unsaved");
  },mode);
  await check("later file wins when reads complete out of order",async page=>{
    await upload(page,"delayed-A.json","{}");await upload(page,"delayed-B.json","{}");
    await page.evaluate(raw=>window.__edgeReads["delayed-B.json"](raw),renamed("EDGE B"));await page.waitForFunction(()=>document.querySelector("#title").value==="EDGE B");
    await page.evaluate(raw=>window.__edgeReads["delayed-A.json"](raw),renamed("EDGE A"));await page.waitForTimeout(150);
    assert.equal(await page.locator("#title").inputValue(),"EDGE B","late A must not replace accepted B");
  });
  await check("edit invalidates pending import",async page=>{
    await upload(page,"delayed-edit.json","{}");await field(page,"#title","EDGE newer edit");
    await page.evaluate(raw=>window.__edgeReads["delayed-edit.json"](raw),renamed("EDGE stale"));await page.waitForTimeout(150);
    assert.equal(await page.locator("#title").inputValue(),"EDGE newer edit","late file must not replace newer edit");
  });
  await check("new document invalidates pending import",async page=>{
    await upload(page,"delayed-new.json","{}");await page.locator(config.new).click();
    if(app==="draw-desk")await page.locator("#apply-canvas").click();
    if(app==="clay-room"){await page.locator("#quality").selectOption("low");await page.locator("#create").click();}
    await page.waitForFunction(()=>document.querySelector("#title").value!=="EDGE fixture");
    const title=await page.locator("#title").inputValue();
    await page.evaluate(raw=>window.__edgeReads["delayed-new.json"](raw),renamed("EDGE stale"));await page.waitForTimeout(150);
    assert.equal(await page.locator("#title").inputValue(),title,"late file must not replace new document");
  });
  await check("typing before blur invalidates pending import",async page=>{
    await upload(page,"delayed-typing.json","{}");await page.locator("#title").fill("EDGE uncommitted typing");
    await page.evaluate(raw=>window.__edgeReads["delayed-typing.json"](raw),renamed("EDGE stale"));await page.waitForTimeout(150);
    assert.equal(await page.locator("#title").inputValue(),"EDGE uncommitted typing","late file must not discard text before blur");
    await page.locator("#title").press("Tab");
  });
  await check("text focus preserves shortcuts; real narrow edits and screenshot fit",async page=>{
    for(const width of [1440,390,320]){
      await page.setViewportSize({width,height:1000});await page.evaluate(()=>scrollTo(0,0));
      await page.screenshot({path:resolve(out,tag+"-initial-"+width+".png")});
      await field(page,"#title","EDGE "+width);await page.locator("#title").focus();await page.keyboard.press("Home");await page.keyboard.press("Delete");
      assert.equal(await page.locator("#title").inputValue(),"DGE "+width);await page.keyboard.press("Tab");
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      await page.locator("#undo").click();assert.equal(await page.locator("#title").inputValue(),"EDGE "+width);
      await page.locator("#redo").click();assert.equal(await page.locator("#title").inputValue(),"DGE "+width);
      const surface=page.locator(app==="draw-desk"?"#canvas":app==="score-lab"?"#roll-scroll":"#viewport canvas");
      await surface.scrollIntoViewIfNeeded();await page.screenshot({path:resolve(out,tag+"-edited-"+width+".png")});
    }
  });
  await check("five brushes deform mesh; input ranges, symmetry, refinement and undo", async page => {
    const canvas = page.locator("#viewport canvas");
    await page.locator('[data-view="front"]').click();
    await field(page,"#radius",0.38);
    await field(page,"#strength",0.07);
    assert.equal(Number(await page.locator("#radius-slider").inputValue()),0.38);
    assert.equal(Number(await page.locator("#strength-slider").inputValue()),0.07);
    await page.locator("#radius-slider").press("ArrowRight");
    assert.equal(await page.locator("#radius").inputValue(),await page.locator("#radius-slider").inputValue());
    await page.locator("#strength-slider").press("ArrowLeft");
    assert.equal(await page.locator("#strength").inputValue(),await page.locator("#strength-slider").inputValue());
    const initial = await page.evaluate(() => window.__edgeRead());
    const initialPositions = JSON.parse(initial).objects[0].mesh.positions;
    async function stroke() {
      await canvas.scrollIntoViewIfNeeded();
      const r = await canvas.boundingBox();
      const x = r.x+r.width/2+Math.min(r.width,r.height)*0.07, y = r.y+r.height/2;
      await page.mouse.move(x,y);
      await page.mouse.down();
      await page.mouse.move(x+14,y+5,{steps:6});
      await page.mouse.up();
      return page.evaluate(() => JSON.parse(window.__edgeRead()).objects[0].mesh.positions);
    }
    for (const brush of ["add","subtract","smooth","flatten","crease"]) {
      await page.locator('[data-tool="'+brush+'"]').click();
      const changed = await stroke();
      assert.ok(changed.some((v,i) => v !== initialPositions[i]),brush+" did not deform the mesh");
      await page.locator("#undo").click();
      assert.deepEqual(JSON.parse(await page.evaluate(() => window.__edgeRead())), JSON.parse(initial), "undo did not restore "+brush);
    }
    await page.locator('[data-tool="add"]').click();
    const single = await stroke();
    await page.locator("#undo").click();
    await page.locator("#mirror").check();
    const mirrored = await stroke();
    assert.ok(mirrored.some((v,i) => v !== single[i] && initialPositions[i-i%3] < 0),"mirror did not affect the opposite side");
    await page.locator("#undo").click();
    await page.locator("#refine").click();
    const refined = await page.evaluate(() => JSON.parse(window.__edgeRead()).objects[0].mesh);
    assert.ok(refined.positions.length > initialPositions.length);
    assert.ok(refined.indices.length > JSON.parse(initial).objects[0].mesh.indices.length);
    await page.locator("#undo").click();
    assert.deepEqual(JSON.parse(await page.evaluate(() => window.__edgeRead())), JSON.parse(initial));
    await page.locator("#redo").click();
    assert.equal((await page.evaluate(() => JSON.parse(window.__edgeRead()).objects[0].mesh.indices.length)),refined.indices.length);
  });

  await check("add, copy, select, transform, resize volume, material, delete and merge", async page => {
    const scene = () => page.evaluate(() => JSON.parse(window.__edgeRead()));
    await page.locator("#add-object").click();
    await page.locator("#add-shape").selectOption("pebble");
    await page.locator("#add-quality").selectOption("low");
    await field(page,"#add-size",0.8);
    await page.locator('#add-dialog button[value="add"]').click();
    await page.waitForFunction(() => document.querySelectorAll("#object-list button").length===2);
    await field(page,"#title","두 번째 덩어리");
    await field(page,"#rotation1",15);
    await field(page,"#scale2",1.2);
    await field(page,"#position0",0.45);
    await page.locator('[data-color="#496961"]').click();
    await field(page,"#metalness",0.3);
    const two=await scene(),chosen=two.objects.find(o=>o.id===two.activeId);
    assert.equal(chosen.title,"두 번째 덩어리");
    assert.equal(chosen.transform.rotation[1],15); assert.equal(chosen.transform.position[0],0.45);
    assert.equal(chosen.material.color,"#496961"); assert.equal(chosen.material.metalness,0.3);
    await field(page,"#volume-factor",8);await page.locator("#volume-apply").click();
    const resized=await scene(),scaled=resized.objects.find(o=>o.id===chosen.id);
    assert.ok(scaled.transform.scale.every((n,i)=>Math.abs(n-2*chosen.transform.scale[i])<1e-7));
    await page.locator("#copy-object").click();assert.equal((await scene()).objects.length,3);
    await page.locator("#delete-object").click();assert.equal((await scene()).objects.length,2);
    await page.locator("#undo").click();assert.equal((await scene()).objects.length,3);
    await page.locator("#object-list button").first().click();
    assert.equal(await page.locator("#object-list button").first().getAttribute("aria-pressed"),"true");
    for(const box of await page.locator("#object-list input[type=checkbox]").all()) await box.check();
    await page.locator("#merge-objects").click();
    assert.equal((await scene()).objects.length,1);
    await page.locator("#undo").click();
    assert.equal((await scene()).objects.length,3);
  });

  await check("ratio and plane controls, worker cancellation and measured cut volume", async page => {
    const model=await import("../dist/src/scene-model.js");
    const original=await page.evaluate(() => window.__edgeRead());
    await page.locator("details").filter({has:page.locator("#cut-ratio")}).locator("summary").click();
    await page.locator("#plane-preset").selectOption("1");
    await page.locator("#plane-center").click();
    await page.locator("#show-plane").check();
    assert.ok(await page.evaluate(() => window.__edgeRead())===original);
    await field(page,"#split-ratio",35);
    await page.evaluate(() => {
      document.querySelector("#cut-ratio").click();
      document.querySelector("#cancel-cut").click();
    });
    assert.match(await page.locator("#status").innerText(),/취소/);
    assert.ok(await page.evaluate(() => window.__edgeRead())===original);
    await page.locator("#cut-ratio").click();
    await page.waitForFunction(() => document.querySelector("#status").textContent.includes("분할 완료"),null,{timeout:25000});
    const parts=model.parse(await page.evaluate(() => window.__edgeRead())).objects;
    assert.equal(parts.length,2);
    assert.ok(parts.every(o=>model.closed(o.mesh)));
    const volumes=parts.map(model.volume);
    assert.ok(Math.abs(volumes[0]/(volumes[0]+volumes[1])-0.35)<0.002);
    await page.locator("#undo").click();
    assert.deepEqual(JSON.parse(await page.evaluate(() => window.__edgeRead())), JSON.parse(original));
  });

  await check("camera views, grid, wireframe and selection controls operate without saving mesh", async page => {
    const original=await page.evaluate(() => window.__edgeRead());
    const canvas=page.locator("#viewport canvas");
    const image=()=>canvas.evaluate(c=>c.toDataURL());
    await page.locator("#selection-settings summary").click();
    await page.locator("#selection-mode").selectOption("hidden");
    const frames=new Set();
    for(const view of ["front","side","top","isometric"]){
      await page.locator('[data-view="'+view+'"]').click();
      frames.add(await image());
    }
    assert.ok(frames.size>=3);
    const shaded=await image();await page.locator("#wire").check();assert.ok(await image()!==shaded);
    const wired=await image();await page.locator("#ground").uncheck();assert.ok(await image()!==wired);
    await page.locator("#selection-mode").selectOption("always");
    await field(page,"#selection-width",2.5);await page.locator("#selection-opacity").press("End");
    const border=await image();await page.locator("#selection-mode").selectOption("hidden");assert.ok(await image()!==border);
    await field(page,"#camera0",0.5);
    assert.equal(Number(await page.locator("#camera0").inputValue()),0.5);
    await page.locator("[data-pan]").first().click();
    await page.locator("#focus-object").click();assert.ok(await canvas.evaluate(n=>n===document.activeElement));
    await page.locator("#fit-scene").click();assert.ok(await canvas.evaluate(n=>n===document.activeElement));
    assert.ok(await page.evaluate(() => window.__edgeRead())===original);
  });

  await check("the first brush click selects another body and only the next click sculpts it", async page => {
    await page.locator("#copy-object").click();
    await field(page, "#position0", 3);
    await page.locator('[data-view="front"]').click();
    const before = JSON.parse(await page.evaluate(() => window.__edgeRead()));
    const entries = page.locator("#object-list button");
    await entries.first().click();
    await page.locator('[data-tool="add"]').click();
    const canvas = page.locator("#viewport canvas");
    await canvas.scrollIntoViewIfNeeded();
    const box = await canvas.boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.click(x, y);
    assert.equal(await entries.last().getAttribute("aria-pressed"), "true");
    const selected = JSON.parse(await page.evaluate(() => window.__edgeRead()));
    assert.deepEqual(selected.objects, before.objects);
    await page.mouse.click(x, y);
    const edited = JSON.parse(await page.evaluate(() => window.__edgeRead()));
    assert.deepEqual(edited.objects[0], before.objects[0]);
    assert.notDeepEqual(edited.objects[1].mesh.positions, before.objects[1].mesh.positions);
  });

  await check("version 1 opens as an editable scene and recovers as JSON after WebGL loss", async page => {
    const legacy = JSON.parse(raw).objects[0];
    delete legacy.id;
    legacy.title = "이전 조각";
    await upload(page, "legacy.json", JSON.stringify(legacy));
    await page.waitForFunction(() => document.querySelector("#title").value === "이전 조각");
    const imported = JSON.parse(await page.evaluate(() => window.__edgeRead()));
    assert.equal(imported.version, 2);
    assert.deepEqual(imported.objects[0].mesh, legacy.mesh);
    await field(page, "#title", "보관할 조각");
    await page.locator("#viewport canvas").evaluate(canvas => {
      canvas.getContext("webgl2").getExtension("WEBGL_lose_context").loseContext();
    });
    await page.waitForFunction(() => document.querySelector("#status").textContent.includes("JSON"));
    const promise = page.waitForEvent("download");
    await page.locator("#save").click();
    const download = await promise;
    const filePath = await download.path();
    const content = JSON.parse(await readFile(filePath, "utf8"));
    assert.equal(content.objects[0].title, "보관할 조각");
    assert.deepEqual(content.objects[0].mesh, legacy.mesh);
  });

  results.push(...await verifyGestures(browser,baseURL));
  await writeFile(resolve(out,tag+"-browser.json"),JSON.stringify({app,baseURL,results},null,2));
  return results;
}
// Reuse every pre-existing UI/export assertion with this session's browser/port/output.
export async function runExisting(browser,baseURL){
  const vm=await import("node:vm");
  const model=app==="clay-room"?await import("../dist/src/scene-model.js"):{};
  const outputDir=resolve(root,"output/playwright/edge-20261013/existing");
  let source=await readFile(resolve(root,"tools/verify-browser.mjs"),"utf8");
  source=source.replace(/^import .*;\r?\n/gm,"")
    .replace(/const \{ chromium \}=createRequire[^;]+;/,"")
    .replace("root=resolve(import.meta.dirname,'..'),out=resolve(root,'output/playwright/qa-20261013')","root=appRoot,out=outputDir")
    .replace(/const browser=await chromium.launch\([^\n]+\);/,"")
    .replaceAll("http://127.0.0.1:4293/",baseURL)
    .replace("await browser.close()","await context.close()");
  const read=async(file,...args)=>{
    const content=await readFile(file,...args);
    return String(file).endsWith("browser-regression.js")?content.replaceAll("http://127.0.0.1:4293/",baseURL):content;
  };
  // Node REPL and browser objects have distinct prototypes; compare serialized values.
  const checks=Object.assign((...args)=>assert(...args),assert,{deepEqual:(a,b)=>assert.equal(JSON.stringify(a),JSON.stringify(b))});
  const AsyncFunction=Object.getPrototypeOf(async()=>{}).constructor;
  await new AsyncFunction("browser","appRoot","outputDir","readFile","mkdir","writeFile","resolve","vm","assert","parse","encode","active","transformPoint",source)(
    browser,root,outputDir,read,mkdir,writeFile,resolve,vm,checks,model.parse,model.encode,model.active,model.transformPoint);
  return JSON.parse(await readFile(resolve(outputDir,"report.json"),"utf8"));
}
if(typeof process!=="undefined"&&process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const {chromium}=createRequire(resolve(process.argv[2]))("playwright");
  const browser=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true,args:["--mute-audio"]});
  try{if(process.argv[4]==="existing")console.log(await runExisting(browser,process.argv[3]));else{const results=await runEdges(browser,process.argv[3],process.argv[4]||"final");console.log(JSON.stringify(results));if(results.some(r=>r.status==="FAIL"))process.exitCode=1;}}finally{await browser.close();}
}

