import Joi from "joi";

export const registerSchema = Joi.object({
    name: Joi.string().trim().min(1).max(50).required(),

    // Only safe characters: no spaces, HTML or symbols that could be abused
    username: Joi.string()
        .trim()
        .pattern(/^[a-zA-Z0-9_.]{3,20}$/)
        .required()
        .messages({
            "string.pattern.base": "Username must be 3–20 characters: letters, numbers, _ or .",
        }),

    email: Joi.string().trim().lowercase().email().max(254).required(),

    // bcrypt only uses the first 72 bytes; also stops huge-password DoS
    password: Joi.string().min(6).max(72).required(),
});

export const loginSchema = Joi.object({
    email: Joi.string().trim().lowercase().email().max(254).required(),

    password: Joi.string().max(72).required(),
});
