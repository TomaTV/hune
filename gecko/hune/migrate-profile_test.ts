// SPDX-License-Identifier: MPL-2.0
// deno test -A hune/migrate-profile_test.ts
//
// Every profile here is built by hand in a temporary folder: fake cookies,
// fake passwords, SQLite files created by the test. No real profile is read.

import { assert, assertEquals, assertRejects } from "@std/assert";
import { encodeHex } from "@std/encoding/hex";
import * as path from "@std/path";
import { DatabaseSync } from "node:sqlite";
import {
  defaultProfile,
  mergeOverrides,
  migrate,
  type Options,
  primaryPassword,
  redact,
  Refusal,
} from "./migrate-profile.ts";

const SITE = "https+++example.test";
const SECRET = "fake-cookie-value-7f3a";

// ------------------------------------------------------------- DER, key4

function tlv(tag: number, body: Uint8Array): Uint8Array {
  const len = body.length < 128
    ? [body.length]
    : body.length < 256
    ? [0x81, body.length]
    : [0x82, body.length >> 8, body.length & 0xff];
  return new Uint8Array([tag, ...len, ...body]);
}
const seq = (...parts: Uint8Array[]) =>
  tlv(0x30, new Uint8Array(parts.flatMap((p) => [...p])));
const octets = (b: Uint8Array) => tlv(0x04, b);
const integer = (n: number) => tlv(0x02, new Uint8Array([n >> 8, n & 0xff]));
function objectId(s: string): Uint8Array {
  const [a, b, ...rest] = s.split(".").map(Number);
  const out = [a * 40 + b];
  for (const n of rest) {
    const bytes = [n & 0x7f];
    for (let v = n >> 7; v; v >>= 7) bytes.unshift(0x80 | (v & 0x7f));
    out.push(...bytes);
  }
  return tlv(0x06, new Uint8Array(out));
}

function random(n: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(n);
  crypto.getRandomValues(out);
  return out;
}

/** NSS's password-check entry, encrypted as key4.db stores it. */
async function passwordCheck(salt: Uint8Array<ArrayBuffer>, password: string) {
  const entrySalt = random(32);
  const iv14 = random(14);
  const k = await crypto.subtle.digest(
    "SHA-1",
    new Uint8Array([...salt, ...new TextEncoder().encode(password)]),
  );
  const base = await crypto.subtle.importKey("raw", k, "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: entrySalt, iterations: 1000 },
    base,
    256,
  );
  const aes = await crypto.subtle.importKey("raw", bits, "AES-CBC", false, [
    "encrypt",
  ]);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-CBC", iv: new Uint8Array([0x04, 0x0e, ...iv14]) },
      aes,
      new Uint8Array(new TextEncoder().encode("password-check")),
    ),
  );
  return seq(
    seq(
      objectId("1.2.840.113549.1.5.13"),
      seq(
        seq(
          objectId("1.2.840.113549.1.5.12"),
          seq(
            octets(entrySalt),
            integer(1000),
            integer(32),
            seq(objectId("1.2.840.113549.2.9")),
          ),
        ),
        seq(objectId("2.16.840.1.101.3.4.1.42"), octets(iv14)),
      ),
    ),
    octets(ct),
  );
}

async function key4(file: string, password: string) {
  const salt = random(20);
  const db = new DatabaseSync(file);
  db.exec(
    "CREATE TABLE metaData (id PRIMARY KEY UNIQUE ON CONFLICT REPLACE, item1, item2)",
  );
  db.prepare("INSERT INTO metaData VALUES ('password', ?, ?)").run(
    salt,
    await passwordCheck(salt, password),
  );
  db.close();
}

// ------------------------------------------------------------- profiles

function write(file: string, text: string) {
  Deno.mkdirSync(path.dirname(file), { recursive: true });
  Deno.writeTextFileSync(file, text);
}

function sqlite(file: string, sql: string, version = 0) {
  Deno.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA user_version = ${version}; ${sql}`);
  db.close();
}

const COOKIES =
  `CREATE TABLE moz_cookies (id INTEGER PRIMARY KEY, originAttributes TEXT NOT NULL DEFAULT '',
   name TEXT, value TEXT, host TEXT, path TEXT, expiry INTEGER,
   CONSTRAINT moz_uniqueid UNIQUE (name, host, path, originAttributes));`;
const PERMS =
  `CREATE TABLE moz_perms (id INTEGER PRIMARY KEY, origin TEXT, type TEXT,
   permission INTEGER, expireType INTEGER, expireTime INTEGER, modificationTime INTEGER);`;

function prefs(dir: string, version: number) {
  write(
    path.join(dir, "prefs.js"),
    `user_pref("extensions.lastPlatformVersion", "${version}.0");\n`,
  );
  write(path.join(dir, "times.json"), "{}");
  write(
    path.join(dir, "compatibility.ini"),
    `[Compatibility]\nLastVersion=${version}.0\n`,
  );
}

/** Zen's profile: one cookie still in the write-ahead log, as after a run. */
async function zen(dir: string, version = 146, password = "") {
  prefs(dir, version);
  write(path.join(dir, "user.js"), "// zen");
  write(path.join(dir, "chrome", "userChrome.css"), "/* zen */");
  write(path.join(dir, "extensions", "a@b.xpi"), "xpi");
  write(path.join(dir, "extensions.json"), "{}");
  write(path.join(dir, "zen-sessions.jsonlz4"), "zen tabs");
  write(path.join(dir, "sessionstore.jsonlz4"), "tabs");
  sqlite(path.join(dir, "places.sqlite"), "CREATE TABLE moz_places (id);");

  // cookies.sqlite with its -wal, copied while the writer is open.
  const work = Deno.makeTempDirSync();
  const db = new DatabaseSync(path.join(work, "c.sqlite"));
  db.exec(`PRAGMA user_version = 16; PRAGMA journal_mode = WAL; ${COOKIES}`);
  db.exec(
    `INSERT INTO moz_cookies (originAttributes, name, value, host, path, expiry) VALUES
    ('', 'sid', '${SECRET}', '.example.test', '/', 1),
    ('^userContextId=2', 'sid', 'zen-container', '.example.test', '/', 1),
    ('', 'shared', 'zen', '.both.test', '/', 1)`,
  );
  Deno.copyFileSync(
    path.join(work, "c.sqlite"),
    path.join(dir, "cookies.sqlite"),
  );
  Deno.copyFileSync(
    path.join(work, "c.sqlite-wal"),
    path.join(dir, "cookies.sqlite-wal"),
  );
  db.close();
  Deno.removeSync(work, { recursive: true });

  write(
    path.join(dir, "logins.json"),
    JSON.stringify({ logins: [{ encryptedPassword: "ZEN-FAKE" }] }),
  );
  await key4(path.join(dir, "key4.db"), password);
  sqlite(path.join(dir, "cert9.db"), "CREATE TABLE nssPublic (id);");
  write(
    path.join(dir, "cert_override.txt"),
    "# PSM Certificate Override Settings file\nzen.test:443:\tOID.2.16.840.1.101.3.4.2.1\tAA:BB\t\n",
  );
  sqlite(
    path.join(dir, "permissions.sqlite"),
    `${PERMS} INSERT INTO moz_perms (origin, type, permission) VALUES
      ('https://example.test', 'camera', 1),
      ('moz-extension://zen-uuid', 'persistent-storage', 1)`,
    12,
  );
  const storage = path.join(dir, "storage", "default");
  write(path.join(storage, SITE, ".metadata-v2"), "meta");
  sqlite(
    path.join(storage, SITE, "ls", "data.sqlite"),
    "CREATE TABLE data (k, v);",
  );
  write(path.join(storage, SITE, "ls", "data.sqlite-shm"), "stale index");
  write(path.join(storage, `${SITE}^userContextId=2`, ".metadata-v2"), "meta");
  write(path.join(storage, "moz-extension+++zen-uuid", ".metadata-v2"), "meta");
}

/** Hune's profile after a first start: uBlock, a space with a sign-in. */
function hune(dir: string, version = 161) {
  prefs(dir, version);
  sqlite(
    path.join(dir, "cookies.sqlite"),
    `${COOKIES} INSERT INTO moz_cookies (originAttributes, name, value, host, path, expiry) VALUES
      ('^userContextId=1', 'space', 'hune-space', '.hune.test', '/', 1),
      ('', 'shared', 'hune', '.both.test', '/', 1),
      ('', 'own', 'hune', '.hune-only.test', '/', 1)`,
    16,
  );
  write(
    path.join(dir, "logins.json"),
    JSON.stringify({ logins: [{ encryptedPassword: "HUNE-FAKE" }] }),
  );
  write(path.join(dir, "logins-backup.json"), "{}");
  sqlite(
    path.join(dir, "key4.db"),
    "CREATE TABLE metaData (id, item1, item2);",
  );
  write(
    path.join(dir, "cert_override.txt"),
    "# PSM Certificate Override Settings file\nhune.test:443:\tOID.2.16.840.1.101.3.4.2.1\tCC:DD\t\n",
  );
  sqlite(
    path.join(dir, "permissions.sqlite"),
    `${PERMS} INSERT INTO moz_perms (origin, type, permission) VALUES
      ('moz-extension://hune-ublock', 'persistent-storage', 1),
      ('https://example.test', 'camera', 2)`,
    12,
  );
  sqlite(
    path.join(dir, "storage.sqlite"),
    "CREATE TABLE cache (valid INTEGER NOT NULL DEFAULT 0, build_id TEXT NOT NULL DEFAULT ''); INSERT INTO cache VALUES (1, 'hune');",
  );
  write(
    path.join(
      dir,
      "storage",
      "default",
      "moz-extension+++hune-ublock",
      ".metadata-v2",
    ),
    "ublock",
  );
}

interface Fixture {
  root: string;
  from: string;
  to: string;
  temp: string;
  lines: string[];
  options: (extra?: Partial<Options>) => Options;
}

async function fixture(zenVersion = 146, password = ""): Promise<Fixture> {
  const root = Deno.makeTempDirSync({ prefix: "hune-migrate-test-" });
  const from = path.join(root, "zen", "Profiles", "abc.Default (release)");
  const to = path.join(root, "Hune", "Profiles", "xyz.default-release");
  const temp = path.join(root, "tmp");
  Deno.mkdirSync(temp);
  await zen(from, zenVersion, password);
  hune(to);
  const lines: string[] = [];
  return {
    root,
    from,
    to,
    temp,
    lines,
    options: (extra = {}) => ({
      from,
      to,
      browser: "zen",
      apply: false,
      history: false,
      tabs: false,
      allowNewer: false,
      tempRoot: temp,
      running: () => Promise.resolve(["explorer.exe"]),
      now: new Date(2026, 11, 3, 21, 0, 0),
      log: (l) => lines.push(l),
      ...extra,
    }),
  };
}

async function snapshot(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const walk = async (d: string) => {
    for (
      const e of [...Deno.readDirSync(d)].sort((a, b) =>
        a.name < b.name ? -1 : 1
      )
    ) {
      const p = path.join(d, e.name);
      if (e.isDirectory) await walk(p);
      else {
        out[path.relative(dir, p).replaceAll("\\", "/")] = encodeHex(
          await crypto.subtle.digest("SHA-256", Deno.readFileSync(p)),
        );
      }
    }
  };
  await walk(dir);
  return out;
}

function rows(file: string, sql: string): unknown[] {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return db.prepare(sql).all().map((r) => ({ ...r }));
  } finally {
    db.close();
  }
}

function cleanup(f: Fixture) {
  Deno.removeSync(f.root, { recursive: true });
}

// ---------------------------------------------------------------- tests

Deno.test("dry run writes nothing and leaves no temporary copy", async () => {
  const f = await fixture();
  try {
    const before = await snapshot(f.root);
    const r = await migrate(f.options());
    assertEquals(await snapshot(f.root), before);
    assertEquals([...Deno.readDirSync(f.temp)], []);
    assertEquals(r.backup, null);
    assertEquals(r.primary, "none");
    assertEquals(
      r.plan.entries.map((e) => e.name),
      [
        "cookies.sqlite",
        "logins.json",
        "key4.db",
        "cert9.db",
        "cert_override.txt",
        "permissions.sqlite",
      ],
    );
    assertEquals(r.plan.sites, [SITE]);
    const out = f.lines.join("\n");
    assert(out.includes("Dry run: nothing was written"));
    for (
      const kept of [
        "prefs.js",
        "user.js",
        "extensions",
        "chrome",
        "compatibility.ini",
        "times.json",
        "places.sqlite",
        "sessionstore.jsonlz4",
      ]
    ) {
      assert(out.includes(`    ${kept} `), kept);
    }
    for (const leak of [SECRET, "example.test", "ZEN-FAKE"]) {
      assert(!out.includes(leak), `output leaks ${leak}`);
    }
  } finally {
    cleanup(f);
  }
});

Deno.test("apply copies the session, keeps Hune's own and backs up first", async () => {
  const f = await fixture();
  try {
    const huneBefore = await snapshot(f.to);
    const zenBefore = await snapshot(f.from);
    const r = await migrate(f.options({ apply: true }));
    const to = f.to;

    assertEquals(await snapshot(f.from), zenBefore, "Zen's profile untouched");
    assert(r.backup && r.backup.endsWith(".backup-20261203-210000"));
    assertEquals(await snapshot(r.backup!), huneBefore, "backup = Hune before");
    assertEquals([...Deno.readDirSync(f.temp)], []);
    // Each database lands as one file: no journal left beside it.
    assertEquals(
      [...Deno.readDirSync(to)].map((e) => e.name).filter((n) =>
        /-(wal|shm|journal)$/.test(n)
      ),
      [],
    );

    // Cookies: Zen's (the row from the -wal too), not Zen's container ones;
    // Hune's space cookie and own cookie kept; Zen wins on a clash.
    assertEquals(
      rows(
        path.join(to, "cookies.sqlite"),
        "SELECT originAttributes o, name, value FROM moz_cookies ORDER BY host, name, o",
      ),
      [
        { o: "", name: "shared", value: "zen" },
        { o: "", name: "sid", value: SECRET },
        { o: "", name: "own", value: "hune" },
        { o: "^userContextId=1", name: "space", value: "hune-space" },
      ],
    );

    // Passwords: Zen's logins and key together; Hune's stale backup gone.
    assertEquals(
      Deno.readTextFileSync(path.join(to, "logins.json")),
      Deno.readTextFileSync(path.join(f.from, "logins.json")),
    );
    assertEquals(await primaryPassword(path.join(to, "key4.db")), "none");
    assertEquals(
      [...Deno.readDirSync(to)].some((e) => e.name === "logins-backup.json"),
      false,
    );

    // Exceptions of both; permissions: Zen's sites, Hune's add-on.
    const overrides = Deno.readTextFileSync(path.join(to, "cert_override.txt"));
    assert(
      overrides.includes("zen.test:443") && overrides.includes("hune.test:443"),
    );
    assertEquals(
      rows(
        path.join(to, "permissions.sqlite"),
        "SELECT origin, type, permission FROM moz_perms ORDER BY origin",
      ),
      [
        { origin: "https://example.test", type: "camera", permission: 1 },
        {
          origin: "moz-extension://hune-ublock",
          type: "persistent-storage",
          permission: 1,
        },
      ],
    );

    // Site data: the site, not Zen's container or add-on; Hune's add-on kept;
    // the quota cache is invalidated.
    const storage = path.join(to, "storage", "default");
    assertEquals(
      [...Deno.readDirSync(storage)].map((e) => e.name).sort(),
      [SITE, "moz-extension+++hune-ublock"].sort(),
    );
    assertEquals(
      Object.keys(await snapshot(path.join(storage, SITE))).sort(),
      [".metadata-v2", "ls/data.sqlite"],
    );
    assertEquals(
      rows(path.join(to, "storage.sqlite"), "SELECT valid FROM cache"),
      [{ valid: 0 }],
    );

    // Never copied.
    const after = await snapshot(to);
    assertEquals(after["prefs.js"], huneBefore["prefs.js"]);
    assertEquals(after["compatibility.ini"], huneBefore["compatibility.ini"]);
    assertEquals(after["times.json"], huneBefore["times.json"]);
    for (
      const name of [
        "user.js",
        "places.sqlite",
        "sessionstore.jsonlz4",
        "extensions.json",
        "zen-sessions.jsonlz4",
      ]
    ) {
      assertEquals(after[name], undefined, name);
    }
    assert(
      !Object.keys(after).some((k) =>
        k.startsWith("chrome/") || k.startsWith("extensions/")
      ),
    );
    assert(!f.lines.join("\n").includes(SECRET));
  } finally {
    cleanup(f);
  }
});

Deno.test("--history and --tabs add their files", async () => {
  const f = await fixture();
  try {
    await migrate(f.options({ apply: true, history: true, tabs: true }));
    const after = await snapshot(f.to);
    assert(after["places.sqlite"] && after["sessionstore.jsonlz4"]);
  } finally {
    cleanup(f);
  }
});

Deno.test("running twice gives the same profile", async () => {
  const f = await fixture();
  try {
    const first = await migrate(f.options({ apply: true }));
    const once = await snapshot(f.to);
    const second = await migrate(
      f.options({ apply: true, now: new Date(2026, 11, 3, 21, 5, 0) }),
    );
    assertEquals(await snapshot(f.to), once);
    assert(first.backup !== second.backup);
    assertEquals(await snapshot(second.backup!), once);
  } finally {
    cleanup(f);
  }
});

Deno.test("refuses while a browser is open", async () => {
  const f = await fixture();
  try {
    const before = await snapshot(f.root);
    for (const dir of [f.from, f.to]) {
      for (const lock of ["parent.lock", "lock"]) {
        const p = path.join(dir, lock);
        Deno.writeTextFileSync(p, "");
        await assertRejects(
          () => migrate(f.options({ apply: true })),
          Refusal,
          "looks open",
        );
        Deno.removeSync(p);
      }
    }
    for (const proc of ["zen.exe", "hune.exe"]) {
      await assertRejects(
        () =>
          migrate(
            f.options({ apply: true, running: () => Promise.resolve([proc]) }),
          ),
        Refusal,
        "is running",
      );
    }
    assertEquals(await snapshot(f.root), before);
  } finally {
    cleanup(f);
  }
});

Deno.test("a newer source engine needs --allow-newer", async () => {
  const f = await fixture(170);
  try {
    const before = await snapshot(f.root);
    await migrate(f.options());
    assert(f.lines.some((l) => l.includes("newer engine (170)")));
    await assertRejects(
      () => migrate(f.options({ apply: true })),
      Refusal,
      "--allow-newer",
    );
    assertEquals(await snapshot(f.root), before);
    assertEquals([...Deno.readDirSync(f.temp)], []);
    const r = await migrate(f.options({ apply: true, allowNewer: true }));
    assert(r.backup);
  } finally {
    cleanup(f);
  }
});

Deno.test("a primary password is reported, never needed", async () => {
  const f = await fixture(146, "not-the-real-one");
  try {
    const r = await migrate(f.options());
    assertEquals(r.primary, "set");
    const out = f.lines.join("\n");
    assert(out.includes("stay locked"));
    assert(!out.includes("not-the-real-one"));
  } finally {
    cleanup(f);
  }
});

Deno.test("an error removes the temporary copies and writes nothing", async () => {
  const f = await fixture();
  try {
    Deno.writeTextFileSync(path.join(f.to, "cookies.sqlite"), "not a database");
    const before = await snapshot(f.root);
    await assertRejects(() => migrate(f.options({ apply: true })));
    assertEquals(await snapshot(f.root), before);
    assertEquals([...Deno.readDirSync(f.temp)], []);
  } finally {
    cleanup(f);
  }
});

Deno.test("profiles.ini: the install default, used last", () => {
  const root = Deno.makeTempDirSync({ prefix: "hune-migrate-ini-" });
  try {
    for (const p of ["Profiles/a", "Profiles/b", "Profiles/old"]) {
      write(path.join(root, ...p.split("/"), "prefs.js"), "");
    }
    Deno.utimeSync(path.join(root, "Profiles", "a", "prefs.js"), 1000, 1000);
    Deno.utimeSync(path.join(root, "Profiles", "b", "prefs.js"), 2000, 2000);
    write(
      path.join(root, "profiles.ini"),
      [
        "[Profile0]",
        "Name=old",
        "IsRelative=1",
        "Path=Profiles/old",
        "Default=1",
        "[Profile1]",
        "IsRelative=1",
        "Path=Profiles/a",
        "[Profile2]",
        "IsRelative=1",
        "Path=Profiles/b",
        "[InstallAAA]",
        "Default=Profiles/a",
        "[InstallBBB]",
        "Default=Profiles/b",
        "",
      ].join("\r\n"),
    );
    const found = defaultProfile(root);
    assertEquals(found.dir, path.join(root, "Profiles", "b"));
    assertEquals(found.others, 2);
  } finally {
    Deno.removeSync(root, { recursive: true });
  }
});

Deno.test("helpers: overrides merge, errors hide site folders", () => {
  assertEquals(
    mergeOverrides(
      "# h\na:443:\tX\t1\t\n",
      "# h\na:443:\tX\t0\t\nb:443:\tX\t2\t\n",
    ),
    "# h\na:443:\tX\t1\t\nb:443:\tX\t2\t\n",
  );
  assertEquals(
    redact(`copy C:\\p\\storage\\default\\https+++mail.example\\ls failed`),
    "copy C:\\p\\storage\\default\\<site> failed",
  );
});
