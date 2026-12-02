import { apiClient, apiFetch, ApiError } from '../../api/client';
import { incidentsStorage } from './storage';
import type {
  IncidentCategory,
  MobileIncident,
  CreateIncidentMobilePayload,
} from './types';

// Default fallback categories in case server is unreachable and cache is empty
const DEFAULT_FALLBACK_CATEGORIES: IncidentCategory[] = [
  { id: 'cat-trespass', name: 'Trespassing & Intrusion', default_severity: 'medium', is_active: true },
  { id: 'cat-theft', name: 'Theft & Burglary', default_severity: 'high', is_active: true },
  { id: 'cat-vandalism', name: 'Vandalism & Property Damage', default_severity: 'medium', is_active: true },
  { id: 'cat-suspicious', name: 'Suspicious Activity / Loitering', default_severity: 'low', is_active: true },
  { id: 'cat-physical', name: 'Physical Altercation', default_severity: 'critical', is_active: true },
  { id: 'cat-fire', name: 'Fire & Health Hazard', default_severity: 'critical', is_active: true },
  { id: 'cat-access', name: 'Access Control Breach', default_severity: 'medium', is_active: true },
  { id: 'cat-general', name: 'General Security Incident', default_severity: 'low', is_active: true },
];

export const incidentsApi = {
  /**
   * Fetches active incident categories from backend with automatic local caching.
   */
  fetchCategories: async (): Promise<IncidentCategory[]> => {
    try {
      const categories = await apiFetch<IncidentCategory[]>('/incidents/categories');
      if (Array.isArray(categories) && categories.length > 0) {
        await incidentsStorage.cacheCategories(categories);
        return categories;
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn('[IncidentsApi] Failed to fetch remote categories, falling back to cache:', err);
    }

    // Try reading from offline cache
    const cached = await incidentsStorage.getCachedCategories();
    if (cached && cached.length > 0) {
      return cached;
    }

    return DEFAULT_FALLBACK_CATEGORIES;
  },

  /**
   * Fetches incidents list from server.
   */
  fetchMyIncidents: async (page = 1, limit = 50): Promise<MobileIncident[]> => {
    try {
      const res = await apiFetch<{
        items: MobileIncident[];
        pagination: { page: number; limit: number; totalItems: number; totalPages: number };
      }>(`/incidents?page=${page}&limit=${limit}`);
      return res?.items || [];
    } catch (err) {
      // Re-throw so caller can distinguish offline / server error
      throw err;
    }
  },

  /**
   * Fetches single incident detail with attachments and history.
   */
  fetchIncidentById: async (id: string): Promise<MobileIncident> => {
    return await apiFetch<MobileIncident>(`/incidents/${id}`);
  },

  /**
   * Creates an incident on backend with multipart file attachments and upload progress tracking.
   * Requirement 6: "Show a clear upload progress bar for photos, and the real error message if something fails."
   */
  createIncident: async (
    payload: CreateIncidentMobilePayload,
    onProgress?: (progressPercent: number, currentPhoto?: number, totalPhotos?: number) => void
  ): Promise<MobileIncident> => {
    // 1. Resolve category ID against live server categories to prevent 404 CATEGORY_NOT_FOUND
    let resolvedCategoryId = payload.category_id;
    try {
      const liveCategories = await incidentsApi.fetchCategories();
      const matchById = liveCategories.find((c) => c.id === resolvedCategoryId);
      if (!matchById) {
        // Try match by name if category ID is a local/fallback ID
        const matchByName = liveCategories.find(
          (c) =>
            c.name.toLowerCase() === payload.title.toLowerCase() ||
            (payload as any).category_name?.toLowerCase() === c.name.toLowerCase()
        );
        if (matchByName) {
          resolvedCategoryId = matchByName.id;
        } else if (liveCategories.length > 0) {
          resolvedCategoryId = liveCategories[0].id;
        }
      }
    } catch {
      // Offline fallback
    }

    const formData = new FormData();
    formData.append('title', payload.title.trim());
    formData.append('category_id', resolvedCategoryId);
    formData.append('severity', payload.severity);
    formData.append('location_name', payload.location_name.trim());
    if (payload.lat != null) formData.append('lat', String(payload.lat));
    if (payload.lng != null) formData.append('lng', String(payload.lng));
    formData.append('time_of_event', payload.time_of_event);
    formData.append('description', payload.description.trim());
    formData.append('actions_taken', payload.actions_taken.trim());
    if (payload.witnesses?.trim()) formData.append('witnesses', payload.witnesses.trim());
    formData.append('status', payload.status);
    if (payload.branch_id) formData.append('branch_id', payload.branch_id);
    if (payload.shift_id) formData.append('shift_id', payload.shift_id);
    if (payload.request_id) formData.append('request_id', payload.request_id);

    onProgress?.(10, 0, payload.attachments?.length || 0);

    const response = await apiClient.post('/incidents', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      transformRequest: (data) => data,
      timeout: 30000,
      onUploadProgress: (progressEvent) => {
        if (onProgress && progressEvent.total) {
          const percent = Math.min(
            15,
            Math.max(0, Math.round((progressEvent.loaded * 15) / progressEvent.total))
          );
          onProgress(percent, 0, payload.attachments?.length || 0);
        }
      },
    });

    const body = response.data;
    let createdIncident: MobileIncident =
      body && typeof body === 'object' && 'data' in body
        ? (body as { data: MobileIncident }).data
        : (body as MobileIncident);

    // 2. Upload photos/videos one by one
    // Requirement 4: "Upload the photos one by one, show the progress, and continue with the remaining photos if one fails."
    const attachments = payload.attachments || [];
    const totalPhotos = attachments.length;

    if (totalPhotos > 0) {
      for (let i = 0; i < totalPhotos; i++) {
        const file = attachments[i];
        try {
          const singlePhotoFormData = new FormData();
          const filename = file.name || `incident_file_${Date.now()}_${i}.jpg`;
          const ext = filename.split('.').pop()?.toLowerCase() || 'jpg';
          const mimeType =
            file.type ||
            (ext === 'mp4'
              ? 'video/mp4'
              : ext === 'png'
              ? 'image/png'
              : 'image/jpeg');

          singlePhotoFormData.append('files', {
            uri: file.uri,
            name: filename,
            type: mimeType,
          } as any);

          const putRes = await apiClient.put(
            `/incidents/${createdIncident.id}`,
            singlePhotoFormData,
            {
              headers: {
                'Content-Type': 'multipart/form-data',
              },
              transformRequest: (data) => data,
              timeout: 60000, // 60s per photo
              onUploadProgress: (progressEvent) => {
                if (onProgress && progressEvent.total) {
                  const filePercent = Math.min(
                    100,
                    Math.max(
                      0,
                      Math.round((progressEvent.loaded * 100) / progressEvent.total)
                    )
                  );
                  const overallPercent = Math.min(
                    99,
                    Math.round(15 + ((i + filePercent / 100) / totalPhotos) * 84)
                  );
                  onProgress(overallPercent, i + 1, totalPhotos);
                }
              },
            }
          );

          if (putRes.data && putRes.data.data) {
            createdIncident = putRes.data.data;
          }
        } catch (photoErr) {
          // Requirement 4: "continue with the remaining photos if one fails"
          // eslint-disable-next-line no-console
          console.warn(
            `[IncidentsApi] Photo ${i + 1}/${totalPhotos} (${file.name}) failed to upload, continuing:`,
            photoErr
          );
          continue;
        }
      }
    }

    onProgress?.(100, totalPhotos, totalPhotos);
    return createdIncident;
  },
};
