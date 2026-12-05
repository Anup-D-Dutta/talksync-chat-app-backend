import "dotenv/config";
import http from "http";

import app from "./app.js";
import connectDB, { prisma } from "./config/db.js";
import { createSocketServer } from "./config/socket.js";
import { registerChatEvents } from "./sockets/chat.socket.js";
import { deleteExpiredStatuses } from "./modules/status/status.service.js";

await connectDB();

const server = http.createServer(app);

const io = createSocketServer(server);

// Register all socket events
registerChatEvents(io);

// Statuses expire after 24 hours. MongoDB removed them by itself (TTL index);
// with PostgreSQL we clean them up every 10 minutes.
const cleanStatuses = () => deleteExpiredStatuses().catch((err) => console.error("Status cleanup failed:", err.message));
cleanStatuses();
setInterval(cleanStatuses, 10 * 60 * 1000).unref();

const PORT = process.env.PORT || 5000;

server.listen(PORT, () => {
    console.log(`🚀 Server running on port ${PORT}`);
});

const shutdown = async () => {
    server.close();
    await prisma.$disconnect().catch(() => { });
    process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
