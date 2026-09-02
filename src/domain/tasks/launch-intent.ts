export type LaunchIntent = {
    taskId?: string;
    promptKey?: string;
    assetId?: string;
    historyId?: string;
    run?: boolean;
};

/** One URL contract for every launcher: home cards, prompts, assets, canvas and tasks. */
export function workbenchPath(intent: LaunchIntent = {}) {
    const params = new URLSearchParams();
    if (intent.taskId) params.set("taskId", intent.taskId);
    if (intent.promptKey) params.set("promptKey", intent.promptKey);
    if (intent.assetId) params.set("assetId", intent.assetId);
    if (intent.historyId) params.set("historyId", intent.historyId);
    if (intent.run) params.set("run", "1");
    const query = params.toString();
    return query ? `/workbench?${query}` : "/workbench";
}

export function readLaunchIntent(search: string): LaunchIntent {
    const params = new URLSearchParams(search);
    return {
        taskId: params.get("taskId") || undefined,
        promptKey: params.get("promptKey") || undefined,
        assetId: params.get("assetId") || undefined,
        historyId: params.get("historyId") || undefined,
        run: params.get("run") === "1",
    };
}
