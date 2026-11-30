// Folding a CapCom panel block to one line (Board, Worktrees, Jira): the chevron title, and the layout resize that does it.

import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run } from "herdr";

export const SHUT_PX = 38;

export const loadFold = (name) => {
  try {
    return localStorage.getItem(`${name}.collapsed`) === "1";
  } catch (_e) {
    return false;
  }
};

// Shrinks the block `id` to one line, or gives it back its `weight`; `save` also remembers the choice.
export function setFold(name, id, weight, on, save = true) {
  if (save) {
    try {
      localStorage.setItem(`${name}.collapsed`, on ? "1" : "0");
    } catch (_e) {}
  }
  run("layout.resize", on ? { id, px: SHUT_PX } : { id, weight });
}

// The title row part: a chevron and the title; click to fold or unfold. `extra` shows beside it when folded.
export function foldTitle(name, title, shut, t, toggle, extra) {
  return h_flex().id(`${name}-fold`).gap(6).items_center().flex_1().min_w(0).cursor_pointer()
    .tooltip(shut ? `Show ${title}` : `Hide ${title}`)
    .on_click((_e, cx) => toggle(cx))
    .child(div().w(10).flex_none().text_size(10).text_color(t.dim).child(shut ? "▸" : "▾"))
    .child(div().flex_none().text_size(13).font_semibold().text_color(t.foreground).child(title))
    .child(div().min_w(0).truncate().text_size(11).text_color(t.dim).child(shut ? extra ?? "" : ""));
}

export const foldedRoot = (id, t, title) => h_flex().id(id).size_full().px(10).items_center().bg(t.surface).child(title);
