import React from 'react';
import {SurgeCurve, BarRaceH, BarColumnsV, CliffDrop, MilestoneStairs} from './cat01_growth';
import {DualSizeStack, SplitVsClash, TugOfWar, PriceTierLadder, DominoChain} from './cat02_versus';
import {ChassisXray, VoltagePipes, ChargeDials, BatteryPackCells, AeroWindTunnel} from './cat03_tech';
import {SpaceBlueprint, CarHudCruise, OrbitalHalo, TrunkLuggageGrid, SeatCabinLayout} from './cat04_space';
import {CinemaCockpit, EcosystemHub, AdasSensorCone, ChipTopsBars, UiFluencySplit} from './cat05_cockpit';
import {StrategyTriangle, QuadrantMatrix, FunnelConversion, FlywheelLoop, SupplyChainStack} from './cat06_strategy';
import {HexRadar, DualRingsKpi, WaterfallCost, HeatmapGrid, ScorecardRank} from './cat07_analytics';
import {StereotypeStamps, BubbleCloud, PainToCure, MythVsFact, UserPersonaCards} from './cat08_sentiment';
import {VerticalTimeline, PenetrationWave, MarketSharePie, PriceBandMap, GlobalExportArcs} from './cat09_macro';
import {CategoryRewrite, VerdictScale, QuoteSpotlight, NextTargetRadar, ChecklistSummary} from './cat10_closing';

// Complete 50-Framework Registry (10 Categories x 5 Unique Archetypes)
export const FRAMEWORK_REGISTRY = {
  // Cat 01: Growth & Sales (01-05)
  surge_curve: {id: 'surge_curve', num: 1, category: 'growth', component: SurgeCurve},
  bar_race_h: {id: 'bar_race_h', num: 2, category: 'growth', component: BarRaceH},
  bar_columns_v: {id: 'bar_columns_v', num: 3, category: 'growth', component: BarColumnsV},
  cliff_drop: {id: 'cliff_drop', num: 4, category: 'growth', component: CliffDrop},
  milestone_stairs: {id: 'milestone_stairs', num: 5, category: 'growth', component: MilestoneStairs},

  // Cat 02: Versus & Showdown (06-10)
  dual_size_stack: {id: 'dual_size_stack', num: 6, category: 'versus', component: DualSizeStack},
  split_vs_clash: {id: 'split_vs_clash', num: 7, category: 'versus', component: SplitVsClash},
  tug_of_war: {id: 'tug_of_war', num: 8, category: 'versus', component: TugOfWar},
  price_tier_ladder: {id: 'price_tier_ladder', num: 9, category: 'versus', component: PriceTierLadder},
  domino_chain: {id: 'domino_chain', num: 10, category: 'versus', component: DominoChain},

  // Cat 03: Engineering & EV Tech (11-15)
  chassis_xray: {id: 'chassis_xray', num: 11, category: 'tech', component: ChassisXray},
  voltage_pipes: {id: 'voltage_pipes', num: 12, category: 'tech', component: VoltagePipes},
  charge_dials: {id: 'charge_dials', num: 13, category: 'tech', component: ChargeDials},
  battery_pack_cells: {id: 'battery_pack_cells', num: 14, category: 'tech', component: BatteryPackCells},
  aero_wind_tunnel: {id: 'aero_wind_tunnel', num: 15, category: 'tech', component: AeroWindTunnel},

  // Cat 04: Space & Showcase (16-20)
  space_blueprint: {id: 'space_blueprint', num: 16, category: 'space', component: SpaceBlueprint},
  car_hud_cruise: {id: 'car_hud_cruise', num: 17, category: 'space', component: CarHudCruise},
  orbital_halo: {id: 'orbital_halo', num: 18, category: 'space', component: OrbitalHalo},
  trunk_luggage_grid: {id: 'trunk_luggage_grid', num: 19, category: 'space', component: TrunkLuggageGrid},
  seat_cabin_layout: {id: 'seat_cabin_layout', num: 20, category: 'space', component: SeatCabinLayout},

  // Cat 05: Cockpit & Ecosystem (21-25)
  cinema_cockpit: {id: 'cinema_cockpit', num: 21, category: 'cockpit', component: CinemaCockpit},
  ecosystem_hub: {id: 'ecosystem_hub', num: 22, category: 'cockpit', component: EcosystemHub},
  adas_sensor_cone: {id: 'adas_sensor_cone', num: 23, category: 'cockpit', component: AdasSensorCone},
  chip_tops_bars: {id: 'chip_tops_bars', num: 24, category: 'cockpit', component: ChipTopsBars},
  ui_fluency_split: {id: 'ui_fluency_split', num: 25, category: 'cockpit', component: UiFluencySplit},

  // Cat 06: Business Strategy (26-30)
  strategy_triangle: {id: 'strategy_triangle', num: 26, category: 'strategy', component: StrategyTriangle},
  quadrant_matrix: {id: 'quadrant_matrix', num: 27, category: 'strategy', component: QuadrantMatrix},
  funnel_conversion: {id: 'funnel_conversion', num: 28, category: 'strategy', component: FunnelConversion},
  flywheel_loop: {id: 'flywheel_loop', num: 29, category: 'strategy', component: FlywheelLoop},
  supply_chain_stack: {id: 'supply_chain_stack', num: 30, category: 'strategy', component: SupplyChainStack},

  // Cat 07: Data Telemetry & Analytics (31-35)
  hex_radar: {id: 'hex_radar', num: 31, category: 'analytics', component: HexRadar},
  dual_rings_kpi: {id: 'dual_rings_kpi', num: 32, category: 'analytics', component: DualRingsKpi},
  waterfall_cost: {id: 'waterfall_cost', num: 33, category: 'analytics', component: WaterfallCost},
  heatmap_grid: {id: 'heatmap_grid', num: 34, category: 'analytics', component: HeatmapGrid},
  scorecard_rank: {id: 'scorecard_rank', num: 35, category: 'analytics', component: ScorecardRank},

  // Cat 08: Pain Points & Sentiment (36-40)
  stereotype_stamps: {id: 'stereotype_stamps', num: 36, category: 'sentiment', component: StereotypeStamps},
  bubble_cloud: {id: 'bubble_cloud', num: 37, category: 'sentiment', component: BubbleCloud},
  pain_to_cure: {id: 'pain_to_cure', num: 38, category: 'sentiment', component: PainToCure},
  myth_vs_fact: {id: 'myth_vs_fact', num: 39, category: 'sentiment', component: MythVsFact},
  user_persona_cards: {id: 'user_persona_cards', num: 40, category: 'sentiment', component: UserPersonaCards},

  // Cat 09: Timeline & Market Macro (41-45)
  vertical_timeline: {id: 'vertical_timeline', num: 41, category: 'macro', component: VerticalTimeline},
  penetration_wave: {id: 'penetration_wave', num: 42, category: 'macro', component: PenetrationWave},
  market_share_pie: {id: 'market_share_pie', num: 43, category: 'macro', component: MarketSharePie},
  price_band_map: {id: 'price_band_map', num: 44, category: 'macro', component: PriceBandMap},
  global_export_arcs: {id: 'global_export_arcs', num: 45, category: 'macro', component: GlobalExportArcs},

  // Cat 10: Insights & Closing Hooks (46-50)
  category_rewrite: {id: 'category_rewrite', num: 46, category: 'closing', component: CategoryRewrite},
  verdict_scale: {id: 'verdict_scale', num: 47, category: 'closing', component: VerdictScale},
  quote_spotlight: {id: 'quote_spotlight', num: 48, category: 'closing', component: QuoteSpotlight},
  next_target_radar: {id: 'next_target_radar', num: 49, category: 'closing', component: NextTargetRadar},
  checklist_summary: {id: 'checklist_summary', num: 50, category: 'closing', component: ChecklistSummary},
};

export const FRAMEWORK_IDS = Object.keys(FRAMEWORK_REGISTRY);

// Backwards-compatible aliases for earlier scene IDs
const ALIASES = {
  market_cliff: 'cliff_drop',
  trend_curve: 'surge_curve',
  strategy_tri: 'orbital_halo',
  dual_size: 'dual_size_stack',
  car_hud: 'car_hud_cruise',
  battery_800v: 'voltage_pipes',
  cockpit_showcase: 'cinema_cockpit',
  market_shift: 'category_rewrite',
  old_stereotype: 'stereotype_stamps',
  sales_surge: 'surge_curve',
  three_blades: 'orbital_halo',
  rival_domino: 'domino_chain',
  flyme_cockpit: 'cinema_cockpit',
  vote_feet: 'dual_rings_kpi',
  seagull_counter: 'hex_radar',
};

export const FrameworkRenderer = ({scene}) => {
  const rawType = scene?.framework || scene?.stage?.type || 'orbital_halo';
  const key = FRAMEWORK_REGISTRY[rawType] ? rawType : ALIASES[rawType] || 'orbital_halo';
  const Comp = FRAMEWORK_REGISTRY[key].component;
  return <Comp scene={scene} />;
};
