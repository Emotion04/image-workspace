import { create } from "zustand";
import { persist } from "zustand/middleware";

import { defaultAppTheme, isAppThemeName, type AppThemeName } from "@/lib/app-theme-registry";

export type ThemeName = AppThemeName;

type ThemeStore = {
    theme: ThemeName;
    setTheme: (theme: ThemeName) => void;
};

export const useThemeStore = create<ThemeStore>()(
    persist(
        (set) => ({
            theme: defaultAppTheme,
            setTheme: (theme) => set({ theme }),
        }),
        {
            name: "infinite-canvas:theme_store",
            merge: (persistedState, currentState) => {
                const persistedTheme = (persistedState as Partial<ThemeStore> | undefined)?.theme;
                return { ...currentState, theme: isAppThemeName(persistedTheme) ? persistedTheme : defaultAppTheme };
            },
        },
    ),
);
