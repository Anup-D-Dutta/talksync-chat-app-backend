/**
 * Validate req.body with a Joi schema.
 * Unknown fields are removed and the cleaned values replace req.body,
 * so only expected data reaches the database.
 */
export const validate = (schema) => {
    return (req, res, next) => {
        const { error, value } = schema.validate(req.body ?? {}, {
            abortEarly: true,
            stripUnknown: true,
            convert: true,
        });

        if (error) {
            return res.status(400).json({
                success: false,
                message: error.details[0].message.replace(/"/g, ""),
            });
        }

        req.body = value;

        next();
    };
};
