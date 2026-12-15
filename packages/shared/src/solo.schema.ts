import { z } from 'zod';
import { DecimalStringSchema, NullableDecimalStringSchema } from './webhook.schema';

export const SoloModeSchema = z.enum(['FFA', 'TEAM']);
export type SoloModeType = z.infer<typeof SoloModeSchema>;

export const CreateSoloChallengeSchema = z.object({
  title: z.string().trim().max(100).optional(),
  hostName: z.string().trim().min(1).max(40),
  mode: SoloModeSchema.default('FFA'),
  maxPlayers: z.coerce.number().int().min(2).max(10).default(2),
  teamSize: z.coerce.number().int().min(1).max(3).default(1),
  durationMinutes: z.coerce.number().int().min(5).max(60 * 24 * 30),
  startingCapital: DecimalStringSchema.refine((v) => Number(v) > 0, 'Vốn phải > 0'),
  stakeAmount: DecimalStringSchema.default('0'),
  stakeUnit: z.string().trim().min(1).max(20).default('đồng'),
});
export type CreateSoloChallengeInput = z.infer<typeof CreateSoloChallengeSchema>;

export const JoinSoloChallengeSchema = z.object({
  displayName: z.string().trim().min(1).max(40),
  team: z.coerce.number().int().min(1).max(2).optional(),
});
export type JoinSoloChallengeInput = z.infer<typeof JoinSoloChallengeSchema>;

export const SoloOrderSchema = z.object({
  side: z.enum(['BUY', 'SELL']),
  lots: DecimalStringSchema.refine((v) => Number(v) >= 0.01 && Number(v) <= 100, 'Lot từ 0.01 đến 100'),
  stopLoss: NullableDecimalStringSchema.optional(),
  takeProfit: NullableDecimalStringSchema.optional(),
});
export type SoloOrderInput = z.infer<typeof SoloOrderSchema>;
