// Token Launch Radar — the valuation model (radar-2, peer-anchored).
//
// One sealed DefiLlama snapshot in, one ranked board out. No protocol name is ever
// special-cased: every figure below is computed from the snapshot's own records.
//
// The idea: a pre-token protocol's launch value is anchored to what the market
// already pays for the tokens of comparable protocols that DO trade. For each
// category, the live protocols in the snapshot give a market multiple
// (median market-cap / TVL). A pre-token protocol starts from its own TVL times
// its category's multiple, then three adjustments from its own record:
//
//   growth    — its 7-day TVL change, clamped, damped by GROWTH_WEIGHT.
//   maturity  — how long DefiLlama has tracked it with no token: a protocol that
//               has run for years tokenless is a deliberate launch candidate, so
//               age raises the multiple toward MATURITY_CEIL.
//   breadth   — live on more chains, a wider surface for a launch.
//
// implied = TVL x peerMultiple(category) x growthMult x maturityMult x breadthMult
//
// Category multiples are shrunk toward the global median by peer count, so a
// category with two live peers cannot dominate the board on thin evidence.
//
// The board ranks pre-token protocols only. It covers the snapshot's whole
// watchlist (the floor) and adds the strongest early protocols below the floor
// that pass the same derivative screen the watchlist itself uses: a wrapped,
// staked, bridged or versioned product of a token that already trades is not a
// launch that has not happened yet. Protocols whose token already trades are
// never ranked; the dashboard shows the top of them separately as the market
// reference the multiples came from.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, stated in the dashboard so a reader can re-run the maths. */
export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_base: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_mult: number;
  breadth_per_chain: number;
  breadth_max_extra_chains: number;
  peer_shrinkage: number;
  min_peers: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.6,
  growth_floor: -50,
  growth_cap: 100,
  maturity_base: 0.7,
  maturity_range: 0.3,
  maturity_days: 1460,
  unknown_age_mult: 0.85,
  breadth_per_chain: 0.04,
  breadth_max_extra_chains: 5,
  peer_shrinkage: 3,
  min_peers: 3,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-2 peer-anchored';

/** How many early (below-floor) protocols the board adds to the watchlist's 40. */
export const EARLY_ROWS = 170;

/** How many live-token protocols the dashboard's market reference carries. */
export const LIVE_ROWS = 24;

/** Categories that are products of a token that already trades, never a fresh launch. */
const DERIVATIVE_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Cross Chain Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whole words that mark a wrapped or staked product in a protocol's name. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** Exchange names a product may begin with. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whether the record shows no token: no market cap, no CoinGecko id, no symbol. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a pre-token protocol is a launch candidate rather than a derivative product. */
export function isLaunchCandidate(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && DERIVATIVE_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((x) => p.name.startsWith(`${x} `) || p.name === x)) return false;
  return true;
}

const DAY_MS = 86_400_000;

/** Whole days from `listedAt` to `asOf`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

function median(values: number[]): number {
  const sorted = [...values].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** One category's peer evidence: how many live protocols, and their raw median multiple. */
export interface PeerStats {
  peers: number;
  raw_multiple: number | null;
  multiple: number;
}

/**
 * The peer table: for every category, the market multiple implied by the live
 * protocols in the snapshot, shrunk toward the global median by peer count.
 */
export function peerTable(snapshot: Snapshot, model: ModelConstants = MODEL): { global: number; byCategory: Map<string, PeerStats> } {
  const ratiosByCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    all.push(ratio);
    if (p.category !== null) {
      const list = ratiosByCategory.get(p.category) ?? [];
      list.push(ratio);
      ratiosByCategory.set(p.category, list);
    }
  }
  const global = all.length > 0 ? median(all) : 0.15;
  const byCategory = new Map<string, PeerStats>();
  for (const [category, ratios] of ratiosByCategory) {
    const raw = median(ratios);
    const multiple =
      ratios.length >= model.min_peers
        ? (ratios.length * raw + model.peer_shrinkage * global) / (ratios.length + model.peer_shrinkage)
        : global;
    byCategory.set(category, { peers: ratios.length, raw_multiple: raw, multiple });
  }
  return { global, byCategory };
}

/** The multiple one protocol is valued at: its category's shrunk peer multiple, or the global median. */
export function multipleFor(
  p: SnapshotProtocol,
  peers: { global: number; byCategory: Map<string, PeerStats> },
): { multiple: number; peerCount: number } {
  if (p.category !== null) {
    const stats = peers.byCategory.get(p.category);
    if (stats !== undefined) return { multiple: stats.multiple, peerCount: stats.peers };
  }
  return { multiple: peers.global, peerCount: 0 };
}

/** The full scoring of one protocol: every multiplier, so the dashboard can show its working. */
export interface Score {
  implied: number;
  multiple: number;
  peerCount: number;
  growthPct: number | null;
  growthMult: number;
  maturityMult: number;
  breadthMult: number;
  age: number | null;
}

export function score(p: SnapshotProtocol, snapshot: Snapshot, peers: { global: number; byCategory: Map<string, PeerStats> }, model: ModelConstants = MODEL): Score {
  const { multiple, peerCount } = multipleFor(p, peers);
  const age = ageDays(snapshot.as_of, p.listed_at);
  const growthPct = p.change_7d === null ? null : Math.min(model.growth_cap, Math.max(model.growth_floor, p.change_7d));
  const growthMult = growthPct === null ? 1 : 1 + (growthPct / 100) * model.growth_weight;
  const maturityMult =
    age === null
      ? model.unknown_age_mult
      : model.maturity_base + (Math.min(age, model.maturity_days) / model.maturity_days) * model.maturity_range;
  const breadthMult = 1 + model.breadth_per_chain * Math.min(Math.max(p.chains.length - 1, 0), model.breadth_max_extra_chains);
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * growthMult * maturityMult * breadthMult));
  return { implied, multiple, peerCount, growthPct, growthMult, maturityMult, breadthMult, age };
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** One row of board.json. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  token_status: 'pre-token';
  on_watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: {
    peer_multiple: number;
    peer_count: number;
    growth_pct: number | null;
    growth_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
  };
  farm_steps: string[];
}

/** The protocols the board ranks, most valuable first, ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const peers = peerTable(snapshot, model);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watchlist = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isLaunchCandidate(p) && p.tvl_usd < snapshot.floor_usd)
    .map((p) => ({ p, s: score(p, snapshot, peers, model) }))
    .sort((a, b) => b.s.implied - a.s.implied || (a.p.slug < b.p.slug ? -1 : 1))
    .slice(0, EARLY_ROWS);
  for (const { p } of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => ({ p, s: score(p, snapshot, peers, model) }));
  scored.sort((a, b) => b.s.implied - a.s.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map(({ p, s }, i) => ({
    rank: i + 1,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    listed_at: p.listed_at,
    token_status: 'pre-token' as const,
    on_watchlist: watchlist.has(p.slug),
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      peer_multiple: round4(s.multiple),
      peer_count: s.peerCount,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      breadth_multiplier: round4(s.breadthMult),
    },
    farm_steps: farmPlan(p, s.age),
  }));
}

/** Gas for one transaction on a chain, in dollars: the chains differ by two orders of magnitude. */
const CHAIN_GAS: Record<string, number> = {
  Ethereum: 12,
  Solana: 0.05,
  Base: 0.25,
  Arbitrum: 0.35,
  Optimism: 0.3,
  Polygon: 0.05,
  'BNB Chain': 0.4,
  Avalanche: 0.5,
  zkSync: 0.3,
  Linea: 0.3,
  Scroll: 0.35,
  Mantle: 0.1,
  Sui: 0.05,
  Aptos: 0.05,
};

function gasFor(chain: string): number {
  return CHAIN_GAS[chain] ?? 1;
}

function money(n: number): string {
  return n % 1 === 0 ? `$${n}` : `$${n.toFixed(2)}`;
}

/** Working capital for one farm position, scaled to the protocol's own size. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 500;
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 100_000_000) return 150;
  if (p.tvl_usd >= 10_000_000) return 75;
  return 40;
}

/** How long a position must season, from the protocol's age: younger protocols qualify slower. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  if (age < 730) return 30;
  return 21;
}

interface Playbook {
  open: (name: string, chain: string, capital: number) => string;
  deepen: (name: string, chain: string, capital: number) => string;
  weekly: string;
}

const PLAYBOOKS: { match: (category: string) => boolean; book: Playbook }[] = [
  {
    match: (c) => c.includes('lend') || c.includes('cdp') || c.includes('collateral'),
    book: {
      open: (n, ch, cap) => `Supply ${money(cap)} of USDC as collateral on ${n} (${ch}) and leave the borrow side untouched for the first week`,
      deepen: (n, ch, cap) => `Borrow ${money(Math.round(cap * 0.4))} of USDC against the position on ${n} and re-supply it once, a single loop, so both sides of the market see the wallet`,
      weekly: 'Repay a slice and re-borrow, or top the collateral up by a few dollars',
    },
  },
  {
    match: (c) => c.includes('dex') || c.includes('swap'),
    book: {
      open: (n, ch, cap) => `Add ${money(cap)} of liquidity to the busiest USDC pair on ${n} (${ch}), split evenly on both sides of the pool`,
      deepen: (n, ch, cap) => `Route two swaps of about ${money(Math.round(cap * 0.2))} each through ${n} on different days, so the wallet shows as a trader as well as a liquidity provider`,
      weekly: 'Make one swap and re-check the position range',
    },
  },
  {
    match: (c) => c.includes('perpetual') || c.includes('derivative') || c.includes('options'),
    book: {
      open: (n, ch, cap) => `Deposit ${money(cap)} of USDC margin on ${n} (${ch}) and open one small position, no more than a fifth of the margin at risk`,
      deepen: (n, ch) => `Close the first position on ${n} and open a second in the opposite direction a few days later, keeping total volume steady rather than large`,
      weekly: 'Open and close one small position',
    },
  },
  {
    match: (c) => c.includes('yield') || c.includes('curator') || c.includes('allocator') || c.includes('vault'),
    book: {
      open: (n, ch, cap) => `Deposit ${money(cap)} of USDC into the largest vault on ${n} (${ch}) and keep the vault shares in the same wallet`,
      deepen: (n, ch, cap) => `Split a second ${money(Math.round(cap * 0.5))} across one more vault on ${n} with a different strategy, so the wallet is not riding on a single curator`,
      weekly: 'Add a few dollars to one vault, or move a small slice between vaults',
    },
  },
  {
    match: (c) => c.includes('rwa') || c.includes('basis') || c.includes('stable'),
    book: {
      open: (n, ch, cap) => `Mint ${money(cap)} of the yield-bearing asset on ${n} (${ch}) with USDC and hold the minted asset, unhedged, in the farming wallet`,
      deepen: (n, ch) => `Use the minted asset once inside ${n}: supply it as collateral or park it in the protocol's own holding vault, whichever the app offers`,
      weekly: 'Mint or redeem a small amount, a few dollars either way',
    },
  },
  {
    match: (c) => c.includes('prediction'),
    book: {
      open: (n, ch, cap) => `Fund ${money(cap)} on ${n} (${ch}) and take a position in two different markets, favouring the liquid ones near even odds`,
      deepen: (n, ch) => `Settle one finished market on ${n} and roll the proceeds into a fresh one, so the wallet has closed trades, not only open ones`,
      weekly: 'Take one new market position',
    },
  },
  {
    match: (c) => c.includes('insurance'),
    book: {
      open: (n, ch, cap) => `Buy ${money(cap)} of cover on ${n} (${ch}) for a position you actually hold elsewhere, and keep the policy to expiry`,
      deepen: (n, ch, cap) => `Stake ${money(Math.round(cap * 0.5))} into the underwriting pool on ${n} as well, so the wallet appears on both sides of the market`,
      weekly: 'Renew or extend one policy before it lapses',
    },
  },
  {
    match: (c) => c.includes('privacy'),
    book: {
      open: (n, ch, cap) => `Deposit ${money(cap)} into ${n} on ${ch} in two tranches on different days, and keep the deposit note the app issues`,
      deepen: (n, ch) => `Withdraw a small part of the deposit on ${n} to a second wallet you control, then let the rest sit; partial movement is what the protocol counts`,
      weekly: 'Make one small deposit or withdrawal',
    },
  },
];

const DEFAULT_BOOK: Playbook = {
  open: (n, ch, cap) => `Deposit ${money(cap)} of USDC into ${n} on ${ch} through its own app and keep the position open`,
  deepen: (n, ch, cap) => `Repeat the core action on ${n} with ${money(Math.round(cap * 0.5))} more a week later, so the wallet shows a pattern, not a single visit`,
  weekly: 'Make one small deposit, claim or vote',
};

function playbookFor(p: SnapshotProtocol): Playbook {
  const c = (p.category ?? '').toLowerCase();
  for (const entry of PLAYBOOKS) if (entry.match(c)) return entry.book;
  return DEFAULT_BOOK;
}

/**
 * A protocol's farm plan: six concrete steps, each carrying its cost and its time.
 * Amounts scale with the protocol's TVL, gas with its first chain, the holding
 * period with its age. Nothing is written per protocol by hand.
 */
export function farmPlan(p: SnapshotProtocol, age: number | null): string[] {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'Ethereum';
  const gas = gasFor(chain);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const book = playbookFor(p);
  const steps = [
    `Set up a fresh wallet for ${p.name} alone, fund it with ${money(capital + Math.ceil(gas * 6))} on ${chain}, and store the seed phrase offline. Cost: about ${money(gas)} of gas to fund and approve. Time: 10 minutes.`,
    `${book.open(p.name, chain, capital)}. Cost: ${money(capital)} of working capital plus about ${money(gas * 2)} of gas. Time: 15 minutes to set up.`,
    `${book.deepen(p.name, chain, capital)}. Cost: about ${money(gas * 2)} of gas. Time: 10 minutes, in the second week.`,
    `Every week, ${book.weekly} on ${p.name}; steady weeks count for more than one large day. Cost: about ${money(gas)} of gas a week. Time: 10 minutes a week.`,
    `Hold the position at least ${hold} days without a full withdrawal, so the wallet appears in more than one weekly snapshot of ${p.name}. Cost: the ${money(capital)} stays in the position. Time: ${hold} days.`,
    `Check ${p.name}'s own app and announcements for a points or rewards page before withdrawing, claim only from links the protocol itself publishes, and log every transaction with its date. Cost: nothing to check, and never pay a fee to claim. Time: 10 minutes.`,
  ];
  return steps.map((s) => (s.length > 600 ? `${s.slice(0, 596)}...` : s));
}

/** A live-token protocol, for the dashboard's market reference: the market's value, not the model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  multiple: number | null;
}

/** The dashboard's compact row: everything the page renders, farm plan included. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  on_watchlist: boolean;
  implied_value_usd: number;
  peer_multiple: number;
  peer_count: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
  farm_steps: string[];
}

/** One line of the model table the dashboard prints: a category and the multiple the market gives it. */
export interface CategoryMultiple {
  category: string;
  peers: number;
  multiple: number;
}

/** Everything the dashboard needs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  global_multiple: number;
  scanned: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  categories: CategoryMultiple[];
  rows: RadarRow[];
  live: LiveRow[];
}

export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const peers = peerTable(snapshot, model);
  const liveAll = snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd);
  const live: LiveRow[] = liveAll.slice(0, LIVE_ROWS).map((p) => ({
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    mcap_usd: p.mcap_usd,
    change_7d: p.change_7d,
    multiple: p.mcap_usd !== null && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
  }));
  const categories: CategoryMultiple[] = [...peers.byCategory.entries()]
    .map(([category, stats]) => ({ category, peers: stats.peers, multiple: round4(stats.multiple) }))
    .sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    global_multiple: round4(peers.global),
    scanned: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !r.on_watchlist).length,
    live_size: live.length,
    categories,
    rows: board.map((r) => ({
      rank: r.rank,
      slug: r.slug,
      name: r.name,
      category: r.category,
      chains: r.chains,
      tvl_usd: r.tvl_usd,
      change_7d: r.change_7d,
      listed_at: r.listed_at,
      age_days: r.age_days,
      on_watchlist: r.on_watchlist,
      implied_value_usd: r.implied_value_usd,
      peer_multiple: r.model.peer_multiple,
      peer_count: r.model.peer_count,
      growth_multiplier: r.model.growth_multiplier,
      maturity_multiplier: r.model.maturity_multiplier,
      breadth_multiplier: r.model.breadth_multiplier,
      farm_steps: r.farm_steps,
    })),
    live,
  };
  return { board, radar };
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not an object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null. Mirrors the gate's board rows exactly. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < byRank.length; i++) {
    if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) return `row ${byRank[i]!.slug} outranks ${byRank[i - 1]!.slug} on implied value`;
  }
  if (board.length >= 2 && byRank[0]!.implied_value_usd === byRank[byRank.length - 1]!.implied_value_usd) {
    return 'every row shares one implied value: a board that ranks nothing by value is not a ranking';
  }
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
