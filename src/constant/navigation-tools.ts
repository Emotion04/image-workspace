import { Boxes, FileText, History, Images, Maximize2, Settings2, Sparkles, Workflow } from "lucide-react";

export const navigationTools = [
    {
        slug: "workbench",
        icon: Sparkles,
    },
    {
        slug: "batch",
        icon: Boxes,
    },
    {
        slug: "canvas",
        icon: Maximize2,
    },
    {
        slug: "assets",
        icon: Images,
    },
    {
        slug: "history",
        icon: History,
    },
    {
        slug: "prompts",
        icon: FileText,
    },
    {
        slug: "tasks",
        icon: Workflow,
    },
    {
        slug: "config",
        icon: Settings2,
    },
] as const;

export type NavigationToolSlug = (typeof navigationTools)[number]["slug"];
