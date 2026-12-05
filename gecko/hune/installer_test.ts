// SPDX-License-Identifier: MPL-2.0
//
// Unit tests of the Windows installer (hune/installer.ts and
// hune/installer/hune.iss): version and names from hune/version.json,
// every value the script needs passed, the package folder it accepts,
// registry entries that register Hune without choosing a default and that
// the uninstaller removes, and the updater's side of an installed folder.
//
//   deno test -A hune/installer_test.ts

import { assert, assertEquals, assertThrows } from "@std/assert";
import * as path from "@std/path";
import {
  checkSource,
  fileVersion,
  isccArgs,
  packsBaseUrl,
  packsDefine,
  SCRIPT,
  setupName,
} from "./installer.ts";
import {
  INSTALL_SCRIPT,
  INSTALLER_APP_ID,
} from "./chrome/modules/HuneUpdateCore.mjs";
import { LICENCE_FILES, UNUSED_FILES } from "./apply.ts";

const ISS = Deno.readTextFileSync(SCRIPT).replace(/^\uFEFF/, "");
const VERSION = JSON.parse(
  Deno.readTextFileSync(new URL("./version.json", import.meta.url)),
).version;

/** Lines of one [Section] of hune.iss, comments and blank lines left out. */
function section(name: string): string[] {
  const out: string[] = [];
  let inside = false;
  for (const raw of ISS.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^\[\w+\]$/.test(line)) {
      inside = line === `[${name}]`;
      continue;
    }
    if (inside && line && !line.startsWith(";")) out.push(line);
  }
  return out;
}

/** `Key: "value"; Key: value` → record, quotes and doubled quotes undone. */
function entry(line: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /(\w+):\s*("(?:[^"]|"")*"|[^;]*)\s*(?:;|$)/g;
  for (const m of line.matchAll(re)) {
    const v = m[2].trim();
    out[m[1]] = v.startsWith('"') ? v.slice(1, -1).replaceAll('""', '"') : v;
  }
  return out;
}

const REGISTRY = section("Registry").map(entry);

Deno.test("Windows file version from hune/version.json", () => {
  assertEquals(fileVersion("0.1.0-gecko.1"), "0.1.0.1");
  assertEquals(fileVersion("0.1.0-gecko.12"), "0.1.0.12");
  assertEquals(fileVersion("1.2.3"), "1.2.3.0");
  assertEquals(fileVersion("1.0.0-rc"), "1.0.0.0");
  assertThrows(() => fileVersion("1.2"));
  assertThrows(() => fileVersion("1.2.3.4"));
  assertThrows(() => fileVersion("70000.0.0"));
  assert(/^\d+\.\d+\.\d+\.\d+$/.test(fileVersion(VERSION)));
  assertEquals(
    setupName(VERSION),
    `Hune-${VERSION}-windows-x86_64-setup`,
  );
});

Deno.test("every value hune.iss reads is passed by installer.ts", () => {
  const args = isccArgs(VERSION, "C:\\src\\Hune", "C:\\out");
  const passed = new Map(
    args.filter((a) => a.startsWith("/D")).map((a) => {
      const i = a.indexOf("=");
      return [a.slice(2, i), a.slice(i + 1)];
    }),
  );
  const local = [...ISS.matchAll(/^#define\s+(\w+)/gm)].map((m) => m[1]);
  const used = new Set(
    [...ISS.matchAll(/\{#(\w+)\}/g)].map((m) => m[1]),
  );
  for (const name of used) {
    if (!local.includes(name)) assert(passed.has(name), `${name} not passed`);
  }
  assertEquals(passed.get("HuneVersion"), VERSION);
  assertEquals(passed.get("HuneOutputBase"), setupName(VERSION));
  assertEquals(args.at(-1), SCRIPT);
  for (
    const file of [passed.get("HuneIcon")!, passed.get("HuneWizardImage")!]
  ) {
    assert(Deno.statSync(file).isFile, file);
  }
  for (const file of passed.get("HuneWizardSmallImage")!.split(",")) {
    assert(Deno.statSync(file).isFile, file);
  }
});

Deno.test("Hune, Flukx Studio, per-user, English and French", () => {
  const setup = Object.fromEntries(
    section("Setup").map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i), l.slice(i + 1)];
    }),
  );
  assertEquals(setup.AppName, "Hune");
  assertEquals(setup.AppPublisher, "Flukx Studio");
  assertEquals(setup.VersionInfoCompany, "Flukx Studio");
  assertEquals(setup.VersionInfoProductName, "Hune");
  assertEquals(setup.PrivilegesRequired, "lowest");
  assertEquals(setup.DefaultDirName, "{autopf}\\Hune");
  // The updater's uninstall key and the installer's must be the same.
  assertEquals(setup.AppId, "{{{#HuneAppId}}");
  assert(ISS.includes(`#define HuneAppId "${INSTALLER_APP_ID}"`));
  assert(
    /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/.test(
      INSTALLER_APP_ID,
    ),
  );
  const languages = section("Languages").map((l) => entry(l).Name);
  assertEquals(languages, ["en", "fr"]);
  const messages = section("CustomMessages").map((l) => l.split("=")[0]);
  for (const m of messages.filter((m) => m.startsWith("en."))) {
    assert(messages.includes(`fr.${m.slice(3)}`), `fr.${m.slice(3)} missing`);
  }
  // What people read: no other product's name.
  const visible = [
    ...section("Setup"),
    ...section("CustomMessages"),
    ...section("Icons"),
  ].join("\n");
  assert(!/firefox|floorp|mozilla/i.test(visible), "another product's name");
});

Deno.test("registered as a browser the user can choose, never the default", () => {
  const classes = (name: string) =>
    REGISTRY.filter((r) => r.Subkey.startsWith(`Software\\Classes\\${name}`));
  const progIds = new Set(
    REGISTRY.filter((r) =>
      /\\Capabilities\\(File|URL)Associations$/.test(r.Subkey) ||
      r.Subkey.endsWith("\\OpenWithProgids")
    ).map((r) =>
      r.Subkey.endsWith("OpenWithProgids") ? r.ValueName : r.ValueData
    ),
  );
  assertEquals([...progIds].sort(), ["HuneHTML", "HunePDF", "HuneURL"]);
  for (const id of progIds) {
    const command = classes(`${id}\\shell\\open\\command`)[0];
    assertEquals(command?.ValueData, '"{app}\\hune.exe" -osint -url "%1"');
  }
  const urls = REGISTRY.filter((r) => r.Subkey.endsWith("URLAssociations"))
    .map((r) => r.ValueName).sort();
  assertEquals(urls, ["http", "https"]);
  const files = REGISTRY.filter((r) => r.Subkey.endsWith("FileAssociations"))
    .map((r) => r.ValueName).sort();
  for (const ext of [".htm", ".html", ".pdf"]) assert(files.includes(ext));
  const app = REGISTRY.find((r) =>
    r.Subkey === "Software\\RegisteredApplications"
  );
  assertEquals(app?.ValueName, "Hune");
  assertEquals(
    app?.ValueData,
    "Software\\Clients\\StartMenuInternet\\Hune\\Capabilities",
  );
  for (const r of REGISTRY) {
    assertEquals(r.Root, "HKA", r.Subkey);
    // A default for a type or a link would be: a value on .htm, http…
    // itself, or anything under Windows' UserChoice keys.
    assert(
      !(/^Software\\Classes\\(\.\w+|https?|mailto)$/i.test(r.Subkey) &&
        r.ValueType),
      `${r.Subkey} would choose a default`,
    );
    assert(!/UserChoice|FileExts|Associations\\/i.test(r.Subkey), r.Subkey);
  }
});

Deno.test("the uninstaller removes every registry entry", () => {
  const deletedKeys = REGISTRY.filter((r) => /uninsdeletekey\b/.test(r.Flags))
    .map((r) => r.Subkey);
  for (const r of REGISTRY) {
    const flags = r.Flags ?? "";
    const ownKey = deletedKeys.some((k) =>
      r.Subkey === k || r.Subkey.startsWith(`${k}\\`)
    );
    assert(
      ownKey || /uninsdeletevalue|uninsdeletekeyifempty/.test(flags),
      `${r.Subkey} ${r.ValueName ?? ""} stays after uninstall`,
    );
    // Shared keys (.htm, RegisteredApplications…) are never deleted whole.
    if (/uninsdeletekey\b/.test(flags)) {
      assert(
        /^Software\\(Classes\\(Hune\w+|Applications\\hune\.exe)|Clients\\StartMenuInternet\\Hune)$/
          .test(r.Subkey),
        `${r.Subkey} is not Hune's own key`,
      );
    }
  }
});

Deno.test("an emptied parent key is listed before its subkeys", () => {
  // The uninstaller goes through [Registry] backwards: a parent listed
  // after its subkey is checked while the subkey still exists, and stays
  // behind empty (seen on a single install and uninstall).
  REGISTRY.forEach((parent, i) => {
    if (parent.ValueType || !/uninsdeletekeyifempty/.test(parent.Flags)) {
      return;
    }
    REGISTRY.forEach((child, j) => {
      if (child.Subkey.startsWith(`${parent.Subkey}\\`)) {
        assert(i < j, `${parent.Subkey} must come before ${child.Subkey}`);
      }
    });
  });
});

Deno.test("package folder: launcher, no uninstaller clash, no NSIS helper", () => {
  const dir = Deno.makeTempDirSync();
  try {
    assertEquals(checkSource(dir), [
      "no hune.exe",
      "no LICENSE (run hune/apply.ts)",
      "no THIRD-PARTY-NOTICES.md (run hune/apply.ts)",
    ]);
    Deno.writeFileSync(path.join(dir, "hune.exe"), new Uint8Array(1));
    for (const name of LICENCE_FILES) {
      Deno.writeFileSync(path.join(dir, name), new Uint8Array(1));
    }
    assertEquals(checkSource(dir), []);
    Deno.writeFileSync(path.join(dir, "unins000.exe"), new Uint8Array(1));
    assertEquals(checkSource(dir), ["unins000.exe would clash"]);
    Deno.removeSync(path.join(dir, "unins000.exe"));
    Deno.mkdirSync(path.join(dir, "uninstall"));
    Deno.writeFileSync(
      path.join(dir, "uninstall", "helper.exe"),
      new Uint8Array(1),
    );
    assertEquals(checkSource(dir).length, 1);
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
  assert("uninstall/helper.exe" in UNUSED_FILES);
});

Deno.test("an update keeps the uninstaller and the version Windows shows", () => {
  const lines = INSTALL_SCRIPT.split("\r\n");
  const installed = lines.indexOf(":installed");
  const start = lines.findIndex((l, i) =>
    i > installed && l.startsWith('start "" "%APP%\\hune.exe"')
  );
  const call = lines.indexOf('if exist "%OLD%\\unins000.exe" call :installer');
  assert(installed < call && call < start, "uninstaller copied before start");
  assert(lines.includes('copy /y "%OLD%\\unins???.*" "%APP%\\" >nul 2>&1'));
  assert(
    lines.some((l) =>
      l.includes(`Uninstall\\{${INSTALLER_APP_ID}}_is1`) &&
      l.startsWith('set "KEY=HKCU\\')
    ),
  );
  // DisplayVersion only when the key is this folder's.
  assert(
    lines.includes(
      'if /i "%LOC%"=="%APP%\\" %SYS%\\reg.exe add "%KEY%" /v DisplayVersion /d "%VER%" /f >nul 2>&1',
    ),
  );
});

Deno.test("CA-04 : an installer upgrade keeps this build's pack files only", () => {
  const dir = Deno.makeTempDirSync();
  try {
    assertEquals(packsDefine(dir), "");
    Deno.writeTextFileSync(
      path.join(dir, "hune-packs.txt"),
      `webgpu ${"a".repeat(64)} 10 dxcompiler.dll\r\nai ${
        "b".repeat(64)
      } 20 onnxruntime.dll\r\n`,
    );
    assertEquals(
      packsDefine(dir),
      `${"a".repeat(64)}:dxcompiler.dll;${"b".repeat(64)}:onnxruntime.dll`,
    );
    const args = isccArgs(VERSION, dir, "C:\\out");
    assert(args.includes(`/DHunePacks=${packsDefine(dir)}`));
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
  // The folder is emptied except the uninstaller and the pack files that
  // have the build's SHA-256 (IsKeptPack).
  assert(ISS.includes("and not IsUninstallerFile(Find.Name)"));
  assert(/and IsKeptPack\(Dir, Find\.Name\)\) then/.test(ISS));
  assert(ISS.includes("Have := GetSHA256OfFile(AddBackslash(Dir) + Name);"));
  assert(ISS.includes("Rest := '{#HunePacks}';"));
});

Deno.test("CA-04 : a light setup installs for all users and fetches the packs then", () => {
  // Both install modes, as a full setup (no "per user only" restriction).
  const setup = section("Setup");
  assert(
    setup.includes("PrivilegesRequiredOverridesAllowed=dialog commandline"),
  );
  assert(!ISS.includes("#if HunePacks"));
  // All users only: the browser fetches them itself in a per-user install.
  assert(
    /\(CurStep = ssPostInstall\) and IsAdminInstallMode then\s+InstallPacks\(ExpandConstant\('\{app\}'\)\);/
      .test(ISS),
  );
  // The same files as the browser, the build's SHA-256 checked by Inno
  // Setup before the copy; a failure is a log line, the install goes on.
  assert(
    ISS.includes(
      "DownloadTemporaryFile(Url + Sha + ExtractFileExt(Name), Sha + ExtractFileExt(Name), Sha, nil);",
    ),
  );
  assert(
    ISS.includes(
      "Log('Hune pack not installed: ' + Name + ': ' + GetExceptionMessage);",
    ),
  );
  // The address: the build's hune.packs.baseUrl, https only.
  const prefs = Deno.readTextFileSync(
    new URL("./prefs/hune.js", import.meta.url),
  );
  assertEquals(packsBaseUrl(), "https://dl.hunebrowser.app/packs/");
  assert(prefs.includes(`pref("hune.packs.baseUrl", "${packsBaseUrl()}");`));
  assert(
    isccArgs(VERSION, "C:\\src\\Hune", "C:\\out").includes(
      `/DHunePacksUrl=${packsBaseUrl()}`,
    ),
  );
  assert(
    ISS.includes(
      "Result := ExpandConstant('{param:PACKSURL|{#HunePacksUrl}}');",
    ),
  );
  assert(ISS.includes("(Copy(Result, 1, 8) = 'https://')"));
});
