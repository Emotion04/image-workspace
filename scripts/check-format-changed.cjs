const { spawnSync } = require("node:child_process");
const path = require("node:path");

const rootDirectory = path.resolve(__dirname, "..");
const requestedBase = process.argv[2] || process.env.FORMAT_BASE || "";
const requestedHead = process.argv[3] || process.env.FORMAT_HEAD || "HEAD";
const sourceExtensions = new Set([".cjs", ".css", ".html", ".js", ".json", ".mjs", ".ts", ".tsx"]);

function runGit(...args) {
    const result = spawnSync("git", args, { cwd: rootDirectory, encoding: "utf8" });
    if (result.status !== 0) return "";
    return result.stdout.trim();
}

function resolveRevision(revision, fallback) {
    if (!revision || /^0+$/.test(revision)) return fallback;
    return runGit("rev-parse", "--verify", revision) ? revision : fallback;
}

const hasExplicitRange = Boolean(process.argv[2] || process.argv[3] || process.env.FORMAT_BASE || process.env.FORMAT_HEAD);
const head = resolveRevision(requestedHead, "HEAD");
const base = resolveRevision(requestedBase, head);
const trackedFiles = hasExplicitRange ? runGit("diff", "--name-only", "--diff-filter=ACMR", base, head) : runGit("diff", "--name-only", "--diff-filter=ACMR", "HEAD");
const untrackedFiles = hasExplicitRange ? "" : runGit("ls-files", "--others", "--exclude-standard");
const changedFiles = `${trackedFiles}\n${untrackedFiles}`
    .split(/\r?\n/)
    .map((file) => file.trim())
    .filter(Boolean)
    .filter((file) => file !== "package-lock.json")
    .filter((file) => sourceExtensions.has(path.extname(file).toLowerCase()))
    .map((file) => path.resolve(rootDirectory, file));

if (changedFiles.length === 0) {
    console.log(hasExplicitRange ? `No supported source files changed between ${base} and ${head}.` : "No supported source files changed in the working tree.");
    process.exit(0);
}

const prettierCli = require.resolve("prettier/bin/prettier.cjs");
const result = spawnSync(process.execPath, [prettierCli, "--check", ...changedFiles], { cwd: rootDirectory, stdio: "inherit" });
process.exit(result.status ?? 1);
