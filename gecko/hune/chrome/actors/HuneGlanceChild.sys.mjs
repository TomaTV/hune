// SPDX-License-Identifier: MPL-2.0
//
// Glance, in the page: a link clicked with the Glance modifier (Alt by
// default, pref hune.glance.modifier: "alt", "ctrl-alt" or "off") is not
// followed; its address goes to the window, which shows it in a floating
// card (browser-features/chrome/common/hune-glance). Shift+click and
// Ctrl+click keep their usual meaning (new window, new tab).

const MODIFIER_PREF = "hune.glance.modifier";

function wanted(e, modifier) {
  if (modifier === "alt") {
    return e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey;
  }
  if (modifier === "ctrl-alt") {
    return e.altKey && (e.ctrlKey || e.metaKey) && !e.shiftKey;
  }
  return false;
}

export class HuneGlanceChild extends JSWindowActorChild {
  handleEvent(e) {
    if (e.type !== "click" || e.button !== 0 || e.defaultPrevented) return;
    const modifier = Services.prefs.getStringPref(MODIFIER_PREF, "alt");
    if (!wanted(e, modifier)) return;
    let node = e.composedTarget ?? e.originalTarget ?? e.target;
    while (node && !(node.nodeType === 1 && node.localName === "a" && node.href)) {
      node = node.flattenedTreeParentNode ?? node.parentNode;
    }
    const url = node ? String(node.href) : "";
    if (!url || !/^https?:/i.test(url)) return;
    e.preventDefault();
    e.stopPropagation();
    this.sendAsyncMessage("HuneGlance:Open", { url });
  }
}
