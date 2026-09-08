import { useTranslation } from "react-i18next";

import { channelConfigurationStatus, type ModelChannel } from "@/stores/use-config-store";

export function ChannelStatus({ channel, compact = false }: { channel: ModelChannel; compact?: boolean }) {
    const { t } = useTranslation();
    const state = channelConfigurationStatus(channel);
    const label = t(`config.channels.status.${state}`);
    return (
        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground" title={label}>
            <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${state === "configured" ? "bg-emerald-600 dark:bg-emerald-400" : "bg-stone-400 dark:bg-stone-500"}`} />
            <span className={compact ? "sr-only" : ""}>{label}</span>
        </span>
    );
}
