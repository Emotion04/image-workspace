import { once } from "node:events";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { createServerApplication } from "./app.js";
import { loadServerConfig, loadServerEnvironment } from "./config.js";
import { LocalMediaStore } from "./media-store.js";
import { ServerProviderGateway } from "./provider-gateway.js";
import { PersistentTaskQueue } from "./task-queue.js";
import { SqliteTaskStore } from "./task-store.js";
import { ServerTaskService } from "./task-service.js";
import { createWorkflowTaskExecutor } from "./workflow-task-executor.js";

export async function startServer() {
    loadServerEnvironment();
    const config = loadServerConfig();
    const mediaStore = new LocalMediaStore(join(config.dataDirectory, "media"), config.maxImageBytes);
    await mediaStore.initialize();
    const taskStore = new SqliteTaskStore(join(config.dataDirectory, "denim-studio.sqlite"));
    const providerGateway = new ServerProviderGateway(config);
    const taskQueue = new PersistentTaskQueue(taskStore, createWorkflowTaskExecutor(mediaStore, providerGateway), config.taskConcurrency);
    const taskService = new ServerTaskService(taskStore, taskQueue, mediaStore, providerGateway);
    const application = createServerApplication({ config, mediaStore, providerGateway, taskService });

    taskQueue.start();
    application.server.listen(config.port, config.host);
    await once(application.server, "listening");
    const address = application.server.address();
    const endpoint = typeof address === "object" && address ? `http://${address.address}:${address.port}` : `http://${config.host}:${config.port}`;
    console.log(`Denim Studio server is listening at ${endpoint}`);

    const close = async () => {
        application.server.close();
        await once(application.server, "close").catch(() => undefined);
        taskStore.close();
    };
    process.once("SIGINT", () => void close().finally(() => process.exit(0)));
    process.once("SIGTERM", () => void close().finally(() => process.exit(0)));
    return { ...application, config, mediaStore, taskStore, providerGateway, taskQueue, taskService, close };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    void startServer().catch((error) => {
        console.error(error);
        process.exitCode = 1;
    });
}
