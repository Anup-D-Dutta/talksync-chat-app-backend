import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";
import * as service from "./status.service.js";

export const getFeed = asyncHandler(async (req, res) => {
    res.json(new ApiResponse(200, "Statuses fetched.", await service.getFeed(req.user._id)));
});

export const createText = asyncHandler(async (req, res) => {
    res.status(201).json(new ApiResponse(201, "Status posted.", await service.createTextStatus(req.user._id, req.body)));
});

export const createImage = asyncHandler(async (req, res) => {
    res.status(201).json(new ApiResponse(201, "Status posted.", await service.createImageStatus(req.user._id, req.file, req.body || {})));
});

export const markViewed = asyncHandler(async (req, res) => {
    res.json(new ApiResponse(200, "Viewed.", await service.markViewed(req.user._id, req.params.id)));
});

export const getViewers = asyncHandler(async (req, res) => {
    res.json(new ApiResponse(200, "Viewers fetched.", await service.getViewers(req.user._id, req.params.id)));
});

export const remove = asyncHandler(async (req, res) => {
    res.json(new ApiResponse(200, "Status deleted.", await service.deleteStatus(req.user._id, req.params.id)));
});
