import { z } from "zod";
import { BUILDINGS, TECHS } from "./game.js";

const resourceEnum = z.enum(["oil", "energy", "food", "steel", "aluminium", "rare_minerals"]);
const buildingEnum = z.enum(BUILDINGS.map((b) => b.key) as [string, ...string[]]);
const techEnum = z.enum(TECHS.map((t) => t.key) as [string, ...string[]]);

export const handleSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_]{3,20}$/, "handle_invalid");

export const registerSchema = z.object({
  handle: handleSchema,
  displayName: z.string().trim().min(2).max(32),
  salt: z.string().regex(/^[0-9a-f]{32}$/),
  iterations: z.number().int().min(100_000).max(1_200_000),
  authKey: z.string().regex(/^[0-9a-f]{64}$/),
});

export const loginSchema = z.object({
  handle: handleSchema,
  authKey: z.string().regex(/^[0-9a-f]{64}$/),
});

export const claimSchema = z.object({ countryId: z.number().int().positive() });

export const buildSchema = z.object({
  countryId: z.number().int().positive(),
  building: buildingEnum,
});

export const researchSchema = z.object({
  countryId: z.number().int().positive(),
  tech: techEnum,
});

export const taxSchema = z.object({
  countryId: z.number().int().positive(),
  taxBp: z.number().int().min(500).max(4500),
});

export const orderSchema = z.object({
  countryId: z.number().int().positive(),
  resource: resourceEnum,
  side: z.enum(["buy", "sell"]),
  price: z.number().int().min(1).max(1_000_000_000_000),
  quantity: z.number().int().min(1_000).max(1_000_000_000_000),
});

export const cancelOrderSchema = z.object({
  countryId: z.number().int().positive(),
  orderId: z.number().int().positive(),
});
