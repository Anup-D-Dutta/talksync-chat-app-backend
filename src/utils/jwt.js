import jwt from "jsonwebtoken";
import { ENV } from "../config/env.js";

export const generateToken = (userId) => {
    return jwt.sign(
        { userId: userId.toString() },
        ENV.JWT_SECRET,
        {
            algorithm: "HS256",
            expiresIn: "7d",
        }
    );
};

// SECURITY: pin the algorithm so forged tokens (e.g. "alg": "none") are rejected
export const verifyToken = (token) => {
    return jwt.verify(token, ENV.JWT_SECRET, { algorithms: ["HS256"] });
};
