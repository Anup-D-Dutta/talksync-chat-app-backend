import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
        },

        username: {
            type: String,
            required: true,
            unique: true,
            trim: true,
        },

        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
        },

        password: {
            type: String,
            required: true,
            minlength: 6,
        },

        avatar: {
            public_id: String,
            url: String,
        },

        bio: {
            type: String,
            default: "",
        },
        
        friends: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "User",
            }
        ],

        role: {
            type: String,
            enum: ["USER", "ADMIN"],
            default: "USER",
        },

        // Chats this user pinned to the top of their list (max 5)
        pinnedChats: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: "Chat",
            },
        ],

        // Set by admins. Banned users can't log in or connect.
        isBanned: {
            type: Boolean,
            default: false,
            index: true,
        },

        bannedAt: {
            type: Date,
            default: null,
        },

        // Updated when the user connects/disconnects (for "last seen" + active users)
        lastActiveAt: {
            type: Date,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

// SECURITY: never send password hashes (or internal fields) to the client,
// even if a query forgets to exclude them.
const hideSecrets = {
    transform(doc, ret) {
        delete ret.password;
        delete ret.__v;
        return ret;
    },
};

userSchema.set("toJSON", hideSecrets);
userSchema.set("toObject", hideSecrets);

export const User = mongoose.model("User", userSchema);