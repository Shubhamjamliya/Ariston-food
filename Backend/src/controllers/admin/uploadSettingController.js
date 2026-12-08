import { getUploadProvider, setUploadProvider, isCloudinaryConfigured } from '../../utils/cloudinary.js';
import { config } from '../../config/env.js';
import { usesRemoteStore } from '../../services/storage.service.js';

export const getUploadSettings = async (req, res, next) => {
  try {
    res.json({
        success: true,
        data: {
            imageUploadProvider: await getUploadProvider(),
            cloudinaryConfigured: isCloudinaryConfigured(),
            nodeEnv: process.env.NODE_ENV || 'development',
            localUploadDir: usesRemoteStore() ? `${config.uploadRemoteOrigin} (live server)` : config.uploadsRoot
        }
    });
  } catch (error) {
    next(error);
  }
};

export const updateUploadSettings = async (req, res, next) => {
  try {
    const { imageUploadProvider } = req.body || {};
    if (!['local', 'cloudinary'].includes(imageUploadProvider)) {
        return res.status(400).json({ success: false, message: 'imageUploadProvider must be "local" or "cloudinary"' });
    }
    if (imageUploadProvider === 'cloudinary' && !isCloudinaryConfigured()) {
        return res.status(400).json({
            success: false,
            message: 'Cloudinary is not configured on the server (add its keys in Env Managements)'
        });
    }
    const saved = await setUploadProvider(imageUploadProvider);
    res.json({ success: true, data: { imageUploadProvider: saved } });
  } catch (error) {
    next(error);
  }
};
