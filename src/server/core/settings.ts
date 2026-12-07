import { settings } from '@devvit/web/server';
import { DEFAULT_TUNING, type Tuning } from '../../shared/core/rules';

const num = async (name: string, fallback: number, min: number, max: number): Promise<number> => {
  try {
    const v = await settings.get<number>(name);
    if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
    return Math.min(max, Math.max(min, v));
  } catch {
    return fallback;
  }
};

export const getTuning = async (): Promise<Tuning> => {
  const [k, minThreshold, erosionHours] = await Promise.all([
    num('wearK', DEFAULT_TUNING.k, 0.2, 10),
    num('minThreshold', DEFAULT_TUNING.minThreshold, 2, 50),
    num('erosionHours', DEFAULT_TUNING.erosionHours, 0, 24),
  ]);
  return { k, minThreshold: Math.round(minThreshold), erosionHours };
};

export const getGhostsPerHour = async (): Promise<number> =>
  Math.round(await num('ghostsPerHour', 0, 0, 60));

export const flairEnabled = async (): Promise<boolean> => {
  try {
    const v = await settings.get<boolean>('assignFlair');
    return v !== false;
  } catch {
    return true;
  }
};
