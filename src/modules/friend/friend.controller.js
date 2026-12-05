import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";
import * as service from "./friend.service.js";

export const getFriends = asyncHandler(async (req, res) => {
    const friends = await service.getFriends(req.user._id);

    res.json(new ApiResponse(200, "Friends fetched successfully.", friends));
});
