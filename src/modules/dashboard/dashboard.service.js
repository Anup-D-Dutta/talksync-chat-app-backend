import mongoose from "mongoose";

import { Chat } from "../chats/chat.model.js";
import { Message } from "../messages/message.model.js";
import { User } from "../users/user.model.js";
import { Request } from "../requests/request.model.js";
import { getOnlineUserIds } from "../../sockets/chat.socket.js";

const DAY = 24 * 60 * 60 * 1000;
const RANGES = [7, 30, 90];
const CALL_TYPES = ["videoCall", "audioCall"];
const PUBLIC_USER_FIELDS = "name username avatar";

// Emoji detector (pictographs + flags)
const EMOJI_RE = /(\p{Extended_Pictographic}(‍\p{Extended_Pictographic})*️?|[\u{1F1E6}-\u{1F1FF}]{2})/gu;

/** Only accept real IANA time zones (e.g. "Asia/Kolkata") */
const safeTimeZone = (tz) => {
    try {
        if (typeof tz !== "string" || tz.length > 64) return "UTC";
        new Intl.DateTimeFormat("en-US", { timeZone: tz });
        return tz;
    } catch {
        return "UTC";
    }
};

/** "YYYY-MM-DD" for a date in a time zone */
const dayKey = (date, timeZone) =>
    new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(date);

const pctChange = (current, previous) => {
    if (!previous) return current ? 100 : 0;
    return Math.round(((current - previous) / previous) * 100);
};

export const getDashboard = async (userId, { range, tz } = {}) => {

    const days = RANGES.includes(Number(range)) ? Number(range) : 7;
    const timezone = safeTimeZone(tz);

    const me = new mongoose.Types.ObjectId(String(userId));
    const now = new Date();

    // Day buckets for the chart, oldest → newest, in the user's time zone
    const buckets = [];
    for (let i = days - 1; i >= 0; i--) {
        buckets.push(dayKey(new Date(now.getTime() - i * DAY), timezone));
    }

    const rangeStart = new Date(now.getTime() - days * DAY);
    const prevStart = new Date(now.getTime() - 2 * days * DAY);
    const yearStart = new Date(now.getTime() - 366 * DAY);

    const [user, chats] = await Promise.all([
        User.findById(me).select("name username avatar createdAt friends").lean(),
        Chat.find({ members: me })
            .select("_id isGroupChat name avatar members")
            .populate("members", PUBLIC_USER_FIELDS)
            .lean(),
    ]);

    const chatIds = chats.map((c) => c._id);
    const isMine = { $eq: ["$sender", me] };
    const isCall = { $in: ["$type", CALL_TYPES] };
    const isText = { $not: [{ $in: ["$type", CALL_TYPES] }] };

    const [
        periodFacet,
        allTime,
        unread,
        pendingReceived,
        pendingSent,
        recent,
        sentTexts,
        streakDays,
    ] = await Promise.all([

        // Everything in the current + previous period, in one pass
        Message.aggregate([
            {
                $match: {
                    chat: { $in: chatIds },
                    isDeleted: false,
                    createdAt: { $gte: prevStart },
                },
            },
            {
                $facet: {

                    periods: [
                        {
                            $group: {
                                _id: { $cond: [{ $gte: ["$createdAt", rangeStart] }, "cur", "prev"] },
                                sent: { $sum: { $cond: [{ $and: [isMine, isText] }, 1, 0] } },
                                received: { $sum: { $cond: [{ $and: [{ $not: [isMine] }, isText] }, 1, 0] } },
                                calls: { $sum: { $cond: [isCall, 1, 0] } },
                                talkTime: { $sum: { $cond: [isCall, { $ifNull: ["$call.duration", 0] }, 0] } },
                            },
                        },
                    ],

                    byDay: [
                        { $match: { createdAt: { $gte: rangeStart } } },
                        {
                            $group: {
                                _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone } },
                                sent: { $sum: { $cond: [{ $and: [isMine, isText] }, 1, 0] } },
                                received: { $sum: { $cond: [{ $and: [{ $not: [isMine] }, isText] }, 1, 0] } },
                                calls: { $sum: { $cond: [isCall, 1, 0] } },
                            },
                        },
                    ],

                    heatmap: [
                        { $match: { createdAt: { $gte: rangeStart }, sender: me, type: { $nin: CALL_TYPES } } },
                        {
                            $group: {
                                _id: {
                                    dow: { $dayOfWeek: { date: "$createdAt", timezone } }, // 1 = Sunday
                                    hour: { $hour: { date: "$createdAt", timezone } },
                                },
                                count: { $sum: 1 },
                            },
                        },
                    ],

                    perChat: [
                        { $match: { createdAt: { $gte: rangeStart } } },
                        {
                            $group: {
                                _id: "$chat",
                                messages: { $sum: { $cond: [isText, 1, 0] } },
                                sent: { $sum: { $cond: [{ $and: [isMine, isText] }, 1, 0] } },
                                calls: { $sum: { $cond: [isCall, 1, 0] } },
                                talkTime: { $sum: { $cond: [isCall, { $ifNull: ["$call.duration", 0] }, 0] } },
                                lastAt: { $max: "$createdAt" },
                            },
                        },
                        { $sort: { messages: -1, calls: -1 } },
                        { $limit: 6 },
                    ],

                    calls: [
                        { $match: { createdAt: { $gte: rangeStart }, type: { $in: CALL_TYPES } } },
                        {
                            $group: {
                                _id: { type: "$type", status: "$call.status", outgoing: isMine },
                                count: { $sum: 1 },
                                duration: { $sum: { $ifNull: ["$call.duration", 0] } },
                                longest: { $max: { $ifNull: ["$call.duration", 0] } },
                            },
                        },
                    ],
                },
            },
        ]),

        // All-time totals
        Message.aggregate([
            { $match: { chat: { $in: chatIds }, isDeleted: false } },
            {
                $group: {
                    _id: null,
                    sent: { $sum: { $cond: [{ $and: [isMine, isText] }, 1, 0] } },
                    received: { $sum: { $cond: [{ $and: [{ $not: [isMine] }, isText] }, 1, 0] } },
                    calls: { $sum: { $cond: [isCall, 1, 0] } },
                    talkTime: { $sum: { $cond: [isCall, { $ifNull: ["$call.duration", 0] }, 0] } },
                },
            },
        ]),

        Message.countDocuments({
            chat: { $in: chatIds },
            isDeleted: false,
            sender: { $ne: me },
            readBy: { $ne: me },
        }),

        Request.countDocuments({ receiver: me, status: "PENDING" }),
        Request.countDocuments({ sender: me, status: "PENDING" }),

        // Latest messages from other people
        Message.find({
            chat: { $in: chatIds },
            isDeleted: false,
            sender: { $ne: me },
        })
            .sort({ createdAt: -1 })
            .limit(6)
            .select("chat sender content type call createdAt readBy")
            .populate("sender", PUBLIC_USER_FIELDS)
            .lean(),

        // My recent texts (for emoji stats)
        Message.find({
            sender: me,
            isDeleted: false,
            type: { $nin: CALL_TYPES },
            createdAt: { $gte: rangeStart },
        })
            .sort({ createdAt: -1 })
            .limit(3000)
            .select("content")
            .lean(),

        // Days I sent at least one message (for the streak)
        Message.aggregate([
            { $match: { sender: me, createdAt: { $gte: yearStart } } },
            { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone } } } },
        ]),
    ]);

    const facet = periodFacet[0] || {};

    /* ---------- Totals & trends ---------- */

    const period = (id) =>
        facet.periods?.find((p) => p._id === id) || { sent: 0, received: 0, calls: 0, talkTime: 0 };

    const cur = period("cur");
    const prev = period("prev");
    const totals = allTime[0] || { sent: 0, received: 0, calls: 0, talkTime: 0 };

    /* ---------- Activity series ---------- */

    const dayMap = new Map((facet.byDay || []).map((d) => [d._id, d]));

    const activity = buckets.map((date) => {
        const d = dayMap.get(date);
        return {
            date,
            sent: d?.sent || 0,
            received: d?.received || 0,
            calls: d?.calls || 0,
        };
    });

    /* ---------- Heatmap 7 x 24 (Mon..Sun) ---------- */

    const heatmap = Array.from({ length: 7 }, () => Array(24).fill(0));

    for (const cell of facet.heatmap || []) {
        const mondayFirst = (cell._id.dow + 5) % 7; // Mongo: 1=Sun … 7=Sat → 0=Mon … 6=Sun
        heatmap[mondayFirst][cell._id.hour] = cell.count;
    }

    /* ---------- Calls breakdown ---------- */

    const callSummary = {
        total: 0,
        video: 0,
        audio: 0,
        outgoing: 0,
        incoming: 0,
        completed: 0,
        missed: 0,     // calls I didn't pick up
        unanswered: 0, // my calls nobody picked up
        declined: 0,
        talkTime: 0,
        longest: 0,
    };

    for (const c of facet.calls || []) {

        const { type, status, outgoing } = c._id;

        callSummary.total += c.count;
        callSummary[type === "audioCall" ? "audio" : "video"] += c.count;
        callSummary[outgoing ? "outgoing" : "incoming"] += c.count;
        callSummary.talkTime += c.duration;
        callSummary.longest = Math.max(callSummary.longest, c.longest);

        if (status === "completed") callSummary.completed += c.count;
        else if (status === "rejected") callSummary.declined += c.count;
        else if (outgoing) callSummary.unanswered += c.count;           // missed/cancelled by me
        else callSummary.missed += c.count;                              // I missed it
    }

    callSummary.averageDuration = callSummary.completed
        ? Math.round(callSummary.talkTime / callSummary.completed)
        : 0;

    /* ---------- Top contacts ---------- */

    const online = getOnlineUserIds();
    const chatById = new Map(chats.map((c) => [String(c._id), c]));
    const myId = String(me);

    const topContacts = (facet.perChat || [])
        .map((row) => {

            const chat = chatById.get(String(row._id));

            if (!chat) return null;

            const other = chat.isGroupChat
                ? null
                : chat.members.find((m) => String(m._id) !== myId);

            if (!chat.isGroupChat && !other) return null;

            return {
                chatId: chat._id,
                isGroup: chat.isGroupChat,
                user: other || null,
                name: chat.isGroupChat ? chat.name : other.name,
                avatar: chat.isGroupChat ? chat.avatar?.url : other.avatar?.url,
                online: other ? online.has(String(other._id)) : false,
                messages: row.messages,
                sent: row.sent,
                received: row.messages - row.sent,
                calls: row.calls,
                talkTime: row.talkTime,
                lastAt: row.lastAt,
            };
        })
        .filter(Boolean)
        .slice(0, 5);

    /* ---------- Recent messages ---------- */

    const recentMessages = recent.map((m) => {
        const chat = chatById.get(String(m.chat));
        return {
            _id: m._id,
            chatId: m.chat,
            chatName: chat?.isGroupChat ? chat.name : null,
            sender: m.sender,
            type: m.type,
            call: m.call,
            content: CALL_TYPES.includes(m.type) ? "" : (m.content || "").slice(0, 140),
            unread: !m.readBy?.some((r) => String(r) === myId),
            createdAt: m.createdAt,
        };
    });

    /* ---------- Emojis ---------- */

    const emojiCounts = new Map();

    for (const { content } of sentTexts) {
        for (const match of (content || "").match(EMOJI_RE) || []) {
            emojiCounts.set(match, (emojiCounts.get(match) || 0) + 1);
        }
    }

    const topEmojis = [...emojiCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([emoji, count]) => ({ emoji, count }));

    /* ---------- Streak ---------- */

    const activeDays = new Set(streakDays.map((d) => d._id));

    let streak = 0;
    let cursor = now.getTime();

    // A streak isn't broken until today ends
    if (!activeDays.has(dayKey(new Date(cursor), timezone))) cursor -= DAY;

    while (activeDays.has(dayKey(new Date(cursor), timezone))) {
        streak += 1;
        cursor -= DAY;
    }

    let bestStreak = 0;
    let run = 0;
    for (let i = 365; i >= 0; i--) {
        if (activeDays.has(dayKey(new Date(now.getTime() - i * DAY), timezone))) {
            run += 1;
            bestStreak = Math.max(bestStreak, run);
        } else {
            run = 0;
        }
    }

    /* ---------- Insights ---------- */

    const busiest = activity.reduce(
        (best, d) => (d.sent + d.received > best.total ? { date: d.date, total: d.sent + d.received } : best),
        { date: null, total: 0 }
    );

    let peak = { day: null, hour: null, count: 0 };
    heatmap.forEach((row, day) =>
        row.forEach((count, hour) => {
            if (count > peak.count) peak = { day, hour, count };
        })
    );

    const friendIds = (user?.friends || []).map(String);

    return {
        range: days,
        timezone,
        generatedAt: now,

        profile: {
            name: user?.name,
            username: user?.username,
            avatar: user?.avatar?.url || null,
            memberSince: user?.createdAt,
        },

        overview: {
            messagesSent: cur.sent,
            messagesReceived: cur.received,
            calls: cur.calls,
            talkTime: cur.talkTime,
            trends: {
                messagesSent: pctChange(cur.sent, prev.sent),
                messagesReceived: pctChange(cur.received, prev.received),
                calls: pctChange(cur.calls, prev.calls),
                talkTime: pctChange(cur.talkTime, prev.talkTime),
            },
            friends: friendIds.length,
            friendsOnline: friendIds.filter((id) => online.has(id)).length,
            chats: chats.length,
            groups: chats.filter((c) => c.isGroupChat).length,
            unread,
            pendingRequests: pendingReceived,
            sentRequests: pendingSent,
        },

        allTime: totals,
        activity,
        heatmap,
        calls: callSummary,
        topContacts,
        recentMessages,
        topEmojis,

        streak: {
            current: streak,
            best: bestStreak,
            activeToday: activeDays.has(dayKey(now, timezone)),
        },

        insights: {
            busiestDay: busiest.date ? busiest : null,
            peakTime: peak.count ? peak : null,
            averagePerDay: Math.round(((cur.sent + cur.received) / days) * 10) / 10,
            replyRatio: cur.received ? Math.round((cur.sent / cur.received) * 100) / 100 : null,
        },
    };
};
