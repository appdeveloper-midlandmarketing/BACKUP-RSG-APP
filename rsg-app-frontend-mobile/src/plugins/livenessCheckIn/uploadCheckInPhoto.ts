import { apiClient } from '../../api/client';

const PHOTO_UPLOAD_TIMEOUT_MS = 30000;

/**
 * Uploads a locally captured check-in liveness selfie to the RSG backend
 * and returns the public `/uploads/attendance/...` path.
 * Retries once on transient network/timeout errors.
 */
export async function uploadCheckInPhoto(photoUri: string): Promise<string> {
  const filename = photoUri.split('/').pop() || `checkin-${Date.now()}.jpg`;
  const extMatch = /\.(\w+)$/.exec(filename);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
  const mimeType =
    ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';

  const buildFormData = () => {
    const formData = new FormData();
    formData.append('photo', {
      uri: photoUri,
      name: filename,
      type: mimeType,
    } as unknown as Blob);
    return formData;
  };

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const formData = buildFormData();
      const res = await apiClient.post('/attendance/upload-checkin-photo', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        transformRequest: () => formData,
        timeout: PHOTO_UPLOAD_TIMEOUT_MS,
      });

      const payload = res.data?.data ?? res.data;
      if (!payload?.photo_url) {
        throw new Error('Server did not return a check-in photo URL.');
      }

      return payload.photo_url as string;
    } catch (err: any) {
      lastError = err;
      if (attempt === 0 && err?.isNetworkError) {
        continue;
      }
      throw err;
    }
  }

  throw lastError;
}
