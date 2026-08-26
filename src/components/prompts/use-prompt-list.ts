import { useEffect, useMemo, useState } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";

import { ALL_PROMPTS_OPTION, fetchPrompts, PROMPT_CATALOG_UPDATED_EVENT } from "@/services/api/prompts";
import { usePromptSourceStore } from "@/stores/use-prompt-source-store";

export const PROMPT_PAGE_SIZE = 20;

export function usePromptList({ keyword, tags, category, enabled = true }: { keyword: string; tags: string[]; category: string; enabled?: boolean }) {
    const [debouncedKeyword, setDebouncedKeyword] = useState(keyword);
    const queryClient = useQueryClient();
    const sourceRevision = usePromptSourceStore((state) => state.sources.map((source) => `${source.id}:${source.enabled ? "on" : "off"}:${source.url}`).join("|"));
    useEffect(() => {
        const timer = setTimeout(() => setDebouncedKeyword(keyword), 300);
        return () => clearTimeout(timer);
    }, [keyword]);
    useEffect(() => {
        const refresh = () => void queryClient.invalidateQueries({ queryKey: ["prompts"] });
        window.addEventListener(PROMPT_CATALOG_UPDATED_EVENT, refresh);
        return () => window.removeEventListener(PROMPT_CATALOG_UPDATED_EVENT, refresh);
    }, [queryClient]);
    const query = useInfiniteQuery({
        queryKey: ["prompts", sourceRevision, debouncedKeyword, tags, category],
        queryFn: ({ pageParam }) => fetchPrompts({ keyword: debouncedKeyword, tag: tags, category, page: pageParam, pageSize: PROMPT_PAGE_SIZE }),
        initialPageParam: 1,
        getNextPageParam: (lastPage, pages) => (pages.reduce((total, page) => total + page.items.length, 0) < lastPage.total ? pages.length + 1 : undefined),
        enabled,
    });
    const firstPage = query.data?.pages[0];
    return {
        query,
        items: useMemo(() => query.data?.pages.flatMap((page) => page.items) || [], [query.data?.pages]),
        tags: useMemo(() => [ALL_PROMPTS_OPTION, ...(firstPage?.tags || [])], [firstPage?.tags]),
        categories: useMemo(() => [ALL_PROMPTS_OPTION, ...(firstPage?.categories || [])], [firstPage?.categories]),
        total: firstPage?.total || 0,
    };
}
