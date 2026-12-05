// SPDX-License-Identifier: MPL-2.0
import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import * as path from "@std/path";
import { decodePng, diffImages, encodePng, type Image } from "./visual-diff.ts";
import { compareFolders, renderReport, type Run, shotName } from "./visual.ts";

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
