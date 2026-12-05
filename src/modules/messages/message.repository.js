import { prisma } from "../../config/db.js";
import { MESSAGE_INCLUDE, isValidId, mapMessage } from "../../db/mappers.js";

/**
 * Create a message. Accepts the same fields the MongoDB version used:
 * { chat, sender, type, content, attachments, replyTo, readBy: [userIds], call: { status, duration } }
 */
export const create = async ({ chat, sender, type = "text", content = "", attachments = [], replyTo = null, readBy = [], call }) => {
    const message = await prisma.message.create({
        data: {
            chatId: String(chat),
            senderId: String(sender),
            type,
            content: content || "",
            attachments: attachments || [],
            replyToId: replyTo ? String(replyTo) : null,
            callStatus: call?.status ?? null,
            callDuration: Math.round(call?.duration ?? 0),
            reads: {
                create: [...new Set(readBy.map(String))].map((userId) => ({ userId })),
            },
        },
        include: MESSAGE_INCLUDE,
    });

    return mapMessage(message);
};

export const findById = async (messageId) => {
    if (!isValidId(String(messageId))) return null;
    return mapMessage(await prisma.message.findUnique({
        where: { id: String(messageId) },
        include: MESSAGE_INCLUDE,
    }));
};

/** A message id that exists in this chat (for replies) */
export const findInChat = async (messageId, chatId) => {
    if (!isValidId(String(messageId))) return null;
    const m = await prisma.message.findFirst({
        where: { id: String(messageId), chatId: String(chatId) },
        select: { id: true },
    });
    return m ? { _id: m.id } : null;
};

export const findChatMessages = async (chatId) => {
    const messages = await prisma.message.findMany({
        where: { chatId: String(chatId), isDeleted: false },
        include: MESSAGE_INCLUDE,
        orderBy: { createdAt: "asc" },
    });
    return messages.map(mapMessage);
};

export const updateById = async (messageId, data) => {
    await prisma.message.update({ where: { id: String(messageId) }, data });
    return findById(messageId);
};

export const softDelete = async (messageId) => {
    await prisma.message.update({
        where: { id: String(messageId) },
        data: { isDeleted: true, content: "This message was deleted", attachments: [] },
    });
    return findById(messageId);
};

export const markAsRead = async (messageId, userId) => {
    await prisma.messageRead.createMany({
        data: [{ messageId: String(messageId), userId: String(userId) }],
        skipDuplicates: true,
    });
    return findById(messageId);
};

export const deleteById = async (messageId) => {
    await prisma.message.deleteMany({ where: { id: String(messageId) } });
};

export const latestMessage = async (chatId) => {
    const m = await prisma.message.findFirst({
        where: { chatId: String(chatId), isDeleted: false },
        orderBy: { createdAt: "desc" },
        include: MESSAGE_INCLUDE,
    });
    return mapMessage(m);
};

export const clearChatMessages = async (chatId) => {
    const result = await prisma.message.updateMany({
        where: { chatId: String(chatId), isDeleted: false },
        data: { isDeleted: true },
    });
    return { modifiedCount: result.count };
};
