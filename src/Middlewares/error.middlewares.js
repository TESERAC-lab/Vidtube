import mongoose from 'mongoose';
import { apiError } from '../Utils/apiError.js';

const errorHandler = (err, req, res, next) => {
  let error = err;

  if (!(error instanceof apiError)) {
    const statusCode = error.statusCode || (error instanceof mongoose.Error ? 400 : 500);

    const message = error.message || 'Something went wrong';

    error = new apiError(statusCode, message, error.errors || [], error.stack);
  }

  const response = {
    statusCode: error.statusCode,
    message: error.message,
    success: false,
    errors: error.errors || [],
    ...(process.env.NODE_ENV === 'development' ? { stack: error.stack } : {}),
  };

  return res.status(error.statusCode).json(response);
};

export { errorHandler };
