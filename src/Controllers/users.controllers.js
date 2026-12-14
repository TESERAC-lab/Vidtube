import { asyncHandler } from '../Utils/asyncHandlers.js';
import { apiError } from '../Utils/apiError.js';
import { apiResponse } from '../Utils/apiResponse.js';
import { User } from '../Models/users.models.js';
import { uploadOnCloudinary, deleteFromCloudinary } from '../Utils/cloudinary.js';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';

const generateAccessAndRefreshToken = async (userId) => {
  try {
    const user = await User.findById(userId);
    if (!user) {
      throw new apiError(404, ' ! User not found ');
    }

    const accessToken = user.generateAccessToken();
    const refreshToken = user.generateRefreshToken();

    user.refreshToken = refreshToken;
    await user.save({ validateBeforeSave: false });
    return { accessToken, refreshToken };
  } catch (error) {
    throw new apiError(500, 'Something went wrong while generating access & refresh tokens');
  }
};

const registerUser = asyncHandler(async (req, res) => {
  const { fullname, username, password, email } = req.body || {};

  if ([fullname, username, password, email].some((field) => !field || field.trim() === '')) {
    throw new apiError(400, 'All fields are required');
  }

  const normalizedUsername = username.trim().toLowerCase();
  const normalizedEmail = email.trim().toLowerCase();

  const existedUser = await User.findOne({
    $or: [{ username: normalizedUsername }, { email: normalizedEmail }],
  });

  if (existedUser) {
    throw new apiError(409, 'User with username or email already exists ');
  }

  const avatarlocalPath = req.files?.avatar?.[0]?.path;
  const coverImagelocalPath = req.files?.coverImage?.[0]?.path;

  if (!avatarlocalPath) {
    throw new apiError(400, 'Avatar  file is missing ');
  }

  let avatar;
  try {
    avatar = await uploadOnCloudinary(avatarlocalPath);
    console.log('Uploaded avatar', avatar);
  } catch (error) {
    console.log('Error uploading avatar', error);
    throw new apiError(500, 'Failed to upload avatar ');
  }

  if (!avatar?.url) {
    throw new apiError(500, 'Failed to upload avatar');
  }

  let coverImage;
  if (coverImagelocalPath) {
    try {
      coverImage = await uploadOnCloudinary(coverImagelocalPath);
      console.log('Uploaded coverimage', coverImage);
    } catch (error) {
      console.log('Error uploading coverImage', error);
      throw new apiError(500, 'Failed to upload cover image');
    }

    if (!coverImage?.url) {
      throw new apiError(500, 'Failed to upload cover image');
    }
  }

  try {
    const user = await User.create({
      fullname: fullname.trim(),
      avatar: avatar.url,
      coverImage: coverImage?.url || '',
      email: normalizedEmail,
      password,
      username: normalizedUsername,
    });

    const createdUser = await User.findById(user._id).select('-password -refreshToken');

    if (!createdUser) {
      throw new apiError(500, 'Something went wrong while regestering the user');
    }

    return res.status(201).json(new apiResponse(201, createdUser, 'User registered successfully'));
  } catch (error) {
    console.log('User creation failed');

    if (avatar?.public_id) {
      await deleteFromCloudinary(avatar.public_id);
    }

    if (coverImage?.public_id) {
      await deleteFromCloudinary(coverImage.public_id);
    }

    throw new apiError(
      500,
      'Something went wrong while regestering the user and images were deleted',
    );
  }
});

const loginUser = asyncHandler(async (req, res) => {
  const { email, username, password } = req.body || {};
  if ((!username?.trim() && !email?.trim()) || !password) {
    throw new apiError(400, 'Username or email and password are required');
  }

  const user = await User.findOne({
    $or: [
      ...(username?.trim() ? [{ username: username.trim().toLowerCase() }] : []),
      ...(email?.trim() ? [{ email: email.trim().toLowerCase() }] : []),
    ],
  });

  if (!user) {
    throw new apiError(404, 'User with username or email not found ');
  }

  const isPasswordCorrect = await user.isPasswordCorrect(password);
  if (!isPasswordCorrect) {
    throw new apiError(401, 'Invalid user credentials !');
  }

  const { accessToken, refreshToken } = await generateAccessAndRefreshToken(user._id);

  const loggedInUser = await User.findById(user._id).select('-password -refreshToken');

  const options = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
  };

  return res
    .status(200)
    .cookie('accessToken', accessToken, options)
    .cookie('refreshToken', refreshToken, options)
    .json(new apiResponse(200, loggedInUser, 'User logged in successfully'));
});

const refreshAccessToken = asyncHandler(async (req, res) => {
  const incomingRefreshToken = req.cookies?.refreshToken || req.body?.refreshToken;

  if (!incomingRefreshToken || typeof incomingRefreshToken !== 'string') {
    throw new apiError(401, 'Refresh token is required');
  }

  try {
    const decodedToken = jwt.verify(incomingRefreshToken, process.env.REFRESH_TOKEN_SECRET);
    const user = await User.findById(decodedToken?._id);

    if (!user) {
      throw new apiError(401, 'Invalid refresh token');
    }

    if (incomingRefreshToken !== user?.refreshToken) {
      throw new apiError(401, 'Refresh token is expired');
    }

    const options = {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
    };
    const { accessToken, refreshToken: newRefreshToken } = await generateAccessAndRefreshToken(
      user._id,
    );

    return res
      .status(200)
      .cookie('accessToken', accessToken, options)
      .cookie('refreshToken', newRefreshToken, options)
      .json(
        new apiResponse(
          200,
          { accessToken, refreshToken: newRefreshToken },
          'Access token refreshed successfully',
        ),
      );
  } catch (error) {
    if (error instanceof apiError) {
      throw error;
    }
    throw new apiError(401, error?.message || 'Invalid refresh token');
  }
});
const logoutUser = asyncHandler(async (req, res) => {
  await User.findByIdAndUpdate(
    req.user._id,
    {
      $unset: {
        refreshToken: 1,
      },
    },
    {
      returnDocument: 'after',
    },
  );

  const options = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
  };

  return res
    .status(200)
    .clearCookie('accessToken', options)
    .clearCookie('refreshToken', options)
    .json(new apiResponse(200, {}, 'User logged out successfully'));
});
const changeCurrentpassword = asyncHandler(async (req, res) => {
  const { oldPassword, newPassword } = req.body || {};

  if (!oldPassword || !newPassword) {
    throw new apiError(400, 'Old password and new password are required');
  }

  const user = await User.findById(req.user?._id);
  if (!user) {
    throw new apiError(404, 'User not found');
  }

  const isPasswordValid = await user.isPasswordCorrect(oldPassword);

  if (!isPasswordValid) {
    throw new apiError(401, 'Old password is invalid');
  }

  user.password = newPassword;

  await user.save({ validateBeforeSave: false });

  return res.status(200).json(new apiResponse(200, {}, 'Password changed successfully'));
});

const getCurrentUser = asyncHandler(async (req, res) => {
  return res.status(200).json(new apiResponse(200, req.user, 'Current user details'));
});

const updateAccountDetails = asyncHandler(async (req, res) => {
  const { fullname, email } = req.body || {};
  if (!fullname?.trim() || !email?.trim()) {
    throw new apiError(400, 'Fullname and email are required');
  }

  const user = await User.findByIdAndUpdate(
    req.user?._id,
    {
      $set: {
        fullname: fullname.trim(),
        email: email.trim().toLowerCase(),
      },
    },
    {
      returnDocument: 'after',
    },
  ).select('-password -refreshToken');
  return res.status(200).json(new apiResponse(200, user, 'Account details updated successfully'));
});

const updateUserAvatar = asyncHandler(async (req, res) => {
  const avatarLocalPath = req.file?.path;
  if (!avatarLocalPath) {
    throw new apiError(400, 'File is required');
  }

  const avatar = await uploadOnCloudinary(avatarLocalPath);

  if (!avatar?.url) {
    throw new apiError(500, 'Something went wrong while uploading the avatar');
  }

  const user = await User.findByIdAndUpdate(
    req.user?._id,
    {
      $set: {
        avatar: avatar.url,
      },
    },
    {
      returnDocument: 'after',
    },
  ).select('-password -refreshToken');
  return res.status(200).json(new apiResponse(200, user, 'Avatar updated successfully'));
});

const updateUserCoverImage = asyncHandler(async (req, res) => {
  const coverImageLocalPath = req.file?.path;
  if (!coverImageLocalPath) {
    throw new apiError(400, 'File is required');
  }

  const coverImage = await uploadOnCloudinary(coverImageLocalPath);
  if (!coverImage?.url) {
    throw new apiError(500, 'Something went wrong while uploading cover image');
  }

  const user = await User.findByIdAndUpdate(
    req.user?._id,
    {
      $set: {
        coverImage: coverImage.url,
      },
    },
    {
      returnDocument: 'after',
    },
  ).select('-password -refreshToken');

  return res
    .status(200)
    .json(new apiResponse(200, user, 'Cover image updated successfully'));
});

const getUserChannelProfile = asyncHandler(async (req, res) => {
  const { username } = req.params;
  if (!username?.trim()) {
    throw new apiError(400, 'Username is required');
  }
  const channel = await User.aggregate([
    {
      $match: {
        username: username?.toLowerCase(),
      },
    },
    {
      $lookup: {
        from: 'subscriptions',
        localField: '_id',
        foreignField: 'channel',
        as: 'subscribers',
      },
    },
    {
      $lookup: {
        from: 'subscriptions',
        localField: '_id',
        foreignField: 'subscriber',
        as: 'subscribedTo',
      },
    },
    {
      $addFields: {
        subscribersCount: {
          $size: '$subscribers',
        },

        channelsSubscribedToCount: {
          $size: '$subscribedTo',
        },
        isSubscribed: {
          $cond: {
            if: { $in: [req.user?._id, '$subscribers.subscriber'] },
            then: true,
            else: false,
          },
        },
      },
    },
    {
      //Project only the necessary data
      $project: {
        username: 1,
        fullname: 1,
        avatar: 1,
        subscribersCount: 1,
        channelsSubscribedToCount: 1,
        isSubscribed: 1,
        coverImage: 1,
        email: 1,
      },
    },
  ]);
  if (!channel?.length) {
    throw new apiError(404, 'Channel not found');
  }

  return res
    .status(200)
    .json(new apiResponse(200, channel[0], 'channel profile fetched successfully'));
});
const getWatchHistory = asyncHandler(async (req, res) => {
  const user = await User.aggregate([
    {
      $match: {
        _id: new mongoose.Types.ObjectId(req.user?._id),
      },
    },
    {
      $lookup: {
        from: 'videos',
        localField: 'watchHistory',
        foreignField: '_id',
        as: 'watchHistory',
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
              owner: {
                $first: '$owner',
              },
            },
          },
        ],
      },
    },
  ]);
  if (!user?.length) {
    throw new apiError(404, 'User not found');
  }

  return res
    .status(200)
    .json(new apiResponse(200, user[0]?.watchHistory || [], 'Watch history fetched successfully'));
});

export {
  registerUser,
  loginUser,
  refreshAccessToken,
  logoutUser,
  changeCurrentpassword,
  getCurrentUser,
  updateAccountDetails,
  updateUserAvatar,
  updateUserCoverImage,
  getUserChannelProfile,
  getWatchHistory,
};
