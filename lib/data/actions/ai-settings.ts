"use server";

import { randomUUID } from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { activityLog, organizations } from "@/lib/db/schema";
import { requirePeopleManager } from "@/lib/data/dal/session";
import { revalidateTenantPath } from "@/lib/data/revalidate";
import type { ActionResult } from "@/lib/data/actions/tickets";

/** Switches AI on or off for the whole workspace. Owner or admin only. */
export async function setAiEnabled(enabled: boolean): Promise<ActionResult> {
  let actor;
  try {
    actor = await requirePeopleManager();
  } catch {
    return { ok: false, error: "Only owners and admins can change the workspace's AI setting." };
  }
  // Server actions take whatever is posted: accept a real boolean only.
  if (typeof enabled !== "boolean") return { ok: false, error: "Choose on or off." };

  await db.transaction(async (tx) => {
    // Only a real change is written and logged (two admins, or a double click).
    const changed = await tx
      .update(organizations)
      .set({ aiEnabled: enabled, updatedAt: new Date() })
      .where(and(eq(organizations.id, actor.organizationId), ne(organizations.aiEnabled, enabled)))
      .returning({ id: organizations.id });
    if (changed.length === 0) return;

    await tx.insert(activityLog).values({
      id: randomUUID(),
      organizationId: actor.organizationId,
      actorId: actor.id,
      actorName: actor.name,
      kind: "admin",
      action: enabled ? "switched on" : "switched off",
      target: "AI",
      href: "/admin/ai",
      createdAt: new Date(),
    });
  });

  await revalidateTenantPath("/admin/ai");
  await revalidateTenantPath("/admin");
  return { ok: true, data: undefined };
}
