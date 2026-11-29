import { api } from '../api/client';

/**
 * Resizes an image client-side to maxDimension px and uploads it to GridFS via /api/media/upload.
 */
export async function uploadCompressedImage(file: File, maxDimension = 384): Promise<string> {
  const blob = await compressImage(file, maxDimension);
  const res = await api.uploadMedia(blob, file.name || 'image.jpg');
  return res.url;
}

function compressImage(file: File, maxDimension: number): Promise<Blob> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined' || !file.type.startsWith('image/') || file.type === 'image/gif') {
      resolve(file);
      return;
    }

    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const scale = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(file);
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (result) => {
          resolve(result ?? file);
        },
        'image/jpeg',
        0.85
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };

    img.src = objectUrl;
  });
}
