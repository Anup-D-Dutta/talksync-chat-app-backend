import * as messageRepository from "./message.repository.js";
import * as chatRepository from "../chats/chat.repository.js";
import { prisma } from "../../config/db.js";
import { MESSAGE_INCLUDE, USER_BRIEF, isValidId, mapMessage, mapUser } from "../../db/mappers.js";
import ApiError from "../../utils/ApiError.js";
import { emitToUsers } from "../../config/socket.js";
import { SOCKET_EVENTS } from "../../sockets/events.js";
import { storeMedia } from "../../utils/mediaStorage.js";

const CALL_TYPES = ["videoCall", "audioCall"];
const MAX_MESSAGE_LENGTH = 5000;

// SECURITY: content must be a plain string of reasonable size
const cleanContent = (content) => {
    if (content === undefined || content === null) return "";

    if (typeof content !== "string") {
        throw new ApiError(400, "Message must be text.");
    }

    const text = content.trim();

    if (text.length > MAX_MESSAGE_LENGTH) {
        throw new ApiError(400, `Message is too long (max ${MAX_MESSAGE_LENGTH} characters).`);
    }

    return text;
};
const CALL_STATUSES = ["completed", "missed", "rejected", "cancelled"];

const isMember = (chat, userId) =>
    chat.members.some(
        member => (member._id ?? member).toString() === userId.toString()
    );

const getChatForMember = async (chatId, userId) => {
    if (!chatId || !isValidId(chatId)) {
        throw new ApiError(400, "A valid chatId is required.");
    }

    const chat = await chatRepository.findById(chatId);

    if (!chat) {
        throw new ApiError(404, "Chat not found.");
    }

    if (!isMember(chat, userId)) {
        throw new ApiError(403, "You are not a member of this chat.");
    }

    return chat;
};

/**
 * Send Text Message
 */
export const sendMessage = async (
    senderId,
    chatId,
    content,
    attachments = [],
    replyTo = null
) => {
    const chat = await getChatForMember(chatId, senderId);

    const text = cleanContent(content);

    // Attachments upload isn't implemented yet: never trust client-sent URLs
    attachments = [];

    if (!text) {
        throw new ApiError(400, "Message content is required.");
    }

    // A reply must point to a message in the same chat
    let replyToId = null;

    if (replyTo) {
        if (!isValidId(replyTo)) {
            throw new ApiError(400, "Invalid reply.");
        }

        const original = await messageRepository.findInChat(replyTo, chatId);

        if (!original) {
            throw new ApiError(400, "The message you replied to doesn't exist in this chat.");
        }

        replyToId = original._id;
    }

    const message = await messageRepository.create({
        chat: chatId,
        sender: senderId,
        content: text,
        attachments,
        replyTo: replyToId,
        readBy: [senderId],
    });

    await chatRepository.updateLastMessage(chatId, message._id);

    const populatedMessage = await messageRepository.findById(message._id);

    // Send to every member's personal room so their sidebar updates
    // even when this chat isn't currently open.
    emitToUsers(chat.members, SOCKET_EVENTS.RECEIVE_MESSAGE, populatedMessage);

    return populatedMessage;
};

export const getMessages = async (
    userId,
    chatId,
    page = 1,
    limit = 20
) => {
    await getChatForMember(chatId, userId);

    const messages = await messageRepository.findChatMessages(chatId);

    const total = messages.length;

    return {
        messages,
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
    };
};

export const editMessage = async (
    userId,
    messageId,
    content
) => {
    const text = cleanContent(content);

    if (!text) {
        throw new ApiError(400, "Message cannot be empty.");
    }

    if (!isValidId(messageId)) {
        throw new ApiError(400, "Invalid message id.");
    }

    const message = await messageRepository.findById(messageId);

    if (!message || message.isDeleted || CALL_TYPES.includes(message.type)) {
        throw new ApiError(404, "Message not found.");
    }

    if (message.sender._id.toString() !== userId.toString()) {
        throw new ApiError(403, "You can edit only your own messages.");
    }

    await messageRepository.updateById(messageId, {
        content: text,
        isEdited: true,
    });

    const updatedMessage = await messageRepository.findById(messageId);

    const chat = await chatRepository.findById(updatedMessage.chat);

    if (chat) {
        emitToUsers(chat.members, SOCKET_EVENTS.MESSAGE_EDITED, updatedMessage);
    }

    return updatedMessage;
};

/**
 * Delete Message (soft delete)
 */
export const deleteMessage = async (
    userId,
    messageId
) => {
    const message = await messageRepository.findById(messageId);

    if (!message) {
        throw new ApiError(404, "Message not found.");
    }

    if (message.sender._id.toString() !== userId.toString()) {
        throw new ApiError(403, "You can delete only your own messages.");
    }

    const deletedMessage = await messageRepository.softDelete(messageId);

    const chat = await chatRepository.findById(deletedMessage.chat);

    if (chat) {
        // If the deleted message was the chat preview, fall back to the previous one
        if (chat.lastMessage?._id === String(messageId)) {
            const latest = await messageRepository.latestMessage(deletedMessage.chat);
            await chatRepository.updateLastMessage(deletedMessage.chat, latest?._id || null);
        }

        emitToUsers(chat.members, SOCKET_EVENTS.MESSAGE_DELETED, {
            _id: deletedMessage._id,
            chat: deletedMessage.chat,
        });
    }

    return deletedMessage;
};

export const clearChatMessages = async (
    userId,
    chatId
) => {
    const chat = await getChatForMember(chatId, userId);

    const result = await messageRepository.clearChatMessages(chatId);

    await chatRepository.updateLastMessage(chatId, null);

    emitToUsers(chat.members, SOCKET_EVENTS.CHAT_CLEARED, { chatId });

    return result;
};

/**
 * Mark a single message as read
 */
export const markAsRead = async (
    userId,
    messageId
) => {
    if (!isValidId(messageId)) {
        throw new ApiError(400, "Invalid message id.");
    }

    const message = await messageRepository.findById(messageId);

    if (!message) {
        throw new ApiError(404, "Message not found.");
    }

    // SECURITY: only members of the chat can mark its messages as read
    await getChatForMember(message.chat, userId);

    const readMessage = await messageRepository.markAsRead(messageId, userId);

    const chat = await chatRepository.findById(readMessage.chat);

    if (chat) {
        emitToUsers(chat.members, SOCKET_EVENTS.MESSAGE_READ, {
            chatId: readMessage.chat,
            messageIds: [messageId],
            messageId,
            userId,
        });
    }

    return readMessage;
};

/**
 * Mark every unread message in a chat as read (one request instead of N)
 */
export const markChatAsRead = async (
    userId,
    chatId
) => {
    const chat = await getChatForMember(chatId, userId);

    const me = String(userId);

    const unread = await prisma.message.findMany({
        where: {
            chatId: String(chatId),
            isDeleted: false,
            senderId: { not: me },
            reads: { none: { userId: me } },
        },
        select: { id: true },
    });

    if (!unread.length) {
        return { updated: 0 };
    }

    const messageIds = unread.map((m) => m.id);

    await prisma.messageRead.createMany({
        data: messageIds.map((messageId) => ({ messageId, userId: me })),
        skipDuplicates: true,
    });

    emitToUsers(chat.members, SOCKET_EVENTS.MESSAGE_READ, {
        chatId,
        messageIds,
        userId,
    });

    return { updated: messageIds.length };
};

/**
 * Save Call Message (used by the socket call handler and the REST route)
 */
export const saveCallMessage = async (
    senderId,
    chatId,
    status,
    duration = 0,
    type = "videoCall"
) => {
    const chat = await getChatForMember(chatId, senderId);

    const message = await messageRepository.create({
        chat: chatId,
        sender: senderId,
        type: CALL_TYPES.includes(type) ? type : "videoCall",
        call: {
            status: CALL_STATUSES.includes(status) ? status : "missed",
            duration: Math.max(0, Math.round(Number(duration) || 0)),
        },
        readBy: [senderId],
    });

    await chatRepository.updateLastMessage(chatId, message._id);

    const populatedMessage = await messageRepository.findById(message._id);

    emitToUsers(chat.members, SOCKET_EVENTS.RECEIVE_MESSAGE, populatedMessage);

    return populatedMessage;
};

/**
 * Call history for the Calls tab
 */
export const getCallHistory = async (userId) => {
    const calls = await prisma.message.findMany({
        where: {
            type: { in: CALL_TYPES },
            chat: { members: { some: { userId: String(userId) } } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
        include: {
            sender: { select: USER_BRIEF },
            chat: {
                select: {
                    id: true,
                    name: true,
                    isGroupChat: true,
                    members: { select: { user: { select: USER_BRIEF } } },
                },
            },
        },
    });

    return calls.map((m) => ({
        ...mapMessage(m),
        chat: {
            _id: m.chat.id,
            name: m.chat.name,
            isGroupChat: m.chat.isGroupChat,
            members: m.chat.members.map((x) => mapUser(x.user)),
        },
    }));
};

/* Photos & voice messages */

/**
 * kind: "image" | "audio"  (decided by the upload middleware from the file type)
 */
export const sendMediaMessage = async (
    senderId,
    { chatId, content, replyTo, duration },
    file,
    kind
) => {
    const chat = await getChatForMember(chatId, senderId);

    if (!file?.buffer?.length) {
        throw new ApiError(400, "File is required.");
    }

    if (kind !== "image" && kind !== "audio") {
        throw new ApiError(400, "Unsupported file type.");
    }

    const caption = kind === "image" ? cleanContent(content) : "";

    let replyToId = null;

    if (replyTo) {
        if (!isValidId(replyTo)) throw new ApiError(400, "Invalid reply.");
        const original = await messageRepository.findInChat(replyTo, chatId);
        if (!original) throw new ApiError(400, "The message you replied to doesn't exist in this chat.");
        replyToId = original._id;
    }

    // Cloudinary first, this server as a fallback (see utils/mediaStorage.js)
    const result = await storeMedia(file.buffer, {
        kind,
        folder: kind === "image" ? "chat/images" : "chat/voice",
        cloudinaryOptions: kind === "image"
            ? { transformation: [{ width: 2048, height: 2048, crop: "limit" }] }
            : {},
    });

    const seconds = Number(result.duration ?? duration);

    const message = await messageRepository.create({
        chat: chatId,
        sender: senderId,
        type: kind,
        content: caption,
        attachments: [{
            public_id: result.public_id,
            url: result.url,
            type: kind,
            name: (file.originalname || "").slice(0, 120),
            size: result.bytes || file.size,
            width: result.width,
            height: result.height,
            duration: Number.isFinite(seconds) ? Math.min(Math.max(seconds, 0), 600) : undefined,
        }],
        replyTo: replyToId,
        readBy: [senderId],
    });

    await chatRepository.updateLastMessage(chatId, message._id);

    const populatedMessage = await messageRepository.findById(message._id);

    emitToUsers(chat.members, SOCKET_EVENTS.RECEIVE_MESSAGE, populatedMessage);

    return populatedMessage;
};

/* Reactions */

// A single emoji (with optional skin tone / ZWJ sequence), nothing else
const SINGLE_EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2})(?:\u{FE0F}|\p{Emoji_Modifier}|\u{200D}\p{Extended_Pictographic})*$/u;

/**
 * Toggle a reaction. Each user has at most one reaction per message:
 * same emoji again → removed, different emoji → replaced.
 */
export const reactToMessage = async (userId, messageId, emoji) => {
    if (!isValidId(messageId)) {
        throw new ApiError(400, "Invalid message id.");
    }

    if (typeof emoji !== "string" || emoji.length > 16 || !SINGLE_EMOJI.test(emoji)) {
        throw new ApiError(400, "Reaction must be a single emoji.");
    }

    const message = await prisma.message.findUnique({
        where: { id: messageId },
        select: { id: true, chatId: true, isDeleted: true },
    });

    if (!message || message.isDeleted) {
        throw new ApiError(404, "Message not found.");
    }

    const chat = await getChatForMember(message.chatId, userId);

    const me = String(userId);
    const key = { messageId_userId: { messageId, userId: me } };

    const mine = await prisma.reaction.findUnique({ where: key, select: { emoji: true } });

    if (mine?.emoji === emoji) {
        await prisma.reaction.delete({ where: key });               // same emoji → remove
    } else {
        await prisma.reaction.upsert({                               // new or different → set
            where: key,
            create: { messageId, userId: me, emoji },
            update: { emoji },
        });
    }

    const reactions = await prisma.reaction.findMany({
        where: { messageId },
        orderBy: { createdAt: "asc" },
        select: { userId: true, emoji: true },
    });

    const payload = {
        messageId,
        chatId: message.chatId,
        reactions: reactions.map((r) => ({ user: r.userId, emoji: r.emoji })),
    };

    emitToUsers(chat.members, SOCKET_EVENTS.MESSAGE_REACTED, payload);

    return payload;
};

// Star / unstar a message (private to the user who stars it)
export const toggleStar = async (userId, messageId) => {
    if (!isValidId(messageId)) {
        throw new ApiError(400, "Invalid message id.");
    }

    const message = await prisma.message.findUnique({
        where: { id: messageId },
        select: { id: true, chatId: true, isDeleted: true, type: true },
    });

    if (!message || message.isDeleted || CALL_TYPES.includes(message.type)) {
        throw new ApiError(404, "Message not found.");
    }

    await getChatForMember(message.chatId, userId);

    const key = { userId_messageId: { userId: String(userId), messageId } };
    const existing = await prisma.starredMessage.findUnique({ where: key, select: { messageId: true } });

    if (existing) {
        await prisma.starredMessage.delete({ where: key });
    } else {
        await prisma.starredMessage.create({ data: { userId: String(userId), messageId } });
    }

    return { messageId, starred: !existing };
};

// My starred messages, newest star first (only chats I'm still in)
export const getStarredMessages = async (userId) => {
    const me = String(userId);

    const rows = await prisma.starredMessage.findMany({
        where: {
            userId: me,
            message: { isDeleted: false, chat: { members: { some: { userId: me } } } },
        },
        orderBy: { createdAt: "desc" },
        take: 300,
        include: {
            message: {
                include: {
                    ...MESSAGE_INCLUDE,
                    chat: {
                        select: {
                            id: true,
                            name: true,
                            isGroupChat: true,
                            avatar: true,
                            members: { select: { user: { select: USER_BRIEF } } },
                        },
                    },
                },
            },
        },
    });

    return rows.map(({ message: m, createdAt }) => ({
        ...mapMessage(m),
        starredAt: createdAt,
        chat: {
            _id: m.chat.id,
            name: m.chat.name,
            isGroupChat: m.chat.isGroupChat,
            avatar: m.chat.avatar,
            members: m.chat.members.map((x) => mapUser(x.user)),
        },
    }));
};
