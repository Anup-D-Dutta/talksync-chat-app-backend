import { prisma } from "../../config/db.js";

// Includes the password hash: only used by login/register, never sent out
export const findByEmail = (email) =>
    prisma.user.findUnique({ where: { email: String(email).toLowerCase() } });

// Case-insensitive so "Admin" and "admin" can't both exist (impersonation)
export const findByUsername = (username) =>
    prisma.user.findFirst({ where: { username: { equals: String(username), mode: "insensitive" } } });

export const createUser = (data) =>
    prisma.user.create({ data: { ...data, email: String(data.email).toLowerCase() } });
