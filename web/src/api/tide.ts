import { api, type Session } from './client';
import { cached } from './cache';
import type { ClientConfig, HomeResponse, Quality, UserPrefs } from '../types';

export const getClientConfig = () => api<ClientConfig>('/Tide/ClientConfig');
export const getHome = (session?: Session | null) => api<HomeResponse>('/Tide/Home', { session });
export const putPrefs = (p: UserPrefs) => api<UserPrefs>('/Tide/UserPrefs', { method: 'PUT', body: p });

export async function getQuality(ids: string[]): Promise<Record<string, Quality | null>> {
  if (!ids.length) return {};
  const some = ids.slice(0, 100);
  return cached(`quality:${some.join()}`, 30_000, () => api<Record<string, Quality | null>>('/Tide/Quality', { method: 'POST', body: { ids: some } }));
}
