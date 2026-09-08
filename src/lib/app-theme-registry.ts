import type { CanvasColorTheme } from "@/lib/canvas-theme";

export const appThemes = {
    light: {
        labelKey: "theme.light",
        colorScheme: "light",
        canvasTheme: "light",
        colors: { primary: "#005fb8", hover: "#004f9a", foreground: "#ffffff", subtle: "#e5f1fb", subtleForeground: "#004578" },
    },
    dark: {
        labelKey: "theme.dark",
        colorScheme: "dark",
        canvasTheme: "dark",
        colors: { primary: "#3f9fc5", hover: "#68b6d4", foreground: "#08191f", subtle: "#19343f", subtleForeground: "#a6d9e9" },
    },
} as const satisfies Record<string, { labelKey: string; colorScheme: "light" | "dark"; canvasTheme: CanvasColorTheme; colors: Record<string, string> }>;

export type AppThemeName = keyof typeof appThemes;

export const defaultAppTheme: AppThemeName = "dark";

export function isAppThemeName(value: unknown): value is AppThemeName {
    return typeof value === "string" && value in appThemes;
}

export function getAppTheme(theme: AppThemeName) {
    return appThemes[theme];
}

export const appThemeOptions = Object.entries(appThemes).map(([id, definition]) => ({
    id: id as AppThemeName,
    ...definition,
}));
