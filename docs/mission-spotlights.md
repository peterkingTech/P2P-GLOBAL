# Mission Spotlights

Owner brief: 2026-12-14, "Mission Spotlight Account Creation". Migration: `migrations/281_mission_spotlights.sql`. **Status: the migration is proposed, not applied.**

## Audit: what already existed and was reused

| Brief needs | Already in Missions (274 / 277 / 279) | Spotlights adds |
|---|---|---|
| A profile for a person or organisation | `p2p_mission_profiles` (individual / church / organisation / other) | `is_spotlight`, plus the **ministry** and **movement** kinds |
| Profiles for people who are not on P2P | none (an individual profile needed its P2P account) | `management = 'p2p_curated'`; individual Spotlights may have no `owner_user_id` |
| Church accounts | `p2p_churches`, linked by `church_id` (pastors only, one profile per church) | reused unchanged |
| Organisation accounts | none outside Missions, because organisation accounts *are* mission profiles | reused unchanged |
| Owner and delegated administrators | `p2p_mission_profile_managers` (owner/admin; invited → accept with own login → revoked) | reused; P2P curators are invited as **admin**, never owner |
| Verification | `verification_status`, with the admin queue at `/missions/net/admin/verifications` | an explicit admin decision with a recorded note; **curated ≠ verified** |
| Posts, Reels, photos, collections, projects (many per profile), Mission Journey, followers, collaborations | all existing | reused, so no second media, post or project system |
| History | `p2p_mission_profile_activity` (append-only) | new actions such as spotlight_*, claim_*, ownership_assigned, report_* |
| Claims | none | `p2p_mission_spotlight_claims` |
| Reports | map-location reports only | `p2p_mission_spotlight_reports` |

## Rules (enforced in `api-server/src/routes/missionSpotlights.ts`)

**Creating Spotlights**
- Members create Spotlights only for themselves, for a P2P church they pastor, for a mission account they own or administer, or for a new church / ministry / organisation / movement that they then own.
  - The "Myself" and church options reuse the existing profile. They never create a second one.
- Only P2P administrators create curated Spotlights. The roles are `super_admin`, `admin_content`, `admin_verification` and `admin_moderation`.
  - A curated Spotlight has no owner and no login.

**Duplicates**
- Creating a profile with the same name and type returns 409 and lists the matches.
- The creator must confirm it really is a different person or organisation.

**Publishing**
- A Spotlight needs a name, a short description, a country and a picture before it can be published. These stay required while it is published.
- "Hidden" is set only by P2P and needs a reason. The managers are notified and can't undo it.
- Hidden Spotlights and unpublished curated Spotlights are invisible to everyone else, including `/missions/net/profiles/:id` and search.

**Verification**
- Only `admin_verification` or `super_admin` can verify, and must record how the identity was checked.
- Creating or publishing a Spotlight never verifies it.

**Claims**
- Claims apply only to curated Spotlights, with one open claim per person.
- An administrator must decide each claim and record a note.
  - Nothing is granted because a name, email or social account matches.
- Approving a claim makes the claimant **owner of the same Spotlight**:
  - "self" links an individual Spotlight to the claimant's own P2P account;
  - a church claim links the P2P church;
  - a representative claim manages the Spotlight through the owner row only.
- Approving one claim closes the other open claims on that Spotlight.

**Ownership and access**
- Ownership changes only through an approved claim.
- Administrators, including P2P curators, can never become owners.
- P2P's "revoke" refuses to remove an owner.

**Privacy and the record**
- Contact details are private unless the managers switch "show publicly" on.
- Every sensitive action is written to the Spotlight's activity history. Admin actions are also written to the Admin Centre audit (`audit()`, migration 238).

## App

| Where | What |
|---|---|
| `app/missions/spotlight/new.tsx` | Choose who it is for (only authorised options are shown), then details, then preview, then save as a draft or publish |
| `app/missions/spotlight/edit/[id].tsx` | Edit, for managers, or for P2P on curated Spotlights |
| `app/missions/spotlight/claim/[id].tsx` | "Is this you? / Do you represent them?" claim form |
| `app/missions/profile/[id].tsx` | The Spotlight's own page: header, attribution, status, actions, plus the existing posts, projects and collections |
| `app/missions/spotlights.tsx` | Discovery: search, type, country, category; a responsive grid |
| `components/missions/MissionsHome.tsx` | A "Mission Spotlights" row in Discover, and a "Mission Spotlight" entry in Create |
| `app/admin/mission-spotlights.tsx` | Admin Centre: Spotlights (publish / hide / verify / curators / revoke / remove posts / history), Claims, Reports |

Curated profiles show this text: *"P2P Global put this profile together to showcase … mission work. It doesn't mean they endorse P2P Global or are part of it."* The source attribution follows it.

## Tests

`pnpm --filter @workspace/api-server test:mission-spotlights` runs the real routes over HTTP against an in-memory database.

## Before production (each step needs the owner's approval)

1. Apply migration 281 using the guarded apply script, after taking a backup.
   - It is additive. Every existing profile keeps `is_spotlight = false`, so nothing changes for current users.
2. Push to `main`. The API auto-deploys to Railway.
3. Make an app build.

Until step 1 is done, the API answers "Mission Spotlights open with the next update", and the Discover row shows only the entry card.
