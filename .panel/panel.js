"use strict";

const byId = id => document.getElementById(id);
const states = ["待发布", "发布中", "已经发布"];
const stateLabel = state => state === "已经发布" ? "已发布" : state;
// 兼容旧回执，仅转换展示文案。作品所属目录和平台实际发布结果分别保留。
const displayRecord = text => (text || "").replaceAll("审核中", "发布中");
const tones = ["pending", "progress", "done"];
let snapshot, workbench, activeDetailEntryId, wbPollTimer;
let activeState = "全部", version = "", hiddenRun = "";
let activePlatform = "all";
const platformLabels = {all:"全部平台", wechat:"视频号", douyin:"抖音"};
let loading = false, sending = false;
let visibleEntries = [];
let activeView = "analytics", overdueOnly = false;
const iconPaths = {
  mark: "M21 13v3a3 3 0 0 1-3 3H9l-6 3V7a3 3 0 0 1 3-3h6 M17 4l3-2 2 2-2 3-8 8-4 1 1-4Z",
  tune: "M3 7h4m4 0h10M3 17h10m4 0h4M7 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0m6 10a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
  sun: "M7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5",
  launch:"m3 11 18-8-8 18-2-8-8-2Zm8 2L21 3",
  down: "M6 9l6 6 6-6",
  left: "M15 6l-6 6 6 6",
  right: "M9 6l6 6-6 6",
  library: "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z M10 9l5 3-5 3z",
  search: "M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5 5",
  refresh: "M20 10a8 8 0 0 0-14-3L3.5 10m0-5v5h5M4 14a8 8 0 0 0 14 3l2.5-3m0 5v-5h-5",
  close: "M6 6l12 12M18 6 6 18",
  upload: "M3 15v4q0 2 2 2h14q2 0 2-2v-4M12 15V3m-5 5 5-5 5 5",
  music: "M14 15a5 5 0 1 1-5-5v3a2 2 0 1 0 2 2V2h3q.7 4.4 6 5v3q-3.4-.2-6-2z",
  camera: "M3 6h12v12H3zM15 10l6-3v10l-6-3z",
  grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  play: "M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0M10 9l5 3-5 3z",
  like: "M12 20 4 12a5 5 0 0 1 8-7 5 5 0 0 1 8 7Z",
  bookmark: "M6 3h12v18l-6-4-6 4z",
  share: "M13 4l8 7-8 7v-4c-5 0-8 2-10 5 0-7 4-11 10-11z",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3.5 2",
  chart: "M4 20h16M7 16v-5M12 16V7M17 16v-8",
  theme: "M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z",
};
function icon(key) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox","0 0 24 24");
  svg.setAttribute("aria-hidden","true");
  svg.classList.add("icon", "icon-" + key);
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d",iconPaths[key]);
  svg.append(path);
  return svg;
}
document.querySelectorAll("[data-icon]").forEach(el => el.replaceWith(icon(el.dataset.icon)));

let archiveMode = false;
let archiveBusy = false;
const archiveIds = new Set();
let batchMode = false, batchRunning = false, batchPause = false;
let batchRows = [];

function node(tag, classes = "", text = "") {
  const element = document.createElement(tag);
  if (classes) element.className = classes;
  if (text) element.textContent = text;
  return element;
}

function control(text, classes, action) {
  const element = node("button", classes, text);
  element.type = "button";
  element.addEventListener("click", action);
  return element;
}

function nowBeijingHm() {
  const iso = snapshot?.now || "";
  if (iso.length >= 16) return iso.slice(0, 10) + " " + iso.slice(11, 16);
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  return d.toISOString().slice(0, 16).replace("T", " ");
}

function summarizeStatus(status) {
  if (status.includes("不发布")) return ["不发布", "quiet"];
  if (status.includes("未登记")) return ["未登记", "quiet"];
  if (/失败|拒绝|异常/.test(status)) return ["需处理", "error"];
  if (status.includes("待核验")) return ["待核验", "attention"];
  if (status.includes("已排期")) return ["已排期", "progress"];
  if (/已发布|已发表/.test(status)) return ["已发布", "done"];
  if (/审核中|发布中|已提交/.test(status)) return ["发布中", "progress"];
  if (/待登录|待扫码|待切换|待核对会话/.test(status)) return ["待登录", "attention"];
  if (status.includes("未提交")) return ["未提交", "pending"];
  if (status.includes("上传中")) return ["上传中", "progress"];
  return [status.length <= 9 ? status : "查看状态", "quiet"];
}

function pill(name, tone) {
  const element = node("span", "pill");
  element.dataset.tone = tone;
  const dot = node("i");
  dot.setAttribute("aria-hidden", "true");
  element.append(dot, document.createTextNode(name));
  return element;
}

function platformSwitch(group, keys, selected, change) {
  const buttons = keys.map(key => {
    const button = control(platformLabels[key], "", () => {
      if (button.getAttribute("aria-pressed") === "true") return;
      for (const el of group.children) el.setAttribute("aria-pressed", String(el === button));
      change(key);
    });
    button.dataset.platform = key;
    button.setAttribute("aria-pressed", String(key === selected));
    if (key !== "all") button.prepend(icon(key === "wechat" ? "camera" : "music"));
    return button;
  });
  group.replaceChildren(...buttons);
}

const dyFilter=byId("douyin-filter");
const tierFilter=byId("tier-filter");
const tiers=["一级号","二级号"];
function availableGroups(wb=workbench) {
  return (wb?.accountGroups || []).filter(g=>g.available).map(g=>({
    ...g,label:wb.douyin?.accounts?.find(a=>a.key===g.douyin)?.label
  })).filter(g=>g.label);
}
function groupOf(entry,wb=workbench) {
  const active=entry.accounts.filter(a=>!(/不发布|未登记/.test(a.status)));
  const wx=active.find(a=>a.name==="微信视频号");
  if (!wx || active.length!==2) return;
  const name=wx.status.match(/^(.+?)\s+(?:未提交|已排期|已发布|已发表|已提交|待核验|发布中|上传中|审核中)/)?.[1] || entry.suggestedWechat;
  return availableGroups(wb).find(g=>g.wechat===name && active.some(a=>a.name===g.label));
}
function groupOptions(select,empty) {
  select.replaceChildren(new Option(empty,""));
  for (const g of availableGroups()) {
    const option=new Option(g.tier+" · "+g.label+" ＋ 视频号 "+g.wechat,g.tier);
    Object.assign(option.dataset,{expectedDouyin:g.douyin,expectedWechat:g.wechat,expectedLabel:g.label});
    select.append(option);
  }
}
function selectedGroup(select) {
  return {accountTier:select.value,...select.selectedOptions[0].dataset};
}
function syncTierFilter() {
  const previous=tierFilter.value;
  const groups=availableGroups();
  tierFilter.replaceChildren(new Option("全部级别",""),...groups.map(g=>new Option(g.tier,g.tier)));
  tierFilter.hidden=!groups.length;
  if (groups.some(g=>g.tier===previous)) tierFilter.value=previous;
}
tierFilter.onchange=()=>{
  archiveIds.clear();
  dyFilter.value="";
  if (batchMode) fillBatchFilter();
  setFilter(activeState);
};
function syncDouyinFilter() {
  dyFilter.hidden=activePlatform!=="douyin" || batchMode;
  if (activePlatform!=="douyin") return;
  const labels=[...new Set(snapshot.entries.flatMap(e=>e.accounts.map(a=>a.name).filter(name=>name.startsWith("抖音"))))];
  const previous=dyFilter.value;
  dyFilter.replaceChildren(new Option("全部抖音账号",""),...labels.map(name=>new Option(name,name)));
  if (labels.includes(previous)) dyFilter.value=previous;
}
dyFilter.onchange=()=>{
  archiveIds.clear();
  if (dyFilter.value && tierFilter.value && !availableGroups().some(g=>g.tier===tierFilter.value && g.label===dyFilter.value)) tierFilter.value="";
  setFilter(activeState);
};

function selectedDouyin() {
  if (batchMode) return workbench?.douyin?.accounts?.find(a=>"dy/"+a.key===batchFilter.value)?.label || "";
  return activePlatform==="douyin" ? dyFilter.value : "";
}
function platformAccounts(entry, platform) {
  const label=platform==="douyin" ? selectedDouyin() : "";
  return entry.accounts.filter(a => !a.status.includes("不发布") &&
    (platform === "wechat" ? a.name === "微信视频号" : label ? a.name===label : a.name.startsWith("抖音")));
}

function accountState(status) {
  const [label] = summarizeStatus(status);
  if (label === "已发布") return "已经发布";
  if (["已排期","发布中","待核验","上传中"].includes(label)) return "发布中";
  return "待发布";
}

// 归档优先于回执，但不改写账号记录；不发布的账号不参与分类。
function boardState(entry, platform = activePlatform) {
  if (batchMode && batchFilter.value) platform=batchFilter.value.startsWith("dy/") ? "douyin" : "wechat";
  if (platform === "all") return entry.state;
  const results = platformAccounts(entry,platform).map(a => accountState(a.status));
  if (!results.length) return null;
  if (entry.state==="已经发布") return "已经发布";
  if (results.every(s => s === "已经发布")) return "已经发布";
  return results.some(s => s !== "待发布") ? "发布中" : "待发布";
}

platformSwitch(byId("platforms"), Object.keys(platformLabels), activePlatform, key => {
  activePlatform = key;
  dyFilter.value="";
  if (snapshot) syncDouyinFilter();
  if (batchMode) fillBatchFilter();
  archiveIds.clear();
  if (!snapshot) return;
  setFilter(activeState);
});

function setFilter(state) {
  if (archiveBusy) return;
  activeState = state;
  renderQueue();
  window.scrollTo(0, 0);
}

function renderFilters(results) {
  const tabs=byId("tabs");
  for (const state of ["全部", ...states]) {
    let tab=tabs.querySelector('[data-filter="'+state+'"]');
    if (!tab) {
      tab = control(stateLabel(state), "tab", () => setFilter(state));
      tab.append(node("span"));
      tab.dataset.filter = state;
      tabs.append(tab);
    }
    tab.lastElementChild.textContent = String(state === "全部" ? results.length : results.filter(s=>s===state).length);
    tab.setAttribute("aria-pressed", String(activeState === state));
  }
}

function isComplete(entry) {
  if (entry.state === "已经发布") return true;
  if (activePlatform !== "all") {
    return platformAccounts(entry,activePlatform).every(a => accountState(a.status) !== "待发布");
  }
  const targets = entry.accounts.filter(a => !/不发布|未登记/.test(a.status));
  return targets.length > 0 && targets.every(({status}) =>
    status.includes("已提交") || ["已发布","已排期","发布中","待核验"].includes(summarizeStatus(status)[0]));
}

function canArchive(entry) {
  return Boolean(entry.directory) && entry.state !== "已经发布";
}

function updateArchiveBar() {
  const boxes = byId("works").querySelectorAll(".archive-pick input");
  const all = byId("archive-all");
  all.checked = boxes.length > 0 && archiveIds.size === boxes.length;
  all.indeterminate = archiveIds.size > 0 && !all.checked;
  all.disabled = archiveBusy || !boxes.length;
  byId("archive-total").textContent = "（" + boxes.length + "）";
  byId("archive-cancel").disabled = archiveBusy;
  const submit = byId("archive-submit");
  submit.disabled = loading || archiveBusy || !archiveIds.size;
  submit.textContent = archiveBusy ? "归档中…" : (batchMode ? "预览排期" : "移入已发布") + "（" + archiveIds.size + "）";
}

function archiveFeedback(message, failed = false) {
  byId("archive-message").textContent = message;
  byId("archive-result").dataset.error = String(failed);
  byId("archive-result").hidden = !message;
  if (message && byId("archive-result").getBoundingClientRect().top < 60) {
    byId("queue").scrollIntoView({block:"start"});
  }
}

function toggleArchive(enabled, publish = false) {
  if (archiveBusy || batchRunning) return;
  if (enabled && activeView === "analytics") setView("grid");
  batchMode = enabled && publish;
  syncDouyinFilter();
  byId("batch-filter").hidden=!batchMode;
  if (batchMode) fillBatchFilter();
  if (!batchMode) byId("selection-note").textContent="整条作品归档到所有适用平台，保留各账号发布记录";
  archiveMode = enabled;
  archiveIds.clear();
  archiveFeedback("");
  renderQueue();
  if (enabled) byId("archive-all").focus({preventScroll:true});
}

async function archiveSelected() {
  if (loading || archiveBusy || !archiveMode || batchMode) return;
  const selected = visibleEntries.filter(e => canArchive(e) && archiveIds.has(e.id));
  if (!selected.length) return;
  const titles = selected.slice(0,5).map(e => "· " + e.title).join("\n");
  const more = selected.length > 5 ? "\n另有 " + (selected.length - 5) + " 条作品" : "";
  if (!window.confirm("将选中的 "+selected.length+" 条作品统一归档到「已发布」？\n\n"+titles+more+"\n\n所有适用平台都会显示为已发布。仅移动本地素材，不会发布作品、改写账号回执或取消排期。")) return;
  archiveBusy = true;
  for (const id of ["platforms","douyin-filter","tabs","search","works"]) byId(id).inert = true;
  updateArchiveBar();
  const failed = [];
  let moved = 0;
  try {
    const statusOk = await fetchWorkbenchStatus();
    if (!statusOk) {
      failed.push("无法读取当前任务状态，本次没有移动作品，请刷新后重试");
      return;
    }
    for (const entry of selected) {
      const run = workbench?.activeRun;
      if (run?.status === "running" && run.entryId === entry.id) {
        failed.push(entry.title + " · 任务正在执行，请结束后重试");
        continue;
      }
      try {
        const result = await postWorkbench("/api/entry/move", {entryId:entry.id, targetState:"已经发布"});
        if (!result.ok) throw new Error("未收到移动结果，请刷新核对");
        moved++;
        archiveIds.delete(entry.id);
      } catch (error) {
        failed.push(entry.title + " · " + friendlyError(error));
      }
    }
  } finally {
    archiveBusy = false;
    for (const id of ["platforms","douyin-filter","tabs","search","works"]) byId(id).inert = false;
    archiveMode = failed.length > 0;
    await refresh();
    renderQueue();
    const result = "已移入「已发布」" + moved + " 条";
    archiveFeedback(failed.length ? result + "，" + (selected.length - moved) + " 条未确认\n" + failed.join("\n")
      : result + "，各账号发布记录保持不变。", Boolean(failed.length));
  }
}

// 全页只保留一个预览，快速划过卡片不请求视频。
let preview;
function stopPreview() {
  if (!preview) return;
  const {timer, video} = preview;
  preview = null;
  clearTimeout(timer);
  if (video) {
    video.pause();
    video.removeAttribute("src");
    video.load();
    video.remove();
  }
}

function bindPreview(card, thumb, url) {
  card.addEventListener("pointerenter", event => {
    if (event.pointerType === "touch" || marking || document.querySelector("dialog[open]") || document.hidden) return;
    stopPreview();
    const current = preview = {card};
    current.timer = setTimeout(() => {
      const video = current.video = node("video", "preview");
      video.defaultMuted = video.muted = true;
      video.loop = video.playsInline = true;
      video.setAttribute("aria-hidden", "true");
      const fallback = () => {
        if (preview === current) stopPreview();
      };
      video.addEventListener("error", fallback, {once:true});
      video.addEventListener("playing", () => video.classList.add("playing"), {once:true});
      thumb.append(video);
      video.src = url;
      video.play().catch(fallback);
    }, 140);
  });
  card.addEventListener("pointerleave", () => {
    if (preview?.card === card) stopPreview();
  });
}
window.addEventListener("blur", stopPreview);
window.addEventListener("pagehide", stopPreview);
document.addEventListener("visibilitychange", () => { if (document.hidden) stopPreview(); });

function workStatuses(entry) {
  const overdueSet = new Set((entry.overdueAccounts || []).map(o => o.name));
  const archived = entry.state === "已经发布";
  const nowMs = Date.parse(snapshot?.now || "") || Date.now();
  const active = (entry.accounts || []).filter(a => !/不发布|未登记/.test(a.status || ""));
  const list = active.length ? active : (entry.accounts || []).filter(a => !/不发布/.test(a.status || "")).slice(0, 2);
  return list.map(acct=>{
    const isWx = acct.name === "微信视频号";
    const shortName = isWx
      ? (acct.status.match(/^(.+?)\s+(?:未提交|已排期|发布中|审核中|已发布|已发表|已提交|待核验)/)?.[1] || entry.suggestedWechat || "视频号")
      : acct.name.replace(/^抖音\s*/, "");
    let [label, tone] = summarizeStatus(acct.status || "");
    const fullStamp = (acct.status || "").match(/(\d{4}-\d\d-\d\d \d\d:\d\d)/)?.[1] || "";
    const stamp = fullStamp ? fullStamp.slice(5) : "";
    const isOverdue = overdueSet.has(acct.name);
    if (archived && label === "已排期" && fullStamp && batchMillis(fullStamp) <= nowMs) {
      label = "已发布";
      tone = "done";
    }
    let shortState = label;
    if (isOverdue) shortState = "已到点" + (stamp ? " " + stamp.slice(0, 5) : "");
    else if (label === "已排期" && stamp) shortState = stamp;
    else if (label === "已发布") shortState = acct.status.includes("按排期自动标记") ? "已发（按排期）" : "已发";
    else if (label === "未提交") shortState = "待发";
    return {isWx,tone:isOverdue?"overdue":tone,detail:acct.name+" · "+displayRecord(acct.status),
      text:shortName+" · "+shortState};
  });
}
function workCard(entry) {
  const card = node("article", "work");
  const selectable = archiveMode && canArchive(entry);
  const summary = selectable ? node("label", "work-summary archive-pick")
    : control("", "work-summary", () => showDetails(entry));
  if (selectable) {
    const pick = node("input");
    pick.type = "checkbox";
    pick.value = entry.id;
    pick.checked = archiveIds.has(entry.id);
    pick.setAttribute("aria-label", (batchMode ? "选择发布 " : "选择归档 ") + entry.title);
    pick.onchange = () => {
      if (pick.checked) archiveIds.add(entry.id);
      else archiveIds.delete(entry.id);
      updateArchiveBar();
    };
    summary.append(pick);
  } else {
    summary.setAttribute("aria-label", "查看作品详情：" + entry.title);
  }
  const thumb = node("span", "thumb");
  const cover = entry.cover || entry.cover34 || entry.cover43;
  const showPlaceholder = () => thumb.prepend(icon("library"), node("span","","暂无封面"));
  if (cover) {
    const img = node("img");
    img.alt = "";
    img.loading = "lazy";
    img.onerror = () => { img.remove(); showPlaceholder(); };
    img.src = cover.url;
    thumb.append(img);
  } else showPlaceholder();

  const badges = node("span", "thumb-badges");
  const group=groupOf(entry);
  if (!entry.cover34 && entry.state !== "已经发布") {
    const b = node("span", "thumb-badge", "缺竖封");
    b.dataset.tone = "warn";
    badges.append(b);
  }
  if ((entry.overdueAccounts || []).length) {
    const b = node("span", "thumb-badge", "已到点");
    b.dataset.tone = "warn";
    badges.append(b);
  }
  if (badges.childElementCount) thumb.append(badges);

  const file = entry.videos[0];
  if (file?.url && !archiveMode && activeView === "grid") bindPreview(card, thumb, file.url);
  const title = node("strong", "work-title", entry.title);
  title.title = entry.title;
  const statuses = workStatuses(entry);
  const complete = isComplete(entry);
  const meta = node("span", "work-caption");
  const state = boardState(entry);
  meta.append(pill(stateLabel(state), tones[states.indexOf(state)]));
  if (entry.state==="已经发布") meta.firstChild.title="作品已归档，平台真实回执见管理中的账号记录";
  if (!entry.ready && !complete) meta.append(node("span","needs-cover","缺 " + entry.missing.join("、")));
  else if (!complete && entry.parsedCopy?.warnings?.length) meta.append(node("span","needs-cover","文案待检查"));
  else if (activePlatform !== "all") {
    const accounts = platformAccounts(entry,activePlatform);
    const names = accounts.map(a => activePlatform === "wechat" ? entry.suggestedWechat || "视频号" : a.name.replace(/^抖音\s*/, ""));
    const label = node("span","",names.join("、"));
    label.title = accounts.map((a,i) => names[i] + " · " + displayRecord(a.status)).join("\n");
    meta.append(label);
  } else if (activeView==="grid") {
    const info=node("span","destinations",group?.tier || "");
    for (const {isWx,tone,text,detail} of statuses) {
      const platform=node("span","target-icon");
      platform.dataset.state=tone;
      platform.append(icon(isWx?"camera":"music"));
      platform.title=detail;
      platform.setAttribute("aria-label",text);
      platform.setAttribute("role","img");
      info.append(platform);
    }
    meta.append(info);
  }
  if (Number.isFinite(entry.uploadedAt)) title.title+="\n入池时间 "+batchClock(entry.uploadedAt*1000);
  for (const status of statuses) title.title+="\n"+status.text;
  summary.append(thumb,title);
  summary.append(meta);
  card.append(summary);
  if (!archiveMode) {
    const actions = node("div", "row-actions");
    const publish = control("发布","button primary",()=>showDetails(entry,"publish"));
    if (complete || !entry.ready || !entry.directory) {
      publish.disabled = true;
      publish.title = complete ? "已归档或已提交，请在管理中核对发布记录" : "请先在管理中补齐素材";
    }
    actions.append(publish, control("管理","button",()=>showDetails(entry)));
    card.append(actions);
  }
  return card;
}

function earliestSchedule(entry) {
  let min = Infinity;
  for (const a of entry.accounts || []) {
    const m = (a.status || "").match(/\d{4}-\d\d-\d\d \d\d:\d\d/);
    if (m && a.status.includes("已排期")) {
      const ms = Date.parse(m[0].replace(" ", "T") + "+08:00");
      if (Number.isFinite(ms) && ms < min) min = ms;
    }
  }
  return min;
}

// 同一账号先给最早入池的作品占档，显示排序、勾选顺序和素材修改时间不参与。
function byUpload(a,b) {
  return (a.uploadedAt ?? Infinity) - (b.uploadedAt ?? Infinity) || 0;
}
function sortEntries(list) {
  const mode = byId("sort-select")?.value || "default";
  if (mode === "default") return [...list].sort((a,b)=>{
    if (a.state==="已经发布" || b.state==="已经发布")
      return Number(a.state==="已经发布")-Number(b.state==="已经发布");
    return byUpload(a,b);
  });
  const copy = [...list];
  if (mode === "schedule") copy.sort((a, b) => earliestSchedule(a) - earliestSchedule(b) || (b.modified || 0) - (a.modified || 0));
  else if (mode === "modified") copy.sort((a, b) => (b.modified || 0) - (a.modified || 0));
  else if (mode === "title") copy.sort((a, b) => (a.title || "").localeCompare(b.title || "", "zh-CN"));
  return copy;
}

function renderOverdueBar() {
  const bar = byId("overdue-bar");
  if (!bar) return;
  const overdue = snapshot?.overdue || [];
  if (!overdue.length || archiveMode) {
    bar.hidden = true;
    if (!overdue.length) overdueOnly = false;
    return;
  }
  bar.hidden = false;
  const uniqueWorks = new Set(overdue.map(o => o.id)).size;
  const msg = node("span", "", `检测到 ${uniqueWorks} 部作品（共 ${overdue.length} 个账号排期）已过设定发布时间点，仍在「发布中」待确认`);
  const actions = node("div", "overdue-bar-actions");
  const filterBtn = control(overdueOnly ? "显示全部作品" : "仅看逾期作品", "mini-chip", () => {
    overdueOnly = !overdueOnly;
    if (overdueOnly && activeView === "analytics") setView("grid");
    renderQueue();
  });
  const settleBtn = control("一键确认已发布并归档", "button", async () => {
    const previewList = overdue.slice(0, 6).map(o => `· ${o.title}（${o.account} · ${o.at}）`).join("\n");
    const extra = overdue.length > 6 ? `\n另有 ${overdue.length - 6} 项…` : "";
    if (!window.confirm(`确认以下已过排期时间的记录已在平台正常发出？\n\n${previewList}${extra}\n\n确认后将更新台账为「已发布」，若该作品所有目标平台均已发布则自动移入「已经发布」。`)) return;
    settleBtn.disabled = true;
    try {
      const res = await postWorkbench("/api/entry/settle-overdue", { autoArchive: true });
      overdueOnly = false;
      await refresh();
      renderQueue();
      showLoginNotice(`已确认 ${res.settled || 0} 项到期排期，自动归档 ${(res.archivedEntries || []).length} 部作品`);
    } catch (err) {
      showLoginNotice(friendlyError(err));
    } finally {
      settleBtn.disabled = false;
    }
  });
  actions.append(filterBtn, settleBtn);
  bar.replaceChildren(msg, actions);
}

function renderQueue() {
  if (!snapshot || activeView!=="grid") return;
  stopPreview();
  renderOverdueBar();
  const query = byId("search").value.trim().toLowerCase();
  const matching = snapshot.entries.filter(entry => {
    if (tierFilter.value && groupOf(entry)?.tier!==tierFilter.value) return false;
    if (overdueOnly && !(entry.overdueAccounts || []).length) return false;
    if (archiveMode && !canArchive(entry)) return false;
    if (batchMode && !batchTargets(entry).some(t=>!batchFilter.value || t.id===batchFilter.value)) return false;
    const state = boardState(entry);
    if (!state) return false;
    const accounts = activePlatform === "all" ? entry.accounts.filter(a=>!a.status.includes("不发布")) : platformAccounts(entry,activePlatform);
    const fields = [entry.title,entry.directory,...accounts.flatMap(a=>[a.name,displayRecord(a.status)])];
    if (accounts.some(a=>a.name==="微信视频号")) fields.push(entry.suggestedWechat);
    return !query || fields.some(text=>text?.toLowerCase().includes(query));
  });
  renderFilters(matching.map(entry=>boardState(entry)));
  visibleEntries=sortEntries(matching.filter(entry=>activeState==="全部" || boardState(entry)===activeState));
  const eligible = new Set(visibleEntries.filter(canArchive).map(entry => entry.id));
  for (const id of archiveIds) if (!eligible.has(id)) archiveIds.delete(id);
  byId("archive-start").hidden = archiveMode || batchRunning || !eligible.size || !snapshot.requiredCovers;
  byId("batch-start").hidden = archiveMode || batchRunning || !visibleEntries.some(e=>canArchive(e) && !isComplete(e));
  byId("batch-start").disabled = sending || workbench?.activeRun?.status==="running";
  renderAutoPlan();
  byId("archive-bar").hidden = !archiveMode;
  byId("work-count").textContent = visibleEntries.length + " 条";
  const worksEl = byId("works");
  worksEl.dataset.layout="grid";
  worksEl.replaceChildren(...(visibleEntries.length ? visibleEntries.map(workCard) : [
    node("div","empty",query ? "没有匹配的作品" : batchMode ? "暂无可排期作品，请检查发布范围、文案及素材" : "暂无作品")
  ]));
  if (archiveMode) updateArchiveBar();
}

function taskMessage(run) {
  const log = run.logTail || "";
  if (run.action==="douyin-publish" && run.status==="running" &&
      log.lastIndexOf("正在恢复窗口")>log.lastIndexOf("已进入抖音创作者中心"))
    return log.includes("仅核验回执") ? "正在恢复抖音窗口，仅核验回执，不重复提交" : "正在恢复抖音窗口，将重新核对账号和同名作品";
  if (run.action==="douyin-publish" && run.status==="failed") {
    if (/正在点击「发布」|提交记录待核验/.test(log)) return "提交结果待核验，请先核对抖音作品管理，勿重复提交";
    if (/抖音需要安全验证/.test(log)) return "请在抖音窗口处理账号验证，完成后点击「继续上次批量」";
    if (/未确认抖音账号昵称|抖音登录状态失效/.test(log)) return "未确认抖音登录身份，请先在创作者中心核对账号";
    if (/抖音窗口连接已断开|操作超时.*Runtime.evaluate|Target page, context or browser has been closed/.test(log))
      return "抖音窗口断开或未响应，请核对窗口后继续上次批量";
    if (/作品管理页加载中断|general_appeal\/listener/.test(log)) return "抖音查重时页面加载中断，本条未上传，请检查作品管理页后续发";
  }
  if (run.action==="douyin-publish" && run.status==="running" && log.includes("正在核对抖音作品管理页") && !log.includes("正在注入成片"))
    return "正在核对抖音账号和同名作品…";
  if (run.status==="failed" && /抖音网页定位保护未就绪|未确认抖音网页定位已禁用/.test(log))
    return "未确认定位已禁用，请关闭该抖音账号的专用 Chrome 窗口后重试";
  if (["publish","wechat-switch"].includes(run.action)) {
    if (run.status==="failed") {
      if (/存在同名视频号|同名视频号，已停止/.test(log)) return "有多个同名视频号，已停止切换，请核对账号名称";
      if (/账号角色与登记不符/.test(log)) return "账号角色不符，请在登录发布页中编辑视频号角色";
      if (log.includes("未保存的作品")) return "请先处理发布页中未保存的作品，再切换视频号";
      if (log.includes("只保留一个")) return "请只保留一个视频号助手标签页，再切换账号";
      if (log.includes("未确认视频号助手已退出")) return "退出未确认，请在视频号助手手动退出错号后再试";
      if (log.includes("重新选号仍未找到目标")) return "账号列表中找不到「"+run.account+"」，请核对名称和管理权限后再试";
      if (log.includes("重新选号后仍不是目标视频号")) return "重新登录后仍未切到「"+run.account+"」，已停止发布，请手动切换账号";
    }
    if (run.status==="running" && log.lastIndexOf("账号不符，正在退出当前视频号") >
        Math.max(log.lastIndexOf("正在切换视频号"),log.lastIndexOf("目标账号身份已确认"))) {
      if (run.action==="publish" && log.includes("已退出当前视频号")) return "正在重新登录并选择「"+run.account+"」…";
      return log.includes("已退出当前视频号") ? "已退出旧账号，请在微信确认登录并选择「"+run.account+"」" : "登录账号不符，正在退出当前视频号…";
    }
  }
  if (run.action==="wechat-switch") {
    if (run.status==="completed") return "已核对视频号「"+run.account+"」。自动发布前请关闭此视频号窗口。";
    if (run.status==="cancelled") return "已停止换号，请核对当前登录账号";
    if (run.status==="failed") return "未确认目标账号，请关闭旧的视频号窗口后重试";
    if (log.includes("请手动切换视频号")) return "请在视频号助手的账号列表选择「"+run.account+"」，工作台会重新核对";
    if (log.lastIndexOf("已自动点击微信确认登录")>log.lastIndexOf("正在切换视频号")) return "已自动确认微信授权，正在核对视频号…";
    if (log.lastIndexOf("已发起微信快捷登录")>log.lastIndexOf("正在切换视频号")) return "正在自动点击微信确认登录…";
    if (log.includes("请先在视频号助手扫码登录") && !log.includes("正在切换视频号")) return "请在 Chrome 中扫码登录视频号助手";
    return "正在切换并核对视频号…";
  }
  if (run.action==="publish") {
    if (run.status==="failed" && log.includes("视频号发表页仍在后台，请恢复窗口后再试") && !log.includes("已确认浏览器选中"))
      return "本条尚未选片。请从任务栏恢复视频号助手，再启动排期";
    if (run.status==="failed" && /视频号发表页仍在后台|未显示上传信号/.test(log))
      return "本条未提交。请查看视频号窗口，若已出现视频预览，请先处理该视频，避免重复上传";
    if (run.status==="running") {
      const stage=log.split(/\r?\n/).reverse().find(line=>/等待手动恢复视频号窗口|视频号发表页在后台|已恢复可见|等待上传启动|正在上传或处理|等待微信确认视频|可编辑 ·|封面3:4 已上传|微信定时发表：|FAIL_REASON/.test(line)) || "";
      if (stage.includes("等待手动恢复视频号窗口")) return "请从任务栏打开视频号助手，2 分钟内恢复可见后自动继续，无需重新点击发布";
      if (stage.includes("视频号发表页在后台")) return "正在恢复视频号窗口，请保持发表页可见";
      if (/等待上传启动|已恢复可见/.test(stage)) return "等待微信开始上传，请保持视频号窗口可见";
      if (/正在上传或处理|等待微信确认视频/.test(stage)) {
        const pct=stage.match(/\d+(?:\.\d+)?%/)?.[0];
        return "微信正在上传或处理视频"+(pct?" · "+pct:"")+"，请保持视频号窗口可见";
      }
      if (/可编辑 ·|封面3:4 已上传|微信定时发表：/.test(stage)) return "正在核对视频号文案、封面和发表设置…";
    }
    if (run.status==="failed" && /无法安全复用视频号窗口|视频号窗口不是上次批量任务/.test(log)) return "请先核对保留的视频号窗口，处理未保存的作品或多余标签页后重试";
    if (run.status==="running" && log.includes("已复用批量发布的视频号助手窗口") && !log.includes("目标账号身份已确认") && !log.includes("账号不符") && !log.includes("正在切换视频号")) return "正在复用视频号窗口，核对「"+run.account+"」身份…";
    if (run.status==="failed" && /登录\/选号失败|视频号换号未确认|未找到唯一可选的目标账号/.test(log)) return "未能登录目标视频号，可先切换账号再发布";
    if (run.status==="running" && log.lastIndexOf("正在切换视频号")>log.lastIndexOf("目标账号身份已确认")) {
      return log.lastIndexOf("请手动切换视频号")>log.lastIndexOf("正在切换视频号")
        ? "请在视频号助手的账号列表选择「"+run.account+"」，核对成功后继续发布"
        : "正在切换到「"+run.account+"」并核对身份…";
    }
  }
  if (run.status === "cancelled") return "已停止，请核对平台上的提交结果";
  if (run.status === "needs_verify") return "已提交，请到平台核对结果，避免重复发布";
  if (run.status === "failed") {
    if (/话题联想列表遮挡|publish-mention-wrapper/.test(log)) return "话题建议挡住了封面，请在保留的发布页收起建议后核对封面";
    if (/封面编辑弹窗没有关闭|无法确认封面保存按钮/.test(log)) return "封面尚未确认保存，请在抖音窗口检查弹窗提示";
    if (/4:3 横封面 (导入失败|发布页未确认)/.test(log)) return "横封面未生效，请在抖音窗口核对横图预览";
    if (/3:4 竖封面 (导入失败|发布页未确认)/.test(log)) return "竖封面未生效，请在抖音窗口核对竖图预览";
    if (/无法查重/.test(log)) {
      if (/正在点击「发布」/.test(log)) return "已尝试提交，请核对平台记录，避免重复发布";
      if (/搜索结果未更新|搜索条件已变化/.test(log)) return "抖音搜索结果未更新，本条未上传，请核对作品管理页";
      if (/作品列表未加载到底|作品卡片或页尾不完整/.test(log)) return "抖音作品列表未完整加载，查重中止，本条未上传";
      return "抖音查重未完成，本条未上传，请核对作品管理页";
    }
    if (/作品标题未能准确写入|标题输入框/.test(log)) return "抖音标题未写入或被截断，已停止提交，请核对标题";
    if (/简介或话题与发布文案不一致|正文编辑器|简介正文未写入/.test(log)) return "抖音正文或话题未写入完整，已停止提交，请核对文案";
    if (/封面未核验|封面.*失败/.test(log)) return "封面未通过检查，请核对封面";
    if (/视频检查失败|成片解码失败/.test(log)) return "视频检查未通过，请检查成片";
    if (/未能勾选「声明原创」/.test(log)) return "视频号未能勾选「声明原创」，已停止提交，请核对账号原创权限";
    if (/微信未显示目标预约时间|微信预约选择失败/.test(log)) return "微信定时时间未选中目标时刻，已停止提交防发错时间，请重试";
    if (/未显示上传信号|上传超时|上传失败|上传控件/.test(log)) return "视频上传未完成，请检查网络和平台提示";
    if (/账号不匹配|账号不符|未登录|扫码登录/.test(log)) return "请核对账号并重新登录";
    if (/已有相同|已存在同名|重复提交/.test(log)) return "发现重复作品，请先核对发布记录";
    return "操作未完成，请到平台核对结果后再试";
  }
  if (run.action === "douyin-login") return run.status === "completed" ? "已登录，请在抖音发布页核对账号" : "请在 Chrome 中扫码登录抖音";
  if (run.status === "completed") {
    if (run.dryRun) return "检查完成";
    if (run.mode === "draft") return "草稿已保存";
    if (run.alreadyPublished) return "平台已有同文案作品，已同步台账并跳过重复发布";
    if (!run.ledgerSynced) return "操作已结束，请核对平台记录";
    return run.schedule ? "已安排定时发布" : "发布完成";
  }
  return /上传中|已确认浏览器选中|注入成片/.test(log) ? "正在上传并核对作品…" : "正在检查账号和素材…";
}

const RUN_STAGE_LABELS = ["素材预检", "身份查重", "视频上传", "封面设置", "声明定时", "回执核验"];
function detectRunStageIndex(run) {
  const log = run?.logTail || "";
  if (run?.status === "completed") return 6;
  if (/点击发表|正在点击「发布」|RESULT_JSON|RESULT:|作品管理核验/.test(log)) return 5;
  if (/声明原创|自主声明|内容由AI生成|微信定时发表|正在设置定时发布/.test(log)) return 4;
  if (/封面3:4|正在导入 3:4|正在导入 4:3|发布页已更新|封面未核验/.test(log)) return 3;
  if (/正在注入成片|已确认浏览器选中|等待上传|正在上传|可编辑 ·|视频成片上传完成/.test(log)) return 2;
  if (/目标账号身份已确认|正在核对抖音作品管理页|作品管理查重|候选标签页|打开发表页前账号复核/.test(log)) return 1;
  return 0;
}
function buildRunStepper(run) {
  if (!run || !["publish", "douyin-publish"].includes(run.action)) return null;
  const idx = detectRunStageIndex(run);
  const failed = run.status === "failed" || run.status === "cancelled";
  const rail = node("div", "run-stepper");
  RUN_STAGE_LABELS.forEach((name, i) => {
    const step = node("div", "run-step");
    const badge = node("b", "", i < idx ? "✓" : String(i + 1));
    step.dataset.state = i < idx ? "done" : i === idx ? (failed ? "failed" : "active") : "pending";
    step.append(badge, node("span", "", name));
    rail.append(step);
  });
  return rail;
}

function renderEnvPill() {
  const el = byId("env-status");
  if (!el || !workbench) return;
  const dyReady = Boolean(workbench.douyin?.ready);
  const wxReady = Boolean(workbench.desktopReady || workbench.bridgeReady);
  const dyCount = workbench.douyin?.accounts?.length || 0;
  const wxCount = workbench.accounts?.length || 0;
  el.hidden = false;
  el.dataset.warn = String(!(dyReady && (wxReady || !wxCount)));
  byId("env-status-text").textContent = (dyReady && wxReady ? "双端就绪" : dyReady ? "抖音就绪 · 桥接离线" : "环境待检")
    + ` · ${dyCount + wxCount} 账号`;
}

function renderWorkbenchBanner() {
  renderEnvPill();
  const run = workbench?.activeRun;
  const banner = byId("wb-banner");
  const relevant = run && ["publish","douyin-publish","douyin-login","wechat-switch","collect"].includes(run.action);
  const running = run?.status === "running";
  byId("batch-start").disabled = sending || running || batchRunning;
  renderAutoPlan();
  banner.hidden = !relevant || hiddenRun === run.id || (run.action==="collect" && (run.status==="completed" || (collecting && !running)));
  const feedback = byId("publish-result");
  if (feedback && relevant && feedback.dataset.ignoreRun !== run.id && ((run.entryId === activeDetailEntryId &&
      run.action === (feedback.dataset.platform === "douyin" ? "douyin-publish" : "publish")) ||
      (run.action === "wechat-switch" && feedback.dataset.platform === "wechat" && run.account === feedback.dataset.wechat) ||
      (run.action === "douyin-login" && run.account === feedback.dataset.account))) {
    feedback.textContent = taskMessage(run);
  }
  for (const button of document.querySelectorAll("[data-task]")) {
    button.disabled = sending || running || batchRunning || button.dataset.blocked === "true";
  }
  if (banner.hidden) return;
  if (run.action === "douyin-login" && !running && loginNotice.dataset.runId === run.id) loginNotice.hidden = true;
  banner.dataset.failed = String(run.status === "failed");
  const entry = snapshot?.entries.find(e => e.id===run.entryId || e.name===run.entryId?.split("/")[1]);
  const topRow = node("div", "wb-banner-top");
  const summaryText = run.mode==="incremental" ?
    (running ? "后台更新中 · "+run.account+" · 可关闭工作台网页" : run.status==="completed" ? "数据已更新" :
      run.status==="cancelled" ? "更新已停止 · 已保留进度" : run.status==="partial" ? "作品已更新 · 部分明细待补采" : "部分账号未完成 · 请查看账号概览") : run.action === "collect"
    ? (running ? "正在采集 · "+run.account : run.status === "completed" ? "采集完成 · "+run.account : "采集未完成 · "+run.account+" · 请核对登录状态或作品列表")
    : [entry?.title,run.account,taskMessage(run)].filter(Boolean).join(" · ");
  topRow.append(node("span","",summaryText));
  if (run.status==="failed" && (run.action==="wechat-switch" ||
      (run.action==="publish" && /登录\/选号失败|视频号换号未确认|未找到唯一可选的目标账号/.test(run.logTail||""))) &&
      workbench.accounts?.includes(run.account)) {
    topRow.append(control("切换账号","button",()=>switchWechat(run.account)));
  }
  if (!running) topRow.append(control("关闭","text-button",()=>{hiddenRun=run.id;banner.hidden=true;}));
  else if (run.canCancel) topRow.append(control("停止","text-button",async()=>{
    if (!window.confirm(run.mode==="incremental"?"停止更新并关闭自动更新？下次会接着读取未完成的作品。":"停止当前任务？已经提交的内容不会撤回。")) return;
    try {
      await postWorkbench("/api/run/cancel",{});
      await fetchWorkbenchStatus();
    } catch { alert("暂时无法停止，请检查平台上的任务进度。"); }
  }));
  const stepper = buildRunStepper(run);
  banner.classList.toggle("has-stepper", Boolean(stepper));
  banner.replaceChildren(topRow, ...(stepper ? [stepper] : []));
}

async function fetchWorkbenchStatus() {
  try {
    const resp = await fetch("/api/workbench/status", { cache: "no-store" });
    if (!resp.ok) return;
    const previousGroups=JSON.stringify(workbench?.accountGroups);
    workbench = await resp.json();
    if (previousGroups!==JSON.stringify(workbench.accountGroups)) {
      syncTierFilter();
      renderQueue();
    }
    const waiting = byId("account-loading");
    if (waiting) {
      const entry = snapshot?.entries.find(item=>item.id===activeDetailEntryId);
      if (entry) {
        const section = waiting.parentElement;
        section.replaceChildren();
        buildPublishSection(entry,section);
      }
    }
    renderWorkbenchBanner();
    updateCollection(workbench.activeRun);
    const running = workbench.activeRun?.status === "running";
    if (running && !wbPollTimer) {
      wbPollTimer = setInterval(fetchWorkbenchStatus, 1500);
    } else if (!running && wbPollTimer) {
      clearInterval(wbPollTimer);
      wbPollTimer = null;
      refresh();
    }
    return true;
  } catch { return false; }
}

async function postWorkbench(endpoint, payload) {
  const resp = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload || {}),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data || !Object.keys(data).length) throw new Error(data?.error || "请求失败");
  return data;
}

const loginButton = byId("login-open");
const loginMenu = byId("login-options");
const loginNotice = byId("login-notice");

function closeLoginMenu() {
  loginMenu.hidden = true;
  loginButton.setAttribute("aria-expanded","false");
}

function showLoginNotice(message) {
  delete loginNotice.dataset.runId;
  loginNotice.replaceChildren(node("span","",message),
    control("关闭","text-button",()=>{loginNotice.hidden=true;}));
  loginNotice.hidden = false;
}

async function openLogin(target, feedback) {
  if (sending || workbench?.activeRun?.status === "running") return;
  closeLoginMenu();
  loginNotice.hidden = true;
  if (feedback) feedback.dataset.ignoreRun = workbench?.activeRun?.id || "";
  const report = message => {
    if (feedback?.isConnected && feedback.dataset.platform === (target.dy ? "douyin" : "wechat")) {
      feedback.textContent = message;
    } else showLoginNotice(message);
  };
  sending = true;
  renderWorkbenchBanner();
  if (feedback) feedback.textContent = "正在打开发布页…";
  try {
    if (target.dy) {
      const run = await postWorkbench("/api/douyin/login",{accountKey:target.key});
      report(target.label + " · 请在 Chrome 中核对账号，未登录时请扫码。");
      loginNotice.dataset.runId = run.id;
      await fetchWorkbenchStatus();
    } else {
      await postWorkbench("/api/workbench/login",{});
      report("请在 Chrome 中登录视频号助手" + (target.name ? "，核对账号「" + target.name + "」" : "") +
        "。使用自动发布前，请先关闭此窗口。");
    }
  } catch (err) {
    report(friendlyError(err));
  } finally {
    sending = false;
    renderWorkbenchBanner();
  }
}

async function switchWechat(account, feedback) {
  if (sending || workbench?.activeRun?.status==="running") return;
  closeLoginMenu();
  loginNotice.hidden=true;
  sending=true;
  renderWorkbenchBanner();
  if (feedback) feedback.textContent="正在切换到「"+account+"」…";
  let error;
  try {
    await postWorkbench("/api/workbench/switch-account",{account});
    if (!await fetchWorkbenchStatus()) error="请刷新工作台核对换号结果";
  } catch (err) {
    error=friendlyError(err);
  } finally {
    sending=false;
    renderWorkbenchBanner();
    if (error && feedback?.isConnected) feedback.textContent=error;
    else if (error) showLoginNotice(error);
  }
}

const groupDialog=byId("groups-dialog");
byId("groups-close").onclick=()=>groupDialog.close();
byId("groups-open").onclick=()=>{
  const list=byId("groups-list");
  list.replaceChildren();
  byId("groups-error").textContent="";
  for (const tier of tiers) {
    const current=workbench.accountGroups.find(g=>g.tier===tier);
    const row=node("section");
    row.dataset.tier=tier;
    const dy=node("select"), wx=node("select");
    dy.append(new Option("未设置",""),...workbench.douyin.accounts.map(a=>new Option(a.label,a.key)));
    wx.append(new Option("未设置",""),...workbench.accounts.map(name=>new Option(name,name)));
    if (current) {
      dy.value=current.douyin;
      wx.value=current.wechat;
      if (!current.available) byId("groups-error").textContent="有账号已失效，请重新配对或清空该组。";
    }
    row.append(node("strong","",tier),field("抖音",dy),field("视频号",wx));
    list.append(row);
  }
  groupDialog.showModal();
};
byId("groups-form").onsubmit=async event=>{
  event.preventDefault();
  const groups=[...byId("groups-list").children].map(row=>{
    const [dy,wx]=row.querySelectorAll("select");
    return {tier:row.dataset.tier,douyin:dy.value,wechat:wx.value};
  }).filter(g=>g.douyin || g.wechat);
  const save=byId("groups-save");
  save.disabled=true;
  try {
    if (groups.some(g=>!g.douyin || !g.wechat)) throw new Error("每组请同时选择抖音号和视频号，或同时清空。");
    const result=await postWorkbench("/api/workbench/account-groups",{groups});
    workbench.accountGroups=result.groups;
    syncTierFilter();
    groupDialog.close();
    renderQueue();
    showLoginNotice("分组已保存，已有作品的账号和排期未改变。");
  } catch (error) {byId("groups-error").textContent=error.message;}
  finally {save.disabled=false;}
};

const wxEdit=byId("wx-edit"), wxName=byId("wx-edit-name"), wxRole=byId("wx-edit-role");
const wxDelete=byId("wx-edit-delete"), wxSave=byId("wx-edit-save");
function editWechat(record={}) {
  closeLoginMenu();
  if (batchRunning || sending || workbench?.activeRun?.status==="running") return showLoginNotice("请等当前任务结束后再编辑账号");
  wxEdit.dataset.original=record.name || "";
  wxDelete.hidden=!record.name;
  byId("wx-edit-title").textContent=record.name?"编辑视频号":"添加视频号";
  wxName.value=record.name || "";
  wxRole.value=record.role || "";
  byId("wx-edit-message").textContent="";
  wxEdit.showModal();
  wxName.select();
}
byId("wx-edit-close").onclick=()=>wxEdit.close();
byId("wx-edit-form").onsubmit=event=>{event.preventDefault();saveWechat(false);};
wxDelete.onclick=()=>saveWechat(true);
async function saveWechat(remove) {
  if (wxSave.disabled || batchRunning) return;
  const original=wxEdit.dataset.original;
  if (remove && (!original || !window.confirm("从工作台删除视频号「"+original+"」？\n该账号将停止参与发布和自动排期。保留素材、发布记录和平台账号，已提交的定时发布不受影响。"))) return;
  wxSave.disabled=wxDelete.disabled=true;
  try {
    const payload=remove ? {action:"delete",original} : {original,name:wxName.value.trim(),role:wxRole.value};
    const {name}=await postWorkbench("/api/workbench/wechat-account",payload);
    wxEdit.close();
    const loaded=await fetchWorkbenchStatus();
    await refresh();
    if (activeView==="analytics") await loadDashboard();
    renderQueue();
    const result="视频号「"+name+"」"+(remove?"已从工作台删除":"已保存");
    showLoginNotice(loaded ? result : result+"，请刷新账号列表");
  } catch (err) {
    byId("wx-edit-message").textContent=err.message || "操作失败，请刷新重试";
  } finally { wxSave.disabled=wxDelete.disabled=false; }
}

function renderLoginMenu() {
  const items = [];
  if (workbench?.installed) {
    const button = control("视频号助手","",()=>openLogin({dy:false}));
    button.prepend(icon("camera"));
    items.push(button);
    if (Array.isArray(workbench.wechatAccounts)) {
      items.push(node("small","","切换视频号"));
      for (const record of workbench.wechatAccounts) {
        const row=node("div","wx-menu-row");
        const select=control(record.name,"",()=>switchWechat(record.name));
        select.title=record.name;
        const edit=control("编辑","",()=>editWechat(record));
        edit.setAttribute("aria-label","编辑视频号 "+record.name);
        row.append(select,edit);
        items.push(row);
      }
      items.push(control("＋ 添加视频号","wx-menu-add",()=>editWechat()));
    } else if (workbench.accounts?.length) {
      const picker=node("details");
      picker.append(node("summary","","切换视频号"));
      for (const name of workbench.accounts) {
        picker.append(control(name,"",()=>switchWechat(name)));
      }
      items.push(picker);
    }
  }
  if (workbench?.douyin?.ready) {
    for (const account of workbench.douyin.accounts || []) {
      const button = control(account.label,"",()=>openLogin({...account,dy:true}));
      button.prepend(icon("music"));
      items.push(button);
    }
  }
  loginMenu.replaceChildren(...(items.length ? items : [node("small","",workbench ? "暂无可用账号" : "正在读取账号…")]));
}

loginButton.onclick = async () => {
  if (!loginMenu.hidden) return closeLoginMenu();
  loginMenu.hidden = false;
  loginNotice.hidden = true;
  loginButton.setAttribute("aria-expanded","true");
  renderLoginMenu();
  if (!workbench) {
    if (await fetchWorkbenchStatus()) renderLoginMenu();
    else loginMenu.replaceChildren(node("small","","账号读取失败，请刷新重试"));
  }
};
document.addEventListener("click",event=>{
  if (!event.target.closest(".login-picker")) closeLoginMenu();
});
document.addEventListener("keydown",event=>{
  if (event.key === "Escape" && !loginMenu.hidden) {
    closeLoginMenu();
    loginButton.focus();
  }
});
loginButton.parentElement.addEventListener("focusout", event=>{
  if (event.relatedTarget && !loginButton.parentElement.contains(event.relatedTarget)) closeLoginMenu();
});

function buildVideoSelectField(entry) {
  if (!entry.videos || entry.videos.length <= 1) return null;
  const field = node("label", "publish-field full");
  field.append(node("span", "", "选择成片版本（默认最新）"));
  const select = node("select");
  for (const v of entry.videos) {
    const opt = node("option");
    opt.value = v.name;
    opt.textContent = `${v.name} (${(v.size / 1048576).toFixed(1)} MB)`;
    select.append(opt);
  }
  field.append(select);
  return { field, select };
}

function field(title,input) {
  const label = node("label","field");
  label.append(node("span","",title),input);
  return label;
}

function buildPublishSection(entry, section = node("section","publish-panel")) {
  if (entry.state==="已经发布") {
    section.append(node("p","warning","作品已归档。如需继续发布，请先在管理中移回待发布或发布中，并核对账号记录。"));
    return section;
  }
  if (!entry.directory || !entry.ready) {
    section.append(node("p","warning",entry.directory ? "请先补齐 " + entry.missing.join("、") : "请将素材放入独立的作品文件夹"));
    return section;
  }
  if (!workbench) {
    const waiting = node("div");
    waiting.id = "account-loading";
    waiting.append(node("p","muted","正在读取账号…"));
    section.append(waiting);
    fetchWorkbenchStatus().then(ok=>{
      if (!ok && waiting.isConnected) {
        waiting.replaceChildren(control("重新读取账号","button",()=>showDetails(entry,"publish")));
      }
    });
    return section;
  }
  const targets = [];
  const recorded = Object.fromEntries(entry.accounts.map(a=>[a.name,a.status]));
  if (workbench.douyin?.ready) {
    for (const a of workbench.douyin.accounts || []) {
      targets.push({...a,dy:true,record:recorded[a.label]});
    }
  }
  if (workbench.installed && !workbench.removedWechat?.includes(entry.suggestedWechat)) {
    const names = new Set(entry.suggestedWechat ? [entry.suggestedWechat] : workbench.accounts || []);
    if (!entry.suggestedWechat) names.add("");
    for (const name of names) {
      targets.push({label:name ? "视频号 · " + name : "其他视频号…",name,record:recorded["微信视频号"]});
    }
  }
  const allowed = targets.filter(t=>!t.record?.includes("不发布") &&
    (!selectedDouyin() || (t.dy && t.label===selectedDouyin())));
  const platformOf = target => target.dy ? "douyin" : "wechat";
  const keys = ["wechat","douyin"].filter(key => allowed.some(t=>platformOf(t)===key));
  if (!allowed.length || (activePlatform !== "all" && !keys.includes(activePlatform))) {
    section.append(node("p","warning","没有可用的发布账号，请检查账号设置和作品发布范围。"));
    return section;
  }
  const preferred = allowed.find(t=>accountState(t.record || "未登记") === "待发布") || allowed[0];
  const initial = activePlatform === "all" ? platformOf(preferred) : activePlatform;
  const platforms = node("div","platforms");
  platforms.setAttribute("role","group");
  platforms.setAttribute("aria-label","发布平台");
  let available;
  const account = node("select");
  const custom = node("input");
  custom.placeholder = "输入视频号昵称";
  const customField = field("视频号",custom);
  const login = control("登录发布页","text-button",()=>{
    const target = available[account.selectedIndex];
    if (target) openLogin({...target,name:target.name || custom.value.trim()},feedback);
  });
  login.dataset.task = "login";
  const changeWechat = control("切换账号","text-button",()=>{
    const target=available[account.selectedIndex];
    if (target && !target.dy && target.name) switchWechat(target.name,feedback);
  });
  changeWechat.dataset.task="switch";
  const accountField = field("发布账号",account);
  const video = buildVideoSelectField(entry);
  const mode = node("select");
  mode.append(new Option("立即发布","publish"),new Option("定时发布","schedule"));
  const time = node("input");
  time.type = "datetime-local";
  const timeField = field("发布时间（北京时间）",time);
  const ai = node("input");
  ai.type = "checkbox";
  ai.checked = true;
  const declaration = node("label","declaration");
  declaration.append(ai,"声明内容由 AI 生成");
  const wxOrig = node("input");
  wxOrig.type = "checkbox";
  wxOrig.checked = true;
  const wxOriginal = node("label","wechat-original-check");
  wxOriginal.append(wxOrig,"声明视频号原创");
  const feedback = node("p","feedback");
  feedback.id = "publish-result";
  feedback.setAttribute("role","status");
  const submit = control("确认发布","button primary", async()=>{
    if (sending) return;
    const target = available[account.selectedIndex];
    const name = target.name || custom.value.trim();
    if (!target.dy && !name) {
      feedback.textContent = "请填写视频号昵称";
      custom.focus();
      return;
    }
    const schedule = mode.value === "schedule" ? time.value.replace("T"," ") : "";
    if (mode.value === "schedule" && (!schedule || !time.reportValidity())) {
      feedback.textContent = "请选择发布时间";
      time.focus();
      return;
    }
    const action = mode.value === "draft" ? "保存草稿" : schedule ? schedule + " 定时发布" : "立即发布";
    const accountName = target.dy ? target.label : "视频号 · " + name;
    const file = video?.select.value;
    if (!window.confirm(accountName + "  ·  " + action + "\n《" + entry.title + "》" + (file ? "\n"+file : ""))) return;
    const data = {entryId:entry.id, videoFile:file || "", schedule, dryRun:false};
    if (target.dy) {
      await startTask("/api/douyin/publish",{...data,accountKey:target.key,
        coverHashes:{"34":entry.cover34.sha256,"43":entry.cover43?.sha256},
        aiDeclaration:ai.checked, strictAiDeclaration:ai.checked});
    } else {
      await startTask("/api/workbench/publish",{...data,account:name,mode:mode.value==="draft"?"draft":"publish",declareOriginal:wxOrig.checked});
    }
  });
  submit.dataset.task = "publish";
  async function startTask(endpoint,payload) {
    sending = true;
    submit.disabled = login.disabled = changeWechat.disabled = true;
    feedback.textContent = "正在准备…";
    try {
      await postWorkbench(endpoint,payload);
      if (!await fetchWorkbenchStatus()) feedback.textContent = "请刷新查看进度，避免重复提交。";
    } catch (err) {
      feedback.textContent = friendlyError(err);
    } finally {
      sending = false;
      submit.disabled = login.disabled = changeWechat.disabled = workbench?.activeRun?.status==="running";
    }
  }
  function updateOptions() {
    const target = available[account.selectedIndex];
    feedback.dataset.platform = platformOf(target);
    feedback.dataset.wechat = target.name || "";
    changeWechat.hidden = target.dy || !target.name || !workbench.accounts?.includes(target.name);
    feedback.dataset.account = target.label;
    feedback.textContent = "";
    declaration.hidden = !target.dy;
    wxOriginal.hidden = target.dy;
    customField.hidden = target.dy || Boolean(target.name);
    if (target.dy && mode.options.length===3) mode.remove(2);
    if (mode.selectedIndex<0) mode.selectedIndex=0;
    if (!target.dy && mode.options.length===2) mode.append(new Option("存为草稿","draft"));
    timeField.hidden = mode.value !== "schedule";
    if (!timeField.hidden && !time.dataset.touched) {
      const slot=nextAutoSlot({...target,id:"wx/"+target.name,field:target.label},
        batchCalendar(snapshot.entries),Date.parse(snapshot.now));
      time.value=slot.replace(" ","T");
    }
    submit.textContent = mode.value === "draft" ? "保存草稿" : mode.value==="schedule" ? "定时发布" : "立即发布";
  }
  time.oninput = ()=>{ time.dataset.touched = "1"; };
  mode.onchange = account.onchange = updateOptions;
  function selectPlatform(key) {
    section.dataset.platform = key;
    if (section.isConnected && !section.hidden) updateDetailState(entry,key);
    available = allowed.filter(t=>platformOf(t)===key);
    account.replaceChildren(...available.map(target => {
      const [label] = summarizeStatus(target.record || "未登记");
      const extra = ["未提交","未登记"].includes(label) ? "" : "（" + label + "）";
      return new Option(target.label+extra,target.key || target.name);
    }));
    const next = available.findIndex(t=>accountState(t.record || "未登记")==="待发布");
    account.selectedIndex = Math.max(0,next);
    mode.value = "publish";
    time.value = custom.value = "";
    delete time.dataset.touched;
    updateOptions();
  }
  platformSwitch(platforms,keys,initial,selectPlatform);
  selectPlatform(initial);
  section.append(platforms);
  if (video) section.append(video.field);
  section.append(accountField, customField, field("发布方式",mode), timeField, declaration, wxOriginal);
  const actions = node("div","publish-actions");
  actions.append(login,changeWechat,submit);
  section.append(actions,feedback);
  return section;
}

function friendlyError(error) {
  const text = error?.message || "";
  if (/请先关闭视频号发布页|未找到本机 Google Chrome|视频号已从工作台删除|已拦截重复发布|已有提交记录待核验/.test(text)) return text;
  if (/已标记|已存在|限定发布|待补齐|定时格式|未找到指定|已有任务|封面与|图片损坏|需要 [34]:|实际尺寸|请至少上传|视频格式不支持|作品目录|发布文案仅支持|上传内容超出|请填写有效|标题必须|短标题必须|发布文案（简介正文）|请填写发布文案/.test(text)
      && !/[A-Za-z]:\\|\n/.test(text)) return text.slice(0,110);
  return "操作未完成，请刷新后核对作品和账号。";
}

function buildEntryTier(entry) {
  const box=node("section","entry-tier");
  const current=groupOf(entry);
  const locked=entry.state!=="待发布" || entry.accounts.some(a=>
    !/^(?:不发布|未登记|(?:.+ )?未提交)$/.test(a.status)) ||
    [entry.scope,entry.parsedCopy?.scope].some(s=>/视频号|抖音|禁止发布|暂不发布|暂停发布/.test(s));
  if (locked) {
    box.append(node("strong","",current?.tier || "原账号分配"),
      node("p","","已有发布范围或提交记录，保留原账号。"));
    return box;
  }
  const select=node("select");
  groupOptions(select,"保留原分配");
  if (current) select.value=current.tier;
  const feedback=node("p","feedback");
  const save=control("保存分配","button",async()=>{
    save.disabled=true;
    try {
      await postWorkbench("/api/entry/tier",{entryId:entry.id,accounts:entry.accounts,...selectedGroup(select)});
      await refresh();
      if (entry.id===activeDetailEntryId) showDetails(snapshot.entries.find(e=>e.id===entry.id));
      showLoginNotice("已分配到"+select.value+"，可在「查看安排」核对两端账号。");
    } catch (error) {feedback.textContent=error.message;save.disabled=false;}
  });
  select.onchange=()=>{save.hidden=!select.value || current?.tier===select.value;};
  select.onchange();
  box.append(field("账号级别",select),save,feedback);
  return box;
}

function buildRecords(entry) {
  const records = node("details","records");
  records.append(node("summary","","账号记录"));
  const inputs = [];
  for (const acct of entry.accounts) {
    const select = node("select");
    select.append(new Option(displayRecord(acct.status),""));
    for (const text of ["未提交","已发布","不发布"]) {
      if (text !== acct.status) select.append(new Option(text,text));
    }
    inputs.push({acct,select});
    records.append(field(acct.name,select));
  }
  const note = node("textarea");
  note.defaultValue = displayRecord(entry.note);
  note.rows = 2;
  const feedback = node("span","feedback");
  const save = control("保存修改","button",async()=>{
    const payload = {entryId:entry.id,title:entry.title};
    if (note.value !== note.defaultValue) payload.备注 = note.value;
    for (const {acct,select} of inputs) {
      if (!select.value) continue;
      const prefix = acct.name==="微信视频号" && entry.suggestedWechat && select.value!=="不发布" ? entry.suggestedWechat+" " : "";
      payload[acct.name] = prefix + select.value + (select.value==="已发布" ? " · " + nowBeijingHm() + "（北京时间）" : "");
    }
    if (Object.keys(payload).length===2) {feedback.textContent="没有修改";return;}
    save.disabled = true;
    try {
      await postWorkbench("/api/entry/status",payload);
      await refresh();
      const updated = snapshot.entries.find(e=>e.id===entry.id);
      if (updated && activeDetailEntryId===entry.id) {
        showDetails(updated);
        byId("details").querySelector(".records").open=true;
        byId("details").querySelector(".records .feedback").textContent = "已保存";
      }
    } catch (err) { feedback.textContent=friendlyError(err); }
    finally { save.disabled=false; }
  });
  records.append(field("备注",note),save,feedback);
  return records;
}

async function uploadCoverBlob(entry, slot, blob, statusEl, overwrite = false) {
  const params = new URLSearchParams({ entryId: entry.id, slot });
  if (overwrite) params.set("overwrite", "1");
  if (statusEl) statusEl.textContent = "正在校验比例…";
  const resp = await fetch("/api/entry/cover?" + params, {
    method: "POST",
    headers: { "Content-Type": blob.type || "image/png" },
    body: blob,
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data.error || "封面导入失败");
  if (statusEl) statusEl.textContent = "已更新 " + data.name;
  await refresh();
  const updated = snapshot.entries.find(e => e.id === entry.id);
  if (updated && activeDetailEntryId === entry.id && byId("details").open) showDetails(updated);
}

function coverSlot(entry, slot, label) {
  const item = entry["cover" + slot];
  const card = node("div", "cover-slot");
  const head = node("div", "cover-slot-head");
  head.append(node("strong", "", label));

  const picker = node("input");
  picker.type = "file";
  picker.accept = "image/jpeg,image/png";
  picker.hidden = true;

  if (item) {
    const meta = node("small", "", item.width + " × " + item.height);
    if (entry.directory) {
      const replaceBtn = control("替换", "mini-chip", () => picker.click());
      picker.onchange = async () => {
        const file = picker.files[0];
        if (!file) return;
        replaceBtn.disabled = true;
        try {
          await uploadCoverBlob(entry, slot, file, meta, true);
        } catch (err) {
          meta.textContent = friendlyError(err);
        } finally {
          picker.value = "";
          replaceBtn.disabled = false;
        }
      };
      head.append(replaceBtn);
    }
    const image = node("img");
    const sep = item.url.includes("?") ? "&" : "?";
    image.src = item.sha256 ? item.url + sep + "v=" + encodeURIComponent(item.sha256.slice(0, 8)) : item.url;
    image.alt = entry.title + " · " + label;
    card.append(head, image, meta, picker);
    return card;
  }
  card.append(head);
  const optional = slot === "43" && !entry.missing.includes(label);
  const hint = optional ? node("small", "muted", "选填")
    : node("small", "needs-cover", "待补齐 · JPG / PNG");
  card.append(hint);
  if (!entry.directory) return card;
  const button = control(slot === "34" ? "导入竖封面" : "导入横封面", "button", () => picker.click());
  picker.onchange = async () => {
    const file = picker.files[0];
    if (!file) return;
    button.disabled = true;
    try {
      await uploadCoverBlob(entry, slot, file, hint, false);
    } catch (error) {
      hint.textContent = friendlyError(error);
    } finally {
      picker.value = "";
      button.disabled = false;
    }
  };
  button.prepend(icon("upload"));
  card.append(button, picker);
  return card;
}

async function captureVideoFrameToCover(videoEl, entry, slot, statusEl) {
  const vw = videoEl.videoWidth, vh = videoEl.videoHeight;
  if (!vw || !vh) {
    statusEl.textContent = "请先播放或加载视频画面后再截帧";
    return;
  }
  const targetW = slot === "34" ? 1080 : 1440;
  const targetH = slot === "34" ? 1440 : 1080;
  const targetRatio = targetW / targetH;
  const srcRatio = vw / vh;
  let sx = 0, sy = 0, sw = vw, sh = vh;
  if (srcRatio > targetRatio) {
    sw = Math.round(vh * targetRatio);
    sx = Math.round((vw - sw) / 2);
  } else {
    sh = Math.round(vw / targetRatio);
    sy = Math.round((vh - sh) / 2);
  }
  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, targetW, targetH);
  const blob = await new Promise(res => canvas.toBlob(res, "image/png"));
  if (!blob) throw new Error("无法生成截帧图片");
  await uploadCoverBlob(entry, slot, blob, statusEl, true);
}

function buildCopySection(entry) {
  const parsed = entry.parsedCopy || {};
  const copy = node("div", "copy");

  function renderReadView() {
    copy.replaceChildren();
    const titleStr = parsed.title || entry.title || "";
    const bodyStr = parsed.body || "";
    const head = node("div", "copy-head");
    head.append(node("span", "", `标题 ${Array.from(titleStr).length} 字 · 正文 ${Array.from(bodyStr).length} 字 · ${(parsed.tags || []).length} 话题`));
    if (entry.directory) {
      head.append(control("编辑文案", "mini-chip", renderEditView));
    }
    copy.append(head);
    if (parsed.title && parsed.title !== entry.title) copy.append(node("strong", "", parsed.title));
    if (parsed.body) copy.append(node("p", "", parsed.body));
    if (parsed.tagsText) copy.append(node("p", "tags", parsed.tagsText));
    if (parsed.warnings?.length) copy.append(node("p", "warning", parsed.warnings.join(" · ")));
  }

  function renderEditView() {
    copy.replaceChildren();
    const form = node("div", "copy-editor");
    const tInput = node("input");
    tInput.type = "text";
    tInput.maxLength = 29;
    tInput.value = parsed.title || entry.title || "";
    const tCount = node("small", "char-counter");

    const sInput = node("input");
    sInput.type = "text";
    sInput.maxLength = 16;
    sInput.placeholder = "选填，8–16 字";
    sInput.value = parsed.shortTitle || "";

    const bInput = node("textarea");
    bInput.rows = 3;
    bInput.value = parsed.body || "";
    const bCount = node("small", "char-counter");

    const tagInput = node("input");
    tagInput.type = "text";
    tagInput.placeholder = "#车型 #3Q #汽车知识 #机械原理 #硬核科普";
    tagInput.value = parsed.tagsText || "";

    const cInput = node("input");
    cInput.type = "text";
    cInput.placeholder = "选填：评论区互动问题";
    cInput.value = parsed.comment || "";

    const updateCounts = () => {
      const tl = Array.from(tInput.value.trim()).length;
      tCount.textContent = `${tl} 字（推荐 8–16，上限 29）`;
      tCount.dataset.over = String(tl === 0 || tl > 29);
      const bl = Array.from(bInput.value.trim()).length;
      bCount.textContent = `${bl} 字（推荐 ≤55）`;
      bCount.dataset.over = String(bl === 0);
    };
    tInput.oninput = bInput.oninput = updateCounts;
    updateCounts();

    const makeRowField = (labelTxt, rightEl, inputEl) => {
      const lbl = node("label", "field");
      const row = node("span", "field-row");
      row.append(node("span", "", labelTxt), rightEl);
      lbl.append(row, inputEl);
      return lbl;
    };
    const chipWrap = node("span", "chip-group");
    for (const tag of ["#3Q", "#3Q智能"]) {
      chipWrap.append(control("+ " + tag, "mini-chip", () => {
        const cur = tagInput.value.trim();
        const toks = cur ? cur.split(/\s+/) : [];
        if (!toks.some(x => x.toLowerCase() === tag.toLowerCase())) {
          tagInput.value = cur ? cur + " " + tag : tag;
        }
        tagInput.focus();
      }));
    }

    const msg = node("span", "feedback");
    const actions = node("div", "copy-editor-actions");
    const cancelBtn = control("取消", "text-button", renderReadView);
    const saveBtn = control("保存文案", "button primary", async () => {
      saveBtn.disabled = true;
      msg.textContent = "正在保存…";
      try {
        await postWorkbench("/api/entry/copy", {
          entryId: entry.id,
          title: tInput.value.trim(),
          shortTitle: sInput.value.trim(),
          body: bInput.value.trim(),
          tags: tagInput.value.trim(),
          comment: cInput.value.trim(),
        });
        await refresh();
        renderQueue();
        const updated = snapshot.entries.find(e => e.id === entry.id);
        if (updated && activeDetailEntryId === entry.id) showDetails(updated);
      } catch (err) {
        msg.textContent = friendlyError(err);
        msg.dataset.error = "true";
      } finally {
        saveBtn.disabled = false;
      }
    });
    actions.append(msg, cancelBtn, saveBtn);
    form.append(
      makeRowField("发布标题", tCount, tInput),
      field("视频号短标题", sInput),
      makeRowField("简介正文", bCount, bInput),
      makeRowField("话题标签", chipWrap, tagInput),
      field("评论区问题", cInput),
      actions
    );
    copy.append(form);
    tInput.focus();
  }

  if (parsed.body || parsed.title || parsed.tagsText || parsed.warnings?.length || entry.directory) {
    renderReadView();
  }
  return copy;
}

function updateDetailState(entry,platform) {
  const local = stateLabel(entry.state);
  const state = boardState(entry,platform);
  if (entry.state==="已经发布") {
    byId("detail-state").textContent="已发布 · 已归档，实际进度见账号记录";
    return;
  }
  byId("detail-state").textContent = platform === "all" ? local :
    (selectedDouyin() || platformLabels[platform]) + " · " + (stateLabel(state) || "不发布") + (state !== entry.state ? "　作品分类 · " + local : "");
}

function showDetails(entry, tab = "media") {
  if (!entry) return;
  stopPreview();
  const dialog = byId("details");
  activeDetailEntryId = entry.id;
  byId("detail-title").textContent = entry.title;
  const media = node("div","detail-media");
  const switcher = node("div","state-switcher");
  for (const st of states) {
    const button = control(stateLabel(st),"",async()=>{
      if (st === entry.state) return;
      if (!await fetchWorkbenchStatus()) {
        alert("无法确认任务状态，请刷新后再移动作品。");
        return;
      }
      if (workbench?.activeRun?.status==="running" && workbench.activeRun.entryId===entry.id) {
        alert("这条作品正在发布，请结束后再移动。");
        return;
      }
      const notice=st==="已经发布" ? "所有适用平台都会归档，保留真实账号记录和已有排期。" : "仅调整本地分类，保留各账号原始记录。";
      if (!window.confirm("将《"+entry.title+"》移入「"+stateLabel(st)+"」？"+notice)) return;
      try {
        const res = await postWorkbench("/api/entry/move",{entryId:entry.id,targetState:st});
        await refresh();
        if (activeDetailEntryId===entry.id) showDetails(snapshot.entries.find(e=>e.id===res.entryId));
      } catch (err) { alert(friendlyError(err)); }
    });
    button.setAttribute("aria-pressed", String(st===entry.state));
    switcher.append(button);
  }
  if (entry.directory) media.append(switcher);
  if (entry.directory && availableGroups().length) media.append(buildEntryTier(entry));
  const covers = node("div", "cover-pair");
  covers.append(coverSlot(entry,"34","3:4 竖封面"), coverSlot(entry,"43","4:3 横封面"));
  media.append(covers);
  for (const issue of entry.coverProblems || []) media.append(node("p","cover-warning",issue));
  const frame = node("div");
  const fileList = node("div","file-list");
  for (const file of entry.videos) {
    const play = control("", "play-file", () => {
      const video = node("video");
      video.controls = video.playsInline = true;
      video.src = file.url;
      const capStatus = node("small", "muted", "");
      const capBar = node("div", "frame-capture-bar");
      if (entry.directory) {
        for (const [slot, text] of [["34", "截取当前帧 → 3:4 竖封"], ["43", "截取当前帧 → 4:3 横封"]]) {
          capBar.append(control(text, "mini-chip", async () => {
            try { await captureVideoFrameToCover(video, entry, slot, capStatus); }
            catch (err) { capStatus.textContent = friendlyError(err); }
          }));
        }
        capBar.append(capStatus);
      }
      frame.replaceChildren(video, ...(entry.directory ? [capBar] : []));
      video.play().catch(() => {});
    });
    play.append(icon("library"), node("span","",file.name), node("small","",(file.size / 1048576).toFixed(1) + " MB"));
    fileList.append(play);
  }
  media.append(fileList,frame);
  const missingFiles = entry.missing.filter(s => !s.includes("封面"));
  if (missingFiles.length) media.append(node("p","cover-warning","待补齐 · " + missingFiles.join("、")));

  const copy = buildCopySection(entry);
  if (copy.children.length) media.append(copy);
  if (entry.directory) media.append(buildRecords(entry));
  const idxInView = visibleEntries.findIndex(e => e.id === entry.id);
  const prevBtn = byId("detail-prev"), nextBtn = byId("detail-next");
  if (prevBtn && nextBtn) {
    prevBtn.disabled = idxInView <= 0;
    nextBtn.disabled = idxInView < 0 || idxInView >= visibleEntries.length - 1;
    prevBtn.onclick = () => { if (idxInView > 0) showDetails(visibleEntries[idxInView - 1], nav.querySelector("[aria-pressed=true]")?.dataset.pane || "media"); };
    nextBtn.onclick = () => { if (idxInView >= 0 && idxInView < visibleEntries.length - 1) showDetails(visibleEntries[idxInView + 1], nav.querySelector("[aria-pressed=true]")?.dataset.pane || "media"); };
  }
  const publish = buildPublishSection(entry);
  const panes = {media,publish};
  const labels = {media:"管理",publish:"发布"};
  const nav = node("div", "drawer-tabs");
  const panels = node("div","drawer-panels");
  function select(key) {
    for (const button of nav.children) button.setAttribute("aria-pressed", String(button.dataset.pane === key));
    for (const [name, panel] of Object.entries(panes)) panel.hidden = name !== key;
    updateDetailState(entry, key === "publish" ? publish.dataset.platform || activePlatform : activePlatform);
    if (key !== "media") frame.querySelector("video")?.pause();
    dialog.scrollTop = 0;
  }
  for (const key of Object.keys(panes)) {
    const button = control(labels[key],"", () => select(key));
    button.dataset.pane = key;
    nav.append(button);
    panels.append(panes[key]);
  }
  byId("detail-body").replaceChildren(nav,panels);
  select(tab);
  if (!dialog.open) dialog.showModal();
  renderWorkbenchBanner();
  byId("close").focus({preventScroll:true});
}

async function refresh() {
  if (loading || archiveBusy) return;
  loading = true;
  byId("refresh").disabled = true;
  if (archiveMode) updateArchiveBar();
  const issues=byId("issues");
  try {
    const response = await fetch("/api/pool",{cache:"no-store"});
    if (!response.ok) throw new Error("读取失败");
    const data = await response.json();
    if (!data.requiredCovers || data.requiredCovers.includes("43") || !data.wechatSwitch) {
      const link=node("a","text-button","打开新版工作台");
      link.href=location.origin+"/#overview";
      issues.replaceChildren(link);
      issues.hidden=false;
      loginButton.hidden=true;
      byId("works").replaceChildren(node("div","empty","当前是旧版服务，请打开新版工作台。"));
      return;
    }
    loginButton.hidden=false;
    snapshot = data;
    renderAutoPlan();
    const next = JSON.stringify([snapshot.entries,snapshot.counts]);
    if (next !== version) {
      syncDouyinFilter();
      renderQueue();
      version=next;
    }
    const messages=[...(snapshot.archiveErrors || [])];
    if (snapshot.issues?.length) messages.unshift("部分作品信息读取不完整，请检查素材目录。");
    issues.hidden = !messages.length;
    issues.textContent = messages.join(" ");
  } catch {
    issues.textContent="暂时无法读取作品，请刷新重试。";
    issues.hidden=false;
  } finally {
    loading=false;
    byId("refresh").disabled=false;
    if (archiveMode) updateArchiveBar();
  }
}

// 单账号或混合批量，默认每个账号独立占用三个档期，也支持修改默认档期与每条具体时间。
const DEFAULT_BATCH_TIMES=["08:00","14:30","21:00"];
const BATCH_TIME_RE=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
const BATCH_STAMP_RE=/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/;
const BATCH_TIMES_KEY="workbench.batchTimes";
function loadBatchTimes() {
  try {
    const saved=JSON.parse(localStorage.getItem(BATCH_TIMES_KEY) || "null");
    if (Array.isArray(saved) && saved.length===3 && saved.every(t=>typeof t==="string" && BATCH_TIME_RE.test(t))) return saved;
  } catch {}
  return [...DEFAULT_BATCH_TIMES];
}
function saveBatchTimes(times) {
  try { localStorage.setItem(BATCH_TIMES_KEY, JSON.stringify(times)); } catch {}
}
let batchTimes=loadBatchTimes();
const activeBatchTimes=()=>[...new Set(batchTimes.filter(t=>BATCH_TIME_RE.test(t)))].sort();
const batchDay=86400000;
const batchClock = ms => new Date(ms+8*3600000).toISOString().slice(0,16).replace("T"," ");
const batchMillis = stamp => Date.parse(stamp.replace(" ","T")+"+08:00");
const batchName = e => e.name || e.id.split("/").slice(1).join("/");

function batchTargets(entry, platform=activePlatform, wb=workbench) {
  if (!canArchive(entry) || !entry.ready || !entry.cover34?.sha256 ||
      entry.videos?.length!==1 || !entry.parsedCopy?.body || entry.parsedCopy.warnings?.length) return [];
  const allowed = name => {
    const status=entry.accounts.find(a=>a.name===name)?.status || "";
    return /未提交/.test(status) && !/不发布|已提交|已排期|已发布|已发表|待核验|上传中|发布中|审核中/.test(status);
  };
  const targets=[];
  if (platform!=="wechat" && wb?.douyin?.ready) {
    for (const a of wb.douyin.accounts || []) {
      if (allowed(a.label) && !entry.parsedCopy.scope?.includes(a.label+" 不发布"))
        targets.push({id:"dy/"+a.key,key:a.key,label:a.label,field:a.label,dy:true});
    }
  }
  if (platform!=="douyin" && wb?.installed && allowed("微信视频号") && /\.mp4$/i.test(entry.videos[0].name)) {
    for (const name of wb.accounts || []) {
      if (!entry.suggestedWechat || name===entry.suggestedWechat)
        targets.push({id:"wx/"+name,name,label:"视频号 · "+name,field:"微信视频号",dy:false});
    }
  }
  return targets;
}

const batchFilter=byId("batch-filter");
function fillBatchFilter() {
  const options=new Map(snapshot.entries.filter(e=>!tierFilter.value || groupOf(e)?.tier===tierFilter.value)
    .flatMap(entry=>batchTargets(entry)).map(t=>[t.id,t]));
  byId("selection-note").textContent=activePlatform==="all" && availableGroups().length ?
    "已分级作品默认发两端，指定账号可单独发" : "默认每天 3 条自动排期，预览时可修改每条具体时间";
  batchFilter.replaceChildren(new Option("全部可用账号",""),...[...options.values()].map(t=>new Option(t.label,t.id)));
  if (activePlatform==="douyin" && dyFilter.value) {
    const target=workbench?.douyin?.accounts?.find(a=>a.label===dyFilter.value);
    if (target) {
      if (!options.has("dy/"+target.key)) batchFilter.append(new Option(target.label,"dy/"+target.key));
      batchFilter.value="dy/"+target.key;
    } else {
      batchFilter.append(new Option(dyFilter.value+"（不可用）","unavailable"));
      batchFilter.value="unavailable";
    }
  }
}
batchFilter.onchange=()=>{
  archiveIds.clear();
  setFilter(batchFilter.value ? "待发布" : "全部");
};

function batchCalendar(entries) {
  const dates=new Map(), taken=new Set(), accounts=new Map();
  function add(name,account,stamp) {
    const date=account+"|"+stamp.slice(0,10);
    if (!dates.has(date)) dates.set(date,new Set());
    dates.get(date).add(name);
    taken.add(account+"|"+stamp);
    if (!accounts.has(account)) accounts.set(account,[]);
    accounts.get(account).push(batchMillis(stamp));
  }
  for (const entry of entries) for (const a of entry.accounts) {
    if (!/已排期|已发布|已发表|已提交|发布中|待核验|审核中|上传中/.test(a.status) || a.status.includes("不发布")) continue;
    const stamp=a.status.match(/\d{4}-\d\d-\d\d \d\d:\d\d/)?.[0];
    if (!stamp) continue;
    const account=a.name==="微信视频号" ? "wx/"+(a.status.match(/^(.*?)\s+(?:已排期|已发布|已发表|已提交|发布中|待核验|审核中|上传中)/)?.[1] || entry.suggestedWechat || "") : a.name;
    add(batchName(entry),account,stamp);
  }
  function hasExact(target,stamp) {
    const account=target.dy ? target.field : target.id;
    const keys=target.dy ? [account] : [account,"wx/"];
    return keys.some(key=>taken.has(key+"|"+stamp));
  }
  function softWarnings(target,stamp) {
    const warns=[];
    const account=target.dy ? target.field : target.id;
    const keys=target.dy ? [account] : [account,"wx/"];
    const count=keys.reduce((n,key)=>n+(dates.get(key+"|"+stamp.slice(0,10))?.size || 0),0);
    if (count>=3) warns.push("该账号当日已达或超过 3 条");
    if (target.dy && (accounts.get(account)||[]).some(ms=>Math.abs(ms-batchMillis(stamp))<=6*3600000)) {
      warns.push("距同账号其他排期不足 6 小时");
    }
    return warns;
  }
  function available(target,stamp) {
    const account=target.dy ? target.field : target.id;
    const keys=target.dy ? [account] : [account,"wx/"];
    const count=keys.reduce((n,key)=>n+(dates.get(key+"|"+stamp.slice(0,10))?.size || 0),0);
    if (count>=3 || hasExact(target,stamp)) return false;
    return !target.dy || !(accounts.get(account)||[]).some(ms=>Math.abs(ms-batchMillis(stamp))<=6*3600000);
  }
  return {add,available,hasExact,softWarnings};
}

function nextAutoSlot(target,calendar,now,after="") {
  if (!Number.isFinite(now)) return "";
  const earliest=now+(target.dy?135:20)*60000;
  const last=now+14*batchDay;
  const slots=activeBatchTimes();
  for (let day=batchMillis(batchClock(earliest).slice(0,10)+" 00:00"); day<=last; day+=batchDay) {
    for (const hm of slots) {
      const stamp=batchClock(day).slice(0,10)+" "+hm;
      if (stamp>after && batchMillis(stamp)>=earliest && batchMillis(stamp)<=last && calendar.available(target,stamp)) return stamp;
    }
  }
  return "";
}

function validateCustomSchedule(target,stamp,now,calendar) {
  if (!stamp || !BATCH_STAMP_RE.test(stamp)) return {error:"请选择具体的日期和时间",warns:[]};
  const ms=batchMillis(stamp);
  if (!Number.isFinite(ms)) return {error:"时间格式无效",warns:[]};
  const minLead=target.dy ? 125 : 10;
  if (ms<now+minLead*60000) {
    return {error:target.dy ? "抖音定时需至少提前 2 小时 5 分钟" : "视频号定时需至少提前 10 分钟",warns:[]};
  }
  if (ms>now+14*batchDay) return {error:"定时时间需在未来 14 天内",warns:[]};
  if (calendar.hasExact(target,stamp)) return {error:"与同账号已有排期时间重复",warns:[]};
  return {error:"",warns:calendar.softWarnings(target,stamp)};
}

function planBatch(rows,pool,date) {
  const calendar=batchCalendar(pool.entries);
  const now=Date.parse(pool.now);
  const start=batchMillis(date+" 00:00");
  const slots=activeBatchTimes();
  const cursors=new Map();
  for (const row of rows) {
    row.error="";
    row.warn="";
    row.schedule="";
  }
  // 第一轮：先校验并锁定用户手动指定的具体时间，让其余自动排期自动避让
  for (const row of rows) {
    if (!row.custom || !row.target) continue;
    const stamp=(row.customSchedule || "").trim();
    const {error,warns}=validateCustomSchedule(row.target,stamp,now,calendar);
    row.schedule=stamp;
    row.error=error;
    if (!error) {
      row.warn=warns.join("，");
      calendar.add(batchName(row.entry),row.target.dy ? row.target.field : row.target.id,stamp);
    }
  }
  // 第二轮：对其余未自定义的作品按默认档期自动顺排
  for (const row of rows) {
    if (row.custom) continue;
    if (!row.target || !Number.isFinite(start)) continue;
    const threshold=Math.max(cursors.get(row.target.id)||now,now+(row.target.dy ? 135 : 20)*60000);
    for (let day=start;day<=now+14*batchDay && !row.schedule;day+=batchDay) {
      for (const time of slots) {
        const stamp=batchClock(day).slice(0,10)+" "+time;
        const ms=batchMillis(stamp);
        if (ms<threshold || ms>now+14*batchDay || !calendar.available(row.target,stamp)) continue;
        row.schedule=stamp;
        cursors.set(row.target.id,ms+1);
        calendar.add(batchName(row.entry),row.target.dy ? row.target.field : row.target.id,stamp);
        break;
      }
    }
  }
}

// 旧台账可能给所有账号都预填了“未提交”。没有明确分配时不能据此广播。
function assignedTargets(entry,wb) {
  const scopes=[...new Set([entry.scope,entry.parsedCopy?.scope].filter(Boolean))];
  const dyRecords=entry.accounts.filter(a=>a.name.startsWith("抖音"));
  const wxStatus=entry.accounts.find(a=>a.name==="微信视频号")?.status || "";
  const registered=wxStatus.match(/^(.+?)\s+未提交/)?.[1];
  const namesIn=(text,platform)=>{
    const pattern=platform==="抖音" ? /抖音\s*(?:[「『“"《]([^」』”"》]+)[」』”"》]|(@?[\w.\-\u4e00-\u9fff]+?)(?=$|[、，,。；;\s和与]))/g :
      /视频号\s*(?:[「『“"《]([^」』”"》]+)[」』”"》]|(@?[\w.\-\u4e00-\u9fff]+?)(?=$|[、，,。；;\s和与]))/g;
    return [...text.matchAll(pattern)].map(m=>(m[1]||m[2]).trim().replace(/^@/,""));
  };
  return batchTargets(entry,"all",wb).filter(t=>{
    const platform=t.dy?"抖音":"视频号";
    const name=t.dy?t.label.replace(/^抖音\s*@?/,""):t.name;
    let assigned=t.dy ? dyRecords.length>1 && dyRecords.every(a=>a.name===t.field || a.status.includes("不发布")) :
      Boolean(entry.suggestedWechat || registered);
    if (!t.dy && registered && registered!==name) return false;
    for (const scope of scopes) {
      const rules=scope.split(/[，,。；;\n]/).map(s=>s.trim());
      const deny=s=>/不发布|禁止发布|不发到/.test(s);
      const positive=rules.filter(s=>!deny(s)).join(" ");
      if (rules.some(s=>deny(s) && (s.includes(name) || s.replace(/\s/g,"").includes(platform+"不发布")))) return false;
      if (/仅限|仅发布至|仅发到|只发到|只发布/.test(positive) && !positive.includes(platform)) return false;
      const names=namesIn(positive,platform);
      if (!t.dy && new Set(names).size>1) return false;
      if (names.length && !names.includes(name)) return false;
      if (names.includes(name)) assigned=true;
    }
    return assigned;
  });
}

function makeAutoPlan(pool,wb,tier="") {
  const now=Date.parse(pool.now),calendar=batchCalendar(pool.entries);
  const rows=[],skipped=[],seen=new Set();
  for (const entry of [...pool.entries].sort(byUpload)) {
    if (tier && groupOf(entry,wb)?.tier!==tier) continue;
    if (!canArchive(entry)) continue;
    const pending=entry.accounts.filter(a=>/未提交/.test(a.status) && !a.status.includes("不发布"));
    if (!pending.length) continue;
    const scope=[entry.scope,entry.parsedCopy?.scope,entry.note].join(" ");
    const reason=/暂不发布|暂停发布|禁止发布/.test(scope) ? "暂停发布" :
      !entry.ready || !entry.cover34?.sha256 || entry.videos?.length!==1 ? "请核对素材" :
      !entry.parsedCopy?.body || entry.parsedCopy.warnings?.length ? "请核对文案" : "";
    if (reason) { skipped.push({entry,reason}); continue; }
    const assigned=assignedTargets(entry,wb);
    for (const dy of [true,false]) {
      if (!pending.some(a=>dy ? a.name.startsWith("抖音") : a.name==="微信视频号")) continue;
      const options=assigned.filter(t=>t.dy===dy);
      const label=dy?"抖音":"视频号";
      // 视频号只对应一列回执，不允许猜选运营者或覆盖另一账号的回执。
      if (!options.length || (!dy && options.length!==1)) {
        skipped.push({entry,label,reason:"未分配或账号不可用"});
        continue;
      }
      for (const target of options) {
        const key=JSON.stringify([batchName(entry),target.id]);
        if (seen.has(key)) continue;
        seen.add(key);
        const schedule=nextAutoSlot(target,calendar,now);
        if (!schedule) { skipped.push({entry,label:target.label,reason:"14 天内无空档"}); continue; }
        calendar.add(batchName(entry),target.dy?target.field:target.id,schedule);
        rows.push({entry,target,schedule,auto:true});
      }
    }
  }
  // 先按最近档期排序，再将同一账号的上传合并，减少切换次数。
  rows.sort((a,b)=>a.schedule.localeCompare(b.schedule));
  const groups=new Map();
  for (const row of rows) {
    if (!groups.has(row.target.id)) groups.set(row.target.id,[]);
    groups.get(row.target.id).push(row);
  }
  return {rows:[...groups.values()].flat(),skipped,groups};
}

const autoButton=byId("auto-start"),autoToggle=byId("auto-toggle");
// 等距光线只绘制一次，动效由 CSS 控制，避免刷新时替换标注目标。
const wave=byId("schedule-wave");
for (let i=0;i<38;i++) {
  const path=document.createElementNS(wave.namespaceURI,"path");
  const t=i/37;
  path.setAttribute("d","M0 "+(68+t*42)+" C160 "+(162-83*t)+" 202 "+(-93+192*t)+" 385 "+(56+t*24)+
    " S620 "+(-62+230*t)+" 800 "+(48+t*44));
  path.setAttribute("stroke","url(#spectrum)");
  path.setAttribute("stroke-opacity",i%12===0?".85":".35");
  wave.append(path);
}
let autoPlan=null,autoStarting=false;
function renderAutoPlan() {
  const panel=byId("auto-plan");
  panel.hidden=!snapshot || !workbench || archiveMode || batchRunning;
  if (panel.hidden) return;
  byId("groups-open").hidden=!Array.isArray(workbench.accountGroups);
  byId("groups-open").disabled=autoStarting || sending || workbench.activeRun?.status==="running";
  autoPlan=makeAutoPlan(snapshot,workbench,tierFilter.value);
  renderResume();
  const {rows,skipped,groups}=autoPlan;
  const blocked=snapshot.issues?.length || !Number.isFinite(Date.parse(snapshot.now));
  autoButton.disabled=!!(blocked || autoStarting || !rows.length || sending || workbench.activeRun?.status==="running");
  const count=new Set(rows.map(r=>r.entry.id)).size;
  const dy=rows.filter(r=>r.target.dy).length;
  const total=byId("auto-total"), name=(tierFilter.value || "全池")+"排期";
  const counts=" · "+count+" 部作品 · "+groups.size+" 个账号";
  if (total.textContent!==name+counts) total.replaceChildren(node("span","",name),counts);
  byId("slot-label").textContent=activeBatchTimes().join("  /  ");
  byId("auto-summary").hidden=!blocked && !skipped.length && byId("auto-details").hidden;
  byId("auto-summary").textContent=blocked ? "请刷新并检查台账后再发布" :
    "抖音 "+dy+" 条 · 视频号 "+(rows.length-dy)+" 条"+(skipped.length?" · 跳过 "+skipped.length+" 项":"");
  const action=(tierFilter.value || "全平台")+"排期发布"+(rows.length?" ("+rows.length+")":"");
  if (autoButton.textContent!==action) autoButton.replaceChildren(icon("launch"),action);
  if (byId("auto-details").hidden) return;
  const list=byId("auto-rows");
  list.replaceChildren();
  for (const item of [...rows,...skipped]) {
    const line=node("div","auto-row");
    line.dataset.skip=String(!item.target);
    const group=groupOf(item.entry);
    line.append(node("b","",(group?group.tier+" · ":"")+(item.target?.label||item.label||"跳过")),node("time","",item.schedule||item.reason),
      node("span","",item.entry.title));
    list.append(line);
  }
  if (!list.childElementCount) list.append(node("p","","当前没有待排期作品"));
}
autoToggle.onclick=()=>{
  const details=byId("auto-details");
  details.hidden=!details.hidden;
  autoToggle.setAttribute("aria-expanded",String(!details.hidden));
  autoToggle.textContent=details.hidden?"查看安排":"收起安排";
  renderAutoPlan();
};
function showAutoTimes() {
  byId("auto-times").replaceChildren(...batchTimes.map((hm,i)=>{
    const input=node("input");
    input.type="time";
    input.value=hm;
    input.setAttribute("aria-label","全平台时段 "+(i+1));
    input.onchange=()=>{
      if (!BATCH_TIME_RE.test(input.value) || batchTimes.some((t,k)=>i!==k && t===input.value)) {
        input.value=batchTimes[i];
        return;
      }
      batchTimes[i]=input.value;
      saveBatchTimes(batchTimes);
      renderAutoPlan();
    };
    return input;
  }));
}
showAutoTimes();

const batchDialog=byId("batch-dialog"), batchDate=byId("batch-date"), batchAccount=byId("batch-account");
const batchConfirm=byId("batch-confirm"), batchNotice=byId("batch-note");
function batchHint(text,error=false) {
  batchNotice.textContent=text;
  batchNotice.dataset.error=String(error);
}
function renderBatchSlotBar() {
  const bar=byId("batch-times");
  const title=node("span","","默认档期（每天 3 条 · 含周末）");
  const list=node("div","batch-slot-list");
  const inputs=batchTimes.map((val,idx)=>{
    const input=node("input","batch-slot-input");
    input.type="time";
    input.value=val;
    input.setAttribute("aria-label","默认档期 "+(idx+1));
    input.onchange=()=>{
      if (!BATCH_TIME_RE.test(input.value) || batchTimes.some((t,k)=>k!==idx && t===input.value)) {
        input.value=batchTimes[idx];
        return;
      }
      batchTimes[idx]=input.value;
      saveBatchTimes(batchTimes);
      showAutoTimes();
      renderAutoPlan();
      resetBtn.hidden=batchTimes.every((t,i)=>t===DEFAULT_BATCH_TIMES[i]);
      updateBatchPlan();
    };
    return input;
  });
  const resetBtn=control("恢复默认","mini-chip",()=>{
    batchTimes=[...DEFAULT_BATCH_TIMES];
    saveBatchTimes(batchTimes);
    showAutoTimes();
    renderAutoPlan();
    inputs.forEach((inp,i)=>{ inp.value=batchTimes[i]; });
    resetBtn.hidden=true;
    updateBatchPlan();
  });
  resetBtn.hidden=batchTimes.every((t,i)=>t===DEFAULT_BATCH_TIMES[i]);
  list.append(...inputs,resetBtn);
  bar.replaceChildren(title,list);
}
function updateBatchPlan() {
  planBatch(batchRows,snapshot,batchDate.value);
  for (const row of batchRows) {
    row.time.textContent=row.schedule ? row.schedule.slice(5) : row.target ? (row.custom ? "待设时间" : "暂无档期") : "待选账号";
    row.time.title=row.schedule;
    row.time.dataset.error=String(Boolean(row.error));
    if (row.timeInput) {
      row.timeInput.disabled=!row.target;
      const expected=row.schedule ? row.schedule.replace(" ","T") : "";
      if (!row.custom && row.timeInput.value!==expected) row.timeInput.value=expected;
    }
    if (row.resetBtn) row.resetBtn.hidden=!row.custom;
    if (row.msgEl) {
      const text=row.error || (row.warn ? "提示："+row.warn : "");
      row.msgEl.hidden=!text;
      row.msgEl.textContent=text;
      row.msgEl.dataset.error=String(Boolean(row.error));
    }
  }
  const missing=batchRows.filter(r=>!r.target).length;
  const hasError=batchRows.some(r=>Boolean(r.error));
  const noSlot=batchRows.some(r=>!r.schedule);
  const hasAuto=batchRows.some(r=>!r.custom);
  const hasWarn=batchRows.some(r=>Boolean(r.warn));
  const days=new Set(batchRows.filter(r=>r.schedule).map(r=>r.schedule.slice(0,10)));
  const invalid=hasAuto && (!batchDate.value || !batchDate.validity.valid);
  batchConfirm.disabled=invalid || missing>0 || noSlot || hasError || !batchRows.length || batchRunning;
  batchConfirm.textContent="确认定时发布（"+batchRows.length+" 条）";
  if (invalid) batchHint("请选择今后 14 天内的开始日期",true);
  else if (missing) batchHint("还有 "+missing+" 条待选账号。仅列出该作品允许且未提交的账号。");
  else if (hasError) batchHint("部分具体时间不符合平台要求或存在冲突，请调整标红项。",true);
  else if (noSlot) batchHint("未来 14 天可用档期不足，请提前开始日期、手动设置具体时间或减少作品。",true);
  else batchHint("共 "+days.size+" 天，确认后将逐条上传并在平台设定时间。"+(batchRows.some(r=>r.target.dy)?"抖音将勾选 AI 声明。":"")+(batchRows.some(r=>!r.target.dy)?"视频号将勾选原创声明。":"")+(hasWarn?"含自定义间隔/数量提示，将按所设具体时间排期。":"")+"完成前请保持工作台打开。");
}

function openBatchPlan() {
  if (!batchMode || !archiveIds.size || batchRunning) return;
  const entries=new Map(visibleEntries.map(e=>[e.id,e]));
  const selected=Array.from(archiveIds,id=>entries.get(id)).filter(Boolean).sort(byUpload);
  batchRows=selected.flatMap(entry=>{
    const group=activePlatform==="all" && !batchFilter.value && groupOf(entry);
    if (group) {
      const choices=assignedTargets(entry,workbench);
      if (/暂不发布|暂停发布|禁止发布/.test([entry.scope,entry.parsedCopy?.scope,entry.note].join(" "))) return [];
      return choices.map(target=>({entry,choices:[target],target,tier:group.tier,custom:false}));
    }
    const choices=batchTargets(entry);
    return {entry,choices,target:batchFilter.value ? choices.find(t=>t.id===batchFilter.value) : choices.length===1 ? choices[0] : null,
      custom:false,customSchedule:"",error:"",warn:""};
  });
  if (selected.some(e=>!batchRows.some(row=>row.entry===e))) {
    return archiveFeedback("部分作品已暂停或没有可用的分组账号，请核对后再选择。",true);
  }
  const paired=batchRows.some(r=>r.tier);
  if (paired && batchRows.every(r=>r.tier)) {
    const order=[...new Set(batchRows.map(row=>row.target.id))];
    batchRows.sort((a,b)=>order.indexOf(a.target.id)-order.indexOf(b.target.id));
  }
  const now=Date.parse(snapshot.now);
  if (!Number.isFinite(now)) return archiveFeedback("无法读取工作台时间，请刷新后再试",true);
  batchDate.min=batchDate.value=batchClock(now).slice(0,10);
  batchDate.max=batchClock(now+14*batchDay).slice(0,10);
  renderBatchSlotBar();
  const targets=new Map(batchRows.flatMap(r=>r.choices).map(t=>[t.id,t]));
  batchAccount.replaceChildren(new Option(paired?"按作品分组":"逐条选择",""),...[...targets.values()].map(t=>new Option(t.label,t.id)));
  batchAccount.value=batchFilter.value;
  const single=Boolean(batchFilter.value);
  batchAccount.disabled=single || paired;
  byId("batch-title").textContent="批量发布 · "+(paired?selected.length+" 部作品 · ":"")+batchRows.length+" 条";
  byId("batch-plan").replaceChildren(...batchRows.map((row,i)=>{
    const card=node("div","batch-item"), cover=node("img"), body=node("div");
    cover.alt="";
    cover.src=row.entry.cover34.url;
    const title=node("strong","",(i+1)+". "+row.entry.title);
    title.title=row.entry.title;
    const choice=node("div","batch-choice");
    const select=row.select=node("select");
    select.setAttribute("aria-label","目标账号 "+row.entry.title);
    select.append(new Option("选择账号",""),...row.choices.map(t=>new Option(t.label,t.id)));
    select.value=row.target?.id || "";
    select.onchange=()=>{
      row.target=row.choices.find(t=>t.id===select.value);
      batchAccount.value="";
      updateBatchPlan();
    };
    row.time=node("time");
    if (row.tier) choice.append(node("span","batch-file",row.tier+" · "+row.target.label),row.time);
    else if (single) choice.append(node("span","batch-file",row.entry.videos[0].name),row.time);
    else choice.append(select,row.time);
    const editRow=node("div","batch-time-edit");
    const timeLabel=node("span","batch-time-label","具体时间");
    const timeInput=row.timeInput=node("input","batch-time-input");
    timeInput.type="datetime-local";
    timeInput.setAttribute("aria-label","具体发布时间 "+row.entry.title);
    const onTimeEdit=()=>{
      row.custom=true;
      row.customSchedule=timeInput.value ? timeInput.value.replace("T"," ") : "";
      updateBatchPlan();
    };
    timeInput.oninput=onTimeEdit;
    timeInput.onchange=onTimeEdit;
    const resetBtn=row.resetBtn=control("恢复自动","mini-chip",()=>{
      row.custom=false;
      row.customSchedule="";
      updateBatchPlan();
    });
    resetBtn.hidden=true;
    editRow.append(timeLabel,timeInput,resetBtn);
    const msgEl=row.msgEl=node("p","batch-row-msg");
    msgEl.hidden=true;
    body.append(title,choice,editRow,msgEl);
    card.append(cover,body);
    return card;
  }));
  updateBatchPlan();
  batchDialog.showModal();
}
batchAccount.onchange=()=>{
  if (!batchAccount.value) return;
  for (const row of batchRows) {
    row.target=row.choices.find(t=>t.id===batchAccount.value);
    row.select.value=row.target?.id || "";
  }
  updateBatchPlan();
};
batchDate.onchange=updateBatchPlan;
byId("batch-close").onclick=()=>batchDialog.close();

// 每次只下发一个平台定时任务。工作台拿到该任务的回执并确认台账写回后，才下发下一条。
const batchSleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const batchResult=byId("batch-result");
const batchMarker="publishing-workbench-batch";
const checkpointKey=batchMarker+"-v2";
const resumeButton=control("继续上次批量","button",resumeBatch);
resumeButton.id="batch-resume";
resumeButton.hidden=true;
autoButton.after(resumeButton);

function readCheckpoint() {
  const raw=localStorage.getItem(checkpointKey);
  if (!raw) return null;
  const plan=JSON.parse(raw);
  if (!Array.isArray(plan.items) || !plan.items.length) throw new Error("断点记录不完整，请先核对发布记录");
  return plan;
}
function saveCheckpoint(plan) {
  if (plan.items.length) localStorage.setItem(checkpointKey,JSON.stringify(plan));
  else localStorage.removeItem(checkpointKey);
}
async function fingerprint(entry) {
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(batchSignature(entry)));
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,"0")).join("");
}
function renderResume() {
  try {
    const plan=readCheckpoint();
    resumeButton.hidden=!plan;
    if (!plan) return;
    resumeButton.textContent="继续上次批量（"+plan.items.length+"）";
    resumeButton.disabled=batchRunning || autoStarting || sending || workbench?.activeRun?.status==="running";
    resumeButton.title=plan.items.map(i=>i.label+" · "+i.title+" · "+i.schedule).join("\n");
  } catch {
    resumeButton.hidden=true;
    batchProgress("无法读取批量断点，请核对台账和浏览器存储",true);
  }
}
function safeFailure(run) {
  return run?.status==="failed" && !!run.logTail &&
    !/正在点击「发布」|已点击发布|点击发表|已提交|已发表作品|提交记录|待核验|同名作品|RESULT:.*"published":true/.test(run.logTail);
}
async function resumeBatch() {
  if (resumeButton.disabled || batchRunning || autoStarting) return;
  autoStarting=true;
  resumeButton.disabled=true;
  try {
    await navigator.locks.request("publishing-workbench-queue",{ifAvailable:true},async lock=>{
      if (!lock) throw new Error("另一个工作台页面正在批量发布。");
      const plan=readCheckpoint();
      if (!plan) return;
      const [pool,wb]=await Promise.all([batchRead("/api/pool"),batchRead("/api/workbench/status")]);
      if (pool.issues?.length || wb.activeRun?.status==="running") throw new Error("请先核对台账或等待当前任务结束");
      const rows=[];
      for (const item of plan.items) {
        const matches=pool.entries.filter(e=>batchName(e)===item.name);
        if (matches.length!==1) throw new Error("作品目录已变化，请核对「"+item.title+"」");
        const entry=matches[0];
        const status=entry.accounts.find(a=>a.name===item.field)?.status || "";
        if (entry.state==="已经发布" || /已排期|已发布|已发表|不发布/.test(status)) continue;
        const failed=item.runId && wb.activeRun?.id===item.runId && safeFailure(wb.activeRun);
        if ((item.inFlight && !failed) || /待核验|已提交|发布中|审核中|上传中/.test(status))
          throw new Error("「"+item.title+"」的提交结果待核验，请先在平台核对并更新管理记录。");
        const options=item.auto?assignedTargets(entry,wb):batchTargets(entry,"all",wb);
        const target=options.find(t=>t.id===item.targetId && t.field===item.field && t.label===item.label);
        if (!target || await fingerprint(entry)!==item.signature)
          throw new Error("「"+item.title+"」素材或账号已变化，请重新预览排期。");
        rows.push({entry,target,schedule:item.schedule,auto:item.auto,custom:item.custom,resumed:true});
      }
      if (!rows.length) {
        localStorage.removeItem(checkpointKey);
        batchProgress("上次批量已无待发布项，未重复提交。");
        await refresh();
        return;
      }
      await startBatch(rows,{skipOnError:plan.skipOnError,resuming:true});
    });
  } catch(err) {batchProgress(err.message,true);}
  finally {autoStarting=false;renderAutoPlan();}
}
window.addEventListener("storage",e=>{if(e.key===checkpointKey) renderResume();});
function batchProgress(message,error=false) {
  batchResult.hidden=false;
  batchResult.dataset.error=String(error);
  batchResult.replaceChildren(node("span","",message));
  if (batchRunning) {
    const pause=control(batchPause?"正在收尾":"停止后续","text-button",()=>{
      batchPause=true;
      pause.textContent="正在收尾";
      pause.disabled=true;
    });
    pause.disabled=batchPause;
    batchResult.append(pause);
  } else batchResult.append(control("关闭","text-button",()=>{batchResult.hidden=true;}));
}
function batchSignature(entry) {
  return JSON.stringify([batchName(entry),entry.modified,entry.title,entry.copy,entry.parsedCopy,entry.videos[0]?.name,
    entry.videos[0]?.size,entry.cover34?.sha256,entry.cover43?.sha256,entry.scope,entry.note]);
}
async function batchRead(path) {
  const response=await fetch(path,{cache:"no-store",signal:AbortSignal.timeout(12000)});
  if (!response.ok) throw new Error("读取工作台失败，已停止后续任务，请核对平台记录。");
  return response.json();
}
async function checkBatch(rows) {
  const [pool,wb]=await Promise.all([batchRead("/api/pool"),batchRead("/api/workbench/status")]);
  if (wb.activeRun?.status==="running") throw new Error("已有任务运行中，请结束后再排期。");
  if (pool.issues?.length) throw new Error("台账信息不完整，请刷新检查后再排期。");
  const calendar=batchCalendar(pool.entries);
  const now=Date.parse(pool.now);
  if (!Number.isFinite(now)) throw new Error("无法核对当前时间。");
  const lastAuto=new Map();
  for (const row of rows) {
    const {entry,target}=row;
    const live=pool.entries.find(e=>e.id===entry.id);
    if (!live || batchSignature(live)!==batchSignature(entry) ||
        !(row.auto?assignedTargets(live,wb):batchTargets(live,"all",wb)).some(t=>t.id===target.id && t.label===target.label)) {
      throw new Error("《"+entry.title+"》素材、账号或发布状态已变化，请重新选择。");
    }
    // 长队列可能跨过平台最短提前量。自动计划只顺延原账号，不改用户手填的时刻。
    const previous=lastAuto.get(target.id) || "";
    if ((row.auto || (row.resumed && !row.custom)) && (batchMillis(row.schedule)<now+(target.dy?125:10)*60000 ||
        row.schedule<=previous || !calendar.available(target,row.schedule))) {
      row.schedule=nextAutoSlot(target,calendar,now,previous);
      if (!row.schedule) throw new Error("未来 14 天内没有可用档期");
    }
    if (!row.custom) lastAuto.set(target.id,row.schedule);
    const schedule=row.schedule;
    const dt=batchMillis(schedule);
    const conflict=row.custom ? calendar.hasExact(target,schedule) : !calendar.available(target,schedule);
    if (!Number.isFinite(dt) || dt<now+(target.dy?125:10)*60000 || dt>now+14*batchDay || conflict) {
      throw new Error("《"+entry.title+"》原定时间已冲突或过近，请重新预览排期。");
    }
    calendar.add(batchName(entry),target.dy ? target.field : target.id,schedule);
  }
}
async function runScheduledItem({entry,target,schedule},keepWechatOpen,onAccepted) {
  const payload={entryId:entry.id,videoFile:entry.videos[0].name,schedule,dryRun:false};
  const endpoint=target.dy?"/api/douyin/publish":"/api/workbench/publish";
  if (target.dy) Object.assign(payload,{accountKey:target.key,aiDeclaration:true,strictAiDeclaration:true,
    coverHashes:{"34":entry.cover34.sha256,"43":entry.cover43?.sha256}});
  else Object.assign(payload,{account:target.name,mode:"publish",declareOriginal:true,keepWechatOpen});
  let accepted;
  try { accepted=await postWorkbench(endpoint,payload); }
  catch(err) { throw new Error(friendlyError(err)); }
  onAccepted(accepted.id);
  const deadline=Date.now()+45*60000;
  let completedAt=0;
  while (Date.now()<deadline) {
    const status=await batchRead("/api/workbench/status");
    const run=status.activeRun;
    if (!accepted.id || !run || run.id!==accepted.id || run.entryId!==entry.id || run.dryRun ||
        run.account!==(target.dy ? target.label : target.name) || run.schedule!==schedule ||
        run.action!==(target.dy?"douyin-publish":"publish")) throw new Error("未匹配到本次任务，请核对平台记录。");
    workbench=status;
    renderWorkbenchBanner();
    if (run.status==="completed") {
      if (run.ledgerSynced) {
        const pool=await batchRead("/api/pool");
        const matches=pool.entries.filter(e=>batchName(e)===batchName(entry));
        if (matches.length!==1) throw new Error("台账中未找到唯一的作品目录，请核对。");
        const saved=matches[0].accounts.find(a=>a.name===target.field);
        const scheduledOk=saved?.status.includes("已排期") && saved.status.includes(schedule);
        const alreadyOk=saved?.status.includes("已发布") && !saved.status.includes("待核验");
        if ((scheduledOk || alreadyOk) && (target.dy || saved.status.startsWith(target.name+" "))) return matches[0];
        throw new Error("平台回执与本地排期不一致，请先核对。");
      }
      completedAt ||= Date.now();
      if (Date.now()-completedAt>8000) throw new Error("未确认台账写回，请核对平台记录。");
    } else if (run.status!=="running") {
      throw Object.assign(new Error(taskMessage(run)),{run});
    }
    await batchSleep(run.status==="running"?1800:500);
  }
  throw new Error("等待发布结果超时，请先核对平台记录。");
}
async function startBatch(rows, { skipOnError = false, resuming = false } = {}) {
  if (!resuming && readCheckpoint() && !confirm("有未完成的批量任务。新建排期会替换上次断点，已提交的作品不会撤回。继续新建？")) return;
  const items=await Promise.all(rows.map(async r=>({
    name:batchName(r.entry),title:r.entry.title,signature:await fingerprint(r.entry),
    targetId:r.target.id,label:r.target.label,field:r.target.field,schedule:r.schedule,auto:!!r.auto,custom:!!r.custom
  })));
  const plan={items:[...items],skipOnError};
  let done=0, problem="";
  const failedItems=[];
  batchDialog.close();
  toggleArchive(false);
  batchRunning=true;
  batchPause=false;
  byId("works").inert=true;
  renderQueue();
  renderWorkbenchBanner();
  try {
    for (let idx=0; idx<rows.length; idx++) {
      if (batchPause) break;
      const row=rows[idx];
      batchProgress("正在核对第 "+(idx+1)+" / "+rows.length+" 条的账号和时间…");
      try {
        await checkBatch(rows.slice(idx));
        if (batchPause) break;
        const label=row.target.label+" · "+row.entry.title+" · "+row.schedule;
        batchProgress((idx+1)+" / "+rows.length+"　"+label+"，请保持工作台打开");
        for (let j=idx;j<rows.length;j++) items[j].schedule=rows[j].schedule;
        const item=items[idx];
        item.inFlight=true;
        saveCheckpoint(plan);
        // 同批可能穿插抖音作品，最后一条视频号任务才收起窗口。
        const saved=await runScheduledItem(row,rows.slice(idx+1).some(next=>!next.target.dy),id=>{
          item.runId=id;
          saveCheckpoint(plan);
        });
        plan.items=plan.items.filter(i=>i!==item);
        saveCheckpoint(plan);
        done++;
        // 仅接受本次已确认回执导致的目录迁移，后续平台仍须按最初素材和目标重新校验。
        for (const next of rows.slice(idx+1)) {
          if (next.entry.id!==row.entry.id || saved.id===row.entry.id) continue;
          if (row.entry.state!=="待发布" || saved.state!=="发布中" || saved.id!=="发布中/"+batchName(row.entry) ||
              batchSignature(saved)!==batchSignature(row.entry)) throw new Error("作品目录或素材发生意外变化，请核对后继续。");
          next.entry={...next.entry,id:saved.id,state:saved.state};
        }
      } catch (rowErr) {
        if (items[idx].inFlight && safeFailure(rowErr.run)) {
          items[idx].inFlight=false;
          saveCheckpoint(plan);
        }
        const msg=(row.entry.title || "")+" · "+(rowErr.name==="Error"?rowErr.message:"连接中断，请核对平台记录后再操作。");
        if (!skipOnError || !rowErr.run || items[idx].inFlight || /验证|登录|已有任务运行中|查重|同名|重复作品/.test(msg)) {
          problem=msg;
          break;
        }
        failedItems.push({row,msg});
      }
    }
  } finally {
    batchRunning=false;
    byId("works").inert=false;
    if (failedItems.length && !problem) {
      problem=`跳过失败 ${failedItems.length} 条（${failedItems[0].msg}）`;
    }
    const left=rows.length-done;
    batchProgress("已确认排期 "+done+" / "+rows.length+" 条"+(left?"，"+(skipOnError && failedItems.length?"部分条目未完成。":"后续已停止。")+problem:"。平台将在指定时间发布。"),!!problem);
    await refresh();
    renderQueue();
    await fetchWorkbenchStatus();
    if (!batchMode) batchRows=[];
  }
}
autoButton.onclick=async()=>{
  if (autoButton.disabled || autoStarting || batchRunning || !autoPlan?.rows.length) return;
  autoStarting=true;
  autoButton.disabled=true;
  const rows=autoPlan.rows.map(r=>({...r}));
  try {
    await navigator.locks.request("publishing-workbench-queue",{ifAvailable:true},async lock=>{
      if (!lock) return batchProgress("另一个工作台页面正在批量发布。",true);
      await startBatch(rows);
    });
  } catch {
    batchProgress("无法锁定发布队列，请核对任务状态后重试。",true);
  } finally {
    autoStarting=false;
    renderAutoPlan();
  }
};
batchConfirm.onclick=async()=>{
  if (batchConfirm.disabled || batchRunning || !batchRows.length) return;
  const rows=[...batchRows];
  const skipOnError=Boolean(byId("batch-skip-error")?.checked);
  batchConfirm.disabled=true;
  try {
    await navigator.locks.request("publishing-workbench-queue",{ifAvailable:true},async lock=>{
      if (!lock) return batchHint("另一个工作台页面正在批量发布。",true);
      await startBatch(rows,{skipOnError});
    });
  } catch {
    batchHint("浏览器无法锁定发布队列，请在本地 Chrome 中重试。",true);
  } finally {
    if (batchDialog.open) batchConfirm.disabled=false;
  }
};
window.addEventListener("beforeunload",event=>{
  if (batchRunning) {event.preventDefault();event.returnValue=true;}
});
if (sessionStorage.getItem(batchMarker)) {
  batchProgress("上次批量任务中断，请先核对 "+sessionStorage.getItem(batchMarker)+"。未自动重试。",true);
  sessionStorage.removeItem(batchMarker);
}

// 上传素材抽屉
const uploadDialog = byId("upload-dialog");
const uploadForm = byId("upload-form");
let uploadBusy = false;
const uploadState = { video: null, cover34: null, cover43: null, copyFile: null, urls: {} };

function setUploadFeedback(text, kind = "") {
  const el = byId("up-feedback");
  el.textContent = text;
  el.dataset.error = String(kind === "error");
  el.dataset.ok = String(kind === "ok");
}

function revokePreview(key) {
  if (uploadState.urls[key]) {
    URL.revokeObjectURL(uploadState.urls[key]);
    delete uploadState.urls[key];
  }
}

function updateUploadCounters() {
  const titleLen = Array.from(byId("up-title-input").value.trim()).length;
  const titleEl = byId("up-title-count");
  if (titleEl) {
    titleEl.textContent = titleLen + " / 8–16";
    titleEl.dataset.over = String(titleLen > 0 && (titleLen < 8 || titleLen > 16));
  }
  const shortLen = Array.from(byId("up-short-title").value.trim()).length;
  const shortEl = byId("up-short-count");
  if (shortEl) {
    shortEl.textContent = shortLen + " / 8–16";
    shortEl.dataset.over = String(shortLen > 0 && (shortLen < 8 || shortLen > 16));
  }
  const bodyLen = Array.from(byId("up-body").value.trim()).length;
  const bodyEl = byId("up-body-count");
  if (bodyEl) {
    bodyEl.textContent = bodyLen + " / 55";
    bodyEl.dataset.over = String(bodyLen > 55);
  }
}

function setVideoFile(file) {
  uploadState.video = file || null;
  const zone = byId("up-video-zone");
  zone.classList.toggle("has-file", Boolean(file));
  if (file) {
    byId("up-video-label").textContent = file.name;
    byId("up-video-meta").textContent = (file.size / 1048576).toFixed(1) + " MB · 点击或拖拽可替换";
    const titleInput = byId("up-title-input");
    if (!titleInput.value.trim()) {
      titleInput.value = Array.from(file.name.replace(/\.[^.]+$/, "").replace(/_/g, " ")).slice(0, 16).join("");
      updateUploadCounters();
    }
  } else {
    byId("up-video-label").textContent = "点击选择或拖拽视频成片到此处";
    byId("up-video-meta").textContent = "将自动归入「待发布」独立作品文件夹";
  }
}

function setCoverFile(slot, file) {
  const key = "cover" + slot;
  uploadState[key] = file || null;
  revokePreview(key);
  const zone = byId("up-c" + slot + "-zone");
  const img = byId("up-c" + slot + "-preview");
  const empty = byId("up-c" + slot + "-empty");
  zone.classList.toggle("has-file", Boolean(file));
  if (file) {
    const url = URL.createObjectURL(file);
    uploadState.urls[key] = url;
    img.src = url;
    img.hidden = false;
    empty.hidden = true;
  } else {
    img.removeAttribute("src");
    img.hidden = true;
    empty.hidden = false;
  }
}

function bindDropzone(zone, input, onFile) {
  input.onchange = () => {
    if (input.files?.[0]) onFile(input.files[0]);
  };
  for (const ev of ["dragenter", "dragover"]) {
    zone.addEventListener(ev, event => {
      event.preventDefault();
      zone.classList.add("dragover");
    });
  }
  for (const ev of ["dragleave", "drop"]) {
    zone.addEventListener(ev, event => {
      event.preventDefault();
      zone.classList.remove("dragover");
    });
  }
  zone.addEventListener("drop", event => {
    const file = event.dataTransfer?.files?.[0];
    if (file) onFile(file);
  });
}

const uploadGroup=byId("up-group");
function syncUploadGroup() {
  const locked=!!uploadGroup.value;
  byId("up-douyin-list").hidden=locked;
  byId("up-wechat").closest("label").hidden=locked;
  byId("up-skip-wechat").closest("label").hidden=locked;
}
uploadGroup.onchange=syncUploadGroup;
function populateUploadAccounts() {
  groupOptions(uploadGroup,"自定义账号 / 暂不分配");
  byId("up-group-field").hidden=uploadGroup.options.length<2;
  syncUploadGroup();
  const dyWrap = byId("up-douyin-list");
  const dyAccounts = workbench?.douyin?.accounts || [];
  if (dyAccounts.length) {
    dyWrap.replaceChildren(...dyAccounts.map(acct => {
      const label = node("label", "acct-toggle");
      const box = node("input");
      box.type = "checkbox";
      box.value = acct.key;
      box.checked = false;
      label.append(box, node("span", "", acct.label));
      return label;
    }));
  } else {
    dyWrap.replaceChildren();
  }
  const wxList = byId("up-wechat-datalist");
  wxList.replaceChildren(...(workbench?.accounts || []).map(name => {
    const opt = node("option");
    opt.value = name;
    return opt;
  }));
}

function resetUploadForm() {
  uploadForm.reset();
  setVideoFile(null);
  setCoverFile("34", null);
  setCoverFile("43", null);
  uploadState.copyFile = null;
  byId("up-copyfile-label").textContent = "导入文案文件 (.txt/.md)";
  byId("up-wechat").disabled = false;
  byId("up-progress").hidden = true;
  byId("up-progress-bar").style.width = "0%";
  setUploadFeedback("");
  updateUploadCounters();
  populateUploadAccounts();
}

byId("up-title-input").addEventListener("input", updateUploadCounters);
byId("up-short-title").addEventListener("input", updateUploadCounters);
byId("up-body").addEventListener("input", updateUploadCounters);
bindDropzone(byId("up-video-zone"), byId("up-video"), setVideoFile);
bindDropzone(byId("up-c34-zone"), byId("up-cover34"), file => setCoverFile("34", file));
bindDropzone(byId("up-c43-zone"), byId("up-cover43"), file => setCoverFile("43", file));

byId("up-copyfile").onchange = () => {
  const file = byId("up-copyfile").files?.[0] || null;
  uploadState.copyFile = file;
  byId("up-copyfile-label").textContent = file ? "已选：" + file.name : "导入文案文件 (.txt/.md)";
};

function appendBrandTag(tag) {
  const input = byId("up-tags");
  const cur = input.value.trim();
  const tokens = cur ? cur.split(/\s+/) : [];
  if (!tokens.some(t => t.toLowerCase() === tag.toLowerCase())) {
    input.value = cur ? cur + " " + tag : tag;
  }
  input.focus();
}
byId("up-add-3q-tag").onclick = () => appendBrandTag("#3Q");
byId("up-add-brand-tag").onclick = () => appendBrandTag("#3Q智能");

byId("up-skip-wechat").onchange = event => {
  byId("up-wechat").disabled = event.target.checked;
};

byId("up-reset").onclick = () => {
  if (!uploadBusy) resetUploadForm();
};

byId("upload-open").onclick = async () => {
  if (uploadBusy) return;
  if (!workbench) await fetchWorkbenchStatus();
  populateUploadAccounts();
  setUploadFeedback("");
  if (!uploadDialog.open) uploadDialog.showModal();
};

byId("upload-close").onclick = () => {
  if (!uploadBusy) uploadDialog.close();
};

uploadForm.onsubmit = async event => {
  event.preventDefault();
  if (uploadBusy) return;
  if (!uploadState.video) {
    setUploadFeedback("请先选择要上传的视频成片文件", "error");
    return;
  }
  if (!uploadState.copyFile) {
    const titleLen = Array.from(byId("up-title-input").value.trim()).length;
    if (titleLen < 8 || titleLen > 16) {
      setUploadFeedback(`发布标题必须控制在 8–16 个字符之间（含标点与字符，当前 ${titleLen} 字），请修改后再上传`, "error");
      byId("up-title-input").focus();
      return;
    }
    const shortLen = Array.from(byId("up-short-title").value.trim()).length;
    if (shortLen > 0 && (shortLen < 8 || shortLen > 16)) {
      setUploadFeedback(`视频号短标题必须控制在 8–16 个字符之间（含标点与字符，当前 ${shortLen} 字），请修改后再上传`, "error");
      byId("up-short-title").focus();
      return;
    }
    const bodyLen = Array.from(byId("up-body").value.trim()).length;
    if (bodyLen === 0) {
      setUploadFeedback("请填写发布文案（简介正文，55 个字符以内），修改后再上传", "error");
      byId("up-body").focus();
      return;
    }
    if (bodyLen > 55) {
      setUploadFeedback(`发布文案（简介正文）必须控制在 55 个字符以内（含标点与字符，当前 ${bodyLen} 字），请精简后再上传`, "error");
      byId("up-body").focus();
      return;
    }
  }
  const form = new FormData();
  form.append("video", uploadState.video, uploadState.video.name);
  if (uploadState.cover34) form.append("cover34", uploadState.cover34, uploadState.cover34.name);
  if (uploadState.cover43) form.append("cover43", uploadState.cover43, uploadState.cover43.name);
  if (uploadState.copyFile) form.append("copyFile", uploadState.copyFile, uploadState.copyFile.name);

  const fields = {
    title: byId("up-title-input").value.trim(),
    shortTitle: byId("up-short-title").value.trim(),
    folder: byId("up-folder").value.trim(),
    body: byId("up-body").value.trim(),
    tags: byId("up-tags").value.trim(),
    comment: byId("up-comment").value.trim(),
    ...(uploadGroup.value ? selectedGroup(uploadGroup) : {wechatAccount:byId("up-wechat").value.trim()}),
    note: byId("up-note").value.trim(),
  };
  for (const [k, v] of Object.entries(fields)) {
    if (v) form.append(k, v);
  }
  if (!uploadGroup.value && byId("up-skip-wechat").checked) form.append("skipWechat", "1");
  const dyBoxes = [...byId("up-douyin-list").querySelectorAll("input[type=checkbox]")];
  if (!uploadGroup.value && dyBoxes.length) {
    const selected=dyBoxes.filter(b=>b.checked);
    form.append("douyinAccounts", JSON.stringify(selected.map(b=>b.value)));
    if (selected.length) {
      const labels=selected.map(b=>workbench.douyin.accounts.find(a=>a.key===b.value)?.label).filter(Boolean);
      form.append("scope",labels.map(label=>"抖音「"+label.replace(/^抖音\s*/,"")+"」").join("、"));
    }
  }

  uploadBusy = true;
  byId("up-submit").disabled = true;
  byId("up-reset").disabled = true;
  byId("up-progress").hidden = false;
  byId("up-progress-bar").style.width = "0%";
  byId("up-progress-text").textContent = "正在上传素材…";
  setUploadFeedback("");

  try {
    const result = await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/entry/upload");
      xhr.upload.onprogress = ev => {
        if (!ev.lengthComputable) return;
        const pct = Math.min(100, Math.round((ev.loaded / ev.total) * 100));
        byId("up-progress-bar").style.width = pct + "%";
        byId("up-progress-text").textContent =
          `上传中 ${pct}%（${(ev.loaded / 1048576).toFixed(1)} / ${(ev.total / 1048576).toFixed(1)} MB）`;
      };
      xhr.onload = () => {
        let data = {};
        try { data = JSON.parse(xhr.responseText || "{}"); } catch {}
        if (xhr.status >= 200 && xhr.status < 300 && data.ok) resolve(data);
        else reject(new Error(data.error || "上传失败"));
      };
      xhr.onerror = () => reject(new Error("网络连接中断，上传失败"));
      xhr.send(form);
    });

    byId("up-progress-bar").style.width = "100%";
    byId("up-progress-text").textContent = "上传并登记完成";
    await refresh();
    resetUploadForm();
    uploadDialog.close();
    activeState = "待发布";
    setView("grid");
    const created = snapshot?.entries.find(e => e.id === result.entryId);
    if (created) showDetails(created);
  } catch (err) {
    setUploadFeedback(friendlyError(err), "error");
  } finally {
    uploadBusy = false;
    byId("up-submit").disabled = false;
    byId("up-reset").disabled = false;
  }
};

byId("batch-start").onclick = async()=>{
  if (!await fetchWorkbenchStatus()) return archiveFeedback("账号读取失败，请刷新后重试",true);
  if (workbench.activeRun?.status==="running" || archiveMode || batchRunning) return;
  toggleArchive(true,true);
};
byId("archive-start").onclick = () => toggleArchive(true);
byId("archive-cancel").onclick = () => toggleArchive(false);
byId("archive-submit").onclick = () => batchMode ? openBatchPlan() : archiveSelected();
byId("archive-dismiss").onclick = () => archiveFeedback("");
byId("archive-all").onchange = event => {
  archiveIds.clear();
  for (const pick of byId("works").querySelectorAll(".archive-pick input")) {
    pick.checked = event.target.checked;
    if (pick.checked) archiveIds.add(pick.value);
  }
  updateArchiveBar();
};
// === 数据看板、海报画廊与主题快捷键 ===
function applyTheme(theme) {
  const next = theme === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = next;
  byId("theme-toggle").replaceChildren(icon(next==="dark"?"sun":"theme"));
  try { localStorage.setItem("workbench.theme", next); } catch {}
}
try {
  const savedTheme = localStorage.getItem("workbench.theme");
  if (savedTheme === "light") document.documentElement.dataset.theme = "light";
} catch {}
if (document.documentElement.dataset.theme==="dark") byId("theme-toggle").replaceChildren(icon("sun"));
byId("theme-toggle")?.addEventListener("click", () => {
  applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
});

function setView(view) {
  activeView = view;
  for (const btn of byId("view-switch")?.querySelectorAll("button") || []) {
    btn.setAttribute("aria-pressed", String(btn.dataset.view === view));
  }
  stopPreview();
  byId("library").hidden=view!=="grid";
  byId("analytics-board").hidden=view!=="analytics";
  if (view==="analytics") {
    if (archiveMode) toggleArchive(false);
    loadDashboard();
  } else renderQueue();
}
for (const btn of byId("view-switch")?.querySelectorAll("button") || []) {
  btn.addEventListener("click", () => setView(btn.dataset.view));
}
byId("sort-select")?.addEventListener("change", renderQueue);

// 平台作品数据
const dashAccount=byId("dash-account"),dashScope=byId("dash-scope"),dashButton=byId("dash-collect");
const collectionResults=new Map();
let dashboard={accounts:[]},dashVersion=0,dashIndex=0,collecting=false,lastCollection="";
const dashKey=a=>a.platform+"/"+a.key;
const dashLabel=a=>a.platform==="wechat"?"视频号 · "+a.name:a.name;
const metric=n=>Number.isFinite(n)?n.toLocaleString("zh-CN"):"—";
const sumMetric=(rows,key)=>rows.reduce((n,row)=>Number.isFinite(row[key])?(n??0)+row[key]:n,null);
function dashNotice(text) {
  byId("dash-message").textContent=text;
  byId("dash-message").hidden=!text;
}
function dashSelection() {
  return dashboard.accounts.filter(a=>!dashAccount.value || dashKey(a)===dashAccount.value);
}
const autoUpdate=byId("dash-auto");
let lastPulse=0,changingPlan=false;
function updateCollection(run) {
  if (!changingPlan) {
    autoUpdate.disabled=!workbench;
    autoUpdate.checked=!!workbench?.autoUpdate;
  }
  const running=run?.status==="running";
  dashButton.disabled=collecting || !dashboard.accounts.length || !workbench || sending || batchRunning || running;
  dashButton.lastElementChild.textContent=collecting || (run?.action==="collect" && running)?
    "正在更新…":dashAccount.value?"更新账号":"一键更新";
  if (run?.action!=="collect") return;
  const entries=Object.entries(run.collection||{});
  const token=run.id+run.status;
  if (lastCollection===token && (!running || Date.now()-lastPulse<6000)) return;
  lastPulse=Date.now();
  lastCollection=token;
  collectionResults.clear();
  for (const [key,item] of entries) collectionResults.set(key,item.state);
  if (entries.length) {
    const details=entries.map(([,item])=>item);
    const active=details.filter(i=>i.state==="采集中");
    const done=details.filter(i=>i.state==="已更新").length;
    const failed=details.filter(i=>i.state!=="已更新");
    const describe=item=>{
      const state=item.missing?item.missing+" 条明细待补采":item.state;
      const reason=item.reason || (item.exitCode?"采集进程退出，代码 "+item.exitCode:"");
      const at=item.at || (item.state==="采集失败"?item.progress:"");
      return [item.label,state,at,reason,item.logUnavailable?"诊断记录未保存":""].filter(Boolean).join(" · ");
    };
    const message=running?active.map(i=>i.label+" · "+(i.progress||"核对账号中")).join("　"):
      run.status==="cancelled"?"已保留进度，下次更新时继续":
      failed.length?failed.map(describe).join("；")+(!workbench?.autoUpdate?"。自动更新已关闭":""):
      "已更新 "+done+" 个账号的作品数据";
    dashNotice(message);
  }
  if (!running || entries.length) loadDashboard();
}
autoUpdate.onchange=async()=>{
  const enabled=autoUpdate.checked;
  if (enabled && !confirm("每 30 分钟检查全部账号，可能打开浏览器并切换视频号。关闭网页后仍会继续，退出工作台服务后暂停。开启自动更新？")) {
    autoUpdate.checked=false;return;
  }
  changingPlan=true;
  autoUpdate.disabled=true;
  try {
    const data=await postWorkbench("/api/analytics/schedule",{enabled});
    workbench.autoUpdate=!!data.enabled;
    dashNotice(data.enabled?"每 30 分钟检查全部账号，明细按需更新":"自动更新已关闭");
  } catch (err) {dashNotice(err.message);}
  finally {changingPlan=false;updateCollection(workbench?.activeRun);}
};
async function loadDashboard() {
  const version=++dashVersion;
  try {
    const data=await batchRead("/api/analytics/videos");
    if (version!==dashVersion || !Array.isArray(data.accounts)) return;
    dashboard=data;
    const old=dashAccount.value;
    dashAccount.replaceChildren(new Option("全部账号",""),...data.accounts.map(a=>new Option(dashLabel(a),dashKey(a))));
    if (data.accounts.some(a=>dashKey(a)===old)) dashAccount.value=old;
    renderDashboard();
  } catch {
    if (version===dashVersion) {
      byId("dash-updated").textContent="读取数据失败，请刷新工作台";
      return false;
    }
  }
  return true;
}

dashButton.onclick=async()=>{
  if (dashButton.disabled || collecting || batchRunning || sending || autoStarting) return;
  collecting=true;
  dashAccount.disabled=true;
  updateCollection(workbench?.activeRun);
  try {
    const job=await postWorkbench("/api/analytics/update",{account:dashAccount.value});
    if (!job.id) throw Error("任务未启动，请刷新重试");
    dashNotice("后台任务已启动，可以关闭工作台网页");
    if (!await fetchWorkbenchStatus()) dashNotice("后台更新已启动，暂时无法读取进度");
  } catch (error) {dashNotice(error.message);}
  finally {
    collecting=false;
    dashAccount.disabled=false;
    updateCollection(workbench?.activeRun);
  }
};

const rateFields=[["completion","完播率"],["interaction","互动率"],["play3s","3 秒播放率"],["avgTime","平均播放"],["fastFlip","快划率"]];
const rateHint="按播放量加权，仅统计平台返回该指标且播放量大于 0 的作品。互动率 = （点赞 + 评论 + 分享 + 收藏或推荐）÷ 播放量。";
byId("dash-info").querySelector("p").textContent=rateHint;
let metricView="plays";
function formatRate(value,key) {
  if (!Number.isFinite(value)) return "—";
  return key==="avgTime"?value.toFixed(1)+" 秒":value.toFixed(2)+"%";
}
function chartSvg(tag,attrs={}) {
  const el=document.createElementNS("http://www.w3.org/2000/svg",tag);
  for (const [key,value] of Object.entries(attrs)) el.setAttribute(key,value);
  return el;
}
function gradient(svg,id,stops,horizontal=false) {
  const paint=chartSvg("linearGradient", {id,x2:horizontal?1:0,y2:horizontal?0:1});
  stops.forEach(([color,opacity=1],i)=>paint.append(chartSvg("stop",{
    offset:i/(stops.length-1),"stop-color":color,"stop-opacity":opacity
  })));
  svg.append(paint);
  return "url(#"+id+")";
}
function waveLines() {
  const svg=byId("dash-wave");
  const stroke=gradient(svg,"wave-ink",[["#4794ff",0],["#518fff"],["#52ebff"],["#9373ff"],["#8061fc",0]],true);
  for (let i=0;i<24;i++) {
    const d="M0 56 Q90 "+(45+i)+" 162 "+(27+1.85*i)+" C248 "+(i*3-18)+" 254 "+(148-i*4)+" 335 "+(55-i*1.9)+" S460 "+(100-i*2)+" 520 34";
    svg.append(chartSvg("path",{d,stroke,fill:"none","stroke-width":.8,opacity:.26+i*.018}));
  }
}
waveLines();

// 分段三次插值，在峰谷处收平，避免曲线超过实际数据范围。
function seriesLine(values,width,y) {
  const step=width/(values.length-1);
  const points=values.map(v=>v==null?null:y(v));
  const slope=i=>{
    const [a,b,c]=[points[i-1],points[i],points[i+1]];
    if (a==null || c==null || (b-a)*(c-b)<=0) return 0;
    return 2*(b-a)*(c-b)/(c-a);
  };
  return points.map((p,i)=>{
    if (p==null) return "";
    const x=step*i,prev=points[i-1];
    return prev==null?"M"+x+" "+p:
      "C"+(x-step*2/3)+" "+(prev+slope(i-1)/3)+" "+(x-step/3)+" "+(p-slope(i)/3)+" "+x+" "+p;
  }).join(" ");
}
function recentDays(days) {
  const end=Date.parse(dashboard.today+"T00:00:00Z");
  return Array.from({length:days},(_,i)=>new Date(end-(days-1-i)*86400000).toISOString().slice(0,10));
}
function sparkline(rows,key) {
  const days=recentDays(14);
  const data=days.map(date=>{
    const items=rows.filter(w=>w.date.startsWith(date));
    return key==="count"?items.length:items.length?sumMetric(items,key):0;
  });
  const svg=chartSvg("svg",{viewBox:"0 0 240 40",preserveAspectRatio:"none",class:"spark","aria-hidden":"true"});
  const peak=Math.max(1,...data);
  const y=v=>38-v/peak*34;
  const fill=gradient(svg,"spark-"+key,[["currentColor",.42],["currentColor",.025]]);
  if (key==="count") {
    data.forEach((v,i)=>svg.append(chartSvg("rect",{x:3+17*i,y:y(v),width:11,height:40-y(v),rx:2,fill:"currentColor",opacity:v ? .72:.14})));
  } else {
    const d=seriesLine(data,240,y);
    if (!data.includes(null)) svg.append(chartSvg("path",{d:d+" L240 42H0Z",fill}));
    svg.append(chartSvg("path",{d,fill:"none",stroke:"currentColor","stroke-width":1.75,"vector-effect":"non-scaling-stroke"}));
  }
  const tip=node("small","spark-tip");
  tip.hidden=true;
  svg.onpointermove=event=>{
    const box=svg.getBoundingClientRect();
    const i=Math.max(0,Math.min(days.length-1,Math.round((event.clientX-box.left)/box.width*(days.length-1))));
    tip.textContent=days[i].slice(5).replace("-","/")+" · "+metric(data[i]);
    tip.hidden=false;
  };
  svg.onpointerleave=()=>{tip.hidden=true;};
  return [svg,tip];
}
function openAnalysis(key) {
  showMetric(rateFields.some(([field])=>field===key)?"rates":"plays",key);
  byId("dash-order").closest("section").scrollIntoView({block:"start",behavior:matchMedia("(prefers-reduced-motion:reduce)").matches?"instant":"smooth"});
}
function gauge(key,name,value,sample,total,color) {
  const el=control("","quality-stat",()=>openAnalysis(key));
  el.style.setProperty("--tone",color);
  const svg=chartSvg("svg",{viewBox:"0 0 130 98","aria-hidden":"true"});
  const paint=gradient(svg,"arc-"+key,[["currentColor",.54],["currentColor"]],true);
  const d="M19.1 84.5 A53 53 0 1 1 110.9 84.5";
  const path={d,fill:"none","stroke-width":8,"stroke-linecap":"round",pathLength:100};
  svg.append(chartSvg("path",{...path,stroke:"var(--track)"}));
  for (let i=0;i<=32;i++) {
    svg.append(chartSvg("path",{d:"M65 15v"+(i%4?3:6),transform:"rotate("+(i*7.5-120)+" 65 58)",
      stroke:i*100/32<value?"currentColor":"var(--line)","stroke-width":1.25}));
  }
  if (value>0) svg.append(chartSvg("path",{...path,stroke:paint,"stroke-dasharray":value+" 100",class:"meter-arc"}));
  const dial=node("div","dial");
  dial.append(svg,node("strong","",formatRate(value,key)));
  const coverage=sample?"覆盖 "+sample+" / "+total+" 条":"暂无数据";
  el.title=rateHint+" "+coverage;
  el.append(dial,node("span","",name),node("small","",coverage));
  return el;
}
function renderRates(rows) {
  const eligible=rows.filter(w=>w.published && w.plays>0);
  const rates={};
  for (const [key] of rateFields) {
    const sample=eligible.filter(w=>Number.isFinite(w[key]));
    const plays=sumMetric(sample,"plays");
    rates[key]={count:sample.length,value:plays?sample.reduce((sum,w)=>sum+w[key]*w.plays,0)/plays:null};
  }
  byId("quality-gauges").replaceChildren(...[["play3s","3 秒播放率","var(--aqua)"],["completion","完播率","var(--iris)"],["fastFlip","快划率","var(--gold)"]]
    .map(([key,name,color])=>gauge(key,name,rates[key].value,rates[key].count,eligible.length,color)));
  for (const [id,key] of [["interaction-value","interaction"],["duration-value","avgTime"]]) {
    const el=byId(id);
    el.textContent=formatRate(rates[key].value,key);
    el.title=rateHint+" 覆盖 "+rates[key].count+" / "+eligible.length+" 条";
  }
  const groups=[["likes","点赞","var(--rose)"],["comments","评论","var(--iris)"],["forwards","分享","var(--sky)"],["favs","收藏 / 推荐","var(--aqua)"]]
    .map(([key,name,color])=>({key,name,color,n:sumMetric(rows,key)}));
  const max=Math.max(1,...groups.map(g=>g.n));
  byId("interaction-bars").replaceChildren(...groups.map(({key,name,color,n})=>{
    const row=control("","mix-bar",()=>openAnalysis(key));
    row.style.setProperty("--tone",color);
    const track=node("span","mix-track"),bar=node("i");
    bar.style.width=(n||0)/max*100+"%";
    track.append(bar);
    row.append(node("span","",name),track,node("b","",metric(n)));
    return row;
  }));
  const buckets=[0,15,30,45,60,90];
  const values=buckets.map((v,i)=>eligible.filter(w=>Number.isFinite(w.avgTime) && w.avgTime>=v && w.avgTime<(buckets[i+1]??Infinity)).length);
  const area=byId("duration-bars");
  if (!rates.avgTime.count) {
    area.replaceChildren(node("p","dash-empty","暂无平均播放时长数据"));return;
  }
  area.replaceChildren(...values.map((n,i)=>{
    const col=node("div","duration-col");
    const range=buckets[i]+(buckets[i+1]?"–"+buckets[i+1]:"+");
    const bar=node("i");
    bar.style.height=n/Math.max(...values)*78+"%";
    bar.append(node("b","",String(n)));
    col.append(bar,node("span","",range+(i===buckets.length-1?"秒":"")));
    col.title="平均播放时长 "+range+" 秒 · "+n+" 条作品";
    return col;
  }));
}
function renderAccounts(selectedRows) {
  const accounts=dashboard.accounts.map((a,i)=>{
    const items=selectedRows(a);
    const palette=["var(--aqua)","var(--sky)","var(--iris)","var(--rose)","var(--gold)"];
    return {a,items,plays:sumMetric(items,"plays"),tone:palette[i]||"hsl("+i*137.5+" 72% 63%)"};
  });
  const total=sumMetric(accounts,"plays"),ring=byId("play-ring");
  const svg=chartSvg("svg",{viewBox:"0 0 220 220","aria-hidden":"true"});
  const center=node("div","ring-copy");
  const circle={cx:110,cy:110,r:82,fill:"none"};
  svg.append(chartSvg("circle",{...circle,stroke:"var(--track)","stroke-width":20}));
  for (let i=0;i<96;i++) svg.append(chartSvg("path",{d:"M110 4v"+(i%8?3:6),transform:"rotate("+i*3.75+" 110 110)",
    stroke:"var(--muted)",opacity:i%8 ? .28:.55,"stroke-width":1.2}));
  svg.append(chartSvg("circle",{...circle,r:65,stroke:"var(--line)"}));
  ring.replaceChildren(svg,center);
  const reset=()=>{
    ring.classList.remove("inspecting");
    for (const el of svg.querySelectorAll(".ring-slice")) el.classList.remove("hot");
    center.replaceChildren(node("small","","总播放量"),node("strong","",metric(total)));
  };
  reset();
  byId("account-summary").textContent="全部 "+accounts.length+" 个账号";
  let offset=0;
  byId("dash-accounts").replaceChildren(...accounts.map(({a,items,plays,tone})=>{
    const key=dashKey(a),pct=total && plays!=null?100*plays/total:null;
    const button=control("","dash-acct",()=>{
      if (collecting) return;
      dashAccount.value=dashAccount.value===key?"":key;
      dashAccount.dispatchEvent(new Event("change"));
    });
    const name=a.name.replace(/^抖音\s*/,"");
    button.title=dashLabel(a)+" · "+(a.updated?items.length+" 条作品 · "+a.updated:"尚未采集");
    button.dataset.platform=a.platform;
    button.style.setProperty("--tone",tone);
    button.setAttribute("aria-pressed",String(dashAccount.value===key));
    const head=node("span","acct-heading"),numbers=node("span","acct-numbers");
    head.append(node("i"),node("span","acct-name",name),node("span","acct-share",pct==null?"—":pct.toFixed(1)+"%"));
    numbers.append(node("span","dash-note",a.updated?items.length+" 条":"未采集"),node("b","",metric(plays)));
    button.append(head,numbers);
    if (collectionResults.has(key) || a.incomplete) {
      const result=collectionResults.get(key)||"待续采";
      if (result!=="已更新") button.querySelector(".dash-note").textContent=result;
      button.dataset.result=result;
    }
    if (pct>0) {
      const gap=pct===100?0:Math.min(1.25,pct*.15);
      const arc=chartSvg("circle",{...circle,stroke:"currentColor","stroke-width":20,pathLength:100,
        "stroke-dasharray":(pct-gap)+" 100","stroke-dashoffset":-offset-gap/2,transform:"rotate(-90 110 110)",class:"ring-slice"});
      arc.style.color=tone;
      svg.append(arc);
      offset+=pct;
      const inspect=()=>{
        reset();
        ring.classList.add("inspecting");arc.classList.add("hot");
        center.replaceChildren(node("small","",name),node("strong","",pct.toFixed(1)+"%"));
      };
      button.onpointerenter=button.onfocus=arc.onpointerenter=inspect;
      button.onpointerleave=button.onblur=arc.onpointerleave=reset;
      arc.onclick=()=>button.click();
    }
    return button;
  }));
}

function renderDashboard() {
  const accounts=dashSelection();
  const selectedRows=a=>a.works.filter(w=>dashScope.value==="all" || w.published);
  const rows=accounts.flatMap(a=>selectedRows(a).map(w=>({...w,account:a})));
  const updates=accounts.map(a=>a.updated).filter(Boolean).sort();
  byId("dash-updated").textContent=updates.length?
    "已采集 "+updates.length+" / "+accounts.length+" 个账号　·　最近更新 "+updates.at(-1):"暂无数据，请选择账号采集";
  updateCollection(workbench?.activeRun);
  const totals=[["视频数","library","count"],["播放量","play","plays"],["点赞","like","likes"],["收藏 / 推荐","bookmark","favs"],["分享","share","forwards"]];
  byId("dash-kpis").replaceChildren(...totals.map(([name,key,field])=>{
    const total=field==="count"?(updates.length?rows.length:null):sumMetric(rows,field);
    const el=control("","dash-card kpi-card",()=>openAnalysis(field==="count"?"date":field));
    el.title="近 14 天按发布日期汇总 · 查看作品对比";
    const label=node("span","",name);
    label.prepend(icon(key));
    el.append(label,node("strong","",metric(total)));
    if (total!=null) el.append(...sparkline(rows,field));
    return el;
  }));
  renderRates(rows);
  renderAccounts(selectedRows);
  renderTrend(rows.filter(w=>w.published));
  renderComparison(rows);
  const board=byId("analytics-board");
  if (!board.dataset.drawn && rows.length) {
    board.dataset.drawn="1";
    board.classList.add("enter");
    setTimeout(()=>board.classList.remove("enter"),1100);
  }
}
function renderTrend(works) {
  const area=byId("dash-chart"),legend=byId("trend-legend");
  const days=Number(byId("dash-days").value),dates=recentDays(days);
  const field=byId("dash-trend").value,history=field!=="release";
  const accounts=dashSelection();
  const word={plays:" 次播放",interactions:" 次互动",follows:" 位粉丝"}[field]||" 次播放";
  byId("trend-title").textContent=history?"每日增量":"播放趋势";
  byId("trend-note").textContent=history?"连续两天累计值之差，缺失日期留空":"按作品发布日期汇总累计播放";
  const platforms=[["douyin","抖音","var(--iris)"],["wechat","视频号","var(--aqua)"]];
  const data=history?[{name:"所选账号合计",tone:"var(--sky)",values:dates.map(d=>{
    const deltas=accounts.map(a=>a.history?.find(day=>day.date===d)?.[field]);
    return deltas.length && deltas.every(Number.isFinite)?deltas.reduce((a,b)=>a+b,0):null;
  })}]:platforms.filter(([p])=>accounts.some(a=>a.platform===p && a.updated)).map(([p,name,tone])=>{
    const rows=works.filter(w=>w.account.platform===p);
    return {name,tone,values:dates.map(d=>{
      const items=rows.filter(w=>w.date.startsWith(d));
      return items.length?sumMetric(items,"plays"):0;
    })};
  });
  area.replaceChildren();
  legend.replaceChildren();
  const all=data.flatMap(s=>s.values).filter(Number.isFinite);
  if (!all.length || (!history && !works.some(w=>w.date>=dates[0] && Number.isFinite(w.plays)))) {
    area.append(node("p","dash-empty",history?"暂无连续两天的完整记录，或平台未提供该指标":"所选时段暂无播放数据"));return;
  }
  const svg=chartSvg("svg",{viewBox:"0 0 640 180",preserveAspectRatio:"none","aria-hidden":"true"});
  const high=Math.max(1,...all),low=Math.min(0,...all);
  const unit=10**Math.floor(Math.log10((high-low)/4)),min=Math.floor(low/unit)*unit;
  const stepY=Math.max(1,Math.ceil((high-min)/4/unit)*unit);
  const yPos=v=>1-(v-min)/(stepY*4);
  for (let i=0;i<=4;i++) {
    svg.append(chartSvg("path",{d:"M0 "+(45*i)+"h640",stroke:"var(--line)","stroke-dasharray":"3 5"}));
    const n=min+stepY*(4-i);
    const tick=node("span","dash-y",Math.abs(n)>=10000?metric(n/10000)+"万":metric(n));
    tick.style.top=i*25+"%";
    area.append(tick);
  }
  area.append(svg);
  const guide=node("div","trend-guide"),tip=node("div","dash-tip");
  guide.hidden=tip.hidden=true;
  area.append(guide,tip);
  const markers=[];
  data.forEach(({values,name,tone},index)=>{
    const key=node("span","trend-key",name);
    key.style.setProperty("--tone",tone);
    legend.append(key);
    const d=seriesLine(values,640,v=>180*yPos(v));
    const g=chartSvg("g",{class:"trend-series"});
    g.style.color=tone;
    const fill=gradient(svg,"trend-"+index,[[tone,.45],[tone,.18],[tone,.015]]);
    if (!history && !values.includes(null)) g.append(chartSvg("path",{d:d+" L640 180H0Z",fill}));
    g.append(chartSvg("path",{d,fill:"none",stroke:"currentColor","stroke-width":2.6,"stroke-linejoin":"round",
      "vector-effect":"non-scaling-stroke",class:"trace",pathLength:1}));
    svg.append(g);
    if (data.length>1) {
      key.onpointerenter=()=>{for (const el of svg.querySelectorAll("g")) el.style.opacity=el===g?"1":".17";};
      key.onpointerleave=()=>{for (const el of svg.querySelectorAll("g")) el.style.opacity="";};
    }
    const peak=Math.max(...values);
    markers.push(values.map((v,i)=>{
      if (v==null || (!history && v===0)) return null;
      const marker=node("span","plot-marker"+(v===peak?" peak":""));
      marker.style.color=tone;
      marker.style.left=100*i/(days-1)+"%";marker.style.top=100*yPos(v)+"%";
      area.append(marker);
      return marker;
    }));
  });
  const step=days===30?5:days===14?2:1;
  const clear=()=>{
    tip.hidden=guide.hidden=true;
    for (const m of area.querySelectorAll(".hot")) m.classList.remove("hot");
  };
  dates.forEach((date,i)=>{
    const x=100*i/(days-1);
    if ((i%step===0 && i<days-step) || i===days-1) {
      const tick=node("span","dash-x",date.slice(5).replace("-","/"));
      tick.style.left=x+"%";
      area.append(tick);
    }
    if (!data.some(s=>s.values[i]!=null)) return;
    const dot=control("","dash-dot",show);
    const width=100/(days-1);
    dot.style.left=(i===0?width/4:i===days-1?100-width/4:x)+"%";
    dot.style.width=(i===0 || i===days-1?width/2:width)+"%";
    const texts=data.map(s=>s.name+"  "+metric(s.values[i])+word);
    dot.setAttribute("aria-label",date.slice(5)+" · "+texts.join(" · "));
    function show(){
      clear();
      markers.forEach(ms=>ms[i]?.classList.add("hot"));
      tip.replaceChildren(node("b","",date),...texts.map((text,j)=>{
        const line=node("div","trend-key",text);
        line.style.setProperty("--tone",data[j].tone);
        return line;
      }));
      tip.hidden=guide.hidden=false;
      guide.style.left=x+"%";
      const w=area.clientWidth;
      tip.style.left=Math.max(0,Math.min(w-tip.offsetWidth,x/100*w+(x<60?14:-tip.offsetWidth-14)))+"px";
    }
    dot.onpointerenter=dot.onfocus=show;
    dot.onblur=dot.onpointerleave=clear;
    area.append(dot);
  });
}

function showMetric(view,order) {
  metricView=view;
  dashIndex=0;
  for (const button of document.querySelectorAll("[data-metric]")) button.setAttribute("aria-pressed",String(button.dataset.metric===view));
  byId("dash-order").value=order || (view==="plays"?"plays":"completion");
  if (dashboard.today) renderDashboard();
}
for (const button of document.querySelectorAll("[data-metric]")) button.onclick=()=>showMetric(button.dataset.metric);
const volumeFields=[["plays","播放量"],["likes","点赞"],["comments","评论"],["forwards","分享"],["favs","收藏 / 推荐"]];
const plotWidths=[480,690,910].map(width=>matchMedia("(max-width:"+width+"px)"));
for (const breakpoint of plotWidths) breakpoint.addEventListener("change",()=>{
  if (dashboard.today) renderDashboard();
});
function chartValue(value,key) {
  if (!Number.isFinite(value)) return "—";
  if (key==="avgTime") return value.toFixed(1)+"秒";
  if (metricView==="rates") return Number(value.toFixed(2))+"%";
  if (value>=10000) {
    const unit=value>=1e8?1e8:1e4;
    return Number((value/unit).toFixed(1))+(unit===1e8?"亿":"万");
  }
  return metric(value);
}
function workTitle(text) {
  const title=node("strong");
  const body=text.replace(/\s+#[^\n]*$/u,"").trim() || text;
  const chars=Array.from(body);
  const short=chars.length>32?chars.slice(0,31).join("")+"…":body;
  const label=node("span","",short);
  title.append(label);
  if (short!==text) {
    const expand=control("全文","work-expand",()=>{
      const open=expand.getAttribute("aria-expanded")!=="true";
      expand.setAttribute("aria-expanded",String(open));
      label.textContent=open?text:short;
      expand.textContent=open?"收起":"全文";
    });
    expand.setAttribute("aria-expanded","false");
    title.append(expand);
  }
  return title;
}
function renderComparison(rows) {
  const order=byId("dash-order").value,field=order==="date"?"plays":order;
  const fields=metricView==="rates"?rateFields:volumeFields;
  const name=fields.find(([key])=>key===field)[1];
  const exact=(w,key)=>metricView==="rates"?formatRate(w[key],key):metric(w[key]);
  rows.sort((a,b)=>(order==="date"?0:(b[field]??-1)-(a[field]??-1)) || b.date.localeCompare(a.date));
  byId("dash-count").textContent=rows.length+" 条";
  const list=byId("dash-list"),pages=byId("dash-pages");
  pages.replaceChildren();
  byId("dash-info").hidden=metricView!=="rates" || !rows.length;
  if (!rows.length) {list.replaceChildren(node("p","dash-empty","当前范围暂无作品"));return;}

  const size=[4,6,8,10][plotWidths.filter(q=>!q.matches).length];
  dashIndex=Math.min(dashIndex,rows.length-1);
  const start=Math.floor(dashIndex/size)*size,group=rows.slice(start,start+size);
  const max=Math.max(0,...group.map(w=>w[field]??0));
  const caption=node("div","plot-caption");
  const hasData=group.some(w=>Number.isFinite(w[field]));
  caption.append(node("strong","",name+"对比"),node("span","dash-note",hasData?"点选柱子查看详情":"本组暂无该指标"));
  const chart=node("div","work-plot"),detail=node("div","work-detail");
  chart.classList.toggle("no-values",!hasData);
  chart.setAttribute("role","group");
  chart.setAttribute("aria-label",name+"对比，第 "+(start+1)+" 至 "+(start+group.length)+" 条");
  detail.setAttribute("aria-live","polite");
  detail.setAttribute("aria-atomic","true");
  const inspect=i=>{
    dashIndex=start+i;
    const w=group[i],rank=String(dashIndex+1).padStart(2,"0");
    for (const [j,button] of Array.from(chart.children).entries()) button.setAttribute("aria-pressed",String(i===j));
    const copy=node("div","work-copy"),numbers=node("div","work-numbers");
    const meta=[dashLabel(w.account),w.date,w.published?"":w.status].filter(Boolean).join(" · ");
    const title=workTitle(w.title);
    copy.append(node("span","work-position",rank),title,node("small","",meta));
    for (const [key,label] of fields) {
      const cell=node("div",key===field?"primary":"");
      cell.append(node("span","",label),node("b","",exact(w,key)));
      if (key==="play3s" && Number.isFinite(w.play3s)) cell.title=w.play3sSource||"平台指标";
      numbers.append(cell);
    }
    detail.replaceChildren(copy,numbers);
    if (metricView==="rates" && w.account.platform==="douyin") {
      detail.append(node("small","dash-note","2 秒跳出率 "+exact(w,"bounce2s")+"　·　5 秒完播率 "+exact(w,"play5s")));
    }
  };
  group.forEach((w,i)=>{
    const button=control("","work-column",()=>inspect(i)),bar=node("span","work-bar");
    const label=dashLabel(w.account)+" · "+w.title+" · "+name+" "+exact(w,field);
    button.setAttribute("aria-label","第 "+(start+i+1)+" 条，"+label);
    button.title=label;
    const value=w[field];
    if (value>0) bar.style.setProperty("--height","max(2px,"+100*value/max+"%)");
    bar.append(node("b","",chartValue(value,field)));
    const axis=node("span","work-axis");
    axis.append(bar);
    button.append(axis,node("span","work-label",w.title));
    button.onkeydown=event=>{
      const step=event.key==="ArrowRight"?1:event.key==="ArrowLeft"?-1:0;
      if (!step || !chart.children[i+step]) return;
      event.preventDefault();
      chart.children[i+step].focus();
      inspect(i+step);
    };
    chart.append(button);
  });
  list.replaceChildren(caption,chart,detail);
  inspect(dashIndex-start);
  if (rows.length<=size) return;
  const change=index=>{
    dashIndex=index;
    renderComparison(rows);
    byId("dash-list").querySelector('[aria-pressed="true"]').focus({preventScroll:true});
    list.scrollIntoView({block:"nearest"});
  };
  const prev=control("上一组","button",()=>change(start-size)),next=control("下一组","button",()=>change(start+size));
  prev.disabled=start===0;
  next.disabled=start+size>=rows.length;
  const jump=node("select");
  jump.setAttribute("aria-label","切换作品范围");
  for (let n=0;n<rows.length;n+=size) jump.add(new Option((n+1)+" – "+Math.min(n+size,rows.length),String(n)));
  jump.value=String(start);
  jump.onchange=()=>change(Number(jump.value));
  pages.append(prev,jump,next);
}
for (const id of ["dash-account","dash-scope","dash-trend","dash-days","dash-order"]) byId(id).onchange=()=>{
  if (!dashboard.today) return;
  if (id==="dash-order") {
    const value=byId(id).value;
    showMetric(rateFields.some(([key])=>key===value)?"rates":"plays",value);
    return;
  }
  if (id==="dash-account" && !collecting) dashNotice("");
  dashIndex=0;
  renderDashboard();
};

document.addEventListener("keydown", event => {
  if (marking) return;
  const tag = document.activeElement?.tagName || "";
  const editing = /^(INPUT|TEXTAREA|SELECT)$/.test(tag) || document.activeElement?.isContentEditable;
  if (activeView==="grid" && event.key === "/" && !editing && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    byId("search")?.focus();
  } else if (event.altKey && byId("details")?.open && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
    event.preventDefault();
    byId(event.key === "ArrowLeft" ? "detail-prev" : "detail-next")?.click();
  }
});

// 本地标注只生成可复制的文字；选点时隔离底层的发布、归档和视频交互。
const markButton=byId("mark-open"),markDialog=byId("mark-dialog"),markPin=byId("mark-pin");
let marking=false, markedElement=null;
const markSurface=node("div");
markSurface.id="mark-surface";
markSurface.tabIndex=-1;
function setMarking(enabled) {
  marking=enabled;
  markButton.setAttribute("aria-pressed",String(enabled));
  byId("mark-help").hidden=!enabled;
  stopPreview();
  if (enabled) {
    closeLoginMenu();
    document.body.append(markSurface);
    markSurface.focus({preventScroll:true});
    positionMark(innerWidth/2,innerHeight/2);
  } else {
    markSurface.remove();
    markedElement?.classList.remove("marked");
    markedElement=null;
    markPin.hidden=true;
    markButton.focus({preventScroll:true});
  }
}
function positionMark(x,y) {
  markPin.style.left=x+"px";
  markPin.style.top=y+"px";
  markPin.hidden=false;
}
function markElement(event) {
  positionMark(event.clientX,event.clientY);
  const target=document.elementsFromPoint(event.clientX,event.clientY)
    .find(el=>el!==markSurface && !el.closest("#mark-help,#mark-pin"));
  const el=target?.closest(".thumb,.work-title,.work-caption,button,select,label,.acct-chip,.auto-copy,.auto-row,[id]") || target;
  if (el!==markedElement) {
    markedElement?.classList.remove("marked");
    markedElement=el;
    el?.classList.add("marked");
  }
  return el;
}
markButton.onclick=()=>setMarking(!marking);
markSurface.onpointermove=markElement;
markSurface.onkeydown=event=>{
  if (event.key==="Tab") setMarking(false);
};
markSurface.onpointerleave=()=>{if (!markDialog.open) markPin.hidden=true;};
markSurface.onclick=event=>{
  const el=markElement(event);
  if (!el || el===markButton) return setMarking(false);
  const rect=el.getBoundingClientRect();
  const percent=(n,size)=>Math.round(100*n/Math.max(size,1))+"%";
  const spot=percent(event.clientX-rect.left,rect.width)+", "+percent(event.clientY-rect.top,rect.height);
  const work=el.closest(".work")?.querySelector(".work-title")?.textContent;
  const role=el.matches(".thumb")?"封面":el.getAttribute("aria-label") || el.innerText?.trim().slice(0,40) || el.tagName;
  const selector=el.id?"#"+el.id:el.classList[0]?"."+el.classList[0]:el.tagName;
  byId("mark-target").textContent=[work,role,selector,spot,innerWidth+"×"+innerHeight].filter(Boolean).join(" · ");
  byId("mark-help").hidden=true;
  markDialog.classList.toggle("place-left",event.clientX>innerWidth/2);
  markDialog.classList.toggle("place-top",event.clientY>innerHeight/2);
  byId("mark-note").value="";
  byId("mark-message").textContent="复制后粘贴到 Codex 对话框发送。";
  markDialog.showModal();
  byId("mark-note").focus();
};
byId("mark-form").onsubmit=async event=>{
  event.preventDefault();
  const note=byId("mark-note").value.trim();
  if (!note) return;
  const text="发布工作台 · "+byId("mark-target").textContent+"\n"+note;
  try {
    await navigator.clipboard.writeText(text);
    markDialog.close();
    showLoginNotice("修改要求已复制，请粘贴到 Codex 对话框。");
  } catch {
    const message=byId("mark-message");
    const copy=node("textarea");
    copy.readOnly=true;
    copy.value=text;
    message.replaceChildren("请手动复制以下内容",copy);
    copy.select();
  }
};
byId("mark-close").onclick=()=>markDialog.close();
markDialog.onclose=()=>setMarking(false);
document.addEventListener("keydown",event=>{
  if (event.key==="Escape" && marking && !markDialog.open) setMarking(false);
});

byId("search").addEventListener("input",renderQueue);
byId("refresh").onclick=()=>{refresh();fetchWorkbenchStatus();if(activeView==="analytics") loadDashboard();};
byId("close").onclick=()=>byId("details").close();
byId("details").onclose=()=>{activeDetailEntryId=null;byId("detail-body").replaceChildren();};
setView("analytics");
refresh();
fetchWorkbenchStatus();
document.addEventListener("visibilitychange",()=>{if (!document.hidden) refresh();});
setInterval(()=>{refresh();fetchWorkbenchStatus();},30000);
