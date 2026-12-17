"use strict";

(() => {
  const area = byId("interaction");
  const action = name => area.querySelector('[data-action="' + name + '"]');
  const entrySelect = byId("talk-entry");
  const account = byId("talk-account");
  const connect = byId("talk-connect");
  const readClients = byId("talk-clients");
  const clients = new Map();
  const identityStatus = byId("talk-identity-status");
  const desktop = "desktop:current";
  const author = byId("talk-author");
  const draft = byId("talk-text");
  const template = byId("talk-template");
  const reminder = byId("talk-reminder");
  const reply = byId("talk-reply");
  const feedback = message => { byId("talk-feedback").textContent = message; };
  const instructions = {
    browse: ["微信视频号", "在电脑版微信打开「发现」→「视频号」，连接后手动切换视频。切到评论页会暂停记录，到时仅结束记录。"],
    author: ["查找作者", "在微信中选择搜索结果，打开目标作品的评论区。请核对作者和登录身份后在微信发送。"],
    current: ["评论当前视频", "先在微信视频号里打开评论区。填写完整作者昵称，核对草稿后在微信发送。"],
    own: ["选择自己的作品", "仅显示所选账号的已发布作品和待核对归属的作品。若助手只支持回复，可填入评论原文。"],
  };
  let mode = "browse";
  let entries = [];
  let pending = false;
  let timerRun;
  let stepRun;
  let templateText = "";
  let preferences = {};
  try { preferences = JSON.parse(localStorage.getItem("channels-preferences")) || {}; } catch {}
  const authors = new Set(preferences.authors || []);
  const templates = new Set(preferences.templates || []);
  let preferred = preferences.account || "";
  let preferredClient = preferences.client ?? desktop;
  try { preferredClient = sessionStorage.getItem("channels-client") || preferredClient; } catch {}
  reminder.value = preferences.reminder || "0";

  function identity() {
    if (mode === "own") return {account:account.value};
    if (clients.has(account.value)) return {identity:"desktop", clientKey:account.value};
    if (account.value === desktop) return {identity:"desktop"};
    return {account:account.value};
  }

  const viewing = setupViewing({
    identity, authors, mode:() => mode, entry:selected,
    openComment(name) {
      setMode("current");
      author.value = name || "";
      preview();
    },
    adopt(text) {
      if (draft.value.trim() && !window.confirm("用生成的草稿替换当前评论内容？")) return;
      draft.value = text;
      template.value = "";
      byId("talk-remove").hidden = true;
      preview();
      draft.focus();
    },
  });

  function save() {
    try {
      if (clients.has(preferredClient)) sessionStorage.setItem("channels-client", preferredClient);
      else sessionStorage.removeItem("channels-client");
      localStorage.setItem("channels-preferences", JSON.stringify({
        authors: [...authors], templates: [...templates], reminder: reminder.value, account: preferred,
        client: clients.has(preferredClient) ? "" : preferredClient,
      }));
    } catch { feedback("浏览器无法保存设置，本次修改只在当前页面有效。"); }
  }

  function renderPreferences() {
    byId("talk-authors").replaceChildren(...Array.from(authors, name => new Option(name, name)));
    byId("talk-saved").replaceChildren(...Array.from(authors, name => control(name, "slot-chip", () => {
      author.value = name;
      preview();
    })));
    template.replaceChildren(new Option("选择模板", ""), ...Array.from(templates, text => new Option(text.slice(0, 36), text)));
    byId("talk-remove").hidden = true;
    preview();
  }

  function selected() {
    return entries.find(entry => entry.id === entrySelect.value);
  }

  function comment() {
    const values = { 作者: mode === "own" ? account.value : author.value.trim(),
      标题: mode === "own" ? selected()?.title : "" };
    return draft.value.trim().replace(/\{(作者|标题)\}/g, (match, key) => values[key] || match);
  }

  function preview() {
    const text = comment();
    byId("talk-rendered").textContent = text && text !== draft.value.trim() ? "预览 · " + text : "";
    byId("talk-favorite").textContent = authors.has(author.value.trim()) ? "取消收藏" : "收藏作者";
    feedback("");
  }

  function selectEntry() {
    const entry = selected();
    viewing.setSource(entry?.title || "");
    reply.value = "";
    const card = byId("talk-preview");
    card.replaceChildren();
    if (entry?.cover) {
      const cover = node("img");
      cover.alt = "";
      cover.src = entry.cover.url;
      card.append(cover);
    }
    card.append(node("p", "", entry?.title || (account.value ? "请选择已核实发布的作品。" : "请先在上方选择视频号。")));
    if (!draft.value || draft.value === templateText) {
      templateText = entry?.parsedCopy.comment || "";
      draft.value = templateText;
    }
    preview();
  }

  function listWorks() {
    if (mode !== "own") return;
    const previous = entrySelect.value;
    entries = (snapshot?.entries || []).filter(entry =>
      (!entry.suggestedWechat || entry.suggestedWechat === account.value) &&
      entry.accounts.some(a => a.name === "微信视频号" && summarizeStatus(a.status)[0] === "已发布"));
    entrySelect.replaceChildren(new Option("选择作品", ""), ...entries.map(entry => new Option(entry.title, entry.id)));
    entrySelect.value = entries.some(entry => entry.id === previous) ? previous : "";
    if (previous !== entrySelect.value || !previous) selectEntry();
  }

  function listAccounts() {
    const names = workbench?.accounts || [];
    const own = mode === "own";
    byId("talk-account-label").textContent = own ? "网页版视频号助手" : "电脑版微信";
    readClients.hidden = own;
    account.replaceChildren(new Option("选择账号", ""));
    if (!own) {
      const group = node("optgroup");
      group.label = "个人微信";
      group.append(new Option("当前微信身份", desktop));
      for (const [key, label] of clients) group.append(new Option(label, key));
      account.append(group);
    }
    const creators = node("optgroup");
    creators.label = own ? "可管理的视频号" : "需在微信内核对的视频号身份";
    creators.append(...names.map(name => new Option(name, name)));
    if (names.length) account.append(creators);
    const wanted = own ? preferred : preferredClient;
    account.value = [...account.options].some(option => option.value === wanted) ? wanted : "";
    if (wanted && !account.value && !own) viewing.reset();
    listWorks();
  }

  async function refreshClients() {
    readClients.disabled = true;
    try {
      const data = await postWorkbench("/api/workbench/clients", {});
      clients.clear();
      for (const client of data.clients) clients.set(client.key, client.label);
      if (mode === "own") return;
      listAccounts();
      sync();
      if (!clients.size) identityStatus.textContent = "未检测到微信主窗口，请打开已登录的电脑版微信再读取。";
      else if (!clients.has(account.value)) identityStatus.textContent = "找到 " + clients.size + " 个微信窗口，请选择要使用的窗口。";
    } catch (error) {
      identityStatus.textContent = error.message;
    } finally { readClients.disabled = false; }
  }

  function sync() {
    const run = workbench?.activeRun;
    const busy = pending || run?.status === "running";
    const names = workbench?.accounts || [];
    const key = JSON.stringify([mode === "own", names, snapshot?.entries.map(e => [e.id, e.suggestedWechat, e.title, e.accounts[2]?.status])]);
    if (area.dataset.options !== key) {
      area.dataset.options = key;
      listAccounts();
    }
    account.disabled = busy;
    connect.disabled = busy || !account.value;
    connect.textContent = mode === "own" ? "登录视频号助手" : mode === "browse" ? "连接并开始浏览" : "连接微信";
    for (const button of area.querySelectorAll("[data-action]")) button.disabled = busy || !account.value;
    if (timerRun && run?.id === timerRun && !busy) {
      if (run.status === "completed" && mode === "browse" && currentView() === "interaction") viewing.start();
      timerRun = null;
    }
    if (stepRun && run?.id === stepRun && !busy) {
      if (run.status === "completed") viewing.schedule();
      stepRun = null;
    }
    let label = account.value === desktop ? "当前微信身份" : account.value;
    if (clients.has(account.value)) label = "微信窗口 · " + account.value.split("-")[0];
    const sameRun = run?.action === "wechat-interact" && run.account === label &&
      (mode === "own") === ["login","check","send"].includes(run.mode);
    if (!label) identityStatus.textContent = mode === "own" && !names.length ? "在「工具」中读取微信账号。" : "选择本次互动使用的账号。";
    else if (sameRun && run.status === "running") identityStatus.textContent = "正在连接「" + label + "」…";
    else if (sameRun && run.status === "completed") identityStatus.textContent = "上次操作已完成 · " + label;
    else if (mode === "own") identityStatus.textContent = "首次登录请在 Chrome 中完成微信授权。";
    else if (clients.has(account.value)) identityStatus.textContent = "只操作所选微信窗口关联的视频号。";
    else identityStatus.textContent = account.value === desktop ? "使用当前微信身份。多开微信时，请先读取窗口。" : "以微信视频号窗口显示的身份为准，操作前将核对昵称。";
  }

  const drafts = { own: "", desktop: "" };
  function setMode(next) {
    if ((mode === "own") !== (next === "own")) {
      drafts[mode === "own" ? "own" : "desktop"] = draft.value;
      draft.value = drafts[next === "own" ? "own" : "desktop"];
      template.value = "";
      byId("talk-remove").hidden = true;
    }
    mode = next;
    for (const button of area.querySelectorAll("[data-talk]"))
      button.setAttribute("aria-pressed", String(mode === button.dataset.talk));
    byId("talk-title").textContent = instructions[mode][0];
    byId("talk-guide").textContent = instructions[mode][1];
    byId("talk-browse").hidden = mode !== "browse";
    byId("talk-native").hidden = mode === "browse" || mode === "own";
    byId("talk-own").hidden = mode !== "own";
    action("search").hidden = mode !== "author";
    action("fill").hidden = mode === "own" || mode === "browse";
    action("send").hidden = mode !== "own";
    sync();
    viewing.switchMode();
    preview();
  }

  function validText() {
    const text = comment();
    if (!text || /\{(作者|标题)\}/.test(text)) throw new Error("请填写评论，并补齐模板中的作者或标题。");
    if (text.length > 1000) throw new Error("替换后的评论超过 1000 字，请精简。");
    return text;
  }

  async function run(name) {
    if (pending) return;
    try {
      if (!account.value) throw new Error("请先选择互动账号。");
      const payload = {action:name, ...identity()};
      if (["search", "fill"].includes(name)) {
        payload.author = author.value.trim();
        if (!payload.author) throw new Error("请填写视频作者。");
      }
      if (["check", "send"].includes(name)) {
        if (!selected() || !account.value) throw new Error("请选择作品和账号，如缺少账号请先读取微信账号。");
        Object.assign(payload, {entryId:entrySelect.value, account:account.value, replyTo:reply.value.trim()});
      }
      if (name === "send" || name === "fill") payload.text = validText();
      if (name === "send") {
        const target = payload.replyTo ? "\n回复「" + payload.replyTo + "」" : "";
        if (!window.confirm("用「" + payload.account + "」在《" + selected().title + "》下发表以下评论？" + target + "\n\n" + payload.text)) return;
        payload.confirmed = true;
      }
      pending = true;
      sync();
      const result = await postWorkbench("/api/workbench/interact", payload);
      if (name === "open" && mode === "browse") timerRun = result.id;
      if (name === "next" || name === "previous") stepRun = result.id;
      feedback("请查看上方任务进度。");
      await fetchWorkbenchStatus();
    } catch (error) { feedback(error.message); }
    finally { pending = false; sync(); }
  }

  area.querySelectorAll("[data-talk]").forEach(button => button.onclick = () => setMode(button.dataset.talk));
  area.querySelectorAll("[data-action]").forEach(button => button.onclick = () => run(button.dataset.action));
  connect.onclick = () => run(mode === "own" ? "login" : "open");
  readClients.onclick = refreshClients;
  reminder.onchange = save;
  entrySelect.onchange = selectEntry;
  account.onchange = () => {
    viewing.reset();
    if (mode === "own") preferred = account.value;
    else preferredClient = account.value;
    reply.value = "";
    entrySelect.value = "";
    listWorks();
    sync();
    preview();
    save();
  };
  author.oninput = draft.oninput = preview;
  template.onchange = () => {
    if (template.value) draft.value = template.value;
    byId("talk-remove").hidden = !template.value;
    preview();
  };
  byId("talk-favorite").onclick = () => {
    const name = author.value.trim();
    if (!name) return feedback("请先输入作者昵称。");
    if (authors.has(name)) authors.delete(name);
    else authors.add(name);
    renderPreferences();
    save();
  };
  byId("talk-save").onclick = () => {
    const text = draft.value.trim();
    if (!text) return feedback("请先填写草稿。");
    templates.add(text);
    renderPreferences();
    template.value = text;
    byId("talk-remove").hidden = false;
    feedback("已保存到这个浏览器的常用模板。");
    save();
  };
  byId("talk-remove").onclick = () => {
    templates.delete(template.value);
    renderPreferences();
    save();
  };
  byId("talk-copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(validText());
      feedback("已复制评论。");
    } catch (error) { feedback(error.message); }
  };
  document.addEventListener("workbench-update", sync);
  document.addEventListener("comment-entry", event => {
    setMode("own");
    const entry = snapshot.entries.find(item => item.id === event.detail);
    account.value = entry?.suggestedWechat || "";
    preferred = account.value;
    listWorks();
    entrySelect.value = event.detail;
    selectEntry();
    sync();
  });
  renderPreferences();
  sync();
  setMode("browse");
  if (currentView() === "interaction" && /^\d+-\d+--?\d+$/.test(preferredClient)) refreshClients();
})();
