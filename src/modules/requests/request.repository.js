import { prisma } from "../../config/db.js";
import { USER_BRIEF, mapUser } from "../../db/mappers.js";

/** Same shape as the old MongoDB documents: { _id, sender, receiver, status, createdAt } */
const mapRequest = (r) =>
    r && {
        _id: r.id,
        sender: r.sender ? mapUser(r.sender) : r.senderId,
        receiver: r.receiver ? mapUser(r.receiver) : r.receiverId,
        status: r.status,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
    };

export const createRequest = async ({ sender, receiver }) =>
    mapRequest(await prisma.friendRequest.create({
        data: { senderId: String(sender), receiverId: String(receiver) },
    }));

export const findRequest = async (sender, receiver) =>
    mapRequest(await prisma.friendRequest.findFirst({
        where: { senderId: String(sender), receiverId: String(receiver), status: "PENDING" },
    }));

export const findById = async (id) =>
    mapRequest(await prisma.friendRequest.findUnique({ where: { id: String(id) } }));

export const getPendingRequests = async (userId) => {
    const rows = await prisma.friendRequest.findMany({
        where: { receiverId: String(userId), status: "PENDING" },
        include: { sender: { select: USER_BRIEF } },
        orderBy: { createdAt: "desc" },
    });
    return rows.map(mapRequest);
};

export const deleteById = async (id) => {
    await prisma.friendRequest.deleteMany({ where: { id: String(id) } });
};

export const countPendingRequests = (userId) =>
    prisma.friendRequest.count({
        where: { receiverId: String(userId), status: "PENDING" },
    });
