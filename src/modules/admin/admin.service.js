import ApiError from "../../utils/ApiError.js";
import { prisma, Prisma } from "../../config/db.js";
import { USER_BRIEF, isValidId, mapUser } from "../../db/mappers.js";
import { getOnlineUserIds, disconnectUser } from "../../sockets/chat.socket.js";
import { emitToUsers } from "../../config/socket.js";

const DAY = 24 * 60 * 60 * 1000;
const RANGES = [7, 30, 90];
const CALL_TYPES = ["videoCall", "audioCall"];

const ADMIN_USER_FIELDS = {
    id: true, name: true, username: true, email: true, avatar: true,
    role: true, isBanned: true, bannedAt: true, createdAt: true, lastActiveAt: true,
};

/* Helpers */

const safeTimeZone = (tz) => {
    try {
        if (typeof tz !== "string" || tz.length > 64) return "UTC";
        new Intl.DateTimeFormat("en-US", { timeZone: tz });
        return tz;
    } catch {
        return "UTC";
    }
};

const dayKey = (date, timeZone) =>
    new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);

const pctChange = (current, previous) => {
    if (!previous) return current ? 100 : 0;
    return Math.round(((current - previous) / previous) * 100);
};

const assertId = (id, label = "user") => {
    if (!isValidId(id)) throw new ApiError(400, `Invalid ${label} id.`);
};

const num = (v) => Number(v ?? 0);

// Prisma stores DateTime as UTC "timestamp without time zone"; shift it into the viewer's zone
const localTime = (tz) => Prisma.sql`(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz})`;

// A JS Date as a UTC "timestamp without time zone" (independent of the DB session's time zone)
const utc = (d) => Prisma.sql`(${d.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;

const IS_CALL = Prisma.sql`"type"::text IN ('videoCall', 'audioCall')`;

/* Platform stats */

export const getStats = async ({ range, tz } = {}) => {
    const days = RANGES.includes(Number(range)) ? Number(range) : 7;
    const timezone = safeTimeZone(tz);

    const now = new Date();
    const start = new Date(now.getTime() - days * DAY);
    const prevStart = new Date(now.getTime() - 2 * days * DAY);

    const buckets = [];
    for (let i = days - 1; i >= 0; i--) buckets.push(dayKey(new Date(now.getTime() - i * DAY), timezone));

    const online = getOnlineUserIds();
    const local = localTime(timezone);

    const [
        totalUsers,
        admins,
        banned,
        curUsers,
        prevUsers,
        signupsByDay,
        periods,
        byDay,
        callRows,
        heatRows,
        topSenders,
        chatsTotal,
        groups,
        friendshipRows,
        pendingRequests,
        recentSignups,
        activeByLastSeen,
    ] = await Promise.all([
        prisma.user.count(),
        prisma.user.count({ where: { role: "ADMIN" } }),
        prisma.user.count({ where: { isBanned: true } }),
        prisma.user.count({ where: { createdAt: { gte: start } } }),
        prisma.user.count({ where: { createdAt: { gte: prevStart, lt: start } } }),

        prisma.$queryRaw`
            SELECT to_char(${local}, 'YYYY-MM-DD') AS day, COUNT(*)::int AS count
            FROM "User" WHERE "createdAt" >= ${utc(start)} GROUP BY 1`,

        prisma.$queryRaw`
            SELECT CASE WHEN "createdAt" >= ${utc(start)} THEN 'cur' ELSE 'prev' END AS period,
                   COUNT(*) FILTER (WHERE NOT (${IS_CALL}))::int AS messages,
                   COUNT(*) FILTER (WHERE ${IS_CALL})::int AS calls,
                   COALESCE(SUM("callDuration") FILTER (WHERE ${IS_CALL}), 0)::int AS "talkTime",
                   array_agg(DISTINCT "senderId"::text) AS senders
            FROM "Message" WHERE "createdAt" >= ${utc(prevStart)} AND "isDeleted" = false
            GROUP BY 1`,

        prisma.$queryRaw`
            SELECT to_char(${local}, 'YYYY-MM-DD') AS day,
                   COUNT(*) FILTER (WHERE NOT (${IS_CALL}))::int AS messages,
                   COUNT(*) FILTER (WHERE ${IS_CALL})::int AS calls,
                   COUNT(DISTINCT "senderId")::int AS active
            FROM "Message" WHERE "createdAt" >= ${utc(start)} AND "isDeleted" = false
            GROUP BY 1`,

        prisma.$queryRaw`
            SELECT "type"::text AS type, "callStatus"::text AS status,
                   COUNT(*)::int AS count, COALESCE(MAX("callDuration"), 0)::int AS longest
            FROM "Message" WHERE "createdAt" >= ${utc(start)} AND ${IS_CALL} AND "isDeleted" = false
            GROUP BY 1, 2`,

        prisma.$queryRaw`
            SELECT EXTRACT(ISODOW FROM ${local})::int AS dow, EXTRACT(HOUR FROM ${local})::int AS hour,
                   COUNT(*)::int AS count
            FROM "Message" WHERE "createdAt" >= ${utc(start)} AND NOT (${IS_CALL}) AND "isDeleted" = false
            GROUP BY 1, 2`,

        prisma.message.groupBy({
            by: ["senderId"],
            where: { createdAt: { gte: start }, isDeleted: false, type: { notIn: CALL_TYPES } },
            _count: { _all: true },
            orderBy: { _count: { senderId: "desc" } },
            take: 5,
        }),

        prisma.chat.count(),
        prisma.chat.count({ where: { isGroupChat: true } }),
        prisma.friendship.count(),
        prisma.friendRequest.count({ where: { status: "PENDING" } }),
        prisma.user.findMany({ orderBy: { createdAt: "desc" }, take: 6, select: ADMIN_USER_FIELDS }),
        prisma.user.findMany({ where: { lastActiveAt: { gte: start } }, select: { id: true } }),
    ]);

    const emptyMsg = { messages: 0, calls: 0, talkTime: 0, senders: [] };
    const curMsg = periods.find((p) => p.period === "cur") || emptyMsg;
    const prevMsg = periods.find((p) => p.period === "prev") || emptyMsg;
    curMsg.senders ||= [];
    prevMsg.senders ||= [];

    // Active = sent something OR was online in the period
    const activeSet = new Set([
        ...curMsg.senders.map(String),
        ...activeByLastSeen.map((u) => u.id),
        ...online,
    ]);

    /* Series */
    const signupMap = new Map(signupsByDay.map((d) => [d.day, num(d.count)]));
    const msgMap = new Map(byDay.map((d) => [d.day, d]));

    const series = buckets.map((date) => ({
        date,
        signups: signupMap.get(date) || 0,
        messages: num(msgMap.get(date)?.messages),
        calls: num(msgMap.get(date)?.calls),
        active: num(msgMap.get(date)?.active),
    }));

    /* Calls */
    const calls = { total: 0, video: 0, audio: 0, completed: 0, missed: 0, rejected: 0, cancelled: 0, longest: 0, talkTime: num(curMsg.talkTime) };
    for (const c of callRows) {
        const count = num(c.count);
        calls.total += count;
        calls[c.type === "audioCall" ? "audio" : "video"] += count;
        if (c.status && calls[c.status] !== undefined) calls[c.status] += count;
        calls.longest = Math.max(calls.longest, num(c.longest));
    }

    /* Heatmap Mon..Sun x 24h (ISODOW: 1 = Monday) */
    const heatmap = Array.from({ length: 7 }, () => Array(24).fill(0));
    for (const cell of heatRows) {
        heatmap[num(cell.dow) - 1][num(cell.hour)] = num(cell.count);
    }

    /* Top users */
    const topDocs = await prisma.user.findMany({
        where: { id: { in: topSenders.map((t) => t.senderId) } },
        select: ADMIN_USER_FIELDS,
    });
    const topById = new Map(topDocs.map((u) => [u.id, u]));

    const topUsers = topSenders
        .map((t) => {
            const u = topById.get(t.senderId);
            return u ? { ...mapUser(u), messages: t._count._all, online: online.has(u.id) } : null;
        })
        .filter(Boolean);

    const curMessages = num(curMsg.messages);

    return {
        range: days,
        timezone,
        generatedAt: now,

        overview: {
            totalUsers,
            newUsers: curUsers,
            onlineNow: online.size,
            activeUsers: activeSet.size,
            messages: curMessages,
            calls: num(curMsg.calls),
            talkTime: num(curMsg.talkTime),
            chats: chatsTotal,
            groups,
            // each friendship is stored once per direction
            friendships: Math.round(friendshipRows / 2),
            pendingRequests,
            admins,
            banned,
            messagesPerActiveUser: activeSet.size ? Math.round((curMessages / activeSet.size) * 10) / 10 : 0,
            trends: {
                newUsers: pctChange(curUsers, prevUsers),
                messages: pctChange(curMessages, num(prevMsg.messages)),
                calls: pctChange(num(curMsg.calls), num(prevMsg.calls)),
                activeUsers: pctChange(curMsg.senders.length, prevMsg.senders.length),
            },
        },

        series,
        calls,
        heatmap,
        topUsers,
        recentSignups: recentSignups.map((u) => ({ ...mapUser(u), online: online.has(u.id) })),
    };
};

/* Users */

const SORTS = {
    newest: [{ createdAt: "desc" }],
    oldest: [{ createdAt: "asc" }],
    name: [{ name: "asc" }],
    active: [{ lastActiveAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
};

export const listUsers = async ({ search = "", status = "all", sort = "newest", page = 1, limit = 20 } = {}) => {
    const online = getOnlineUserIds();

    const pageNum = Math.max(1, Math.min(10000, parseInt(page, 10) || 1));
    const perPage = Math.max(5, Math.min(50, parseInt(limit, 10) || 20));

    const where = {};

    const q = String(search || "").trim().slice(0, 50);

    if (q) {
        where.OR = ["name", "username", "email"].map((f) => ({ [f]: { contains: q, mode: "insensitive" } }));
    }

    if (status === "banned") where.isBanned = true;
    if (status === "admins") where.role = "ADMIN";
    if (status === "new") where.createdAt = { gte: new Date(Date.now() - 7 * DAY) };
    if (status === "online") where.id = { in: [...online].filter((id) => isValidId(id)) };

    const [total, users] = await Promise.all([
        prisma.user.count({ where }),
        prisma.user.findMany({
            where,
            orderBy: SORTS[sort] || SORTS.newest,
            skip: (pageNum - 1) * perPage,
            take: perPage,
            select: { ...ADMIN_USER_FIELDS, _count: { select: { friends: true } } },
        }),
    ]);

    const counts = await prisma.message.groupBy({
        by: ["senderId"],
        where: { senderId: { in: users.map((u) => u.id) }, isDeleted: false, type: { notIn: CALL_TYPES } },
        _count: { _all: true },
    });

    const countById = new Map(counts.map((c) => [c.senderId, c._count._all]));

    return {
        users: users.map(({ _count, ...u }) => ({
            ...mapUser(u),
            friendsCount: _count.friends,
            messagesSent: countById.get(u.id) || 0,
            online: online.has(u.id),
        })),
        total,
        page: pageNum,
        pages: Math.max(1, Math.ceil(total / perPage)),
        limit: perPage,
    };
};

const mapAudit = (a) => ({
    _id: a.id,
    action: a.action,
    note: a.note,
    createdAt: a.createdAt,
    admin: a.admin ? mapUser(a.admin) : a.adminId,
    target: a.target ? mapUser(a.target) : a.targetId,
});

export const getUser = async (id) => {
    assertId(id);

    const user = await prisma.user.findUnique({
        where: { id },
        select: { ...ADMIN_USER_FIELDS, bio: true, _count: { select: { friends: true } } },
    });

    if (!user) throw new ApiError(404, "User not found.");

    const since = new Date(Date.now() - 14 * DAY);

    const [msgStats, chats, groups, requestsSent, requestsReceived, daily, history] = await Promise.all([
        prisma.$queryRaw`
            SELECT COUNT(*) FILTER (WHERE NOT (${IS_CALL}))::int AS messages,
                   COUNT(*) FILTER (WHERE ${IS_CALL})::int AS calls,
                   COALESCE(SUM("callDuration") FILTER (WHERE ${IS_CALL}), 0)::int AS "talkTime",
                   MAX("createdAt") AS "lastMessageAt"
            FROM "Message" WHERE "senderId" = ${id}::uuid AND "isDeleted" = false`,
        prisma.chatMember.count({ where: { userId: id } }),
        prisma.chatMember.count({ where: { userId: id, chat: { isGroupChat: true } } }),
        prisma.friendRequest.count({ where: { senderId: id, status: "PENDING" } }),
        prisma.friendRequest.count({ where: { receiverId: id, status: "PENDING" } }),
        prisma.$queryRaw`
            SELECT to_char("createdAt", 'YYYY-MM-DD') AS day, COUNT(*)::int AS count
            FROM "Message" WHERE "senderId" = ${id}::uuid AND "createdAt" >= ${utc(since)} AND NOT (${IS_CALL})
            GROUP BY 1`,
        prisma.auditLog.findMany({
            where: { targetId: id },
            orderBy: { createdAt: "desc" },
            take: 10,
            include: { admin: { select: { id: true, name: true, username: true } } },
        }),
    ]);

    const dailyMap = new Map(daily.map((d) => [d.day, num(d.count)]));
    const activity = [];
    for (let i = 13; i >= 0; i--) {
        const key = dayKey(new Date(Date.now() - i * DAY), "UTC");
        activity.push(dailyMap.get(key) || 0);
    }

    const { _count, ...rest } = user;
    const m = msgStats[0] || {};

    return {
        ...mapUser(rest),
        online: getOnlineUserIds().has(String(id)),
        friendsCount: _count.friends,
        stats: {
            messagesSent: num(m.messages),
            callsMade: num(m.calls),
            talkTime: num(m.talkTime),
            lastMessageAt: m.lastMessageAt || null,
            chats,
            groups,
            requestsSent,
            requestsReceived,
        },
        activity,
        history: history.map(mapAudit),
    };
};

/* Admin actions */

const cleanNote = (note) => (typeof note === "string" ? note.trim().slice(0, 300) : "");

export const setBan = async (adminId, id, banned, note) => {
    assertId(id);

    if (typeof banned !== "boolean") {
        throw new ApiError(400, "\"banned\" must be true or false.");
    }

    if (String(adminId) === String(id)) {
        throw new ApiError(400, "You can't ban yourself.");
    }

    const target = await prisma.user.findUnique({ where: { id }, select: { role: true, isBanned: true } });

    if (!target) throw new ApiError(404, "User not found.");

    if (banned && target.role === "ADMIN") {
        throw new ApiError(400, "Remove this user's admin role before banning them.");
    }

    if (target.isBanned === banned) {
        return mapUser(await prisma.user.findUnique({ where: { id }, select: ADMIN_USER_FIELDS }));
    }

    const updated = mapUser(await prisma.user.update({
        where: { id },
        data: { isBanned: banned, bannedAt: banned ? new Date() : null },
        select: ADMIN_USER_FIELDS,
    }));

    await prisma.auditLog.create({ data: {
        adminId: String(adminId),
        action: banned ? "BAN_USER" : "UNBAN_USER",
        targetId: id,
        note: cleanNote(note),
    } });

    // Kick them out immediately (open tabs, calls)
    if (banned) disconnectUser(id);

    return updated;
};

export const setRole = async (adminId, id, role, note) => {
    assertId(id);

    if (!["USER", "ADMIN"].includes(role)) {
        throw new ApiError(400, "Role must be USER or ADMIN.");
    }

    if (String(adminId) === String(id)) {
        throw new ApiError(400, "You can't change your own role. Ask another admin.");
    }

    const target = await prisma.user.findUnique({ where: { id }, select: { role: true, isBanned: true } });

    if (!target) throw new ApiError(404, "User not found.");

    if (role === "ADMIN" && target.isBanned) {
        throw new ApiError(400, "Unban this user before making them an admin.");
    }

    if (target.role === role) {
        return mapUser(await prisma.user.findUnique({ where: { id }, select: ADMIN_USER_FIELDS }));
    }

    const updated = mapUser(await prisma.user.update({
        where: { id },
        data: { role },
        select: ADMIN_USER_FIELDS,
    }));

    await prisma.auditLog.create({ data: {
        adminId: String(adminId),
        action: role === "ADMIN" ? "MAKE_ADMIN" : "REMOVE_ADMIN",
        targetId: id,
        note: cleanNote(note),
    } });

    // Their app shows/hides the Admin tab right away
    emitToUsers([id], "account_updated", { role });

    return updated;
};

export const getAuditLog = async () => {
    const logs = await prisma.auditLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 50,
        include: { admin: { select: USER_BRIEF }, target: { select: USER_BRIEF } },
    });

    return logs.map(mapAudit);
};
