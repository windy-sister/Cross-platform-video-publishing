"use strict";

function setupViewing({identity, authors, openComment, adopt, mode, entry}) {
  const element = name => byId("view-" + name);
  const source = element("source");
  const style = element("style");
  const minutes = byId("talk-reminder");
  const pause = element("pause");
  const end = byId("talk-end");
  const status = byId("talk-time");
  const optionNames = ["track", "analyze", "auto", "alert", "like"];
  const categories = {
    汽车: /汽车|试驾|续航|电车|油耗|新能源|车主|车价|SUV|驾驶/i,
    科技: /科技|芯片|手机|智能|机器人|数码|AI|编程/i,
    财经: /财经|基金|经济|市场|财报|股票|投资|金融/,
    测评: /测评|实测|对比|评测|试驾|体验/,
    科普: /科普|知识|原理|为什么|揭秘|解析/,
    热点: /热点|热搜|最新|突发|刚刚|新闻/,
    经验分享: /经验|分享|避坑|技巧|教程|攻略|心得/,
  };
  const types = ["测评", "科普", "热点", "经验分享"];
  const elapsed = ms => {
    const sec = Math.floor(ms / 1000);
    return String(Math.floor(sec / 60)).padStart(2,"0") + ":" + String(sec % 60).padStart(2,"0");
  };
  let prefs = {};
  try { prefs = JSON.parse(localStorage.getItem("viewing-settings")) || {}; } catch {}
  const custom = new Set(prefs.custom || []);
  const interests = new Set(prefs.interests || []);
  const scores = new Map(prefs.scores || []);
  style.value = prefs.style || "讨论";
  for (const key of optionNames) element(key).checked = prefs[key] ?? true;
  let session;
  let last;
  let current;
  let loop;
  let polling;
  let revision = 0;
  let generation = 0;
  let video;
  let manual = false;
  let creating = false;

  function save() {
    for (const key of optionNames) prefs[key] = element(key).checked;
    Object.assign(prefs, {style:style.value, interests:[...interests], custom:[...custom], scores:[...scores]});
    try { localStorage.setItem("viewing-settings", JSON.stringify(prefs)); }
    catch { status.textContent = "浏览器暂时无法保存偏好。"; }
  }

  function filters() {
    for (const [key, labels] of [["topics", ["汽车","科技","财经", ...custom]], ["types", types]]) {
      element(key).replaceChildren(...labels.map(label => {
        const button = control(label, "", () => {
          if (interests.has(label)) interests.delete(label);
          else interests.add(label);
          button.setAttribute("aria-pressed", String(interests.has(label)));
          save();
          render();
        });
        button.setAttribute("aria-pressed", String(interests.has(label)));
        return button;
      }));
    }
  }

  function tags(caption) {
    if (!element("analyze").checked) return [];
    return [...Object.keys(categories), ...custom].filter(label =>
      Object.hasOwn(categories, label) ? categories[label].test(caption) : caption.includes(label));
  }

  function longStayThreshold() {
    // 微信没有提供视频时长时，按本次最近的停留时间估计，避免把久留当成完播。
    const times = [...session.items.values()].map(item => item.ms).filter(ms => ms > 0)
      .slice(-15).sort((a,b) => a - b);
    if (times.length < 3) return 20000;
    return Math.min(60000, Math.max(10000, times[Math.floor(times.length / 2)] * 1.5));
  }

  function high(item) {
    return item.finished || item.visits > 1 ||
      item.ms >= (item.duration ? item.duration * 1000 : item.longStay);
  }

  function interested(item) {
    return item.mark ?? Boolean(high(item) || (item.duration && item.ms >= item.duration * 500));
  }

  function history() {
    const list = [...(session?.items.values() || [])].reverse();
    element("history").replaceChildren(...list.map(item =>
      node("li", "", elapsed(item.ms) + " · " + (item.author || "未知作者") + " · " +
        item.caption.slice(0,38) + (item.visits > 1 ? " · 重看" + (item.visits - 1) + "次" : "") +
        (interested(item) ? " · 感兴趣" : ""))));
  }

  function render() {
    const ranked = [...scores].filter(([,weight]) => weight > 0).sort((a,b) => b[1] - a[1]);
    element("learned").textContent = element("analyze").checked && ranked.length
      ? "常看主题 · " + ranked.slice(0,5).map(([label]) => label).join("、") : "";
    element("now").hidden = !current || Boolean(session?.issue);
    if (!session) return;
    element("elapsed").textContent = elapsed(session.ms);
    element("count").textContent = session.items.size;
    element("interest").textContent = [...session.items.values()].filter(interested).length;
    element("drafts").textContent = session.drafts;
    if (element("history").parentNode.open) history();
    if (!current) return;
    const item = current;
    element("name").textContent = item.author || "当前视频";
    element("caption").textContent = item.caption;
    const state = item.playing === false ? "已暂停播放" : item.playing === true ? "观看估时" : "停留估时";
    element("duration").textContent = element("track").checked
      ? state + " · " + elapsed(item.ms) + (item.duration ? " / " + elapsed(item.duration * 1000) : "") : "";
    element("mark").textContent = interested(item) ? "已感兴趣" : "感兴趣";
    element("mark").setAttribute("aria-pressed", String(interested(item)));
    element("finish").disabled = Boolean(item.finished);
    const notes = [];
    if (element("alert").checked && authors.has(item.author)) notes.push("收藏作者 · " + item.author);
    const matched = tags(item.caption).filter(tag => interests.has(tag) || scores.get(tag) > 0);
    if (matched.length) notes.push("符合偏好 · " + matched.join("、"));
    if (element("like").checked && interested(item) && high(item)) {
      const reason = item.finished ? "已看完" : item.visits > 1 ? "再次浏览" :
        item.duration ? "累计观看较久" : "停留较久";
      notes.push(reason + " · 喜欢这条内容？可在微信中点赞或收藏。");
    }
    element("tip").textContent = notes.join("　");
  }

  function learn() {
    if (!current || !element("analyze").checked) return;
    const weight = current.mark === false ? -1 : interested(current) ? 2 :
      current.samples >= 2 && current.visitMs < 5000 && current.playing === true ? -1 : 0;
    for (const tag of tags(current.caption)) {
      scores.set(tag, Math.min(20, Math.max(-5, (scores.get(tag) || 0) + weight)));
    }
    save();
  }

  function invalidate() {
    generation++;
    creating = false;
    element("generate").disabled = false;
    element("suggestion").hidden = true;
    element("ai-status").textContent = "";
  }

  function setSource(value) {
    invalidate();
    manual = false;
    source.value = value.slice(0,600);
  }

  async function generate() {
    const caption = source.value.trim();
    if (!caption) {
      element("ai-status").textContent = "请先读取视频或填写简介。";
      return;
    }
    if (creating) return;
    const id = ++generation;
    const owner = session;
    creating = true;
    element("generate").disabled = true;
    element("suggestion").hidden = true;
    element("ai-status").textContent = "本地模型正在生成…";
    try {
      const focus = tags(caption).filter(tag => interests.has(tag)).join("、").slice(0,100);
      const result = await postWorkbench("/api/workbench/draft", {caption, style:style.value, focus});
      if (id !== generation) return;
      element("result").textContent = result.text;
      element("suggestion").hidden = false;
      element("ai-status").textContent = "本地 AI 草稿 · 请核对内容";
      if (owner && owner === session && owner.active) {
        owner.drafts++;
        render();
      }
    } catch (error) {
      if (id === generation) element("ai-status").textContent = error.message;
    } finally {
      if (id === generation) {
        creating = false;
        element("generate").disabled = false;
      }
    }
  }

  function record(clip, now) {
    const key = JSON.stringify([clip.author, clip.caption]);
    if (current?.key !== key) {
      learn();
      current = session.items.get(key) || {...clip, key, ms:0, visits:0, longStay:longStayThreshold()};
      current.visits++;
      current.samples = 0;
      current.visitMs = 0;
      current.commentOpen = false;
      session.items.set(key, current);
      if (!manual) setSource(clip.caption);
    } else if (last && now - last < 15000 && element("track").checked &&
               current.playing !== false && clip.playing !== false) {
      current.ms += now - last;
      current.visitMs += now - last;
    }
    last = now;
    current.samples++;
    current.playing = clip.playing;
    if (clip.duration) current.duration = clip.duration;
    if (clip.commentOpen && !current.commentOpen && element("auto").checked && !manual && !creating) generate();
    current.commentOpen = clip.commentOpen;
    render();
  }

  async function read(explicit = false) {
    if (polling || mode() === "own") return;
    const ticket = revision;
    const context = identity();
    if (!context.account && !context.identity) {
      element("ai-status").textContent = "请先选择微信窗口。";
      return;
    }
    polling = true;
    element("read").disabled = true;
    try {
      const clip = await postWorkbench("/api/workbench/video", context);
      if (ticket !== revision || mode() === "own") return;
      video = clip;
      if (explicit) setSource(clip.caption);
      if (session?.active && !session.paused) {
        session.issue = "";
        record(clip, performance.now());
      }
      if (explicit) element("ai-status").textContent = "已读取 · " + (clip.author || "当前视频");
    } catch (error) {
      if (ticket !== revision) return;
      last = null;
      video = null;
      if (!manual) setSource("");
      if (session?.active) {
        session.issue = error.message;
        element("now").hidden = true;
      }
      if (explicit) element("ai-status").textContent = error.message;
    } finally {
      polling = false;
      element("read").disabled = false;
    }
  }

  function schedule() {
    clearTimeout(loop);
    if (!session?.active || session.paused) return;
    const ticket = revision;
    read().finally(() => {
      if (ticket === revision) {
        clearTimeout(loop);
        loop = setTimeout(schedule, 3500);
      }
    });
  }

  function tick() {
    if (!session?.active || session.paused) return;
    const now = performance.now();
    session.ms += now - session.tick;
    session.tick = now;
    if (session.limit && session.ms >= session.limit) {
      session.ms = session.limit;
      stop("浏览时间已到，已结束本次记录。");
      return;
    }
    status.textContent = session.issue || (session.limit ? "剩余 " + elapsed(session.limit - session.ms) : "正在记录");
    render();
  }

  function stop(message = "已结束本次记录。") {
    revision++;
    clearTimeout(loop);
    clearInterval(session?.ticker);
    if (session?.active) {
      learn();
      status.textContent = message;
      session.active = false;
    }
    pause.hidden = end.hidden = true;
    minutes.disabled = false;
    last = null;
    current = null;
    history();
    render();
  }

  function start() {
    stop();
    video = null;
    if (!manual) setSource("");
    session = {items:new Map(), ms:0, drafts:0, tick:performance.now(), active:true, limit:Number(minutes.value)*60000};
    pause.hidden = end.hidden = false;
    pause.textContent = "暂停记录";
    minutes.disabled = true;
    session.ticker = setInterval(tick,1000);
    status.textContent = "正在读取视频…";
    render();
    schedule();
  }

  function toggle() {
    if (!session?.active) return;
    revision++;
    clearTimeout(loop);
    last = null;
    session.paused = !session.paused;
    pause.textContent = session.paused ? "继续记录" : "暂停记录";
    status.textContent = session.paused ? "记录已暂停" : "正在记录";
    if (!session.paused) {
      session.tick = performance.now();
      schedule();
    }
  }

  function reset() {
    stop();
    session = null;
    video = null;
    for (const key of ["count","interest","drafts"]) element(key).textContent = "0";
    element("elapsed").textContent = "00:00";
    status.textContent = "";
    setSource("");
    history();
  }

  function switchMode() {
    const own = mode() === "own";
    if (own && session?.active) stop();
    else if (mode() !== "browse" && session?.active && !session.paused) toggle();
    element("read").hidden = own;
    element("stats").hidden = mode() !== "browse";
    if (own) setSource(entry()?.title || "");
    else if (!manual) setSource(video?.caption || "");
  }

  filters();
  render();
  end.onclick = () => stop();
  pause.onclick = toggle;
  element("history").parentNode.ontoggle = history;
  element("mark").onclick = () => {
    current.mark = !interested(current);
    render();
  };
  element("finish").onclick = () => { current.finished = true; render(); };
  element("comment").onclick = () => {
    openComment(current.author);
    setSource(current.caption);
    if (element("auto").checked) generate();
  };
  element("read").onclick = () => read(true);
  element("generate").onclick = generate;
  element("apply").onclick = () => adopt(element("result").textContent);
  source.oninput = () => { manual = Boolean(source.value); invalidate(); };
  style.onchange = () => { invalidate(); save(); };
  element("add").onclick = () => {
    const label = element("custom").value.trim();
    if (!label) return;
    if (!Object.hasOwn(categories, label)) custom.add(label);
    interests.add(label);
    element("custom").value = "";
    filters();
    save();
    render();
  };
  for (const key of optionNames) {
    element(key).onchange = () => { last = null; save(); render(); };
  }
  window.addEventListener("hashchange", () => {
    if (currentView() !== "interaction" && session?.active && !session.paused) toggle();
  });
  return {start, stop, reset, switchMode, setSource, schedule};
}
