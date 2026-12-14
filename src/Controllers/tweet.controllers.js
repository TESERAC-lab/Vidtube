import { isValidObjectId } from 'mongoose';
import { Tweet } from '../Models/tweet.models.js';
import { apiError } from '../Utils/apiError.js';
import { apiResponse } from '../Utils/apiResponse.js';
import { asyncHandler } from '../Utils/asyncHandlers.js';

const createTweet = asyncHandler(async (req, res) => {
  const { content } = req.body || {};
  if (!content?.trim()) {
    throw new apiError(400, 'Tweet content is required');
  }
  const tweet = await Tweet.create({
    content: content.trim(),
    owner: req.user?._id,
  });

  if (!tweet) {
    throw new apiError(500, 'Failed to create tweet');
  }

  return res.status(201).json(new apiResponse(201, tweet, 'Tweet created successfully'));
});

const getUserTweets = asyncHandler(async (req, res) => {
  const { userId } = req.params;
  if (!isValidObjectId(userId)) {
    throw new apiError(400, 'Invalid userId');
  }

  const tweets = await Tweet.find({ owner: userId })
    .populate('owner', 'username fullname avatar')
    .sort({ createdAt: -1 });

  return res.status(200).json(new apiResponse(200, tweets, 'Tweets fetched successfully'));
});

const updateTweet = asyncHandler(async (req, res) => {
   const { tweetId } = req.params;
   const { content } = req.body || {};

   if (!isValidObjectId(tweetId)) {
     throw new apiError(400, 'Invalid tweetId');
   }

   if (!content?.trim()) {
     throw new apiError(400, 'Tweet content is required');
   }

   const tweet = await Tweet.findById(tweetId);
   if (!tweet) {
     throw new apiError(404, 'Tweet not found');
   }

   if (tweet.owner?.toString() !== req.user?._id.toString()) {
     throw new apiError(403, 'You are not allowed to update this tweet');
   }

   const updatedTweet = await Tweet.findByIdAndUpdate(
     tweetId,
     {
       $set: {
         content: content.trim(),
       },
     },
     { returnDocument: 'after' },
   );

   if (!updatedTweet) {
     throw new apiError(500, 'Failed to update tweet');
   }

   return res.status(200).json(new apiResponse(200, updatedTweet, 'Tweet updated successfully'));
});

const deleteTweet = asyncHandler(async (req, res) => {
  const { tweetId } = req.params;

  if (!isValidObjectId(tweetId)) {
    throw new apiError(400, 'Invalid tweetId');
  }

  const tweet = await Tweet.findById(tweetId);
  if (!tweet) {
    throw new apiError(404, 'Tweet not found');
  }

  if (tweet.owner?.toString() !== req.user?._id.toString()) {
    throw new apiError(403, 'You are not allowed to delete this tweet');
  }

  const deletedTweet = await Tweet.findByIdAndDelete(tweetId);
  if (!deletedTweet) {
    throw new apiError(500, 'Failed to delete tweet');
  }

  return res
    .status(200)
    .json(new apiResponse(200, { deletedTweetId: tweetId }, 'Tweet deleted successfully'));
});

export { createTweet, getUserTweets, updateTweet, deleteTweet };
