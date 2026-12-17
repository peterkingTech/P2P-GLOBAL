import { Router } from "express";
import { hasGranted, titlesByMember } from "../lib/communityLeadership";
import crypto from "node:crypto";
import { supabaseServiceRole as db, verifyCaller } from "../lib/supabase";

const router = Router();

// Invitation wording: "The Johnsons" -> "The Johnsons Family Circle". A name
// that already says "Family Circle" is used as-is (no "Family Circle Family
// Circle"), and a missing/blank name reads "a Family Circle". Display only —
// the stored name is never changed.
export function familyCircleDisplayName(name: string | null | undefined): string {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return "a Family Circle";
  return /family\s+circle/i.test(trimmed) ? trimmed : `${trimmed} Family Circle`;
}

function ok(res: import("express").Response, data: unknown) { return res.json(data); }
function err(res: import("express").Response, message: string, status = 400) {
  return res.status(status).json({ error: message });
}

const MANAGED_ROLES = ["co_shepherd", "adult", "teen", "child"] as const;

function mapFamily(row: Record<string, unknown>) {
  return {
    id: row.id, name: row.name, shepherdId: row.shepherd_id, createdAt: row.created_at,
    // Custom Study Plans — study_source/active_study_plan_id (migration 137)
    // default to 'p2p_curriculum'/null for every existing family; only
    // PUT /family/:familyId/study-source (routes/familyStudyPlans.ts) ever
    // changes them.
    studySource: row.study_source ?? "p2p_curriculum",
    activeStudyPlanId: row.active_study_plan_id ?? null,
  };
}

function mapMember(row: Record<string, unknown>, profile?: { full_name: string; photo_url: string | null; username: string | null }) {
  return {
    id: row.id, familyId: row.family_id, userId: row.user_id, role: row.role, status: row.status,
    joinedAt: row.joined_at, name: profile?.full_name ?? "Family member", avatarUrl: profile?.photo_url ?? null,
    username: profile?.username ?? null,
  };
}

// A user may belong to many families at once (migration 126) — this
// returns ALL of the caller's active memberships, never just one.
async function getActiveMemberships(userId: string) {
  const { data } = await db.from("p2p_family_members").select("*").eq("user_id", userId).eq("status", "active");
  return (data ?? []) as Record<string, unknown>[];
}

// The family-scoped membership check every family-specific route should
// use: "is this user an active member of THIS SPECIFIC family" — never
// "what is the user's one family," which stopped being a meaningful
// question once multi-family membership shipped.
async function getMembership(userId: string, familyId: string) {
  const { data } = await db
    .from("p2p_family_members").select("*").eq("user_id", userId).eq("family_id", familyId).eq("status", "active").maybeSingle();
  return data as Record<string, unknown> | null;
}

/** True while the Family Circle exists (not deleted by its Shepherd — migration 270). */
async function familyIsActive(familyId: string): Promise<boolean> {
  const { data } = await db.from("p2p_families").select("id").eq("id", familyId).is("deleted_at", null).maybeSingle();
  return !!data;
}
const FAMILY_GONE = "This Family Circle no longer exists.";

async function isShepherdOrCoShepherd(familyId: string, userId: string): Promise<boolean> {
  const { data: family } = await db.from("p2p_families").select("shepherd_id").eq("id", familyId).is("deleted_at", null).maybeSingle();
  if (family?.shepherd_id === userId) return true;
  const { data: member } = await db
    .from("p2p_family_members").select("role").eq("family_id", familyId).eq("user_id", userId).eq("status", "active").maybeSingle();
  return member?.role === "co_shepherd";
}

/** May invite, manage invite links and answer join requests: the Shepherd / a Co-Shepherd (unchanged), or a member
 *  explicitly given "Invite members" with a leadership title (brief 2026-12-09). Never lets them make a Co-Shepherd. */
async function canInviteToFamily(familyId: string, userId: string): Promise<boolean> {
  return (await isShepherdOrCoShepherd(familyId, userId)) || hasGranted("family", familyId, userId, "members.invite");
}

// GET /family/mine — every family the caller actively belongs to (a
// summary per family, not each family's full roster — see GET /:familyId
// for that), plus any invitations awaiting the caller's own response.
// "My Family" now represents the user's family relationships, plural.
router.get("/mine", async (req, res) => {
  const userId = await verifyCaller(req);
  if (!userId) return err(res, "Unauthorized", 401);

  const memberships = await getActiveMemberships(userId);
  const { data: myInvitations } = await db
    .from("p2p_family_invitations").select("*").eq("invited_user_id", userId).eq("status", "pending");

  if (memberships.length === 0) {
    return ok(res, { families: [], pendingInvitations: myInvitations ?? [] });
  }

  const familyIds = memberships.map((m) => m.family_id as string);
  const { data: families } = await db.from("p2p_families").select("*").in("id", familyIds).is("deleted_at", null);
  const familyById = new Map((families ?? []).map((f) => [f.id as string, f]));

  // One cheap count query per family for the summary card — this list is
  // never large enough (a person's own families) to warrant batching this
  // into a single grouped query.
  const summaries = await Promise.all(
    memberships.map(async (m) => {
      const familyId = m.family_id as string;
      const family = familyById.get(familyId);
      if (!family) return null;
      const { count } = await db
        .from("p2p_family_members").select("id", { count: "exact", head: true }).eq("family_id", familyId).eq("status", "active");
      return {
        family: mapFamily(family as Record<string, unknown>),
        myRole: m.role,
        memberCount: count ?? 0,
      };
    })
  );

  return ok(res, {
    families: summaries.filter((s): s is NonNullable<typeof s> => s !== null),
    pendingInvitations: myInvitations ?? [],
  });
});

// GET /family/:familyId — one specific family's full detail: roster,
// caller's role in THIS family, and (if the caller can manage it) the
// roster invitations awaiting response. This is the family-scoped read
// every per-family screen (Members, Prayer, Family Media) should use
// instead of assuming "my one family" — a caller who belongs to several
// families asks for each one explicitly, by id.
router.get("/:familyId", async (req, res) => {
  const userId = await verifyCaller(req);
  if (!userId) return err(res, "Unauthorized", 401);
  const { familyId } = req.params;

  const membership = await getMembership(userId, familyId);
  if (!membership) return err(res, "You're not a member of this Family Gathering", 403);

  const { data: family } = await db.from("p2p_families").select("*").eq("id", familyId).is("deleted_at", null).maybeSingle();
  if (!family) return err(res, "Family not found", 404);

  const { data: members } = await db
    .from("p2p_family_members").select("*").eq("family_id", familyId).eq("status", "active").order("joined_at", { ascending: true });
  const userIds = (members ?? []).map((m) => m.user_id as string);
  const { data: profiles } = userIds.length
    ? await db.from("p2p_profiles").select("id,full_name,photo_url,username").in("id", userIds)
    : { data: [] as { id: string; full_name: string; photo_url: string | null; username: string | null }[] };
  const profileById = new Map((profiles ?? []).map((p) => [p.id as string, p]));

  const canManage = await isShepherdOrCoShepherd(familyId, userId);
  const titles = await titlesByMember("family", familyId);
  const { data: pendingRosterInvitations } = canManage
    ? await db.from("p2p_family_invitations").select("*").eq("family_id", familyId).eq("status", "pending")
    : { data: [] as Record<string, unknown>[] };

  // At most one non-ended session per family (idx_p2p_family_worship_sessions_one_live_per_family),
  // so this is a cheap, indexed lookup — lets the client say "Join Family Gathering" instead of
  // "Start Gathering" when one is already in progress, without a second screen-load round trip.
  const { data: activeSession } = await db
    .from("p2p_family_worship_sessions").select("id").eq("family_id", familyId).neq("status", "ended").maybeSingle();

  // The family's permanent group conversation (migration 197). Returned only
  // when the caller is actually in it; null before 197 is applied (the
  // family_id column doesn't exist yet → error → null).
  const { data: conv } = await db.from("p2p_conversations").select("id").eq("family_id", familyId).maybeSingle();
  const { data: inConv } = conv?.id
    ? await db.from("p2p_conversation_members").select("conversation_id").eq("conversation_id", conv.id as string).eq("user_id", userId).maybeSingle()
    : { data: null };

  return ok(res, {
    family: mapFamily(family as Record<string, unknown>),
    // Leadership titles (display only) beside each member — one entry per person.
    members: (members ?? []).map((m) => ({ ...mapMember(m as Record<string, unknown>, profileById.get(m.user_id as string)), titles: titles.get(m.user_id as string) ?? [] })),
    myRole: membership.role,
    canManage,
    pendingInvitations: pendingRosterInvitations ?? [],
    activeSessionId: activeSession?.id ?? null,
    conversationId: inConv ? (conv!.id as string) : null,
  });
});

// POST /family — create a new family. The creator becomes shepherd + first member.
router.post("/", async (req, res) => {
  const userId = await verifyCaller(req);
  if (!userId) return err(res, "Unauthorized", 401);

  const { name, evaluationMode } = req.body as { name?: string; evaluationMode?: string };
  if (!name?.trim()) return err(res, "name is required");

  // A user may belong to (and lead) multiple families — no longer blocked
  // by any existing membership elsewhere (migration 126).
  const { data: family, error } = await db.from("p2p_families").insert({ name: name.trim(), shepherd_id: userId }).select().single();
  if (error || !family) return err(res, error?.message ?? "Failed to create family", 500);

  const { error: memberError } = await db
    .from("p2p_family_members").insert({ family_id: family.id, user_id: userId, role: "shepherd", status: "active" });
  if (memberError) return err(res, memberError.message, 500);

  // Who evaluates participants (owner 2026-12-08: chosen when the family is created — leader-led or peer-to-peer;
  // groups only, never individual learning). Before migration 262 the column doesn't exist: the family simply
  // stays leader-led (today's behaviour) and the choice can be made later on its Learning screen.
  if (evaluationMode === "peer" || evaluationMode === "leader") {
    const { error: modeError } = await db.from("p2p_families").update({ evaluation_mode: evaluationMode }).eq("id", family.id as string);
    if (!modeError) (family as Record<string, unknown>).evaluation_mode = evaluationMode;
  }

  return ok(res, mapFamily(family as Record<string, unknown>));
});

// POST /family/:familyId/invite — { username, role } — shepherd/co_shepherd only.
router.post("/:familyId/invite", async (req, res) => {
  const userId = await verifyCaller(req);
  if (!userId) return err(res, "Unauthorized", 401);
  const { familyId } = req.params;
  const { username, role } = req.body as { username?: string; role?: string };
  if (!username?.trim()) return err(res, "username is required");
  const invitedRole = MANAGED_ROLES.includes(role as (typeof MANAGED_ROLES)[number]) ? role! : "adult";

  if (!(await canInviteToFamily(familyId, userId))) {
    return err(res, "Only the Family Shepherd or a Co-Shepherd can send invitations", 403);
  }
  // Only the Shepherd or a Co-Shepherd may invite someone AS a Co-Shepherd (a title never makes owners).
  if (invitedRole === "co_shepherd" && !(await isShepherdOrCoShepherd(familyId, userId))) {
    return err(res, "Only the Family Shepherd or a Co-Shepherd can invite a Co-Shepherd", 403);
  }

  const { data: targetProfile } = await db
    .from("p2p_profiles").select("id,full_name").ilike("username", username.trim().replace(/^@/, "")).maybeSingle();
  if (!targetProfile) return err(res, `No account found for @${username}`, 404);

  // Only block a duplicate invite into THIS SAME family — belonging to any
  // other family is no longer a reason to reject (migration 126). The
  // upsert below on (family_id, invited_user_id) would silently resend a
  // pending invite anyway, but an already-active membership in this exact
  // family deserves a clear message rather than a resent invite.
  const existingMembership = await getMembership(targetProfile.id as string, familyId);
  if (existingMembership) return err(res, `${targetProfile.full_name} is already a member of this family`, 409);

  const { data: family } = await db.from("p2p_families").select("name").eq("id", familyId).is("deleted_at", null).maybeSingle();
  const { data: invitation, error } = await db
    .from("p2p_family_invitations")
    .upsert(
      { family_id: familyId, invited_by: userId, invited_user_id: targetProfile.id, role: invitedRole, status: "pending", responded_at: null },
      { onConflict: "family_id,invited_user_id" }
    )
    .select().single();
  if (error) return err(res, error.message, 500);

  await db.from("p2p_notifications").insert({
    user_id: targetProfile.id,
    title: "Family Circle invitation",
    message: `You've been invited to join ${familyCircleDisplayName(family?.name as string | null | undefined)} on P2P Global.`,
    notification_type: "family_invitation",
    data: { familyId, invitationId: invitation.id },
  });

  return ok(res, { id: invitation.id, status: invitation.status });
});

// POST /family/invitations/:invitationId/respond — { action: 'accept'|'decline' }
router.post("/invitations/:invitationId/respond", async (req, res) => {
  const userId = await verifyCaller(req);
  if (!userId) return err(res, "Unauthorized", 401);
  const { invitationId } = req.params;
  const { action } = req.body as { action?: "accept" | "decline" };
  if (action !== "accept" && action !== "decline") return err(res, "action must be 'accept' or 'decline'");

  const { data: invitation } = await db.from("p2p_family_invitations").select("*").eq("id", invitationId).maybeSingle();
  if (!invitation) return err(res, "Invitation not found", 404);
  if (invitation.invited_user_id !== userId) return err(res, "This invitation isn't yours to respond to", 403);
  if (invitation.status !== "pending") return err(res, "This invitation has already been responded to", 409);

  if (action === "accept") {
    // Accepting adds this family alongside any others the user already
    // belongs to — no longer blocked by, and never replaces, an existing
    // membership elsewhere (migration 126). unique(family_id, user_id) is
    // still the hard backstop against a double-accept race into this SAME
    // family (e.g. two concurrent taps) — surfaced as a normal conflict.
    if (!(await familyIsActive(invitation.family_id as string))) {
      await db.from("p2p_family_invitations").update({ status: "cancelled", responded_at: new Date().toISOString() }).eq("id", invitationId);
      return err(res, FAMILY_GONE, 410);
    }
    const { error: memberError } = await db.from("p2p_family_members").upsert(
      { family_id: invitation.family_id, user_id: userId, role: invitation.role, status: "active", joined_at: new Date().toISOString() },
      { onConflict: "family_id,user_id" }
    );
    if (memberError) return err(res, "Couldn't join this family", 409);
  }

  await db.from("p2p_family_invitations")
    .update({ status: action === "accept" ? "accepted" : "declined", responded_at: new Date().toISOString() })
    .eq("id", invitationId);

  return ok(res, { status: action === "accept" ? "accepted" : "declined" });
});

// ── Invite links (QR codes) and join requests — migration 192 ─────────────
// A link never adds anyone: redeeming it files a join request that a
// Shepherd or Co-Shepherd approves. Tokens are only ever returned once, to
// the manager who created the link; the table stores a SHA-256 hash. Every
// invalid case (unknown, expired, revoked, used up, malformed) answers with
// the same 404 so a token can't be used to probe which families exist.
const INVITE_LINK_DAYS = 7;
const INVITE_LINK_MAX_USES = 25;
const MAX_ACTIVE_LINKS = 5;
const LINK_ROLES = ["adult", "teen", "child"] as const;
const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;
const LINK_INVALID = "This invite link isn't valid any more. Ask the Family Shepherd for a new one.";
const hashToken = (t: string) => crypto.createHash("sha256").update(t).digest("hex");
const isLinkRole = (r: unknown): r is (typeof LINK_ROLES)[number] => LINK_ROLES.includes(r as (typeof LINK_ROLES)[number]);
const linkIsLive = (l: Record<string, unknown>) =>
  !l.revoked_at && new Date(l.expires_at as string).getTime() > Date.now() && (l.use_count as number) < (l.max_uses as number);

async function usableLink(token: string) {
  if (!TOKEN_RE.test(token)) return null;
  const { data } = await db.from("p2p_family_invite_links").select("*").eq("token_hash", hashToken(token)).maybeSingle();
  const link = data as Record<string, unknown> | null;
  return link && linkIsLive(link) ? link : null;
}

function mapLink(row: Record<string, unknown>) {
  return { id: row.id, role: row.role, expiresAt: row.expires_at, useCount: row.use_count, maxUses: row.max_uses, createdAt: row.created_at };
}

async function familyManagerIds(familyId: string): Promise<string[]> {
  const { data: family } = await db.from("p2p_families").select("shepherd_id").eq("id", familyId).is("deleted_at", null).maybeSingle();
  const { data: cos } = await db.from("p2p_family_members").select("user_id").eq("family_id", familyId).eq("role", "co_shepherd").eq("status", "active");
  const ids = [family?.shepherd_id as string | undefined, ...((cos ?? []) as { user_id: string }[]).map((c) => c.user_id)];
  return Array.from(new Set(ids.filter((x): x is string => !!x)));
}

// POST /family/:familyId/invite-links — { role? } → the raw token, once.
router.post("/:familyId/invite-links", async (req, res) => {
  const userId = await verifyCaller(req);
  if (!userId) return err(res, "Unauthorized", 401);
  const { familyId } = req.params;
  if (!(await canInviteToFamily(familyId, userId))) return err(res, "Only the Family Shepherd or a Co-Shepherd can create invite links", 403);
  const role = isLinkRole(req.body?.role) ? req.body.role : "adult";

  const { data: existing } = await db.from("p2p_family_invite_links").select("id,expires_at,revoked_at,use_count,max_uses").eq("family_id", familyId);
  if (((existing ?? []) as Record<string, unknown>[]).filter(linkIsLive).length >= MAX_ACTIVE_LINKS) {
    return err(res, `This family already has ${MAX_ACTIVE_LINKS} active invite links. Revoke one first.`, 409);
  }

  const token = crypto.randomBytes(24).toString("base64url");
  const expiresAt = new Date(Date.now() + INVITE_LINK_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { data: link, error } = await db.from("p2p_family_invite_links")
    .insert({ family_id: familyId, created_by: userId, token_hash: hashToken(token), role, expires_at: expiresAt, max_uses: INVITE_LINK_MAX_USES })
    .select().single();
  if (error || !link) return err(res, "Couldn't create an invite link", 500);
  return ok(res, { ...mapLink(link as Record<string, unknown>), token });
});

// GET /family/:familyId/invite-links — managers: active links (never tokens).
router.get("/:familyId/invite-links", async (req, res) => {
  const userId = await verifyCaller(req);
  if (!userId) return err(res, "Unauthorized", 401);
  const { familyId } = req.params;
  if (!(await canInviteToFamily(familyId, userId))) return err(res, "Only the Family Shepherd or a Co-Shepherd can view invite links", 403);
  const { data } = await db.from("p2p_family_invite_links")
    .select("id,role,expires_at,revoked_at,use_count,max_uses,created_at").eq("family_id", familyId).order("created_at", { ascending: false });
  return ok(res, ((data ?? []) as Record<string, unknown>[]).filter(linkIsLive).map(mapLink));
});

// POST /family/:familyId/invite-links/:linkId/revoke — managers.
router.post("/:familyId/invite-links/:linkId/revoke", async (req, res) => {
  const userId = await verifyCaller(req);
  if (!userId) return err(res, "Unauthorized", 401);
  const { familyId, linkId } = req.params;
  if (!(await canInviteToFamily(familyId, userId))) return err(res, "Only the Family Shepherd or a Co-Shepherd can revoke invite links", 403);
  const { data } = await db.from("p2p_family_invite_links")
    .update({ revoked_at: new Date().toISOString() }).eq("id", linkId).eq("family_id", familyId).select("id").maybeSingle();
  if (!data) return err(res, "Invite link not found", 404);
  return ok(res, { revoked: true });
});

// GET /family/invite-links/:token/preview — any signed-in holder of the link.
router.get("/invite-links/:token/preview", async (req, res) => {
  const userId = await verifyCaller(req);
  if (!userId) return err(res, "Unauthorized", 401);
  const link = await usableLink(req.params.token);
  if (!link) return err(res, LINK_INVALID, 404);
  const familyId = link.family_id as string;
  const { data: family } = await db.from("p2p_families").select("name").eq("id", familyId).is("deleted_at", null).maybeSingle();
  if (!family) return err(res, LINK_INVALID, 404);
  const { data: inviter } = await db.from("p2p_profiles").select("full_name").eq("id", link.created_by as string).maybeSingle();
  const member = await getMembership(userId, familyId);
  const { data: request } = await db.from("p2p_family_join_requests").select("status").eq("family_id", familyId).eq("user_id", userId).maybeSingle();
  return ok(res, {
    familyName: familyCircleDisplayName(family?.name as string | null | undefined),
    invitedBy: (inviter?.full_name as string | undefined) ?? null,
    role: link.role,
    status: member ? "member" : request?.status === "pending" ? "pending" : "none",
  });
});

// POST /family/invite-links/:token/request — ask to join (never joins directly).
router.post("/invite-links/:token/request", async (req, res) => {
  const userId = await verifyCaller(req);
  if (!userId) return err(res, "Unauthorized", 401);
  const link = await usableLink(req.params.token);
  if (!link) return err(res, LINK_INVALID, 404);
  const familyId = link.family_id as string;
  if (!(await familyIsActive(familyId))) return err(res, LINK_INVALID, 404);
  if (await getMembership(userId, familyId)) return ok(res, { status: "member" });

  const { data: existing } = await db.from("p2p_family_join_requests").select("status").eq("family_id", familyId).eq("user_id", userId).maybeSingle();
  if (existing?.status === "pending") return ok(res, { status: "pending" });

  const { error } = await db.from("p2p_family_join_requests").upsert(
    { family_id: familyId, user_id: userId, link_id: link.id, role: link.role, status: "pending", requested_at: new Date().toISOString(), responded_at: null, responded_by: null },
    { onConflict: "family_id,user_id" },
  );
  if (error) return err(res, "Couldn't send your request", 500);
  await db.from("p2p_family_invite_links").update({ use_count: (link.use_count as number) + 1 }).eq("id", link.id as string);

  const { data: requester } = await db.from("p2p_profiles").select("full_name").eq("id", userId).maybeSingle();
  const { data: family } = await db.from("p2p_families").select("name").eq("id", familyId).is("deleted_at", null).maybeSingle();
  const managers = await familyManagerIds(familyId);
  for (const managerId of managers) {
    await db.from("p2p_notifications").insert({
      user_id: managerId,
      title: "Family Circle join request",
      message: `${(requester?.full_name as string | undefined) ?? "Someone"} asked to join ${familyCircleDisplayName(family?.name as string | null | undefined)}.`,
      notification_type: "family_join_request",
      data: { familyId, requesterId: userId },
    });
  }
  return ok(res, { status: "pending" });
});

// GET /family/:familyId/join-requests — managers: pending requests.
router.get("/:familyId/join-requests", async (req, res) => {
  const userId = await verifyCaller(req);
  if (!userId) return err(res, "Unauthorized", 401);
  const { familyId } = req.params;
  if (!(await canInviteToFamily(familyId, userId))) return err(res, "Only the Family Shepherd or a Co-Shepherd can view join requests", 403);
  const { data } = await db.from("p2p_family_join_requests")
    .select("id,user_id,role,requested_at").eq("family_id", familyId).eq("status", "pending").order("requested_at", { ascending: true });
  const rows = (data ?? []) as Record<string, unknown>[];
  const ids = rows.map((r) => r.user_id as string);
  const { data: profiles } = ids.length
    ? await db.from("p2p_profiles").select("id,full_name,photo_url,username").in("id", ids)
    : { data: [] as Record<string, unknown>[] };
  const byId = new Map(((profiles ?? []) as Record<string, unknown>[]).map((p) => [p.id as string, p]));
  return ok(res, rows.map((r) => {
    const p = byId.get(r.user_id as string);
    return {
      id: r.id, userId: r.user_id, role: r.role, requestedAt: r.requested_at,
      name: (p?.full_name as string | undefined) ?? "Someone",
      avatarUrl: (p?.photo_url as string | null | undefined) ?? null,
      username: (p?.username as string | null | undefined) ?? null,
    };
  }));
});

// POST /family/:familyId/join-requests/:requestId/respond — { action, role? } managers.
router.post("/:familyId/join-requests/:requestId/respond", async (req, res) => {
  const userId = await verifyCaller(req);
  if (!userId) return err(res, "Unauthorized", 401);
  const { familyId, requestId } = req.params;
  const { action, role } = (req.body ?? {}) as { action?: string; role?: string };
  if (action !== "approve" && action !== "decline") return err(res, "action must be 'approve' or 'decline'");
  if (!(await canInviteToFamily(familyId, userId))) return err(res, "Only the Family Shepherd or a Co-Shepherd can respond to join requests", 403);

  const { data: request } = await db.from("p2p_family_join_requests").select("*").eq("id", requestId).eq("family_id", familyId).maybeSingle();
  if (!request) return err(res, "Join request not found", 404);
  if (request.status !== "pending") return err(res, "This request has already been answered", 409);
  const finalRole = isLinkRole(role) ? role : (request.role as string);

  if (action === "approve") {
    const { error: memberError } = await db.from("p2p_family_members").upsert(
      { family_id: familyId, user_id: request.user_id, role: finalRole, status: "active", joined_at: new Date().toISOString() },
      { onConflict: "family_id,user_id" },
    );
    if (memberError) return err(res, "Couldn't add them to this family", 409);
  }
  await db.from("p2p_family_join_requests")
    .update({ status: action === "approve" ? "approved" : "declined", role: finalRole, responded_at: new Date().toISOString(), responded_by: userId })
    .eq("id", requestId);
  if (action === "approve") {
    const { data: family } = await db.from("p2p_families").select("name").eq("id", familyId).is("deleted_at", null).maybeSingle();
    await db.from("p2p_notifications").insert({
      user_id: request.user_id,
      title: "You've joined a Family Circle",
      message: `Your request to join ${familyCircleDisplayName(family?.name as string | null | undefined)} was approved.`,
      notification_type: "family_join_approved",
      data: { familyId },
    });
  }
  return ok(res, { status: action === "approve" ? "approved" : "declined" });
});

// PUT /family/:familyId/members/:userId/role — shepherd-only.
router.put("/:familyId/members/:userId/role", async (req, res) => {
  const callerId = await verifyCaller(req);
  if (!callerId) return err(res, "Unauthorized", 401);
  const { familyId, userId } = req.params;
  const { role } = req.body as { role?: string };
  if (!role || !MANAGED_ROLES.includes(role as (typeof MANAGED_ROLES)[number])) {
    return err(res, `role must be one of: ${MANAGED_ROLES.join(", ")}`);
  }

  const { data: family } = await db.from("p2p_families").select("shepherd_id").eq("id", familyId).is("deleted_at", null).maybeSingle();
  if (!family) return err(res, "Family not found", 404);
  if (family.shepherd_id !== callerId) return err(res, "Only the Family Shepherd can change member roles", 403);
  if (userId === family.shepherd_id) return err(res, "The Family Shepherd's own role can't be changed here", 400);

  const { error } = await db.from("p2p_family_members").update({ role }).eq("family_id", familyId).eq("user_id", userId).eq("status", "active");
  if (error) return err(res, error.message, 500);
  return ok(res, { ok: true, role });
});

// PUT /family/:familyId/transfer-shepherd — { newShepherdId }. The Family Shepherd hands the Family Circle to another
// active adult or Co-Shepherd (2026-12-17, needed so a Shepherd can leave or delete their account without orphaning
// the family). The new Shepherd's membership becomes "shepherd"; the previous Shepherd stays as a Co-Shepherd.
router.put("/:familyId/transfer-shepherd", async (req, res) => {
  const callerId = await verifyCaller(req);
  if (!callerId) return err(res, "Unauthorized", 401);
  const { familyId } = req.params;
  const { newShepherdId } = (req.body ?? {}) as { newShepherdId?: string };
  if (!newShepherdId) return err(res, "newShepherdId is required");
  const { data: family } = await db.from("p2p_families").select("id,name,shepherd_id").eq("id", familyId).is("deleted_at", null).maybeSingle();
  if (!family) return err(res, "Family not found", 404);
  if (family.shepherd_id !== callerId) return err(res, "Only the Family Shepherd can hand over the Family Circle", 403);
  if (newShepherdId === callerId) return err(res, "You are already the Family Shepherd");
  const target = await getMembership(newShepherdId, familyId);
  if (!target) return err(res, "The new Shepherd must be an active member of this Family Circle");
  if (target.role !== "adult" && target.role !== "co_shepherd") return err(res, "Only an adult or a Co-Shepherd can become the Family Shepherd");

  const { error } = await db.from("p2p_families").update({ shepherd_id: newShepherdId }).eq("id", familyId).eq("shepherd_id", callerId).is("deleted_at", null);
  if (error) return err(res, error.message, 500);
  await db.from("p2p_family_members").update({ role: "shepherd" }).eq("family_id", familyId).eq("user_id", newShepherdId).eq("status", "active");
  await db.from("p2p_family_members").update({ role: "co_shepherd" }).eq("family_id", familyId).eq("user_id", callerId).eq("status", "active");
  const name = familyCircleDisplayName(family.name as string | null);
  await db.from("p2p_notifications").insert({
    user_id: newShepherdId, title: `You're now the Shepherd of ${name}`, message: "The previous Shepherd handed the Family Circle to you.",
    notification_type: "family_shepherd_transfer",
  });
  return ok(res, { ok: true, shepherdId: newShepherdId });
});

// DELETE /family/:familyId/members/:userId — a member leaves on their own,
// or the Shepherd/Co-Shepherd removes someone. The Shepherd can't remove
// themselves this way (that would orphan the family) — they hand over first
// with PUT /:familyId/transfer-shepherd.
// DELETE /family/:familyId — only the Family Shepherd (its creator) can delete the Family Circle (owner 2026-12-10;
// migration 270). Soft delete: marked deleted, every member (the Shepherd too) marked "removed" — the membership trigger
// takes them out of the family chat — pending invitations, invite links and join requests closed, and members told.
// Worship sessions, prayers, studies and messages stay stored, so an administrator can restore it.
router.delete("/:familyId", async (req, res) => {
  const callerId = await verifyCaller(req);
  if (!callerId) return err(res, "Unauthorized", 401);
  const { familyId } = req.params;
  const { data: family } = await db.from("p2p_families").select("id,name,shepherd_id").eq("id", familyId).is("deleted_at", null).maybeSingle();
  if (!family) return err(res, "Family not found", 404);
  if (family.shepherd_id !== callerId) return err(res, "Only the Family Shepherd can delete this Family Circle", 403);
  const now = new Date().toISOString();
  const { data: members } = await db.from("p2p_family_members").select("user_id").eq("family_id", familyId).eq("status", "active");
  const { error } = await db.from("p2p_families").update({ deleted_at: now, deleted_by: callerId }).eq("id", familyId).is("deleted_at", null);
  if (error) return err(res, error.message, 500);
  await db.from("p2p_family_members").update({ status: "removed" }).eq("family_id", familyId).eq("status", "active");
  await db.from("p2p_family_invitations").update({ status: "cancelled", responded_at: now }).eq("family_id", familyId).eq("status", "pending");
  await db.from("p2p_family_invite_links").update({ revoked_at: now }).eq("family_id", familyId).is("revoked_at", null);
  await db.from("p2p_family_join_requests").update({ status: "declined", responded_at: now, responded_by: callerId }).eq("family_id", familyId).eq("status", "pending");
  const others = ((members ?? []) as { user_id: string }[]).map((m) => m.user_id).filter((u) => u !== callerId);
  const name = familyCircleDisplayName(family.name as string | null);
  if (others.length) await db.from("p2p_notifications").insert(others.map((u) => ({
    user_id: u, title: `${name} was deleted`, message: "The Family Shepherd deleted this Family Circle.", notification_type: "family_deleted",
  })));
  return ok(res, { deleted: true });
});

router.delete("/:familyId/members/:userId", async (req, res) => {
  const callerId = await verifyCaller(req);
  if (!callerId) return err(res, "Unauthorized", 401);
  const { familyId, userId } = req.params;

  const { data: family } = await db.from("p2p_families").select("shepherd_id").eq("id", familyId).is("deleted_at", null).maybeSingle();
  if (!family) return err(res, "Family not found", 404);
  if (userId === family.shepherd_id) return err(res, "The Family Shepherd can't be removed", 400);

  const isSelf = callerId === userId;
  if (!isSelf && !(await isShepherdOrCoShepherd(familyId, callerId))) {
    return err(res, "Only the Family Shepherd or a Co-Shepherd can remove another member", 403);
  }

  const { error } = await db.from("p2p_family_members").update({ status: "left" }).eq("family_id", familyId).eq("user_id", userId).eq("status", "active");
  if (error) return err(res, error.message, 500);
  return ok(res, { ok: true });
});

// GET /family/:familyId/prayer-requests — shared ('family') requests plus
// the caller's own private ones. A private request from someone else never
// appears here — enforced by the query shape, not just RLS, so it can't
// accidentally leak even if a future caller forgets the visibility filter.
router.get("/:familyId/prayer-requests", async (req, res) => {
  const userId = await verifyCaller(req);
  if (!userId) return err(res, "Unauthorized", 401);
  const { familyId } = req.params;
  if (!(await getMembership(userId, familyId))) return err(res, "You're not a member of this Family Gathering", 403);

  const { data, error } = await db
    .from("p2p_family_prayer_requests").select("*").eq("family_id", familyId)
    .or(`visibility.eq.family,user_id.eq.${userId}`)
    .order("created_at", { ascending: false });
  if (error) return err(res, error.message, 500);
  return ok(res, data ?? []);
});

// POST /family/:familyId/prayer-requests — { content, visibility, scriptureReference? }
// scriptureReference is the same structured {translation, book, chapter,
// startVerse, endVerse} shape used by p2p_family_worship_sessions'
// current_scripture — never a second copy of translation text.
router.post("/:familyId/prayer-requests", async (req, res) => {
  const userId = await verifyCaller(req);
  if (!userId) return err(res, "Unauthorized", 401);
  const { familyId } = req.params;
  const { content, visibility, scriptureReference } = req.body as {
    content?: string; visibility?: "private" | "family";
    scriptureReference?: { translation?: string; book?: string; chapter?: number; startVerse?: number; endVerse?: number } | null;
  };
  if (!content?.trim()) return err(res, "content is required");
  if (scriptureReference && (!scriptureReference.book || !scriptureReference.chapter || !scriptureReference.translation)) {
    return err(res, "scriptureReference requires book, chapter, and translation");
  }

  if (!(await getMembership(userId, familyId))) return err(res, "You're not a member of this Family Gathering", 403);

  const { data, error } = await db.from("p2p_family_prayer_requests").insert({
    family_id: familyId, user_id: userId, content: content.trim(), visibility: visibility === "private" ? "private" : "family",
    scripture_reference: scriptureReference ?? null,
  }).select().single();
  if (error) return err(res, error.message, 500);
  return ok(res, data);
});

// PUT /family/:familyId/prayer-requests/:id/status — { status: 'prayed'|'answered' }.
// Any active family member can mark a shared request 'prayed'; only the
// request's own author can declare it 'answered' (avoids one member
// speaking for another's answered prayer).
router.put("/:familyId/prayer-requests/:id/status", async (req, res) => {
  const userId = await verifyCaller(req);
  if (!userId) return err(res, "Unauthorized", 401);
  const { familyId, id } = req.params;
  const { status } = req.body as { status?: "prayed" | "answered" };
  if (status !== "prayed" && status !== "answered") return err(res, "status must be 'prayed' or 'answered'");

  const { data: request } = await db.from("p2p_family_prayer_requests").select("*").eq("id", id).eq("family_id", familyId).maybeSingle();
  if (!request) return err(res, "Prayer request not found", 404);
  if (status === "answered" && request.user_id !== userId) return err(res, "Only the person who shared this request can mark it answered", 403);
  if (status === "prayed") {
    if (!(await getMembership(userId, familyId))) return err(res, "You're not a member of this Family Gathering", 403);
  }

  const { error } = await db.from("p2p_family_prayer_requests").update({ status, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return err(res, error.message, 500);
  return ok(res, { ok: true, status });
});

export default router;