import test from "node:test";
import assert from "node:assert/strict";
import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  rmdirSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";

const project = fileURLToPath(new URL("..", import.meta.url));
const node = process.execPath;
const npm = process.env.npm_execpath;
const win = process.platform === "win32";

const invoke = (args, receipt) => {
  const result = spawnSync(node, args, {
    encoding: "utf8",
    timeout: 90_000,
    env: receipt
      ? { ...process.env, TIDEPOST_TOOL_RECEIPT: receipt }
      : process.env,
  });
  const output = (result.stdout ?? "") + "\n" + (result.stderr ?? "");
  assert.ifError(result.error);
  return { code: result.status, output };
};
const checkRefusal = ({ code, output }) => {
  assert.equal(code, 1, output);
  assert.match(output, /1 distinct, independently solved and replayed levels/);
  assert.match(output, /Release blocked: fewer than 1000 verified levels/);
};

test("release gate runs through real paths, path aliases and npm --prefix", () => {
  const temp = realpathSync(tmpdir());
  const scratch = mkdtempSync(join(temp, "tidepost-cli-"));
  const fixture = join(scratch, "fixture"),
    alias = join(scratch, "alias"),
    receipt = join(scratch, "called.txt");
  try {
    mkdirSync(fixture);
    cpSync(join(project, "scripts"), join(fixture, "scripts"), {
      recursive: true,
    });
    cpSync(join(project, "src"), join(fixture, "src"), { recursive: true });
    cpSync(join(project, "package.json"), join(fixture, "package.json"));
    // Fixed undersized fixture even after the real campaign reaches 1000.
    const source = join(fixture, "src", "levels.ts");
    renameSync(source, join(fixture, "src", "levels-source.ts"));
    writeFileSync(
      source,
      'import {levels as original,study} from "./levels-source.ts"; export const levels=original.slice(0,1); export {study};\n',
    );
    const manifest = JSON.parse(
      readFileSync(join(project, "qa", "catalog.json"), "utf8"),
    );
    mkdirSync(join(fixture, "qa"));
    writeFileSync(
      join(fixture, "qa", "catalog.json"),
      JSON.stringify(
        { ...manifest, levels: manifest.levels.slice(0, 1) },
        null,
        2,
      ) + "\n",
    );
    symlinkSync(fixture, alias, win ? "junction" : "dir");
    for (const path of [fixture, alias]) {
      checkRefusal(
        invoke([
          "--experimental-strip-types",
          join(path, "scripts", "catalog.mjs"),
          "--release",
        ]),
      );
    }

    assert.ok(npm, "Use npm test for the npm --prefix integration check");
    const bin = join(fixture, "node_modules", ".bin");
    mkdirSync(bin, { recursive: true });
    for (const tool of ["tsc", "vite"]) {
      const script = win
        ? "@echo " + tool + '>>"%TIDEPOST_TOOL_RECEIPT%"\r\n@exit /b 0\r\n'
        : "#!/bin/sh\nprintf '%s\\n' " +
          tool +
          ' >> "$TIDEPOST_TOOL_RECEIPT"\n';
      writeFileSync(join(bin, tool + (win ? ".cmd" : "")), script, {
        mode: 0o755,
      });
    }
    // A positive control proves the probes intercept the tools from npm scripts.
    const preview = invoke([npm, "--prefix", fixture, "run", "build"], receipt);
    assert.equal(preview.code, 0, preview.output);
    assert.deepEqual(readFileSync(receipt, "utf8").trim().split(/\r?\n/), [
      "tsc",
      "vite",
    ]);
    unlinkSync(receipt);
    // The atomic builder checks Git provenance before running the solver.
    writeFileSync(join(fixture, ".gitignore"), "node_modules/\n");
    writeFileSync(join(fixture, ".gitattributes"), "* -text\n");
    for (const args of [["init", "-q"], ["add", "."],
      ["-c", "user.name=Tidepost fixture", "-c", "user.email=fixture@example.invalid",
       "-c", "commit.gpgsign=false", "commit", "-qm", "One-level CLI test"]]) {
      const result = spawnSync("git", args, { cwd: fixture, encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
    }
    for (const path of [fixture, alias]) {
      checkRefusal(invoke([npm, "--prefix", path, "run", "check:release"]));
      const release = invoke(
        [npm, "--prefix", path, "run", "build:release"],
        receipt,
      );
      assert.equal(release.code, 1, release.output);
      assert.match(release.output, /Release blocked: 1\/1000 catalog rows/);
      assert.equal(
        existsSync(receipt),
        false,
        "release pipeline reached TypeScript or Vite",
      );
      assert.equal(existsSync(join(path, "release-dist", "candidate")), false);
    }
  } finally {
    // Remove the alias itself before cleanup; never follow it.
    if (existsSync(alias)) {
      if (win) rmdirSync(alias);
      else unlinkSync(alias);
    }
    if (
      dirname(realpathSync(scratch)) === temp &&
      basename(scratch).startsWith("tidepost-cli-")
    )
      rmSync(scratch, { recursive: true, force: true });
  }
});
