import { apiClient } from '../../api/client';
import { ActiveWelfareCheck, ShiftWelfareSettings } from './types';

export const welfareMobileApi = {
  /**
   * Retrieves any active pending welfare check for the logged-in guard.
   */
  getActiveCheck: async (): Promise<ActiveWelfareCheck | null> => {
    try {
      const response = await apiClient.get('/welfare-check/active');
      const data = response.data?.data ?? response.data;
      return data || null;
    } catch {
      return null;
    }
  },

  /**
   * Confirms safety ("I AM SAFE") with GPS coordinates and real tap time.
   */
  respondCheck: async (payload: {
    check_id?: string;
    status: 'I AM SAFE';
    lat?: number | null;
    lng?: number | null;
    accuracy_m?: number | null;
    device_time: string;
    request_id: string;
  }): Promise<any> => {
    const response = await apiClient.post('/welfare-check/respond', payload);
    return response.data;
  },

  /**
   * Retrieves welfare configuration for a shift.
   */
  getShiftSettings: async (shiftId: string): Promise<ShiftWelfareSettings | null> => {
    try {
      const response = await apiClient.get(`/welfare-check/shifts/${shiftId}/settings`);
      return response.data?.data ?? response.data;
    } catch {
      return null;
    }
  },
};
