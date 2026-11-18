import { apiResponse } from '../Utils/apiResponse.js';
import { asyncHandler } from '../Utils/asyncHandlers.js';

const healthcheck = asyncHandler(async (req ,res) => {
  return res.status(200).json(new apiResponse(200, 'Ok', 'Health check passed successfully'));
});

export { healthcheck };
