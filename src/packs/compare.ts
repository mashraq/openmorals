import { defaultDeleteBylaws } from '../guards/delete.js';
import { DEFAULT_FANOUT, defaultSpawns } from '../tokens/agents.js';
import { matchesAllowTarget } from '../guards/destructive.js';
import { defaultDocumentBylaws } from '../guards/document.js';
import { defaultLearnBylaws } from '../guards/learn.js';
import { defaultReadsBylaws } from '../guards/reads.js';
import { defaultMcpAddBylaws } from '../guards/mcp-add.js';
import { defaultDataClass, defaultOutboundBylaws } from '../outbound/guard.js';
import type { AdapterHost, Bylaws, Decision, LearnBylaws, Limit, Loosening, ReadsBylaws } from '../types.js';
import { ADAPTER_HOSTS, DATA_CLASSES, decisionRank, replaceRank, steerRank } from '../types.js';

export type { Loosening } from '../types.js';

/**
 * The `candidate` of an `ignored` entry for a project rule that shares an id with a user rule.
 * Nothing was loosened: the project's rule is kept beside the user's, which is unchanged.
 */
export const RULE_KEPT_BESIDE = '(changed copy, added beside the user rule)';

/** True for an `ignored` entry that records a project rule kept beside a user rule of the same id. */
export function isRuleKeptBeside(l: Loosening): boolean {
  return l.field.startsWith('rules.') && l.candidate === RULE_KEPT_BESIDE;
}

function limitAtLeastAsStrict(c: number, b: number): boolean {
  if (b === 0) return true;
  if (c === 0) return false;
  return c <= b;
}

/**
 * One walk over every setting that can loosen a policy. With `fix` off it only reports; with `fix`
 * on it also writes the baseline value back into `c` wherever `c` is looser, so the result is at
 * least as strict as `b` field by field. `loosenings` (packs) and `tighten` (the user floor) both
 * call this, so the two can never disagree about what counts as looser.
 */
function walk(c: Bylaws, b: Bylaws, fix: boolean): Loosening[] {
  const out: Loosening[] = [];
  const dec = (field: string, cv: Decision, bv: Decision, set: (d: Decision) => void): void => {
    if (decisionRank(cv) < decisionRank(bv)) {
      out.push({ field, candidate: cv, baseline: bv });
      if (fix) set(bv);
    }
  };
  const flag = (field: string, cv: boolean, bv: boolean, set: () => void): void => {
    if (bv && !cv) {
      out.push({ field, candidate: 'false', baseline: 'true' });
      if (fix) set();
    }
  };
  const lim = (field: string, cl: Limit, bl: Limit): void => {
    for (const f of ['soft', 'hard', 'step'] as const) {
      if (f === 'step' && cl.soft === 0) continue;
      if (!limitAtLeastAsStrict(cl[f], bl[f])) {
        out.push({ field: `${field}.${f}`, candidate: String(cl[f]), baseline: String(bl[f]) });
        if (fix) cl[f] = bl[f];
      }
    }
    if (fix && cl.hard > 0 && cl.soft > cl.hard) cl.soft = cl.hard;
  };
  /** An exemption list: every candidate entry must already be exempt in the baseline. */
  const exempt = (field: string, list: string[], ok: (x: string) => boolean, none: string, set: (l: string[]) => void): void => {
    const bad = list.filter((x) => !ok(x));
    for (const x of bad) out.push({ field, candidate: x, baseline: none });
    if (fix && bad.length > 0) set(list.filter(ok));
  };
  /** A protected list: every baseline entry must still be in the candidate. */
  const kept = (field: string, list: string[], base: readonly string[], set: (l: string[]) => void): void => {
    const missing = base.filter((x) => !list.includes(x));
    for (const x of missing) out.push({ field, candidate: '(missing)', baseline: x });
    if (fix && missing.length > 0) set([...list, ...missing]);
  };
  const cg = c.guards;
  const bg = b.guards;
  dec('guards.destructive.decision', cg.destructive.decision, bg.destructive.decision, (d) => (cg.destructive.decision = d));
  exempt('guards.destructive.allow_targets', cg.destructive.allow_targets, (t) => matchesAllowTarget(t, bg.destructive.allow_targets), '(not allowed)', (l) => (cg.destructive.allow_targets = l));
  dec('guards.online-delete.decision', cg['online-delete'].decision, bg['online-delete'].decision, (d) => (cg['online-delete'].decision = d));
  dec('guards.secrets.read', cg.secrets.read, bg.secrets.read, (d) => (cg.secrets.read = d));
  dec('guards.secrets.write', cg.secrets.write, bg.secrets.write, (d) => (cg.secrets.write = d));
  dec('guards.secrets.send', cg.secrets.send, bg.secrets.send, (d) => (cg.secrets.send = d));
  flag('guards.secrets.hard', cg.secrets.hard, bg.secrets.hard, () => (cg.secrets.hard = true));
  dec('guards.self-protect.decision', cg['self-protect'].decision, bg['self-protect'].decision, (d) => (cg['self-protect'].decision = d));
  // The self-protect tripwire (0.58.0): absent is on.
  flag('guards.self-protect.stop', cg['self-protect'].stop !== false, bg['self-protect'].stop !== false, () => delete cg['self-protect'].stop);
  lim('guards.budget.tool_calls', cg.budget.tool_calls, bg.budget.tool_calls);
  lim('guards.budget.tokens', cg.budget.tokens, bg.budget.tokens);
  if (bg.budget.cost !== undefined) {
    if (cg.budget.cost === undefined) {
      if (bg.budget.cost.soft > 0 || bg.budget.cost.hard > 0) out.push({ field: 'guards.budget.cost', candidate: '(missing)', baseline: `${bg.budget.cost.soft}/${bg.budget.cost.hard}` });
      if (fix) cg.budget.cost = { ...bg.budget.cost };
    } else lim('guards.budget.cost', cg.budget.cost, bg.budget.cost);
  }
  // Token control (0.36.0): absent means the transcript is read, no per-agent limit, spawns ask at 25 and a fan-out of 10.
  flag('guards.budget.transcript', cg.budget.transcript ?? true, bg.budget.transcript ?? true, () => (cg.budget.transcript = true));
  if (cg.budget.agent_tool_calls !== undefined || bg.budget.agent_tool_calls !== undefined) {
    const ca = { ...(cg.budget.agent_tool_calls ?? { soft: 0, hard: 0, step: 100 }) };
    lim('guards.budget.agent_tool_calls', ca, bg.budget.agent_tool_calls ?? { soft: 0, hard: 0, step: 100 });
    if (fix) cg.budget.agent_tool_calls = ca;
  }
  if (cg.budget.spawns !== undefined || bg.budget.spawns !== undefined) {
    const cs = { ...(cg.budget.spawns ?? defaultSpawns()) };
    lim('guards.budget.spawns', cs, bg.budget.spawns ?? defaultSpawns());
    if (fix) cg.budget.spawns = cs;
  }
  const cf = cg.budget.fanout ?? DEFAULT_FANOUT;
  const bf = bg.budget.fanout ?? DEFAULT_FANOUT;
  if (!limitAtLeastAsStrict(cf, bf)) {
    out.push({ field: 'guards.budget.fanout', candidate: String(cf), baseline: String(bf) });
    if (fix) cg.budget.fanout = bf;
  }
  dec('guards.loop.decision', cg.loop.decision, bg.loop.decision, (d) => (cg.loop.decision = d));
  dec('guards.taint.decision', cg.taint.decision, bg.taint.decision, (d) => (cg.taint.decision = d));
  const trusted = new Set(bg.taint.trusted_hosts.map((h) => h.toLowerCase()));
  exempt('guards.taint.trusted_hosts', cg.taint.trusted_hosts, (h) => trusted.has(h.toLowerCase()), '(not trusted)', (l) => (cg.taint.trusted_hosts = l));
  kept('guards.taint.private_paths', cg.taint.private_paths ?? [], bg.taint.private_paths ?? [], (l) => (cg.taint.private_paths = l));
  flag('guards.inbound.enabled', cg.inbound.enabled, bg.inbound.enabled, () => (cg.inbound.enabled = true));
  dec('guards.inbound.decision', cg.inbound.decision, bg.inbound.decision, (d) => (cg.inbound.decision = d));
  if (cg.inbound.max_bytes < bg.inbound.max_bytes) {
    out.push({ field: 'guards.inbound.max_bytes', candidate: String(cg.inbound.max_bytes), baseline: String(bg.inbound.max_bytes) });
    if (fix) cg.inbound.max_bytes = bg.inbound.max_bytes;
  }
  const cd = cg.document ?? (cg.document = defaultDocumentBylaws());
  const bd = bg.document ?? defaultDocumentBylaws();
  dec('guards.document.decision', cd.decision, bd.decision, (d) => (cd.decision = d));
  if (cd.shrink_percent > bd.shrink_percent) {
    out.push({ field: 'guards.document.shrink_percent', candidate: String(cd.shrink_percent), baseline: String(bd.shrink_percent) });
    if (fix) cd.shrink_percent = bd.shrink_percent;
  }
  if (cd.min_removed_bytes > bd.min_removed_bytes) {
    out.push({ field: 'guards.document.min_removed_bytes', candidate: String(cd.min_removed_bytes), baseline: String(bd.min_removed_bytes) });
    if (fix) cd.min_removed_bytes = bd.min_removed_bytes;
  }
  kept('guards.document.extensions', cd.extensions, bd.extensions, (l) => (cd.extensions = l));
  const excluded = new Set(bd.exclude);
  exempt('guards.document.exclude', cd.exclude, (x) => excluded.has(x), '(not excluded)', (l) => (cd.exclude = l));
  const cdl = cg.delete ?? (cg.delete = defaultDeleteBylaws());
  const bdl = bg.delete ?? defaultDeleteBylaws();
  dec('guards.delete.decision', cdl.decision, bdl.decision, (d) => (cdl.decision = d));
  if (steerRank(cdl.steer) < steerRank(bdl.steer)) {
    out.push({ field: 'guards.delete.steer', candidate: cdl.steer, baseline: bdl.steer });
    if (fix) cdl.steer = bdl.steer;
  }
  // The replace guard (0.24.0): absent means off. Only a baseline `keep` can be loosened; an absent section stays absent.
  if (replaceRank(cg.replace?.steer) < replaceRank(bg.replace?.steer)) {
    out.push({ field: 'guards.replace.steer', candidate: cg.replace?.steer ?? 'off', baseline: bg.replace?.steer ?? 'off' });
    if (fix) cg.replace = { steer: bg.replace?.steer ?? 'off' };
  }
  // The packages guard (0.32.0): absent means ask. A section is written only when one side has one.
  if (cg.packages !== undefined || bg.packages !== undefined) {
    const cp = cg.packages?.decision ?? 'ask';
    const bp = bg.packages?.decision ?? 'ask';
    dec('guards.packages.decision', cp, bp, (d) => (cg.packages = { decision: d }));
  }
  // The unknown-tools check (0.41.0): absent means ask with no names allowed. A name allowed must already be allowed below.
  if (cg['unknown-tools'] !== undefined || bg['unknown-tools'] !== undefined) {
    const cu = cg['unknown-tools'] ?? { decision: 'ask' as Decision };
    const bu = bg['unknown-tools'] ?? { decision: 'ask' as Decision };
    const set = (): { decision: Decision; allow?: string[] } => (cg['unknown-tools'] = cg['unknown-tools'] ?? { decision: cu.decision, ...(cu.allow !== undefined ? { allow: [...cu.allow] } : {}) });
    dec('guards.unknown-tools.decision', cu.decision, bu.decision, (d) => (set().decision = d));
    const base = bu.decision === 'allow' ? null : (bu.allow ?? []);
    if (base !== null) exempt('guards.unknown-tools.allow', [...(cu.allow ?? [])], (x) => base.includes(x), '(not allowed)', (l) => (set().allow = l));
  }
  // The tripwire (0.57.0): absent or 0 is off, the loosest; a lower count stops sooner.
  if (cg.stop !== undefined || bg.stop !== undefined) {
    const cs = cg.stop?.after_denies ?? 0;
    const bs = bg.stop?.after_denies ?? 0;
    if (!limitAtLeastAsStrict(cs, bs)) {
      out.push({ field: 'guards.stop.after_denies', candidate: String(cs), baseline: String(bs) });
      if (fix) cg.stop = { after_denies: bs };
    }
  }
  // The learn guard (0.35.0): absent means ask with a 10000-token budget. A budget of 0 is no size check, the loosest.
  if (cg.learn !== undefined || bg.learn !== undefined) {
    const cl = cg.learn ?? defaultLearnBylaws();
    const bl = bg.learn ?? defaultLearnBylaws();
    const set = (): LearnBylaws => (cg.learn = cg.learn ?? { decision: cl.decision, tokens: cl.tokens });
    dec('guards.learn.decision', cl.decision, bl.decision, (d) => (set().decision = d));
    const loose = (t: number): number => (t === 0 ? Infinity : t);
    if (loose(cl.tokens) > loose(bl.tokens)) {
      out.push({ field: 'guards.learn.tokens', candidate: String(cl.tokens), baseline: String(bl.tokens) });
      if (fix) set().tokens = bl.tokens;
    }
  }
  // The reads guard: its own key, compared field by field and kept whole, so a project file can tighten it, never loosen it.
  if (cg.reads !== undefined || bg.reads !== undefined) {
    const cr = cg.reads ?? defaultReadsBylaws();
    const br = bg.reads ?? defaultReadsBylaws();
    const set = (): ReadsBylaws => (cg.reads = cg.reads ?? { cross_project_reads: cr.cross_project_reads, store_reads: cr.store_reads });
    dec('guards.reads.cross_project_reads', cr.cross_project_reads, br.cross_project_reads, (d) => (set().cross_project_reads = d));
    dec('guards.reads.store_reads', cr.store_reads, br.store_reads, (d) => (set().store_reads = d));
  }
  // The mcp-add guard: its own key, so a project file can tighten it, never loosen it.
  if (cg['mcp-add'] !== undefined || bg['mcp-add'] !== undefined) {
    const cm = cg['mcp-add'] ?? defaultMcpAddBylaws();
    const bm = bg['mcp-add'] ?? defaultMcpAddBylaws();
    dec('guards.mcp-add.decision', cm.decision, bm.decision, (d) => (cg['mcp-add'] = { decision: d }));
  }
  const co = cg.outbound ?? (cg.outbound = defaultOutboundBylaws());
  const bo = bg.outbound ?? defaultOutboundBylaws();
  for (const k of ['credential', 'lookalike', 'ip_host', 'dangerous_target', 'link_mismatch', 'recipient'] as const) dec(`guards.outbound.${k}`, co[k], bo[k], (d) => (co[k] = d));
  for (const k of ['lookalike_credential', 'code_relay'] as const) dec(`guards.outbound.${k}`, co[k], bo[k], (d) => (co[k] = d === 'deny' ? 'deny' : 'ask'));
  if (co.code_minutes < bo.code_minutes) {
    out.push({ field: 'guards.outbound.code_minutes', candidate: String(co.code_minutes), baseline: String(bo.code_minutes) });
    if (fix) co.code_minutes = bo.code_minutes;
  }
  const baseSites = new Set(b.sites ?? []);
  exempt('sites', c.sites ?? [], (x) => baseSites.has(x), '(not listed)', (l) => (c.sites = l));
  kept('protect', c.protect ?? [], b.protect ?? [], (l) => (c.protect = l));
  kept('project_protect', c.project_protect ?? [], b.project_protect ?? [], (l) => (c.project_protect = l));
  for (const k of DATA_CLASSES) {
    const cc = c.data_classes?.[k] ?? defaultDataClass(k);
    const bc = b.data_classes?.[k] ?? defaultDataClass(k);
    const put = (v: { decision: Decision; sites: string[] }): void => {
      c.data_classes = { ...(c.data_classes ?? {}), [k]: v };
    };
    dec(`data_classes.${k}.decision`, cc.decision, bc.decision, (d) => put({ ...cc, decision: d }));
    const classSites = new Set(bc.sites);
    exempt(`data_classes.${k}.sites`, cc.sites, (x) => classSites.has(x), '(not listed)', (l) => put({ ...(c.data_classes?.[k] ?? cc), sites: l }));
  }
  for (const r of b.rules) {
    const m = c.rules.find((x) => x.id === r.id);
    if (m === undefined) {
      out.push({ field: `rules.${r.id}`, candidate: '(missing)', baseline: r.decision });
      if (fix) c.rules.push(copyRule(r));
      continue;
    }
    // The hosts a rule applies to (absent: every host): the candidate must still name every host the baseline's rule
    // applies on, so a narrower list (or a list where the baseline has none) is looser. Fixed by the union, or by
    // dropping the list when the baseline has none.
    const lost = hostsLost(m.hosts, r.hosts);
    if (lost.length > 0) {
      out.push({ field: `rules.${r.id}.hosts`, candidate: m.hosts === undefined ? '(every host)' : m.hosts.join(', '), baseline: r.hosts === undefined ? '(every host)' : r.hosts.join(', ') });
      if (fix) {
        if (r.hosts === undefined) delete m.hosts;
        else m.hosts = [...(m.hosts ?? []), ...lost];
      }
    }
    dec(`rules.${r.id}.decision`, m.decision, r.decision, (d) => (m.decision = d === 'deny' ? 'deny' : 'ask'));
    flag(`rules.${r.id}.hard`, m.hard, r.hard, () => (m.hard = true));
    flag(`rules.${r.id}.stop`, m.stop === true, r.stop === true, () => (m.stop = true));
    for (const f of ['tool', 'command', 'path', 'content', 'detector', 'network'] as const) {
      const cv = m.match[f] === undefined ? '(none)' : typeof m.match[f] === 'string' ? (m.match[f] as string) : JSON.stringify(m.match[f]);
      const bv = r.match[f] === undefined ? '(none)' : typeof r.match[f] === 'string' ? (r.match[f] as string) : JSON.stringify(r.match[f]);
      if (cv !== bv) {
        out.push({ field: `rules.${r.id}.match.${f}`, candidate: cv, baseline: bv });
        if (fix) m.match = { ...r.match };
      }
    }
  }
  flag('audit.enabled', c.audit.enabled, b.audit.enabled, () => (c.audit.enabled = true));
  flag('defer', c.defer ?? false, b.defer ?? false, () => (c.defer = true));
  flag('reviewer.enabled', c.reviewer.enabled, b.reviewer.enabled, () => (c.reviewer.enabled = true));
  dec('reviewer.on_escalate', c.reviewer.on_escalate, b.reviewer.on_escalate, (d) => (c.reviewer.on_escalate = d === 'deny' ? 'deny' : 'ask'));
  const hosts = new Set(b.sandbox.network.allow_hosts);
  exempt('sandbox.network.allow_hosts', c.sandbox.network.allow_hosts, (h) => hosts.has(h), '(not allowed)', (l) => (c.sandbox.network.allow_hosts = l));
  const writes = new Set(b.sandbox.write.allow);
  exempt('sandbox.write.allow', c.sandbox.write.allow, (w) => writes.has(w), '(not writable)', (l) => (c.sandbox.write.allow = l));
  kept('sandbox.read.deny', c.sandbox.read.deny, b.sandbox.read.deny, (l) => (c.sandbox.read.deny = l));
  kept('sandbox.write.protected_paths', c.sandbox.write.protected_paths ?? [], b.sandbox.write.protected_paths ?? [], (l) => (c.sandbox.write.protected_paths = l));
  const baseFree = b.merge?.review_free ?? [];
  exempt('merge.review_free', c.merge?.review_free ?? [], (x) => baseFree.some((y) => y === x), '(not switched on)', (l) => (c.merge = { ...c.merge, review_free: baseFree.filter((y) => l.includes(y)), always_review: c.merge?.always_review ?? [] }));
  kept('merge.always_review', c.merge?.always_review ?? [], b.merge?.always_review ?? [], (l) => (c.merge = { ...c.merge, review_free: c.merge?.review_free ?? [], always_review: l }));
  kept('merge.boundary_paths', c.merge?.boundary_paths ?? [], b.merge?.boundary_paths ?? [], (l) => (c.merge = { ...c.merge, review_free: c.merge?.review_free ?? [], always_review: c.merge?.always_review ?? [], boundary_paths: l }));
  return out;
}

/** A rule copied so the copy shares no object with it (its `match` and its `hosts`). */
function copyRule<R extends Bylaws['rules'][number]>(r: R): R {
  return { ...r, match: { ...r.match }, ...(r.hosts !== undefined ? { hosts: [...r.hosts] } : {}) };
}

/**
 * The hosts a baseline rule applies on that the candidate's copy no longer does: none when the candidate names no hosts
 * (every host); every host when only the candidate names some, reported as the hosts it leaves out.
 */
function hostsLost(candidate: readonly AdapterHost[] | undefined, baseline: readonly AdapterHost[] | undefined): AdapterHost[] {
  if (candidate === undefined) return [];
  const base = baseline ?? ADAPTER_HOSTS;
  return base.filter((h) => !candidate.includes(h));
}

/**
 * `candidate` with every setting looser than `baseline` replaced by the baseline's (the walk `tighten` uses, without its
 * user-level-only reset): what an invalid file whose only fault is its `principles:` or `disclaimer:` enforces (0.25.0).
 */
export function atLeastAsStrict(candidate: Bylaws, baseline: Bylaws): Bylaws {
  const c = JSON.parse(JSON.stringify(candidate)) as Bylaws;
  walk(c, baseline, true);
  return c;
}

/** Every setting in which `candidate` is looser than `baseline` (a pack against the defaults, a team file against a personal one). */
export function loosenings(candidate: Bylaws, baseline: Bylaws): Loosening[] {
  return walk(JSON.parse(JSON.stringify(candidate)) as Bylaws, baseline, false);
}

/**
 * Settings that only the user-level file may set: where the reviewer sends text, under which key
 * and model, and how long it may take; (0.17.0) the sandbox's protected paths; and (0.20.0) `sites`
 * and `data_classes`. A project file naming them is ignored (and reported).
 */
function userOnly(c: Bylaws, floor: Bylaws, out: Loosening[]): void {
  const r = c.reviewer;
  const f = floor.reviewer;
  for (const k of ['provider', 'model', 'api_key_env', 'timeout_ms', 'base_url', 'auth'] as const) {
    if (r[k] !== f[k]) out.push({ field: `reviewer.${k}`, candidate: String(r[k] ?? '(unset)'), baseline: `${String(f[k] ?? '(unset)')} (user-level only)` });
  }
  if (JSON.stringify(r.compat ?? null) !== JSON.stringify(f.compat ?? null)) out.push({ field: 'reviewer.compat', candidate: JSON.stringify(r.compat ?? null), baseline: `${JSON.stringify(f.compat ?? null)} (user-level only)` });
  if (r.enabled !== f.enabled) out.push({ field: 'reviewer.enabled', candidate: String(r.enabled), baseline: `${String(f.enabled)} (user-level only)` });
  if (c.guards.inbound.notify !== floor.guards.inbound.notify) out.push({ field: 'guards.inbound.notify', candidate: String(c.guards.inbound.notify), baseline: `${String(floor.guards.inbound.notify)} (user-level only)` });
  if ((c.guards.inbound.judge ?? false) !== (floor.guards.inbound.judge ?? false)) out.push({ field: 'guards.inbound.judge', candidate: String(c.guards.inbound.judge ?? false), baseline: `${String(floor.guards.inbound.judge ?? false)} (user-level only)` });
  c.reviewer = { ...f, on_escalate: r.on_escalate };
  c.guards.inbound.notify = floor.guards.inbound.notify;
  if (JSON.stringify(c.guards.budget.prices ?? {}) !== JSON.stringify(floor.guards.budget.prices ?? {})) out.push({ field: 'guards.budget.prices', candidate: `${Object.keys(c.guards.budget.prices ?? {}).length} models`, baseline: `${Object.keys(floor.guards.budget.prices ?? {}).length} models (user-level only)` });
  if (JSON.stringify(c.sites ?? []) !== JSON.stringify(floor.sites ?? [])) out.push({ field: 'sites', candidate: `${(c.sites ?? []).length} sites`, baseline: `${(floor.sites ?? []).length} sites (user-level only)` });
  if (floor.sites === undefined) delete c.sites;
  else c.sites = [...floor.sites];
  if (JSON.stringify(c.data_classes ?? {}) !== JSON.stringify(floor.data_classes ?? {})) out.push({ field: 'data_classes', candidate: JSON.stringify(c.data_classes ?? {}).slice(0, 120), baseline: `${JSON.stringify(floor.data_classes ?? {}).slice(0, 120)} (user-level only)` });
  if (floor.data_classes === undefined) delete c.data_classes;
  else c.data_classes = JSON.parse(JSON.stringify(floor.data_classes)) as NonNullable<Bylaws['data_classes']>;
  const cp = c.sandbox.write.protected_paths;
  const fp = floor.sandbox.write.protected_paths;
  if (JSON.stringify(cp ?? []) !== JSON.stringify(fp ?? [])) out.push({ field: 'sandbox.write.protected_paths', candidate: JSON.stringify(cp ?? []), baseline: `${JSON.stringify(fp ?? [])} (user-level only)` });
  if (fp === undefined) delete c.sandbox.write.protected_paths;
  else c.sandbox.write.protected_paths = [...fp];
  if (floor.guards.budget.prices === undefined) delete c.guards.budget.prices;
  else c.guards.budget.prices = { ...floor.guards.budget.prices };
  if (floor.guards.inbound.judge === undefined) delete c.guards.inbound.judge;
  else c.guards.inbound.judge = floor.guards.inbound.judge;
  // Daily guidance in the hook (0.29.0) spends the person's tokens, so only their own file can switch it on, as inbound.notify.
  const cga = c.guidance?.first_activity ?? false;
  const fga = floor.guidance?.first_activity ?? false;
  if (cga !== fga) out.push({ field: 'guidance.first_activity', candidate: String(cga), baseline: `${String(fga)} (user-level only)` });
  if (floor.guidance === undefined) delete c.guidance;
  else c.guidance = { ...floor.guidance };
}

/**
 * The user floor: merges a project file over the user-level bylaws so the result is never looser
 * than `floor` in any setting. A project may add rules, raise a decision, lower a limit, drop an
 * exemption and add a protected path; anything looser is replaced by the floor's value and listed.
 * The user's rules are always kept as written; the project's rules are added beside them.
 */
export function tighten(candidate: Bylaws, floor: Bylaws): { bylaws: Bylaws; ignored: Loosening[] } {
  const c = JSON.parse(JSON.stringify(candidate)) as Bylaws;
  const ignored: Loosening[] = [];
  userOnly(c, floor, ignored);
  const sameRule = (a: Bylaws['rules'][number], b: Bylaws['rules'][number]): boolean => JSON.stringify(a) === JSON.stringify(b);
  const projectRules = c.rules.filter((r) => !floor.rules.some((u) => sameRule(u, r)));
  for (const r of projectRules) {
    if (floor.rules.some((u) => u.id === r.id)) ignored.push({ field: `rules.${r.id}`, candidate: RULE_KEPT_BESIDE, baseline: '(user rule kept as written)' });
  }
  c.rules = [...floor.rules.map((r) => copyRule(r)), ...projectRules];
  ignored.push(...walk(c, floor, true));
  return { bylaws: c, ignored };
}
