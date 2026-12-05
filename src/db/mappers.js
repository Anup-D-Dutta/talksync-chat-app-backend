/**
 * Convert database rows into the JSON shapes the frontend already uses
 * (same field names as the old MongoDB version, including `_id`).
 */

export const USER_BRIEF = { id: true, name: true, username: true, avatar: true };

export const USER_PUBLIC = { ...USER_BRIEF, bio: true, lastActiveAt: true };

// Everything except the password hash
export const USER_SAFE = {
    id: true,
    name: true,
    username: true,
    email: true,
    avatar: true,
    bio: true,
    role: true,
    isBanned: true,
    bannedAt: true,
    lastActiveAt: true,
    createdAt: true,
    updatedAt: true,
};

/** Any user row → client shape (never includes the password) */
export const mapUser = (u) => {
    if (!u) return null;
    // eslint-disable-next-line no-unused-vars
    const { id, password, ...rest } = u;
    return { _id: id, ...rest };
};

const MESSAGE_BASE_INCLUDE = {
    sender: { select: USER_BRIEF },
    reads: { select: { userId: true } },
    reactions: { select: { userId: true, emoji: true }, orderBy: { createdAt: "asc" } },
};

export const MESSAGE_INCLUDE = {
    ...MESSAGE_BASE_INCLUDE,
    replyTo: { include: { sender: { select: USER_BRIEF } } },
};

export const mapMessage = (m) => {
    if (!m) return null;
    return {
        _id: m.id,
        chat: m.chatId,
        sender: m.sender ? mapUser(m.sender) : m.senderId,
        type: m.type,
        content: m.content,
        attachments: Array.isArray(m.attachments) ? m.attachments : [],
        call: { status: m.callStatus ?? null, duration: m.callDuration ?? 0 },
        replyTo: m.replyTo ? mapMessage(m.replyTo) : null,
        readBy: (m.reads || []).map((r) => r.userId),
        reactions: (m.reactions || []).map((r) => ({ user: r.userId, emoji: r.emoji })),
        isEdited: m.isEdited,
        isDeleted: m.isDeleted,
        createdAt: m.createdAt,
        updatedAt: m.updatedAt,
    };
};

export const CHAT_INCLUDE = {
    members: {
        include: { user: { select: USER_PUBLIC } },
        orderBy: { joinedAt: "asc" },
    },
    admin: { select: USER_PUBLIC },
    lastMessage: { include: MESSAGE_BASE_INCLUDE },
};

export const mapChat = (c) => {
    if (!c) return null;
    return {
        _id: c.id,
        name: c.name,
        isGroupChat: c.isGroupChat,
        avatar: c.avatar,
        members: (c.members || []).map((m) => (m.user ? mapUser(m.user) : m.userId)),
        admin: c.admin ? mapUser(c.admin) : c.adminId,
        lastMessage: c.lastMessage ? mapMessage(c.lastMessage) : null,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
    };
};

/** Member ids of a mapped or raw chat */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Replaces mongoose.isValidObjectId */
export const isValidId = (value) => typeof value === "string" && UUID_RE.test(value);
