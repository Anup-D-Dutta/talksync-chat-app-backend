import bcrypt from "bcrypt";

import * as repository from "./auth.repository.js";

import ApiError from "../../utils/ApiError.js";
import { generateToken } from "../../utils/jwt.js";
import * as userRepository from "../users/user.repository.js";

// Real bcrypt hash of a random value, generated once at startup
const DUMMY_HASH = bcrypt.hashSync(Math.random().toString(36), 12);

export const register = async (body) => {
    const {
        name,
        username,
        email,
        password,
    } = body;

    const emailExists = await repository.findByEmail(email);

    if (emailExists)
        throw new ApiError(400, "Email already exists");

    const usernameExists = await repository.findByUsername(username);

    if (usernameExists)
        throw new ApiError(400, "Username already exists");

    const hashedPassword = await bcrypt.hash(password, 12);

    const user = await repository.createUser({
        name,
        username,
        email,
        password: hashedPassword,
    });

    const token = generateToken(user.id);

    return {
        user: await userRepository.findById(user.id), // no password
        token,
    };
};

export const login = async ({ email, password }) => {
    const user = await repository.findByEmail(email);

    // Compare against a dummy hash when the user doesn't exist, so the
    // response time doesn't reveal which emails are registered.
    const matched = await bcrypt.compare(
        password,
        user?.password || DUMMY_HASH
    );

    if (!user)
        throw new ApiError(401, "Invalid email or password");

    if (!matched)
        throw new ApiError(401, "Invalid email or password");

    if (user.isBanned)
        throw new ApiError(403, "Your account has been suspended. Contact support.", "ACCOUNT_SUSPENDED");

    const token = generateToken(user.id);

    return {
        user: await userRepository.findById(user.id), // no password
        token,
    };
};
