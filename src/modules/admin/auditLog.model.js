import mongoose from "mongoose";

/** Record of every admin action (who did what to whom, and when) */
const auditLogSchema = new mongoose.Schema(
    {
        admin: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        action: {
            type: String,
            enum: ["BAN_USER", "UNBAN_USER", "MAKE_ADMIN", "REMOVE_ADMIN"],
            required: true,
        },
        target: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        note: { type: String, default: "", maxlength: 300 },
    },
    { timestamps: { createdAt: true, updatedAt: false } }
);

auditLogSchema.index({ createdAt: -1 });

export const AuditLog = mongoose.model("AuditLog", auditLogSchema);
