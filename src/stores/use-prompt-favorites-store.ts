import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { getPromptKey, type Prompt } from "@/services/api/prompts";
import { localForageStorage } from "@/lib/localforage-storage";

export type PromptFavorite = Prompt & { favoriteKey: string; savedAt: string };

type PromptFavoritesStore = {
    favorites: PromptFavorite[];
    toggleFavorite: (prompt: Prompt) => void;
    removeFavorite: (key: string) => void;
    clearFavorites: () => void;
};

const PROMPT_FAVORITES_STORE_KEY = "denim-studio:prompt-favorites";

export const usePromptFavoritesStore = create<PromptFavoritesStore>()(
    persist(
        (set) => ({
            favorites: [],
            toggleFavorite: (prompt) =>
                set((state) => {
                    const favoriteKey = getPromptKey(prompt);
                    const exists = state.favorites.some((item) => item.favoriteKey === favoriteKey);
                    return {
                        favorites: exists ? state.favorites.filter((item) => item.favoriteKey !== favoriteKey) : [{ ...prompt, favoriteKey, savedAt: new Date().toISOString() }, ...state.favorites],
                    };
                }),
            removeFavorite: (key) => set((state) => ({ favorites: state.favorites.filter((item) => item.favoriteKey !== key) })),
            clearFavorites: () => set({ favorites: [] }),
        }),
        {
            name: PROMPT_FAVORITES_STORE_KEY,
            storage: createJSONStorage(() => localForageStorage),
            partialize: (state) => ({ favorites: state.favorites }) as Pick<PromptFavoritesStore, "favorites">,
        },
    ),
);
