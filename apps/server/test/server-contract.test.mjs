import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readdir, rm } from "node:fs/promises";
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
            access: { mode: "unprotected" },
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

test("server queue ignores stale completion after cancel and immediate retry", async (t) => {
    const directory = await mkdtemp(join(tmpdir(), "denim-queue-race-"));
    const taskStore = new SqliteTaskStore(join(directory, "tasks.sqlite"));
    t.after(async () => {
        taskStore.close();
        await rm(directory, { recursive: true, force: true });
    });

    let calls = 0;
    let releaseFirst;
    const firstRun = new Promise((resolve) => {
        releaseFirst = resolve;
    });
    const queue = new PersistentTaskQueue(
        taskStore,
        async (_task, _signal) => {
            calls += 1;
            if (calls === 1) {
                await firstRun;
                return { images: [{ id: "old", dataUrl: PIXEL }], prompt: "old", adapterId: "fake", attempts: 1, durationMs: 1 };
            }
            return { images: [{ id: "new", dataUrl: PIXEL }], prompt: "new", adapterId: "fake", attempts: 1, durationMs: 1 };
        },
        2,
    );
    const task = taskStore.create({ id: "race-task", workspaceId: "team", taskId: "free-generation", submission: { taskId: "free-generation", references: [] }, createdAt: Date.now() });
    queue.enqueue(task.id);
    await waitFor(() => calls === 1);

    assert.equal(taskStore.get(task.id)?.status, "running");
    queue.cancel(task.id);
    const retried = queue.retry(task.id);
    assert.equal(retried?.status, "queued");
    await waitFor(() => calls === 2);
    releaseFirst();

    const completed = await waitFor(() => {
        const current = taskStore.get(task.id);
        return current?.status === "succeeded" ? current : null;
    });
    assert.equal(completed.result.images[0].id, "new");
    assert.equal(completed.error, undefined);
});

test("server queue persists structured provider diagnostics without raw payload", async (t) => {
    const directory = await mkdtemp(join(tmpdir(), "denim-queue-error-"));
    const taskStore = new SqliteTaskStore(join(directory, "tasks.sqlite"));
    t.after(async () => {
        taskStore.close();
        await rm(directory, { recursive: true, force: true });
    });

    const queue = new PersistentTaskQueue(
        taskStore,
        async () => {
            const error = Object.assign(new Error("供应商拒绝请求 Bearer secret-token sk-real-secret"), {
                provider: "DashScope",
                status: 429,
                code: "TooManyRequests",
                requestId: "req-test-123",
                endpoint: "https://dashscope.example/api/v1/generation?key=should-not-return",
                retryable: true,
                payload: { Authorization: "secret-must-not-persist" },
            });
            throw error;
        },
        1,
    );
    const task = taskStore.create({ id: "error-task", workspaceId: "team", taskId: "free-generation", submission: { taskId: "free-generation", references: [] }, createdAt: Date.now() });
    queue.enqueue(task.id);
    const failed = await waitFor(() => {
        const current = taskStore.get(task.id);
        return current?.status === "failed" ? current : null;
    });

    assert.equal(failed.error.provider, "DashScope");
    assert.equal(failed.error.status, 429);
    assert.equal(failed.error.requestId, "req-test-123");
    assert.equal(failed.error.retryable, true);
    assert.equal(failed.error.endpoint, "https://dashscope.example/api/v1/generation");
    assert.equal(JSON.stringify(failed), JSON.stringify(taskStore.get(task.id)));
    assert.doesNotMatch(JSON.stringify(failed), /secret-must-not-persist|should-not-return|secret-token|sk-real-secret/);
});

test("server task deletion removes owned media but keeps shared references", async (t) => {
    const directory = await mkdtemp(join(tmpdir(), "denim-delete-"));
    const mediaStore = new LocalMediaStore(join(directory, "media"), 1024 * 1024);
    await mediaStore.initialize();
    const taskStore = new SqliteTaskStore(join(directory, "tasks.sqlite"));
    const gateway = {
        resolve: () => ({
            providerId: "fake",
            adapter: {
                id: "fake",
                async run() {
                    return { images: [] };
                },
            },
        }),
        status: () => ({}),
    };
    const queue = new PersistentTaskQueue(taskStore, async () => ({ images: [] }), 1);
    const service = new ServerTaskService(taskStore, queue, mediaStore, gateway);
    const firstMedia = await mediaStore.saveDataUrl(PIXEL);
    const sharedMedia = await mediaStore.saveDataUrl(PIXEL);
    const now = Date.now();
    taskStore.create({
        id: "delete-one",
        workspaceId: "team",
        taskId: "free-generation",
        status: "succeeded",
        submission: { taskId: "free-generation", references: [{ id: "ref", name: "ref.png", type: "image/png", dataUrl: "", storageKey: firstMedia.id }] },
        result: { images: [{ id: "out", dataUrl: sharedMedia.url, storageKey: sharedMedia.id }], prompt: "", adapterId: "fake", attempts: 1, durationMs: 1 },
        createdAt: now,
    });
    taskStore.create({
        id: "keep-one",
        workspaceId: "team",
        taskId: "free-generation",
        status: "succeeded",
        submission: { taskId: "free-generation", references: [{ id: "ref", name: "ref.png", type: "image/png", dataUrl: "", storageKey: sharedMedia.id }] },
        result: { images: [], prompt: "", adapterId: "fake", attempts: 1, durationMs: 1 },
        createdAt: now + 1,
    });
    t.after(async () => {
        taskStore.close();
        await rm(directory, { recursive: true, force: true });
    });

    assert.ok(await mediaStore.open(firstMedia.id));
    assert.ok(await mediaStore.open(sharedMedia.id));
    assert.ok(await service.remove("delete-one"));
    await assert.rejects(() => mediaStore.open(firstMedia.id));
    assert.ok(await mediaStore.open(sharedMedia.id));
});

test("server result persistence rolls back partial media on failure", async (t) => {
    const directory = await mkdtemp(join(tmpdir(), "denim-persist-rollback-"));
    const mediaDirectory = join(directory, "media");
    const mediaStore = new LocalMediaStore(mediaDirectory, 1024 * 1024);
    await mediaStore.initialize();
    const taskStore = new SqliteTaskStore(join(directory, "tasks.sqlite"));
    const gateway = {
        resolve: () => ({
            providerId: "fake",
            adapter: {
                id: "fake",
                async run() {
                    return {
                        images: [
                            { id: "valid", dataUrl: PIXEL },
                            { id: "invalid", dataUrl: "not-a-model-image" },
                        ],
                    };
                },
            },
        }),
        status: () => ({}),
    };
    const queue = new PersistentTaskQueue(taskStore, createWorkflowTaskExecutor(mediaStore, gateway), 1);
    const task = taskStore.create({ id: "persist-rollback", workspaceId: "team", taskId: "free-generation", submission: { taskId: "free-generation", references: [], prompt: "test", count: 2 }, createdAt: Date.now() });
    t.after(async () => {
        taskStore.close();
        await rm(directory, { recursive: true, force: true });
    });
    queue.enqueue(task.id);
    const failed = await waitFor(() => {
        const current = taskStore.get(task.id);
        return current?.status === "failed" ? current : null;
    });
    assert.equal(failed.result, undefined);
    assert.deepEqual(await readdir(mediaDirectory), []);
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
