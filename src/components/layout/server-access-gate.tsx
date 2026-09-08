import { useEffect, useState } from "react";
import { Button, Input } from "antd";
import { ArrowRight, KeyRound, LoaderCircle, ShieldCheck } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useTranslation } from "react-i18next";

import { SERVER_API_BASE_URL, isServerExecutionRuntime } from "@/constant/runtime-config";
import { motionTokens } from "@/components/ui/motion/motion-tokens";

type GateState = "checking" | "locked" | "unlocked";

export function ServerAccessGate({ children }: { children: React.ReactNode }) {
    const { t } = useTranslation();
    const [state, setState] = useState<GateState>(() => (isServerExecutionRuntime() ? "checking" : "unlocked"));
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const [submitting, setSubmitting] = useState(false);

    useEffect(() => {
        if (!isServerExecutionRuntime()) return;
        let active = true;
        void fetch(`${SERVER_API_BASE_URL}/auth/status`, { credentials: "same-origin" })
            .then(async (response) => {
                const payload = (await response.json().catch(() => ({}))) as { authenticated?: boolean };
                if (active) setState(payload.authenticated ? "unlocked" : "locked");
            })
            .catch(() => {
                if (active) {
                    setError(t("serverAuth.connectionError"));
                    setState("locked");
                }
            });
        return () => {
            active = false;
        };
    }, [t]);

    async function unlock() {
        if (!password.trim() || submitting) return;
        setSubmitting(true);
        setError("");
        try {
            const response = await fetch(`${SERVER_API_BASE_URL}/auth/login`, {
                method: "POST",
                credentials: "same-origin",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ password }),
            });
            const payload = (await response.json().catch(() => ({}))) as { authenticated?: boolean; error?: { message?: string } };
            if (!response.ok || !payload.authenticated) {
                setError(payload.error?.message || t("serverAuth.invalid"));
                return;
            }
            setPassword("");
            setState("unlocked");
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : t("serverAuth.connectionError"));
        } finally {
            setSubmitting(false);
        }
    }

    if (state === "unlocked") return <>{children}</>;

    return (
        <div className="relative min-h-full overflow-hidden bg-[#111416]">
            <div className="server-lock-content pointer-events-none select-none blur-[12px] brightness-75" aria-hidden="true">
                {children}
            </div>
            <div className="absolute inset-0 z-50 flex min-h-screen items-center justify-center bg-slate-950/45 px-5 py-10 backdrop-blur-md">
                <AnimatePresence mode="wait">
                    {state === "checking" ? (
                        <motion.div key="checking" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex items-center gap-2 text-sm text-white/80">
                            <LoaderCircle className="size-4 animate-spin" />
                            {t("serverAuth.checking")}
                        </motion.div>
                    ) : (
                        <motion.form
                            key="locked"
                            initial={{ opacity: 0, y: 18, scale: 0.98 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            transition={{ duration: motionTokens.duration.emphasis, ease: motionTokens.ease.enter }}
                            onSubmit={(event) => {
                                event.preventDefault();
                                void unlock();
                            }}
                            className="w-full max-w-sm rounded-3xl border border-white/15 bg-slate-900/85 p-7 text-white shadow-2xl shadow-black/35"
                        >
                            <div className="mb-6 flex items-start justify-between">
                                <div>
                                    <div className="mb-3 grid size-11 place-items-center rounded-2xl bg-sky-400/15 text-sky-300">
                                        <KeyRound className="size-5" />
                                    </div>
                                    <h1 className="text-xl font-semibold tracking-tight">{t("serverAuth.title")}</h1>
                                    <p className="mt-2 text-sm leading-6 text-slate-300">{t("serverAuth.description")}</p>
                                </div>
                                <ShieldCheck className="mt-1 size-5 text-emerald-300/90" />
                            </div>
                            <label className="mb-2 block text-xs font-medium tracking-wide text-slate-300" htmlFor="server-access-password">
                                {t("serverAuth.passwordLabel")}
                            </label>
                            <Input.Password
                                id="server-access-password"
                                autoFocus
                                autoComplete="current-password"
                                size="large"
                                value={password}
                                onChange={(event) => setPassword(event.target.value)}
                                placeholder={t("serverAuth.placeholder")}
                                className="!border-white/15 !bg-white/10 !text-white placeholder:!text-slate-400"
                                onPressEnter={() => void unlock()}
                            />
                            <div className="mt-3 flex items-center justify-between gap-3 text-xs leading-5 text-slate-400">
                                <span>{t("serverAuth.remembered")}</span>
                                <span className="rounded-full border border-sky-300/15 bg-sky-300/10 px-2 py-0.5 text-sky-200/85">{t("serverAuth.hint")}</span>
                            </div>
                            {error ? <p className="mt-3 rounded-xl bg-rose-400/10 px-3 py-2 text-xs leading-5 text-rose-200">{error}</p> : null}
                            <Button htmlType="submit" type="primary" size="large" block loading={submitting} disabled={!password.trim()} className="mt-5 !h-11 !border-0 !bg-sky-500 !text-slate-950 hover:!bg-sky-400">
                                <span className="inline-flex items-center gap-2">
                                    {t("serverAuth.unlock")}
                                    <ArrowRight className="size-4" />
                                </span>
                            </Button>
                        </motion.form>
                    )}
                </AnimatePresence>
            </div>
        </div>
    );
}
