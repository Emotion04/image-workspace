import type { CSSProperties } from "react";
import { Dropdown, Tooltip, type MenuProps } from "antd";
import { Check, Moon, Palette, Sun } from "lucide-react";
import { useTranslation } from "react-i18next";

import { appThemeOptions, getAppTheme, type AppThemeName } from "@/lib/app-theme-registry";
import { cn } from "@/lib/utils";
import { useThemeStore } from "@/stores/use-theme-store";

type ThemeSelectorProps = {
    className?: string;
    style?: CSSProperties;
};

function ThemeIcon({ theme }: { theme: AppThemeName }) {
    return theme === "dark" ? <Moon className="size-4" /> : <Sun className="size-4" />;
}

export function ThemeSelector({ className, style }: ThemeSelectorProps) {
    const { t } = useTranslation();
    const theme = useThemeStore((state) => state.theme);
    const setTheme = useThemeStore((state) => state.setTheme);
    const currentTheme = getAppTheme(theme);
    const label = t("theme.select", { theme: t(currentTheme.labelKey) });
    const menu: MenuProps = {
        items: appThemeOptions.map((option) => ({
            key: option.id,
            icon: <ThemeIcon theme={option.id} />,
            label: (
                <span className="flex min-w-28 items-center justify-between gap-4">
                    {t(option.labelKey)}
                    {option.id === theme ? <Check className="size-3.5" aria-hidden="true" /> : null}
                </span>
            ),
        })),
        onClick: ({ key }) => setTheme(key as AppThemeName),
    };

    return (
        <Tooltip title={label} mouseEnterDelay={0.2}>
            <Dropdown menu={menu} trigger={["click"]} placement="bottomRight">
                <button type="button" className={cn(className)} style={style} aria-label={label}>
                    <Palette className="size-4" />
                </button>
            </Dropdown>
        </Tooltip>
    );
}
