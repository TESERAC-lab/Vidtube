import mongoose, { isValidObjectId } from 'mongoose';
import { User } from '../Models/users.models.js';
import { Subscription } from '../Models/subscription.models.js';
import { apiError } from '../Utils/apiError.js';
import { apiResponse } from '../Utils/apiResponse.js';
import { asyncHandler } from '../Utils/asyncHandlers.js';

const toggleSubscription = asyncHandler(async (req, res) => {
  const { channelId } = req.params;
  // TODO: toggle subscription
});

const getUserChannelSubscribers = asyncHandler(async (req, res) => {
  const { channelId } = req.params;
  // TODO: return subscriber list of a channel
});

const getSubscribedChannels = asyncHandler(async (req, res) => {
  const { subscriberId } = req.params;
  // TODO: return channel list to which user has subscribed
});

export { toggleSubscription, getUserChannelSubscribers, getSubscribedChannels };
