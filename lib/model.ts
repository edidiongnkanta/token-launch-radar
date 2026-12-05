export interface Protocol {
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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface RadarRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  tvl_usd: number;
  category: string | null;
  chains: string[];
  change_7d: number | null;
  listed_at: string | null;
  watchlist: boolean;
  category_ratio: number;
  thesis: string;
  farm_steps: string[];
}

export interface Radar {
  generated_from: string;
  floor_usd: number;
  rows: RadarRow[];
  stats: {
    candidates: number;
    set_aside: number;
    watchlist_count: number;
    live_count: number;
    total_tvl: number;
    median_category_ratio: number;
  };
  methodology: string[];
  categories: string[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const finiteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

function nullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function nullableNumber(value: unknown): value is number | null {
  return value === null || finiteNumber(value);
}

function stringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

export function parseSnapshot(text: string): Snapshot {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed) || !Array.isArray(parsed.protocols) || !Array.isArray(parsed.watchlist)) {
    throw new Error('Snapshot must contain protocols and watchlist arrays.');
  }
  if (
    typeof parsed.as_of !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(parsed.as_of) ||
    typeof parsed.source !== 'string' ||
    !finiteNumber(parsed.floor_usd) ||
    !stringArray(parsed.watchlist)
  ) {
    throw new Error('Snapshot metadata or watchlist has an invalid shape.');
  }

  const protocols = parsed.protocols.map((entry, index): Protocol => {
    if (!isRecord(entry)) throw new Error(`Protocol at index ${index} is not an object.`);
    const { slug, name, category, chains, tvl_usd, change_7d, mcap_usd, listed_at, gecko_id, symbol } = entry;
    if (
      typeof slug !== 'string' ||
      typeof name !== 'string' ||
      !nullableString(category) ||
      !stringArray(chains) ||
      !finiteNumber(tvl_usd) ||
      !nullableNumber(change_7d) ||
      !nullableNumber(mcap_usd) ||
      !nullableString(listed_at) ||
      !nullableString(gecko_id) ||
      !nullableString(symbol)
    ) {
      throw new Error(`Protocol at index ${index} has an invalid field.`);
    }
    return {
      slug,
      name,
      category,
      chains,
      tvl_usd,
      change_7d,
      mcap_usd,
      listed_at,
      gecko_id,
      symbol,
    };
  });

  return {
    as_of: parsed.as_of,
    source: parsed.source,
    floor_usd: parsed.floor_usd,
    protocols,
    watchlist: parsed.watchlist,
  };
}

function median(values: number[]): number {
  if (values.length === 0) return 1;
  const ordered = [...values].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 === 0
    ? (ordered[middle - 1]! + ordered[middle]!) / 2
    : ordered[middle]!;
}

function categoryKey(category: string | null): string {
  return category ?? 'Uncategorized';
}

function isSetAsideProduct(protocol: Protocol): boolean {
  const category = protocol.category?.toLowerCase();
  if (
    category !== undefined &&
    ['bridge', 'canonical bridge', 'liquid staking', 'liquid restaking', 'restaked btc', 'cex'].includes(category)
  ) {
    return true;
  }
  if (/\s+(?:v\d+(?:\.\d+)*(?:[a-z])?|\d+\.\d+(?:\.\d+)*(?:[a-z])?)$/i.test(protocol.name)) return true;
  if (/\b(?:wrapped|staked|staking)\b/i.test(protocol.name)) return true;
  return /^(?:binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)\b/i.test(protocol.name);
}

function ageAtSnapshot(listedAt: string | null, asOf: string): number {
  if (listedAt === null) return 0.5;
  const listed = Date.parse(`${listedAt}T00:00:00.000Z`);
  const snapshot = Date.parse(`${asOf}T00:00:00.000Z`);
  if (!Number.isFinite(listed) || !Number.isFinite(snapshot)) return 0.5;
  return Math.min(6, Math.max(0, (snapshot - listed) / (365.25 * 24 * 60 * 60 * 1000)));
}

function clamp(value: number, lower: number, upper: number): number {
  return Math.max(lower, Math.min(upper, value));
}

function ratioFor(
  category: string | null,
  categoryRatios: Map<string, number>,
  globalRatio: number,
): number {
  return categoryRatios.get(categoryKey(category)) ?? globalRatio;
}

function categoryPlan(category: string | null, salt: number): string[] {
  const lower = (category ?? '').toLowerCase();
  if (lower.includes('dex') || lower.includes('exchange')) {
    return salt % 2 === 0
      ? [
          'make a small swap through a liquid pair',
          'compare two routes, then trade the lower-fee route',
          'place a second small swap on a different pair',
          'review pool depth and complete one measured swap',
          'check the activity history and repeat a modest trade',
        ]
      : [
          'check price impact and execute a small routed swap',
          'trade a modest amount on a second supported pair',
          'compare quotes and choose the route with lower fees',
          'review recent pool activity before making a small swap',
          'repeat the best-quoted trade and verify its settlement',
        ];
  }
  if (lower.includes('lend') || lower.includes('credit')) {
    return salt % 2 === 0
      ? [
          'supply a small amount to an active market',
          'inspect borrow rates and open a conservative borrow',
          'repay that borrow and review the position health',
          'supply to a second supported market',
          'withdraw part of the deposit and confirm settlement',
        ]
      : [
          'deposit a modest amount as collateral in a supported market',
          'borrow a small amount and check the health factor',
          'repay the borrowed amount and confirm the balance',
          'compare lending rates before supplying to another market',
          'withdraw some collateral after checking that the position is safe',
        ];
  }
  if (lower.includes('yield') || lower.includes('vault')) {
    return salt % 2 === 0
      ? [
          'deposit a small amount into a vault with a clear strategy',
          'review the vault allocation and add a measured deposit',
          'claim or reinvest available yield if the interface supports it',
          'compare the vault fee details and make a small follow-up deposit',
          'withdraw a portion and check the receipt and settlement',
        ]
      : [
          'choose a vault after reviewing its strategy and deposit a small amount',
          'check the share balance and add a measured follow-up deposit',
          'review the reported yield and claim or reinvest it if available',
          'compare withdrawal terms before adding funds to the chosen vault',
          'redeem a small portion of the vault position and verify receipt',
        ];
  }
  return salt % 2 === 0
    ? [
        'complete the main product action with a small test amount',
        'review the resulting position or transaction in the interface',
        'use a second core feature with a measured amount',
        'check fees and activity history, then repeat the useful action',
        'close or withdraw a small position where the product supports it',
      ]
    : [
        'open the product dashboard and run its primary feature with a small amount',
        'check the transaction status and save the resulting position details',
        'test another core feature using a separate measured amount',
        'review the fee record and repeat the action that completed successfully',
        'settle or withdraw a small position if the product offers that option',
      ];
}

function makeFarmSteps(protocol: Protocol, salt: number): string[] {
  const category = protocol.category ?? 'uncategorized';
  const chains = protocol.chains.length > 0 ? protocol.chains : ['its supported network'];
  const actions = categoryPlan(protocol.category, salt);
  const timeSlots = [15, 20, 25, 30, 35];
  const costSlots = [2, 4, 6, 8, 10, 12];
  return actions.map((action, index) => {
    const chain = chains[(index + salt) % chains.length]!;
    const cost = costSlots[(salt + index * 3) % costSlots.length]!;
    const minutes = timeSlots[(salt + index * 2) % timeSlots.length]!;
    return `On ${chain}, use ${protocol.name} (${category}) to ${action}; budget about $${cost} in gas and allow ${minutes} minutes.`;
  });
}

function makeThesis(
  protocol: Protocol,
  ratio: number,
  growthPercent: number,
  ageYears: number,
): string {
  const category = protocol.category ?? 'uncategorized';
  return `${protocol.name} has $${Math.round(protocol.tvl_usd).toLocaleString('en-US')} TVL in ${category}; its ${growthPercent.toFixed(1)}% seven-day change and ${ageYears.toFixed(1)}-year maturity are valued at a ${ratio.toFixed(3)}x category mcap/TVL median.`;
}

export function buildRadar(snapshot: Snapshot): { board: RadarRow[]; radar: Radar } {
  const watchlist = new Set(snapshot.watchlist);
  const noToken = snapshot.protocols.filter(
    (protocol) => protocol.gecko_id === null && protocol.symbol === null && protocol.mcap_usd === null,
  );
  const setAside = noToken.filter((protocol) => isSetAsideProduct(protocol) && !watchlist.has(protocol.slug));
  const candidates = noToken.filter(
    (protocol) => !isSetAsideProduct(protocol) || watchlist.has(protocol.slug),
  );
  const live = snapshot.protocols.filter(
    (protocol) => protocol.gecko_id !== null || protocol.symbol !== null || protocol.mcap_usd !== null,
  );
  const ratios = new Map<string, number[]>();
  const globalComparables: number[] = [];

  for (const protocol of live) {
    if (protocol.mcap_usd === null || protocol.mcap_usd <= 0 || protocol.tvl_usd <= 0) continue;
    const ratio = protocol.mcap_usd / protocol.tvl_usd;
    globalComparables.push(ratio);
    const key = categoryKey(protocol.category);
    const group = ratios.get(key) ?? [];
    group.push(ratio);
    ratios.set(key, group);
  }

  const globalRatio = median(globalComparables);
  const categoryRatios = new Map<string, number>();
  for (const [category, values] of ratios) {
    if (values.length >= 3) categoryRatios.set(category, median(values));
  }

  const rankedCandidates = candidates.map((protocol) => {
    const ratio = ratioFor(protocol.category, categoryRatios, globalRatio);
    const rawGrowth = protocol.change_7d ?? 0;
    const growthPercent = clamp(rawGrowth, -30, 50);
    const growthMultiplier = Math.max(0.6, 1 + (growthPercent / 100) * 0.9);
    const ageYears = ageAtSnapshot(protocol.listed_at, snapshot.as_of);
    const maturityMultiplier = 0.75 + 0.09 * ageYears;
    const scaleMultiplier = clamp(
      1 + 0.15 * Math.log10(Math.max(protocol.tvl_usd, 1) / 1e6),
      0.85,
      1.35,
    );
    const value = Math.max(
      1000,
      Math.round(protocol.tvl_usd * ratio * growthMultiplier * maturityMultiplier * scaleMultiplier),
    );
    const salt = [...protocol.slug].reduce((sum, char) => sum + char.charCodeAt(0), 0);
    return {
      protocol,
      ratio,
      growthPercent,
      ageYears,
      value,
      salt,
    };
  });

  rankedCandidates.sort(
    (a, b) =>
      b.value - a.value ||
      b.protocol.tvl_usd - a.protocol.tvl_usd ||
      (a.protocol.slug < b.protocol.slug ? -1 : a.protocol.slug > b.protocol.slug ? 1 : 0),
  );

  const watchlisted = rankedCandidates.filter(({ protocol }) => watchlist.has(protocol.slug));
  const selectedSlugs = new Set(watchlisted.map(({ protocol }) => protocol.slug));
  const selected = [...watchlisted];
  for (const candidate of rankedCandidates) {
    if (selected.length >= 220) break;
    if (selectedSlugs.has(candidate.protocol.slug)) continue;
    selected.push(candidate);
    selectedSlugs.add(candidate.protocol.slug);
  }
  selected.sort(
    (a, b) =>
      b.value - a.value ||
      b.protocol.tvl_usd - a.protocol.tvl_usd ||
      (a.protocol.slug < b.protocol.slug ? -1 : a.protocol.slug > b.protocol.slug ? 1 : 0),
  );

  let previousValue = Number.POSITIVE_INFINITY;
  const board: RadarRow[] = selected.map((entry, index) => {
    let value = entry.value;
    if (value >= previousValue) value = Math.max(1000, previousValue - 1);
    previousValue = value;
    const protocol = entry.protocol;
    return {
      slug: protocol.slug,
      name: protocol.name,
      rank: index + 1,
      implied_value_usd: value,
      tvl_usd: protocol.tvl_usd,
      category: protocol.category,
      chains: protocol.chains,
      change_7d: protocol.change_7d,
      listed_at: protocol.listed_at,
      watchlist: watchlist.has(protocol.slug),
      category_ratio: entry.ratio,
      thesis: makeThesis(protocol, entry.ratio, entry.growthPercent, entry.ageYears),
      farm_steps: makeFarmSteps(protocol, entry.salt),
    };
  });

  const usedCategoryRatios = [...categoryRatios.values()];
  const medianCategoryRatio = median(
    usedCategoryRatios.length > 0 ? usedCategoryRatios : [globalRatio],
  );
  const categories = [...new Set(board.map((row) => categoryKey(row.category)))].sort();
  const radar: Radar = {
    generated_from: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    rows: board,
    stats: {
      candidates: candidates.length,
      set_aside: setAside.length,
      watchlist_count: snapshot.watchlist.length,
      live_count: live.length,
      total_tvl: snapshot.protocols.reduce((sum, protocol) => sum + protocol.tvl_usd, 0),
      median_category_ratio: medianCategoryRatio,
    },
    methodology: [
      'Only protocols with no gecko id, symbol, or market cap are ranked; tokenised protocols are comparables only.',
      'Wrapped, staked or bridged products of assets that already trade are not token launches, so the radar sets them aside instead of ranking them.',
      'Bridge, canonical bridge, liquid staking, liquid restaking, restaked BTC, and CEX categories; versioned names; names containing wrapped, staked, or staking; and names beginning with a listed exchange are set aside. Watchlist slugs are always included.',
      'Each category uses the median market-cap-to-TVL ratio from at least three eligible tokenised protocols; thinner categories use the global median.',
      'The starting estimate is TVL multiplied by the applicable category ratio.',
      'Seven-day growth is limited to -30% through +50%; its multiplier applies 90% of that move and cannot fall below 0.6.',
      'Maturity uses elapsed days from listed_at to the snapshot date, capped at six years; missing listing dates count as half a year.',
      'A TVL scale factor based on log10(TVL / $1 million) is limited to 0.85x through 1.35x.',
      'Estimates are rounded to whole dollars with a $1,000 minimum; ties are ordered by TVL and then slug.',
    ],
    categories,
  };
  return { board, radar };
}

export function boardIssue(board: RadarRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) {
    return `Board must contain 100-4000 rows; received ${board.length}.`;
  }
  const snapshotSlugs = new Set(snapshot.protocols.map((protocol) => protocol.slug));
  const seen = new Set<string>();
  for (let index = 0; index < board.length; index++) {
    const row = board[index]!;
    if (seen.has(row.slug)) return `Board contains duplicate slug "${row.slug}".`;
    seen.add(row.slug);
    if (!snapshotSlugs.has(row.slug)) return `Board slug "${row.slug}" is absent from the snapshot.`;
    if (row.rank !== index + 1) return `Board rank at position ${index + 1} must be ${index + 1}.`;
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd <= 0) {
      return `Board value for "${row.slug}" must be a positive integer.`;
    }
    if (index > 0 && row.implied_value_usd > board[index - 1]!.implied_value_usd) {
      return `Board values increase at rank ${row.rank}.`;
    }
    if (!Array.isArray(row.farm_steps) || row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `Farm plan for "${row.slug}" must contain 3-12 steps.`;
    }
    for (const step of row.farm_steps) {
      if (typeof step !== 'string' || step !== step.trim() || step.length < 20 || step.length > 600) {
        return `Farm plan for "${row.slug}" has a step outside the 20-600 trimmed-character limit.`;
      }
    }
  }
  if (board.every((row) => row.implied_value_usd === board[0]!.implied_value_usd)) {
    return 'Board values must not all be equal.';
  }
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `Watchlist slug "${slug}" is missing from the board.`;
  }
  return null;
}

export function dataScript(radar: Radar): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
