import mongoose, { isValidObjectId } from 'mongoose';
import { Like } from '../Models/like.models.js';
import { apiError } from '../Utils/apiError.js';
import { apiResponse } from '../Utils/apiResponse.js';
import { asyncHandler } from '../Utils/asyncHandlers.js';

const toggleVideoLike = asyncHandler(async (req, res) => {
  const { videoId } = req.params;
  // TODO: toggle like on video
});

const toggleCommentLike = asyncHandler(async (req, res) => {
  const { commentId } = req.params;
  // TODO: toggle like on comment
});

const toggleTweetLike = asyncHandler(async (req, res) => {
  const { tweetId } = req.params;
  // TODO: toggle like on tweet
});

const getLikedVideos = asyncHandler(async (req, res) => {
  // TODO: get all liked videos
});

export { toggleVideoLike, toggleCommentLike, toggleTweetLike, getLikedVideos };
