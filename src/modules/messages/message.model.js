import mongoose from "mongoose";

const { Schema, model } = mongoose;

const messageSchema = new Schema(
    {
        chat: {
            type: Schema.Types.ObjectId,
            ref: "Chat",
            required: true,
            index: true,
        },

        sender: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        // NEW
        type: {
            type: String,
            enum: [
                "text",
                "image",
                "video",
                "audio",
                "file",
                "videoCall",
                "audioCall",
            ],
            default: "text",
        },

        content: {
            type: String,
            trim: true,
            default: "",
        },

        attachments: [
            {
                public_id: String,
                url: String,
                name: String,
                size: Number,      // bytes
                duration: Number,  // seconds (voice messages)
                width: Number,     // pixels (images)
                height: Number,
                type: {
                    type: String,
                    enum: [
                        "image",
                        "video",
                        "audio",
                        "file",
                    ],
                },
            },
        ],

        // NEW
        call: {
            status: {
                type: String,
                enum: [
                    "completed",
                    "missed",
                    "rejected",
                    "cancelled",
                ],
                default: null,
            },

            duration: {
                type: Number,
                default: 0, // seconds
            },
        },

        replyTo: {
            type: Schema.Types.ObjectId,
            ref: "Message",
            default: null,
        },

        readBy: [
            {
                type: Schema.Types.ObjectId,
                ref: "User",
            },
        ],

        // Emoji reactions: one per user
        reactions: [
            {
                _id: false,
                user: {
                    type: Schema.Types.ObjectId,
                    ref: "User",
                    required: true,
                },
                emoji: {
                    type: String,
                    required: true,
                    maxlength: 16,
                },
            },
        ],

        isEdited: {
            type: Boolean,
            default: false,
        },

        isDeleted: {
            type: Boolean,
            default: false,
        },
    },
    {
        timestamps: true,
    }
);

messageSchema.index({
    chat: 1,
    createdAt: -1,
});

export const Message = model(
    "Message",
    messageSchema
);