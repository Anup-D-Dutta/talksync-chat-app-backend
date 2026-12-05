// Socket setup lives in src/server.js + src/config/socket.js.
// This file is kept only so older imports don't break.
export { registerChatEvents as setupSocketEvents } from "./chat.socket.js";
