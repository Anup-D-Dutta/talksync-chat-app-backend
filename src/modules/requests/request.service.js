import { isValidId } from "../../db/mappers.js";
import * as repository from "./request.repository.js";
import ApiError from "../../utils/ApiError.js";
import * as chatService from "../chats/chat.service.js";
import * as userRepository from "../users/user.repository.js";
import { emitToUsers } from "../../config/socket.js";
import { SOCKET_EVENTS } from "../../sockets/events.js";

export const sendRequest = async (senderId, receiverId) => {
    if (!receiverId || !isValidId(receiverId)) {
        throw new ApiError(400, "A valid receiverId is required.");
    }

    if (senderId.toString() === receiverId.toString()) {
        throw new ApiError(400, "You cannot send request to yourself.");
    }

    const [receiver, sender] = await Promise.all([
        userRepository.findById(receiverId),
        userRepository.findById(senderId),
    ]);

    if (!receiver) {
        throw new ApiError(404, "User not found.");
    }

    if (sender.friends?.some(id => id.toString() === receiverId.toString())) {
        throw new ApiError(400, "You are already friends.");
    }

    const exists = await repository.findRequest(senderId, receiverId);

    if (exists) {
        throw new ApiError(400, "Request already sent.");
    }

    const reverse = await repository.findRequest(receiverId, senderId);

    if (reverse) {
        throw new ApiError(
            400,
            "This user already sent you a request. Check your notifications."
        );
    }

    const request = await repository.createRequest({
        sender: senderId,
        receiver: receiverId,
    });

    emitToUsers([receiverId], SOCKET_EVENTS.NEW_REQUEST, {
        requestId: request._id,
        sender: {
            _id: sender._id,
            name: sender.name,
            username: sender.username,
            avatar: sender.avatar,
        },
    });

    return request;
};

export const acceptRequest = async (userId, requestId) => {
    if (!isValidId(requestId)) {
        throw new ApiError(400, "Invalid request id.");
    }

    const request = await repository.findById(requestId);

    if (!request) {
        throw new ApiError(404, "Friend request not found.");
    }

    if (request.receiver.toString() !== userId.toString()) {
        throw new ApiError(403, "You are not allowed to accept this request.");
    }

    await userRepository.addFriend(request.sender, request.receiver);

    const chat = await chatService.createPrivateChat(
        request.sender,
        request.receiver
    );

    await repository.deleteById(requestId);

    // Let both users refresh their chat lists in real time
    emitToUsers(
        [request.sender, request.receiver],
        SOCKET_EVENTS.REQUEST_ACCEPTED,
        { chatId: chat._id }
    );

    return chat;
};

export const rejectRequest = async (userId, requestId) => {
    const request = await repository.findById(requestId);

    if (!request) {
        throw new ApiError(404, "Friend request not found.");
    }

    if (request.receiver.toString() !== userId.toString()) {
        throw new ApiError(403, "You are not authorized to reject this request.");
    }

    await repository.deleteById(requestId);

    return { success: true };
};

export const getPendingRequests = async (userId) => {
    return repository.getPendingRequests(userId);
};

export const getPendingRequestCount = async (userId) => {
    return repository.countPendingRequests(userId);
};
