import mongoose, { isValidObjectId } from 'mongoose';
import { Comment } from '../Models/comment.models.js';
import { Video } from '../Models/videos.models.js';
import { Like } from '../Models/like.models.js';
import { apiError } from '../Utils/apiError.js';
import { apiResponse } from '../Utils/apiResponse.js';
import { asyncHandler } from '../Utils/asyncHandlers.js';

/**
 * Shared ownership guard used by updateComment and deleteComment.
 * Validates commentId, confirms the comment exists, and verifies req.user owns it.
 */
const findOwnedCommentOrThrow = async (commentId, userId, actionLabel) => {
  if (!isValidObjectId(commentId)) {
    throw new apiError(400, 'Invalid commentId');
  }

  const comment = await Comment.findById(commentId);
  if (!comment) {
    throw new apiError(404, 'Comment not found');
  }

  if (comment.owner?.toString() !== userId?.toString()) {
    throw new apiError(403, `You are not allowed to ${actionLabel} this comment`);
  }

  return comment;
};

const getVideoComments = asyncHandler(async (req, res) => {
  const { videoId } = req.params;
  const { page = 1, limit = 10 } = req.query;

  // 1. Validate videoId format and verify the target video exists
  if (!isValidObjectId(videoId)) {
    throw new apiError(400, 'Invalid videoId');
  }

  const videoExists = await Video.exists({ _id: videoId });
  if (!videoExists) {
    throw new apiError(404, 'Video not found');
  }

  // 2. Build an unawaited aggregate pipeline so mongoose-aggregate-paginate-v2 can paginate it
  const commentsAggregate = Comment.aggregate([
    {
      // Convert videoId string to ObjectId because $match in aggregation does not auto-cast
      $match: {
        video: new mongoose.Types.ObjectId(videoId),
      },
    },
    {
      // Sort newest comments first
      $sort: { createdAt: -1 },
    },
    {
      // Join the comment author's basic public profile fields
      $lookup: {
        from: 'users',
        localField: 'owner',
        foreignField: '_id',
        as: 'owner',
        pipeline: [
          {
            $project: {
              username: 1,
              fullname: 1,
              avatar: 1,
            },
          },
        ],
      },
    },
    {
      // Join likes for each comment to compute likesCount and isLiked
      $lookup: {
        from: 'likes',
        localField: '_id',
        foreignField: 'comment',
        as: 'likes',
      },
    },
    {
      $addFields: {
        owner: { $first: '$owner' },
        likesCount: { $size: '$likes' },
        isLiked: {
          $in: [req.user?._id, '$likes.likedBy'],
        },
      },
    },
    {
      // Strip the raw likes array from the final response
      $project: {
        likes: 0,
      },
    },
  ]);

  // 3. Execute paginated query (clamp page and limit to >= 1)
  const pageNumber = Math.max(1, parseInt(page, 10) || 1);
  const limitNumber = Math.max(1, parseInt(limit, 10) || 10);

  const comments = await Comment.aggregatePaginate(commentsAggregate, {
    page: pageNumber,
    limit: limitNumber,
  });

  return res.status(200).json(new apiResponse(200, comments, 'Comments fetched successfully'));
});

const addComment = asyncHandler(async (req, res) => {
  const { videoId } = req.params;
  const { content } = req.body || {};

  // 1. Validate videoId and non-empty comment content
  if (!isValidObjectId(videoId)) {
    throw new apiError(400, 'Invalid videoId');
  }

  if (!content?.trim()) {
    throw new apiError(400, 'Comment content is required');
  }

  // 2. Make sure the target video exists before attaching a comment to it
  const videoExists = await Video.exists({ _id: videoId });
  if (!videoExists) {
    throw new apiError(404, 'Video not found');
  }

  // 3. Create the comment owned by the authenticated user
  const comment = await Comment.create({
    content: content.trim(),
    video: videoId,
    owner: req.user?._id,
  });

  if (!comment) {
    throw new apiError(500, 'Failed to add comment');
  }

  return res.status(201).json(new apiResponse(201, comment, 'Comment added successfully'));
});

const updateComment = asyncHandler(async (req, res) => {
  const { commentId } = req.params;
  const { content } = req.body || {};

  // 1. Validate commentId, existence, and ownership
  await findOwnedCommentOrThrow(commentId, req.user?._id, 'update');

  // 2. Validate replacement content
  if (!content?.trim()) {
    throw new apiError(400, 'Comment content is required');
  }

  // 3. Update the comment and return the updated document (returnDocument: 'after')
  const updatedComment = await Comment.findByIdAndUpdate(
    commentId,
    {
      $set: {
        content: content.trim(),
      },
    },
    { returnDocument: 'after' },
  );

  if (!updatedComment) {
    throw new apiError(500, 'Failed to update comment');
  }

  return res.status(200).json(new apiResponse(200, updatedComment, 'Comment updated successfully'));
});

const deleteComment = asyncHandler(async (req, res) => {
  const { commentId } = req.params;

  // 1. Validate commentId, existence, and ownership
  await findOwnedCommentOrThrow(commentId, req.user?._id, 'delete');

  // 2. Delete the comment document
  const deletedComment = await Comment.findByIdAndDelete(commentId);
  if (!deletedComment) {
    throw new apiError(500, 'Failed to delete comment');
  }

  // 3. Clean up any likes tied to this deleted comment
  await Like.deleteMany({ comment: commentId });

  return res
    .status(200)
    .json(new apiResponse(200, { deletedCommentId: commentId }, 'Comment deleted successfully'));
});

export { getVideoComments, addComment, updateComment, deleteComment };
