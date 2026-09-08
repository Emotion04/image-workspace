import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createServerApplication } from "../dist/app.js";
import { loadServerConfig } from "../dist/config.js";

test("public server requires explicit access configuration", () => {
    assert.throws(() => loadServerConfig({}), /DENIM_ACCESS_PASSWORD/);
    assert.equal(loadServerConfig({ DENIM_ACCESS_PASSWORD: "2026" }).access.mode, "basic");
    assert.throws(() => loadServerConfig({ DENIM_ACCESS_PASSWORD: "   " }), /不能为空白/);
    assert.throws(() => loadServerConfig({ DENIM_ACCESS_USERNAME: "bad:name", DENIM_ACCESS_PASSWORD: "fixture-password-only" }), /DENIM_ACCESS_USERNAME/);
    assert.deepEqual(loadServerConfig({ DENIM_ALLOW_UNAUTHENTICATED: "true" }).access, { mode: "unprotected" });
    assert.equal(loadServerConfig({ DENIM_ALLOW_UNAUTHENTICATED: "true", DENIM_ACCESS_PASSWORD: "fixture-password-only" }).access.mode, "basic");
});

test("HTTP access gate protects pages, diagnostics, media and all task operations", async (t) => {
    const directory = await mkdtemp(join(tmpdir(), "denim-access-"));
    await writeFile(join(directory, "index.html"), "<html>fixture workbench</html>");
    await writeFile(join(directory, "fixture.png"), Buffer.from([1, 2, 3]));
    const config = loadServerConfig({
        DENIM_ACCESS_PASSWORD: "fixture-password-only",
        DASHSCOPE_API_KEY: "fixture-provider-secret",
        DENIM_STATIC_DIR: directory,
    });
    let submissions = 0;
    const application = createServerApplication({
        config,
        providerGateway: { status: () => ({ dashscope: true }) },
        taskService: {
            list: () => [],
            submit: async () => {
                submissions += 1;
                return { id: "fixture", status: "queued" };
            },
        },
        mediaStore: { open: async () => ({ filePath: join(directory, "fixture.png"), mimeType: "image/png" }) },
    });
    t.after(async () => {
        await new Promise((resolve) => {
            application.server.close(resolve);
            application.server.closeAllConnections();
        });
        await rm(directory, { recursive: true, force: true });
    });
    application.server.listen(0, "127.0.0.1");
    await once(application.server, "listening");
    const origin = `http://127.0.0.1:${application.server.address().port}`;
    const authorization = `Basic ${Buffer.from("studio:fixture-password-only").toString("base64")}`;
    const request = (path, init = {}) => fetch(`${origin}${path}`, init);

    const health = await request("/healthz");
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { ok: true });
    for (const [path, method] of [
        ["/", "GET"],
        ["/config.js", "GET"],
        ["/api/health", "GET"],
        ["/api/tasks", "GET"],
        ["/api/media/fixture", "GET"],
        ["/api/tasks", "POST"],
        ["/api/tasks/fixture/cancel", "POST"],
        ["/api/tasks/fixture/retry", "POST"],
        ["/api/tasks/fixture", "DELETE"],
    ]) {
        const response = await request(path, { method });
        assert.equal(response.status, 401, `${method} ${path}`);
        assert.match(response.headers.get("www-authenticate"), /Basic/);
        assert.match(response.headers.get("www-authenticate"), /2016 \+ 10/);
        assert.equal((await response.json()).error.code, "AUTH_REQUIRED");
    }
    for (const invalid of ["Basic !!!", "Bearer fixture-password-only", `Basic ${Buffer.from("studio:wrong").toString("base64")}`]) {
        assert.equal((await request("/api/tasks", { headers: { authorization: invalid } })).status, 401);
    }
    assert.equal(submissions, 0);

    const page = await request("/", { headers: { authorization } });
    assert.equal(page.status, 200);
    assert.match(await page.text(), /fixture workbench/);
    const script = await request("/config.js", { headers: { authorization } });
    const scriptText = await script.text();
    assert.match(scriptText, /SERVER_API_BASE_URL/);
    assert.doesNotMatch(scriptText, /fixture-password|fixture-provider|ACCESS_PASSWORD|API_KEY/);
    const diagnostics = await request("/api/health", { headers: { authorization } }).then((response) => response.json());
    assert.deepEqual(diagnostics.providers, { dashscope: true });
    const media = await request("/api/media/fixture", { headers: { authorization } });
    assert.equal(media.status, 200);
    assert.equal((await media.arrayBuffer()).byteLength, 3);

    for (const headers of [{ Origin: "https://outside.example" }, { Origin: "null" }, { "Sec-Fetch-Site": "cross-site" }, { "Sec-Fetch-Site": "same-site" }]) {
        const response = await request("/api/tasks", { method: "POST", headers: { authorization, "Content-Type": "application/json", ...headers }, body: "{}" });
        assert.equal(response.status, 403);
        assert.equal((await response.json()).error.code, "CROSS_ORIGIN_REQUEST");
    }
    const form = await request("/api/tasks", { method: "POST", headers: { authorization, "Content-Type": "text/plain" }, body: "{}" });
    assert.equal(form.status, 415);
    assert.equal(submissions, 0);
    for (const headers of [{ Origin: origin, "Sec-Fetch-Site": "same-origin" }, { Origin: origin.replace("http:", "https:"), "Sec-Fetch-Site": "same-origin" }, {}]) {
        const created = await request("/api/tasks", { method: "POST", headers: { authorization, "Content-Type": "application/json", ...headers }, body: "{}" });
        assert.equal(created.status, 202);
    }
    assert.equal(submissions, 3);
});
