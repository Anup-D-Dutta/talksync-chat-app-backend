// Status data lives in PostgreSQL (see prisma/schema.prisma → model Status).
// These constants are shared by the service and must match the frontend.

export const STATUS_BACKGROUNDS = [
    "linear-gradient(135deg,#6366f1,#a855f7)",
    "linear-gradient(135deg,#0ea5e9,#22d3ee)",
    "linear-gradient(135deg,#10b981,#84cc16)",
    "linear-gradient(135deg,#f43f5e,#fb923c)",
    "linear-gradient(135deg,#f59e0b,#ef4444)",
    "linear-gradient(135deg,#0f172a,#334155)",
    "linear-gradient(135deg,#db2777,#7c3aed)",
    "linear-gradient(135deg,#14b8a6,#3b82f6)",
];

export const STATUS_FONTS = ["sans", "serif", "mono", "script"];

/** A status disappears 24 hours after it's posted */
export const STATUS_LIFETIME_MS = 24 * 60 * 60 * 1000;
