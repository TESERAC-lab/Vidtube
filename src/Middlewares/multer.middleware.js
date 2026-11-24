import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';

const tempDir = path.resolve('public/temp');

// Create directory if it doesn't exist
fs.mkdirSync(tempDir, { recursive: true });

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, tempDir);
  },
  filename: function (req, file, cb) {
    cb(null, file.originalname);
  },
});

export const upload = multer({
  storage,
});
