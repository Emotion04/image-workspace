import type { ThemeConfig } from "antd";
import { theme as antdTheme } from "antd";

import { appThemes, getAppTheme, type AppThemeName } from "@/lib/app-theme-registry";

export const brandColors = Object.fromEntries(Object.entries(appThemes).map(([name, definition]) => [name, definition.colors])) as Record<AppThemeName, (typeof appThemes)[AppThemeName]["colors"]>;

// Ant Design and CSS/Tailwind consume the same literal palette.
export const brandStylesheet = [
    `:root{${Object.entries(brandColors.light)
        .map(([name, value]) => `--brand-${name}:${value};`)
        .join("")}}`,
    ...Object.entries(brandColors).map(
        ([mode, colors]) =>
            `:root[data-theme="${mode}"]{${Object.entries(colors)
                .map(([name, value]) => `--brand-${name}:${value};`)
                .join("")}}`,
    ),
].join("");

const neutral = {
    light: {
        primary: brandColors.light.primary,
        primaryHover: brandColors.light.hover,
        primaryText: brandColors.light.foreground,
        baseBg: "#ffffff",
        containerBg: "#ffffff",
        elevatedBg: "#ffffff",
        border: "#e7e5e4",
        secondaryText: "#78716c",
        itemHoverBg: "rgba(23, 23, 23, 0.06)",
        itemSelectedBg: brandColors.light.subtle,
        itemSelectedHoverBg: brandColors.light.subtle,
        itemText: "#171717",
        tableSelectedBg: "rgba(17, 17, 17, 0.05)",
        tableSelectedHoverBg: "rgba(17, 17, 17, 0.08)",
    },
    dark: {
        primary: brandColors.dark.primary,
        primaryHover: brandColors.dark.hover,
        primaryText: brandColors.dark.foreground,
        baseBg: "#111416",
        containerBg: "#1a1f22",
        elevatedBg: "#1a1f22",
        border: "#334047",
        secondaryText: "#afbdc3",
        itemHoverBg: "rgba(243, 246, 247, 0.08)",
        itemSelectedBg: brandColors.dark.subtle,
        itemSelectedHoverBg: brandColors.dark.subtle,
        itemText: "#f3f6f7",
        tableSelectedBg: "rgba(255, 255, 255, 0.08)",
        tableSelectedHoverBg: "rgba(255, 255, 255, 0.12)",
    },
};

export function getAntThemeConfig(theme: AppThemeName): ThemeConfig {
    const definition = getAppTheme(theme);
    const dark = definition.colorScheme === "dark";
    const color = dark ? neutral.dark : neutral.light;

    return {
        algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        cssVar: { key: dark ? "infinite-canvas-dark" : "infinite-canvas-light" },
        token: {
            colorPrimary: color.primary,
            colorPrimaryHover: color.primaryHover,
            colorPrimaryActive: color.primary,
            colorInfo: color.primary,
            colorLink: color.primary,
            colorLinkHover: color.primaryHover,
            colorLinkActive: color.primary,
            colorTextLightSolid: color.primaryText,
            colorBgBase: color.baseBg,
            colorBgLayout: color.baseBg,
            colorBgContainer: color.containerBg,
            colorBgElevated: color.elevatedBg,
            colorText: color.itemText,
            colorTextSecondary: color.secondaryText,
            colorBorder: color.border,
            colorBorderSecondary: color.border,
            controlItemBgHover: color.itemHoverBg,
            controlItemBgActive: color.itemSelectedBg,
            controlItemBgActiveHover: color.itemSelectedHoverBg,
        },
        components: {
            Button: {
                primaryShadow: "none",
            },
            Dropdown: {
                colorBgElevated: color.elevatedBg,
                colorText: color.itemText,
                controlItemBgHover: color.itemHoverBg,
                controlItemBgActive: color.itemSelectedBg,
                controlItemBgActiveHover: color.itemSelectedHoverBg,
            },
            Menu: {
                popupBg: color.elevatedBg,
                itemActiveBg: color.itemSelectedBg,
                itemHoverBg: color.itemHoverBg,
                itemSelectedBg: color.itemSelectedBg,
                itemSelectedColor: color.itemText,
                darkPopupBg: neutral.dark.elevatedBg,
                darkItemHoverBg: neutral.dark.itemHoverBg,
                darkItemSelectedBg: neutral.dark.itemSelectedBg,
                darkItemSelectedColor: neutral.dark.itemText,
            },
            Select: {
                optionActiveBg: color.itemHoverBg,
                optionSelectedBg: color.itemSelectedBg,
                optionSelectedColor: color.itemText,
            },
            Table: {
                rowSelectedBg: color.tableSelectedBg,
                rowSelectedHoverBg: color.tableSelectedHoverBg,
            },
        },
    };
}
