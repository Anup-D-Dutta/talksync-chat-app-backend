import { prisma } from "../../config/db.js";
import { USER_PUBLIC, USER_SAFE, mapUser } from "../../db/mappers.js";

/** Friendship is stored both ways (A→B and B→A) */
export const addFriend = async (userA, userB) => {
    await prisma.friendship.createMany({
        data: [
            { userId: String(userA), friendId: String(userB) },
            { userId: String(userB), friendId: String(userA) },
        ],
        skipDuplicates: true,
    });
};

export const getFriendIds = async (userId) => {
    const rows = await prisma.friendship.findMany({
        where: { userId: String(userId) },
        select: { friendId: true },
    });
    return rows.map((r) => r.friendId);
};

export const areFriends = async (userId, otherId) =>
    !!(await prisma.friendship.findUnique({
        where: { userId_friendId: { userId: String(userId), friendId: String(otherId) } },
        select: { userId: true },
    }));

export const getPinnedChatIds = async (userId) => {
    const rows = await prisma.pinnedChat.findMany({
        where: { userId: String(userId) },
        orderBy: { pinnedAt: "desc" },
        select: { chatId: true },
    });
    return rows.map((r) => r.chatId);
};

/** Safe user (no password) + friends + pinnedChats, like the old User document */
export const findById = async (id) => {
    const user = await prisma.user.findUnique({ where: { id: String(id) }, select: USER_SAFE });

    if (!user) return null;

    const [friends, pinnedChats] = await Promise.all([getFriendIds(id), getPinnedChatIds(id)]);

    return { ...mapUser(user), friends, pinnedChats };
};

export const updateById = async (id, data) => {
    await prisma.user.update({ where: { id: String(id) }, data });
    return findById(id);
};

export const searchUsers = async (keyword, currentUserId) => {
    const q = keyword.trim();

    const users = await prisma.user.findMany({
        where: {
            id: { not: String(currentUserId) },
            ...(q
                ? {
                    OR: [
                        { name: { contains: q, mode: "insensitive" } },
                        { username: { contains: q, mode: "insensitive" } },
                    ],
                }
                : {}),
        },
        select: { id: true, name: true, username: true, avatar: true, bio: true },
        orderBy: { name: "asc" },
        take: 30,
    });

    return users.map(mapUser);
};

export const findFriends = async (userId) => {
    const rows = await prisma.friendship.findMany({
        where: { userId: String(userId) },
        select: { friend: { select: USER_PUBLIC } },
    });
    return rows.map((r) => mapUser(r.friend));
};
