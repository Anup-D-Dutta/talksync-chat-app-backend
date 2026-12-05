import * as repository from "./friend.repository.js";

export const getFriends = async (userId) => {
    const friends = await repository.findFriends(userId);

    return [...friends].sort((a, b) =>
        (a.name || "").localeCompare(b.name || "")
    );
};
