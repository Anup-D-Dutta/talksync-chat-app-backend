import * as repository from "./chat.repository.js";
import * as userRepository from "../users/user.repository.js";
import ApiError from "../../utils/ApiError.js";
import { prisma } from "../../config/db.js";
import { isValidId } from "../../db/mappers.js";
import { emitToUsers } from "../../config/socket.js";
import { SOCKET_EVENTS } from "../../sockets/events.js";

const isMember = (chat, userId) =>
    chat.members.some(
        m => (m._id ?? m).toString() === userId.toString()
    );

/**
 * Create or return an existing private chat
 */
export const createPrivateChat = async (userId, receiverId) => {
    if (!receiverId || !isValidId(receiverId)) {
        throw new ApiError(400, "A valid receiverId is required.");
    }

    if (userId.toString() === receiverId.toString()) {
        throw new ApiError(400, "You cannot start a chat with yourself.");
    }

    const existing = await repository.findPrivateChat(userId, receiverId);

    if (existing) {
        return repository.findById(existing._id);
    }

    // SECURITY: only friends can start a chat (stops spam from strangers)
    const areFriends = await userRepository.areFriends(userId, receiverId);

    if (!areFriends) {
        throw new ApiError(403, "You can only chat with your friends. Send a friend request first.");
    }

    const chat = await repository.create({
        isGroupChat: false,
        members: [userId, receiverId],
    });

    return repository.findById(chat._id);
};
export const createGroupChat = async (
    userId,
    name,
    members = []
) => {
    if (!name?.trim()) {
        throw new ApiError(400, "Group name is required.");
    }

    if (!Array.isArray(members)) {
        throw new ApiError(400, "Members must be an array.");
    }

    if (name.trim().length > 50) {
        throw new ApiError(400, "Group name is too long (max 50 characters).");
    }

    if (members.length > 100 || !members.every((m) => isValidId(m))) {
        throw new ApiError(400, "Invalid members.");
    }

    // SECURITY: you can only add your friends to a group
    const friendIds = new Set(await userRepository.getFriendIds(userId));

    if (!members.every((m) => String(m) === userId.toString() || friendIds.has(String(m)))) {
        throw new ApiError(403, "You can only add your friends to a group.");
    }

    const uniqueMembers = [...new Set([
        ...members.map(String),
        userId.toString()
    ])];

    if (uniqueMembers.length < 3) {
        throw new ApiError(
            400,
            "A group must have at least 3 members including the admin."
        );
    }

    const chat = await repository.create({
        name,
        isGroupChat: true,
        members: uniqueMembers,
        admin: userId,
    });

    const group = await repository.findById(chat._id);

    // Let the other members see the new group right away
    emitToUsers(uniqueMembers.filter((m) => m !== userId.toString()), SOCKET_EVENTS.CHAT_CREATED, group);

    return group;
};

export const getMyChats = async (userId) => {
    const chats = await repository.findUserChats(userId);

    if (!chats.length) return [];

    const me = String(userId);

    // Unread messages per chat (messages not sent by me and not read by me)
    const counts = await prisma.message.groupBy({
        by: ["chatId"],
        where: {
            chatId: { in: chats.map((c) => c._id) },
            isDeleted: false,
            senderId: { not: me },
            reads: { none: { userId: me } },
        },
        _count: { _all: true },
    });

    const unread = new Map(counts.map((c) => [c.chatId, c._count._all]));

    return chats.map((chat) => ({
        ...chat,
        unreadCount: unread.get(chat._id) || 0,
    }));
};

/**
 * Get chat details (members only)
 */
export const getChatDetails = async (userId, chatId) => {
    const chat = await repository.findById(chatId);

    if (!chat) {
        throw new ApiError(404, "Chat not found.");
    }

    if (!isMember(chat, userId)) {
        throw new ApiError(403, "You are not a member of this chat.");
    }

    return chat;
};

/**
 * Delete a chat.
 * Private chat: any member can delete it (removes it for both).
 * Group chat: only the admin.
 */
export const deleteChat = async (userId, chatId) => {
    const chat = await repository.findById(chatId);

    if (!chat) {
        throw new ApiError(404, "Chat not found.");
    }

    if (!isMember(chat, userId)) {
        throw new ApiError(403, "You are not a member of this chat.");
    }

    if (chat.isGroupChat && chat.admin?._id.toString() !== userId.toString()) {
        throw new ApiError(403, "Only the group admin can delete the group.");
    }

    // Deleting the chat also deletes its messages (ON DELETE CASCADE)
    await repository.deleteById(chatId);

    emitToUsers(chat.members, SOCKET_EVENTS.CHAT_DELETED, { chatId });

    return { success: true };
};

export const renameGroup = async (
    userId,
    chatId,
    name
) => {
    const chat = await repository.findGroupChat(chatId);

    if (!chat) {
        throw new ApiError(404, "Group not found.");
    }

    if (chat.admin._id.toString() !== userId.toString()) {
        throw new ApiError(
            403,
            "Only the group admin can rename the group."
        );
    }

    if (typeof name !== "string" || !name.trim() || name.trim().length > 50) {
        throw new ApiError(400, "Group name must be 1–50 characters.");
    }

    return repository.renameGroup(chatId, name.trim());
};

export const addMembers = async (
    userId,
    chatId,
    members
) => {
    const chat = await repository.findGroupChat(chatId);

    if (!chat) {
        throw new ApiError(404, "Group not found.");
    }

    if (chat.admin._id.toString() !== userId.toString()) {
        throw new ApiError(
            403,
            "Only the group admin can add members."
        );
    }

    if (!Array.isArray(members) || members.length > 100 || !members.every((m) => isValidId(m))) {
        throw new ApiError(400, "Invalid members.");
    }

    const friendIds = new Set(await userRepository.getFriendIds(userId));

    if (!members.every((m) => friendIds.has(String(m)))) {
        throw new ApiError(403, "You can only add your friends to a group.");
    }

    return repository.addMembers(chatId, members);
};

export const removeMember = async (
    userId,
    chatId,
    memberId
) => {
    const chat = await repository.findGroupChat(chatId);

    if (!chat) {
        throw new ApiError(404, "Group not found.");
    }

    if (chat.admin._id.toString() !== userId.toString()) {
        throw new ApiError(
            403,
            "Only the group admin can remove members."
        );
    }

    if (chat.admin._id.toString() === memberId.toString()) {
        throw new ApiError(
            400,
            "Admin cannot remove themselves."
        );
    }

    return repository.removeMember(chatId, memberId);
};

export const leaveGroup = async (
    userId,
    chatId
) => {
    const chat = await repository.findGroupChat(chatId);

    if (!chat) {
        throw new ApiError(404, "Group not found.");
    }

    if (chat.admin._id.toString() === userId.toString()) {
        throw new ApiError(
            400,
            "Group admin cannot leave the group. Transfer admin or delete the group."
        );
    }

    return repository.leaveGroup(chatId, userId);
};
