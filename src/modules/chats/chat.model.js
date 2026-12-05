import mongoose from "mongoose";

const chatSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            trim: true,
        },

        isGroupChat: {
            type: Boolean,
            default: false,
        },

        members: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User",
                required: true,
            },
        ],

        admin: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
        },

        avatar: {
            public_id: String,
            url: String,
        },

        lastMessage: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Message",
        },
    },
    {
        timestamps: true,
    }
);

export const Chat = mongoose.model("Chat", chatSchema);