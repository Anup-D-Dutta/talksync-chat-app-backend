import { toClient } from "../db/serialize.js";

export default class ApiResponse {
    constructor(
        statusCode,
        message,
        data = null
    ) {
        this.success = true;
        this.statusCode = statusCode;
        this.message = message;
        // Never leaks password hashes; keeps `_id` for the frontend
        this.data = toClient(data);
    }
}
