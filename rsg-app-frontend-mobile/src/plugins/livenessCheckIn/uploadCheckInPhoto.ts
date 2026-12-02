import { apiClient } from '../../api/client';

/**
 * Uploads a locally captured check-in liveness selfie to the RSG backend
 * and returns the public `/uploads/attendance/...` path.
 */
export async function uploadCheckInPhoto(photoUri: string): Promise<string> {
  const filename = photoUri.split('/').pop() || `checkin-${Date.now()}.jpg`;
  const extMatch = /\.(\w+)$/.exec(filename);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
  const mimeType =
    ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';

  const formData = new FormData();
  formData.append('photo', {
    uri: photoUri,
    name: filename,
    type: mimeType,
  } as unknown as Blob);

  const res = await apiClient.post('/attendance/upload-checkin-photo', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    transformRequest: () => formData,
  });

  const payload = res.data?.data ?? res.data;
  if (!payload?.photo_url) {
    throw new Error('Server did not return a check-in photo URL.');
  }

  return payload.photo_url as string;
}
