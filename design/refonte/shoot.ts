// Screenshots of every mock-up, headless, in day and night, at 1920x1080 and 1366x768.
//
//   deno run -A design/refonte/shoot.ts            all screens
//   deno run -A design/refonte/shoot.ts menu       only files whose name contains "menu"
//
// Uses Chromium's headless shell (HUNE_CHROME, or the one Playwright installs
// under %LOCALAPPDATA%\ms-playwright). Nothing opens on screen.

const HERE = new URL(".", import.meta.url);

const SCREENS: [string, (string | null)[]][] = [
  ["01-main-window", [null, "compact", "peek", "context", "right", "address-side", "address-side-slim", "address-side-hidden", "address-side-menu"]],
  ["02-first-launch", ["1", "2", "3", "4", "5", "6"]],
  ["03-settings", ["general", "appearance", "tabs", "search", "privacy"]],
  ["04-main-menu", [null, "history"]],
  ["05-history", [null, "select"]],
  ["05-bookmarks", [null]],
  ["05-downloads", [null]],
  ["05-passwords", [null]],
  ["05-extensions", [null]],
  ["05-memory", [null]],
  ["06-design-system", [null]],
  ["07-space-theme", ["1", "2", "3"]],
];
const SIZES: [number, number][] = [[1920, 1080], [1366, 768]];
const THEMES = ["day", "night"];

function findChrome(): string {
  const env = Deno.env.get("HUNE_CHROME");
  if (env) return env;
  const root = `${Deno.env.get("LOCALAPPDATA")}\\ms-playwright`;
  for (const e of Deno.readDirSync(root)) {
    if (e.name.startsWith("chromium_headless_shell-")) {
      return `${root}\\${e.name}\\chrome-headless-shell-win64\\chrome-headless-shell.exe`;
    }
  }
  throw new Error("No headless Chromium: set HUNE_CHROME");
}

const chrome = findChrome();
const filter = Deno.args[0] ?? "";
const jobs: { url: string; out: string; w: number; h: number }[] = [];
for (const [file, states] of SCREENS) {
  if (!file.includes(filter)) continue;
  for (const state of states) {
    for (const theme of THEMES) {
      for (const [w, h] of SIZES) {
        const q = new URLSearchParams({ theme, ...(state ? { state } : {}) });
        const name = [file, state, theme, `${w}`].filter(Boolean).join("-");
        jobs.push({
          url: new URL(`${file}.html?${q}`, HERE).href,
          out: decodeURIComponent(new URL(`shots/${name}.png`, HERE).pathname).replace(/^\/([A-Za-z]:)/, "$1"),
          w,
          h,
        });
      }
    }
  }
}

async function shoot(j: typeof jobs[number]) {
  const cmd = new Deno.Command(chrome, {
    args: [
      "--headless",
      "--disable-gpu",
      "--hide-scrollbars",
      "--force-device-scale-factor=1",
      `--window-size=${j.w},${j.h}`,
      "--virtual-time-budget=4000",
      `--screenshot=${j.out}`,
      j.url,
    ],
    stdout: "null",
    stderr: "null",
  });
  const { code } = await cmd.output();
  console.log(`${code === 0 ? "ok  " : "FAIL"} ${j.out.split(/[\\/]/).pop()}`);
  if (code !== 0) Deno.exitCode = 1;
}

const queue = [...jobs];
await Promise.all(Array.from({ length: 4 }, async () => {
  while (queue.length) await shoot(queue.shift()!);
}));
console.log(`${jobs.length} screenshots`);
