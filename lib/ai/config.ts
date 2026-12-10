import 'server-only';

/**
 * Server-only NVIDIA NIM configuration. The key is read here and passed
 * only to the server-side NVIDIA client; it never reaches client bundles.
 */

export const DEFAULT_NVIDIA_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';
export const DEFAULT_NVIDIA_BASE_URL = 'https://integrate.api.nvidia.com/v1';

export interface NvidiaConfig {
  apiKey: string | null;
  model: string;
  baseUrl: string;
  isConfigured: boolean;
}

export type AiProviderConfig = NvidiaConfig;

function trimmedEnv(name: string): string {
  return process.env[name]?.trim() ?? '';
}

export function getNvidiaConfig(): NvidiaConfig {
  const apiKey = trimmedEnv('NVIDIA_API_KEY');
  const model = trimmedEnv('NVIDIA_MODEL') || DEFAULT_NVIDIA_MODEL;
  const baseUrl = trimmedEnv('NVIDIA_BASE_URL') || DEFAULT_NVIDIA_BASE_URL;
  return {
    apiKey: apiKey.length > 0 ? apiKey : null,
    model,
    baseUrl: baseUrl.replace(/\/+$/, ''),
    isConfigured: apiKey.length > 0,
  };
}

export function getAiConfig(): AiProviderConfig {
  return getNvidiaConfig();
}

export function isAiConfigured(): boolean {
  return getAiConfig().isConfigured;
}
