import {
  KEY,
  adjacency,
  sculpt,
  subdivide,
} from "./mesh-model.js";
import {project,active,validate,encode,parse,totals,bounds,volume,closed,addObject,duplicate,removeObject,resizeVolume,mergeObjects,acceptSplit,History} from './scene-model.js';
import {normalVector} from './cut-model.js';
import { Viewport } from "./viewport.js";
import {BRUSH_TOOLS,motionCommand,objectDelta,translate,SELECTION_DEFAULTS,SmoothKeys} from './interaction-model.js';
const $ = (id) => document.getElementById(id),
  status = (s) => ($("status").textContent = s),
  history = new History();
let scene = project("pebble", innerWidth > 680),p=active(scene),
  blocked = false,
  dirty = false,
  view,
  neighbors,
  mode = "select",
  brush = { radius: 0.25, strength: 0.04, mirror: false },
  stroke = null,
  alt = false,
  exporting = false,job=null,movement=null,moveAxis='screen',moveStep=.01,keyboardKind=null,keyboardFrame=0;
const marked=new Set();
let importGeneration = 0;
// A late file read must not discard even an input that has not blurred yet.
document.addEventListener("input", () => { importGeneration++; });
const keyboardMotion=new SmoothKeys();
let savedSnapshot;
try {
  const raw = localStorage.getItem(KEY);
  savedSnapshot = raw;
  if (raw) {scene = parse(raw);p=active(scene);}
} catch {
  blocked = true;
  if (savedSnapshot === undefined) {
    $("storage-status").textContent = "저장 불가 · 파일로 저장";
    status("이 탭에서만 작업할 수 있습니다. 저장 권한을 확인하거나 프로젝트 파일로 저장하세요.");
  } else {
    $("storage-status").textContent = "기존 저장 보존";
    status("기존 저장 내용을 보존합니다. 파일을 열거나 새 조각을 만들어 주세요.");
  }
}
marked.add(p.id);
function save() {
  dirty = true;
  const warning = $("file-warning");
  warning.hidden = false;
  if (blocked) {
    if (savedSnapshot === undefined) {
      $("storage-status").textContent = "저장 불가 · 파일로 저장";
      warning.textContent = "이 탭에서만 유지됩니다. 프로젝트 파일로 저장하세요.";
      return;
    }
    warning.textContent = "기존 기록을 보존하고 있습니다. 현재 작업은 프로젝트 파일로 저장하세요.";
    $("storage-status").textContent = "기존 저장 보존";
    return;
  }
  let oversized = false;
  try {
    const raw = encode(scene);
    oversized = new TextEncoder().encode(raw).byteLength > 3500000;
    if (oversized) throw Error();
    if (localStorage.getItem(KEY) !== savedSnapshot) {
      showConflict();
      warning.textContent = "다른 탭의 저장본을 보호합니다. 프로젝트 파일로 저장하세요.";
      return;
    }
    localStorage.setItem(KEY, raw);
    if (localStorage.getItem(KEY) !== raw) throw Error();
    savedSnapshot = raw;
    dirty = false;
    warning.hidden = true;
    warning.textContent = "";
    $("storage-status").textContent = "자동 저장됨";
  } catch (error) {
    warning.textContent = oversized
      ? "자동 저장 한도 3.5MB를 넘었습니다. ‘프로젝트 저장’을 눌러 파일로 저장하세요."
      : error?.name === "QuotaExceededError"
        ? "브라우저 저장 공간이 부족합니다. ‘프로젝트 저장’으로 파일을 보관하세요."
        : "브라우저에 저장하지 못했습니다. ‘프로젝트 저장’으로 파일을 보관하세요.";
    $("storage-status").textContent = "파일 저장 필요";
    status("이 모델은 프로젝트 파일로 저장해 주세요.");
  }
}
function rebuild() {
  p=active(scene);
  neighbors = adjacency(p.mesh);
  if (view) {
    view.setProject(scene);
    for(const mesh of view.objectMeshes.values())mesh.material.wireframe = $("wire").checked;
    view.render();
  }
  render();
  if(view)previewPlane();
}
function render() {
  if (titleOwner !== p) $("title").value = p.title;
  const selected='선택 · '+p.title;if($('selected-object').textContent!==selected)$('selected-object').textContent=selected;
  $("color").value = p.material.color;
  for (const id of ["roughness", "metalness"]) {
    if (pendingTransform !== $(id)) $(id).value = p.material[id];
  }
  $("mesh-count").textContent =
    (p.mesh.positions.length / 3).toLocaleString() +
    " 정점 · " +
    (p.mesh.indices.length / 3).toLocaleString() +
    " 삼각형 · 선택 객체";
  renderObjects();
  $("undo").disabled = !history.back.length;
  $("redo").disabled = !history.forward.length;
  const total=totals(scene),edges=neighbors?.reduce((sum,a)=>sum+a.length,0)/2;
  $("refine").disabled = total.triangles+p.mesh.indices.length>262144||total.vertices+(edges??Infinity)>131072;
  $("refine-hint").textContent = $("refine").disabled
    ? "최대 해상도에 도달했습니다."
    : "기존 형태와 조각을 그대로 보존합니다.";
  for (const group of ["position", "rotation", "scale"])
    for (let i = 0; i < 3; i++) if (pendingTransform !== $(group + i)) $(group + i).value = p.transform[group][i];
  renderCamera();
}
function change(fn) {
  if(job||exporting){status('진행 중인 작업을 마친 뒤 편집하세요.');return false;}
  importGeneration++;
  if (stroke) endStroke();
  endMovement();
  const before = structuredClone(scene);
  try {
    fn();
    validate(scene);
    history.push(before);
    rebuild();
    save();
    render();
    return true;
  } catch (e) {
    scene = before;
    rebuild();
    status(e.message);
    return false;
  }
}
for (const [group, label] of [
  ["position", "위치"],
  ["rotation", "각도"],
  ["scale", "크기"],
]) {
  const row = document.createElement("div");
  row.className = "transform-row";
  const name = document.createElement("span");
  name.className = "row-label";
  name.textContent = label;
  row.append(name);
  for (let i = 0; i < 3; i++) {
    const l = document.createElement("label");
    l.textContent = "XYZ"[i];
    const input = document.createElement("input");
    input.type = "number";
    input.id = group + i;
    input.step = group === "rotation" ? ".1" : ".0001";
    input.min = group === "scale" ? ".001" : group==='rotation'?'-3600':"-100";
    input.max = group==='rotation'?'3600':"100";
    input.setAttribute("aria-label", label + " " + "XYZ"[i]);
    bindNumber(input, () => p.transform[group], i, "변환값");
    l.append(input);
    row.append(l);
  }
  $("transforms").append(row);
}
try {
  view = new Viewport($("viewport"), scene);
  view.controls.addEventListener('change',renderCamera);
  neighbors = adjacency(p.mesh);
} catch {
  $("webgl-error").hidden = false;
  status("WebGL 2를 사용할 수 없습니다.");
  document
    .querySelectorAll(".tools button,.export button,#refine")
    .forEach((b) => (b.disabled = true));
}
function controls() {
  if (!view) return;
  view.controls.enableRotate = true;
  view.controls.mouseButtons.LEFT = mode==='pan'?2:mode === "view" || alt ? 0 : null;
  view.controls.mouseButtons.RIGHT = 0;
  view.controls.touches.ONE = mode==='pan'?1:mode === "view" ? 0 : null;
  view.canvas.style.cursor = mode === "view"||mode==='pan' || alt ? "grab" : mode==='move'?(movement?'grabbing':'grab'):mode==='select'?'pointer':"crosshair";
}
function tool(value) {
  endStroke();endMovement();
  mode = value;
  const names = {
    view: "보기",
    pan:'중심 이동',select:'객체 선택',move:'객체 이동',
    add: "밀기 브러시",
    subtract: "깎기 브러시",
    smooth: "다듬기 브러시",
    flatten: "평탄화 브러시",
    crease: "주름 브러시",
  };
  $("tool-name").textContent = names[value];
  $('move-options').hidden=value!=='move';
  $('keyboard-mode').textContent='좌표 m · 방향키·WASD: '+(value==='move'?'선택 객체':'카메라 중심');
  const help = {
    select: '클릭하거나 탭해 객체를 선택하세요. 형태를 바꾸려면 밀기나 깎기를 고르세요.',
    move: '선택한 객체를 드래그해 이동 · 방향키·WASD로 미세 조정 · Esc로 취소',
    pan: '드래그하거나 한 손가락으로 밀어 카메라 중심을 옮기세요.',
    view: '드래그해 회전 · 마우스 휠 또는 두 손가락으로 확대·축소',
  };
  $('cursor-help').textContent = help[value] ?? '선택한 표면을 드래그해 조각 · Shift로 다듬기 · Esc로 이번 획 취소';
  document
    .querySelectorAll("[data-tool]")
    .forEach((b) => b.setAttribute("aria-pressed", b.dataset.tool === mode));
  controls();
  view?.cursor(null,brush.radius);
}
document
  .querySelectorAll("[data-tool]")
  .forEach((b) => (b.onclick = () => {tool(b.dataset.tool);view?.canvas.focus({preventScroll:true});}));
document
  .querySelectorAll("[data-view]")
  .forEach((b) => (b.onclick = () => showView(b.dataset.view)));
function showView(name, all) {
  if (!view) return;
  view.view(name, all);
  view.canvas.focus({preventScroll:true});
}
for (const id of ["radius", "strength"]) {
  const assign = (value) => {
    const n = Number(value),
      min = id === "radius" ? 0.01 : 0.0001,
      max = id === "radius" ? 2 : 0.2;
    if (!Number.isFinite(n) || n < min || n > max) {
      $(id).value = brush[id];
      status("브러시 범위를 확인하세요.");
      return;
    }
    brush[id] = n;
    $(id).value = n;
    $(id + "-slider").value = n;
  };
  $(id).onchange = () => assign($(id).value);
  $(id + "-slider").oninput = () => assign($(id + "-slider").value);
}
$("mirror").onchange = () => (brush.mirror = $("mirror").checked);
$("wire").onchange = () => {
  if (view) {
    for(const mesh of view.objectMeshes.values())mesh.material.wireframe = $("wire").checked;
    view.render();
  }
};
$("ground").onchange = () => {
  if (view) {
    view.grid.visible = $("ground").checked;
    view.render();
  }
};
// Coalesce title edits into a single history entry. Never commit a partial IME syllable.
const titleInput = $("title");
let pendingTransform = null;
let commitMaterial, commitNumber;
function bindNumber(input, target, index, label, material = false) {
  const value = () => target()[index];
  input.oninput = () => {
    pendingTransform = input;
    commitNumber = apply;
    commitMaterial = material ? apply : null;
    $("storage-status").textContent = label + " 편집 중…";
  };
  const apply = () => {
    if (pendingTransform !== input) return true;
    const next = input.valueAsNumber;
    if (!Number.isFinite(next) || next < Number(input.min) || next > Number(input.max)) return false;
    pendingTransform = null;
    if (next === value()) {
      $("storage-status").textContent = label + " 변경 없음";
      return true;
    }
    return change(() => (target()[index] = next));
  };
  input.onblur = () => {
    if (!apply()) {
      pendingTransform = null;
      input.value = value();
      $("storage-status").textContent = "기존 " + label + " 유지";
    }
  };
  input.onkeydown = event => {
    if (event.isComposing || event.keyCode === 229 || event.altKey || event.shiftKey) return;
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "s") return;
    event.preventDefault();
    if (event.repeat) return;
    if (apply()) $("save").click();
    else $("storage-status").textContent = "입력 범위를 확인한 뒤 저장하세요.";
  };
}
let titleTimer, composingTitle = false, titleOwner = null;
function commitTitle() {
  clearTimeout(titleTimer);
  if (composingTitle || !titleOwner) return;
  const owner = titleOwner;
  titleOwner = null;
  if (owner !== p) return;
  const value = titleInput.value;
  if (!value.trim()) {
    titleInput.value = owner.title;
    $("storage-status").textContent = "기존 제목 유지";
    return;
  }
  if (value === owner.title) {
    $("storage-status").textContent = "제목 변경 없음";
    return;
  }
  change(() => (owner.title = value));
}
function queueTitle() {
  clearTimeout(titleTimer);
  titleOwner = p;
  $("storage-status").textContent = "제목 편집 중…";
  if (!composingTitle && titleInput.value.trim()) titleTimer = setTimeout(commitTitle, 320);
}
titleInput.addEventListener("compositionstart", () => { composingTitle = true; queueTitle(); });
titleInput.addEventListener("compositionend", () => { composingTitle = false; queueTitle(); });
titleInput.addEventListener("input", queueTitle);
titleInput.addEventListener("change", commitTitle);
titleInput.addEventListener("blur", commitTitle);
titleInput.addEventListener("keydown", event => {
  if (event.isComposing || composingTitle || event.keyCode === 229 || event.altKey || event.shiftKey) return;
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "s") return;
  event.preventDefault();
  if (event.repeat) return;
  commitTitle();
  $("save").click();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && titleInput.value.trim()) commitTitle();
});
$("color").onchange = () => change(() => (p.material.color = $("color").value));
for (const id of ["roughness", "metalness"]) bindNumber($(id), () => p.material, id, "재질", true);
document.querySelectorAll("[data-color]").forEach((b) => {
  b.style.background = b.dataset.color;
  b.onclick = () => change(() => (p.material.color = b.dataset.color));
});
function stamp(e) {
  if (!stroke || !view) return;
  const hit = view.pick(e.clientX, e.clientY);
  if (!hit||hit.objectId!==p.id) return;
  const pressure = e.pointerType === "pen" ? Math.max(0.05, e.pressure) : 1,
    normal = stroke.normal;
  const current = e.shiftKey ? "smooth" : mode;
  stroke.changed += sculpt(
    p.mesh,
    neighbors,
    hit.point,
    current === "flatten" ? normal : hit.normal,
    { ...brush, mode: current, pressure },
  );
  view.refresh();
  view.cursor(hit, brush.radius);
}
function endStroke(cancel = false) {
  if (!stroke) return;
  const s = stroke;
  stroke = null;
  view?.holdSelection(false);
  if (view) view.controls.enabled = true;
  if (cancel && s.changed) {
    scene = s.before;
    rebuild();
    status("조각을 취소했습니다.");
  } else if (s.changed) {
    importGeneration++;
    try {
      validate(scene);
      history.push(s.before);
      save();
      render();
      status("조각이 반영되었습니다.");
    } catch (e) {
      scene = s.before;
      rebuild();
      status(e.message);
    }
  }
  controls();
}
function beginMovement(kind,frame=null,pointerId=null){
  if(movement||stroke||job||exporting||!view)return false;
  importGeneration++;
  movement={kind,frame,pointerId,before:structuredClone(scene),changed:false,raw:[0,0,0],dragged:false};
  view.holdSelection(true);view.cursor(null,brush.radius);return true;
}
function moveObject(delta){
  if(!movement)return;
  const next=translate(p.transform.position,delta);
  if(next.every((v,i)=>v===p.transform.position[i]))return;
  p.transform.position=next;movement.changed=true;
  view.updateTransform();for(let i=0;i<3;i++)$('position'+i).value=next[i];
  if($('show-plane').checked)previewPlane();
}
function endMovement(cancel=false){
  const remaining=keyboardMotion.finish();if(!cancel)applyKeyboardDelta(remaining);cancelAnimationFrame(keyboardFrame);keyboardFrame=0;keyboardKind=null;$('viewport').dataset.keyboardMoving='false';
  if(!movement)return;
  const finished=movement;movement=null;
  if(cancel){scene=finished.before;rebuild();status('이동을 취소했습니다.');}
  else if(finished.changed){try{validate(scene);history.push(finished.before);save();render();status('객체를 이동했습니다.');}catch(e){scene=finished.before;rebuild();status(e.message);}}
  view?.holdSelection(false);if(view)view.controls.enabled=true;controls();
}
function applyKeyboardDelta([dx,dy]){
  if(!view||(!dx&&!dy)||!keyboardKind)return;
  if(keyboardKind==='camera')view.pan(dx*.25,dy*.25);
  else{const {right,up}=view.basis();moveObject(objectDelta(dx,dy,moveAxis,moveStep,right,up));}
}
function animateKeyboard(now){
  keyboardFrame=0;if(!keyboardKind)return;
  const focused=document.activeElement===view?.canvas||document.activeElement===document.body;
  if(!focused||document.hidden||document.querySelector('dialog[open]')||job||exporting||stroke||alt){endMovement();return;}
  applyKeyboardDelta(keyboardMotion.tick(now));
  if(keyboardMotion.active)keyboardFrame=requestAnimationFrame(animateKeyboard);else endMovement();
}
function setMoveAxis(axis){endMovement();moveAxis=axis;document.querySelectorAll('[data-move-axis]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.moveAxis===axis));}
$('camera-mode').onclick=()=>{tool('select');view?.canvas.focus({preventScroll:true});};
document.querySelectorAll('[data-move-axis]').forEach(b=>b.onclick=()=>{setMoveAxis(b.dataset.moveAxis);view?.canvas.focus({preventScroll:true});});
$('move-step').onchange=()=>{const value=Number($('move-step').value);if(!Number.isFinite(value)||value<.0001||value>10){$('move-step').value=moveStep;status('이동 간격은 0.0001–10m입니다.');return;}endMovement();moveStep=value;};
$('selection-mode').value=SELECTION_DEFAULTS.mode;$('selection-width').value=SELECTION_DEFAULTS.width;$('selection-opacity').value=SELECTION_DEFAULTS.opacity;
for(const id of ['selection-mode','selection-width','selection-opacity']){
  const apply=()=>{try{view?.setSelection({mode:$('selection-mode').value,width:Number($('selection-width').value),opacity:Number($('selection-opacity').value)});}catch(e){status(e.message);}};
  $(id).addEventListener(id==='selection-opacity'?'input':'change',apply);
}
if (view) {
  view.canvas.addEventListener("pointerdown", (e) => {
    if(keyboardKind)endMovement();
    view.canvas.focus({preventScroll:true});
    if (e.button !== 0 || mode === "view"||mode==='pan' || alt || exporting||job||stroke||movement||e.isPrimary===false) return;
    const hit = view.pick(e.clientX, e.clientY);
    if (!hit) return;
    const other=hit.objectId!==p.id;if(other)selectObject(hit.objectId);else view.flashSelection();
    if(mode==='select'||(other&&BRUSH_TOOLS.includes(mode)))return;
    e.preventDefault();
    view.controls.enabled = false;
    if(mode==='move'){
      beginMovement('pointer',view.beginObjectDrag(e.clientX,e.clientY,hit.world,moveAxis),e.pointerId);
      view.canvas.setPointerCapture(e.pointerId);controls();return;
    }
    stroke = {
      pointerId: e.pointerId,
      before: structuredClone(scene),
      normal: hit.normal,
      changed: 0,
      lastX: e.clientX,
      lastY: e.clientY,
    };
    importGeneration++;
    view.canvas.setPointerCapture(e.pointerId);
    view.holdSelection(true);
    stamp(e);
  });
  view.canvas.addEventListener("pointermove", (e) => {
    if(movement?.kind==='pointer'){
      if (e.pointerId !== movement.pointerId) return;
      const frame=movement.frame;if(!movement.dragged&&Math.hypot(e.clientX-frame.x,e.clientY-frame.y)<3)return;
      movement.dragged=true;const raw=view.objectDragDelta(frame,e.clientX,e.clientY);if(!raw)return;
      const delta=raw.map((v,i)=>(v-movement.raw[i])*(e.shiftKey ? .1 : 1));movement.raw=raw;moveObject(delta);
    } else if (stroke) {
      if (e.pointerId !== stroke.pointerId) return;
      if (Math.hypot(e.clientX - stroke.lastX, e.clientY - stroke.lastY) < 2)
        return;
      stroke.lastX = e.clientX;
      stroke.lastY = e.clientY;
      stamp(e);
    } else if (BRUSH_TOOLS.includes(mode) && !alt&&!job&&!exporting)
      view.cursor(view.pick(e.clientX, e.clientY), brush.radius);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
    view.canvas.addEventListener(type, event => {
      const cancel = type !== "pointerup";
      if (event.pointerId === stroke?.pointerId) endStroke(cancel);
      if (movement?.kind === "pointer" && event.pointerId === movement.pointerId) endMovement(cancel);
    });
  view.canvas.addEventListener("pointerleave", () => {
    if (!stroke) view.cursor(null, brush.radius);
  });
  view.canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  view.canvas.addEventListener('blur',()=>endMovement());
  view.canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    endStroke();
    endMovement(true);
    status(
      "그래픽 연결이 끊겼습니다. 모델을 JSON으로 저장하고 다시 열어 주세요.",
    );
  });
}
$("undo").onclick = () => {
  if(job||exporting)return;
  importGeneration++;
  endStroke();
  endMovement();
  scene = history.undo(scene);
  rebuild();
  save();
};
$("redo").onclick = () => {
  if(job||exporting)return;
  importGeneration++;
  endStroke();
  endMovement();
  scene = history.redo(scene);
  rebuild();
  save();
};
$("refine").onclick = () => {
  if(change(()=>{p.mesh=subdivide(p.mesh);}))status('기존 형태를 보존하고 해상도를 높였습니다.');
};
function download(blob, name) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
// Keep focus on the numeric draft until it has been validated for the file.
$("save").addEventListener("pointerdown", event => {
  if (pendingTransform) event.preventDefault();
});
$("save").onclick = () => {
  if (pendingTransform && !commitNumber()) {
    pendingTransform?.focus();
    $("storage-status").textContent = "입력 범위를 확인한 뒤 저장하세요.";
    return;
  }
  endStroke();endMovement();
  try {
    download(
      new Blob([encode(scene)], { type: "application/json" }),
      "clay-project.json",
    );
    status("프로젝트 파일 저장을 요청했습니다.");
  } catch (e) {
    status(e.message);
  }
};
function showConflict() {
  blocked = true;
  $("open-latest").hidden = false;
  $("storage-status").textContent = "자동 저장 중단";
  status("다른 탭에서 기록이 바뀌었습니다. 현재 작업은 ‘프로젝트 저장’으로 보관하고 ‘최신본 열기’를 누르세요.");
}
$("open-latest").onclick = () => {
  // The existing beforeunload handler guards edits made since the last save.
  location.reload();
};
async function allowReplacement(generation) {
  // Let storage updates queued by the native prompt reach this tab first.
  await new Promise(resolve => setTimeout(resolve, 0));
  if (generation !== importGeneration) return false;
  let latest;
  try { latest = localStorage.getItem(KEY); }
  catch { return true; } // Editing remains available without device storage.
  if (latest === savedSnapshot) return true;
  showConflict();
  let title = "저장된 작품";
  try {
    if (latest) title = active(parse(latest)).title;
  } catch { /* Never replace an unreadable file without confirmation. */ }
  const question = latest === null
    ? "다른 탭에서 기록을 지웠습니다. 이 기기에 새로 저장할까요?"
    : "다른 탭에서 저장한 ‘" + title + "’을 교체할까요? 취소하면 최신 저장본을 유지합니다.";
  if (!confirm(question)) return false;
  await new Promise(resolve => setTimeout(resolve, 0));
  if (generation !== importGeneration) return false;
  try {
    if (localStorage.getItem(KEY) !== latest) {
      status("확인 중 저장본이 다시 바뀌어 교체를 중단했습니다.");
      return false;
    }
    savedSnapshot = latest;
    return true;
  } catch { return false; }
}
async function replace(q) {
  if (job || exporting) return false;
  const generation = ++importGeneration;
  if (!await allowReplacement(generation) || generation !== importGeneration || job || exporting) return false;
  endStroke();
  endMovement();
  scene = validate(q);p=active(scene);marked.clear();marked.add(p.id);
  blocked = false;
  $("open-latest").hidden = true;
  history.back = [];
  history.forward = [];
  rebuild();
  view?.view("isometric");
  save();
  return true;
}
// Escape can leave a previous method="dialog" submission in returnValue.
function openShapeDialog(id, opener) {
  opener.focus({ preventScroll: true });
  const dialog = $(id);
  dialog.returnValue = "";
  dialog.showModal();
}
$("new").onclick = event => openShapeDialog("new-dialog", event.currentTarget);
$("new-dialog").addEventListener("close", async () => {
  if ($("new-dialog").returnValue === "create")
    try{await replace(project($("shape").value, $("quality").value === "medium",Number($('initial-size').value)));}catch(e){status(e.message);}
});
$("open").onchange = async () => {
  const token = ++importGeneration;
  const file = $("open").files[0];
  $("open").value = "";
  if (!file) return;
  try {
    if (file.size > 24000000) throw Error("24MB 이하 프로젝트를 선택하세요.");
    const raw = await file.text();
    if (token !== importGeneration) return;
    const q = parse(raw);
    if (confirm("현재 조각을 불러온 파일로 바꿀까요?") && await replace(q)) {
      status("객체 " + scene.objects.length + "개를 불러왔습니다." + (dirty ? " 파일 저장이 필요합니다." : ""));
    }
  } catch (e) {
    if (token !== importGeneration) return;
    const reason = file.size > 24000000
      ? "24MB 이하의 프로젝트 파일을 선택하세요."
      : e.message === "지원하지 않는 프로젝트 버전입니다."
        ? e.message
        : "프로젝트 파일을 읽을 수 없습니다. JSON 형식을 확인하세요.";
    status(reason + " 기존 작업은 유지됩니다.");
  }
};
for (const kind of ["glb", "stl", "png"])
  $(kind).onclick = async () => {
    if (exporting || !view||job) return;
    endStroke();
    endMovement();
    exporting = true;
    document
      .querySelectorAll(".export button")
      .forEach((b) => (b.disabled = true));
    status("파일을 만드는 중…");
    try {
      if (kind === "glb")
        download(
          new Blob([await view.glb()], { type: "model/gltf-binary" }),
          "clay.glb",
        );
      if (kind === "stl")
        download(new Blob([view.stl()], { type: "model/stl" }), "clay-mm.stl");
      if (kind === "png")
        download(
          await view.png(Number($("png-size").value)),
          "clay-" + $("png-size").value + ".png",
        );
      status("파일 저장을 요청했습니다.");
    } catch (e) {
      status(e.message);
    } finally {
      exporting = false;
      document
        .querySelectorAll(".export button")
        .forEach((b) => (b.disabled = false));
    }
  };
document.addEventListener("keydown", (e) => {
  if (e.target.closest("input,select,textarea,[contenteditable]:not([contenteditable=false])")||document.querySelector('dialog[open]')||e.isComposing) return;
  if(e.ctrlKey||e.metaKey||e.altKey)endMovement();
  if (e.key === "Alt") {
    alt = true;
    controls();
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
    e.preventDefault();
    $(e.shiftKey ? "redo" : "undo").click();
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
    e.preventDefault();
    $("save").click();
  }
  const focused=document.activeElement===view?.canvas||document.activeElement===document.body;
  if(!view||!focused||job||exporting)return;
  if(e.key==='Escape'&&(stroke||movement||keyboardKind)){
    e.preventDefault();
    if (stroke) endStroke(true);
    else endMovement(true);
    return;
  }
  if (stroke) return;
  if(!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.repeat){
    const key=e.key.toLowerCase();if(key==='g'||key==='v'){e.preventDefault();tool(key==='g'&&mode!=='move'?'move':'select');return;}
    if(key==='f'){e.preventDefault();endMovement();view.view('isometric',false);return;}
    if(mode==='move'&&['x','y','z','c'].includes(key)){e.preventDefault();setMoveAxis(key==='c'?'screen':key);return;}
  }
  if(keyboardKind)keyboardMotion.setFine(e.shiftKey);
  const command=motionCommand(e,{mode,focused});if(!command)return;e.preventDefault();
  if(e.repeat||movement?.kind==='pointer')return;
  if(!keyboardKind){if(command.kind==='object'&&!beginMovement('keyboard'))return;keyboardKind=command.kind;view.cursor(null,brush.radius);$('viewport').dataset.keyboardMoving='true';}
  keyboardMotion.press(command,performance.now());if(!keyboardFrame)keyboardFrame=requestAnimationFrame(animateKeyboard);
});
document.addEventListener("keyup", (e) => {
  if (e.key === "Alt") {
    alt = false;
    controls();
  }
  const key=e.key.length===1?e.key.toLowerCase():e.key;if(keyboardMotion.has(key)){applyKeyboardDelta(keyboardMotion.tick(performance.now()));keyboardMotion.release(key);}if(keyboardKind)keyboardMotion.setFine(e.shiftKey);
});
window.addEventListener("blur", () => {
  alt = false;
  endStroke();
  endMovement();
  if (view) view.controls.enabled = true;
  controls();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {endStroke();endMovement();commitMaterial?.();}
});
window.addEventListener("beforeunload", (e) => {
  commitMaterial?.();
  if (dirty || titleOwner || pendingTransform) {
    e.preventDefault();
    e.returnValue = "";
  }
});
window.addEventListener("storage", (e) => {
  if ((e.key === KEY || e.key === null) && e.newValue !== savedSnapshot) {
    showConflict();
  }
});
function selectObject(id){if(job||stroke||exporting||movement)return;if(!scene.objects.some(o=>o.id===id))return;scene.activeId=id;p=active(scene);neighbors=adjacency(p.mesh);view?.setActiveObject(id);view?.flashSelection();render();if(view)previewPlane();view?.canvas.focus({preventScroll:true});}
function updateMergeButton(){
  $('merge-objects').disabled=marked.size<2;
}
function renderObjects(){
  const t=totals(scene);$('object-count').textContent=`${scene.objects.length} / 8개 · 전체 ${t.vertices.toLocaleString()} 정점 / 131072`;
  for(const id of marked)if(!scene.objects.some(o=>o.id===id))marked.delete(id);
  updateMergeButton();
  const list=$('object-list');list.replaceChildren();for(const object of scene.objects){const row=document.createElement('div');row.className='object-row';const check=document.createElement('input');check.type='checkbox';check.checked=marked.has(object.id);check.setAttribute('aria-label',object.title+' 병합 선택');check.onchange=()=>{if(check.checked)marked.add(object.id);else marked.delete(object.id);updateMergeButton();};const b=document.createElement('button');b.type='button';b.textContent=object.title;b.setAttribute('aria-pressed',object.id===p.id);b.onclick=()=>selectObject(object.id);row.append(check,b);list.append(row);}
  const box=bounds(p);$('object-size').textContent=`선택 크기 ${box.size.map(x=>x.toPrecision(5)).join(' × ')} m`;
  $('object-volume').textContent=closed(p.mesh)?`닫힌 표면 부피 ${volume(p).toPrecision(6)} m³`:'열린 표면 · 부피 비율 분할 불가';
  $('copy-object').disabled=scene.objects.length>=8;$('delete-object').disabled=scene.objects.length===1;
}
function renderCamera(){if(!view)return;view.controls.target.toArray().forEach((value,i)=>{const input=$('camera'+i);if(input&&document.activeElement!==input)input.value=Number(value.toFixed(5));});}
function planeParameters(){const normal=normalVector([0,1,2].map(i=>Number($('plane'+i).value))),offset=Number($('plane-offset').value);if(!Number.isFinite(offset)||Math.abs(offset)>100)throw Error('평면 위치는 ±100m입니다.');return {normal,offset};}
function previewPlane(){try{const plane=planeParameters();view?.cutPlane(plane.normal,plane.offset,$('show-plane').checked);}catch(e){status(e.message);}}
for(const id of ['plane0','plane1','plane2','plane-offset','show-plane'])$(id).onchange=previewPlane;
$('plane-preset').onchange=()=>{const axis=Number($('plane-preset').value);[0,1,2].forEach(i=>$('plane'+i).value=i===axis?1:0);$('plane-offset').value=bounds(p).center[axis];previewPlane();};
$('plane-center').onclick=()=>{try{const {normal}=planeParameters();$('plane-offset').value=bounds(p).center.reduce((s,x,i)=>s+x*normal[i],0);previewPlane();}catch(e){status(e.message);}};
$('add-object').onclick=event=>openShapeDialog('add-dialog',event.currentTarget);
$('add-dialog').addEventListener('close',()=>{if($('add-dialog').returnValue!=='add')return;if(change(()=>{addObject(scene,$('add-shape').value,$('add-quality').value==='medium',Number($('add-size').value));p=active(scene);marked.add(p.id);})){view?.view('isometric');status('새 객체를 추가했습니다.');}});
$('copy-object').onclick=()=>{if(change(()=>{duplicate(scene);p=active(scene);marked.add(p.id);})){view?.view('isometric');status('복사본을 추가했습니다.');}};
$('delete-object').onclick=()=>{if(confirm('선택한 객체를 삭제할까요? 실행 취소로 복구할 수 있습니다.'))change(()=>removeObject(scene));};
$('merge-objects').onclick=()=>{if(change(()=>{mergeObjects(scene,[...marked]);marked.clear();marked.add(scene.activeId);})){status('한 객체로 묶었습니다. 겹친 내부 면은 그대로 남습니다.');}};
$('volume-apply').onclick=()=>{if(change(()=>resizeVolume(scene,Number($('volume-factor').value))))status('세 축의 길이를 같은 비율로 바꾸었습니다.');};
for(let i=0;i<3;i++)$('camera'+i).onchange=()=>{try{view?.target([0,1,2].map(k=>Number($('camera'+k).value)));}catch(e){status(e.message);renderCamera();}};
document.querySelectorAll('[data-pan]').forEach(b=>b.onclick=()=>view?.pan(...b.dataset.pan.split(',').map(Number)));
$('focus-object').onclick=()=>showView('isometric',false);$('fit-scene').onclick=()=>showView('isometric',true);
function finishJob(message){if(!job)return;clearTimeout(job.timer);job.worker.terminate();job=null;$('cancel-cut').hidden=true;status(message);}
function runCut(byRatio){
  if(job||exporting||!view)return;endStroke();endMovement();if(scene.objects.length>=8){status('분할하려면 객체 자리가 한 개 필요합니다.');return;}
  importGeneration++;
  try{const {normal,offset}=planeParameters(),ratio=byRatio?Number($('split-ratio').value)/100:null;if(ratio!==null&&(!Number.isFinite(ratio)||ratio<.01||ratio>.99))throw Error('A 부피 비율은 1–99%입니다.');
    const worker=new Worker(new URL('./geometry-worker.js',import.meta.url),{type:'module'});job={worker,timer:setTimeout(()=>finishJob('분할 시간이 길어 취소했습니다. 더 단순한 메시를 사용하세요.'),20000)};$('cancel-cut').hidden=false;status('단면과 부피를 계산하는 중… 취소할 수 있습니다.');
    worker.onmessage=event=>{const result=event.data;if(!result.ok){finishJob(result.error);return;}try{const before=structuredClone(scene),next=structuredClone(scene);acceptSplit(next,result.pieces);scene=next;p=active(scene);history.push(before);finishJob(`분할 완료 · A ${(result.ratio*100).toFixed(3)}% / B ${((1-result.ratio)*100).toFixed(3)}%`);$('plane-offset').value=result.offset;marked.clear();for(const o of scene.objects.slice(-2))marked.add(o.id);rebuild();save();previewPlane();}catch(e){finishJob(e.message);}};
    worker.onerror=()=>finishJob('분할 계산을 실행하지 못했습니다. 원본은 유지됩니다.');worker.postMessage({object:p,normal,offset,ratio});
  }catch(e){status(e.message);}
}
$('cut-plane').onclick=()=>runCut(false);$('cut-ratio').onclick=()=>runCut(true);$('cancel-cut').onclick=()=>finishJob('분할을 취소했습니다. 원본은 유지됩니다.');
render();
tool('select');
