import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { localForageStorage } from "@/lib/localforage-storage";
import { DEFAULT_PINNED_TASK_IDS, TASK_DEFINITIONS } from "@/domain/tasks/task-registry";

type TaskPreferencesStore = {
    pinnedTaskIds: string[];
    togglePinned: (taskId: string) => void;
    setPinnedTaskIds: (taskIds: string[]) => void;
    isPinned: (taskId: string) => boolean;
};

const STORE_KEY = "denim-studio:task-preferences";

function normalizePinned(ids: string[]) {
    const known = new Set(TASK_DEFINITIONS.map((task) => task.id));
    return ids.filter((id, index) => known.has(id) && ids.indexOf(id) === index).slice(0, 12);
}

export const useTaskPreferencesStore = create<TaskPreferencesStore>()(
    persist(
        (set, get) => ({
            pinnedTaskIds: normalizePinned(DEFAULT_PINNED_TASK_IDS),
            togglePinned: (taskId) =>
                set((state) => ({
                    pinnedTaskIds: state.pinnedTaskIds.includes(taskId) ? state.pinnedTaskIds.filter((id) => id !== taskId) : normalizePinned([...state.pinnedTaskIds, taskId]),
                })),
            setPinnedTaskIds: (taskIds) => set({ pinnedTaskIds: normalizePinned(taskIds) }),
            isPinned: (taskId) => get().pinnedTaskIds.includes(taskId),
        }),
        {
            name: STORE_KEY,
            storage: createJSONStorage(() => localForageStorage),
            partialize: (state) => ({ pinnedTaskIds: normalizePinned(state.pinnedTaskIds) }) as TaskPreferencesStore,
        },
    ),
);
