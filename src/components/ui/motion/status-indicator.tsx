import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { AlertCircle, CheckCircle2, CircleDot, Info, LoaderCircle, TriangleAlert, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { motionTokens } from "./motion-tokens";

export type StatusIndicatorState = "idle" | "loading" | "success" | "error" | "warning" | "info";

const statusConfig: Record<Exclude<StatusIndicatorState, "idle">, { icon: LucideIcon; className: string }> = {
    loading: { icon: LoaderCircle, className: "text-sky-600 dark:text-sky-400" },
    success: { icon: CheckCircle2, className: "text-emerald-600 dark:text-emerald-400" },
    error: { icon: AlertCircle, className: "text-red-600 dark:text-red-400" },
    warning: { icon: TriangleAlert, className: "text-amber-600 dark:text-amber-400" },
    info: { icon: Info, className: "text-blue-600 dark:text-blue-400" },
};

const sizeClasses = {
    sm: "size-4",
    md: "size-5",
    lg: "size-6",
} as const;

export function StatusIndicator({ state, label, size = "sm", className }: { state: StatusIndicatorState; label?: string; size?: keyof typeof sizeClasses; className?: string }) {
    const prefersReducedMotion = useReducedMotion();
    const config = state === "idle" ? undefined : statusConfig[state];
    const animation = state === "idle" ? undefined : prefersReducedMotion ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } } : statusAnimation(state);
    return (
        <AnimatePresence initial={false} mode="wait">
            {config && animation ? (
                <motion.span
                    key={state}
                    className={cn("inline-flex shrink-0 items-center gap-1.5", config.className, className)}
                    initial={animation.initial}
                    animate={animation.animate}
                    exit={animation.exit}
                    transition={prefersReducedMotion ? { duration: motionTokens.duration.micro } : "transition" in animation ? animation.transition : undefined}
                    role="status"
                    aria-live="polite"
                    aria-label={label || state}
                >
                    <config.icon className={sizeClasses[size]} aria-hidden="true" />
                    {label ? <span className="text-xs font-medium">{label}</span> : null}
                </motion.span>
            ) : null}
        </AnimatePresence>
    );
}

function statusAnimation(state: Exclude<StatusIndicatorState, "idle">) {
    if (state === "loading")
        return {
            initial: { opacity: 0, scale: 0.8 },
            animate: { opacity: 1, scale: 1, rotate: 360 },
            exit: { opacity: 0, scale: 0.8 },
            transition: { opacity: { duration: motionTokens.duration.fast }, scale: motionTokens.spring.snappy, rotate: { repeat: Infinity, duration: 0.9, ease: "linear" as const } },
        };
    if (state === "success") return { initial: { opacity: 0, scale: 0.65, rotate: -10 }, animate: { opacity: 1, scale: 1, rotate: 0 }, exit: { opacity: 0, scale: 0.8 }, transition: motionTokens.spring.gentle };
    if (state === "error")
        return { initial: { opacity: 0, scale: 0.8 }, animate: { opacity: 1, scale: 1, x: [0, -3, 3, -2, 0] }, exit: { opacity: 0, scale: 0.8 }, transition: { duration: motionTokens.duration.emphasis, ease: motionTokens.ease.standard } };
    if (state === "warning") return { initial: { opacity: 0, y: -3 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: 2 }, transition: { duration: motionTokens.duration.standard, ease: motionTokens.ease.standard } };
    return { initial: { opacity: 0, scale: 0.85 }, animate: { opacity: 1, scale: 1 }, exit: { opacity: 0, scale: 0.85 }, transition: { duration: motionTokens.duration.fast, ease: motionTokens.ease.standard } };
}

export function IdleStatusDot({ className }: { className?: string }) {
    return <CircleDot className={cn("size-4 text-stone-400 dark:text-stone-500", className)} aria-hidden="true" />;
}
