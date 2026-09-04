/** Shared motion values for UI feedback and state transitions. */
export const motionTokens = {
    duration: {
        micro: 0.14,
        fast: 0.2,
        standard: 0.28,
        emphasis: 0.46,
    },
    ease: {
        standard: [0.22, 1, 0.36, 1] as const,
        enter: [0.16, 1, 0.3, 1] as const,
        exit: [0.7, 0, 0.84, 0] as const,
    },
    spring: {
        gentle: { type: "spring" as const, stiffness: 420, damping: 28, mass: 0.7 },
        snappy: { type: "spring" as const, stiffness: 620, damping: 34, mass: 0.6 },
    },
} as const;
