/**
 * Measures an unpacked Hune package the same way every time.
 *
 *   deno run -A hune/sizes.ts <unpacked folder> [--top 25] [--depth 2]
 *       [--dupes] [--deflate] [--json out.json]
 *
 * Prints the total (MB are 10^6 bytes), the file count, the biggest files,
 * the biggest folders (down to --depth levels), sizes by extension and,
 * with --dupes, files whose SHA-256 appears more than once. --deflate adds
 * each item's deflate size (level 6, about what the zip holds), slower.
 * Used for every step of "Package size" in docs/light.md.
 */
import * as path from "@std/path";

export interface FileEntry {
  rel: string;
  size: number;
}

export interface SizeReport {
  root: string;
  files: number;
  bytes: number;
  deflateBytes?: number;
  topFiles: Array<{ rel: string; size: number; deflate?: number }>;
  topFolders: Array<{ rel: string; size: number; files: number }>;
  byExtension: Array<{ ext: string; size: number; files: number }>;
  dupes?: Array<{ sha256: string; size: number; paths: string[] }>;
}

/** Every regular file under root, with '/' separators, sorted. */
export function listFiles(root: string): FileEntry[] {
  const out: FileEntry[] = [];
  const walk = (rel: string) => {
    for (const e of Deno.readDirSync(rel ? path.join(root, rel) : root)) {
      const child = rel ? `${rel}/${e.name}` : e.name;
      if (e.isSymlink) continue;
      if (e.isDirectory) walk(child);
      else if (e.isFile) {
        out.push({
          rel: child,
          size: Deno.statSync(path.join(root, child)).size,
        });
      }
    }
  };
  walk("");
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

/** Extension as shown in the report: ".dll", or "(none)". */
export function extensionOf(rel: string): string {
  const base = rel.slice(rel.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot).toLowerCase() : "(none)";
}

/** Sums sizes per folder prefix up to `depth` levels. */
export function folderSizes(
  files: FileEntry[],
  depth: number,
): Map<string, { size: number; files: number }> {
  const m = new Map<string, { size: number; files: number }>();
  for (const f of files) {
    const parts = f.rel.split("/");
    for (let d = 1; d <= Math.min(depth, parts.length - 1); d++) {
      const key = parts.slice(0, d).join("/") + "/";
      const v = m.get(key) ?? { size: 0, files: 0 };
      v.size += f.size;
      v.files += 1;
      m.set(key, v);
    }
  }
  return m;
}

async function sha256File(file: string): Promise<string> {
  const data = await Deno.readFile(file);
  const h = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function deflateSize(file: string): Promise<number> {
  const data = await Deno.readFile(file);
  const stream = new Blob([data]).stream().pipeThrough(
    new CompressionStream("deflate-raw"),
  );
  let n = 0;
  for await (const chunk of stream) n += chunk.byteLength;
  return Math.min(n, data.byteLength);
}

/** Groups files with the same size and SHA-256 (empty files ignored). */
export async function findDupes(
  root: string,
  files: FileEntry[],
): Promise<Array<{ sha256: string; size: number; paths: string[] }>> {
  const bySize = new Map<number, FileEntry[]>();
  for (const f of files) {
    if (f.size === 0) continue;
    bySize.set(f.size, [...(bySize.get(f.size) ?? []), f]);
  }
  const out: Array<{ sha256: string; size: number; paths: string[] }> = [];
  for (const [size, group] of bySize) {
    if (group.length < 2) continue;
    const byHash = new Map<string, string[]>();
    for (const f of group) {
      const h = await sha256File(path.join(root, f.rel));
      byHash.set(h, [...(byHash.get(h) ?? []), f.rel]);
    }
    for (const [sha256, paths] of byHash) {
      if (paths.length > 1) out.push({ sha256, size, paths });
    }
  }
  return out.sort((a, b) =>
    b.size * (b.paths.length - 1) - a.size * (a.paths.length - 1)
  );
}

export async function measure(
  root: string,
  opts: { top: number; depth: number; dupes: boolean; deflate: boolean },
): Promise<SizeReport> {
  const files = listFiles(root);
  const bytes = files.reduce((s, f) => s + f.size, 0);
  const sorted = [...files].sort((a, b) => b.size - a.size);
  const report: SizeReport = {
    root,
    files: files.length,
    bytes,
    topFiles: sorted.slice(0, opts.top).map((f) => ({ ...f })),
    topFolders: [...folderSizes(files, opts.depth)]
      .map(([rel, v]) => ({ rel, ...v }))
      .sort((a, b) => b.size - a.size)
      .slice(0, opts.top),
    byExtension: [],
  };
  const ext = new Map<string, { size: number; files: number }>();
  for (const f of files) {
    const e = extensionOf(f.rel);
    const v = ext.get(e) ?? { size: 0, files: 0 };
    v.size += f.size;
    v.files += 1;
    ext.set(e, v);
  }
  report.byExtension = [...ext].map(([e, v]) => ({ ext: e, ...v }))
    .sort((a, b) => b.size - a.size).slice(0, opts.top);
  if (opts.deflate) {
    let total = 0;
    const per = new Map<string, number>();
    for (const f of files) {
      const d = await deflateSize(path.join(root, f.rel));
      per.set(f.rel, d);
      total += d;
    }
    report.deflateBytes = total;
    for (const t of report.topFiles) t.deflate = per.get(t.rel);
  }
  if (opts.dupes) report.dupes = await findDupes(root, files);
  return report;
}

const mb = (n: number) => (n / 1e6).toFixed(1).padStart(8);

export function format(r: SizeReport): string {
  const lines: string[] = [];
  lines.push(`${r.root}`);
  lines.push(
    `total ${(r.bytes / 1e6).toFixed(1)} MB in ${r.files} files` +
      (r.deflateBytes !== undefined
        ? `, deflate ${(r.deflateBytes / 1e6).toFixed(1)} MB`
        : ""),
  );
  lines.push("", "top files (MB)");
  for (const f of r.topFiles) {
    lines.push(
      `${mb(f.size)}${
        f.deflate !== undefined ? ` ${mb(f.deflate)}` : ""
      }  ${f.rel}`,
    );
  }
  lines.push("", "top folders (MB, files)");
  for (const f of r.topFolders) {
    lines.push(`${mb(f.size)} ${String(f.files).padStart(6)}  ${f.rel}`);
  }
  lines.push("", "by extension (MB, files)");
  for (const e of r.byExtension) {
    lines.push(`${mb(e.size)} ${String(e.files).padStart(6)}  ${e.ext}`);
  }
  if (r.dupes) {
    const waste = r.dupes.reduce(
      (s, d) => s + d.size * (d.paths.length - 1),
      0,
    );
    lines.push(
      "",
      `duplicates: ${r.dupes.length} group(s), ${
        (waste / 1e6).toFixed(2)
      } MB repeated`,
    );
    for (const d of r.dupes.slice(0, 40)) {
      lines.push(`${mb(d.size)} x${d.paths.length}  ${d.paths.join("  ")}`);
    }
  }
  return lines.join("\n");
}

function flag(name: string): string | undefined {
  const i = Deno.args.indexOf(name);
  return i >= 0 ? Deno.args[i + 1] : undefined;
}

if (import.meta.main) {
  const root = Deno.args.find((a, i) =>
    !a.startsWith("--") &&
    !["--top", "--depth", "--json"].includes(Deno.args[i - 1] ?? "")
  );
  if (!root) {
    console.error(
      "usage: deno run -A hune/sizes.ts <unpacked folder> [--top N] [--depth N] [--dupes] [--deflate] [--json out.json]",
    );
    Deno.exit(2);
  }
  const report = await measure(path.resolve(root), {
    top: Number(flag("--top") ?? 25),
    depth: Number(flag("--depth") ?? 2),
    dupes: Deno.args.includes("--dupes"),
    deflate: Deno.args.includes("--deflate"),
  });
  console.log(format(report));
  const json = flag("--json");
  if (json) Deno.writeTextFileSync(json, JSON.stringify(report, null, 2));
}
