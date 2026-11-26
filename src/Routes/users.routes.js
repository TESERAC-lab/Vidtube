import { Router } from 'express';
import { registerUser , logoutUser} from '../Controllers/users.controllers.js';
import { upload } from '../Middlewares/multer.middleware.js';
import { verifyJWT } from '../Middlewares/auth.middlewares.js';
const router = Router();

router.route('/register').post(
  upload.fields([
    {
      name: 'avatar',
      maxCount: 1,
    },
    {
      name: 'coverImage',
      maxCount: 1,
    },
  ]),
  registerUser,
);

//Secured routes
router.route("/logout").post(verifyJWT,logoutUser)

export default router;
