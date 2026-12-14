import { v2 as cloudinary } from 'cloudinary';
import fs from 'node:fs';


// Cloudinary configuration
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});


const uploadOnCloudinary = async (localFilePath) => {
  try {
    if (!localFilePath) return null;

    const response = await cloudinary.uploader.upload(localFilePath, {
      resource_type: 'auto',
    });

    console.log('File uploaded successfully:', response.url);

    return response;
  } catch (error) {
    console.error('Cloudinary upload error:', error);

    return null;
  } finally {
    // Delete local file whether upload succeeds or fails
    if (localFilePath && fs.existsSync(localFilePath)) {
      fs.unlinkSync(localFilePath);
    }
  }
};

const deleteFromCloudinary = async (publicId, resourceType = 'image') => {
  try {
    if (!publicId) return null;
    await cloudinary.uploader.destroy(publicId, { resource_type: resourceType });
    console.log('Deleted from cloudinary:', publicId);
  } catch (error) {
    console.log('Error deleting from cloudinary', error);
    return null;
  }
};

export { uploadOnCloudinary , deleteFromCloudinary };
