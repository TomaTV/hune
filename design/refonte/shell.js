// Shared by every mock-up in design/refonte: theme and state from the query
// string (?theme=night&state=compact), the icon set (original line icons,
// 16 px grid, 1.5 px stroke) and the main window frame.

const params = new URLSearchParams(location.search);
const THEME = params.get("theme") === "night" ? "night" : "day";
document.documentElement.dataset.theme = THEME;
const STATE = params.get("state");

const ICONS = {
  sidebar: '<rect x="2" y="3" width="12" height="10" rx="2.5"/><path d="M6.5 3v10"/>',
  back: '<path d="M13 8H3M7 4L3 8l4 4"/>',
  fwd: '<path d="M3 8h10M9 4l4 4-4 4"/>',
  reload: '<path d="M13 8a5 5 0 1 1-1.5-3.55"/><path d="M13 2.5V5h-2.5"/>',
  lock: '<rect x="3.5" y="7" width="9" height="6.5" rx="1.8"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>',
  shield: '<path d="M8 2l5 2v3.6c0 3-2.1 5.3-5 6.4-2.9-1.1-5-3.4-5-6.4V4z"/>',
  star: '<path d="M8 2.2l1.75 3.6 3.95.55-2.86 2.77.68 3.93L8 11.2l-3.52 1.85.68-3.93L2.3 6.35l3.95-.55z"/>',
  more: '<path d="M3.5 8h.01M8 8h.01M12.5 8h.01" stroke-width="2.4"/>',
  plus: '<path d="M8 3v10M3 8h10"/>',
  minus: '<path d="M3 8h10"/>',
  x: '<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>',
  chevr: '<path d="M6 3.5L10.5 8 6 12.5"/>',
  chevd: '<path d="M3.5 6L8 10.5 12.5 6"/>',
  folder: '<path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.4 1.5h5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z"/>',
  search: '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/>',
  home: '<path d="M2.5 7.5L8 3l5.5 4.5V13a.5.5 0 0 1-.5.5H9.5V10h-3v3.5H3a.5.5 0 0 1-.5-.5z"/>',
  briefcase: '<rect x="2" y="5" width="12" height="8.5" rx="1.5"/><path d="M5.5 5V3.5h5V5M2 9h12"/>',
  book: '<path d="M8 4.5C6.5 3.3 4.5 3 2.5 3.2v9.3c2-.2 4 .1 5.5 1.3 1.5-1.2 3.5-1.5 5.5-1.3V3.2C11.5 3 9.5 3.3 8 4.5zM8 4.5v9.3"/>',
  leaf: '<path d="M3 13c0-6 3.5-9.5 10-10 0 6.5-3.5 10-10 10z"/><path d="M3 13l5.5-5.5"/>',
  music: '<path d="M6 12.5V4l7-1.5v8.5"/><circle cx="4.5" cy="12.5" r="1.5"/><circle cx="11.5" cy="11" r="1.5"/>',
  code2: '<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M6 7L4.5 8.5 6 10M10 7l1.5 1.5L10 10"/>',
  heart: '<path d="M8 13.5S2.5 10.2 2.5 6.3A2.8 2.8 0 0 1 8 5a2.8 2.8 0 0 1 5.5 1.3c0 3.9-5.5 7.2-5.5 7.2z"/>',
  pencil: '<path d="M10.5 2.5l3 3-8 8H2.5v-3z"/><path d="M9 4l3 3"/>',
  folderplus: '<path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.4 1.5h5A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z"/><path d="M8 6.5v4M6 8.5h4"/>',
  external: '<path d="M9.5 2.5h4v4M13.5 2.5L8 8"/><path d="M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3"/>',
  zoom: '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14M5 7h4M7 5v4"/>',
  clock: '<circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.5 1.5"/>',
  bookmark: '<path d="M4 2.5h8v11L8 10.5l-4 3z"/>',
  download: '<path d="M8 2.5v8M4.5 7L8 10.5 11.5 7M3 13.5h10"/>',
  key: '<circle cx="5.5" cy="10.5" r="3"/><path d="M7.6 8.4l5.9-5.9M11 5l2 2"/>',
  puzzle: '<path d="M3 5.5h3V4a1.5 1.5 0 0 1 3 0v1.5h3v3h-1.5a1.5 1.5 0 0 0 0 3H12v2.5H3z"/>',
  chip: '<rect x="4" y="4" width="8" height="8" rx="1.5"/><path d="M6.5 1.5V4M9.5 1.5V4M6.5 12v2.5M9.5 12v2.5M1.5 6.5H4M1.5 9.5H4M12 6.5h2.5M12 9.5h2.5"/>',
  sliders: '<path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6"/><circle cx="10" cy="4.5" r="1.5"/><circle cx="6" cy="11.5" r="1.5"/>',
  help: '<circle cx="8" cy="8" r="6"/><path d="M6.3 6.3a1.8 1.8 0 1 1 2.5 1.7c-.5.2-.8.6-.8 1.1v.3M8 11.3h.01"/>',
  power: '<path d="M8 2v5.5"/><path d="M4.6 4.2a5 5 0 1 0 6.8 0"/>',
  window: '<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M2 6h12"/>',
  private: '<path d="M2 8s2.2-4 6-4 6 4 6 4-2.2 4-6 4-6-4-6-4z"/><circle cx="8" cy="8" r="1.8"/><path d="M3 13L13 3"/>',
  expand: '<path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5L9 7M2.5 13.5L7 9"/>',
  print: '<path d="M4.5 6V2.5h7V6"/><rect x="2.5" y="6" width="11" height="5.5" rx="1.5"/><path d="M4.5 9.5h7v4h-7z"/>',
  mail: '<rect x="2" y="3.5" width="12" height="9" rx="2"/><path d="M2.5 4.5L8 8.5l5.5-4"/>',
  calendar: '<rect x="2.5" y="3.5" width="11" height="10" rx="2"/><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3"/>',
  note: '<path d="M4 2.5h5.5L12 5v8.5H4z"/><path d="M6 8h4M6 10.5h3"/>',
  check: '<path d="M3.5 8.5l3 3 6-7"/>',
  sun: '<circle cx="8" cy="8" r="3"/><path d="M8 1.5V3M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1"/>',
  moon: '<path d="M13 9.5A5.5 5.5 0 0 1 6.5 3a5.5 5.5 0 1 0 6.5 6.5z"/>',
  monitor: '<rect x="2" y="2.5" width="12" height="8.5" rx="1.5"/><path d="M6 14h4M8 11v3"/>',
  copy: '<rect x="5" y="5" width="8.5" height="8.5" rx="1.5"/><path d="M3 10.5V4a1.5 1.5 0 0 1 1.5-1.5H10"/>',
  eye: '<path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>',
  trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 9h5.8l.6-9"/>',
  pin: '<path d="M6 2.5h4M7 2.5v4L4.5 9h7L9 6.5v-4M8 9v4.5"/>',
  globe: '<circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c1.8 1.7 2.6 3.7 2.6 6S9.8 12.3 8 14C6.2 12.3 5.4 10.3 5.4 8S6.2 3.7 8 2z"/>',
  layers: '<path d="M8 2.5l6 3-6 3-6-3z"/><path d="M2 8.5l6 3 6-3"/>',
  audio: '<path d="M2.5 6v4h2.5L8.5 13V3L5 6z"/><path d="M11 5.5a3.5 3.5 0 0 1 0 5"/>',
  file: '<path d="M4 1.5h5.5l3 3v10H4z"/><path d="M9.5 1.5v3h3"/>',
  user: '<circle cx="8" cy="5.5" r="2.5"/><path d="M3 13.5c.8-2.4 2.7-3.5 5-3.5s4.2 1.1 5 3.5"/>',
  keyboard: '<rect x="1.5" y="4" width="13" height="8" rx="1.5"/><path d="M4 7h.01M6.5 7h.01M9 7h.01M11.5 7h.01M5 9.5h6"/>',
  palette: '<path d="M8 2a6 6 0 1 0 0 12c.9 0 1.3-.6 1.3-1.2 0-.8-.6-1-.6-1.8 0-.6.5-1 1.1-1H11a3 3 0 0 0 3-3C14 4.3 11.3 2 8 2z"/><path d="M5 7.5h.01M7 4.8h.01M10.2 5.2h.01"/>',
  code: '<path d="M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5"/>',
  info: '<circle cx="8" cy="8" r="6"/><path d="M8 7.5v3.5M8 5h.01"/>',
  import: '<path d="M8 2.5v7M5 6.5l3 3 3-3"/><path d="M2.5 10v2a1.5 1.5 0 0 0 1.5 1.5h8a1.5 1.5 0 0 0 1.5-1.5v-2"/>',
  gust: '<path d="M1.5 10c2.5-3 4.5 1 7-1.5S12.5 5 14.5 6"/>',
  compact: '<rect x="2" y="3" width="12" height="10" rx="2.5"/><path d="M5 6.5h6M5 9.5h3"/>',
  undo: '<path d="M5.5 3.5L2.5 6.5l3 3"/><path d="M2.5 6.5h7a4 4 0 0 1 0 8H7"/>',
  page: '<rect x="3" y="2" width="10" height="12" rx="2"/><path d="M5.5 5.5h5M5.5 8h5M5.5 10.5h3"/>',
  translate: '<path d="M2 4h7M5.5 2.5V4c0 3-1.5 5-3.5 6M4 6.5c.8 1.6 2.2 2.9 4 3.5"/><path d="M9 14l2.5-6 2.5 6M10 12h3"/>',
};

const HUNE_PATHS = [
  "M361.882 0.192827L373.169 3.3673C376.179 4.17065 377.967 7.26171 377.164 10.2714L344.194 133.794C344.194 133.794 324.955 205.871 403.071 230.147C406.046 231.072 407.888 234.164 407.085 237.174L406 242.184C405.197 245.193 402.059 246.951 399.009 246.321C330.018 232.06 283.945 301.471 277 322.184C276.01 325.137 272.906 326.867 269.897 326.064L261.918 323.329C258.908 322.525 257.132 319.439 257.793 316.395C267.934 269.703 252.116 210.733 202.133 193.729C199.421 192.806 197.68 190.133 198.043 187.369C198.107 186.882 198.187 186.395 198.187 185.903L198.187 182.155C198.187 181.664 198.236 181.168 198.425 180.715C199.499 178.139 202.409 176.706 205.203 177.338C303.418 199.54 331.233 95.8437 355 4.18372C355.782 1.16838 358.872 -0.610515 361.882 0.192827Z",
  "M44.3606 371.591L34.1041 367.6C31.0944 366.797 29.3058 363.706 30.1092 360.696L63.0797 237.174C63.0797 237.174 82.3186 165.096 4.20219 140.82C1.22748 139.896 -0.614711 136.803 0.188631 133.794L1.5 128.684C2.30335 125.674 5.44035 123.917 8.49303 124.537C77.8726 138.633 119.821 63.6219 126.912 42.0787C127.886 39.1198 130.99 37.3804 134 38.1837L147.052 41.2811C150.062 42.0845 151.84 45.1686 151.177 48.2123C140.912 95.3261 155.253 159.837 205.146 177.219C207.852 178.161 209.593 180.834 209.23 183.598C209.166 184.085 209.086 184.573 209.086 185.064L209.086 188.813C209.086 189.304 209.037 189.8 208.848 190.253C207.774 192.828 204.864 194.261 202.07 193.63C103.855 171.428 75.0091 275.94 51.2422 367.6C50.4604 370.616 47.3703 372.395 44.3606 371.591Z",
];

function icon(name, cls = "") {
  return `<svg class="i ${cls}" viewBox="0 0 16 16" aria-hidden="true">${ICONS[name] ?? ""}</svg>`;
}
// Icon-only button with its tooltip. The tooltip is drawn only where `show` is set
// (the hovered button of the mock-up); every other one carries it as a title.
function ibtn(name, tip, { show = false, cls = "", dir = "", size = "s14" } = {}) {
  const b = `<span class="ib ${cls}" title="${tip}">${icon(name, size)}</span>`;
  return show ? `<span class="ttw">${b}<span class="tt ${dir}">${tip}</span></span>` : b;
}
function logo(size = 16) {
  const h = Math.round(size * 372 / 408);
  return `<svg width="${size}" height="${h}" viewBox="0 0 408 372" aria-hidden="true" style="fill:currentColor">${HUNE_PATHS.map((d) => `<path d="${d}"/>`).join("")}</svg>`;
}
function fav(tint = "", glyph = "gust") {
  if (tint === "hune") return `<span class="fav hune">${logo(11)}</span>`;
  return `<span class="fav ${tint}"><svg viewBox="0 0 16 16">${ICONS[glyph]}</svg></span>`;
}
// Native Windows caption buttons: the glyphs come from Windows' own icon font.
function caption(buttons = ["min", "max", "close"]) {
  const g = { min: "&#xE921;", max: "&#xE922;", close: "&#xE8BB;" };
  return `<div class="caption" title="Boutons système de Windows">${buttons.map((b) => `<span>${g[b]}</span>`).join("")}</div>`;
}

const SPACES = [
  { id: "perso", name: "Personnel", sp: "sand", key: "1", icon: "home" },
  { id: "travail", name: "Travail", sp: "sage", key: "2", icon: "briefcase" },
  { id: "lecture", name: "Lecture", sp: "rose", key: "3", icon: "book" },
];

const TABS = [
  { folder: "Projet Hune", open: true, tabs: [
    { id: "roadmap", t: "Feuille de route v1", fav: ["sage", "note"] },
    { id: "retours", t: "Retours de test du 5 décembre", fav: ["rose", "note"] },
  ] },
  { folder: "Lecture du soir", open: false, n: 4 },
  { id: "dunes", t: "Pourquoi les dunes chantent", fav: ["sand", "gust"] },
  { id: "pain", t: "Pain au levain, la méthode lente", fav: ["rose", "globe"], audio: false },
  { id: "meteo", t: "Météo marine, Bretagne nord", fav: ["sage", "globe"], asleep: true },
  { id: "carte", t: "Sentier des douaniers, carte", fav: ["dusk", "globe"], asleep: true },
];

/**
 * Builds the main window into #win.
 * opts: url (html string), mono (address in mono), active (tab id), hunePage ({id, t}),
 * mode ("normal" | "compact" | "peek"), side ("left" | "right"), loading, overlay (html),
 * content (html for the page card), space (index), tip (dot index to show a tooltip on),
 * addrSide (address in the sidebar), urlShort, topbar ("normal" | "slim" | "hidden", with addrSide),
 * spaceIcons (icons instead of dots), theme ({g1, g2, angle, opacity, blur, glow}), tabs (list)
 */
function huneWindow(opts) {
  const o = Object.assign({ mode: "normal", side: "left", space: 0, active: "dunes", topbar: "normal" }, opts);
  const space = SPACES[o.space];
  const win = document.getElementById("win");
  win.className = `win ${o.mode} side-${o.side} top-${o.topbar}${o.theme ? " themed" : ""}`;
  win.style.setProperty("--sp", `var(--sp-${space.sp})`);
  win.style.setProperty("--sp-ink", o.theme?.ink ?? `var(--sp-${space.sp}-ink)`);
  if (o.theme) {
    const t = o.theme;
    win.style.setProperty("--g1", t.g1);
    win.style.setProperty("--g2", t.g2);
    win.style.setProperty("--angle", `${t.angle}deg`);
    win.style.setProperty("--opacity", `${t.opacity}%`);
    win.style.setProperty("--blur", `${t.blur}px`);
    win.style.setProperty("--glow", t.ink);
    win.style.setProperty("--glow-pct", t.glow ? "55%" : "0%");
  }

  const row = (t) => {
    const active = t.id === o.active ? " active" : "";
    const asleep = t.asleep ? " asleep" : "";
    const extra = t.audio ? `<span class="audio">${icon("audio", "s14")}</span>` : "";
    return `<div class="sb-row${active}${asleep}">${fav(...t.fav)}<span class="t">${t.t}</span>${extra}<span class="x">${icon("x", "s14")}</span></div>`;
  };
  let list = "";
  if (o.hunePage) list += row({ id: o.hunePage.id, t: o.hunePage.t, fav: ["hune"] });
  for (const item of o.tabs ?? TABS) {
    if (item.folder) {
      list += `<div class="sb-row folder">${icon(item.open ? "chevd" : "chevr", "s14")}<span class="t">${item.folder}</span>${item.open ? "" : `<span class="n">${item.n}</span>`}</div>`;
      if (item.open) list += `<div class="sb-indent">${item.tabs.map(row).join("")}</div>`;
    } else list += row(item);
  }

  const dots = SPACES.map((s, i) => {
    const on = i === o.space ? " on" : "";
    const hov = i === o.tip ? " hover" : "";
    const tip = i === o.tip ? `<span class="tip">${s.name}<kbd>Ctrl+${s.key}</kbd></span>` : "";
    const ink = o.theme && i === o.space ? o.theme.ink : `var(--sp-${s.sp}-ink)`;
    if (o.spaceIcons) return `<span class="dot icon${on}" style="--ink: ${ink}" title="${s.name}">${icon(s.icon)}${tip}</span>`;
    return `<span class="dot${on}${hov}" style="--ink: ${ink}"><i></i>${tip}</span>`;
  }).join("");

  const bar = (addr, cls = "") => `<div class="urlbar ${cls}">
      <span class="ib">${o.hunePage ? fav("hune") : icon("lock", "s14")}</span>
      <span class="addr${o.mono ? " mono" : ""}">${addr}</span>
      ${o.hunePage ? "" : `<span class="ib" title="Bloqués par uBlock Origin">${icon("shield", "s14")}</span><span class="count">12</span><span class="ib">${icon("star", "s14")}</span>`}
      ${o.loading ? '<span class="gust"></span>' : ""}
    </div>`;
  // Address bar on top (default) or at the head of the sidebar (option).
  const url = o.addrSide ? '<div class="tb-center"></div>' : `<div class="tb-center">${bar(o.url)}</div>`;
  const sideUrl = o.addrSide ? bar(o.urlShort ?? o.url, "side") : "";
  // With the top bar hidden, its buttons move to the head of the sidebar.
  const sideNav = o.topbar === "hidden"
    ? `<div class="sb-nav"><span class="ib">${icon("sidebar")}</span><span class="grow"></span><span class="ib">${icon("back")}</span><span class="ib">${icon("reload")}</span><span class="ib">${icon("more")}</span></div>`
    : "";

  const sidebar = `
    <aside class="sidebar">
      ${sideNav}
      ${sideUrl}
      <div class="sb-row new">${icon("plus")}<span class="t">Nouvel onglet</span><kbd>Ctrl+T</kbd></div>
      <div class="pins">
        <div class="pin">${fav("rose", "mail")}</div>
        <div class="pin">${fav("sage", "calendar")}</div>
        <div class="pin">${fav("sand", "note")}</div>
      </div>
      <div class="tabs">${list}</div>
      <div class="spacebar">
        <span class="name">${icon(o.spaceIcons ? space.icon : "layers", "s14")}${space.name}</span>
        <span class="dots">${dots}</span>
        <span class="ib xs">${icon("plus", "s14")}</span>
      </div>
    </aside>`;

  const navButtons = `${icon("back")}`;
  const start = o.mode === "normal" && o.side === "left"
    ? `<div class="tb-start"><span class="ib">${icon("sidebar")}</span><span class="grow"></span><span class="ib">${navButtons}</span><span class="ib">${icon("reload")}</span></div>`
    : `<div class="tb-start"><span class="ib">${icon("sidebar")}</span><span class="ib">${navButtons}</span><span class="ib">${icon("reload")}</span></div>`;

  const toggleEnd = o.side === "right" && o.mode === "normal" ? `<span class="ib">${icon("sidebar")}</span>` : "";
  const end = `<div class="tb-end">${toggleEnd}<span class="ib${o.menuOpen ? " on" : ""}">${icon("more")}</span>${caption()}</div>`;
  // Hidden top bar: the Windows buttons appear when the pointer reaches the top edge (shown here).
  const floatCaption = o.topbar === "hidden" ? `<div class="caption-float">${caption()}</div>` : "";

  win.innerHTML = `
    <header class="topbar">${o.side === "right" && o.mode === "normal" ? `<div class="tb-start"><span class="ib">${navButtons}</span><span class="ib">${icon("reload")}</span></div>` : start}${url}${end}</header>
    ${sidebar}
    <main class="pagecard">${o.content ?? ""}</main>
    ${floatCaption}
    ${o.overlay ?? ""}`;
}

// A real third-party logo, loaded when the page renders and never stored in
// the repository. In Hune: the search engine's own favicon, and the icon read
// from the installed browser's .exe. Here, for the mock-ups only, both come
// from a public favicon service.
const LOGO_DOMAINS = {
  "DuckDuckGo": "duckduckgo.com", "Qwant": "qwant.com", "Ecosia": "ecosia.org", "Brave Search": "search.brave.com",
  "Google": "google.com", "Bing": "bing.com", "Wikipédia": "fr.wikipedia.org",
  "Zen": "zen-browser.app", "Chrome": "chrome.com", "Brave": "search.brave.com", "Firefox": "www.firefox.com",
};
function realLogo(domain, size = "") {
  return `<span class="logo-real ${size}"><img alt="" src="https://icons.duckduckgo.com/ip3/${domain}.ico"></span>`;
}

// A demo website for the page card (not Hune UI).
function demoArticle() {
  return `
    <div class="site">
      <header><b>Carnets du désert</b><span>Récits</span><span>Cartes</span><span>Saisons</span></header>
      <article>
        <div class="kick">Phénomènes</div>
        <h1>Pourquoi les dunes chantent</h1>
        <div class="by">Par Inès Morel · 8 min de lecture</div>
        <div class="fig"></div>
        <p>Au crépuscule, quand le vent tombe et que le sable se met à glisser sur la pente, certaines dunes produisent un grondement grave, comme un orgue lointain. Les nomades l'appellent le chant des dunes.</p>
        <p>Le son ne vient pas du vent mais des grains eux-mêmes : en avalanche, des milliards de grains secs et ronds se frottent au même rythme, et la dune entière se met à vibrer.</p>
      </article>
    </div>`;
}

// Layout shared by Hune's own pages (history, bookmarks, downloads, passwords, extensions, memory).
function hunePageLayout({ title, lead = "", tools = "", body }) {
  return `<div class="hp"><div class="hp-inner">
    <div class="hp-head"><div class="titles"><h1>${title}</h1>${lead ? `<p>${lead}</p>` : ""}</div>${tools}</div>
    ${body}
  </div></div>`;
}
