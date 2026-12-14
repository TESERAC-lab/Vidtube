import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';

dotenv.config({ path: resolve(dirname(fileURLToPath(import.meta.url)), '.env') });

const app = express();

app.use(
  cors({
    origin: process.env.CORS_ORIGIN,
    credentials: true,
  }),
);

//Common middlewares
app.use(express.json({ limit: '16kb' }));
app.use(express.urlencoded({ extended: true, limit: '16kb' }));
app.use(express.static('public'));
app.use(cookieParser());

//Import routes
import healthcheckRouter from './Routes/healthcheck.routes.js';
import userRouter from './Routes/users.routes.js';
import tweetRouter from './Routes/tweet.routes.js';
import subscriptionRouter from './Routes/subscription.routes.js';
import likeRouter from './Routes/like.routes.js';
import videoRouter from './Routes/videos.routes.js';
import commentRouter from './Routes/comment.routes.js';
import playlistRouter from './Routes/playlist.routes.js';
import { errorHandler } from './Middlewares/error.middlewares.js';
//Routes
app.use('/api/v1/healthcheck', healthcheckRouter);
app.use('/api/v1/users', userRouter);
app.use('/api/v1/tweets', tweetRouter);
app.use('/api/v1/subscriptions', subscriptionRouter);
app.use('/api/v1/likes', likeRouter);
app.use('/api/v1/videos', videoRouter);
app.use('/api/v1/comments', commentRouter);
app.use('/api/v1/playlists', playlistRouter);

app.use(errorHandler);
export { app };
