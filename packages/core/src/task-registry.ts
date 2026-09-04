import { COMMON_WORKFLOWS, type WorkflowDefinition } from "./workflow-definition.js";

export type TaskFamily = "common" | "alibaba" | "generation";

export type TaskImplementation = {
    provider: string;
    adapterId: string;
    label: string;
    status?: "available" | "needs-credentials" | "planned";
};

export type TaskDefinition = {
    id: string;
    title: string;
    short: string;
    description: string;
    family: TaskFamily;
    color: string;
    inputPolicy: WorkflowDefinition["inputPolicy"];
    workflowId?: string;
    actionId?: string;
    supportsBatch: boolean;
    supportsCanvas: boolean;
    implementations: TaskImplementation[];
};

const commonTask = (workflow: WorkflowDefinition): TaskDefinition => ({
    id: workflow.id,
    title: workflow.name,
    short: workflow.short,
    description: workflow.description,
    family: "common",
    color: workflow.color,
    inputPolicy: workflow.inputPolicy,
    workflowId: workflow.id,
    supportsBatch: true,
    supportsCanvas: true,
    implementations: [{ provider: "model", adapterId: "image-api", label: "当前图像模型", status: "available" }],
});

const ALIBABA_TASKS: TaskDefinition[] = [
    {
        id: "segment-cloth",
        title: "服饰分割",
        short: "牛仔裤抠图",
        description: "针对服饰和裤装优化的主体分割，输出透明图或白底图。",
        family: "alibaba",
        color: "#dbe9f3",
        inputPolicy: "reference-image",
        actionId: "segment-cloth",
        supportsBatch: true,
        supportsCanvas: true,
        implementations: [{ provider: "阿里", adapterId: "viapi:segment-cloth", label: "阿里服饰分割", status: "needs-credentials" }],
    },
    {
        id: "segment-commodity",
        title: "商品分割",
        short: "通用抠图",
        description: "适用于服装之外的商品和复杂背景，保留商品边界。",
        family: "alibaba",
        color: "#e5e4d3",
        inputPolicy: "reference-image",
        actionId: "segment-commodity",
        supportsBatch: true,
        supportsCanvas: true,
        implementations: [{ provider: "阿里", adapterId: "viapi:segment-commodity", label: "阿里商品分割", status: "needs-credentials" }],
    },
    {
        id: "segment-body",
        title: "人体分割",
        short: "模特抠图",
        description: "分离真人模特主体，为上身图和后期合成准备透明素材。",
        family: "alibaba",
        color: "#e4dce9",
        inputPolicy: "reference-image",
        actionId: "segment-body",
        supportsBatch: true,
        supportsCanvas: true,
        implementations: [{ provider: "阿里", adapterId: "viapi:segment-body", label: "阿里人体分割", status: "needs-credentials" }],
    },
    {
        id: "image-resize",
        title: "智能裁剪",
        short: "改尺寸",
        description: "按目标比例和尺寸自动保留主体构图。",
        family: "alibaba",
        color: "#e1e9df",
        inputPolicy: "reference-image",
        actionId: "image-resize",
        supportsBatch: true,
        supportsCanvas: true,
        implementations: [{ provider: "阿里", adapterId: "viapi:image-resize", label: "阿里智能裁剪", status: "needs-credentials" }],
    },
    {
        id: "super-resolution",
        title: "超分辨率",
        short: "清晰放大",
        description: "提升低分辨率商品图的清晰度，适合详情页放大展示。",
        family: "alibaba",
        color: "#e8e0d5",
        inputPolicy: "reference-image",
        actionId: "super-resolution",
        supportsBatch: true,
        supportsCanvas: true,
        implementations: [{ provider: "阿里", adapterId: "viapi:super-resolution", label: "阿里图像超分", status: "needs-credentials" }],
    },
    {
        id: "remove-watermark",
        title: "去除水印",
        short: "擦除标志",
        description: "移除常见平台水印或标志，仅处理拥有合法使用权的图片。",
        family: "alibaba",
        color: "#e5e0eb",
        inputPolicy: "reference-image",
        actionId: "remove-watermark",
        supportsBatch: true,
        supportsCanvas: true,
        implementations: [{ provider: "阿里", adapterId: "viapi:remove-watermark", label: "阿里标志擦除", status: "needs-credentials" }],
    },
];

export const TASK_FAMILY_LABELS: Record<TaskFamily, string> = {
    common: "常用功能",
    alibaba: "阿里",
    generation: "自由生图",
};

export const COMMON_TASKS = COMMON_WORKFLOWS.map(commonTask);

export const GENERATION_TASKS: TaskDefinition[] = [
    {
        id: "free-generation",
        title: "自由生图",
        short: "自由创作",
        description: "使用当前配置的图像模型，根据提示词和参考图生成或编辑图片。",
        family: "generation",
        color: "#f0dfcc",
        inputPolicy: "optional",
        supportsBatch: true,
        supportsCanvas: true,
        implementations: [{ provider: "当前渠道", adapterId: "image-api", label: "当前图像模型", status: "available" }],
    },
];

export const TASK_DEFINITIONS: TaskDefinition[] = [...COMMON_TASKS, ...ALIBABA_TASKS, ...GENERATION_TASKS];

export const DEFAULT_PINNED_TASK_IDS = ["white-background", "segment-cloth", "super-resolution", "model", "free-generation"];

export function getTaskDefinition(id: string | undefined) {
    return TASK_DEFINITIONS.find((task) => task.id === id);
}

export function getTasksByFamily(family: TaskFamily) {
    return TASK_DEFINITIONS.filter((task) => task.family === family);
}

export function workflowForTask(task: TaskDefinition) {
    return task.workflowId ? COMMON_WORKFLOWS.find((workflow) => workflow.id === task.workflowId) : undefined;
}

/** Returns the single execution recipe for every task family. */
export function executionWorkflowForTask(task: TaskDefinition | undefined): WorkflowDefinition {
    const workflow = task ? workflowForTask(task) : undefined;
    if (workflow) return workflow;
    return {
        id: task?.id || "free-generation",
        name: task?.title || "自由生图",
        short: task?.short || "自由生图",
        description: task?.description || "",
        color: task?.color || "#e5e7eb",
        prompt: "",
        outputs: [],
        kind: "workflow",
        inputPolicy: task?.inputPolicy || "optional",
        stages: [task?.title || "执行任务"],
    };
}
