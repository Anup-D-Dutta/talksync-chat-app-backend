import mongoose from "mongoose";

const { Schema, model } = mongoose;

const friendSchema = new Schema(
    {
        sender: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        receiver: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },

        status: {
            type: String,
            enum: [
                "pending",
                "accepted",
                "rejected",
                "blocked",
            ],
            default: "pending",
        },
    },
    {
        timestamps: true,
    }
);

// Prevent duplicate friend requests
friendSchema.index(
    {
        sender: 1,
        receiver: 1,
    },
    {
        unique: true,
    }
);

export const Friend = model(
    "Friend",
    friendSchema
);