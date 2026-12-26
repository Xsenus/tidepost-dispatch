import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as localFs from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const floor = 1000;
const manifest = "qa/catalog.json";
const stagePrefix = ".release-stage-";
const readyName = "READY";
const commitPattern = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

export function catalogInfo(bytes) {
  const data = JSON.parse(bytes);
  if (data?.schema !== 2 || !Array.isArray(data.levels))
    throw Error("Invalid release catalog schema");
  const ids = new Set(), signatures = new Set();
  for (const row of data.levels) {
    if (
      typeof row?.id !== "string" || !/^TP-\d{4}$/.test(row.id) ||
      !Number.isSafeInteger(row.version) || row.version < 1 ||
      typeof row.signature !== "string" || !/^[a-f0-9]{64}$/.test(row.signature) ||
      ids.has(row.id) || signatures.has(row.signature)
    ) throw Error("Invalid or duplicated release catalog row");
    ids.add(row.id); signatures.add(row.signature);
  }
  return { count: ids.size, sha256: hash(bytes) };
}

// Test seams stay internal. The CLI below supplies the real Git/solver/Vite operations.
export function buildRelease(io) {
  io.clear();
  const source = io.snapshot();
  if (source.count < floor)
    throw Error("Release blocked: " + source.count + "/" + floor + " catalog rows");
  const unchanged = () => {
    const now = io.snapshot();
    if (now.commit !== source.commit || now.sha256 !== source.sha256)
      throw Error("Release source changed during validation");
  };
  io.acquire();
  let stage;
  try {
    io.clear();
    unchanged();
    io.audit(); // Real solver/signature/replay/catalog validation; must succeed.
    unchanged();
    stage = io.begin();
    io.build(stage);
    unchanged();
    const evidence = io.finish(stage, source);
    unchanged();
    io.clear(stage);
    io.promote(stage, unchanged, evidence);
  } finally {
    try { if (stage) io.discard(stage); }
    finally { io.release(); }
  }
}

export function localIO(root, { fileSystem: fs = localFs, spawn = execFileSync } = {}) {
  const output = join(root, "release-dist");
  const staleReceipt = join(root, "release-receipt.json");
  const lock = join(root, ".release-build.lock");
  let lockIdentity, stageIdentity;
  const gitEnv = Object.fromEntries(Object.entries(process.env)
    .filter(([name]) => !/^GIT_/i.test(name)));
  const git = (...args) => spawn("git", args, {
    cwd: root, env: { ...gitEnv, GIT_OPTIONAL_LOCKS: "0" }, maxBuffer: 16 * 1024 * 1024,
  });
  const node = (...args) => spawn(process.execPath, args, {
    cwd: root, stdio: "inherit",
  });

  function absent(path) {
    try { fs.lstatSync(path); }
    catch (error) { if (error.code === "ENOENT") return; throw error; }
    throw Error("Refusing to reuse an existing release destination or receipt");
  }
  function inventory(site, dir = site) {
    const rows = [];
    for (const item of fs.readdirSync(dir).sort()) {
      if (item.includes("\\") || /[\x00-\x1f]/.test(item))
        throw Error("Release output contains a nonportable path");
      const path = join(dir, item), meta = fs.lstatSync(path);
      if (meta.isDirectory()) rows.push(...inventory(site, path));
      else if (meta.isFile()) {
        const bytes = fs.readFileSync(path);
        rows.push({
          path: relative(site, path).split(sep).join("/"),
          bytes: bytes.length, sha256: hash(bytes),
        });
      } else throw Error("Release output contains a link or special entry");
    }
    return rows;
  }
  function regular(path, limit = Number.MAX_SAFE_INTEGER) {
    const meta = fs.lstatSync(path);
    if (!meta.isFile() || meta.size > limit) throw Error("Nonregular or oversized candidate file");
    return fs.readFileSync(path);
  }
  function inspect(dir, marked) {
    if (!fs.lstatSync(dir).isDirectory()) throw Error("Invalid candidate directory");
    const names = marked ? [readyName, "catalog.json", "receipt.json", "site"]
      : ["catalog.json", "receipt.json", "site"];
    if (JSON.stringify(fs.readdirSync(dir).sort()) !== JSON.stringify(names))
      throw Error("Candidate is incomplete or contains unexpected entries");
    const receiptBytes = regular(join(dir, "receipt.json"), 4 * 1024 * 1024);
    const receipt = JSON.parse(receiptBytes);
    const expected = Buffer.from(hash(receiptBytes) + "\n");
    if (marked && !regular(join(dir, readyName), 65).equals(expected))
      throw Error("Candidate READY marker does not match receipt");
    const catalog = regular(join(dir, "catalog.json"), 8 * 1024 * 1024);
    const actual = catalogInfo(catalog);
    const site = join(dir, "site");
    if (!fs.lstatSync(site).isDirectory()) throw Error("Invalid release site directory");
    const files = inventory(site), canonical = JSON.stringify(files);
    if (
      receipt?.schema !== 1 || receipt.kind !== "local-release-candidate" ||
      typeof receipt.commit !== "string" || !commitPattern.test(receipt.commit) ||
      actual.count < floor || receipt.levels !== actual.count ||
      receipt.catalogSha256 !== actual.sha256 ||
      receipt.siteSha256 !== hash(canonical) || JSON.stringify(receipt.files) !== canonical ||
      !files.some((file) => file.path === "index.html" && file.bytes > 0)
    ) throw Error("Candidate receipt does not match the site or catalog");
    return { receipt, receiptBytes, catalog };
  }
  function copySite(from, to) {
    fs.mkdirSync(to);
    for (const entry of fs.readdirSync(from).sort()) {
      const source = join(from, entry), target = join(to, entry);
      if (fs.lstatSync(source).isDirectory()) copySite(source, target);
      else fs.writeFileSync(target, regular(source), { flag: "wx" });
    }
  }

  function identify(path) {
    const stat = fs.lstatSync(path, { bigint: true });
    if (!stat.isDirectory() || !stat.ino)
      throw Error("Release staging needs a stable directory identity");
    return { path, dev: stat.dev, ino: stat.ino };
  }
  function requireOwned(id, path) {
    const current = identify(path);
    if (!id || id.path !== path || id.dev !== current.dev || id.ino !== current.ino)
      throw Error("Release directory identity changed; refusing to reuse or remove it");
  }
  function cleanup(id, path, remove) {
    try { requireOwned(id, path); remove(path); }
    catch { console.error("Release staging cleanup skipped; inspect the local worktree"); }
  }

  return {
    clear(ownStage) {
      absent(output);
      absent(staleReceipt);
      if (fs.readdirSync(root).some((entry) =>
        entry.startsWith(stagePrefix) && join(root, entry) !== ownStage))
        throw Error("Existing staging data requires inspection; nothing was removed");
    },
    snapshot() {
      if (fs.realpathSync(git("rev-parse", "--show-toplevel").toString().trim()) !== root)
        throw Error("Unexpected Git worktree root");
      if (git("status", "--porcelain=v1", "-z", "--untracked-files=all").length)
        throw Error("Release requires a clean, isolated Git worktree");
      if (git("ls-files", "-v", "-z").toString().split("\0").some((row) => /^[a-zS] /.test(row)))
        throw Error("Release does not accept assume-unchanged or skip-worktree entries");
      const commit = git("rev-parse", "--verify", "HEAD^{commit}").toString().trim();
      if (!commitPattern.test(commit))
        throw Error("Invalid release commit");
      const path = join(root, manifest);
      const meta = fs.lstatSync(path);
      if (!meta.isFile() || meta.size > 8 * 1024 * 1024)
        throw Error("Release catalog must be a regular, bounded file");
      const bytes = fs.readFileSync(path);
      if (!bytes.equals(git("show", commit + ":" + manifest)))
        throw Error("Release catalog differs from the committed bytes");
      return { commit, bytes, ...catalogInfo(bytes) };
    },
    acquire() { fs.mkdirSync(lock); lockIdentity = identify(lock); },
    release() { cleanup(lockIdentity, lock, (path) => fs.rmdirSync(path)); },
    audit() { node("--experimental-strip-types", "scripts/catalog.mjs", "--release"); },
    begin() {
      const stage = fs.mkdtempSync(join(root, stagePrefix));
      stageIdentity = identify(stage);
      return stage;
    },
    build(stage) {
      requireOwned(stageIdentity, stage);
      node("node_modules/typescript/bin/tsc", "--noEmit");
      node("node_modules/vite/bin/vite.js", "build", "--outDir", join(stage, "site"));
    },
    finish(stage, source) {
      requireOwned(stageIdentity, stage);
      const site = join(stage, "site");
      if (!fs.lstatSync(site).isDirectory()) throw Error("Invalid release site directory");
      const files = inventory(site);
      if (!files.some((f) => f.path === "index.html" && f.bytes > 0))
        throw Error("Release output has no nonempty index.html");
      const catalogPath = join(stage, "catalog.json"), receiptPath = join(stage, "receipt.json");
      const receipt = Buffer.from(JSON.stringify({
        schema: 1, kind: "local-release-candidate", commit: source.commit,
        levels: source.count, catalogSha256: source.sha256,
        siteSha256: hash(JSON.stringify(files)), files,
      }, null, 2) + "\n");
      fs.writeFileSync(catalogPath, source.bytes, { flag: "wx" });
      fs.writeFileSync(receiptPath, receipt, { flag: "wx" });
      fs.writeFileSync(join(stage, readyName), hash(receipt) + "\n", { flag: "wx" });
      const readBack = inspect(stage, true);
      if (!readBack.receiptBytes.equals(receipt) || !readBack.catalog.equals(source.bytes))
        throw Error("Staging differs from the frozen receipt or catalog");
      return { receiptBytes: receipt, catalog: Buffer.from(source.bytes) };
    },
    promote(stage, unchanged, frozen) {
      requireOwned(stageIdentity, stage);
      const verified = inspect(stage, true), candidate = join(output, "candidate");
      if (!verified.receiptBytes.equals(frozen.receiptBytes) || !verified.catalog.equals(frozen.catalog))
        throw Error("Staging differs from the frozen receipt or catalog");
      // No replace operations: every directory and file must be ours to create.
      fs.mkdirSync(output);
      fs.mkdirSync(candidate);
      const candidateIdentity = identify(candidate);
      copySite(join(stage, "site"), join(candidate, "site"));
      fs.writeFileSync(join(candidate, "catalog.json"), verified.catalog, { flag: "wx" });
      fs.writeFileSync(join(candidate, "receipt.json"), verified.receiptBytes, { flag: "wx" });
      unchanged();
      requireOwned(candidateIdentity, candidate);
      requireOwned(stageIdentity, stage);
      const copied = inspect(candidate, false);
      if (!copied.receiptBytes.equals(verified.receiptBytes) || !copied.catalog.equals(verified.catalog))
        throw Error("Copied candidate differs from verified staging");
      // Same-volume, fully written completion marker; link never replaces READY.
      const marker = join(stage, readyName), expected = Buffer.from(hash(frozen.receiptBytes) + "\n");
      if (!regular(marker, 65).equals(expected)) throw Error("Staged READY changed before promotion");
      fs.linkSync(marker, join(candidate, readyName));
      if (!inspect(candidate, true).receiptBytes.equals(frozen.receiptBytes))
        throw Error("Promoted receipt differs from the frozen receipt");
    },
    verify() {
      if (!fs.lstatSync(output).isDirectory()) throw Error("Invalid release destination");
      return inspect(join(output, "candidate"), true).receipt;
    },
    discard(stage) {
      cleanup(stageIdentity, stage, (path) => fs.rmSync(path, { recursive: true }));
    },
  };
}

// Node resolves an entry-point symlink or junction before setting import.meta.url.
// Compare canonical paths so the release checks also run through npm --prefix.
if (process.argv[1] && localFs.existsSync(process.argv[1]) &&
    pathToFileURL(localFs.realpathSync(process.argv[1])).href === import.meta.url) {
  try {
    const io = localIO(localFs.realpathSync(new URL("..", import.meta.url)));
    if (process.argv.length === 2) buildRelease(io);
    else if (process.argv.length === 3 && process.argv[2] === "--verify-output")
      console.log(JSON.stringify(io.verify()));
    else throw Error("Usage: node scripts/build-release.mjs [--verify-output]");
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
