// The Jira tickets assigned to you, beside the CAPCOM board. Reads jira-me.json, which `capcom-jira-me` writes
// (it asks Claude's Atlassian connector). Fetches when the pane opens (if the file is over 5 minutes old) and every
// 5 minutes while it is open, so closing the pane stops it.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, HoverCard } from "gpui-base";
import { run, theme, home, readTextFile, spaces, exec, shared, setShared, layout } from "herdr";
import { capcom, openUrl, SH, dotColor, short, prDo, prDetails } from "./pr-details.js";
import { loadFold, setFold, foldTitle, foldedRoot } from "./fold.js";

const FETCH_MS = 5 * 60 * 1000;
const RELOAD_MS = 30 * 1000;
const WATCH_MS = 2 * 1000;
const IDLE_MS = 3 * 60 * 1000;
const COLOR = { progress: "#6cb6ff", review: "#c792ea", blocked: "#ff6b6b", todo: "#7c8493", other: "#9aa1ad" };
const RANK = { progress: 0, review: 1, blocked: 2, todo: 3, other: 4 };
const TASK_COLOR = { todo: "#7c8493", implementing: "#f0b429", done: "#22c55e", dropped: "#5c6370" };
const BOARD = "#c792ea";

const kindOf = (i) => {
  const s = i.status.toLowerCase();
  if (s.includes("block")) return "blocked";
  if (s.includes("review")) return "review";
  if (i.statusCategory === "In Progress") return "progress";
  if (i.statusCategory === "To Do") return "todo";
  return "other";
};

const findNode = (node, id) => {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
};

const ago = (iso) => {
  if (!iso) return "never";
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};

export default class CapcomJira extends View {
  init(_props, cx) {
    this.folded = loadFold("jira");
    if (this.folded) setFold("jira", "jira", 2, true, false);
    this.issues = [];
    this.fetchedAt = null;
    this.stories = new Map();
    this.details = new Map();
    this.open = null;
    this.loading = false;
    this.cacheRead = false;
    this.error = null;
    this.message = null;
    this.file = `${home()}/.cache/capcom/jira-me.json`;
    this.lastClick = Date.now();
    this.wasShown = false;
    cx.timer.every(FETCH_MS, (cx) => this.live() && this.fetch(cx));
    cx.timer.every(RELOAD_MS, (cx) => this.live() && this.reload(cx));
    cx.timer.every(WATCH_MS, (cx) => this.watch(cx));
    cx.spawn(async (cx) => {
      await this.readCache();
      cx.notify();
    });
    this.watch(cx);
  }

  shown() {
    const node = findNode(layout(), "capcom-panel");
    return Boolean(node && !node.hidden);
  }

  // The CapCom panel also holds the Kanban and My Watch, so Jira pauses its fetching when idle instead of hiding the panel.
  live() {
    return this.shown() && Date.now() - this.lastClick <= IDLE_MS;
  }

  touch() {
    this.lastClick = Date.now();
  }

  // Opening the panel, or a click after 3 idle minutes, reads the file and fetches if it is stale; idle, nothing is fetched.
  watch(cx) {
    const live = this.live();
    if (live && !this.wasShown) {
      this.touch();
      cx.spawn(async (cx) => {
        await this.readCache();
        cx.notify();
        await this.loadBoards();
        cx.notify();
        if (!this.fetchedAt || Date.now() - Date.parse(this.fetchedAt) > FETCH_MS) this.fetch(cx);
      });
    }
    this.wasShown = live;
  }

  async root() {
    if (this.rootDir !== undefined) return this.rootDir;
    try {
      this.rootDir = JSON.parse(await readTextFile(`${home()}/.claude/settings.json`))["env"]?.CAPCOM_ROOT ?? null;
    } catch (_e) {
      this.rootDir = null;
    }
    return this.rootDir;
  }

  async json(args) {
    const root = await this.root();
    const r = await capcom(root ? [...args, "--root", root] : args, { timeout: 60000 });
    if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").pop() || `capcom exited ${r.code}`);
    return JSON.parse(r.stdout);
  }

  async readCache() {
    try {
      const data = JSON.parse(await readTextFile(this.file));
      this.issues = data.issues ?? [];
      this.fetchedAt = data.fetchedAt ?? null;
    } catch (_e) {
      // no file yet
    }
    this.cacheRead = true;
  }

  async loadBoards() {
    try {
      this.stories = new Map((await this.json(["list"])).map((s) => [s.key, s]));
      for (const i of this.issues) {
        if (!this.stories.has(i.key)) {
          this.details.delete(i.key);
          continue;
        }
        const [board, ready] = await Promise.all([this.json(["show", i.key]), this.json(["ready", i.key]).catch(() => [])]);
        this.details.set(i.key, { board, ready: new Set((ready.ready ?? []).map((x) => x.id ?? x)) });
      }
    } catch (_e) {
      // the board tags are optional
    }
  }

  reload(cx) {
    cx.spawn(async (cx) => {
      await this.readCache();
      cx.notify();
      await this.loadBoards();
      cx.notify();
    });
  }

  fetch(cx) {
    if (this.loading) return;
    this.loading = true;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await exec(SH[0], [...SH.slice(1), "capcom-jira-me"], { timeout: 180000 });
        if (r.code !== 0 && r.code !== 75) throw new Error((r.stderr || r.stdout).trim().split("\n").pop() || `capcom-jira-me exited ${r.code}`);
        await this.readCache();
        cx.notify();
        await this.loadBoards();
      } catch (e) {
        this.error = String(e?.message ?? e);
      }
      this.loading = false;
      cx.notify();
    });
  }

  moveTo(cx, i, status) {
    this.moving = i.key;
    this.say(cx, `${i.key} → ${status}…`);
    cx.spawn(async (cx) => {
      try {
        const r = await exec(SH[0], [...SH.slice(1), "capcom-jira-move", i.key, status], { timeout: 120000 });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").pop() || `capcom-jira-move exited ${r.code}`);
        this.say(cx, `${i.key} is now ${r.stdout.trim() || status}`);
        this.moving = null;
        this.fetch(cx);
      } catch (e) {
        this.moving = null;
        this.say(cx, String(e?.message ?? e), false);
      }
    });
  }


  toggleFold(cx) {
    this.folded = !this.folded;
    setFold("jira", "jira", 2, this.folded);
    cx.notify();
  }

  say(cx, text, ok = true) {
    this.message = { text, ok };
    cx.notify();
    cx.timer.after(2500, (cx) => {
      if (this.message?.text === text) {
        this.message = null;
        cx.notify();
      }
    });
  }

  copy(cx, what, text) {
    this.touch();
    cx.write_to_clipboard(text);
    this.say(cx, `Copied ${what}`);
  }

  start(cx, key, skill, task, folder) {
    this.touch();
    const argv = ["claude", `/${skill} ${key}${task ? ` ${task.id}` : ""}`];
    const name = `${key} ${skill === "story-plan" ? "plan" : skill === "story-review" ? "review" : "impl"}`;
    const dir = task?.folder || folder;
    if (!dir) run("tab.new", { name, argv });
    else {
      const mine = spaces().find((s) => !s.machine && s.folder && (s.folder === dir || s.folder.startsWith(`${dir}/`)));
      if (mine) {
        run("space.select", { id: mine.id });
        run("tab.new", { space: mine.id, name, folder: dir, argv });
      } else run("space.new", { folder: dir, argv });
    }
    this.say(cx, `${skill} ${key} starting in a new tab`);
  }

  // The skills that make sense for this ticket now, the first being the main one.
  actions(i) {
    const d = this.details.get(i.key);
    if (!this.stories.has(i.key)) {
      return [
        { label: "Plan", full: "Plan the story", cmd: `/story-plan ${i.key}`, go: (cx) => this.start(cx, i.key, "story-plan") },
        { label: "Fix", full: "Implement directly (small bug or change)", cmd: `/story-implement-task ${i.key}`, go: (cx) => this.start(cx, i.key, "story-implement-task"), minor: true },
      ];
    }
    const out = [];
    const tasks = d?.board?.tasks ?? [];
    const finished = tasks.length > 0 && tasks.every((x) => x.status === "done" || x.status === "dropped") && tasks.some((x) => x.status === "done");
    const next = tasks.find((x) => x.status === "implementing") ?? tasks.find((x) => (x.status === "todo" || x.status === "planned") && d?.ready.has(x.id));
    if (finished) out.push({ label: "Review", full: "Review the story", cmd: `/story-review ${i.key}`, go: (cx) => this.start(cx, i.key, "story-review") });
    if (next) {
      const resume = next.status === "implementing";
      out.push({ label: `${resume ? "Resume" : "Do"} ${next.id}`, full: `${resume ? "Resume" : "Implement"} ${next.id}`, cmd: `/story-implement-task ${i.key} ${next.id}`, go: (cx) => this.start(cx, i.key, "story-implement-task", next) });
    }
    out.push({ label: "Plan", full: "Re-plan the story", cmd: `/story-plan ${i.key}`, go: (cx) => this.start(cx, i.key, "story-plan"), minor: true });
    return out;
  }

  change(cx, action, url, on) {
    this.touch();
    cx.spawn(async (cx) => {
      await prDo(action, url, on);
      setShared("capcom.refresh", Date.now());
      cx.notify();
    });
  }

  // Every PR of the ticket's tasks (from My Watch's data when it has the PR, else from the board), plus any My Watch
  // PR whose title or branch names the ticket, which covers tickets worked without a board.
  prsOf(i) {
    const known = new Map();
    const watch = shared("capcom.prs");
    for (const [merged, group] of [[false, watch?.open ?? []], [true, watch?.merged ?? []]]) for (const pr of group) known.set(pr.url, { pr, merged });
    const seen = new Set();
    const out = [];
    for (const task of this.details.get(i.key)?.board?.tasks ?? []) {
      for (const p of task.prs ?? []) {
        if (seen.has(p.url)) continue;
        seen.add(p.url);
        const merged = p.state === "merged";
        out.push(known.get(p.url) ?? {
          merged,
          pr: { url: p.url, repo: p.repo, number: p.url.split("/").pop(), title: `${task.id}: ${task.title}`, draft: p.state === "draft", ci: "none", rail: [], checks: [] },
        });
      }
    }
    const mentions = new RegExp(`(^|[^A-Za-z0-9])${i.key}([^0-9]|$)`, "i");
    for (const [url, entry] of known) {
      if (!seen.has(url) && (mentions.test(entry.pr.title ?? "") || mentions.test(entry.pr.branch ?? ""))) {
        seen.add(url);
        out.push(entry);
      }
    }
    for (const p of i.prs ?? []) {
      if (seen.has(p.url)) continue;
      seen.add(p.url);
      const merged = p.state === "merged";
      out.push(known.get(p.url) ?? {
        merged,
        pr: { url: p.url, repo: p.repo, number: p.number, title: p.title, draft: p.draft && p.state === "open", closed: p.state === "closed", ci: "none", rail: [], checks: [] },
      });
    }
    const rank = ({ pr, merged }) => (merged ? 1 : pr.closed ? 2 : 0);
    return out.sort((x, y) => rank(x) - rank(y));
  }

  // One icon per PR, coloured by CI (purple once merged). Hover shows the same card as an agent's PR icon.
  prIcons(i, t, mine) {
    return h_flex().gap(2).flex_wrap().items_center()
      .children(mine.map(({ pr, merged }) => {
        const trigger = div().id(`pri-${i.key}-${pr.url}`).p(2).rounded(4).cursor_pointer()
          .hover((s) => s.bg(t.selected))
          .on_mouse_down("left", (_e, cx) => {
            this.touch();
            cx.stop_propagation();
          })
          .on_click((_e, cx) => {
            cx.stop_propagation();
            openUrl(pr.url);
          })
          .child(svg("mods/workspace-chrome/git-compare.svg").size(13).flex_none().text_color(dotColor(pr, merged, t)));
        const card = v_flex().w(300).gap(4).p(10).rounded(8).bg(t.popover).border(1).border_color(t.border).text_size(12)
          .child(div().font_semibold().text_color(t.foreground).child(pr.title))
          .child(div().text_size(11).text_color(t.muted).child(`${short(pr.repo)}#${pr.number}${pr.draft ? " · draft" : merged ? " · merged" : pr.closed ? " · closed" : ""}`))
          .when(!merged && !pr.closed, (el) => el.child(prDetails(pr, t, (cx, action, url, on) => this.change(cx, action, url, on), false)));
        return HoverCard.new(`prc-${i.key}-${pr.url}`).open_delay(150).trigger(trigger).content(card);
      }));
  }

  chip(id, label, tip, onClick, t) {
    return div().id(id).flex_none().px(6).py(2).rounded(4).bg(t.hover).text_size(11).text_color(t.muted)
      .cursor_pointer().hover((s) => s.bg(t.selected).text_color(t.foreground)).tooltip(tip)
      .on_mouse_down("left", (_e, cx) => {
        this.touch();
        cx.stop_propagation();
      })
      .on_click((_e, cx) => {
        cx.stop_propagation();
        onClick(cx);
      })
      .child(label);
  }

  line(id, label, value, onClick, t, accent) {
    return h_flex().id(id).gap(10).px(8).py(5).rounded(5).items_center().cursor_pointer()
      .hover((s) => s.bg(t.hover)).text_color(accent ?? t.foreground).text_size(12)
      .on_click((_e, cx) => {
        this.touch();
        onClick(cx);
      })
      .child(div().flex_1().min_w(0).truncate().child(label))
      .child(div().flex_none().max_w(190).truncate().text_size(11).text_color(t.dim).child(value));
  }

  heading(label, t) {
    return div().px(8).pt(8).pb(2).text_size(10).font_semibold().text_color(t.dim).child(label);
  }

  details_panel(i, t) {
    const d = this.details.get(i.key);
    const tasks = d?.board?.tasks ?? [];
    const acts = this.actions(i);
    const counts = Object.keys(TASK_COLOR).map((s) => [s, tasks.filter((x) => x.status === s).length]).filter(([, n]) => n);
    return v_flex().gap(2).pb(6).border_t(1).border_color(t.border)
      .child(
        v_flex().gap(5).px(10).py(8)
          .child(div().text_size(10).font_semibold().text_color(t.dim).child(`${i.type.toUpperCase()}${i.priority ? ` · ${i.priority.toUpperCase()}` : ""} · UPDATED ${ago(i.updated).toUpperCase()}`))
          .when(tasks.length > 0, (el) =>
            el.child(h_flex().gap(3).children(tasks.map((x) => div().flex_1().h(6).rounded(3).bg(TASK_COLOR[x.status] ?? TASK_COLOR.todo))))
              .child(div().text_size(11).text_color(t.muted).child(counts.map(([s, n]) => `${n} ${s}`).join(" · ")))),
      )
      .child(this.heading("COPY", t))
      .child(this.line(`cp-id-${i.key}`, "Copy ID", i.key, (cx) => this.copy(cx, i.key, i.key), t))
      .child(this.line(`cp-url-${i.key}`, "Copy URL", i.url.replace(/^https?:\/\//, ""), (cx) => this.copy(cx, "the URL", i.url), t))
      .child(this.line(`cp-title-${i.key}`, "Copy ID and title", `${i.key}: ${i.summary}`, (cx) => this.copy(cx, "ID and title", `${i.key}: ${i.summary}`), t))
      .child(this.heading("OPEN", t))
      .child(this.line(`open-${i.key}`, "Open in Jira", "↗", () => openUrl(i.url), t))
      .child(this.heading("MOVE IN JIRA", t))
      .children(
        ["In Progress", "In Review", "Done"].filter((x) => x.toLowerCase() !== i.status.toLowerCase()).map((x) =>
          this.line(`mv-${i.key}-${x}`, `Move to ${x}`, this.moving === i.key ? "working…" : "", (cx) => this.moving ? this.say(cx, "A move is already running", false) : this.moveTo(cx, i, x), t, x === "Done" ? "#22c55e" : undefined)),
      )
      .child(this.heading("START IN A NEW TAB", t))
      .children(acts.map((a, n) => this.line(`go-${i.key}-${n}`, `▶ ${a.full}`, a.cmd, a.go, t, n === 0 && !a.minor ? "#9fc8ff" : undefined)));
  }

  card(i, color, t) {
    const open = this.open === i.key;
    const story = this.stories.get(i.key);
    const d = this.details.get(i.key);
    const tasks = d?.board?.tasks ?? [];
    const done = tasks.filter((x) => x.status === "done").length;
    const main = this.actions(i).find((a) => !a.minor);
    const prs = this.prsOf(i);
    return v_flex().id(`jira-${i.key}`).rounded(6).bg(t.raised).border(1).border_color(open ? color : t.border)
      .hover((s) => s.bg(t.hover)).cursor_pointer()
      .on_click((_e, cx) => {
        this.touch();
        this.open = open ? null : i.key;
        cx.notify();
      })
      .child(
        v_flex().gap(4).px(10).py(7)
          .child(
            h_flex().gap(8).items_start()
              .child(div().flex_none().pt(1).text_size(11).font_semibold().text_color(color).child(i.key))
              .child(div().flex_1().min_w(0).text_size(12).text_color(t.foreground).child(i.summary)),
          )
          .child(
            h_flex().gap(6).items_center().text_size(11).text_color(t.muted)
              .child(div().child(i.type))
              .when(Boolean(story), (el) => el.child(div().px(5).rounded(4).border(1).border_color(t.border).text_color(BOARD).child(tasks.length ? `CapCom ${done}/${tasks.length}` : "CapCom")))
              .child(div().flex_1())
              .child(this.chip(`id-${i.key}`, "ID", "Copy the ticket ID", (cx) => this.copy(cx, i.key, i.key), t))
              .child(this.chip(`url-${i.key}`, "URL", "Copy the ticket URL", (cx) => this.copy(cx, "the URL", i.url), t))
              .child(this.chip(`web-${i.key}`, "↗", "Open in Jira", () => openUrl(i.url), t))
              .when(Boolean(main), (el) => el.child(this.chip(`main-${i.key}`, `▶ ${main.label}`, `${main.full}: ${main.cmd}`, main.go, t))),
          )
          .when(prs.length > 0, (el) => el.child(this.prIcons(i, t, prs))),
      )
      .when(open, (el) => el.child(this.details_panel(i, t)));
  }

  section(name, kind, issues, t) {
    return v_flex().id(`js-${name}`).gap(5)
      .child(
        h_flex().gap(6).px(6).py(4).items_center()
          .child(div().size(8).rounded(4).flex_none().bg(COLOR[kind]))
          .child(div().text_size(11).font_semibold().text_color(COLOR[kind]).child(name.toUpperCase()))
          .child(div().text_size(11).text_color(t.dim).child(String(issues.length))),
      )
      .child(v_flex().gap(5).px(4).pb(8).children(issues.map((i) => this.card(i, COLOR[kind], t))));
  }

  render(_cx) {
    const t = theme();
    if (this.folded) return foldedRoot("jira-root", t, foldTitle("jira", "JIRA · ME", true, t, (cx) => this.toggleFold(cx), `${this.issues.length} open`));
    const groups = new Map();
    for (const i of this.issues) {
      const g = groups.get(i.status) ?? { kind: kindOf(i), issues: [] };
      g.issues.push(i);
      groups.set(i.status, g);
    }
    const ordered = [...groups].sort(([a, x], [b, y]) => RANK[x.kind] - RANK[y.kind] || a.localeCompare(b));
    const status = this.error
      ? div().px(10).py(4).text_size(11).text_color("#ff1f1f").child(this.error)
      : this.message
        ? div().px(10).py(4).text_size(11).text_color(this.message.ok ? "#22c55e" : "#ffb000").child(this.message.text)
        : null;
    return v_flex().id("jira-root").size_full().bg(t.surface)
      .on_mouse_down("left", () => this.touch())
      .child(
        h_flex().gap(6).px(10).pt(10).pb(6).items_center().flex_none()
          .child(foldTitle("jira", "JIRA · ME", false, t, (cx) => this.toggleFold(cx)))
          .child(div().text_size(11).text_color(t.dim).child(`${this.issues.length} open`))
          .child(div().text_size(11).text_color(t.dim).child(this.loading ? "updating…" : ago(this.fetchedAt)))
          .child(
            div().id("jira-refresh").px(6).py(2).rounded(4).text_size(11).text_color(t.muted).cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Ask Jira again (about 15 seconds)")
              .on_click((_e, cx) => {
                this.touch();
                this.fetch(cx);
              }).child("↻"),
          ),
      )
      .when(Boolean(status), (el) => el.child(status))
      .child(
        v_flex().id("jira-sections").flex_1().min_h(0).gap(4).px(6).pb(10).overflow_y_scrollbar().children(
          ordered.length
            ? ordered.map(([name, g]) => this.section(name, g.kind, g.issues, t))
            : [div().px(10).py(8).text_size(12).text_color(t.muted).child(this.loading ? "Asking Jira…" : !this.cacheRead ? "Loading…" : this.fetchedAt ? "No open tickets assigned to you" : "Nothing yet. Press ↻ to fetch your tickets.")],
        ),
      );
  }
}
