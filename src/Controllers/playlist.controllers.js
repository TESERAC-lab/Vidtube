import mongoose, { isValidObjectId } from 'mongoose';
import { Playlist } from '../Models/playlist.models.js';
import { Video } from '../Models/videos.models.js';
import { User } from '../Models/users.models.js';
import { apiError } from '../Utils/apiError.js';
import { apiResponse } from '../Utils/apiResponse.js';
import { asyncHandler } from '../Utils/asyncHandlers.js';

/**
 * Shared ownership guard used by playlist modification/deletion handlers.
 * Validates playlistId, loads the Playlist document, and verifies req.user owns it.
 */
const findOwnedPlaylistOrThrow = async (playlistId, userId, actionLabel) => {
  if (!isValidObjectId(playlistId)) {
    throw new apiError(400, 'Invalid playlistId');
  }

  const playlist = await Playlist.findById(playlistId);
  if (!playlist) {
    throw new apiError(404, 'Playlist not found');
  }

  if (playlist.owner?.toString() !== userId?.toString()) {
    throw new apiError(403, `You are not allowed to ${actionLabel} this playlist`);
  }

  return playlist;
};

/**
 * Shared helper for addVideoToPlaylist ($addToSet) and removeVideoFromPlaylist ($pull).
 */
const modifyPlaylistVideo = async ({
  playlistId,
  videoId,
  userId,
  operator,
  checkVideoExists,
  actionLabel,
}) => {
  if (!isValidObjectId(videoId)) {
    throw new apiError(400, 'Invalid videoId');
  }

  await findOwnedPlaylistOrThrow(playlistId, userId, actionLabel);

  if (checkVideoExists) {
    const videoExists = await Video.exists({ _id: videoId });
    if (!videoExists) {
      throw new apiError(404, 'Video not found');
    }
  }

  const updatedPlaylist = await Playlist.findByIdAndUpdate(
    playlistId,
    { [operator]: { videos: videoId } },
    { returnDocument: 'after' },
  );

  if (!updatedPlaylist) {
    throw new apiError(500, `Failed to ${actionLabel} playlist`);
  }

  return updatedPlaylist;
};

const createPlaylist = asyncHandler(async (req, res) => {
  const { name, description } = req.body || {};

  // 1. Validate required playlist fields
  if (!name?.trim() || !description?.trim()) {
    throw new apiError(400, 'Name and description are required');
  }

  // 2. Create the playlist owned by the authenticated user (videos starts as [])
  const playlist = await Playlist.create({
    name: name.trim(),
    description: description.trim(),
    owner: req.user?._id,
  });

  if (!playlist) {
    throw new apiError(500, 'Failed to create playlist');
  }

  return res.status(201).json(new apiResponse(201, playlist, 'Playlist created successfully'));
});

const getUserPlaylists = asyncHandler(async (req, res) => {
  const { userId } = req.params;

  // 1. Validate userId and confirm the user exists
  if (!isValidObjectId(userId)) {
    throw new apiError(400, 'Invalid userId');
  }

  const userExists = await User.exists({ _id: userId });
  if (!userExists) {
    throw new apiError(404, 'User not found');
  }

  // 2. Aggregate playlists for the user with video count and total views
  const playlists = await Playlist.aggregate([
    {
      $match: {
        owner: new mongoose.Types.ObjectId(userId),
      },
    },
    {
      $sort: { createdAt: -1 },
    },
    {
      $lookup: {
        from: 'videos',
        localField: 'videos',
        foreignField: '_id',
        as: 'videos',
        pipeline: [
          {
            $project: {
              thumbnail: 1,
              title: 1,
              duration: 1,
              views: 1,
              isPublished: 1,
            },
          },
        ],
      },
    },
    {
      $addFields: {
        totalVideos: { $size: '$videos' },
        totalViews: { $sum: '$videos.views' },
      },
    },
  ]);

  return res
    .status(200)
    .json(new apiResponse(200, playlists, 'User playlists fetched successfully'));
});

const getPlaylistById = asyncHandler(async (req, res) => {
  const { playlistId } = req.params;

  // 1. Validate playlistId format
  if (!isValidObjectId(playlistId)) {
    throw new apiError(400, 'Invalid playlistId');
  }

  // 2. Aggregate the playlist with populated videos (and each video's owner) + playlist owner
  const playlist = await Playlist.aggregate([
    {
      $match: {
        _id: new mongoose.Types.ObjectId(playlistId),
      },
    },
    {
      $lookup: {
        from: 'videos',
        localField: 'videos',
        foreignField: '_id',
        as: 'videos',
        pipeline: [
          {
            $match: { isPublished: true },
          },
          {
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
            $addFields: {
              owner: { $first: '$owner' },
            },
          },
        ],
      },
    },
    {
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
      $addFields: {
        totalVideos: { $size: '$videos' },
        totalViews: { $sum: '$videos.views' },
        owner: { $first: '$owner' },
      },
    },
  ]);

  if (!playlist?.length) {
    throw new apiError(404, 'Playlist not found');
  }

  return res.status(200).json(new apiResponse(200, playlist[0], 'Playlist fetched successfully'));
});

const addVideoToPlaylist = asyncHandler(async (req, res) => {
  const { playlistId, videoId } = req.params;

  // Use $addToSet so the same video is never added twice to the same playlist
  const updatedPlaylist = await modifyPlaylistVideo({
    playlistId,
    videoId,
    userId: req.user?._id,
    operator: '$addToSet',
    checkVideoExists: true,
    actionLabel: 'modify',
  });

  return res
    .status(200)
    .json(new apiResponse(200, updatedPlaylist, 'Video added to playlist successfully'));
});

const removeVideoFromPlaylist = asyncHandler(async (req, res) => {
  const { playlistId, videoId } = req.params;

  // Use $pull to remove videoId from the playlist's videos array
  const updatedPlaylist = await modifyPlaylistVideo({
    playlistId,
    videoId,
    userId: req.user?._id,
    operator: '$pull',
    checkVideoExists: false,
    actionLabel: 'modify',
  });

  return res
    .status(200)
    .json(new apiResponse(200, updatedPlaylist, 'Video removed from playlist successfully'));
});

const deletePlaylist = asyncHandler(async (req, res) => {
  const { playlistId } = req.params;

  // 1. Validate playlistId, existence, and ownership
  await findOwnedPlaylistOrThrow(playlistId, req.user?._id, 'delete');

  // 2. Delete the playlist document
  const deletedPlaylist = await Playlist.findByIdAndDelete(playlistId);
  if (!deletedPlaylist) {
    throw new apiError(500, 'Failed to delete playlist');
  }

  return res
    .status(200)
    .json(new apiResponse(200, { deletedPlaylistId: playlistId }, 'Playlist deleted successfully'));
});

const updatePlaylist = asyncHandler(async (req, res) => {
  const { playlistId } = req.params;
  const { name, description } = req.body || {};

  // 1. Validate playlistId, existence, and ownership
  await findOwnedPlaylistOrThrow(playlistId, req.user?._id, 'update');

  // 2. Require at least one non-empty field to update
  if (!name?.trim() && !description?.trim()) {
    throw new apiError(400, 'Name or description is required');
  }

  const updateFields = {};
  if (name?.trim()) updateFields.name = name.trim();
  if (description?.trim()) updateFields.description = description.trim();

  // 3. Apply partial update and return the updated playlist document
  const updatedPlaylist = await Playlist.findByIdAndUpdate(
    playlistId,
    { $set: updateFields },
    { returnDocument: 'after' },
  );

  if (!updatedPlaylist) {
    throw new apiError(500, 'Failed to update playlist');
  }

  return res
    .status(200)
    .json(new apiResponse(200, updatedPlaylist, 'Playlist updated successfully'));
});

export {
  createPlaylist,
  getUserPlaylists,
  getPlaylistById,
  addVideoToPlaylist,
  removeVideoFromPlaylist,
  deletePlaylist,
  updatePlaylist,
};
