import type { HealthDisk } from '@/lib/health-cache';

/** A shared browser is no place to keep health data between visits. */
export const healthDisk: HealthDisk | null = null;
