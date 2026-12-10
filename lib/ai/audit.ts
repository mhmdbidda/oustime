import 'server-only';
import { createClient } from '@/lib/supabase/server';
import type { AiAuditEntry } from './types';

/**
 * Audit logging for AI calls (server-only).
 *
 * Rows are written through the `log_ai_call` security-definer RPC
 * (migration `20261210000200_phase7_ai_audit.sql`) because `audit_log`
 * has no direct authenticated-insert policy. Metadata is restricted to
 * counts and enum codes by construction — no keys, no prompt text, no
 * personal data. Failures are swallowed: an audit write must never
 * break the user-facing AI action that already succeeded/failed.
 */
const ALLOWED_METADATA_KEYS = new Set([
  'proposalCount',
  'resolvedCount',
  'unresolvedCount',
  'suggestionCount',
  'candidateCount',
  'messageCount',
  'toolCallCount',
  'attempts',
  'rowCount',
  'sampledRowCount',
  'locale',
  'entity',
  'scheduleId',
]);

export function sanitizeAuditMetadata(
  metadata: AiAuditEntry['metadata'],
): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (!ALLOWED_METADATA_KEYS.has(key)) continue;
    if (typeof value === 'string' && value.length > 200) {
      out[key] = value.slice(0, 200);
    } else {
      out[key] = value;
    }
  }
  return out;
}

export async function logAiCall(entry: AiAuditEntry): Promise<void> {
  try {
    const supabase = await createClient();
    const { error } = await supabase.rpc('log_ai_call', {
      p_organization_id: entry.organizationId,
      p_feature: entry.feature,
      p_status: entry.status,
      p_model: entry.model,
      p_latency_ms: Math.max(0, Math.trunc(entry.latencyMs)),
      p_metadata: sanitizeAuditMetadata(entry.metadata),
    });
    if (error) {
      console.warn('[ai] audit log failed', error.code ?? error.message);
    }
  } catch {
    // Never fail the user action because auditing failed.
  }
}
