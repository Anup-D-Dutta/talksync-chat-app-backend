import crypto from "crypto";
import { SOCKET_EVENTS as E } from "./events.js";
import { verifyToken } from "../utils/jwt.js";
import { prisma } from "../config/db.js";
import { USER_BRIEF, isValidId, mapUser } from "../db/mappers.js";
import { isMember as isChatMember } from "../modules/chats/chat.repository.js";
import { saveCallMessage } from "../modules/messages/message.service.js";

// How long an unanswered call rings before it becomes "missed"
const RING_TIMEOUT_MS = 40 * 1000;

// Phones drop their connection when the app is minimized or the network
// switches. Keep a connected call alive this long while they reconnect.
const RECONNECT_GRACE_MS = 60 * 1000;

// userId -> Set<socketId>  (a user can have several tabs/devices open)
const onlineUsers = new Map();

// callId -> call info
const activeCalls = new Map();

// userId -> callId  (used for "busy" detection)
const userCalls = new Map();

/** Used by the dashboard: which user ids are connected right now */
export const getOnlineUserIds = () => new Set(onlineUsers.keys());

const isOnline = (userId) => (onlineUsers.get(userId)?.size ?? 0) > 0;

const broadcastOnlineUsers = (io) => {
    io.emit(E.ONLINE_USERS, [...onlineUsers.keys()]);
};

const toSafeAck = (ack) => (typeof ack === "function" ? ack : () => { });

const logCall = async (call, status) => {
    const duration = call.acceptedAt
        ? (Date.now() - call.acceptedAt) / 1000
        : 0;

    try {
        await saveCallMessage(
            call.callerId,
            call.chatId,
            status,
            duration,
            call.type === "audio" ? "audioCall" : "videoCall"
        );
    } catch (err) {
        console.error("Failed to save call message:", err.message);
    }
};

/**
 * Finish a call: notify both sides, free both users, write the call log.
 */
const finishCall = (io, call, status, reason) => {
    if (!activeCalls.has(call.callId)) return;

    clearTimeout(call.timer);
    Object.values(call.dropTimers || {}).forEach(clearTimeout);

    activeCalls.delete(call.callId);
    userCalls.delete(call.callerId);
    userCalls.delete(call.receiverId);

    io.to([call.callerId, call.receiverId]).emit(E.CALL_ENDED, {
        callId: call.callId,
        reason,
    });

    logCall(call, status);
};

const getCallForUser = (callId, userId) => {
    const call = activeCalls.get(callId);

    if (!call) return null;

    if (call.callerId !== userId && call.receiverId !== userId) return null;

    return call;
};

/**
 * Where to deliver signaling for the other party: the exact socket
 * that is in the call if we know it, otherwise their user room.
 */
const otherPartyTarget = (call, userId) => {
    if (userId === call.callerId) {
        return call.receiverSocket || call.receiverId;
    }

    return call.callerSocket || call.callerId;
};

const touchLastActive = (userId) => {
    prisma.user.updateMany({ where: { id: String(userId) }, data: { lastActiveAt: new Date() } }).catch(() => { });
};

let ioRef = null;

/**
 * Kick a user off right away (used when an admin bans them):
 * ends any call they're in and closes all their connections.
 */
export const disconnectUser = (userId) => {
    const id = String(userId);

    if (!ioRef) return;

    const callId = userCalls.get(id);
    const call = callId && activeCalls.get(callId);

    if (call) {
        finishCall(ioRef, call, call.acceptedAt ? "completed" : "cancelled", "disconnected");
    }

    ioRef.in(id).disconnectSockets(true);
};

export const registerChatEvents = (io) => {
    ioRef = io;

    // ---------- Authentication ----------
    io.use((socket, next) => {
        try {
            const header = socket.handshake.headers?.authorization;

            const token =
                socket.handshake.auth?.token ||
                (header?.startsWith("Bearer ") ? header.split(" ")[1] : null);

            if (!token) {
                return next(new Error("Unauthorized"));
            }

            const decoded = verifyToken(token);

            socket.userId = decoded.userId.toString();

            // Banned or deleted users can't connect
            (isValidId(socket.userId)
                ? prisma.user.findUnique({ where: { id: socket.userId }, select: { isBanned: true } })
                : Promise.resolve(null))
                .then((u) => {
                    if (!u || u.isBanned) return next(new Error("Unauthorized"));
                    next();
                })
                .catch(() => next(new Error("Unauthorized")));
        } catch {
            next(new Error("Unauthorized"));
        }
    });

    io.on(E.CONNECTION, (socket) => {
        const userId = socket.userId;

        // SECURITY: drop clients that flood the server with events
        let eventCount = 0;
        const floodTimer = setInterval(() => { eventCount = 0; }, 10 * 1000);

        socket.use((packet, next) => {
            eventCount += 1;
            if (eventCount > 300) {
                console.warn(`Socket flood from user ${userId}, disconnecting`);
                return socket.disconnect(true);
            }
            next();
        });

        socket.on(E.DISCONNECT, () => clearInterval(floodTimer));

        // Personal room: every event for this user goes here
        socket.join(userId);

        if (!onlineUsers.has(userId)) {
            onlineUsers.set(userId, new Set());
        }

        onlineUsers.get(userId).add(socket.id);

        socket.emit(E.CONNECTED);
        broadcastOnlineUsers(io);
        touchLastActive(userId);

        // Kept for backwards compatibility with older clients
        socket.on(E.SETUP, () => {
            socket.emit(E.CONNECTED);
            socket.emit(E.ONLINE_USERS, [...onlineUsers.keys()]);
        });

        // ---------- Chat rooms & typing ----------
        // SECURITY: only members may join a chat room (otherwise anyone could
        // listen to typing events of any chat by guessing its id)
        socket.on(E.JOIN_CHAT, async (chatId) => {
            try {
                if (!chatId || !isValidId(String(chatId))) return;

                const isMember = await isChatMember(String(chatId), userId);

                if (isMember) socket.join(String(chatId));
            } catch {
                /* ignore */
            }
        });

        socket.on(E.LEAVE_CHAT, (chatId) => {
            if (chatId) socket.leave(String(chatId));
        });

        socket.on(E.TYPING, (chatId) => {
            if (!chatId || !socket.rooms.has(String(chatId))) return;
            socket.to(String(chatId)).emit(E.TYPING, { chatId: String(chatId), userId });
        });

        socket.on(E.STOP_TYPING, (chatId) => {
            if (!chatId || !socket.rooms.has(String(chatId))) return;
            socket.to(String(chatId)).emit(E.STOP_TYPING, { chatId: String(chatId), userId });
        });

        // ---------- Calls ----------

        /**
         * Start a call.
         * payload: { receiverId, chatId, type: "video" | "audio" }
         * ack: { ok: true, callId } | { ok: false, reason, message }
         */
        socket.on(E.CALL_USER, async (payload = {}, ack) => {
            const reply = toSafeAck(ack);

            try {
                const receiverId = String(payload.receiverId || "");
                const chatId = String(payload.chatId || "");
                const type = payload.type === "audio" ? "audio" : "video";

                if (
                    !isValidId(receiverId) ||
                    !isValidId(chatId) ||
                    receiverId === userId
                ) {
                    return reply({ ok: false, reason: "invalid", message: "Invalid call." });
                }

                const chat = await prisma.chat.findFirst({
                    where: {
                        id: chatId,
                        isGroupChat: false,
                        AND: [
                            { members: { some: { userId } } },
                            { members: { some: { userId: receiverId } } },
                        ],
                    },
                    select: { id: true },
                });

                if (!chat) {
                    return reply({ ok: false, reason: "invalid", message: "You can only call your contacts." });
                }

                if (userCalls.has(userId)) {
                    return reply({ ok: false, reason: "self_busy", message: "You are already in a call." });
                }

                const baseCall = {
                    callId: crypto.randomUUID(),
                    chatId,
                    type,
                    callerId: userId,
                    receiverId,
                    callerSocket: socket.id,
                    receiverSocket: null,
                    acceptedAt: null,
                };

                if (!isOnline(receiverId)) {
                    logCall(baseCall, "missed");
                    return reply({ ok: false, reason: "offline", message: "User is offline. They'll see a missed call." });
                }

                if (userCalls.has(receiverId)) {
                    logCall(baseCall, "missed");
                    return reply({ ok: false, reason: "busy", message: "User is on another call." });
                }

                const caller = mapUser(await prisma.user.findUnique({ where: { id: userId }, select: USER_BRIEF }));

                const call = {
                    ...baseCall,
                    timer: setTimeout(() => {
                        finishCall(io, call, "missed", "no_answer");
                    }, RING_TIMEOUT_MS),
                };

                activeCalls.set(call.callId, call);
                userCalls.set(userId, call.callId);
                userCalls.set(receiverId, call.callId);

                io.to(receiverId).emit(E.INCOMING_CALL, {
                    callId: call.callId,
                    chatId,
                    type,
                    caller: {
                        _id: userId,
                        name: caller?.name,
                        username: caller?.username,
                        avatar: caller?.avatar?.url || null,
                    },
                });

                reply({ ok: true, callId: call.callId });
            } catch (err) {
                console.error("CALL_USER error:", err.message);
                reply({ ok: false, reason: "error", message: "Could not start the call." });
            }
        });

        socket.on(E.CALL_ACCEPTED, ({ callId } = {}) => {
            const call = activeCalls.get(callId);

            if (!call || call.receiverId !== userId || call.acceptedAt) return;

            clearTimeout(call.timer);

            call.acceptedAt = Date.now();
            call.receiverSocket = socket.id;

            io.to(call.callerSocket).emit(E.CALL_ACCEPTED, { callId });

            // Close the ringing screen on the receiver's other tabs/devices
            socket.to(userId).emit(E.CALL_ENDED, { callId, reason: "answered_elsewhere" });
        });

        socket.on(E.CALL_REJECTED, ({ callId } = {}) => {
            const call = activeCalls.get(callId);

            if (!call || call.receiverId !== userId || call.acceptedAt) return;

            finishCall(io, call, "rejected", "rejected");
        });

        socket.on(E.CALL_ENDED, ({ callId } = {}) => {
            const call = getCallForUser(callId, userId);

            if (!call) return;

            if (call.acceptedAt) {
                return finishCall(io, call, "completed", "ended");
            }

            if (userId === call.callerId) {
                return finishCall(io, call, "cancelled", "cancelled");
            }

            finishCall(io, call, "rejected", "rejected");
        });

        // Mic / camera on-off so the other side can show it
        socket.on(E.CALL_MEDIA_STATE, ({ callId, audio, video } = {}) => {
            const call = getCallForUser(callId, userId);

            if (!call) return;

            io.to(otherPartyTarget(call, userId)).emit(E.CALL_MEDIA_STATE, {
                callId,
                audio: !!audio,
                video: !!video,
            });
        });

        // ---------- WebRTC signaling ----------
        socket.on(E.RTC_OFFER, ({ callId, offer } = {}) => {
            const call = getCallForUser(callId, userId);

            if (!call || !offer) return;

            io.to(otherPartyTarget(call, userId)).emit(E.RTC_OFFER, { callId, offer, from: userId });
        });

        socket.on(E.RTC_ANSWER, ({ callId, answer } = {}) => {
            const call = getCallForUser(callId, userId);

            if (!call || !answer) return;

            io.to(otherPartyTarget(call, userId)).emit(E.RTC_ANSWER, { callId, answer, from: userId });
        });

        // Back online after a dropped connection: carry on with the same call
        socket.on(E.CALL_RESUME, ({ callId } = {}, ack) => {
            const reply = toSafeAck(ack);
            const call = getCallForUser(callId, userId);

            if (!call || !call.acceptedAt) return reply({ ok: false });

            if (userId === call.callerId) call.callerSocket = socket.id;
            else call.receiverSocket = socket.id;

            if (call.dropTimers?.[userId]) {
                clearTimeout(call.dropTimers[userId]);
                delete call.dropTimers[userId];
            }

            io.to(otherPartyTarget(call, userId)).emit(E.CALL_PEER_RESUMED, { callId });

            reply({ ok: true });
        });

        socket.on(E.ICE_CANDIDATE, ({ callId, candidate } = {}) => {
            const call = getCallForUser(callId, userId);

            if (!call || !candidate) return;

            io.to(otherPartyTarget(call, userId)).emit(E.ICE_CANDIDATE, { callId, candidate, from: userId });
        });

        // ---------- Disconnect ----------
        socket.on(E.DISCONNECT, () => {
            const sockets = onlineUsers.get(userId);

            sockets?.delete(socket.id);

            if (sockets && sockets.size === 0) {
                onlineUsers.delete(userId);
                touchLastActive(userId);
            }

            broadcastOnlineUsers(io);

            // End the call if this socket was part of it (or the user is now fully offline)
            const callId = userCalls.get(userId);
            const call = callId && activeCalls.get(callId);

            if (call) {
                const wasInCall =
                    call.callerSocket === socket.id ||
                    call.receiverSocket === socket.id ||
                    !isOnline(userId);

                if (wasInCall) {
                    if (call.acceptedAt) {
                        // Don't hang up yet: give them time to come back (CALL_RESUME)
                        if (userId === call.callerId) call.callerSocket = null;
                        else call.receiverSocket = null;

                        call.dropTimers ||= {};
                        clearTimeout(call.dropTimers[userId]);
                        call.dropTimers[userId] = setTimeout(() => {
                            finishCall(io, call, "completed", "disconnected");
                        }, RECONNECT_GRACE_MS);

                        io.to(otherPartyTarget(call, userId)).emit(E.CALL_PEER_RECONNECTING, { callId: call.callId });
                    } else if (userId === call.callerId) {
                        finishCall(io, call, "cancelled", "cancelled");
                    } else {
                        finishCall(io, call, "missed", "no_answer");
                    }
                }
            }
        });
    });
};
