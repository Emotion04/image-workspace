export type WorkflowDefinition = {
    id: string;
    name: string;
    short: string;
    description: string;
    color: string;
    prompt: string;
    outputs: string[];
    /** A workflow is an executable recipe, not only a prompt string. */
    kind: "workflow";
    inputPolicy: "reference-image" | "reference-images" | "optional";
    stages: string[];
    promptIds?: string[];
};

/** @deprecated Use WorkflowDefinition and COMMON_WORKFLOWS in new code. */
export type ExpertPreset = WorkflowDefinition;

export const COMMON_WORKFLOWS: WorkflowDefinition[] = [
    {
        id: "white-background",
        name: "白底主图",
        short: "电商主图",
        description: "干净白底，保留版型、洗水、走线和五金细节。",
        color: "#d9e7f5",
        prompt: "把参考牛仔裤制作成电商白底主图，正面三分之四角度，柔和棚拍光线，完整呈现版型、洗水、走线、五金与皮牌，不添加文字，不改变商品结构。",
        outputs: ["1:1", "4:5"],
        kind: "workflow",
        inputPolicy: "reference-images",
        stages: ["理解商品事实", "生成白底主图", "检查版型与细节"],
        promptIds: ["denim-white-main"],
    },
    {
        id: "flat-lay",
        name: "平铺展示",
        short: "平铺图",
        description: "适合淘宝详情首屏的俯拍平铺构图。",
        color: "#e8dfcf",
        prompt: "将参考牛仔裤平铺在温和中性背景上，俯拍构图，边缘完整，布料纹理和洗水真实，保留所有原有细节，不加入品牌文字和多余配饰。",
        outputs: ["1:1", "3:4"],
        kind: "workflow",
        inputPolicy: "reference-images",
        stages: ["识别商品边界", "生成平铺构图", "检查比例与褶皱"],
        promptIds: ["denim-flat-lay"],
    },
    {
        id: "detail",
        name: "细节微距",
        short: "细节图",
        description: "放大面料、走线、钮扣、皮牌等可购买细节。",
        color: "#e3d7e9",
        prompt: "生成牛仔商品细节微距图，优先展示真实面料纹理、走线、钮扣、拉链和皮牌；文字和标识必须来自参考图并保持可读，不要凭空重绘。",
        outputs: ["1:1", "4:5"],
        kind: "workflow",
        inputPolicy: "reference-images",
        stages: ["定位工艺细节", "生成微距画面", "检查文字与 Logo"],
        promptIds: ["denim-fabric-detail", "denim-leather-patch"],
    },
    {
        id: "model",
        name: "模特上身",
        short: "上身图",
        description: "保留商品特征的生活方式上身图。",
        color: "#d6e5dc",
        prompt: "让模特自然穿着参考牛仔裤，保持原有版型、颜色、洗水和细节准确，真实服装摄影，克制背景和姿态，适合电商详情页，不添加文字或变形服装。",
        outputs: ["3:4", "4:5", "9:16"],
        kind: "workflow",
        inputPolicy: "reference-images",
        stages: ["理解版型", "生成上身场景", "检查服装一致性"],
        promptIds: ["denim-model-street", "denim-ugc"],
    },
    {
        id: "detail-page",
        name: "详情页拼版",
        short: "详情页",
        description: "把已生成素材整理成可继续编辑的详情页草稿。",
        color: "#f1dec7",
        prompt: "基于参考商品和同批次生成结果，规划一张电商详情页拼版草稿：主图、卖点、面料细节、版型说明和尺码区域留出清晰版位，文字先使用占位符，避免生成不可读的长段文字。",
        outputs: ["3:4", "9:16"],
        kind: "workflow",
        inputPolicy: "reference-images",
        stages: ["汇总素材", "规划详情页结构", "保留可编辑文案区"],
        promptIds: ["denim-detail-layout"],
    },
    {
        id: "cutout",
        name: "抠图与修图",
        short: "后期处理",
        description: "去背景、修正瑕疵，适合作为二次处理步骤。",
        color: "#d8e4e7",
        prompt: "对参考商品进行电商后期处理：干净去除背景和杂物，修正轻微灰尘与折痕，但不得改变牛仔裤真实颜色、版型、洗水、五金和皮牌内容。",
        outputs: ["1:1", "4:5"],
        kind: "workflow",
        inputPolicy: "reference-images",
        stages: ["识别背景与瑕疵", "执行后期处理", "检查商品事实"],
        promptIds: ["denim-cutout"],
    },
];

/** @deprecated Kept as a migration alias for stored canvas and batch data. */
export const EXPERT_PRESETS = COMMON_WORKFLOWS;
