import asyncHandler from "../utils/asyncHandler.js";
import ApiError from "../utils/ApiError.js";
import { verifyToken } from "../utils/jwt.js";
import { prisma } from "../config/db.js";
import { USER_SAFE, isValidId, mapUser } from "../db/mappers.js";

export const protect = asyncHandler(async (req, res, next) => {
    let token;

    if (
        req.headers.authorization &&
        req.headers.authorization.startsWith("Bearer ")
    ) {
        token = req.headers.authorization.split(" ")[1];
    }

    if (!token) {
        throw new ApiError(401, "Access denied. No token provided.");
    }

    let decoded;

    try {
        decoded = verifyToken(token);
    } catch {
        throw new ApiError(401, "Session expired. Please log in again.");
    }

    const user = isValidId(decoded.userId)
        ? mapUser(await prisma.user.findUnique({ where: { id: decoded.userId }, select: USER_SAFE }))
        : null;

    if (!user) {
        throw new ApiError(401, "User not found.");
    }

    if (user.isBanned) {
        throw new ApiError(403, "Your account has been suspended.", "ACCOUNT_SUSPENDED");
    }

    req.user = user;

    next();
});

/**
 * Use AFTER protect. Only admins get through.
 * The role is read from the database on every request (never from the token),
 * so removing someone's admin role takes effect immediately.
 */
export const requireAdmin = (req, res, next) => {
    if (req.user?.role !== "ADMIN") {
        return next(new ApiError(403, "Admins only."));
    }

    next();
};
