import { Server } from "socket.io";
import { allowedOrigins } from "./env.js";
import { toClient } from "../db/serialize.js";

let io = null;

export const createSocketServer = (server) => {
    io = new Server(server, {
        cors: {
            origin: allowedOrigins,
            credentials: true,
        },
        // SECURITY: cap socket message size (WebRTC offers are ~10 KB)
        maxHttpBufferSize: 256 * 1024,
    });

    return io;
};

/**
 * Emit an event to every member of a chat through their personal
 * user rooms, so it reaches them even if that chat isn't open.
 */
export const emitToUsers = (userIds, event, payload) => {
    if (!io) return;

    const rooms = [...new Set(
        userIds.map((id) => (id?._id ?? id).toString())
    )];

    if (rooms.length) {
        io.to(rooms).emit(event, toClient(payload));
    }
};
