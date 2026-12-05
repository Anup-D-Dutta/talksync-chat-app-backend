import { prisma } from "../../config/db.js";
import { isValidId } from "../../db/mappers.js";
import * as repository from "./user.repository.js";
import ApiError from "../../utils/ApiError.js";
import { uploadAvatar } from "../../utils/uploadAvatar.js";

export const getProfile = async (userId) => {
    const user = await repository.findById(userId);

    if (!user) {
        throw new ApiError(404, "User not found");
    }

    return user;
};

/**
 * Search users and tell the UI the relationship with each one:
 * isFriend, requestSent (I sent one), requestReceived (they sent one).
 */
export const searchUsers = async (keyword, currentUserId) => {
    // Limit search text length (prevents slow regex queries)
    keyword = String(keyword || "").slice(0, 50);

    const me = String(currentUserId);

    const [users, friends, pending] = await Promise.all([
        repository.searchUsers(keyword, me),
        repository.getFriendIds(me),
        prisma.friendRequest.findMany({
            where: { status: "PENDING", OR: [{ senderId: me }, { receiverId: me }] },
            select: { id: true, senderId: true, receiverId: true },
        }),
    ]);

    const friendIds = new Set(friends);

    const sentTo = new Set(
        pending.filter((r) => r.senderId === me).map((r) => r.receiverId)
    );

    const receivedFrom = new Map(
        pending.filter((r) => r.receiverId === me).map((r) => [r.senderId, r.id])
    );

    return users.map(user => {
        const id = user._id.toString();

        return {
            ...user,
            isFriend: friendIds.has(id),
            requestSent: sentTo.has(id),
            requestReceived: receivedFrom.has(id),
            requestId: receivedFrom.get(id) || null,
        };
    });
};

const MAX_PINS = 5;

/** Pin / unpin a chat for this user. Returns the new list of pinned chat ids. */
export const togglePin = async (userId, chatId) => {
    if (!isValidId(chatId)) {
        throw new ApiError(400, "Invalid chat id.");
    }

    const me = String(userId);

    const isMember = await prisma.chatMember.findUnique({
        where: { chatId_userId: { chatId, userId: me } },
        select: { chatId: true },
    });

    if (!isMember) {
        throw new ApiError(404, "Chat not found.");
    }

    const pinned = await repository.getPinnedChatIds(me);

    if (pinned.includes(chatId)) {
        await prisma.pinnedChat.delete({ where: { userId_chatId: { userId: me, chatId } } });
    } else {
        if (pinned.length >= MAX_PINS) {
            throw new ApiError(400, `You can pin up to ${MAX_PINS} chats.`);
        }
        await prisma.pinnedChat.create({ data: { userId: me, chatId } });
    }

    return repository.getPinnedChatIds(me);
};

export const updateProfile = async (userId, { name, bio } = {}) => {
    // Only name and bio can be changed here (never email, role, friends…)
    const data = {};

    if (typeof name === "string") {
        if (!name.trim()) throw new ApiError(400, "Name cannot be empty.");
        if (name.trim().length > 50) throw new ApiError(400, "Name is too long (max 50 characters).");
        data.name = name.trim();
    }

    if (typeof bio === "string") {
        data.bio = bio.trim().slice(0, 140);
    }

    return repository.updateById(userId, data);
};

export const updateAvatar = async (
    userId,
    file
) => {
    if (!file) {
        throw new ApiError(400, "Avatar is required.");
    }

    const user = await repository.findById(userId);

    if (!user) {
        throw new ApiError(404, "User not found.");
    }

    const avatar = await uploadAvatar(file.path);

    return repository.updateById(
        userId,
        { avatar }
    );
};
