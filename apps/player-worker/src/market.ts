import { HTTPException } from "hono/http-exception";
import type { ResourceKey } from "@dominion/core";
import { all, iso, one, run } from "./db.js";

const DEFAULT_FEE_BP = 60;
const MAX_MATCHES = 20;

export interface OrderRow {
  id: number;
  country_id: number;
  resource: string;
  side: "buy" | "sell";
  price: number;
  quantity: number;
  filled: number;
  status: string;
  created_at: string;
  country_name?: string;
}

async function withLock<T>(db: D1Database, resource: ResourceKey, fn: () => Promise<T>): Promise<T> {
  const holder = crypto.randomUUID();
  const now = Date.now();
  const until = iso(now + 20_000);
  const got = await run(
    db,
    `UPDATE market_locks SET holder = ?, expires_at = ? WHERE resource = ?
       AND (holder IS NULL OR expires_at < ?)`,
    holder,
    until,
    resource,
    iso(now),
  );
  if (!got.meta.changes) throw new HTTPException(429, { message: "market_busy_retry" });
  try {
    return await fn();
  } finally {
    await run(db, "UPDATE market_locks SET holder = NULL WHERE resource = ? AND holder = ?", resource, holder).catch(() => undefined);
  }
}

export async function getBook(db: D1Database, resource: ResourceKey) {
  const buys = await all<OrderRow>(
    db,
    `SELECT o.id, o.country_id, o.resource, o.side, o.price, o.quantity, o.filled, o.status, o.created_at,
            c.name_fa AS country_name
       FROM market_orders o JOIN countries c ON c.id = o.country_id
      WHERE o.resource = ? AND o.side = 'buy' AND o.status IN ('open','partial')
      ORDER BY o.price DESC, o.created_at ASC LIMIT 6`,
    resource,
  );
  const sells = await all<OrderRow>(
    db,
    `SELECT o.id, o.country_id, o.resource, o.side, o.price, o.quantity, o.filled, o.status, o.created_at,
            c.name_fa AS country_name
       FROM market_orders o JOIN countries c ON c.id = o.country_id
      WHERE o.resource = ? AND o.side = 'sell' AND o.status IN ('open','partial')
      ORDER BY o.price ASC, o.created_at ASC LIMIT 6`,
    resource,
  );
  const last = await one<{ price: number }>(db, "SELECT price FROM market_fills WHERE resource = ? ORDER BY id DESC LIMIT 1", resource);
  const vol = await one<{ v: number }>(
    db,
    "SELECT COALESCE(SUM(quantity),0) AS v FROM market_fills WHERE resource = ? AND created_at >= ?",
    resource,
    iso(Date.now() - 86400_000),
  );
  return { buys, sells, lastPrice: last?.price ?? null, volume24h: vol?.v ?? 0 };
}

export async function cancelOrder(db: D1Database, countryId: number, orderId: number): Promise<void> {
  const peek = await one<OrderRow>(
    db,
    "SELECT * FROM market_orders WHERE id = ? AND country_id = ? AND status IN ('open','partial')",
    orderId,
    countryId,
  );
  if (!peek) throw new HTTPException(404, { message: "order_not_found" });

  await withLock(db, peek.resource as ResourceKey, async () => {
    const order = await one<OrderRow>(
      db,
      "SELECT * FROM market_orders WHERE id = ? AND country_id = ? AND status IN ('open','partial')",
      orderId,
      countryId,
    );
    if (!order) throw new HTTPException(404, { message: "order_not_found" });
    const remaining = order.quantity - order.filled;
    const updated = await run(
      db,
      "UPDATE market_orders SET status = 'cancelled' WHERE id = ? AND status IN ('open','partial')",
      orderId,
    );
    if (!updated.meta.changes) throw new HTTPException(409, { message: "order_changed" });
    if (order.side === "buy") {
      const refund = Math.round((order.price * remaining) / 1000);
      await run(db, "UPDATE country_state SET treasury = treasury + ? WHERE country_id = ?", refund, countryId);
      await run(db,
        "INSERT INTO financial_ledger (country_id, account, direction, amount, reason, created_at) VALUES (?, 'market', 'credit', ?, 'market.refund', ?)",
        countryId, refund, iso(Date.now()));
    } else {
      await run(
        db,
        `INSERT INTO country_resources (country_id, resource, amount) VALUES (?, ?, ?)
         ON CONFLICT(country_id, resource) DO UPDATE SET amount = amount + excluded.amount`,
        countryId,
        order.resource,
        remaining,
      );
    }
  });
}

export interface PlaceResult {
  orderId: number;
  filled: number;
  status: string;
  fills: { price: number; quantity: number }[];
}

export async function placeOrder(
  db: D1Database,
  countryId: number,
  resource: ResourceKey,
  side: "buy" | "sell",
  price: number,
  quantity: number,
  idemKey: string,
  feeBp = DEFAULT_FEE_BP,
): Promise<PlaceResult> {
  return withLock(db, resource, async () => {
    const now = iso(Date.now());
    const cost = Math.round((price * quantity) / 1000);

    // Escrow first (single atomic statement), refunded on later failure.
    if (side === "buy") {
      const r = await run(
        db,
        "UPDATE country_state SET treasury = treasury - ? WHERE country_id = ? AND treasury >= ?",
        cost,
        countryId,
        cost,
      );
      if (!r.meta.changes) throw new HTTPException(400, { message: "insufficient_funds" });
      await run(db,
        "INSERT INTO financial_ledger (country_id, account, direction, amount, reason, created_at) VALUES (?, 'market', 'debit', ?, 'market.escrow', ?)",
        countryId, cost, iso(Date.now()));
    } else {
      const r = await run(
        db,
        "UPDATE country_resources SET amount = amount - ? WHERE country_id = ? AND resource = ? AND amount >= ?",
        quantity,
        countryId,
        resource,
        quantity,
      );
      if (!r.meta.changes) throw new HTTPException(400, { message: "insufficient_resource" });
    }

    let orderId = 0;
    try {
      const inserted = await one<{ id: number }>(
        db,
        `INSERT INTO market_orders (country_id, resource, side, price, quantity, filled, status, created_at, idempotency_key)
         VALUES (?, ?, ?, ?, ?, 0, 'open', ?, ?) RETURNING id`,
        countryId,
        resource,
        side,
        price,
        quantity,
        now,
        idemKey,
      );
      orderId = inserted!.id;

      const opposite = await all<OrderRow>(
        db,
        `SELECT * FROM market_orders
          WHERE resource = ? AND side = ? AND status IN ('open','partial')
            AND price ${side === "buy" ? "<=" : ">="} ?
            AND country_id != ?
          ORDER BY price ${side === "buy" ? "ASC" : "DESC"}, created_at ASC
          LIMIT ?`,
        resource,
        side === "buy" ? "sell" : "buy",
        price,
        countryId,
        MAX_MATCHES,
      );

      let newFilled = 0;
      const fills: { price: number; quantity: number }[] = [];
      const stmts: D1PreparedStatement[] = [];

      for (const counter of opposite) {
        const leftNew = quantity - newFilled;
        if (leftNew <= 0) break;
        const leftCounter = counter.quantity - counter.filled;
        if (leftCounter <= 0) continue;
        const q = Math.min(leftNew, leftCounter);
        const makerPrice = counter.price;
        const fillCost = Math.round((makerPrice * q) / 1000);
        const fee = Math.round((fillCost * feeBp) / 10000);

        const buyOrderId = side === "buy" ? orderId : counter.id;
        const sellOrderId = side === "buy" ? counter.id : orderId;
        const buyerCountry = side === "buy" ? countryId : counter.country_id;
        const sellerCountry = side === "buy" ? counter.country_id : countryId;

        // seller proceeds minus fee
        stmts.push(
          db
            .prepare("UPDATE country_state SET treasury = treasury + ? WHERE country_id = ?")
            .bind(fillCost - fee, sellerCountry),
        );
        stmts.push(
          db
            .prepare("INSERT INTO financial_ledger (country_id, account, direction, amount, reason, created_at) VALUES (?, 'market', 'credit', ?, 'market.sell', ?)")
            .bind(sellerCountry, fillCost - fee, now),
        );
        // buyer receives goods
        stmts.push(
          db
            .prepare(
              `INSERT INTO country_resources (country_id, resource, amount) VALUES (?, ?, ?)
               ON CONFLICT(country_id, resource) DO UPDATE SET amount = amount + excluded.amount`,
            )
            .bind(buyerCountry, resource, q),
        );
        // over-escrow refund when a buy executes below its limit price
        if (side === "buy") {
          const refund = Math.round(((price - makerPrice) * q) / 1000);
          if (refund > 0) {
            stmts.push(
              db.prepare("UPDATE country_state SET treasury = treasury + ? WHERE country_id = ?").bind(refund, countryId),
            );
            stmts.push(
              db.prepare("INSERT INTO financial_ledger (country_id, account, direction, amount, reason, created_at) VALUES (?, 'market', 'credit', ?, 'market.refund', ?)")
                .bind(countryId, refund, now),
            );
          }
        }
        stmts.push(
          db.prepare("UPDATE market_orders SET filled = filled + ?, status = CASE WHEN filled + ? >= quantity THEN 'filled' ELSE 'partial' END WHERE id = ? AND filled = ?")
            .bind(q, q, counter.id, counter.filled),
        );
        stmts.push(
          db
            .prepare("INSERT INTO market_fills (resource, buy_order_id, sell_order_id, price, quantity, fee, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
            .bind(resource, buyOrderId, sellOrderId, makerPrice, q, fee, now),
        );
        stmts.push(
          db
            .prepare(
              `INSERT INTO game_events (category, severity, actor_country_id, target_country_id, template_key, payload_json, created_at)
               VALUES ('market', 0, ?, ?, 'market.fill', ?, ?)`,
            )
            .bind(buyerCountry, sellerCountry, JSON.stringify({ resource, quantity: q, price: makerPrice }), now),
        );

        newFilled += q;
        fills.push({ price: makerPrice, quantity: q });
      }

      const newStatus = newFilled >= quantity ? "filled" : newFilled > 0 ? "partial" : "open";
      stmts.push(
        db.prepare("UPDATE market_orders SET filled = ?, status = ? WHERE id = ?").bind(newFilled, newStatus, orderId),
      );

      await db.batch(stmts);
      return { orderId, filled: newFilled, status: newStatus, fills };
    } catch (err) {
      // roll back escrow on failure
      if (side === "buy") {
        await run(db, "UPDATE country_state SET treasury = treasury + ? WHERE country_id = ?", cost, countryId).catch(() => undefined);
        await run(db,
          "INSERT INTO financial_ledger (country_id, account, direction, amount, reason, created_at) VALUES (?, 'market', 'credit', ?, 'market.refund', ?)",
          countryId, cost, iso(Date.now())).catch(() => undefined);
      } else {
        await run(
          db,
          `INSERT INTO country_resources (country_id, resource, amount) VALUES (?, ?, ?)
           ON CONFLICT(country_id, resource) DO UPDATE SET amount = amount + excluded.amount`,
          countryId,
          resource,
          quantity,
        ).catch(() => undefined);
      }
      if (orderId) await run(db, "DELETE FROM market_orders WHERE id = ? AND status = 'open'", orderId).catch(() => undefined);
      throw err;
    }
  });
}
