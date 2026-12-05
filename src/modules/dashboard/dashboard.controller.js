import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";
import * as service from "./dashboard.service.js";

/**
 * GET /api/dashboard?range=7|30|90&tz=Asia/Kolkata
 */
export const getDashboard = asyncHandler(async (req, res) => {

    const data = await service.getDashboard(req.user._id, {
        range: req.query.range,
        tz: req.query.tz,
    });

    res.json(new ApiResponse(200, "Dashboard fetched.", data));

});
