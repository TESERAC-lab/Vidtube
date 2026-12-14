import mongoose, { isValidObjectId } from 'mongoose';
import { Video } from '../Models/videos.models.js';
import { User } from '../Models/users.models.js';
import { Like } from '../Models/like.models.js';
import { Comment } from '../Models/comment.models.js';
import { apiError } from '../Utils/apiError.js';
import { apiResponse } from '../Utils/apiResponse.js';
import { asyncHandler } from '../Utils/asyncHandlers.js';
import { uploadOnCloudinary, deleteFromCloudinary } from '../Utils/cloudinary.js';

/**
 * Extracts the Cloudinary public_id from a stored Cloudinary asset URL
 * (e.g. "https://res.cloudinary.com/demo/video/upload/v1234/sample.mp4" -> "sample").
 */
const extractPublicIdFromUrl = (url) => {
  if (!url || typeof url !== 'string') return null;
  const uploadMarker = '/upload/';
  const uploadIndex = url.indexOf(uploadMarker);
  if (uploadIndex === -1) return null;

  // Slice after "/upload/", strip optional version segment "v12345/", and remove file extension
  const afterUpload = url.slice(uploadIndex + uploadMarker.length).replace(/^v\d+\//, '');
  const lastDot = afterUpload.lastIndexOf('.');
  return lastDot === -1 ? afterUpload : afterUpload.slice(0, lastDot);
};

/**
 * Shared ownership guard used by updateVideo, deleteVideo, and togglePublishStatus.
 * Validates the videoId, loads the Video document, and ensures req.user owns it.
 */
const findOwnedVideoOrThrow = async (videoId, userId, actionLabel) => {
  if (!isValidObjectId(videoId)) {
    throw new apiError(400, 'Invalid videoId');
  }

  const video = await Video.findById(videoId);
  if (!video) {
    throw new apiError(404, 'Video not found');
  }

  if (video.owner?.toString() !== userId?.toString()) {
    throw new apiError(403, `You are not allowed to ${actionLabel} this video`);
  }

  return video;
};

const getAllVideos = asyncHandler(async (req, res) => {
  const { page = 1, limit = 10, query, sortBy, sortType, userId } = req.query;

  // 1. Build the MongoDB $match filter dynamically based on optional query parameters
  const matchFilter = {};

  // Only validate userId when it is actually provided (it is optional in GET /videos)
  if (userId) {
    if (!isValidObjectId(userId)) {
      throw new apiError(400, 'Invalid userId');
    }
    matchFilter.owner = new mongoose.Types.ObjectId(userId);
  }

  // Show unpublished videos only if the requester is filtering for their own channel;
  // otherwise restrict public listings to published videos only
  const isRequestingOwnVideos = userId && userId === req.user?._id?.toString();
  if (!isRequestingOwnVideos) {
    matchFilter.isPublished = true;
  }

  // Case-insensitive search across title and description (escaping regex special characters)
  if (query?.trim()) {
    const escapedQuery = query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    matchFilter.$or = [
      { title: { $regex: escapedQuery, $options: 'i' } },
      { description: { $regex: escapedQuery, $options: 'i' } },
    ];
  }

  // 2. Whitelist sortable fields so invalid query values fall back safely to createdAt
  const allowedSortFields = new Set(['createdAt', 'views', 'duration', 'title']);
  const sortField = allowedSortFields.has(sortBy) ? sortBy : 'createdAt';
  const sortDirection = sortType === 'asc' ? 1 : -1;

  // 3. Create (do NOT await) the Mongoose Aggregate so aggregatePaginate can paginate it
  const videoAggregate = Video.aggregate([
    { $match: matchFilter },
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
    {
      $sort: {
        [sortField]: sortDirection,
      },
    },
  ]);

  // 4. Execute paginated aggregation using mongoose-aggregate-paginate-v2
  const pageNumber = Math.max(1, parseInt(page, 10) || 1);
  const limitNumber = Math.max(1, parseInt(limit, 10) || 10);

  const videos = await Video.aggregatePaginate(videoAggregate, {
    page: pageNumber,
    limit: limitNumber,
  });

  return res.status(200).json(new apiResponse(200, videos, 'Videos fetched successfully'));
});

const publishAVideo = asyncHandler(async (req, res) => {
  const { title, description } = req.body || {};

  // 1. Validate required text fields
  if (!title?.trim() || !description?.trim()) {
    throw new apiError(400, 'Title and description are required');
  }

  // 2. Extract local temp file paths placed by Multer (upload.fields)
  const videoLocalPath = req.files?.videoFile?.[0]?.path;
  const thumbnailLocalPath = req.files?.thumbnail?.[0]?.path;

  if (!videoLocalPath || !thumbnailLocalPath) {
    throw new apiError(400, 'Video file and thumbnail are required');
  }

  // 3. Upload both assets to Cloudinary (uploadOnCloudinary cleans up local temp files in finally)
  const videoFile = await uploadOnCloudinary(videoLocalPath);
  if (!videoFile?.url) {
    throw new apiError(500, 'Failed to upload video file');
  }

  const thumbnail = await uploadOnCloudinary(thumbnailLocalPath);
  if (!thumbnail?.url) {
    // Clean up the already-uploaded video so we don't leave an orphan on Cloudinary
    await deleteFromCloudinary(videoFile.public_id, 'video');
    throw new apiError(500, 'Failed to upload thumbnail');
  }

  // 4. Persist the Video document in MongoDB; if DB save fails, roll back Cloudinary uploads
  try {
    const video = await Video.create({
      videoFile: videoFile.url,
      thumbnail: thumbnail.url,
      title: title.trim(),
      description: description.trim(),
      duration: videoFile.duration ?? 0, // Cloudinary returns duration (in seconds) for video uploads
      owner: req.user?._id,
      isPublished: true,
    });

    return res.status(201).json(new apiResponse(201, video, 'Video published successfully'));
  } catch (error) {
    await deleteFromCloudinary(videoFile.public_id, 'video');
    await deleteFromCloudinary(thumbnail.public_id, 'image');
    throw new apiError(500, error?.message || 'Failed to publish video');
  }
});

const getVideoById = asyncHandler(async (req, res) => {
  const { videoId } = req.params;

  // 1. Validate ObjectId format
  if (!isValidObjectId(videoId)) {
    throw new apiError(400, 'Invalid videoId');
  }

  // 2. Check that the video exists and is visible to the requester
  const existingVideo = await Video.findById(videoId).select('isPublished owner');
  if (!existingVideo) {
    throw new apiError(404, 'Video not found');
  }

  const isOwner = existingVideo.owner?.toString() === req.user?._id?.toString();
  if (!existingVideo.isPublished && !isOwner) {
    throw new apiError(404, 'Video not found');
  }

  // 3. Increment view count and record this video in the viewer's watchHistory (without duplicates)
  await Video.findByIdAndUpdate(videoId, {
    $inc: { views: 1 },
  });

  if (req.user?._id) {
    await User.findByIdAndUpdate(req.user._id, {
      $addToSet: { watchHistory: videoId },
    });
  }

  // 4. Aggregate full video details: likes count, isLiked flag, and owner channel info
  const video = await Video.aggregate([
    {
      $match: {
        _id: new mongoose.Types.ObjectId(videoId),
      },
    },
    {
      $lookup: {
        from: 'likes',
        localField: '_id',
        foreignField: 'video',
        as: 'likes',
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
            $lookup: {
              from: 'subscriptions',
              localField: '_id',
              foreignField: 'channel',
              as: 'subscribers',
            },
          },
          {
            $addFields: {
              subscribersCount: { $size: '$subscribers' },
              isSubscribed: {
                $in: [req.user?._id, '$subscribers.subscriber'],
              },
            },
          },
          {
            $project: {
              username: 1,
              fullname: 1,
              avatar: 1,
              subscribersCount: 1,
              isSubscribed: 1,
            },
          },
        ],
      },
    },
    {
      $addFields: {
        likesCount: { $size: '$likes' },
        isLiked: {
          $in: [req.user?._id, '$likes.likedBy'],
        },
        owner: { $first: '$owner' },
      },
    },
    {
      // Remove the raw likes array after computing likesCount and isLiked
      $project: {
        likes: 0,
      },
    },
  ]);

  if (!video?.length) {
    throw new apiError(404, 'Video not found');
  }

  return res.status(200).json(new apiResponse(200, video[0], 'Video fetched successfully'));
});

const updateVideo = asyncHandler(async (req, res) => {
  const { videoId } = req.params;
  const { title, description } = req.body || {};
  const thumbnailLocalPath = req.file?.path;

  // 1. Verify videoId, video existence, and that req.user owns the video
  const video = await findOwnedVideoOrThrow(videoId, req.user?._id, 'update');

  // 2. Require at least one field to update (title, description, or new thumbnail)
  if (!title?.trim() && !description?.trim() && !thumbnailLocalPath) {
    throw new apiError(400, 'At least one of title, description, or thumbnail is required');
  }

  const updateFields = {};
  if (title?.trim()) updateFields.title = title.trim();
  if (description?.trim()) updateFields.description = description.trim();

  // 3. If a new thumbnail file was uploaded, push it to Cloudinary and delete the old one
  if (thumbnailLocalPath) {
    const newThumbnail = await uploadOnCloudinary(thumbnailLocalPath);
    if (!newThumbnail?.url) {
      throw new apiError(500, 'Failed to upload thumbnail');
    }

    updateFields.thumbnail = newThumbnail.url;

    const oldThumbnailPublicId = extractPublicIdFromUrl(video.thumbnail);
    await deleteFromCloudinary(oldThumbnailPublicId, 'image');
  }

  // 4. Save updates and return the updated Video document
  const updatedVideo = await Video.findByIdAndUpdate(
    videoId,
    { $set: updateFields },
    { returnDocument: 'after' },
  );

  return res.status(200).json(new apiResponse(200, updatedVideo, 'Video updated successfully'));
});

const deleteVideo = asyncHandler(async (req, res) => {
  const { videoId } = req.params;

  // 1. Verify videoId, video existence, and ownership
  const video = await findOwnedVideoOrThrow(videoId, req.user?._id, 'delete');

  // 2. Delete the Video document from MongoDB
  const deletedVideo = await Video.findByIdAndDelete(videoId);
  if (!deletedVideo) {
    throw new apiError(500, 'Failed to delete video');
  }

  // 3. Clean up the video & thumbnail files on Cloudinary
  await deleteFromCloudinary(extractPublicIdFromUrl(video.videoFile), 'video');
  await deleteFromCloudinary(extractPublicIdFromUrl(video.thumbnail), 'image');

  // 4. Clean up orphaned likes and comments referencing this deleted video
  await Like.deleteMany({ video: videoId });
  await Comment.deleteMany({ video: videoId });

  return res
    .status(200)
    .json(new apiResponse(200, { deletedVideoId: videoId }, 'Video deleted successfully'));
});

const togglePublishStatus = asyncHandler(async (req, res) => {
  const { videoId } = req.params;

  // 1. Verify videoId, video existence, and ownership
  const video = await findOwnedVideoOrThrow(videoId, req.user?._id, 'toggle publish status of');

  // 2. Flip the boolean isPublished flag and persist it
  video.isPublished = !video.isPublished;
  await video.save({ validateBeforeSave: false });

  return res
    .status(200)
    .json(new apiResponse(200, video, 'Video publish status toggled successfully'));
});

export {
  getAllVideos,
  publishAVideo,
  getVideoById,
  updateVideo,
  deleteVideo,
  togglePublishStatus,
};
