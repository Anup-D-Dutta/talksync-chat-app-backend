import { prisma } from "../../config/db.js";
import { CHAT_INCLUDE, isValidId, mapChat } from "../../db/mappers.js";

/**
 * Create a chat. data: { name?, isGroupChat, members: [userIds], admin? }
 */
export const create = async ({ name, isGroupChat = false, members = [], admin }) => {
    const chat = await prisma.chat.create({
        data: {
            name: name?.trim() || null,
            isGroupChat,
            adminId: admin ? String(admin) : null,
            members: {
                create: [...new Set(members.map(String))].map((userId) => ({ userId })),
            },
        },
        include: CHAT_INCLUDE,
    });
    return mapChat(chat);
};

export const findById = async (chatId) => {
    if (!isValidId(String(chatId))) return null;
    return mapChat(await prisma.chat.findUnique({ where: { id: String(chatId) }, include: CHAT_INCLUDE }));
};

/** One-to-one chat between two users */
export const findPrivateChat = async (user1, user2) => {
    const chat = await prisma.chat.findFirst({
        where: {
            isGroupChat: false,
            AND: [
                { members: { some: { userId: String(user1) } } },
                { members: { some: { userId: String(user2) } } },
            ],
        },
        select: { id: true },
    });
    return chat ? { _id: chat.id } : null;
};

export const findGroupChat = async (chatId) => {
    if (!isValidId(String(chatId))) return null;
    return mapChat(await prisma.chat.findFirst({
        where: { id: String(chatId), isGroupChat: true },
        include: CHAT_INCLUDE,
    }));
};

/** All chats of a user, most recently active first */
export const findUserChats = async (userId) => {
    const chats = await prisma.chat.findMany({
        where: { members: { some: { userId: String(userId) } } },
        include: CHAT_INCLUDE,
        orderBy: { updatedAt: "desc" },
    });
    return chats.map(mapChat);
};

export const updateById = async (chatId, data) => {
    await prisma.chat.update({ where: { id: String(chatId) }, data });
    return findById(chatId);
};

export const deleteById = async (chatId) => {
    // Messages, members and pins are removed automatically (ON DELETE CASCADE)
    await prisma.chat.deleteMany({ where: { id: String(chatId) } });
};

export const addMembers = async (chatId, members) => {
    await prisma.chatMember.createMany({
        data: members.map((userId) => ({ chatId: String(chatId), userId: String(userId) })),
        skipDuplicates: true,
    });
    return findById(chatId);
};

export const removeMember = async (chatId, memberId) => {
    await prisma.chatMember.deleteMany({ where: { chatId: String(chatId), userId: String(memberId) } });
    return findById(chatId);
};

export const leaveGroup = removeMember;

export const renameGroup = (chatId, name) => updateById(chatId, { name });

/** Also bumps updatedAt so the chat moves to the top of the list */
export const updateLastMessage = async (chatId, messageId) => {
    await prisma.chat.update({
        where: { id: String(chatId) },
        data: { lastMessageId: messageId ? String(messageId) : null },
    });
};

export const isMember = async (chatId, userId) =>
    isValidId(String(chatId)) &&
    !!(await prisma.chatMember.findUnique({
        where: { chatId_userId: { chatId: String(chatId), userId: String(userId) } },
        select: { chatId: true },
    }));
