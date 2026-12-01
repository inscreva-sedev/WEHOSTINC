import { connectDB } from '@/lib/mongodb';
import { rateLimit, getRateLimitIdentifier } from '@/lib/rateLimiter';
import { DomainToolLog, type DomainToolName } from '@/models/DomainToolLog';
import {
  DomainToolSettings,
  DEFAULT_TOOL_SETTINGS,
  type IDomainToolSettings,
} from '@/models/DomainToolSettings';

interface CacheItem<T> {
  value: T;
  expiresAt: number;
}

export interface EffectiveToolSettings {
  rateLimitMaxRequests: number;
  rateLimitWindowMs: number;
  cacheTtlSeconds: number;
  requestTimeoutMs: number;
  disabledTools: DomainToolName[];
  providers: typeof DEFAULT_TOOL_SETTINGS.providers;
}

const toolCache = new Map<string, CacheItem<unknown>>();
const inFlightRequests = new Map<string, Promise<unknown>>();
let cachedSettings: { data: EffectiveToolSettings; expiresAt: number } | null = null;

export function clearDomainToolsCache(): void {
  toolCache.clear();
  cachedSettings = null;
}

export function getCachedToolValue<T>(key: string): T | null {
  const entry = toolCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    toolCache.delete(key);
    return null;
  }
  return entry.value as T;
}

export function setCachedToolValue<T>(key: string, value: T, ttlSeconds: number): void {
  if (ttlSeconds <= 0) return;
  if (toolCache.size > 500) {
    const now = Date.now();
    toolCache.forEach((entry, k) => {
      if (now > entry.expiresAt) toolCache.delete(k);
    });
    if (toolCache.size > 500) {
      const oldestKey = toolCache.keys().next().value;
      if (oldestKey) toolCache.delete(oldestKey);
    }
  }
  toolCache.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
}

export async function runWithCacheAndDedupe<T>(
  cacheKey: string,
  ttlSeconds: number,
  fetcher: () => Promise<T>,
  shouldCache?: (value: T) => boolean
): Promise<{ data: T; cached: boolean }> {
  const hit = getCachedToolValue<T>(cacheKey);
  if (hit !== null) {
    return { data: hit, cached: true };
  }

  const existingFlight = inFlightRequests.get(cacheKey);
  if (existingFlight) {
    const data = (await existingFlight) as T;
    return { data, cached: false };
  }

  const promise = fetcher()
    .then((result) => {
      if (!shouldCache || shouldCache(result)) {
        setCachedToolValue(cacheKey, result, ttlSeconds);
      }
      return result;
    })
    .finally(() => {
      inFlightRequests.delete(cacheKey);
    });

  inFlightRequests.set(cacheKey, promise);
  const data = await promise;
  return { data, cached: false };
}

export async function getEffectiveToolSettings(): Promise<EffectiveToolSettings> {
  if (cachedSettings && Date.now() < cachedSettings.expiresAt) {
    return cachedSettings.data;
  }

  try {
    await connectDB();
    const doc = (await DomainToolSettings.findOne({ key: 'global' }).lean()) as IDomainToolSettings | null;
    if (doc) {
      const data: EffectiveToolSettings = {
        rateLimitMaxRequests: doc.rateLimitMaxRequests ?? DEFAULT_TOOL_SETTINGS.rateLimitMaxRequests,
        rateLimitWindowMs: doc.rateLimitWindowMs ?? DEFAULT_TOOL_SETTINGS.rateLimitWindowMs,
        cacheTtlSeconds: doc.cacheTtlSeconds ?? DEFAULT_TOOL_SETTINGS.cacheTtlSeconds,
        requestTimeoutMs: doc.requestTimeoutMs ?? DEFAULT_TOOL_SETTINGS.requestTimeoutMs,
        disabledTools: Array.isArray(doc.disabledTools) ? (doc.disabledTools as DomainToolName[]) : [],
        providers: {
          ...DEFAULT_TOOL_SETTINGS.providers,
          ...(doc.providers || {}),
        },
      };
      cachedSettings = { data, expiresAt: Date.now() + 15_000 };
      return data;
    }
  } catch {
    // Graceful fallback when MongoDB is unavailable
  }

  const fallback: EffectiveToolSettings = {
    rateLimitMaxRequests: DEFAULT_TOOL_SETTINGS.rateLimitMaxRequests,
    rateLimitWindowMs: DEFAULT_TOOL_SETTINGS.rateLimitWindowMs,
    cacheTtlSeconds: DEFAULT_TOOL_SETTINGS.cacheTtlSeconds,
    requestTimeoutMs: DEFAULT_TOOL_SETTINGS.requestTimeoutMs,
    disabledTools: [],
    providers: { ...DEFAULT_TOOL_SETTINGS.providers },
  };
  cachedSettings = { data: fallback, expiresAt: Date.now() + 15_000 };
  return fallback;
}

export function extractClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

export async function checkToolRateLimit(
  req: Request,
  tool: DomainToolName,
  settings: EffectiveToolSettings
): Promise<{ allowed: boolean; remaining: number; resetTime: number; ip: string }> {
  const ip = extractClientIp(req);
  const identifier = getRateLimitIdentifier(ip, `tool_${tool}_${ip}`);
  const result = rateLimit(identifier, settings.rateLimitMaxRequests, settings.rateLimitWindowMs);
  return {
    allowed: result.success,
    remaining: result.remaining,
    resetTime: result.resetTime,
    ip,
  };
}

export async function recordToolUsage(params: {
  tool: DomainToolName;
  query: string;
  normalizedTarget: string;
  success: boolean;
  cached: boolean;
  durationMs: number;
  provider?: string;
  statusCode: number;
  errorMessage?: string;
  ip?: string;
  userAgent?: string;
}): Promise<void> {
  try {
    await connectDB();
    await DomainToolLog.create({
      tool: params.tool,
      query: params.query.slice(0, 260),
      normalizedTarget: params.normalizedTarget.slice(0, 260),
      success: params.success,
      cached: params.cached,
      durationMs: Math.max(0, Math.round(params.durationMs)),
      provider: params.provider?.slice(0, 120),
      statusCode: params.statusCode,
      errorMessage: params.errorMessage?.slice(0, 500),
      ip: params.ip?.slice(0, 64),
      userAgent: params.userAgent?.slice(0, 300),
    });
  } catch (err) {
    console.warn('[DomainTools] Telemetry log skipped:', err);
  }
}
