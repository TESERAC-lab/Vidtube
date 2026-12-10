import mongoose, { isValidObjectId } from 'mongoose';
import { User } from '../Models/users.models.js';
import { Subscription } from '../Models/subscription.models.js';
import { apiError } from '../Utils/apiError.js';
import { apiResponse } from '../Utils/apiResponse.js';
import { asyncHandler } from '../Utils/asyncHandlers.js';

/**
 * Shared aggregation helper to fetch either:
 * - all subscribers of a channel (matchField: 'channel', lookupField: 'subscriber')
 * - all channels a user subscribed to (matchField: 'subscriber', lookupField: 'channel')
 */
const fetchSubscriptionUsers = async ({ matchField, targetId, lookupField }) => {
  return Subscription.aggregate([
    {
      // Step 1: Filter subscriptions matching the target ObjectId
      // Note: Aggregation does not auto-cast strings like .find(), so we convert targetId to ObjectId
      $match: {
        [matchField]: new mongoose.Types.ObjectId(targetId),
      },
    },
    {
      // Step 2: Sort newest subscriptions first
      $sort: { createdAt: -1 },
    },
    {
      // Step 3: Join with the 'users' collection to get basic profile info for the related user
      $lookup: {
        from: 'users',
        localField: lookupField,
        foreignField: '_id',
        as: 'user',
        pipeline: [
          {
            // Project only public fields (never leak password or refreshToken)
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
      // Step 4: Flatten the 1-element 'user' array (also drops entries if that user was deleted)
      $unwind: '$user',
    },
    {
      // Step 5: Shape each result cleanly with user info + when they subscribed
      $project: {
        _id: '$user._id',
        username: '$user.username',
        fullname: '$user.fullname',
        avatar: '$user.avatar',
        subscribedAt: '$createdAt',
      },
    },
  ]);
};

const toggleSubscription = asyncHandler(async (req, res) => {
  const { channelId } = req.params;

  // 1. Validate that channelId is a properly formatted MongoDB ObjectId
  if (!isValidObjectId(channelId)) {
    throw new apiError(400, 'Invalid channelId');
  }

  // 2. Prevent a user from subscribing to their own channel
  if (channelId === req.user?._id?.toString()) {
    throw new apiError(400, 'You cannot subscribe to your own channel');
  }

  // 3. Make sure the target channel (User document) actually exists in the DB
  const channelExists = await User.exists({ _id: channelId });
  if (!channelExists) {
    throw new apiError(404, 'Channel not found');
  }

  // 4. Identify the subscription pair: logged-in user (subscriber) -> target channel (channel)
  const filter = {
    subscriber: req.user?._id,
    channel: channelId,
  };

  // 5. Try deleting an existing subscription in one query:
  //    - If found and deleted -> user was already subscribed, so this toggles to unsubscribed
  //    - If null -> user was not subscribed yet, so create a new Subscription document
  const existingSubscription = await Subscription.findOneAndDelete(filter);

  if (existingSubscription) {
    return res
      .status(200)
      .json(new apiResponse(200, { subscribed: false }, 'Unsubscribed successfully'));
  }

  await Subscription.create(filter);

  return res
    .status(200)
    .json(new apiResponse(200, { subscribed: true }, 'Subscribed successfully'));
});

const getUserChannelSubscribers = asyncHandler(async (req, res) => {
  const { channelId } = req.params;

  // 1. Validate channelId format
  if (!isValidObjectId(channelId)) {
    throw new apiError(400, 'Invalid channelId');
  }

  // 2. Verify the channel user exists before querying subscribers
  const channelExists = await User.exists({ _id: channelId });
  if (!channelExists) {
    throw new apiError(404, 'Channel not found');
  }

  // 3. Find all subscriptions where channel == channelId and look up each 'subscriber' user
  const subscribers = await fetchSubscriptionUsers({
    matchField: 'channel',
    targetId: channelId,
    lookupField: 'subscriber',
  });

  return res
    .status(200)
    .json(new apiResponse(200, subscribers, 'Channel subscribers fetched successfully'));
});

const getSubscribedChannels = asyncHandler(async (req, res) => {
  const { subscriberId } = req.params;

  // 1. Validate subscriberId format
  if (!isValidObjectId(subscriberId)) {
    throw new apiError(400, 'Invalid subscriberId');
  }

  // 2. Verify the subscriber user exists
  const subscriberExists = await User.exists({ _id: subscriberId });
  if (!subscriberExists) {
    throw new apiError(404, 'Subscriber not found');
  }

  // 3. Find all subscriptions where subscriber == subscriberId and look up each 'channel' user
  const subscribedChannels = await fetchSubscriptionUsers({
    matchField: 'subscriber',
    targetId: subscriberId,
    lookupField: 'channel',
  });

  return res
    .status(200)
    .json(
      new apiResponse(200, subscribedChannels, 'Subscribed channels fetched successfully'),
    );
});

export { toggleSubscription, getUserChannelSubscribers, getSubscribedChannels };
