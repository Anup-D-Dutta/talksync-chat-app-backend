/**
 * Last line of defense before data leaves the server (HTTP + sockets):
 *  - removes any `password` field, even if a query selected it by mistake
 *  - adds `_id` next to `id` (the frontend uses `_id`, like the MongoDB version)
 */
export const toClient = (value, depth = 0) => {
    if (depth > 12 || value === null || value === undefined) return value;

    if (value instanceof Date || Buffer.isBuffer(value)) return value;

    if (Array.isArray(value)) return value.map((v) => toClient(v, depth + 1));

    if (typeof value === "object") {
        // Prisma Decimal / BigInt-like objects
        if (typeof value.toJSON === "function" && value.constructor !== Object) return value;

        const out = {};

        for (const [key, v] of Object.entries(value)) {
            if (key === "password") continue;
            out[key] = toClient(v, depth + 1);
        }

        if ("id" in out && !("_id" in out)) out._id = out.id;

        return out;
    }

    if (typeof value === "bigint") return Number(value);

    return value;
};
