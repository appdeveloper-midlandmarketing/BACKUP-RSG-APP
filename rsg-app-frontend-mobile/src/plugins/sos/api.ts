import { apiFetch } from '../../api/client';
import { SosConfig } from './types';

export const sosMobileApi = {
  /**
   * Retrieves control room emergency contact info from server.
   */
  getConfig: async (): Promise<SosConfig> => {
    try {
      const res = await apiFetch<SosConfig>('/sos/config', {
        method: 'GET',
      });
      return res;
    } catch {
      return {
        control_room_phone: '+44 800 002 9494',
        emergency_services_number: '999',
      };
    }
  },

  /**
   * Triggers an SOS panic alert.
   */
  triggerSos: async (data: {
    lat: number;
    lng: number;
    accuracy_m?: number | null;
    device_time: string;
    shift_id?: string | null;
    branch_id?: string | null;
    note?: string;
    request_id: string;
  }): Promise<any> => {
    return apiFetch<{ alert: any; message: string }>('/sos', {
      method: 'POST',
      body: data,
    });
  },

  /**
   * Fetches latest state of SOS alert (status, acknowledgment, resolution).
   */
  getSosById: async (id: string): Promise<any> => {
    return apiFetch<{ alert: any }>(`/sos/${id}`, {
      method: 'GET',
    });
  },

  /**
   * Guard safety update ("I'm safe now / False alarm").
   */
  guardUpdate: async (
    id: string,
    status_type: 'safe' | 'false_alarm',
    note?: string
  ): Promise<any> => {
    return apiFetch<{ alert: any; message: string }>(`/sos/${id}/guard-update`, {
      method: 'POST',
      body: { status_type, note },
    });
  },
};
