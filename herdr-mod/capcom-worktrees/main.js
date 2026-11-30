// Git worktrees of your repos under ~/code, with the open PRs in My Watch that belong to each, and a delete button.
// Lists with `capcom-worktrees list`; a delete asks twice (click, then click again) and keeps the branch.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, theme, shared, layout } from "herdr";
import { SH, openUrl, dotColor } from "./pr-details.js";
import { loadFold, setFold, foldTitle, foldedRoot } from "./fold.js";

const EVERY_MS = 30 * 1000;
const ARM_MS = 4000;

const findNode = (node, id) => {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
};

const sh = (args, options) => exec(SH[0], [...SH.slice(1), ...args], options);

export default class CapcomWorktrees extends View {
  init(_props, cx) {
    this.folded = loadFold("worktrees");
    if (this.folded) setFold("worktrees", "worktrees", 2, true, false);
    this.trees = [];
    this.loaded = false;
    this.loading = false;
    this.error = null;
    this.message = null;
    this.armed = null;
    this.removing = new Set();
    cx.timer.every(EVERY_MS, (cx) => this.shown() && this.refresh(cx));
    cx.timer.every(2000, (cx) => {
      const live = this.shown();
      if (live && !this.wasShown) this.refresh(cx);
      this.wasShown = live;
    });
    this.refresh(cx);
  }

  shown() {
    const node = findNode(layout(), "capcom-panel");
    return Boolean(node && !node.hidden);
  }

  refresh(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await sh(["capcom-worktrees", "list"], { timeout: 60000 });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").pop() || `capcom-worktrees exited ${r.code}`);
        this.trees = r.stdout.split("\n").filter(Boolean).map((line) => {
          const [repo, path, branch, locked, changed, ahead] = line.split("\t");
          return { repo, path, branch, locked: locked === "1", changed: Number(changed), ahead: Number(ahead) };
        });
        this.error = null;
      } catch (e) {
        this.error = String(e?.message ?? e);
      }
      this.loaded = true;
      this.loading = false;
      cx.notify();
    });
  }

  // The PRs in My Watch (open and watched) whose repo name and branch match the worktree.
  prsOf(tree) {
    const watch = shared("capcom.prs");
    return [...(watch?.open ?? []), ...(watch?.watching ?? [])].filter((p) => p.branch === tree.branch && p.repo.split("/").pop() === tree.repo);
  }


  toggleFold(cx) {
    this.folded = !this.folded;
    setFold("worktrees", "worktrees", 2, this.folded);
    cx.notify();
  }

  say(cx, text, ok = true) {
    this.message = { text, ok };
    cx.notify();
    cx.timer.after(3500, (cx) => {
      if (this.message?.text === text) {
        this.message = null;
        cx.notify();
      }
    });
  }

  remove(cx, tree) {
    this.armed = null;
    this.removing.add(tree.path);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await sh(["capcom-worktrees", "remove", tree.repo, tree.path], { timeout: 120000 });
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").pop() || `exit ${r.code}`);
        this.say(cx, `Removed ${tree.branch}`);
      } catch (e) {
        this.say(cx, String(e?.message ?? e), false);
      }
      this.removing.delete(tree.path);
      this.refresh(cx);
    });
  }

  arm(cx, tree) {
    this.armed = tree.path;
    cx.notify();
    cx.timer.after(ARM_MS, (cx) => {
      if (this.armed === tree.path) {
        this.armed = null;
        cx.notify();
      }
    });
  }

  badge(text, color, t) {
    return div().flex_none().px(5).rounded(4).border(1).border_color(t.border).text_size(10).text_color(color).child(text);
  }

  row(tree, t) {
    const prs = this.prsOf(tree);
    const armed = this.armed === tree.path;
    const busy = this.removing.has(tree.path);
    const risky = tree.changed > 0 || tree.ahead !== 0;
    const label = busy ? "…" : armed ? (risky ? "Discard?" : "Delete?") : "✕";
    return v_flex().id(`wt-${tree.path}`).gap(4).px(10).py(6).rounded(6).bg(t.raised).border(1).border_color(armed ? "#ff1f1f" : t.border)
      .child(
        h_flex().gap(6).items_center()
          .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).tooltip(tree.path).child(tree.branch || tree.path.split("/").pop()))
          .child(
            div().id(`wt-del-${tree.path}`).flex_none().px(6).py(2).rounded(4).text_size(11).cursor_pointer()
              .text_color(armed ? "#ffffff" : t.muted).bg(armed ? "#c0262d" : t.hover)
              .hover((s) => s.text_color(armed ? "#ffffff" : "#ff6b6b"))
              .tooltip(armed ? "Click again to remove this worktree (the branch is kept)" : "Remove this worktree")
              .on_click((_e, cx) => {
                if (busy) return;
                if (armed) this.remove(cx, tree);
                else this.arm(cx, tree);
              })
              .child(label),
          ),
      )
      .child(
        h_flex().gap(5).items_center().flex_wrap()
          .when(tree.locked, (el) => el.child(this.badge("locked", "#ffb000", t)))
          .when(tree.changed > 0, (el) => el.child(this.badge(`${tree.changed} changed`, "#ff6b6b", t)))
          .when(tree.ahead > 0, (el) => el.child(this.badge(`${tree.ahead} unpushed`, "#ff6b6b", t)))
          .when(tree.ahead < 0, (el) => el.child(this.badge("not pushed", "#ffb000", t)))
          .when(prs.length === 0, (el) => el.child(div().text_size(11).text_color(t.dim).child("no PR in My Watch")))
          .children(prs.map((pr) =>
            h_flex().id(`wt-pr-${tree.path}-${pr.url}`).gap(4).items_center().px(4).rounded(4).cursor_pointer()
              .hover((s) => s.bg(t.hover)).tooltip(pr.title)
              .on_click((_e, cx) => {
                cx.stop_propagation();
                openUrl(pr.url);
              })
              .child(svg("mods/workspace-chrome/git-compare.svg").size(12).flex_none().text_color(dotColor(pr, false, t)))
              .child(div().text_size(11).text_color(t.muted).child(`#${pr.number}${pr.draft ? " draft" : ""}`)))),
      );
  }

  render(_cx) {
    const t = theme();
    if (this.folded) return foldedRoot("wt-root", t, foldTitle("worktrees", "WORKTREES", true, t, (cx) => this.toggleFold(cx), `${this.trees.length}`));
    const repos = new Map();
    for (const tree of this.trees) repos.set(tree.repo, [...(repos.get(tree.repo) ?? []), tree]);
    for (const list of repos.values()) list.sort((a, b) => this.prsOf(a).length - this.prsOf(b).length || a.branch.localeCompare(b.branch));
    const status = this.error
      ? div().px(10).py(4).text_size(11).text_color("#ff1f1f").child(this.error)
      : this.message
        ? div().px(10).py(4).text_size(11).text_color(this.message.ok ? "#22c55e" : "#ffb000").child(this.message.text)
        : null;
    return v_flex().id("wt-root").size_full().bg(t.surface)
      .child(
        h_flex().gap(6).px(10).pt(10).pb(6).items_center().flex_none()
          .child(foldTitle("worktrees", "WORKTREES", false, t, (cx) => this.toggleFold(cx)))
          .child(div().text_size(11).text_color(t.dim).child(`${this.trees.length}`))
          .child(div().flex_1())
          .child(
            div().id("wt-refresh").px(6).py(2).rounded(4).text_size(11).text_color(t.muted).cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("List the worktrees again")
              .on_click((_e, cx) => this.refresh(cx)).child(this.loading ? "…" : "↻"),
          ),
      )
      .when(Boolean(status), (el) => el.child(status))
      .child(
        v_flex().id("wt-list").flex_1().min_h(0).gap(4).px(6).pb(10).overflow_y_scrollbar().children(
          repos.size
            ? [...repos].map(([repo, list]) =>
                v_flex().id(`wt-repo-${repo}`).gap(5)
                  .child(h_flex().gap(6).px(6).pt(4).items_center()
                    .child(div().text_size(11).font_semibold().text_color(t.muted).child(repo.toUpperCase()))
                    .child(div().text_size(11).text_color(t.dim).child(String(list.length))))
                  .child(v_flex().gap(5).children(list.map((tree) => this.row(tree, t)))))
            : [div().px(10).py(8).text_size(12).text_color(t.muted).child(this.loaded ? "No worktrees" : "Loading…")],
        ),
      );
  }
}
