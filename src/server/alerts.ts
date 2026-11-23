import type { AlertEventRecord } from '../types/intel.ts';
import {
  addAuditLog,
  createAlertEvent,
  getAlertEvents,
  getAlertRules,
  updateAlertRule,
} from './db.ts';
import { buildDashboardPayload } from './indexer.ts';

export async function evaluateAllAlertRules(
  actorRole = 'Motor de Alertas',
  ipAddress = '127.0.0.1'
): Promise<{
  rules_evaluated: number;
  triggered_events: AlertEventRecord[];
}> {
  const [payload, rules, existingEvents] = await Promise.all([
    buildDashboardPayload(),
    getAlertRules(),
    getAlertEvents(60),
  ]);

  const accountMap = new Map(payload.accounts.map((a) => [a.id, a]));
  const triggered: AlertEventRecord[] = [];
  const nowIso = new Date().toISOString();

  for (const rule of rules) {
    if (!rule.is_active) continue;
    const acc = accountMap.get(rule.account_id);
    if (!acc) continue;

    const observed = rule.metric === 'ER' ? acc.latest_er : acc.latest_ppi;
    const matches =
      rule.condition === 'gte' ? observed >= rule.threshold : observed <= rule.threshold;

    if (!matches) continue;

    const duplicateUnacked = existingEvents.some(
      (ev) =>
        ev.rule_id === rule.id &&
        !ev.acknowledged &&
        Math.abs(ev.observed_value - observed) < 0.001
    );
    if (duplicateUnacked) continue;

    const unit = rule.metric === 'ER' ? '%' : ' pts';
    const opLabel = rule.condition === 'gte' ? 'alcanzó o superó' : 'cayó al umbral de';
    const message = `${acc.name} (${acc.handle}) ${opLabel} ${rule.threshold.toFixed(
      rule.metric === 'ER' ? 2 : 1
    )}${unit} en ${rule.metric === 'ER' ? 'ER%' : 'PPI'} (valor actual: ${observed.toFixed(
      rule.metric === 'ER' ? 2 : 1
    )}${unit}).`;

    const ev = await createAlertEvent({
      rule_id: rule.id,
      account_id: rule.account_id,
      metric: rule.metric,
      condition: rule.condition,
      threshold: rule.threshold,
      observed_value: observed,
      message,
    });

    await updateAlertRule(rule.id, { last_triggered_at: nowIso });
    await addAuditLog({
      actor_role: actorRole,
      action: 'ALERT_TRIGGERED',
      entity_type: 'alert_rule',
      entity_id: String(rule.id),
      details: message,
      ip_address: ipAddress,
    });

    triggered.push(ev);
  }

  return {
    rules_evaluated: rules.filter((r) => r.is_active).length,
    triggered_events: triggered,
  };
}
