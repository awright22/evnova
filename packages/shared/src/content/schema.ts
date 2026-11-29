/**
 * Schemas for the content data in `packages/shared/data/`.
 *
 * Every data file is validated at server start, so a bad number fails loudly at
 * boot rather than quietly in the simulation. The inferred types are the ones
 * the rest of the codebase uses: there is no second hand-written interface to
 * drift out of sync.
 */

import { z } from 'zod';

/** The ten commodities, by their plain data keys. */
export const CommodityId = z.enum([
  'ore',
  'ice',
  'grain',
  'alloy',
  'propellant',
  'provisions',
  'machinery',
  'circuitry',
  'ordnance',
  'leaf',
]);
export type CommodityId = z.infer<typeof CommodityId>;

/** Tickers of the listed companies that manufacture modules. */
export const ManufacturerId = z.enum(['HRC', 'SLP', 'RPO']);
export type ManufacturerId = z.infer<typeof ManufacturerId>;

export const ModuleType = z.enum([
  'bridge',
  'hull',
  'armour',
  'engine',
  'thruster',
  'reactor',
  'shield',
  'weapon',
  'turret',
  'rack',
  'beam',
  'defense',
  'mining',
  'cargo',
  'tank',
]);
export type ModuleType = z.infer<typeof ModuleType>;

const Footprint = z.object({
  width: z.int().min(1).max(8),
  height: z.int().min(1).max(8),
});

/**
 * What a weapon module does.
 *
 * Carried by anything on a mount: weapons, turrets, racks, beams, point
 * defense and mining rigs. `damage` is per round for the things that fire
 * rounds, per second for a beam, which is on its mark continuously — and
 * for a mining rig it is not damage at all but units of rock a second,
 * because a rig is a beam pointed at something that cannot be hurt.
 */
export const WeaponDef = z.object({
  /** Per round; per second for a beam; units of rock a second for a rig. */
  damage: z.number().positive(),
  roundsPerSecond: z.number().positive(),
  /** Muzzle velocity in units per second. Ignored by a beam, which arrives. */
  projectileSpeed: z.number().positive(),
  /** Maximum distance a round travels before it expires. */
  range: z.number().positive(),
  /** Random angular spread in radians, applied from a seeded generator. */
  spread: z.number().min(0).default(0),
  /** Turrets only: half-arc the mount can traverse, in radians. */
  arc: z.number().positive().optional(),
  /** Turrets only: traverse rate in radians per second. */
  tracking: z.number().positive().optional(),
  /** Racks only: turn rate of the round, in radians per second. */
  homing: z.number().positive().optional(),
  /** Racks only: units of Ordnance each shot consumes. */
  ammoPerShot: z.int().positive().optional(),
});
export type WeaponDef = z.infer<typeof WeaponDef>;

/**
 * A module definition.
 *
 * Type-specific stats are optional here and checked against the type by
 * `refine` below, so a module that claims to be an engine must carry thrust and
 * a module that is not an engine must not.
 */
export const ModuleDef = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    type: ModuleType,
    manufacturer: ManufacturerId,
    tier: z.int().min(1).max(3),
    footprint: Footprint,
    mass: z.number().positive(),
    hitPoints: z.number().positive(),
    cost: z.int().nonnegative(),
    bom: z.partialRecord(CommodityId, z.int().positive()),
    power: z.object({
      draw: z.number().nonnegative().optional(),
      output: z.number().nonnegative().optional(),
    }),
    description: z.string().min(1),

    // Type-specific.
    thrust: z.number().positive().optional(),
    torque: z.number().positive().optional(),
    cargoCapacity: z.int().positive().optional(),
    propellantCapacity: z.int().positive().optional(),
    shieldCapacity: z.number().positive().optional(),
    shieldRegen: z.number().positive().optional(),
    shieldDelay: z.number().positive().optional(),
    weapon: WeaponDef.optional(),
    /**
     * Hull sections only: the shape the section is drawn as. A wedge is a
     * raked corner, a nose a prow, a fin a swept blade. To the simulation it
     * is a whole cell either way — hitbox, mass and damage are the hull
     * section's — because the grid is the ship's mechanics and this is only
     * its look. Rotation picks which corner is raked or which way it points.
     */
    shape: z.enum(['wedge', 'nose', 'fin']).optional(),
  })
  .refine((m) => m.shape === undefined || m.type === 'hull', {
    message: 'only hull sections may declare a drawn shape',
    path: ['shape'],
  })
  .refine((m) => (m.type === 'engine') === (m.thrust !== undefined), {
    message: 'engines must declare thrust, and only engines may',
    path: ['thrust'],
  })
  .refine((m) => (m.type === 'thruster') === (m.torque !== undefined), {
    message: 'thrusters must declare torque, and only thrusters may',
    path: ['torque'],
  })
  .refine((m) => (m.type === 'cargo') === (m.cargoCapacity !== undefined), {
    message: 'cargo bays must declare cargoCapacity, and only cargo bays may',
    path: ['cargoCapacity'],
  })
  .refine((m) => (m.type === 'tank') === (m.propellantCapacity !== undefined), {
    message: 'tanks must declare propellantCapacity, and only tanks may',
    path: ['propellantCapacity'],
  })
  .refine((m) => (m.type === 'shield') === (m.shieldCapacity !== undefined), {
    message: 'shield generators must declare shieldCapacity, and only they may',
    path: ['shieldCapacity'],
  })
  .refine((m) => (m.type === 'reactor') === (m.power.output !== undefined), {
    message: 'reactors must declare power output, and only reactors may',
    path: ['power', 'output'],
  })
  .refine(
    (m) =>
      (m.type === 'weapon' ||
        m.type === 'turret' ||
        m.type === 'rack' ||
        m.type === 'beam' ||
        m.type === 'defense' ||
        m.type === 'mining') === (m.weapon !== undefined),
    {
      message:
        'only weapons, turrets, racks, beams, point defense and mining rigs declare ' +
        'weapon stats, and all of them must',
      path: ['weapon'],
    },
  )
  .refine((m) => m.type !== 'turret' || m.weapon?.arc !== undefined, {
    message: 'a turret must declare the arc it can traverse',
    path: ['weapon', 'arc'],
  })
  .refine((m) => m.type !== 'rack' || m.weapon?.homing !== undefined, {
    message: 'a missile rack must declare its rounds\' homing rate',
    path: ['weapon', 'homing'],
  })
  .refine((m) => m.weapon?.ammoPerShot === undefined || m.type === 'rack', {
    message: 'only a missile rack consumes Ordnance to fire',
    path: ['weapon', 'ammoPerShot'],
  })
  .refine((m) => m.type !== 'defense' || m.weapon?.arc !== undefined, {
    message: 'point defense must declare the arc it covers',
    path: ['weapon', 'arc'],
  })
  .refine(
    (m) => (m.type !== 'beam' && m.type !== 'mining') || (m.power.draw ?? 0) > 0,
    {
      message: 'a beam or a mining rig runs on power and must declare its draw',
      path: ['power', 'draw'],
    },
  );
export type ModuleDef = z.infer<typeof ModuleDef>;

export const ModuleCatalogue = z.object({
  modules: z.array(ModuleDef).min(1),
});
export type ModuleCatalogue = z.infer<typeof ModuleCatalogue>;

/** A quarter-turn, in degrees. */
export const Rotation = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]);
export type Rotation = z.infer<typeof Rotation>;

/**
 * One module placed on the grid. `x` grows forward toward the nose and `y`
 * grows to starboard, so a module's lane astern is simply the cells at lower
 * `x` in its own rows.
 */
export const Placement = z.object({
  moduleId: z.string().min(1),
  x: z.int().min(-64).max(64),
  y: z.int().min(-64).max(64),
  rotation: Rotation.default(0),
});
export type Placement = z.infer<typeof Placement>;

export const LicenceId = z.enum([
  'open-ticket',
  'frigate-warrant',
  'cruiser-warrant',
  'capital-charter',
]);
export type LicenceId = z.infer<typeof LicenceId>;

/** A ship design. Player ships, the starter ship and NPC ships share this. */
export const Blueprint = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  licence: LicenceId,
  placements: z.array(Placement).min(1),
  /** Two paint colours, as hex. The renderer derives a third for panel lines. */
  paint: z.tuple([z.string().regex(/^#[0-9a-fA-F]{6}$/), z.string().regex(/^#[0-9a-fA-F]{6}$/)]),
  description: z.string().min(1).optional(),
});
export type Blueprint = z.infer<typeof Blueprint>;

export const BlueprintLibrary = z.object({
  blueprints: z.array(Blueprint).min(1),
});
export type BlueprintLibrary = z.infer<typeof BlueprintLibrary>;

export const LicenceDef = z.object({
  name: z.string().min(1),
  maxModules: z.int().positive(),
  maxExtent: z.int().positive(),
  cost: z.int().nonnegative(),
  /** Where this sits on the ladder. A captain buys upward, never sideways. */
  rank: z.int().nonnegative(),
});
export type LicenceDef = z.infer<typeof LicenceDef>;

/**
 * How much law reaches a system.
 *
 * `secured` is the Home Roads: attacking lawful traffic gets you posted,
 * patrols respond, and ports close to you until you pay the composition.
 * `contested` is the Concessions, where patrols are thin and on a schedule
 * everyone knows. `lawless` is the Marque.
 */
export const SecurityLevel = z.enum(['secured', 'contested', 'lawless']);
export type SecurityLevel = z.infer<typeof SecurityLevel>;

/** What a commodity is made of, in the economy's terms. */
export const CommodityTier = z.enum([
  'raw',
  'refined',
  'consumer',
  'manufactured',
  'luxury',
]);
export type CommodityTier = z.infer<typeof CommodityTier>;

export const CommodityDef = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  tier: CommodityTier,
  /** Marks a unit fetches at a berth holding exactly its target stock. */
  basePrice: z.int().positive(),
  /** Carried mass, so a hold of Ore flies worse than a hold of Leaf. */
  tonnesPerUnit: z.number().positive(),
  description: z.string().min(1),
});
export type CommodityDef = z.infer<typeof CommodityDef>;

export const CommodityCatalogue = z.object({
  commodities: z.array(CommodityDef).min(1),
});
export type CommodityCatalogue = z.infer<typeof CommodityCatalogue>;

/** The floor and ceiling a tier's price is held between, as base multiples. */
const PriceBand = z.object({
  min: z.number().positive(),
  max: z.number().positive(),
});

export const Tuning = z.object({
  flight: z.object({
    topSpeedCoefficient: z.number().positive(),
    topSpeedExponent: z.number().positive(),
    turnRateCoefficient: z.number().positive(),
    turnRateExponent: z.number().positive(),
    turnDampingBase: z.number().positive(),
    minTopSpeed: z.number().positive(),
    maxTopSpeed: z.number().positive(),
    minTurnRate: z.number().positive(),
    maxTurnRate: z.number().positive(),
  }),
  thrusters: z.object({
    referenceArm: z.number().positive(),
    maxLeverageMultiplier: z.number().min(1),
  }),
  mass: z.object({
    tonnesPerCargoUnit: z.number().positive(),
    tonnesPerPropellantUnit: z.number().positive(),
  }),
  hull: z.object({
    structureWriteOffFraction: z.number().min(0).max(1),
  }),
  ports: z.object({
    landingFee: z.int().nonnegative(),
    repairPricePerPoint: z.number().positive(),
    magazineCapacity: z.int().positive(),
  }),
  licences: z.record(LicenceId, LicenceDef),
  start: z.object({
    draught: z.string().min(1),
    system: z.string().min(1),
    ordnance: z.int().nonnegative(),
  }),
  market: z.object({
    /** How hard price answers scarcity. */
    elasticity: z.number().positive(),
    /** What a berth keeps between what it pays and what it charges, 0..1. */
    spread: z.number().min(0).max(1),
    bands: z.object({
      raw: PriceBand,
      refined: PriceBand,
      consumer: PriceBand,
      manufactured: PriceBand,
      luxury: PriceBand,
    }),
    /** Hours of throughput a berth wants on hand. */
    targetHours: z.number().positive(),
    /** And the least it wants, for something it neither makes nor eats. */
    baselineTarget: z.int().positive(),
    /** How much more than its target a berth can physically hold. */
    capacityMultiple: z.number().min(1),
    /** How far off target a berth opens, toward capacity or toward empty. */
    openingLean: z.number().min(0).max(0.8),
  }),
  freight: z.object({
    /** Units the Reach's freighters move an hour, across every commodity. */
    unitsPerHour: z.number().positive(),
    /** How far from target a berth must be before freight bothers, 0..1. */
    threshold: z.number().min(0).max(1),
    /** The smallest load worth a sailing: time is saved up until it pays for this. */
    minLoad: z.number().min(1),
    /** How many lanes a load will travel. */
    maxHops: z.int().positive(),
  }),
  manufacturers: z.record(ManufacturerId, z.string().min(1)),
  letters: z.object({
    /** Which good each charter holds the monopoly on, in the Home Roads. */
    monopolies: z.record(z.string(), CommodityId),
    goodStanding: z.number(),
    scanChance: z.number().min(0).max(1),
    scanRange: z.number().positive(),
    cost: z.int().nonnegative(),
    requiresStanding: z.number(),
    lapsesBelow: z.number(),
    standingCost: z.number().nonnegative(),
    prizePremium: z.number().min(0).max(0.5),
  }),
  npc: z.object({
    /** Distance a hunter closes to before it opens fire. */
    engageRange: z.number().positive(),
    /** Closer than this it stops closing. */
    breakOffRange: z.number().positive(),
    /** Structure below which it turns away and runs, 0..1. */
    retreatIntegrity: z.number().min(0).max(1),
    /** How much of the lead on a moving mark it lays off, 0..1. */
    leadFraction: z.number().min(0).max(1),
    /** How far its aim sways either side, radians. */
    aimWander: z.number().min(0),
    /** How near its aim it has to be to fire, radians. */
    aimTolerance: z.number().positive(),
    /** The furthest from a hunter's station a hull may be and still be its mark. */
    leash: z.number().positive(),
  }),
  commissions: z.object({
    /**
     * The bond on a consignment, as a multiple of what the goods are worth
     * at their base price. Posted when it is taken and returned when it is
     * delivered. At least 1, or a consignment is worth more sold than
     * carried.
     */
    bondRate: z.number().min(1),
  }),
  standing: z.object({
    floor: z.number(),
    ceiling: z.number(),
    opening: z.number(),
    /** A berth closes to a captain below this. */
    refusedBelow: z.number(),
    /** Above this, standing starts shading the Staple's spread. */
    discountAbove: z.number(),
    /** And never by more than this fraction, which stays inside the spread. */
    maxDiscount: z.number().min(0).max(0.5),
    /** A gain with one company costs this fraction of it with the others. */
    rivalShare: z.number().min(0).max(1),
    perTradeUnit: z.number(),
    perFreighterLost: z.number(),
    perUnletteredKilled: z.number(),
    perCommission: z.number(),
    perSmugglingCaught: z.number(),
    /** How fast an unworked standing drifts back toward nothing, a day. */
    decayPerDay: z.number().nonnegative(),
  }),
  exchange: z.object({
    /** Seconds between market ticks. */
    tickSeconds: z.number().positive(),
    /** Taken on every trade and destroyed. */
    feeRate: z.number().min(0).max(0.2),
    /** Fair value is smoothed earnings times this. */
    multiple: z.number().positive(),
    /** And never below this, in marks a share. */
    valueFloor: z.number().positive(),
    /** Fraction of the gap to fair value the house trader covers a tick. */
    houseRate: z.number().positive().max(1),
    /** How much of a tick's earnings counts toward the smoothed figure. */
    smoothing: z.number().positive().max(1),
    /**
     * The least a company's smoothed earnings may fall to, as a fraction of
     * what it opened on. Its going concern, below the trading.
     */
    earningsFloor: z.number().min(0).max(1),
    /** What of a captain's purchase at a Staple is the producer's earnings, 0..1. */
    salesShare: z.number().min(0).max(1),
    /**
     * The share of its opening earnings a company makes with no captain
     * anywhere near it, 0..1: its own hulls, yards and contracts. Folded into
     * the smoothed figure every tick and never paid out as a dividend.
     */
    goingConcern: z.number().min(0).max(1),
    /** Most of a float one captain may hold. */
    holdingCap: z.number().positive().max(1),
    /** Most of a pool's shares one order may take. */
    maxPoolFraction: z.number().positive().max(1),
    /** Equity needed against a short position, to open or add to it. */
    marginRate: z.number().positive().max(4),
    /** And the level equity may fall to before the position is closed out. */
    maintenanceRate: z.number().positive().max(4),
    /** Share of earnings paid out when a dividend falls. */
    dividendFraction: z.number().min(0).max(1),
    /** Dividends fall every this many market ticks. */
    dividendEvery: z.int().positive(),
    /** Headlines kept for the feed. */
    newsKeep: z.int().positive(),
    /** Price readings kept per listing, for the chart. */
    historyKeep: z.int().positive(),
  }),
  yard: z.object({
    /** Liveries a yard delivers a built hull in, chosen by the hull's id. */
    liveries: z
      .array(z.tuple([z.string().regex(/^#[0-9a-fA-F]{6}$/), z.string().regex(/^#[0-9a-fA-F]{6}$/)]))
      .min(1),
    /** Insurance on the hull, as a fraction of what its modules cost. */
    insurancePremium: z.number().min(0),
    /** What a refit returns of the marks value it strips, 0..1. */
    refundFraction: z.number().min(0).max(1),
    /** What insurance settles on a written-off hull, as a share of its cost. */
    claimFraction: z.number().min(0).max(1),
    /**
     * What a captain may have their hulls painted in: spec section 4, players
     * pick two paint colours. One goes on the bands, one on the stripe.
     */
    paints: z
      .array(
        z.object({
          id: z.string().min(1),
          name: z.string().min(1),
          hex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
        }),
      )
      .min(2)
      .refine((paints) => new Set(paints.map((paint) => paint.hex.toLowerCase())).size === paints.length, {
        message: 'two paints share a colour',
      }),
  }),
  law: z.object({
    compositionPerDamage: z.number().nonnegative(),
    compositionPerWriteOff: z.int().nonnegative(),
    /** Marks the Court pays a captain for any of the Unlettered written off. */
    headMoney: z.int().nonnegative(),
    /** Damage to one lawful hull the Court lets pass as an accident. */
    strayDamage: z.number().nonnegative(),
    /** And the seconds it has to fall within to be one. */
    strayWindowSeconds: z.number().positive(),
    /** How long a captain has to settle a seizure's composition before being posted. */
    seizureGraceSeconds: z.number().nonnegative(),
    /** Security levels whose berths turn a posted captain away. */
    postedRefusedIn: z.array(SecurityLevel),
    weightBySecurity: z.object({
      secured: z.number().min(0),
      contested: z.number().min(0),
      lawless: z.number().min(0),
    }),
  }),
  world: z.object({
    spawnStandoff: z.number().positive(),
    /** How far short of a system's principal berth a hull comes out of a lane. */
    arrivalStandoff: z.number().positive(),
    /** And the least distance from the star it is ever set down at. */
    arrivalStarClearance: z.number().positive(),
    raiderStandoff: z.number().positive(),
    raiderScatter: z.number().positive(),
    /** How many Unlettered hunt a system, by how much law reaches it. */
    raidersBySecurity: z.object({
      secured: z.int().nonnegative(),
      contested: z.int().nonnegative(),
      lawless: z.int().nonnegative(),
    }),
    /** Units a rock recovers in a day of world time, while nobody works it. */
    rockPerDay: z.number().nonnegative().default(40),
    /** And how many of the Prize Court's patrols answer for it. */
    patrolsBySecurity: z.object({
      secured: z.int().nonnegative(),
      contested: z.int().nonnegative(),
      lawless: z.int().nonnegative(),
    }),
  }),
});
export type Tuning = z.infer<typeof Tuning>;

export const RegionId = z.enum(['home-roads', 'concessions', 'marque']);
export type RegionId = z.infer<typeof RegionId>;

export const PortOwner = z.enum(['kessler', 'thirty', 'reprisal', 'unlettered', 'neutral']);
export type PortOwner = z.infer<typeof PortOwner>;

/** Services a port offers. The plain terms; the interface shows the in-world ones. */
export const PortService = z.enum([
  'staple',
  'bourse',
  'factor',
  'yard',
  'moorings',
  'repair',
]);
export type PortService = z.infer<typeof PortService>;

const HexColour = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/**
 * What a berth makes and what it eats, in units an hour.
 *
 * Everything else about its market follows from these: the target stock it
 * wants on hand, the capacity it can hold, and which way its prices drift
 * when nobody trades with it.
 */
export const PortTrade = z.object({
  produces: z.record(z.string(), z.number().nonnegative()).default({}),
  consumes: z.record(z.string(), z.number().nonnegative()).default({}),
});
export type PortTrade = z.infer<typeof PortTrade>;

/**
 * What a listed company earns from.
 *
 * Spec section 10: earnings come only from events that are costly to fake.
 * Each of these names one such event class, and the Exchange credits the
 * company when one happens — never on gross trade volume, which wash trading
 * can inflate for nothing.
 */
export const EarningsRule = z.discriminatedUnion('kind', [
  z.object({
    /** Goods actually leaving this company's ports' stockpiles to buyers. */
    kind: z.literal('goods-sold'),
    commodities: z.array(CommodityId).min(1),
  }),
  z.object({
    /** Marks captains spend on this company's fittings, net of refunds. */
    kind: z.literal('modules-sold'),
    manufacturer: ManufacturerId,
  }),
  z.object({
    /** Freight delivered in these regions, less freight destroyed there. */
    kind: z.literal('freight'),
    regions: z.array(RegionId).min(1),
  }),
  z.object({
    /** Cargo scooped from wrecks and sold, which is salvage. */
    kind: z.literal('salvage'),
  }),
  z.object({
    /** Hull insurance premiums taken, less claims settled. */
    kind: z.literal('insurance'),
  }),
]);
export type EarningsRule = z.infer<typeof EarningsRule>;

/** Whose charter a listed company belongs to, or nobody's. */
export const CompanyParent = z.enum(['kessler', 'thirty', 'reprisal', 'independent']);
export type CompanyParent = z.infer<typeof CompanyParent>;

export const CompanyDef = z.object({
  /** Three letters, as the Gazette prints them. */
  ticker: z.string().regex(/^[A-Z]{3}$/),
  name: z.string().min(1),
  /** Which charter it belongs to, or independent. */
  parent: CompanyParent,
  sector: z.string().min(1),
  /**
   * Whose ports count as "its ports" for a goods-sold rule.
   *
   * Three companies share each charter's berths, so the rule also names the
   * commodities: Daughters' Provision earns on Grain at a Kessler berth and
   * the Chandlery earns on Circuitry at the same one.
   */
  ports: PortOwner.optional(),
  earns: z.array(EarningsRule).min(1),
  /** Shares in issue. A captain may hold only a fraction of this. */
  float: z.int().positive(),
  /** Shares the pool opens holding. The rest are notionally in other hands. */
  poolShares: z.int().positive(),
  /**
   * Earnings a market tick, as the company opens.
   *
   * The opening price follows from this through `fairValue`, so a listing
   * starts at what it is worth rather than at a number written beside it and
   * then lurching on the first tick.
   */
  openingEarnings: z.number().positive(),
  description: z.string().min(1),
});
export type CompanyDef = z.infer<typeof CompanyDef>;

/**
 * What a commission asks of a captain.
 *
 * Five kinds, from spec section 11. Each names what has to happen for the
 * commission to be answered; the text and the numbers around it are the
 * template's.
 */
export const CommissionKind = z.enum([
  /** Carry a parcel of goods to a named berth before a deadline. */
  'delivery',
  /** Carry people, who take hold space and do not like being shot at. */
  'passengers',
  /** Destroy a named Unlettered captain, who is out there somewhere. */
  'bounty',
  /** See a company freighter safely out of a system. */
  'escort',
  /** Carry a monopoly good into the Home Roads without being caught. */
  'smuggling',
]);
export type CommissionKind = z.infer<typeof CommissionKind>;

export const CommissionTemplate = z.object({
  id: z.string().min(1),
  kind: CommissionKind,
  /** Which charter posts it, or absent for one any berth may offer. */
  charter: z.enum(['kessler', 'thirty', 'reprisal']).optional(),
  /** The least standing with the poster that sees this offered at all. */
  requiresStanding: z.number().default(0),
  /** Headline on the board, with {placeholders} the engine fills. */
  title: z.string().min(1),
  /** The Factor's own words, same placeholders. */
  brief: z.string().min(1),
  /** What is said when it is answered, and when it is not. */
  onDone: z.string().min(1),
  onFailed: z.string().min(1),
  /** Marks paid, before the per-jump and per-unit parts below. */
  basePay: z.int().nonnegative(),
  perJump: z.int().nonnegative().default(0),
  perUnit: z.int().nonnegative().default(0),
  /** Hours of world time allowed, or 0 for a commission with no deadline. */
  hours: z.number().nonnegative().default(0),
  /** Units carried, as a range the engine picks from. */
  units: z.tuple([z.int().nonnegative(), z.int().nonnegative()]).default([0, 0]),
  /** Goods this template will ask for, or empty for the engine to choose. */
  commodities: z.array(CommodityId).default([]),
  /** Standing the poster gains when it is answered. */
  standing: z.number().default(0),
  /** The furthest it will send a captain, in lanes. */
  maxJumps: z.int().positive().default(6),
});
export type CommissionTemplate = z.infer<typeof CommissionTemplate>;

/**
 * One beat of a hand-written chain.
 *
 * A chain is a sequence of these, run in order, each a commission in its own
 * right. Spec section 19 gives the three plots; the beats are where they are
 * actually told.
 */
export const ChainStep = z.object({
  kind: CommissionKind,
  title: z.string().min(1),
  brief: z.string().min(1),
  onDone: z.string().min(1),
  onFailed: z.string().min(1),
  basePay: z.int().nonnegative(),
  hours: z.number().nonnegative().default(0),
  units: z.int().nonnegative().default(0),
  commodity: CommodityId.optional(),
  /** Where it must be answered, when the plot names a place. */
  toPort: z.string().optional(),
  toSystem: z.string().optional(),
});
export type ChainStep = z.infer<typeof ChainStep>;

export const ChainDef = z.object({
  id: z.string().min(1),
  charter: z.enum(['kessler', 'thirty', 'reprisal']),
  name: z.string().min(1),
  /** The premise, as the Factor puts it when the first beat is offered. */
  premise: z.string().min(1),
  requiresStanding: z.number().default(0),
  steps: z.array(ChainStep).min(5).max(7),
  /** The two endings, and what each is worth. */
  endings: z
    .array(
      z.object({
        id: z.string().min(1),
        choice: z.string().min(1),
        text: z.string().min(1),
        pay: z.int().nonnegative(),
        /**
         * Standing the issuer moves by.
         *
         * The other two move on their own: `shiftStanding` applies the rival
         * share to every change, and a second explicit figure here would
         * double-count it and break the zero-sum property the three charters
         * are built on.
         */
        standing: z.number(),
        /** The line the Gazette runs. */
        headline: z.string().min(1),
      }),
    )
    .length(2),
});
export type ChainDef = z.infer<typeof ChainDef>;

export const CommissionBook = z.object({
  templates: z.array(CommissionTemplate).min(1),
  chains: z.array(ChainDef).min(1),
});

export const CompanyRegister = z.object({
  companies: z.array(CompanyDef).min(1),
});

/** What kind of body a berth is drawn as. */
export const WorldKind = z.enum(['terra', 'arid', 'ice', 'gas', 'moon']);
export type WorldKind = z.infer<typeof WorldKind>;

export const WorldDef = z.object({
  kind: WorldKind,
  lights: z.number().min(0).max(1),
  ring: z.boolean().optional(),
});
export type WorldDef = z.infer<typeof WorldDef>;

export const PortDef = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    owner: PortOwner,
    x: z.number(),
    y: z.number(),
    radius: z.number().positive(),
    services: z.array(PortService),
    /** Present on every berth with a Staple; absent on one without. */
    trade: PortTrade.optional(),
    /**
     * The highest tier this Yard stocks from each maker.
     *
     * Spec section 7: higher-tier fittings are sold only at certain ports. A
     * company's own yard carries its own maker's best work and a rival's only
     * second-hand, which is what makes where you build a decision. Present on
     * every berth with a Yard and absent on one without.
     */
    yardStock: z.partialRecord(ManufacturerId, z.int().min(1).max(3)).optional(),
    /**
     * A company's seat, where its letters of marque are issued.
     *
     * Spec section 19 names exactly three: Countinghouse, Quorum and
     * Barratry. Marked in data rather than listed in code so the one place
     * that decides is the content.
     */
    seat: z.boolean().optional(),
    surfaceColour: HexColour,
    accentColour: HexColour,
    /**
     * The body the berth stands on or over, which is only how it is drawn.
     *
     * Spec section 4: procedural planets with atmosphere and night-side
     * lights. The kind picks the surface, `lights` says how much of the night
     * side is lit by people (0 for nobody, 1 for a company's seat), and a
     * `ring` is an orbital habitat round it — the ring a description means
     * when it says somebody is buried on one.
     */
    world: WorldDef,
    description: z.string().min(1),
  })
  .refine((port) => port.services.includes('yard') === (port.yardStock !== undefined), {
    message: 'a berth with a Yard must say what it stocks, and one without must not',
    path: ['yardStock'],
  });
export type PortDef = z.infer<typeof PortDef>;

export const StarDef = z.object({
  name: z.string().min(1),
  radius: z.number().positive(),
  colour: HexColour,
  coronaColour: HexColour,
  /** Tints the lighting on every hull in the system. */
  lightTint: HexColour,
});
export type StarDef = z.infer<typeof StarDef>;

export const SystemDef = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  region: RegionId,
  security: SecurityLevel,
  description: z.string().min(1),
  /** Position on the chart, in chart units. Only the map reads these. */
  mapX: z.number(),
  mapY: z.number(),
  /** Systems reachable by one hyperjump. Links are validated to be mutual. */
  links: z.array(z.string().min(1)),
  star: StarDef,
  /** Distance from the centre at which the system ends. */
  radius: z.number().positive(),
  /**
   * A belt worth cutting into, if this system has one.
   *
   * Only raw goods: a rock is Ore or Ice, and anything else would be a
   * refinery. The Home Roads have none left worth the trouble, which is
   * why their Ore comes in on somebody's freighter.
   */
  belt: z
    .object({
      commodity: CommodityId,
      rocks: z.int().min(1).max(64),
      /** Units in a whole rock, before anybody has been at it. */
      unitsEach: z.int().min(1).max(5000),
    })
    .optional(),
  ports: z.array(PortDef),
});
export type SystemDef = z.infer<typeof SystemDef>;

export const SystemLibrary = z.object({
  systems: z.array(SystemDef).min(1),
});
export type SystemLibrary = z.infer<typeof SystemLibrary>;
