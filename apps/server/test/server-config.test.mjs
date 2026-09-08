import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import test from "node:test";

const run = promisify(execFile);

test("server loads root env independently of cwd and preserves injected variables", async (t) => {
    const root = await mkdtemp(join(tmpdir(), "denim-config-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const moduleDirectory = join(root, "apps/server/dist");
    await mkdir(moduleDirectory, { recursive: true });
    const modulePath = join(moduleDirectory, "config.mjs");
    await copyFile(new URL("../dist/config.js", import.meta.url), modulePath);
    await writeFile(join(root, ".env.server"), 'DENIM_ACCESS_PASSWORD="fixture-password-only"\nDASHSCOPE_API_KEY="fixture-key # quoted"\nPORT=3002\n');
    const env = { ...process.env, PORT: "4002" };
    for (const key of Object.keys(env)) {
        if (key.startsWith("DENIM_") || key.startsWith("DASHSCOPE_") || key.startsWith("OPENAI_COMPATIBLE_")) delete env[key];
    }
    const source = `
        import { loadServerEnvironment, loadServerConfig } from ${JSON.stringify(pathToFileURL(modulePath).href)};
        loadServerEnvironment();
        const config = loadServerConfig();
        console.log(JSON.stringify({ port: config.port, mode: config.access.mode, parsedQuotedValue: config.dashscope.apiKey === "fixture-key # quoted", customPasswordLoaded: config.access.password === "another-fixture-password" }));
    `;
    const result = await run(process.execPath, ["--input-type=module", "-e", source], { cwd: moduleDirectory, env });
    assert.deepEqual(JSON.parse(result.stdout), { port: 4002, mode: "basic", parsedQuotedValue: true, customPasswordLoaded: false });

    const custom = join(root, "custom.env");
    await writeFile(custom, 'DENIM_ACCESS_PASSWORD="another-fixture-password"\nDASHSCOPE_API_KEY="fixture-key # quoted"\nPORT=3003\n');
    const explicit = await run(process.execPath, ["--input-type=module", "-e", source], { cwd: moduleDirectory, env: { ...env, DENIM_ENV_FILE: custom } });
    assert.equal(JSON.parse(explicit.stdout).customPasswordLoaded, true);
    await assert.rejects(run(process.execPath, ["--input-type=module", "-e", source], { cwd: moduleDirectory, env: { ...env, DENIM_ENV_FILE: join(root, "missing.env") } }), (error) => {
        assert.match(error.stderr, /ENOENT/);
        assert.doesNotMatch(error.stderr, /fixture-key|fixture-password/);
        return true;
    });

    await rm(join(root, ".env.server"));
    const injected = await run(process.execPath, ["--input-type=module", "-e", source], {
        cwd: moduleDirectory,
        env: { ...env, DENIM_ACCESS_PASSWORD: "injected-fixture-password", DASHSCOPE_API_KEY: "fixture-key # quoted" },
    });
    assert.equal(JSON.parse(injected.stdout).mode, "basic");
});
