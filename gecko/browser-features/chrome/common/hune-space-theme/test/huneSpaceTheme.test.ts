// SPDX-License-Identifier: MPL-2.0
// @colocated-env browser

import {
  BASE,
  contrast,
  CSS_VARS,
  cssVars,
  customColor,
  defaultTheme,
  DIRECTIONS,
  inkFor,
  inkOf,
  lookColorOf,
  MIN_TEXT_CONTRAST,
  normalizeAngle,
  ON_INK,
  parseThemes,
  PRESETS,
  readableFrame,
  resolve,
  TEXT,
  withTheme,
} from "../model.ts";
import { COLORS } from "../../hune-spaces/looks.ts";
import type { Mode, SpaceTheme } from "../types.ts";
import {
  assert,
  assertEquals,
  runTests,
  type TestCase,
} from "../../../test/utils/test_harness.ts";

const MODES: Mode[] = ["day", "night"];

function testPresetContrast(): void {
  for (const p of PRESETS) {
    assert(p.look in COLORS, `${p.key}: look colour exists`);
    for (const mode of MODES) {
      const text = contrast(TEXT[mode], p[mode]);
      assert(
        text >= MIN_TEXT_CONTRAST,
        `${p.key} ${mode}: text on the frame ${text.toFixed(2)}:1`,
      );
      const ink = contrast(ON_INK[mode], p.ink[mode]);
      assert(
        ink >= MIN_TEXT_CONTRAST,
        `${p.key} ${mode}: text on the ink ${ink.toFixed(2)}:1`,
      );
      // At the most transparent, the frame still reads (mixed with the base).
      const frame = resolve(
        { ...defaultTheme(), stops: [p.key, p.key], transparency: 50 },
        mode,
      );
      assertEquals(frame.g1, p[mode], `${p.key} ${mode}: preset kept as is`);
    }
  }
}

function testCustomColors(): void {
  // Colours a user might pick, the worst first: mid greys and saturated.
  const picks = [
    "#808080",
    "#FF0000",
    "#00FF00",
    "#0000FF",
    "#FFFF00",
    "#777777",
    "#000000",
    "#FFFFFF",
    "#3B6E8F",
    "#C0A060",
  ];
  for (const hex of picks) {
    for (const mode of MODES) {
      const frame = readableFrame(hex, mode);
      assert(
        contrast(TEXT[mode], frame) >= MIN_TEXT_CONTRAST,
        `${hex} ${mode}: frame made readable (${frame})`,
      );
      const ink = inkFor(hex, mode);
      assert(
        contrast(ON_INK[mode], ink) >= MIN_TEXT_CONTRAST,
        `${hex} ${mode}: ink made readable (${ink})`,
      );
      const c = customColor(hex, mode);
      assertEquals(c[mode], hex, `${hex}: kept in the theme it was picked in`);
      const r = resolve(
        { ...defaultTheme(), fill: "gradient", stops: [c, c] },
        mode,
      );
      assert(
        contrast(TEXT[mode], r.g1) >= MIN_TEXT_CONTRAST &&
          contrast(r.onInk, r.ink) >= MIN_TEXT_CONTRAST,
        `${hex} ${mode}: resolved theme readable`,
      );
    }
  }
  const night = customColor("#E0763A", "day").night;
  assert(
    contrast(TEXT.night, night) >= MIN_TEXT_CONTRAST,
    "a day colour gives a dark night one",
  );
}

function testInk(): void {
  const t: SpaceTheme = {
    ...defaultTheme(),
    fill: "gradient",
    stops: ["rose", "lavender"],
  };
  assertEquals(inkOf(t, "day"), "#7A58B4", "gradient: ink of the 2nd stop");
  assertEquals(inkOf({ ...t, fill: "plain" }, "day"), "#9A5446", "plain: 1st");
  const custom = customColor("#F1B48E", "day");
  assertEquals(
    inkOf({ ...t, stops: ["apricot", custom] }, "night"),
    "#E8A070",
    "a picked 2nd stop: the 1st stop's preset ink",
  );
  assertEquals(
    lookColorOf({ ...t, stops: ["apricot", custom] }),
    "dusk",
    "look",
  );
  const both = { ...t, stops: [custom, custom] } as SpaceTheme;
  assertEquals(inkOf(both, "day"), inkFor(custom.day, "day"), "made ink");
}

function testParse(): void {
  assertEquals(Object.keys(parseThemes("")).length, 0, "empty");
  assertEquals(Object.keys(parseThemes("[1]")).length, 0, "array");
  assertEquals(Object.keys(parseThemes("{broken")).length, 0, "broken");
  const all = parseThemes(JSON.stringify({
    a: {
      fill: "gradient",
      stops: ["apricot", { day: "#f1b48e", night: "#150F1A" }],
      angle: 495,
      blur: 99,
      transparency: -5,
      glow: false,
      follow: true,
    },
    b: { stops: ["nope"] },
    c: { stops: [{ day: "red", night: "#000000" }] },
    d: { stops: ["sage"] },
    e: "x",
  }));
  assertEquals(Object.keys(all).sort().join(), "a,d", "valid themes only");
  assertEquals(all.a.angle, 135, "angle wraps");
  assertEquals(all.a.blur, 40, "blur clamped");
  assertEquals(all.a.transparency, 0, "transparency clamped");
  assertEquals(
    (all.a.stops[1] as { day: string }).day,
    "#F1B48E",
    "custom colour kept",
  );
  assertEquals(all.d.fill, "plain", "plain by default");
  assertEquals(all.d.stops[1], "sage", "one stop is both");
  const text = withTheme("", "x", all.d);
  assertEquals(Object.keys(parseThemes(text)).join(), "x", "theme saved");
  assertEquals(withTheme(text, "x", null), "{}", "theme reset");
  assertEquals(normalizeAngle(-45), 315, "negative angle");
}

function testVars(): void {
  const r = resolve({
    fill: "gradient",
    stops: ["apricot", { day: "#F1B48E", night: "#150F1A" }],
    angle: 135,
    blur: 24,
    transparency: 16,
    glow: true,
    follow: true,
  }, "day");
  const v = cssVars(r);
  assertEquals(v["--g1"], "#F8DCC0", "--g1");
  assertEquals(v["--g2"], "#F1B48E", "--g2");
  assertEquals(v["--angle"], "135deg", "--angle");
  assertEquals(v["--sp-ink"], "#B8582A", "--sp-ink");
  assertEquals(v["--glow"], "#B8582A", "--glow in the ink");
  assertEquals(v["--frost-spread"], "30%", "blur to spread");
  assertEquals(v["--frost-opacity"], "84%", "transparency to opacity");
  assertEquals(
    cssVars({ ...r, glow: false })["--glow"],
    "transparent",
    "no glow",
  );
  assertEquals(CSS_VARS.length, Object.keys(v).length, "names listed");
  const plain = resolve(
    { ...defaultTheme("sage"), stops: ["sage", "rose"] },
    "night",
  );
  assertEquals(plain.g2, plain.g1, "plain: one colour");
  assertEquals(DIRECTIONS.length, 8, "eight quick directions");
  assertEquals(BASE.day, "#F5ECDF", "day base is the frame token");
}

export async function runAllTests(): Promise<void> {
  const tests: TestCase[] = [
    {
      name: "CA-01 : every preset reads at 4.5:1, day and night",
      fn: testPresetContrast,
    },
    {
      name: "CA-01 : a picked colour is made readable (frame and controls)",
      fn: testCustomColors,
    },
    { name: "CA-01 : controls take the space's colour", fn: testInk },
    { name: "CA-01 : themes are read and saved safely", fn: testParse },
    {
      name:
        "CA-01 : the window's variables (--g1, --g2, --angle, --sp-ink, --glow)",
      fn: testVars,
    },
  ];
  await runTests("huneSpaceTheme.test.ts", tests);
}
