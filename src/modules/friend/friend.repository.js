import * as userRepository from "../users/user.repository.js";

/** Friends with their public profile */
export const findFriends = (userId) => userRepository.findFriends(userId);
