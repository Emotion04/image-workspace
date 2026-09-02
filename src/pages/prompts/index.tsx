import { Search, WandSparkles } from "lucide-react";
import { type ReactNode, type UIEvent, useEffect, useMemo, useState } from "react";
import { App, Button, Empty, Input, Spin, Tag } from "antd";
import { Star } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { PromptCard } from "@/components/prompts/prompt-card";
import { usePromptList } from "@/components/prompts/use-prompt-list";
import { PromptDetailDialog } from "./components/prompt-detail-dialog";
import { useCopyText } from "@/hooks/use-copy-text";
import { cn } from "@/lib/utils";
import { ALL_PROMPTS_OPTION, FASHION_PROMPT_CATEGORY, GENERAL_PROMPT_CATEGORY, getPromptKey, type Prompt } from "@/services/api/prompts";
import { usePromptFavoritesStore } from "@/stores/use-prompt-favorites-store";
import { workbenchPath } from "@/domain/tasks/launch-intent";

export default function PromptsPage() {
    const { message } = App.useApp();
    const { t } = useTranslation();
    const navigate = useNavigate();
    const [titleKeyword, setTitleKeyword] = useState("");
    const [selectedTags, setSelectedTags] = useState<string[]>([]);
    const [selectedCategory, setSelectedCategory] = useState(ALL_PROMPTS_OPTION);
    const [selectedPrompt, setSelectedPrompt] = useState<Prompt | null>(null);
    const [showFavorites, setShowFavorites] = useState(false);
    const copyText = useCopyText();
    const favoriteItems = usePromptFavoritesStore((state) => state.favorites);
    const { query, items: promptItems, tags: promptTags, categories: promptCategoryOptions, total: totalPrompts } = usePromptList({ keyword: titleKeyword, tags: selectedTags, category: selectedCategory });

    useEffect(() => {
        if (query.isError) message.error(query.error instanceof Error ? query.error.message : t("prompts.loadFailed"));
    }, [message, query.error, query.isError, t]);

    const toggleTag = (tag: string) => {
        if (tag === ALL_PROMPTS_OPTION) return setSelectedTags([]);
        setSelectedTags((items) => (items.includes(tag) ? items.filter((item) => item !== tag) : [...items, tag]));
    };

    const usePrompt = (item: Prompt) => navigate(workbenchPath({ promptKey: getPromptKey(item) }));
    const visibleItems = useMemo(() => {
        if (!showFavorites) return promptItems;
        const keyword = titleKeyword.trim().toLowerCase();
        return favoriteItems.filter((item) => {
            if (selectedCategory !== ALL_PROMPTS_OPTION && item.category !== selectedCategory) return false;
            if (selectedTags.length && !selectedTags.some((tag) => item.tags.includes(tag))) return false;
            return !keyword || [item.title, item.prompt, item.description, item.category, ...item.tags].join(" ").toLowerCase().includes(keyword);
        });
    }, [favoriteItems, promptItems, selectedCategory, selectedTags, showFavorites, titleKeyword]);

    const handleListScroll = (event: UIEvent<HTMLDivElement>) => {
        const target = event.currentTarget;
        if (query.hasNextPage && !query.isFetchingNextPage && target.scrollTop + target.clientHeight >= target.scrollHeight - 160) void query.fetchNextPage();
    };

    return (
        <div className="flex h-full flex-col overflow-hidden bg-background text-stone-800 dark:text-stone-100">
            <main
                className="min-h-0 flex-1 overflow-y-auto bg-background bg-[radial-gradient(#e5e7eb_1px,transparent_1px)] px-4 py-6 [background-size:16px_16px] sm:px-6 lg:py-8 dark:bg-[radial-gradient(rgba(245,245,244,.16)_1px,transparent_1px)]"
                onScroll={handleListScroll}
            >
                <div className="mx-auto max-w-7xl">
                    <div className="text-center">
                        <h1 className="text-2xl font-semibold text-stone-950 dark:text-stone-100">{t("prompts.title")}</h1>
                        <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">{t("prompts.total", { count: totalPrompts })}</p>
                    </div>
                    <div className="mt-5 grid items-start gap-5 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-6">
                        <aside className="thin-scrollbar max-h-72 overflow-y-auto border-b border-stone-200 pb-5 lg:sticky lg:top-0 lg:max-h-[calc(100dvh-6rem)] lg:border-b-0 lg:border-r lg:pb-8 lg:pr-5 dark:border-stone-800">
                            <PromptFilter label={t("prompts.category")} options={promptCategoryOptions} selected={selectedCategory} onChange={setSelectedCategory} />
                            <div className="mt-6">
                                <div className="mb-2 text-xs font-semibold uppercase tracking-widest text-stone-400 dark:text-stone-500">{t("prompts.tags")}</div>
                                <div className="flex flex-wrap gap-1.5">
                                    {promptTags.map((tag) => {
                                        const active = tag === ALL_PROMPTS_OPTION ? selectedTags.length === 0 : selectedTags.includes(tag);
                                        return (
                                            <Tag.CheckableTag key={tag} checked={active} className={cn("prompt-filter-tag", active && "is-active")} onChange={() => toggleTag(tag)}>
                                                {tag === ALL_PROMPTS_OPTION ? t("common.all") : tag}
                                            </Tag.CheckableTag>
                                        );
                                    })}
                                </div>
                            </div>
                        </aside>
                        <section className="min-w-0">
                            <div className="flex gap-2">
                                <Input className="min-w-0 flex-1" size="large" prefix={<Search className="size-4 text-stone-400" />} value={titleKeyword} placeholder={t("prompts.search")} onChange={(event) => setTitleKeyword(event.target.value)} />
                                <Button size="large" icon={<Star className="size-4" fill={showFavorites ? "currentColor" : "none"} />} onClick={() => setShowFavorites((value) => !value)}>
                                    {t("prompts.favorites")} ({favoriteItems.length})
                                </Button>
                            </div>
                            {query.isLoading && !showFavorites ? (
                                <div className="flex h-60 items-center justify-center">
                                    <Spin />
                                </div>
                            ) : null}
                            {!query.isLoading || showFavorites ? (
                                <div className="mt-5">
                                    <CategorizedPromptGrid
                                        items={visibleItems}
                                        selectedCategory={selectedCategory}
                                        onOpen={setSelectedPrompt}
                                        renderActions={(item) => (
                                            <Button type="text" size="small" icon={<WandSparkles className="size-3.5" />} onClick={() => usePrompt(item)}>
                                                {t("prompts.useInWorkbench")}
                                            </Button>
                                        )}
                                        onCopy={(item) => copyText(item.prompt, t("common.promptCopied"))}
                                        emptyText={t("prompts.empty")}
                                    />
                                </div>
                            ) : null}
                            <div className="mt-6 text-center text-xs text-stone-500 dark:text-stone-400">
                                {showFavorites ? (visibleItems.length ? t("prompts.end") : null) : query.isFetchingNextPage ? t("prompts.loading") : query.hasNextPage ? t("prompts.loadMore") : promptItems.length > 0 ? t("prompts.end") : null}
                            </div>
                        </section>
                    </div>
                </div>
            </main>

            <PromptDetailDialog prompt={selectedPrompt} onClose={() => setSelectedPrompt(null)} onCopy={(prompt) => copyText(prompt, t("common.promptCopied"))} onUse={(item) => usePrompt(item)} />
        </div>
    );
}

function CategorizedPromptGrid({
    items,
    selectedCategory,
    onOpen,
    onCopy,
    renderActions,
    emptyText,
}: {
    items: Prompt[];
    selectedCategory: string;
    onOpen: (item: Prompt) => void;
    onCopy: (item: Prompt) => void;
    renderActions: (item: Prompt) => ReactNode;
    emptyText: string;
}) {
    if (!items.length) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} className="py-16" />;
    const categories =
        selectedCategory === ALL_PROMPTS_OPTION
            ? [FASHION_PROMPT_CATEGORY, GENERAL_PROMPT_CATEGORY, ...Array.from(new Set(items.map((item) => item.category))).filter((category) => category !== FASHION_PROMPT_CATEGORY && category !== GENERAL_PROMPT_CATEGORY)]
            : [selectedCategory];
    return (
        <div className="space-y-8">
            {categories.map((category) => {
                const categoryItems = items.filter((item) => item.category === category);
                if (!categoryItems.length) return null;
                return (
                    <section key={category} aria-labelledby={`prompt-category-${category}`}>
                        <PromptCategoryDivider category={category} count={categoryItems.length} />
                        <PromptGrid items={categoryItems} onOpen={onOpen} onCopy={onCopy} renderActions={renderActions} emptyText={emptyText} />
                    </section>
                );
            })}
        </div>
    );
}

function PromptCategoryDivider({ category, count }: { category: string; count: number }) {
    const fashion = category === FASHION_PROMPT_CATEGORY;
    return (
        <div className="mb-4 flex items-center gap-3">
            <div className={`h-px min-w-6 flex-1 ${fashion ? "bg-[#b97640]/35" : "bg-stone-400/25"}`} />
            <div className="flex shrink-0 items-baseline gap-2 px-1">
                <h2 id={`prompt-category-${category}`} className={`font-[Georgia] text-lg font-semibold ${fashion ? "text-[#9f6233] dark:text-[#dcaa7c]" : "text-stone-700 dark:text-stone-300"}`}>
                    {category}
                </h2>
                <span className="text-[11px] tabular-nums text-stone-400">{count} 条</span>
            </div>
            <div className={`h-px min-w-6 flex-[3] ${fashion ? "bg-[#b97640]/35" : "bg-stone-400/25"}`} />
        </div>
    );
}

function PromptFilter({ label, options, selected, onChange }: { label: string; options: string[]; selected: string; onChange: (value: string) => void }) {
    const { t } = useTranslation();
    return (
        <div>
            <div className="mb-2 text-xs font-semibold uppercase tracking-widest text-stone-400 dark:text-stone-500">{label}</div>
            <div className="flex flex-wrap gap-1.5">
                {options.map((option) => (
                    <Tag.CheckableTag key={option} checked={selected === option} className={cn("prompt-filter-tag", selected === option && "is-active")} onChange={() => onChange(option)}>
                        {option === ALL_PROMPTS_OPTION ? t("common.all") : option}
                    </Tag.CheckableTag>
                ))}
            </div>
        </div>
    );
}

function PromptGrid({ items, onOpen, onCopy, renderActions, emptyText }: { items: Prompt[]; onOpen: (item: Prompt) => void; onCopy: (item: Prompt) => void; renderActions: (item: Prompt) => ReactNode; emptyText: string }) {
    return (
        <div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {items.map((item) => (
                    <PromptCard key={`${item.sourceId}:${item.id}`} item={item} onOpen={() => onOpen(item)} onCopy={() => onCopy(item)} extraAction={renderActions(item)} />
                ))}
            </div>
            {items.length === 0 ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} className="py-16" /> : null}
        </div>
    );
}
