import mongoose, { isValidObjectId } from 'mongoose';
import { Like } from '../Models/like.models.js';
import { Video } from '../Models/videos.models.js';
import { Comment } from '../Models/comment.models.js';
import { Tweet } from '../Models/tweet.models.js';
import { apiError } from '../Utils/apiError.js';
import { apiResponse } from '../Utils/apiResponse.js';
import { asyncHandler } from '../Utils/asyncHandlers.js';

/**
 * Toggles a like for a video, comment, or tweet by the authenticated user.
 */
const toggleLikeForTarget = async ({ Model, field, targetId, userId, label }) => {
  if (!isValidObjectId(targetId)) {
    throw new apiError(400, `Invalid ${label.toLowerCase()}Id`);
  }

  const targetExists = await Model.exists({ _id: targetId });
  if (!targetExists) {
    throw new apiError(404, `${label} not found`);
  }

  const filter = { [field]: targetId, likedBy: userId };
  const existingLike = await Like.findOneAndDelete(filter);

  if (existingLike) {
    return { isLiked: false, message: `${label} unliked successfully` };
  }

  await Like.create(filter);
  return { isLiked: true, message: `${label} liked successfully` };
};

const toggleVideoLike = asyncHandler(async (req, res) => {
  const { videoId } = req.params;
  const { isLiked, message } = await toggleLikeForTarget({
    Model: Video,
    field: 'video',
    targetId: videoId,
    userId: req.user?._id,
    label: 'Video',
  });

  return res.status(200).json(new apiResponse(200, { isLiked }, message));
});

const toggleCommentLike = asyncHandler(async (req, res) => {
  const { commentId } = req.params;
  const { isLiked, message } = await toggleLikeForTarget({
    Model: Comment,
    field: 'comment',
    targetId: commentId,
    userId: req.user?._id,
    label: 'Comment',
  });

  return res.status(200).json(new apiResponse(200, { isLiked }, message));
});

const toggleTweetLike = asyncHandler(async (req, res) => {
  const { tweetId } = req.params;
  const { isLiked, message } = await toggleLikeForTarget({
    Model: Tweet,
    field: 'tweet',
    targetId: tweetId,
    userId: req.user?._id,
    label: 'Tweet',
  });

  return res.status(200).json(new apiResponse(200, { isLiked }, message));
});

const getLikedVideos = asyncHandler(async (req, res) => {
  if (!isValidObjectId(req.user?._id)) {
    throw new apiError(401, 'Unauthorized');
  }

  const likedVideos = await Like.aggregate([
    {
      $match: {
        likedBy: new mongoose.Types.ObjectId(req.user._id),
        video: { $exists: true, $ne: null },
      },
    },
    {
      $sort: { createdAt: -1 },
    },
    {
      $lookup: {
        from: 'videos',
        localField: 'video',
        foreignField: '_id',
        as: 'likedVideo',
        pipeline: [
          {
            $lookup: {
              from: 'users',
              localField: 'owner',
              foreignField: '_id',
              as: 'owner',
              pipeline: [
                {
                  $project: {
                    fullname: 1,
                    username: 1,
                    avatar: 1,
                  },
                },
              ],
            },
          },
          {
            $addFields: {
              owner: { $first: '$owner' },
            },
          },
        ],
      },
    },
    {
      $unwind: '$likedVideo',
    },
    {
      $replaceRoot: { newRoot: '$likedVideo' },
    },
  ]);

  return res
    .status(200)
    .json(new apiResponse(200, likedVideos, 'Liked videos fetched successfully'));
});

export { toggleVideoLike, toggleCommentLike, toggleTweetLike, getLikedVideos };
