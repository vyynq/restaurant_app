// Detection rules (threat T10). Each rule is one SQL query over the security_events table that
// returns zero or more findings; a finding becomes a row in security_alerts, deduplicated by
// (rule, dedup_key) so running the rules every minute never raises the same alert twice.
//
// Runs with the security_detector role (DETECTOR_DATABASE_URL): it can read events and write
// alerts, the application can do neither. Rules are documented in docs/detection/rules.md.
import type { Pool, PoolClient } from "pg";

export type AlertSeverity = "low" | "medium" | "high" | "critical";

export interface Rule {
  id: string;
  title: string;
  severity: AlertSeverity;
  /** MITRE ATT&CK technique, for the analyst and the report. */
  attack: string;
  /** Must return columns: dedup_key text, summary text, evidence jsonb. $1 = window in minutes. */
  sql: string;
  windowMinutes: number;
}

// The dedup key embeds a time bucket the size of the window: a burst yields one alert,
// a second burst an hour later yields a new one.
const bucket = (col = "min(at)") => `to_char(date_bin($1::int * interval '1 minute', ${col}, timestamptz '2000-01-01'), 'YYYY-MM-DD"T"HH24:MI')`;

export const RULES: Rule[] = [
  {
    id: "R1-brute-force",
    title: "Password brute force against one account",
    severity: "high",
    attack: "T1110.001",
    windowMinutes: 10,
    sql: `
      select actor || '@' || ${bucket()} as dedup_key,
             count(*) || ' failed sign-ins on ' || actor || ' from ' || count(distinct ip) || ' address(es)' as summary,
             jsonb_build_object('actor', actor, 'failures', count(*), 'ips', jsonb_agg(distinct ip)) as evidence
      from security_events
      where type = 'auth.sign_in.failure' and at > now() - $1::int * interval '1 minute' and actor is not null
      group by actor having count(*) >= 10`,
  },
  {
    id: "R2-credential-stuffing",
    title: "Credential stuffing / password spraying from one address",
    severity: "high",
    attack: "T1110.004",
    windowMinutes: 10,
    sql: `
      select ip || '@' || ${bucket()} as dedup_key,
             count(distinct actor) || ' different accounts tried from ' || ip as summary,
             jsonb_build_object('ip', ip, 'accounts', count(distinct actor), 'failures', count(*)) as evidence
      from security_events
      where type = 'auth.sign_in.failure' and at > now() - $1::int * interval '1 minute' and ip is not null
      group by ip having count(distinct actor) >= 5`,
  },
  {
    id: "R3-honeytoken",
    title: "Decoy account or decoy document touched",
    severity: "critical",
    attack: "T1078 / T1083",
    windowMinutes: 60,
    sql: `
      select 'event-' || id as dedup_key,
             'Honeytoken ' || (details->>'token') || ' triggered by ' || coalesce(actor, ip, 'unknown') as summary,
             jsonb_build_object('event_id', id, 'at', at, 'actor', actor, 'ip', ip, 'restaurant_id', restaurant_id,
                                'user_agent', user_agent, 'details', details) as evidence
      from security_events
      where type = 'honeytoken.triggered' and at > now() - $1::int * interval '1 minute'`,
  },
  {
    id: "R4-idor-enumeration",
    title: "Enumeration of document ids that belong to no one / to another tenant",
    severity: "high",
    attack: "T1087 / CWE-639",
    windowMinutes: 10,
    sql: `
      select actor || '@' || ${bucket()} as dedup_key,
             'User ' || actor || ' requested ' || count(distinct details->>'documentId') || ' unknown document ids' as summary,
             jsonb_build_object('user_id', actor, 'restaurant_id', min(restaurant_id::text), 'ids', count(distinct details->>'documentId'),
                                'ips', jsonb_agg(distinct ip)) as evidence
      from security_events
      where type = 'access.document_not_found' and at > now() - $1::int * interval '1 minute'
      group by actor having count(distinct details->>'documentId') >= 5`,
  },
  {
    id: "R5-scanner",
    title: "Vulnerability scanner walking decoy paths",
    severity: "medium",
    attack: "T1595.003",
    windowMinutes: 10,
    sql: `
      select ip || '@' || ${bucket()} as dedup_key,
             ip || ' probed ' || count(distinct details->>'path') || ' decoy paths' as summary,
             jsonb_build_object('ip', ip, 'paths', jsonb_agg(distinct details->>'path'), 'user_agent', min(user_agent)) as evidence
      from security_events
      where type = 'honeytoken.path_probe' and at > now() - $1::int * interval '1 minute' and ip is not null
      group by ip having count(distinct details->>'path') >= 3`,
  },
  {
    id: "R6-intake-abuse",
    title: "Forged intake webhooks or inbox address guessing",
    severity: "high",
    attack: "T1190",
    windowMinutes: 10,
    sql: `
      select coalesce(ip, 'unknown') || ':' || type || '@' || ${bucket()} as dedup_key,
             count(*) || ' × ' || type || ' from ' || coalesce(ip, 'unknown') as summary,
             jsonb_build_object('ip', ip, 'type', type, 'count', count(*)) as evidence
      from security_events
      where type in ('intake.signature_invalid', 'intake.unknown_inbox') and at > now() - $1::int * interval '1 minute'
      group by ip, type having count(*) >= 5`,
  },
  {
    id: "R7-poisoned-documents",
    title: "Campaign of malicious or poisoned documents against one restaurant",
    severity: "high",
    attack: "T1566.001",
    windowMinutes: 24 * 60,
    sql: `
      select restaurant_id::text || '@' || ${bucket()} as dedup_key,
             count(*) || ' malicious/poisoned documents for restaurant ' || restaurant_id as summary,
             jsonb_build_object('restaurant_id', restaurant_id, 'count', count(*), 'types', jsonb_agg(distinct type),
                                'senders', jsonb_agg(distinct actor) filter (where actor is not null)) as evidence
      from security_events
      where type in ('intake.malware', 'intake.dangerous_pdf', 'invoice.quarantined')
        and at > now() - $1::int * interval '1 minute' and restaurant_id is not null
      group by restaurant_id having count(*) >= 3`,
  },
  {
    id: "R8-throttled",
    title: "Sustained throttling on authentication endpoints",
    severity: "medium",
    attack: "T1110",
    windowMinutes: 10,
    sql: `
      select coalesce(ip, 'unknown') || '@' || ${bucket()} as dedup_key,
             count(*) || ' throttled auth requests from ' || coalesce(ip, 'unknown') as summary,
             jsonb_build_object('ip', ip, 'count', count(*)) as evidence
      from security_events
      where type = 'auth.rate_limited' and at > now() - $1::int * interval '1 minute'
      group by ip having count(*) >= 3`,
  },
  {
    id: "R9-runtime",
    title: "Suspicious activity inside a container (Falco)",
    severity: "critical",
    attack: "T1059 / T1610",
    windowMinutes: 60,
    sql: `
      select 'event-' || id as dedup_key,
             'Falco: ' || (details->>'rule') || ' in ' || coalesce(details->>'pod', 'unknown pod') as summary,
             jsonb_build_object('event_id', id, 'at', at, 'rule', details->>'rule', 'pod', details->>'pod',
                                'container', details->>'container', 'cmdline', details->>'cmdline') as evidence
      from security_events
      where type = 'runtime.falco' and severity in ('high', 'critical') and at > now() - $1::int * interval '1 minute'`,
  },
];

export interface NewAlert {
  rule: string;
  severity: AlertSeverity;
  summary: string;
  evidence: Record<string, unknown>;
}

/** Runs every rule once; returns only the alerts that are new. */
export async function runDetection(pool: Pool, rules: Rule[] = RULES): Promise<NewAlert[]> {
  const client: PoolClient = await pool.connect();
  const created: NewAlert[] = [];
  try {
    for (const rule of rules) {
      const { rows } = await client.query<{ dedup_key: string; summary: string; evidence: Record<string, unknown> }>(rule.sql, [rule.windowMinutes]);
      for (const row of rows) {
        const res = await client.query(
          `insert into security_alerts (rule, severity, dedup_key, summary, evidence)
           values ($1, $2, $3, $4, $5) on conflict (rule, dedup_key) do nothing returning id`,
          [rule.id, rule.severity, row.dedup_key, row.summary, row.evidence],
        );
        if (res.rowCount) created.push({ rule: rule.id, severity: rule.severity, summary: row.summary, evidence: row.evidence });
      }
    }
  } finally {
    client.release();
  }
  return created;
}

/** Ships new alerts: one JSON line each on stdout, plus a chat webhook when configured. */
export async function notify(alerts: NewAlert[], webhookUrl = process.env.ALERT_WEBHOOK_URL): Promise<void> {
  for (const alert of alerts) console.log(JSON.stringify({ security_alert: alert }));
  if (!webhookUrl || alerts.length === 0) return;
  // Slack- and Mattermost-compatible payload ("content" for Discord).
  const text = alerts.map((a) => `[${a.severity.toUpperCase()}] ${a.rule}: ${a.summary}`).join("\n");
  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, content: text }),
      signal: AbortSignal.timeout(5000),
    });
  } catch (err) {
    console.error("[detection] webhook delivery failed", err instanceof Error ? err.message : err);
  }
}

export function detectorConnectionString(): string | undefined {
  // In development the owner role is an acceptable stand-in; production sets the dedicated role.
  return process.env.DETECTOR_DATABASE_URL || process.env.DATABASE_URL;
}
