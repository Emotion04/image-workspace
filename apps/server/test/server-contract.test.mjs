import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createServerApplication } from "../dist/app.js";
import { LocalMediaStore } from "../dist/media-store.js";
import { PersistentTaskQueue } from "../dist/task-queue.js";
import { ServerTaskService } from "../dist/task-service.js";
import { SqliteTaskStore } from "../dist/task-store.js";
import { createWorkflowTaskExecutor } from "../dist/workflow-task-executor.js";

const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLpvAAAAABJRU5ErkJggg==";

test("server task contract: submit, queue, persist, query and serve media", async (t) => {
    const directory = await mkdtemp(join(tmpdir(), "denim-server-"));
    const mediaStore = new LocalMediaStore(join(directory, "media"), 1024 * 1024);
    await mediaStore.initialize();
    const taskStore = new SqliteTaskStore(join(directory, "tasks.sqlite"));

    const gateway = {
        resolve() {
            return {
                providerId: "fake",
                adapter: {
                    id: "fake:image",
                    async run() {
                        return { images: [{ id: "fake-image", dataUrl: PIXEL }] };
                    },
                },
            };
        },
        status() {
            return { dashscope: false, openAiCompatible: false, viapi: false, defaultProviderId: null };
        },
    };
    const queue = new PersistentTaskQueue(taskStore, createWorkflowTaskExecutor(mediaStore, gateway), 1);
    const taskService = new ServerTaskService(taskStore, queue, mediaStore, gateway);
    queue.start();

    const runtime = {
        config: {
            host: "127.0.0.1",
            port: 0,
            dataDirectory: directory,
            staticDirectory: join(directory, "no-static-build"),
            publicApiBaseUrl: "/api",
            maxBodyBytes: 1024 * 1024,
            maxImageBytes: 1024 * 1024,
            taskConcurrency: 1,
            viapi: { regionId: "cn-shanghai", accessKeyId: "", accessKeySecret: "" },
        },
        mediaStore,
        providerGateway: gateway,
        taskService,
    };
    const application = createServerApplication(runtime);
    t.after(async () => {
        await new Promise((resolve) => {
            application.server.close(resolve);
            application.server.closeAllConnections?.();
        });
        taskStore.close();
        await rm(directory, { recursive: true, force: true });
    });
    application.server.listen(0, "127.0.0.1");
    await once(application.server, "listening");
    const address = application.server.address();
    assert.equal(typeof address, "object");
    const origin = `http://127.0.0.1:${address.port}`;

    const health = await fetch(`${origin}/api/health`).then((response) => response.json());
    assert.equal(health.ok, true);
    assert.equal(health.runtime, "server");
    const configScript = await fetch(`${origin}/config.js`).then((response) => response.text());
    assert.match(configScript, /EXECUTION_MODE/);
    assert.match(configScript, /SERVER_API_BASE_URL/);

    const createdResponse = await fetch(`${origin}/api/tasks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskId: "free-generation", prompt: "test product image", references: [] }),
    });
    assert.equal(createdResponse.status, 202);
    const created = await createdResponse.json();
    assert.equal(created.task.workspaceId, "team");
    assert.ok(["queued", "running", "succeeded"].includes(created.task.status));

    const completed = await waitFor(async () => {
        const response = await fetch(`${origin}/api/tasks/${created.task.id}`);
        const payload = await response.json();
        return payload.task.status === "succeeded" ? payload.task : null;
    });
    assert.equal(completed.result.images.length, 1);
    assert.match(completed.result.images[0].dataUrl, /^\/api\/media\//);

    const image = await fetch(`${origin}${completed.result.images[0].dataUrl}`);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get("content-type"), "image/png");
    assert.ok((await image.arrayBuffer()).byteLength > 0);

    const list = await fetch(`${origin}/api/tasks`).then((response) => response.json());
    assert.equal(list.items.length, 1);
    assert.equal(list.items[0].id, created.task.id);
});

test("server media contract rejects traversal IDs on every operating system", async (t) => {
    const directory = await mkdtemp(join(tmpdir(), "denim-media-"));
    t.after(async () => rm(directory, { recursive: true, force: true }));
    const mediaStore = new LocalMediaStore(directory, 1024 * 1024);
    await mediaStore.initialize();
    await assert.rejects(() => mediaStore.open("..\\secret.png"), /图片标识无效/);
    await assert.rejects(() => mediaStore.open("../secret.png"), /图片标识无效/);
});

async function waitFor(read, timeoutMs = 5000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const value = await read();
        if (value) return value;
        await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error("任务没有在测试超时前完成");
}
