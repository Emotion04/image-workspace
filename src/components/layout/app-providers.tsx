import type { ReactNode } from "react";
import { useEffect } from "react";
import { ProConfigProvider } from "@ant-design/pro-components";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App, ConfigProvider } from "antd";
import enUS from "antd/es/locale/en_US";
import zhCN from "antd/es/locale/zh_CN";
import dayjs from "dayjs";
import "dayjs/locale/zh-cn";
import { useTranslation } from "react-i18next";

import { ClientRootInit } from "@/components/layout/client-root-init";
import type { AppLocale } from "@/i18n";
import { brandStylesheet, getAntThemeConfig } from "@/lib/app-theme";
import { getAppTheme } from "@/lib/app-theme-registry";
import { useThemeStore } from "@/stores/use-theme-store";
import { loadNativeCredentialStatus, loadStoredSecrets, migrateNativeChannelCredentials } from "@/lib/native-secure-storage";
import { useConfigStore } from "@/stores/use-config-store";
import { MotionConfig } from "motion/react";
import { motionTokens } from "@/components/ui/motion/motion-tokens";
import { ServerAccessGate } from "@/components/layout/server-access-gate";

const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            staleTime: 30_000,
            retry: false,
            refetchOnWindowFocus: false,
        },
    },
});

export function AppProviders({ children }: { children: ReactNode }) {
    const { i18n, t } = useTranslation();
    const theme = useThemeStore((state) => state.theme);
    const themeDefinition = getAppTheme(theme);
    const dark = themeDefinition.colorScheme === "dark";
    const locale = i18n.resolvedLanguage as AppLocale;

    useEffect(() => {
        document.documentElement.classList.toggle("dark", dark);
        document.documentElement.dataset.theme = theme;
        document.documentElement.style.colorScheme = themeDefinition.colorScheme;
    }, [dark, theme, themeDefinition.colorScheme]);

    useEffect(() => {
        document.documentElement.lang = locale;
        document.title = t("meta.title");
        document.querySelector('meta[name="description"]')?.setAttribute("content", t("meta.description"));
        dayjs.locale(locale === "zh-CN" ? "zh-cn" : "en");
    }, [locale, t]);

    useEffect(() => {
        const nativeChannelIds = useConfigStore
            .getState()
            .config.channels.filter((channel) => channel.apiFormat === "dashscope")
            .map((channel) => channel.id);
        void migrateNativeChannelCredentials(nativeChannelIds).then(async () => {
            const [secrets, credentialStatus] = await Promise.all([loadStoredSecrets(), loadNativeCredentialStatus()]);
            const current = useConfigStore.getState().config;
            const channels = current.channels.map((channel) => ({
                ...channel,
                // DashScope keys are intentionally absent from legacy credentials.
                apiKey: secrets?.channelKeys?.[channel.id] || channel.apiKey,
                credentialConfigured: credentialStatus[channel.id] || channel.credentialConfigured,
            }));
            useConfigStore.setState({
                config: {
                    ...current,
                    apiKey: secrets?.apiKey || current.apiKey,
                    channels,
                    viapi: { ...current.viapi, credentialConfigured: Boolean(credentialStatus.viapi) || current.viapi.credentialConfigured },
                },
            });
        });
    }, []);

    return (
        <MotionConfig reducedMotion="user" transition={{ duration: motionTokens.duration.standard, ease: motionTokens.ease.standard }}>
            <style>{brandStylesheet}</style>
            <ConfigProvider locale={locale === "zh-CN" ? zhCN : enUS} theme={getAntThemeConfig(theme)}>
                <ProConfigProvider dark={dark}>
                    <App>
                        <QueryClientProvider client={queryClient}>
                            <ClientRootInit>
                                <ServerAccessGate>{children}</ServerAccessGate>
                            </ClientRootInit>
                        </QueryClientProvider>
                    </App>
                </ProConfigProvider>
            </ConfigProvider>
        </MotionConfig>
    );
}
