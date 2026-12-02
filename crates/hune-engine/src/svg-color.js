// Inline <svg> icons drawn with `currentColor`, a webcompat intervention for
// Servo 0.8.0 (docs/research/15-site-compatibility.md, 3.2). Servo renders
// each inline <svg> as a separate image, which does not inherit the page's
// `color`: copy the computed colour onto every outermost <svg>. Remove it
// when Servo renders SVG natively.
(() => {
  const pending = new Set();
  let scheduled = false;
  const paint = () => {
    scheduled = false;
    for (const svg of pending) {
      if (!svg.isConnected || svg.parentElement?.closest("svg")) continue;
      const color = getComputedStyle(svg).color;
      if (svg.getAttribute("color") !== color) svg.setAttribute("color", color);
    }
    pending.clear();
  };
  const add = (node) => {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.localName === "svg") pending.add(node);
    for (const svg of node.getElementsByTagName("svg")) pending.add(svg);
    if (pending.size && !scheduled) {
      scheduled = true;
      requestAnimationFrame(paint);
    }
  };
  new MutationObserver((records) => {
    for (const record of records) for (const node of record.addedNodes) add(node);
  }).observe(document, { childList: true, subtree: true });
  add(document.documentElement);
  addEventListener("load", () => add(document.documentElement), { once: true });
})();
