import ApiError from "../../utils/ApiError.js";
import { prisma } from "../../config/db.js";
import { STATUS_BACKGROUNDS, STATUS_FONTS, STATUS_LIFETIME_MS } from "./status.model.js";
import * as userRepository from "../users/user.repository.js";
import { USER_BRIEF, isValidId, mapUser } from "../../db/mappers.js";
import { storeMedia } from "../../utils/mediaStorage.js";
import { emitToUsers } from "../../config/socket.js";
import { SOCKET_EVENTS } from "../../sockets/events.js";

const MAX_ACTIVE_STATUSES = 30;

const assertId = (id) => {
    if (!isValidId(id)) throw new ApiError(400, "Invalid status id.");
};

const notExpired = () => ({ expiresAt: { gt: new Date() } });

/** Shape sent to the client (view count only for the owner) */
const toClient = (status, viewerId) => {
    const own = status.userId === String(viewerId);

    return {
        _id: status.id,
        type: status.type,
        text: status.text,
        background: status.background,
        font: status.font,
        media: status.media?.url ? { url: status.media.url, width: status.media.width, height: status.media.height } : null,
        caption: status.caption,
        createdAt: status.createdAt,
        expiresAt: status.expiresAt,
        viewed: own || (status.views || []).some((v) => v.userId === String(viewerId)),
        ...(own ? { viewCount: status._count?.views ?? (status.views || []).length } : {}),
    };
};

const countActive = (userId) =>
    prisma.status.count({ where: { userId: String(userId), ...notExpired() } });

const announce = async (userId, status) => {
    const [friends, author] = await Promise.all([
        userRepository.getFriendIds(userId),
        prisma.user.findUnique({ where: { id: String(userId) }, select: USER_BRIEF }),
    ]);
    const user = mapUser(author);
    emitToUsers(friends, SOCKET_EVENTS.STATUS_NEW, { user, statusId: status.id });
    emitToUsers([userId], SOCKET_EVENTS.STATUS_NEW, { user, statusId: status.id, own: true });
};

const create = (userId, data) =>
    prisma.status.create({
        data: {
            userId: String(userId),
            expiresAt: new Date(Date.now() + STATUS_LIFETIME_MS),
            ...data,
        },
    });

export const createTextStatus = async (userId, { text, background, font } = {}) => {
    if (typeof text !== "string" || !text.trim()) {
        throw new ApiError(400, "Write something for your status.");
    }

    if (text.trim().length > 700) {
        throw new ApiError(400, "Status is too long (max 700 characters).");
    }

    if ((await countActive(userId)) >= MAX_ACTIVE_STATUSES) {
        throw new ApiError(400, `You can have up to ${MAX_ACTIVE_STATUSES} active statuses.`);
    }

    const bg = Number.isInteger(Number(background)) ? Number(background) : 0;

    const status = await create(userId, {
        type: "text",
        text: text.trim(),
        background: Math.min(Math.max(bg, 0), STATUS_BACKGROUNDS.length - 1),
        font: STATUS_FONTS.includes(font) ? font : "sans",
    });

    await announce(userId, status);

    return toClient(status, userId);
};

export const createImageStatus = async (userId, file, { caption } = {}) => {
    if (!file?.buffer?.length) {
        throw new ApiError(400, "Choose a photo for your status.");
    }

    if (typeof caption === "string" && caption.trim().length > 300) {
        throw new ApiError(400, "Caption is too long (max 300 characters).");
    }

    if ((await countActive(userId)) >= MAX_ACTIVE_STATUSES) {
        throw new ApiError(400, `You can have up to ${MAX_ACTIVE_STATUSES} active statuses.`);
    }

    // Validates the real file content; Cloudinary with local fallback
    const stored = await storeMedia(file.buffer, {
        kind: "image",
        folder: "status",
        cloudinaryOptions: { transformation: [{ width: 1440, height: 1440, crop: "limit" }] },
    });

    const status = await create(userId, {
        type: "image",
        media: { url: stored.url, public_id: stored.public_id, width: stored.width ?? null, height: stored.height ?? null },
        caption: typeof caption === "string" ? caption.trim() : "",
    });

    await announce(userId, status);

    return toClient(status, userId);
};

/**
 * Status feed: my statuses + friends' statuses, grouped by person.
 * Friends with unseen updates come first.
 */
export const getFeed = async (userId) => {
    const me = String(userId);
    const friends = await userRepository.getFriendIds(me);

    const statuses = await prisma.status.findMany({
        where: { userId: { in: [me, ...friends] }, ...notExpired() },
        orderBy: { createdAt: "asc" },
        include: {
            user: { select: USER_BRIEF },
            views: { where: { userId: me }, select: { userId: true } },
            _count: { select: { views: true } },
        },
    });

    const groups = new Map();

    for (const s of statuses) {
        if (!groups.has(s.userId)) groups.set(s.userId, { user: mapUser(s.user), statuses: [] });
        groups.get(s.userId).statuses.push(toClient(s, me));
    }

    const mine = groups.get(me) || { statuses: [] };
    groups.delete(me);

    const others = [...groups.values()].map((g) => ({
        ...g,
        unseen: g.statuses.filter((s) => !s.viewed).length,
        lastAt: g.statuses[g.statuses.length - 1].createdAt,
    }));

    const byNewest = (a, b) => new Date(b.lastAt) - new Date(a.lastAt);

    return {
        mine: mine.statuses,
        recent: others.filter((g) => g.unseen > 0).sort(byNewest),
        viewed: others.filter((g) => g.unseen === 0).sort(byNewest),
    };
};

/** Mark a friend's status as seen (only friends can view it) */
export const markViewed = async (userId, statusId) => {
    assertId(statusId);

    const me = String(userId);

    const status = await prisma.status.findFirst({
        where: { id: statusId, ...notExpired() },
        select: { id: true, userId: true },
    });

    if (!status) throw new ApiError(404, "This status is no longer available.");

    if (status.userId === me) return { viewed: true };

    if (!(await userRepository.areFriends(me, status.userId))) {
        throw new ApiError(403, "You can only view your friends' statuses.");
    }

    const { count } = await prisma.statusView.createMany({
        data: [{ statusId, userId: me }],
        skipDuplicates: true,
    });

    if (count > 0) {
        const viewCount = await prisma.statusView.count({ where: { statusId } });
        emitToUsers([status.userId], SOCKET_EVENTS.STATUS_VIEWED, { statusId, viewCount });
    }

    return { viewed: true };
};

/** Who viewed my status (owner only) */
export const getViewers = async (userId, statusId) => {
    assertId(statusId);

    const status = await prisma.status.findFirst({
        where: { id: statusId, userId: String(userId) },
        select: {
            views: {
                orderBy: { viewedAt: "desc" },
                select: { viewedAt: true, user: { select: USER_BRIEF } },
            },
        },
    });

    if (!status) throw new ApiError(404, "Status not found.");

    return status.views.map((v) => ({ user: mapUser(v.user), viewedAt: v.viewedAt }));
};

export const deleteStatus = async (userId, statusId) => {
    assertId(statusId);

    const { count } = await prisma.status.deleteMany({ where: { id: statusId, userId: String(userId) } });

    if (!count) throw new ApiError(404, "Status not found.");

    const friends = await userRepository.getFriendIds(userId);
    emitToUsers([...friends, String(userId)], SOCKET_EVENTS.STATUS_DELETED, { statusId, userId: String(userId) });

    return { deleted: true };
};

/** Remove expired statuses (PostgreSQL has no automatic expiry like MongoDB) */
export const deleteExpiredStatuses = async () => {
    const { count } = await prisma.status.deleteMany({ where: { expiresAt: { lte: new Date() } } });
    return count;
};
