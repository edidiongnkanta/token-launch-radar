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
  value_low_usd: number;
  value_high_usd: number;
  confidence: 'High' | 'Moderate' | 'Low';
  confidence_score: number;
  peers: number;
  flags: string[];
  tvl_usd: number;
  category: string | null;
  chains: string[];
  change_7d: number | null;
  listed_at: string | null;
  watchlist: boolean;
  category_ratio: number;
  thesis: string;
  farm_steps: string[];
  farm_summary: string;
}

export interface Radar {
  generated_from: string;
  floor_usd: number;
  rows: RadarRow[];
  comparables: {
    category: string;
    peers: number;
    median_ratio: number;
    q1: number;
    q3: number;
    top_peers: {
      name: string;
      slug: string;
      mcap_usd: number;
      tvl_usd: number;
      ratio: number;
    }[];
  }[];
  set_aside: {
    slug: string;
    name: string;
    category: string | null;
    tvl_usd: number;
    reason: string;
  }[];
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

function shrinkRatio(local: number, global: number, peers: number): number {
  if (peers === 0) return global;
  return Math.exp(
    (peers * Math.log(Math.max(local, 1e-6)) + 4 * Math.log(Math.max(global, 1e-6))) / (peers + 4),
  );
}

function quantile(values: number[], probability: number): number {
  if (values.length === 0) return 1;
  const ordered = [...values].sort((a, b) => a - b);
  const position = (ordered.length - 1) * probability;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  return ordered[lower]! + (ordered[upper]! - ordered[lower]!) * (position - lower);
}

function categoryKey(category: string | null): string {
  return category ?? 'Uncategorized';
}

function setAsideReason(protocol: Protocol): string | null {
  const category = protocol.category?.toLowerCase();
  if (
    category !== undefined &&
    ['bridge', 'canonical bridge', 'liquid staking', 'liquid restaking', 'restaked btc', 'cex'].includes(category)
  ) {
    return `Category is ${protocol.category}: a wrapper, bridge or exchange product of assets that already trade`;
  }
  if (/\s+(?:v\d+(?:\.\d+)*(?:[a-z])?|\d+\.\d+(?:\.\d+)*(?:[a-z])?)$/i.test(protocol.name)) {
    return 'Name carries a version marker: a later version of a protocol that already trades';
  }
  if (/\b(?:wrapped|staked|staking)\b/i.test(protocol.name)) {
    return 'Name marks it as a wrapped or staked product of an asset that already trades';
  }
  if (/^(?:binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)\b/i.test(protocol.name)) {
    return 'Name begins with an exchange name: an exchange\'s own product';
  }
  return null;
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

type FarmTier = 'large' | 'established' | 'growing' | 'early';

function farmTier(tvl: number): { name: FarmTier; position: string } {
  if (tvl >= 1_000_000_000) return { name: 'large', position: '$200-$500' };
  if (tvl >= 100_000_000) return { name: 'established', position: '$100-$250' };
  if (tvl >= 20_000_000) return { name: 'growing', position: '$50-$100' };
  return { name: 'early', position: '$20-$50' };
}

function categoryPlan(category: string | null, salt: number): string[] {
  const lower = (category ?? '').toLowerCase();
  if (lower.includes('risk curator') || lower.includes('capital allocator')) {
    return salt % 2 === 0
      ? [
          'review the curator vault allocations and deposit a test position of about {position} into one curated vault',
          'compare a second vault risk report and add a measured test position of about {position} only if it fits',
          'check the vault performance and risk report before changing the allocation',
          'move or add a measured test position of about {position} between the curated vaults',
          'check performance, then withdraw a portion of your curated-vault position',
        ]
      : [
          'inspect the curator allocation breakdown and deposit a test position of about {position} into one vault',
          'review a second curated vault report before adding a test position of about {position}',
          'compare reported risk and performance across the two vaults',
          'add or move a measured test position of about {position} toward the better-fitting vault',
          'review performance and withdraw a portion from the curated vault',
        ];
  }
  if (lower.includes('derivative') || lower.includes('perp')) {
    return salt % 2 === 0
      ? [
          'open a perp test position of about {position} with conservative leverage',
          'set a stop and adjust margin within your test position of about {position}',
          'check liquidation distance and funding before changing the margin',
          'close part of the perp position and review the remaining exposure',
          'close or hold the remainder after reviewing funding paid and settlement',
        ]
      : [
          'open a small perp position of about {position} using conservative leverage',
          'place a stop and add only measured margin within your test position of about {position}',
          'check the health buffer and current funding rate',
          'reduce part of the position and confirm the remaining exposure',
          'review funding paid, then close the position or leave it deliberately open',
        ];
  }
  if (lower.includes('cdp') || lower.includes('stablecoin mint')) {
    return salt % 2 === 0
      ? [
          'lock collateral worth about {position} in the protocol',
          'mint a small amount of its stablecoin against collateral worth about {position}',
          'check the collateral ratio and liquidation threshold before proceeding',
          'repay part of the minted stablecoin and confirm the ratio improves',
          'redeem a portion of the collateral after checking the remaining ratio',
        ]
      : [
          'deposit a test position of about {position} as collateral',
          'mint a modest amount of the protocol stablecoin against about {position} in collateral',
          'review the collateral ratio and available safety buffer',
          'repay part of the stablecoin debt and recheck the ratio',
          'withdraw some collateral only after confirming the position remains safe',
        ];
  }
  if (lower.includes('basis trading') || lower.includes('synthetic')) {
    return salt % 2 === 0
      ? [
          'open the protocol hedged pair with a test position of about {position}',
          'check the current funding or basis rate before adjusting either leg',
          'rebalance the hedge using a test position of about {position} to keep exposure measured',
          'review the spread earned and the cost of carrying both legs',
          'close one leg first, then close the other and confirm settlement',
        ]
      : [
          'open the product hedged pair using a test position of about {position}',
          'inspect the basis or funding rate for both legs',
          'rebalance the hedge with a test position of about {position} if exposure has drifted',
          'record spread earned and compare it with fees and funding',
          'close the first leg, then the second, and verify both settlements',
        ];
  }
  if (lower.includes('rwa') || lower.includes('real world asset')) {
    return salt % 2 === 0
      ? [
          'complete the product onboarding or eligibility step it presents',
          'make a small allocation with a test position of about {position}',
          'review the asset report, valuation date, and redemption terms',
          'hold through a reporting cycle or add a measured test position of about {position}',
          'review the latest report and redeem a portion if the terms still fit',
        ]
      : [
          'finish the displayed onboarding and eligibility checks before investing',
          'allocate a test position of about {position} to the eligible asset',
          'read the latest asset report and note its reporting period',
          'hold through one reporting cycle or add a test position of about {position}',
          'check the updated report and redeem a portion through the stated process',
        ];
  }
  if (lower.includes('index')) {
    return salt % 2 === 0
      ? [
          'buy a test position of about {position} in the index token or basket',
          'review the current constituents and their weights',
          'check the index fees and rebalance rules before adding exposure',
          'add a measured test position of about {position} at a rebalance',
          'compare fees with holding one constituent and redeem part of the index',
        ]
      : [
          'purchase a small index-basket position of about {position}',
          'inspect the constituent list, weights, and concentration',
          'review the fee schedule and how constituents are rebalanced',
          'add a measured position of about {position} when the basket rebalances',
          'compare costs with a single asset and redeem part of the basket',
        ];
  }
  if (lower.includes('launchpad') || lower.includes('launch pad')) {
    return salt % 2 === 0
      ? [
          'review a live or recent launch and read its participation terms',
          'complete the stated participation step for a test position of about {position}',
          'check the allocation result or claim status in the launch interface',
          'review the vesting schedule, unlock dates, and claim requirements',
          'record the outcome and repeat only if the terms are fair',
        ]
      : [
          'choose a live or recent launch and inspect eligibility and sale terms',
          'participate with a small amount of about {position} if the terms are clear',
          'verify the allocation or claim status after the sale',
          'check vesting dates and estimate when tokens become transferable',
          'record the result and consider another launch only if terms are fair',
        ];
  }
  if (lower.includes('prediction market') || lower.includes('prediction')) {
    return salt % 2 === 0
      ? [
          'fund the market account with a test balance of about {position}',
          'take a small position of about {position} on a liquid market',
          'compare the market price with your own probability estimate',
          'sell part of the position or let one market settle',
          'verify the settlement and withdraw the proceeds to your wallet',
        ]
      : [
          'add a small balance of about {position} to the prediction market',
          'enter a liquid market with a test position of about {position}',
          'check the quoted price against your independent estimate',
          'exit one position or wait for that market to settle',
          'confirm the result and withdraw the available proceeds',
        ];
  }
  if (lower.includes('payment') || lower.includes('card')) {
    return salt % 2 === 0
      ? [
          'complete the account setup and review the supported payment methods',
          'top up a working balance of about {position} or make a small payment',
          'pay a real bill or invoice of about {position} if the product supports it',
          'compare the recorded fees with a normal transfer of the same size',
          'keep a small working balance of about {position} for a week and review activity',
        ]
      : [
          'finish account setup and check which funding methods are available',
          'make a small payment or top up about {position} in working balance',
          'pay a real invoice of about {position} if supported and verify the recipient details',
          'review the fee record against an ordinary transfer',
          'hold about {position} as a working balance for a week, then review it',
        ];
  }
  if (lower.includes('option')) {
    return salt % 2 === 0
      ? [
          'review the option chain or vault terms and choose a defined-risk route',
          'buy or write one small contract, or deposit about {position} in an options vault',
          'check the payoff profile, expiry, and maximum loss before proceeding',
          'review the position and make a measured follow-up of about {position} only if risk still fits',
          'let the contract settle or close early, then record premium paid or earned',
        ]
      : [
          'inspect the option chain or vault strategy, fees, and expiry details',
          'take one small contract or make an options-vault test deposit of about {position}',
          'check the payoff at expiry and the position risk if price moves',
          'review the exposure and adjust by about {position} only if the risk still fits',
          'settle or close early and record the premium paid or earned',
        ];
  }
  if (lower.includes('insurance') || lower.includes('cover')) {
    return salt % 2 === 0
      ? [
          'review a coverage pool and its exclusions before buying protection',
          'buy cover for a position you actually hold, using a test position of about {position}',
          'check claim terms, waiting periods, and covered events',
          'hold through the stated cover period and monitor expiry',
          'renew deliberately or let cover lapse after reviewing the position',
        ]
      : [
          'inspect a coverage pool, provider terms, and exclusions',
          'purchase cover for an existing position worth about {position}',
          'verify the claim process and coverage period before relying on it',
          'keep the cover active through its period and check expiry status',
          'renew only if needed or let the policy lapse deliberately',
        ];
  }
  if (lower.includes('nft') || lower.includes('non-fungible')) {
    return salt % 2 === 0
      ? [
          'list or bid about {position} on one item after checking its history',
          'complete one small purchase or sale within your test budget of {position}',
          'verify settlement and token ownership in your wallet',
          'review marketplace fees and the final amount received',
          'repeat with a second item only if the first settled cleanly',
        ]
      : [
          'choose one item and place a measured bid or listing of about {position}',
          'complete a small sale or purchase capped at about {position}',
          'confirm the item and payment settled to the expected wallet',
          'check the fees deducted from the completed trade',
          'try a second item only after the first settlement is verified',
        ];
  }
  if (lower.includes('token locker') || lower.includes('locker')) {
    return salt % 2 === 0
      ? [
          'create a test lock with tokens worth about {position}',
          'verify the lock amount, owner, and unlock date in the public record',
          'check the unlock path and extend or add a small amount if appropriate',
          'wait for the unlock date or use the documented test/simulation path',
          'withdraw after unlock and confirm the returned balance',
        ]
      : [
          'open a small test lock of about {position} through the protocol',
          'check the public lock record and confirm its parameters',
          'extend the lock or add a measured amount of about {position}',
          'verify the documented unlock path before the lock expires',
          'withdraw once unlocked and confirm the tokens returned',
        ];
  }
  if (lower.includes('staking pool') || lower.includes('staking-pool')) {
    return salt % 2 === 0
      ? [
          'delegate or stake a test position of about {position} in the pool',
          'check the validator or pool choice, commission, and delegation status',
          'claim or compound one reward cycle and verify the balance',
          'review rewards and commission before adding a test position of about {position}',
          'unstake a portion and check the stated unbonding period',
        ]
      : [
          'stake or delegate about {position} to a selected pool',
          'verify the validator, commission, and active stake record',
          'claim or compound one available reward cycle',
          'compare realized rewards with commission before adding a test position of about {position}',
          'unstake part of the position and wait out the unbonding period',
        ];
  }
  if (lower.includes('dex') || lower.includes('exchange')) {
    return salt % 2 === 0
      ? [
          'swap a test position of about {position} through a liquid pair',
          'compare two routes and trade a test position of about {position} on the lower-fee route',
          'check pool depth, price impact, and recent liquidity',
          'swap a test position of about {position} on a second supported pair',
          'review the activity history and confirm the swaps settled',
        ]
      : [
          'check price impact, then swap a test position of about {position} through a liquid route',
          'trade a test position of about {position} on a second supported pair',
          'compare current quotes and choose the route with lower fees',
          'review pool activity before swapping a test position of about {position}',
          'repeat the best-quoted trade and verify its settlement',
        ];
  }
  if (lower.includes('lend') || lower.includes('credit')) {
    return salt % 2 === 0
      ? [
          'supply a test position of about {position} to an active market',
          'check borrow rates and open a conservative borrow against the deposit',
          'review the health factor and repay part of the borrow if needed',
          'supply a test position of about {position} to a second supported market',
          'withdraw part of the deposit and confirm settlement',
        ]
      : [
          'deposit a test position of about {position} as collateral in a supported market',
          'borrow conservatively and check the position health factor',
          'repay part of the borrow and confirm the updated balance',
          'compare lending rates before supplying a test position of about {position} to another market',
          'withdraw some collateral after checking that the position is safe',
        ];
  }
  if (lower.includes('yield') || lower.includes('vault')) {
    return salt % 2 === 0
      ? [
          'deposit a test position of about {position} into a vault with a clear strategy',
          'review the vault allocation and add a test position of about {position}',
          'check the reported yield and claim or reinvest if the interface supports it',
          'compare vault fees before making a measured follow-up deposit of about {position}',
          'withdraw a portion and check the receipt and settlement',
        ]
      : [
          'review the vault strategy and deposit a test position of about {position}',
          'check the share balance and add a test position of about {position}',
          'review reported yield and claim or reinvest it if available',
          'compare withdrawal terms before adding a measured test position of about {position}',
          'redeem a small portion of the vault position and verify receipt',
        ];
  }
  if (lower.includes('chain')) {
    return salt % 2 === 0
        ? [
            'bridge or deposit a test balance of about {position} onto the chain',
            'make several ordinary transactions and verify each confirmation',
            'use one native application and check the transaction in the explorer',
            'keep a small gas balance of about {position} available for later use',
            'transact again a week later and confirm the explorer records the activity',
          ]
        : [
            'move about {position} onto the chain using its supported bridge or deposit',
            'send several ordinary transactions and check their confirmations',
            'try one native application and verify its explorer record',
            'retain about {position} for gas and routine activity',
            'make another transaction a week later and confirm it is indexed',
          ];
  }
  return salt % 2 === 0
    ? [
        'complete the main product action with a test position of about {position}',
        'review the resulting position or transaction in the interface',
        'use a second core feature with a test position of about {position}',
        'check fees and activity history, then repeat the useful action',
        'close or withdraw a small position where the product supports it',
      ]
    : [
        'open the product dashboard and run its primary feature with a test position of about {position}',
        'check the transaction status and save the resulting position details',
        'test another core feature using a test position of about {position}',
        'review the fee record and repeat the action that completed successfully',
        'settle or withdraw a small position if the product offers that option',
      ];
}

function makeFarmSteps(protocol: Protocol, salt: number): { steps: string[]; summary: string } {
  const category = protocol.category ?? 'uncategorized';
  const chains = protocol.chains.length > 0 ? protocol.chains : ['its supported network'];
  const tier = farmTier(protocol.tvl_usd);
  const actions = categoryPlan(protocol.category, salt).map((action) =>
    action.replaceAll('{position}', tier.position),
  );
  const timeSlots = [15, 20, 25, 30, 35];
  const costSlots = [2, 4, 6, 8, 10, 12];
  const steps = actions.map((action, index) => {
    const chain = chains[(index + salt) % chains.length]!;
    const cost = costSlots[(salt + index * 3) % costSlots.length]!;
    const minutes = timeSlots[(salt + index * 2) % timeSlots.length]!;
    return {
      text: `On ${chain}, use ${protocol.name} (${category}) to ${action}; budget about $${cost} in gas and allow ${minutes} minutes.`,
      cost,
      minutes,
    };
  });
  const sumGas = steps.reduce((total, step) => total + step.cost, 0);
  const sumMinutes = steps.reduce((total, step) => total + step.minutes, 0);
  return {
    steps: steps.map(({ text }) => text),
    summary: `Plan total: about $${sumGas} in gas across 5 steps and roughly ${sumMinutes} minutes of active work; sized for ${tier.name === 'established' || tier.name === 'early' ? 'an' : 'a'} ${tier.name} protocol — repeat the core action weekly rather than in one burst.`,
  };
}

function makeThesis(
  protocol: Protocol,
  ratio: number,
  rawMedian: number,
  globalMedian: number,
  peers: number,
  q1: number,
  q3: number,
  value: number,
  valueLow: number,
  valueHigh: number,
  confidence: string,
  confidenceScore: number,
  flags: string[],
  ageYears: number,
): string {
  const category = protocol.category ?? 'uncategorized';
  const chainWord = protocol.chains.length === 1 ? 'chain' : 'chains';
  const growth = protocol.change_7d === null
    ? 'no reported seven-day change'
    : `${protocol.change_7d.toFixed(1)}%`;
  const age = protocol.listed_at === null
    ? 'an unrecorded listing date (counted as half a year)'
    : `${ageYears.toFixed(1)} years tracked with no token recorded`;
  const base = Math.max(0, Math.round(protocol.tvl_usd * ratio));
  const peerWord = peers === 1 ? 'peer' : 'peers';
  const thesis = `${protocol.name} holds $${Math.round(protocol.tvl_usd).toLocaleString('en-US')} of TVL across ${protocol.chains.length} ${chainWord} in ${category}. The ${category} category's tokenised peers trade at a median market-cap/TVL of ${rawMedian.toFixed(3)}x (from ${peers} ${peerWord}, shrunk toward the global ${globalMedian.toFixed(3)}x to the ${ratio.toFixed(3)}x used here), which puts the base implied value at $${base.toLocaleString('en-US')}. Seven-day TVL growth of ${growth} and ${age} adjust that by growth, maturity and chain breadth to the headline $${value.toLocaleString('en-US')}. Confidence is ${confidence} (${confidenceScore}/100): peer ratios run from ${q1.toFixed(3)}x to ${q3.toFixed(3)}x, so a defensible range is $${valueLow.toLocaleString('en-US')} to $${valueHigh.toLocaleString('en-US')}.${flags.length > 0 ? ` Caution flags: ${flags.join('; ')} — the range matters more than the point estimate here.` : ''}`;
  return thesis.length <= 900 ? thesis : `${thesis.slice(0, 897).trimEnd()}...`;
}

export function buildRadar(snapshot: Snapshot): { board: RadarRow[]; radar: Radar } {
  const watchlist = new Set(snapshot.watchlist);
  const noToken = snapshot.protocols.filter(
    (protocol) => protocol.gecko_id === null && protocol.symbol === null && protocol.mcap_usd === null,
  );
  const excludedReasons = new Map<string, string>();
  for (const protocol of noToken) {
    const reason = setAsideReason(protocol);
    if (reason !== null) excludedReasons.set(protocol.slug, reason);
  }
  const setAside = noToken
    .filter((protocol) => excludedReasons.has(protocol.slug) && !watchlist.has(protocol.slug))
    .map((protocol) => ({
      slug: protocol.slug,
      name: protocol.name,
      category: protocol.category,
      tvl_usd: protocol.tvl_usd,
      reason: excludedReasons.get(protocol.slug)!,
    }))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const candidates = noToken.filter(
    (protocol) => !excludedReasons.has(protocol.slug) || watchlist.has(protocol.slug),
  );
  const live = snapshot.protocols.filter(
    (protocol) => protocol.gecko_id !== null || protocol.symbol !== null || protocol.mcap_usd !== null,
  );
  const rawComparables = live.flatMap((protocol) => {
    if (protocol.mcap_usd === null || protocol.mcap_usd <= 0 || protocol.tvl_usd <= 0) return [];
    const ratio = protocol.mcap_usd / protocol.tvl_usd;
    return Number.isFinite(ratio) ? [{ protocol, ratio }] : [];
  });
  const allRawRatios = rawComparables.map(({ ratio }) => ratio);
  const lowerWinsor = quantile(allRawRatios, 0.1);
  const upperWinsor = quantile(allRawRatios, 0.9);
  const winsorisedComparables = rawComparables.map(({ protocol, ratio }) => ({
    protocol,
    ratio: clamp(ratio, lowerWinsor, upperWinsor),
  }));
  const globalRatios = winsorisedComparables.map(({ ratio }) => ratio);
  const globalRatio = median(globalRatios);
  const globalQ1 = quantile(globalRatios, 0.25);
  const globalQ3 = quantile(globalRatios, 0.75);
  const categoryRatios = new Map<string, number[]>();
  for (const { protocol, ratio } of winsorisedComparables) {
    const key = categoryKey(protocol.category);
    const group = categoryRatios.get(key) ?? [];
    group.push(ratio);
    categoryRatios.set(key, group);
  }
  const categoryStats = new Map<string, {
    peers: number;
    rawMedian: number;
    q1: number;
    q3: number;
    ratio: number;
    shrunkQ1: number;
    shrunkQ3: number;
  }>();
  for (const [category, values] of categoryRatios) {
    const peers = values.length;
    const rawMedian = median(values);
    const q1 = peers >= 4 ? quantile(values, 0.25) : globalQ1;
    const q3 = peers >= 4 ? quantile(values, 0.75) : globalQ3;
    categoryStats.set(category, {
      peers,
      rawMedian,
      q1,
      q3,
      ratio: shrinkRatio(rawMedian, globalRatio, peers),
      shrunkQ1: shrinkRatio(q1, globalQ1, peers),
      shrunkQ3: shrinkRatio(q3, globalQ3, peers),
    });
  }

  const rankedCandidates = candidates.map((protocol) => {
    const category = categoryKey(protocol.category);
    const stats = categoryStats.get(category) ?? {
      peers: 0,
      rawMedian: globalRatio,
      q1: globalQ1,
      q3: globalQ3,
      ratio: globalRatio,
      shrunkQ1: globalQ1,
      shrunkQ3: globalQ3,
    };
    const ratio = stats.ratio;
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
    const chainMultiplier = 1 + 0.02 * Math.min(Math.max(protocol.chains.length - 1, 0), 5);
    const multiplier = growthMultiplier * maturityMultiplier * scaleMultiplier * chainMultiplier;
    const valueForRatio = (valueRatio: number): number =>
      Math.min(100000000000000, Math.max(1000, Math.round(protocol.tvl_usd * valueRatio * multiplier)));
    const value = valueForRatio(ratio);
    const confidenceDispersion =
      stats.rawMedian > 0 ? (stats.q3 - stats.q1) / stats.rawMedian : 0;
    const peerConfidence = 100 * stats.peers / (stats.peers + 4);
    const dispersionConfidence = 100 / (1 + Math.max(0, confidenceDispersion));
    const completenessConfidence =
      100 - (protocol.change_7d === null ? 20 : 0) - (protocol.listed_at === null ? 20 : 0);
    const confidenceScore = Math.round(
      0.5 * peerConfidence + 0.3 * dispersionConfidence + 0.2 * completenessConfidence,
    );
    const confidence = confidenceScore >= 70 ? 'High' : confidenceScore >= 40 ? 'Moderate' : 'Low';
    const flags: string[] = [];
    if (protocol.change_7d !== null && protocol.change_7d <= -10) flags.push('TVL falling fast');
    else if (protocol.change_7d !== null && protocol.change_7d < 0) flags.push('TVL slipping');
    if (protocol.change_7d === null) flags.push('No 7-day change reported');
    if (protocol.listed_at !== null && ageYears < 1) flags.push('Tracked under a year');
    if (protocol.listed_at === null) flags.push('No listing date recorded');
    if (protocol.chains.length <= 1) flags.push('Single chain');
    if (stats.peers < 4) flags.push('Thin comparable set');
    const salt = [...protocol.slug].reduce((sum, char) => sum + char.charCodeAt(0), 0);
    return {
      protocol,
      ratio,
      rawMedian: stats.rawMedian,
      peers: stats.peers,
      q1: stats.q1,
      q3: stats.q3,
      valueLow: valueForRatio(stats.shrunkQ1),
      valueHigh: valueForRatio(stats.shrunkQ3),
      confidence,
      confidenceScore,
      flags,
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
    const valueLow = Math.min(value, entry.valueLow);
    const valueHigh = Math.max(value, entry.valueHigh);
    const farmPlan = makeFarmSteps(protocol, entry.salt);
    return {
      slug: protocol.slug,
      name: protocol.name,
      rank: index + 1,
      implied_value_usd: value,
      value_low_usd: valueLow,
      value_high_usd: valueHigh,
      confidence: entry.confidence,
      confidence_score: entry.confidenceScore,
      peers: entry.peers,
      flags: entry.flags,
      tvl_usd: protocol.tvl_usd,
      category: protocol.category,
      chains: protocol.chains,
      change_7d: protocol.change_7d,
      listed_at: protocol.listed_at,
      watchlist: watchlist.has(protocol.slug),
      category_ratio: entry.ratio,
      thesis: makeThesis(
        protocol,
        entry.ratio,
        entry.rawMedian,
        globalRatio,
        entry.peers,
        entry.q1,
        entry.q3,
        value,
        valueLow,
        valueHigh,
        entry.confidence,
        entry.confidenceScore,
        entry.flags,
        entry.ageYears,
      ),
      farm_steps: farmPlan.steps,
      farm_summary: farmPlan.summary,
    };
  });

  const usedCategoryRatios = [...categoryStats.values()].map(({ ratio }) => ratio);
  const medianCategoryRatio = median(
    usedCategoryRatios.length > 0 ? usedCategoryRatios : [globalRatio],
  );
  const categories = [...new Set(board.map((row) => categoryKey(row.category)))].sort();
  const comparables = [...categoryStats.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([category, stats]) => ({
      category,
      peers: stats.peers,
      median_ratio: stats.ratio,
      q1: stats.q1,
      q3: stats.q3,
      top_peers: winsorisedComparables
        .filter(({ protocol }) => categoryKey(protocol.category) === category)
        .sort(
          (a, b) =>
            b.protocol.mcap_usd! - a.protocol.mcap_usd! ||
            (a.protocol.slug < b.protocol.slug ? -1 : a.protocol.slug > b.protocol.slug ? 1 : 0),
        )
        .slice(0, 5)
        .map(({ protocol, ratio }) => ({
          name: protocol.name,
          slug: protocol.slug,
          mcap_usd: protocol.mcap_usd!,
          tvl_usd: protocol.tvl_usd,
          ratio: Math.round(ratio * 1000) / 1000,
        })),
    }));
  const radar: Radar = {
    generated_from: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    rows: board,
    comparables,
    set_aside: setAside,
    stats: {
      candidates: candidates.length,
      set_aside: setAside.length,
      watchlist_count: snapshot.watchlist.length,
      live_count: live.length,
      total_tvl: snapshot.protocols.reduce((sum, protocol) => sum + protocol.tvl_usd, 0),
      median_category_ratio: medianCategoryRatio,
    },
    methodology: [
      'Only pre-token protocols are ranked; already-tokenised protocols with positive market cap and TVL supply the live comparable set.',
      'The screen sets aside bridge, canonical bridge, liquid staking, liquid restaking, restaked BTC and CEX categories; watchlist slugs are never set aside.',
      'Other set-aside rules flag names with a version marker, names containing wrapped, staked or staking, and names beginning with a supported exchange name.',
      'Live market-cap/TVL ratios are winsorised by clamping them to the global 10th and 90th percentiles before medians and quartiles are calculated.',
      'The category median is combined with the global median geometrically (a weighted geometric mean with four pseudo-peers at the global figure), so one outsized peer cannot set a category\'s price on its own; categories without peers use the global median.',
      'The base estimate is TVL multiplied by the shrunken category ratio.',
      'Seven-day growth is limited to -30% through +50%; its multiplier applies 90% of that move and cannot fall below 0.6.',
      'Maturity uses elapsed days from listed_at to the snapshot date, capped at six years; missing listing dates count as half a year.',
      'A TVL scale factor based on log10(TVL / $1 million) is limited to 0.85x through 1.35x.',
      'Chain breadth multiplies value by 1.00x for one chain, adding 0.02x per additional chain up to 1.10x.',
      'The value range reruns the same multiplier chain with category ratio quartiles geometrically shrunk toward global quartiles; categories with fewer than four peers use global quartiles first.',
      'Confidence weights peer support (50%, 100n/(n+4)), dispersion (30%, 100/(1+(q3-q1)/median)) and completeness (20%, 100 less 20 per missing growth or listing field); scores of 70+, 40-69 and below 40 are High, Moderate and Low.',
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
    if (row.implied_value_usd > 100000000000000) {
      return `Board value for "${row.slug}" exceeds the maximum supported value.`;
    }
    if (
      !Number.isInteger(row.value_low_usd) ||
      !Number.isInteger(row.value_high_usd) ||
      row.value_low_usd < 1 ||
      row.value_low_usd > row.implied_value_usd ||
      row.value_high_usd < row.implied_value_usd
    ) {
      return `Board value range for "${row.slug}" must be positive integers containing its implied value.`;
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
