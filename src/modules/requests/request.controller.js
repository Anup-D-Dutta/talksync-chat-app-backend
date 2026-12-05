import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";
import * as service from "./request.service.js";

export const sendRequest = asyncHandler(async (req, res) => {
    const request = await service.sendRequest(req.user._id, req.body.receiverId);

    res.status(201).json(new ApiResponse(201, "Friend request sent.", request));
});

export const acceptRequest = asyncHandler(async (req, res) => {
    const request = await service.acceptRequest(req.user._id, req.params.id);

    res.json(new ApiResponse(200, "Friend request accepted.", request));
});

export const rejectRequest = asyncHandler(async (req, res) => {
    const request = await service.rejectRequest(req.user._id, req.params.id);

    res.json(new ApiResponse(200, "Friend request rejected.", request));
});

export const getPendingRequests = asyncHandler(async (req, res) => {
    const requests = await service.getPendingRequests(req.user._id);

    res.json(new ApiResponse(200, "Pending requests fetched successfully.", requests));
});

export const getPendingRequestCount = asyncHandler(async (req, res) => {
    const count = await service.getPendingRequestCount(req.user._id);

    res.json(new ApiResponse(200, "Notification count fetched.", { count }));
});
