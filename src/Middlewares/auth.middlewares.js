import jwt from 'jsonwebtoken';
import { User } from '../Models/users.models.js';
import { apiError } from '../Utils/apiError.js';
import { asyncHandler } from '../Utils/asyncHandlers.js';

export const verifyJWT = asyncHandler(async (req, _, next) => {
  const token = req.cookies.accessToken || req.body.accessToken;

  if (!token) {
    throw new apiError(401, 'Unauthorized');
  }
  try {
    const decodedToken = jwt.verify(token, process.env.ACCESS_TOKEN_SECRET);
    const user = await User.findById(decodedToken?._id).select('-password -refreshToken');

    if (!user) {
      throw new apiError(401, 'Unauthorized');
    }

    req.user = user;
    next();
  } catch (error) {
    throw new apiError(401 , error?.message || "Invalid access token") 
  }
});
