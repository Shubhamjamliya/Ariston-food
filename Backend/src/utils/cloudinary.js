import cloudinaryPackage from 'cloudinary';
import UploadSetting from '../models/UploadSetting.js';

const cloudinary = cloudinaryPackage.v2;

// Marks files uploaded through this switch. Only these are ever deleted from Cloudinary,
// so images that were moved from Cloudinary to the server earlier are never touched there.
const OWN_PREFIX = 'upl_';

// True when the server has Cloudinary credentials (.env or Env Managements).
export const isCloudinaryConfigured = () =>
    Boolean(
        process.env.CLOUDINARY_CLOUD_NAME &&
        process.env.CLOUDINARY_API_KEY &&
        process.env.CLOUDINARY_API_SECRET
    );

// Active provider chosen by the admin toggle ('local' | 'cloudinary'), cached briefly.
let providerCache = { value: 'local', expiresAt: 0 };

export const getUploadProvider = async () => {
    if (providerCache.expiresAt > Date.now()) return providerCache.value;
    let value = 'local';
    try {
        const doc = await UploadSetting.findOne({ key: 'singleton' }).lean();
        value = doc?.imageUploadProvider || 'local';
    } catch {
        // DB unavailable -> fall back to local
    }
    providerCache = { value, expiresAt: Date.now() + 15 * 1000 };
    return value;
};

export const setUploadProvider = async (imageUploadProvider) => {
    const doc = await UploadSetting.findOneAndUpdate(
        { key: 'singleton' },
        { imageUploadProvider },
        { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();
    providerCache = { value: doc.imageUploadProvider, expiresAt: Date.now() + 15 * 1000 };
    return doc.imageUploadProvider;
};

// Use Cloudinary only when it is selected in settings AND credentials exist.
export const useCloudinary = async () =>
    isCloudinaryConfigured() && (await getUploadProvider()) === 'cloudinary';

// Applied on every call: the keys can be changed in Env Managements
const configure = () => {
    cloudinary.config({
        cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
        api_key: process.env.CLOUDINARY_API_KEY,
        api_secret: process.env.CLOUDINARY_API_SECRET,
        secure: true
    });
};

/**
 * Streams a buffer to the Cloudinary root (no folder, no subfolders).
 * Returns the same shape as the local disk store.
 */
export const uploadBufferToCloudinary = (buffer, { name, resourceType = 'image', extension = '' }) => {
    configure();
    // Raw files keep their extension inside the public id
    const publicId = resourceType === 'raw' ? `${OWN_PREFIX}${name}.${extension}` : `${OWN_PREFIX}${name}`;
    return new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
            { resource_type: resourceType, public_id: publicId },
            (err, result) => {
                if (err) {
                    const error = new Error(`Cloudinary upload failed: ${err.message}`);
                    error.statusCode = 502;
                    return reject(error);
                }
                resolve({
                    secure_url: result.secure_url,
                    url: result.secure_url,
                    public_id: result.public_id,
                    filename: result.secure_url.split('/').pop(),
                    format: result.format || extension,
                    bytes: result.bytes,
                    width: result.width,
                    height: result.height,
                    resource_type: result.resource_type
                });
            }
        );
        stream.end(buffer);
    });
};

const lastSegment = (urlOrId) => String(urlOrId || '').split(/[?#]/)[0].split('/').pop();

export const isOwnCloudinaryAsset = (urlOrId) => lastSegment(urlOrId).startsWith(OWN_PREFIX);

/** Never throws. @returns {Promise<boolean>} true when Cloudinary removed the file */
export const destroyFromCloudinary = async (urlOrId) => {
    if (!isCloudinaryConfigured()) return false;
    configure();
    const name = lastSegment(urlOrId);
    const extension = (name.match(/\.([A-Za-z0-9]+)$/)?.[1] || '').toLowerCase();
    const withoutExtension = name.replace(/\.[A-Za-z0-9]+$/, '');
    const isVideo = /^(mp4|webm|mov|avi|mkv|m4v)$/.test(extension);
    const isImage = /^(webp|jpg|jpeg|png|gif|bmp|svg|avif)$/.test(extension);
    let targets;
    if (isVideo) targets = [[withoutExtension, 'video']];
    else if (isImage) targets = [[withoutExtension, 'image']];
    else if (extension) targets = [[name, 'raw']];
    else targets = [[name, 'image'], [name, 'video']];

    for (const [publicId, resourceType] of targets) {
        try {
            const result = await cloudinary.uploader.destroy(publicId, { resource_type: resourceType });
            if (result?.result === 'ok') return true;
        } catch (err) {
            console.error(`Failed to delete Cloudinary asset ${publicId}:`, err.message);
        }
    }
    return false;
};
