// SPDX-License-Identifier: MPL-2.0
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import * as path from "@std/path";
import { decodePng, diffImages, encodePng, type Image } from "./visual-diff.ts";
import { applyChrome } from "./apply.ts";
import {
  compareFolders,
  MASK_SCRIPT,
  mergeRuns,
  renderReport,
  type Run,
  shotName,
} from "./visual.ts";

function solid(w: number, h: number, rgb: [number, number, number]): Image {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data.set([...rgb, 255], i * 4);
  }
  return { width: w, height: h, data };
}

/** A "screen": a page colour with a card on it. */
function screen(
  page: [number, number, number],
  card: [number, number, number],
) {
  const img = solid(200, 120, page);
  for (let y = 30; y < 90; y++) {
    for (let x = 40; x < 160; x++) {
      img.data.set([...card, 255], (y * img.width + x) * 4);
    }
  }
  return img;
}

Deno.test("visual: a PNG survives encode and decode", async () => {
  const img = screen([251, 246, 238], [246, 227, 200]);
  const back = await decodePng(await encodePng(img));
  assertEquals(back.width, 200);
  assertEquals(back.height, 120);
  assertEquals(back.data, img.data);
});

Deno.test("visual: identical images do not differ", () => {
  const a = screen([251, 246, 238], [246, 227, 200]);
  const d = diffImages(a, screen([251, 246, 238], [246, 227, 200]));
  assertEquals(d.changed, 0);
  assertEquals(d.box, null);
});

Deno.test("visual: noise under the tolerance does not count", () => {
  const a = screen([251, 246, 238], [246, 227, 200]);
  const b = screen([253, 244, 240], [246, 227, 200]);
  assertEquals(diffImages(a, b).changed, 0);
});

Deno.test("visual: a size change is a change", () => {
  const d = diffImages(solid(10, 10, [0, 0, 0]), solid(10, 12, [0, 0, 0]));
  assert(d.sizeDiffers);
  assertEquals(d.ratio, 1);
});

Deno.test("CA-03 : a colour changed on purpose marks the screen, two identical passes mark nothing", async () => {
  const tmp = Deno.makeTempDirSync({ prefix: "hune-visual-test-" });
  try {
    const base = path.join(tmp, "base");
    const same = path.join(tmp, "same");
    const edited = path.join(tmp, "edited");
    for (const d of [base, same, edited]) Deno.mkdirSync(d);
    const name = shotName({ screen: "history", theme: "day", scale: 1 });
    const other = shotName({ screen: "history", theme: "night", scale: 1 });
    const day = screen([251, 246, 238], [246, 227, 200]);
    const night = screen([14, 12, 17], [37, 30, 23]);
    for (const d of [base, same]) {
      Deno.writeFileSync(path.join(d, name), await encodePng(day));
      Deno.writeFileSync(path.join(d, other), await encodePng(night));
    }
    // Same two screens, but the day card's colour moved to the dune rose.
    Deno.writeFileSync(
      path.join(edited, name),
      await encodePng(screen([251, 246, 238], [245, 218, 211])),
    );
    Deno.writeFileSync(path.join(edited, other), await encodePng(night));

    const identical = await compareFolders(base, same, path.join(tmp, "d1"));
    assertEquals(identical[name].status, "same");
    assertEquals(identical[other].status, "same");
    assertEquals([...Deno.readDirSync(path.join(tmp, "d1"))].length, 0);

    const changes = await compareFolders(base, edited, path.join(tmp, "d2"));
    assertEquals(changes[name].status, "changed");
    assertEquals(changes[other].status, "same");
    assert(changes[name].diff);
    assertEquals(changes[name].changed, 120 * 60);
    Deno.statSync(path.join(tmp, "d2", name));
  } finally {
    Deno.removeSync(tmp, { recursive: true });
  }
});

Deno.test("visual: a screen with no reference is new", async () => {
  const tmp = Deno.makeTempDirSync({ prefix: "hune-visual-test-" });
  try {
    const cur = path.join(tmp, "cur");
    Deno.mkdirSync(cur);
    Deno.mkdirSync(path.join(tmp, "base"));
    Deno.writeFileSync(
      path.join(cur, "a-day-1x.png"),
      await encodePng(solid(4, 4, [1, 2, 3])),
    );
    const c = await compareFolders(
      path.join(tmp, "base"),
      cur,
      path.join(tmp, "d"),
    );
    assertEquals(c["a-day-1x.png"].status, "new");
  } finally {
    Deno.removeSync(tmp, { recursive: true });
  }
});

Deno.test("visual: the report shows day and night side by side and what changed", () => {
  const shot = (theme: string, file: string) => ({
    screen: "history",
    title: "History",
    group: "pages" as const,
    theme,
    scale: 1,
    file,
    huneErrors: theme === "night" ? ["boom (chrome://hune-pages/x.js:1)"] : [],
    otherErrors: [],
  });
  const run: Run = {
    generated: "2026-12-05T00:00:00Z",
    bin: "x",
    shots: [
      shot("day", "shots/history-day-1x.png"),
      shot("night", "shots/history-night-1x.png"),
      {
        ...shot("day", ""),
        screen: "menu-main",
        title: "Main menu",
        group: "popups",
        error: "no popup <here>",
      },
    ],
    uncovered: [{ screen: "uBlock popup", why: "needs the network" }],
    baseline: "old",
    changes: {
      "history-day-1x.png": {
        name: "history-day-1x.png",
        status: "changed",
        ratio: 0.02,
        diff: "diff/history-day-1x.png",
      },
    },
  };
  const html = renderReport(run);
  assertStringIncludes(html, "shots/history-day-1x.png");
  assertStringIncludes(html, "shots/history-night-1x.png");
  assertStringIncludes(html, "cell changed");
  assertStringIncludes(html, "diff/history-day-1x.png");
  assertStringIncludes(html, "boom (chrome://hune-pages/x.js:1)");
  assertStringIncludes(html, "no popup &lt;here&gt;");
  assertStringIncludes(html, "needs the network");
  assert(!html.includes("<here>"));
});

/** A folder with one capture, a page with a 1 px border and a small icon. */
async function pair(
  edit: (img: Image) => void,
): Promise<{ tmp: string; base: string; cur: string }> {
  const tmp = Deno.makeTempDirSync({ prefix: "hune-visual-test-" });
  const base = path.join(tmp, "base");
  const cur = path.join(tmp, "cur");
  Deno.mkdirSync(base);
  Deno.mkdirSync(cur);
  const name = "settings-tabs-night-1x.png";
  const a = solid(400, 300, [14, 12, 17]);
  const b = solid(400, 300, [14, 12, 17]);
  edit(b);
  Deno.writeFileSync(path.join(base, name), await encodePng(a));
  Deno.writeFileSync(path.join(cur, name), await encodePng(b));
  return { tmp, base, cur };
}

Deno.test("CA-03 : a small icon or a border colour changed is flagged", async () => {
  const cases: Array<[string, (img: Image) => void]> = [
    ["an icon of 6 x 6", (img) => {
      for (let y = 10; y < 16; y++) {
        for (let x = 10; x < 16; x++) {
          img.data.set([169, 155, 230, 255], (y * img.width + x) * 4);
        }
      }
    }],
    ["a border line of 1 x 120", (img) => {
      for (let x = 20; x < 140; x++) {
        img.data.set([200, 100, 40, 255], (50 * img.width + x) * 4);
      }
    }],
  ];
  for (const [what, edit] of cases) {
    const { tmp, base, cur } = await pair(edit);
    try {
      const c = await compareFolders(base, cur, path.join(tmp, "d"));
      assertEquals(c["settings-tabs-night-1x.png"].status, "changed", what);
    } finally {
      Deno.removeSync(tmp, { recursive: true });
    }
  }
});

Deno.test("CA-03 : a few pixels of noise are not a change", async () => {
  const { tmp, base, cur } = await pair((img) => {
    for (let i = 0; i < 4; i++) {
      img.data.set([255, 255, 255, 255], (20 * img.width + 30 + i) * 4);
    }
  });
  try {
    const c = await compareFolders(base, cur, path.join(tmp, "d"));
    assertEquals(c["settings-tabs-night-1x.png"].status, "same");
  } finally {
    Deno.removeSync(tmp, { recursive: true });
  }
});

Deno.test("visual: a capture of the baseline missing from the run is removed, within scope", async () => {
  const { tmp, base, cur } = await pair(() => {});
  try {
    const png = await encodePng(solid(4, 4, [1, 2, 3]));
    Deno.writeFileSync(path.join(base, "history-night-1x.png"), png);
    Deno.writeFileSync(path.join(base, "history-day-1x.png"), png);
    const c = await compareFolders(
      base,
      cur,
      path.join(tmp, "d"),
      (name) => name.includes("-night-"),
    );
    assertEquals(c["history-night-1x.png"].status, "removed");
    assertEquals(c["history-day-1x.png"], undefined, "out of scope");
    assertEquals(c["settings-tabs-night-1x.png"].status, "same");
  } finally {
    Deno.removeSync(tmp, { recursive: true });
  }
});

Deno.test("visual: a profile name never shows in the importer, whatever the language", () => {
  const options = [
    { textContent: "jean-secret · used 4 days ago" },
    { textContent: "travail-prive · utilisé il y a 2 jours" },
    { textContent: "sans date" },
  ];
  const outside = { textContent: "keep me" };
  const box = { querySelectorAll: () => options };
  const doc = {
    querySelector: (sel: string) => sel === ".hune-import" ? box : null,
  };
  const r = new Function("document", MASK_SCRIPT)(doc) as {
    importer: boolean;
    left: string[];
  };
  assert(r.importer);
  assertEquals(r.left, []);
  const shown = options.map((o) => o.textContent).join("|");
  for (const secret of ["jean-secret", "travail-prive", "sans date"]) {
    assert(!shown.includes(secret), secret);
  }
  assertEquals(outside.textContent, "keep me");
  const none = new Function("document", MASK_SCRIPT)({
    querySelector: () => null,
  }) as { importer: boolean };
  assertEquals(none.importer, false);
});

Deno.test("visual: a build without --test-page has no hune-test page", () => {
  for (const testPage of [false, true]) {
    const bin = Deno.makeTempDirSync({ prefix: "hune-visual-bin-" });
    try {
      applyChrome(bin, {
        target: "windows",
        rebrandLauncher: false,
        testPage,
        log: () => {},
      });
      for (const ext of ["html", "css", "js"]) {
        const file = path.join(bin, "hune", "pages", `hune-test.${ext}`);
        let exists = true;
        try {
          Deno.statSync(file);
        } catch {
          exists = false;
        }
        assertEquals(exists, testPage, `${file} with testPage ${testPage}`);
      }
      Deno.statSync(path.join(bin, "hune", "pages", "history.html"));
    } finally {
      Deno.removeSync(bin, { recursive: true });
    }
  }
});

Deno.test("CA-02 : four shards (theme x scale) merge into one run with every capture and one report", () => {
  const root = Deno.makeTempDirSync();
  try {
    const dirs: string[] = [];
    for (const theme of ["day", "night"]) {
      for (const scale of [1, 2]) {
        const dir = path.join(root, `visual-${theme}-${scale}x`);
        Deno.mkdirSync(path.join(dir, "shots"), { recursive: true });
        const name = `history-${theme}-${scale}x.png`;
        Deno.writeFileSync(path.join(dir, "shots", name), new Uint8Array([1]));
        const run: Run = {
          generated: "2026-12-05T00:00:00Z",
          bin: "x",
          shots: [{
            screen: "history",
            title: "History",
            group: "pages",
            theme,
            scale,
            file: "shots\\" + name,
            huneErrors: [],
            otherErrors: [],
          }],
          uncovered: [],
          changes: {},
        };
        Deno.writeTextFileSync(
          path.join(dir, "visual.json"),
          JSON.stringify(run),
        );
        dirs.push(dir);
      }
    }
    const out = path.join(root, "merged");
    const shots = mergeRuns(dirs, out);
    assertEquals(shots.length, 4);
    for (const s of shots) Deno.statSync(path.join(out, s.file));
    const html = renderReport({
      generated: "",
      bin: "",
      shots,
      uncovered: [],
      changes: {},
    });
    for (const s of shots) {
      assertStringIncludes(html, s.file.replaceAll("\\", "/"));
    }
    assertStringIncludes(html, "day and night");
    assertStringIncludes(html, "100 % and 200 %");
  } finally {
    Deno.removeSync(root, { recursive: true });
  }
});
