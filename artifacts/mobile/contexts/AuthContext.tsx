import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
} from "react";
import { createClient, SupabaseClient, Session, User } from "@supabase/supabase-js";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getApiUrl } from "@/lib/apiUrl";
import { unregisterCurrentPushToken } from "@/lib/push";
import { PROFILE_COLUMNS, isMissingFunction } from "@/lib/profileColumns";
import { resolveSupabaseConfig } from "@/config/supabaseEnv";
import { setOfflineUser } from "@/lib/offline";
import { deviceLanguage } from "@/lib/i18n";
import { loadVoiceDefaults, loadVoicePrefs } from "@/lib/voices"; // P2P Voices: the person's choices and defaults after sign-in

const SUPABASE_URL = "https://omkqkasniakcnmfcwrvs.supabase.co";
const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9ta3FrYXNuaWFrY25tZmN3cnZzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODI4ODM5MzYsImV4cCI6MjA5ODQ1OTkzNn0.093jpH0sX9gAcCBirXunIL0i1qNm6jzIZm8JqwVnIxM";

// Which backend this build talks to (config/supabaseEnv.js — the same rules
// app.config.js enforces at build time). Production is the default; a
// staging build must carry its own URL + anon key and can never point at
// production. Each variable is written out literally so Expo inlines it.
const BACKEND = resolveSupabaseConfig(
  {
    EXPO_PUBLIC_P2P_ENV: process.env.EXPO_PUBLIC_P2P_ENV,
    EXPO_PUBLIC_SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
    EXPO_PUBLIC_API_URL: process.env.EXPO_PUBLIC_API_URL,
  },
  { url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY },
);
if (!BACKEND.ok) {
  // Never fall back to another backend silently.
  throw new Error(`Invalid backend configuration: ${BACKEND.errors.join("; ")}`);
}
export const BACKEND_TARGET = BACKEND.config.target;

export const supabase = createClient(BACKEND.config.url, BACKEND.config.anonKey as string, {
  auth: {
    storage: AsyncStorage as any,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    // Forgot Password — PKCE is required for the recovery deep link to work
    // on a bare React Native client: detectSessionInUrl is (and must stay)
    // false since there's no window/URL for the SDK to read automatically,
    // so reset-password.tsx manually calls exchangeCodeForSession() with the
    // `code` from the deep link. That method (and the PASSWORD_RECOVERY
    // event it emits — verified directly in the installed
    // @supabase/auth-js@2.110.0 source) only exists on the PKCE flow; the
    // default 'implicit' flow never calls it. This only changes how
    // URL-based flows (resetPasswordForEmail, and any future magic-link/
    // OAuth) construct their redirect — it does not affect
    // signInWithPassword/signUp/setSession, which this app's existing
    // email/username login already uses and which are untouched by this.
    flowType: "pkce",
  },
});

export type SpiritualGift =
  | "teaching"
  | "evangelism"
  | "mercy"
  | "leadership"
  | "intercession"
  | "hospitality"
  | "giving"
  | "prophecy";

export type DiscipleRole =
  | "student"
  | "peer_guide"
  | "church_leader"
  | "regional_admin"
  | "moderator"
  | "super_admin"
  | "admin_supervisor"
  | "admin_zone"
  | "admin_national"
  | "admin_content"
  | "admin_translation"
  | "admin_moderation"
  | "admin_verification"
  | "admin_help"
  | "admin_username"
  | "admin_finance"
  | "admin_marketing"
  | "admin_church";

export type OfficialAccountType = "crisis_response" | "announcement" | "support" | "general";

export type MinistryRole = "new_believer" | "believer" | "small_group_leader" | "pastor" | "bible_teacher" | "missionary";

export interface UserProfile {
  id: string;
  displayName: string;
  email: string;
  avatarUrl?: string;
  city?: string;
  country?: string;
  countryCode?: string;
  latitude?: number;
  longitude?: number;
  locationVerified: boolean;
  locationVerifiedAt?: string;
  languageCode: string;
  growthLevel: number;
  role: DiscipleRole;
  gifts: SpiritualGift[];
  skills: string[];
  isPraying: boolean;
  createdAt: string;
  serviceScore: number;
  wisdomPoints: number;
  dateOfBirth?: string;
  bio?: string;
  notificationsEnabled: boolean;
  notifyPrayer: boolean;
  notifyMessages: boolean;
  notifyGroups: boolean;
  profileVisibility: "public" | "peers" | "private";
  appLanguage: string;
  contentLanguage: string;
  churchId?: string;
  region?: string;
  mission?: string;
  calling?: string;
  occupation?: string;
  onboardingJourneyCompletedAt?: string;
  curriculumCompletedAt?: string;
  isPeerGuideEligible?: boolean;
  notifySessionReminders: boolean;
  notifyPeerGuideAlerts: boolean;
  notifyFruitAwards: boolean;
  notifyWeeklyEncouragement: boolean;
  notifyElijahCheckins: boolean;
  notifyBreakRooms: boolean;
  visibleToChurchLeadership: boolean;
  showCountryOnProfile: boolean;
  analyticsOptOut: boolean;
  dateFormat: "DD.MM.YYYY" | "MM/DD/YYYY";
  preferredSessionLength?: "15min" | "45min" | "flexible";
  reminderDay?: string;
  morningConfessionEnabled: boolean;
  morningConfessionTime: string;
  prayerJournalReminderEnabled: boolean;
  username?: string;
  usernameChangedAt?: string;
  showRealNamePublicly: boolean;
  showProgressPublicly: boolean;
  usernameChangeRequired: boolean;
  isVerified: boolean;
  verificationBadgeVisible: boolean;
  grainCount: number;
  isOfficialAccount: boolean;
  officialAccountType?: OfficialAccountType;
  officialAccountLabel?: string;
  adminZone?: string;
  adminCountry?: string;
  adminAppointedAt?: string;
  adminAppointmentReason?: string;
  adminIsActive: boolean;
  ministryRole: MinistryRole;
  ministryRoleUpdatedAt?: string;
  // Derived from ministryRole at map time — "this person's ministry
  // identity suggests they lead a congregation," independent of whether
  // they've joined/registered any church yet. Distinct from DataContext's
  // isChurchLeader, which is about an actual joined church's role.
  isMinistryLeader: boolean;
}

const MINISTRY_LEADER_ROLES: MinistryRole[] = ["pastor", "small_group_leader", "bible_teacher", "missionary"];

export interface SignUpLocation {
  city?: string;
  country: string;
  countryCode?: string;
  latitude: number;
  longitude: number;
}

export interface SignUpResult {
  // Non-null: registration failed; show it and stay on the form.
  error: string | null;
  // Only when a location was supplied: false = the account was created but
  // the location could not be saved (it is NOT marked verified). null = no
  // location was supplied, or registration failed before that step.
  locationSaved: boolean | null;
}

interface AuthContextValue {
  supabase: SupabaseClient;
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  // Forgot Password — true from the moment the recovery deep link
  // establishes a session (Supabase's own PASSWORD_RECOVERY auth event,
  // never inferred from timing) until reset-password.tsx signs it out
  // after a successful password change. AuthGate (app/_layout.tsx) must
  // never redirect to the main app while this is true — a recovery
  // session is a real, authenticated Supabase session, so isAuthenticated
  // alone can't distinguish it from a normal login.
  isPasswordRecovery: boolean;
  signIn: (email: string, password: string) => Promise<string | null>;
  signInWithUsername: (username: string, password: string) => Promise<string | null>;
  signUp: (email: string, password: string, name: string, dateOfBirth: string, username: string, location?: SignUpLocation) => Promise<SignUpResult>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  // Server-written account status (p2p_account_status, migration 173);
  // null until loaded for the signed-in user. AuthGate shows the "taking a
  // break" screen while it's deactivated.
  accountStatus: AccountStatusInfo | null;
  refreshAccountStatus: () => Promise<void>;
  updateProfile: (updates: Partial<UserProfile>) => Promise<string | null>;
  username: string | null;
  usernameRequired: boolean;
  updateUsername: (username: string) => Promise<string | null>;
  checkUsernameAvailable: (username: string) => Promise<{ available: boolean; reason?: string }>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export type AccountStatusInfo = {
  status: "active" | "deactivated" | "deletion_scheduled";
  deactivatedAt: string | null;
  // null while deactivated = "until I reactivate"
  deactivatedUntil: string | null;
  // When a requested permanent deletion will run (grace period end).
  deletionScheduledFor: string | null;
};

const ACTIVE_STATUS: AccountStatusInfo = { status: "active", deactivatedAt: null, deactivatedUntil: null, deletionScheduledFor: null };

// Reads the user's own row directly (RLS: select-own only — writes go through
// the API). No row, a passed end date, or a read failure (offline, or the
// table not created yet) all mean "active", so this can never lock anyone
// out of the app; the server still enforces its own rules.
async function loadAccountStatus(userId: string): Promise<AccountStatusInfo> {
  try {
    const { data, error } = await supabase
      .from("p2p_account_status")
      .select("status, deactivated_at, deactivated_until, deletion_scheduled_for")
      .eq("user_id", userId)
      .maybeSingle();
    if (error || !data) return ACTIVE_STATUS;
    if (data.status === "deletion_scheduled") {
      return { ...ACTIVE_STATUS, status: "deletion_scheduled", deletionScheduledFor: data.deletion_scheduled_for as string | null };
    }
    if (data.status !== "deactivated") return ACTIVE_STATUS;
    const until = data.deactivated_until as string | null;
    if (until && new Date(until).getTime() <= Date.now()) return ACTIVE_STATUS;
    return { status: "deactivated", deactivatedAt: data.deactivated_at as string | null, deactivatedUntil: until, deletionScheduledFor: null };
  } catch {
    return ACTIVE_STATUS;
  }
}

// The signed-in user's OWN private profile fields. p2p_my_private_profile()
// identifies the caller by the session (auth.uid()) and takes no id, so it can
// never return someone else's fields. On a server that predates migration 185
// the function doesn't exist yet and the columns are still readable, so this
// build then reads them for this user only — it works before and after 185.
async function loadOwnPrivateFields(userId: string): Promise<{ email: string | null; date_of_birth: string | null } | null> {
  try {
    const { data, error } = await supabase.rpc("p2p_my_private_profile");
    if (!error) {
      const row = (Array.isArray(data) ? data[0] : data) as { email?: string | null; date_of_birth?: string | null } | undefined;
      return row ? { email: row.email ?? null, date_of_birth: row.date_of_birth ?? null } : null;
    }
    if (isMissingFunction(error)) {
      const { data: legacy } = await supabase.from("p2p_profiles").select("email,date_of_birth").eq("id", userId).maybeSingle();
      return legacy ? { email: (legacy.email as string | null) ?? null, date_of_birth: (legacy.date_of_birth as string | null) ?? null } : null;
    }
    console.error("p2p_my_private_profile failed", error.code);
    return null;
  } catch (e) {
    console.error("p2p_my_private_profile failed", e);
    return null;
  }
}

function mapProfileRow(row: Record<string, unknown>): UserProfile {
  const ministryRole = ((row.ministry_role as string) ?? "believer") as MinistryRole;
  return {
    id: row.id as string,
    ministryRole,
    ministryRoleUpdatedAt: row.ministry_role_updated_at as string | undefined,
    isMinistryLeader: MINISTRY_LEADER_ROLES.includes(ministryRole),
    displayName: (row.full_name as string) ?? "",
    email: (row.email as string) ?? "",
    avatarUrl: row.photo_url as string | undefined,
    city: row.city as string | undefined,
    country: row.country as string | undefined,
    countryCode: row.country_code as string | undefined,
    latitude: row.latitude as number | undefined,
    longitude: row.longitude as number | undefined,
    locationVerified: (row.location_verified as boolean) ?? false,
    locationVerifiedAt: row.location_verified_at as string | undefined,
    languageCode: (row.language as string) ?? "en",
    growthLevel: (row.growth_level as number) ?? 0,
    role: ((row.role as string) ?? "student") as DiscipleRole,
    gifts: ((row.gifts as string[]) ?? []) as SpiritualGift[],
    skills: (row.skills as string[]) ?? [],
    isPraying: (row.is_praying as boolean) ?? false,
    createdAt: (row.created_at as string) ?? new Date().toISOString(),
    // Column was renamed servant_score -> service_score in migration 026;
    // this read was never updated to match, so serviceScore always read 0.
    serviceScore: (row.service_score as number) ?? 0,
    wisdomPoints: (row.wisdom_points as number) ?? 0,
    dateOfBirth: row.date_of_birth as string | undefined,
    bio: row.bio as string | undefined,
    notificationsEnabled: (row.notifications_enabled as boolean) ?? true,
    notifyPrayer: (row.notify_prayer as boolean) ?? true,
    notifyMessages: (row.notify_messages as boolean) ?? true,
    notifyGroups: (row.notify_groups as boolean) ?? true,
    profileVisibility: ((row.profile_visibility as string) ?? "peers") as "public" | "peers" | "private",
    username: row.username as string | undefined,
    usernameChangedAt: row.username_changed_at as string | undefined,
    showRealNamePublicly: (row.show_real_name_publicly as boolean) ?? true,
    showProgressPublicly: (row.show_progress_publicly as boolean) ?? true,
    usernameChangeRequired: (row.username_change_required as boolean) ?? false,
    isVerified: (row.is_verified as boolean) ?? false,
    verificationBadgeVisible: (row.verification_badge_visible as boolean) ?? true,
    grainCount: (row.grain_count as number) ?? 0,
    isOfficialAccount: (row.is_official_account as boolean) ?? false,
    officialAccountType: row.official_account_type as OfficialAccountType | undefined,
    officialAccountLabel: row.official_account_label as string | undefined,
    adminZone: row.admin_zone as string | undefined,
    adminCountry: row.admin_country as string | undefined,
    adminAppointedAt: row.admin_appointed_at as string | undefined,
    adminAppointmentReason: row.admin_appointment_reason as string | undefined,
    adminIsActive: (row.admin_is_active as boolean) ?? true,
    appLanguage: (row.app_language as string) ?? "en",
    contentLanguage: (row.content_language as string) ?? "en",
    churchId: row.church_id as string | undefined,
    region: row.region as string | undefined,
    mission: row.mission as string | undefined,
    calling: row.calling as string | undefined,
    occupation: row.occupation as string | undefined,
    onboardingJourneyCompletedAt: row.onboarding_journey_completed_at as string | undefined,
    curriculumCompletedAt: row.curriculum_completed_at as string | undefined,
    isPeerGuideEligible: (row.is_peer_guide_eligible as boolean) ?? false,
    notifySessionReminders: (row.notify_session_reminders as boolean) ?? true,
    notifyPeerGuideAlerts: (row.notify_peer_guide_alerts as boolean) ?? true,
    notifyFruitAwards: (row.notify_fruit_awards as boolean) ?? true,
    notifyWeeklyEncouragement: (row.notify_weekly_encouragement as boolean) ?? true,
    notifyElijahCheckins: (row.notify_elijah_checkins as boolean) ?? true,
    notifyBreakRooms: (row.notify_break_rooms as boolean) ?? true,
    visibleToChurchLeadership: (row.visible_to_church_leadership as boolean) ?? true,
    showCountryOnProfile: (row.show_country_on_profile as boolean) ?? true,
    analyticsOptOut: (row.analytics_opt_out as boolean) ?? false,
    dateFormat: ((row.date_format as string) ?? "DD.MM.YYYY") as "DD.MM.YYYY" | "MM/DD/YYYY",
    preferredSessionLength: row.preferred_session_length as "15min" | "45min" | "flexible" | undefined,
    reminderDay: row.reminder_day as string | undefined,
    morningConfessionEnabled: (row.morning_confession_enabled as boolean) ?? false,
    morningConfessionTime: (row.morning_confession_time as string) ?? "07:00",
    prayerJournalReminderEnabled: (row.prayer_journal_reminder_enabled as boolean) ?? false,
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);

  // Retries on PGRST116 ("no rows found") rather than giving up on the first
  // empty result — this listener's own auth-state-triggered call can fire
  // before signUp()'s separate profile-row upsert (below) has committed, so
  // an un-retried fetch right after a fresh signup reliably 406s once and
  // leaves `profile` null until the next refresh. signUp() already sets
  // `profile` directly from the row it just wrote as a fast path; this retry
  // is what makes every OTHER caller (onAuthStateChange, refreshProfile,
  // updateUsername) robust against the same race instead of silently no-op'ing.
  // Performance brief 2026-12-08: restoring a session asked for the profile, coordinates, private fields and
  // account status TWICE (getSession() and the auth listener's start-up event both fire). A second request for
  // the same person within 2 s now reuses the first; explicit refreshes later still load fresh data.
  const profileInflight = useRef<{ userId: string; at: number; p: Promise<void> } | null>(null);
  const fetchProfile = useCallback((userId: string, attempt = 1): Promise<void> => {
    const hit = profileInflight.current;
    if (attempt === 1 && hit && hit.userId === userId && Date.now() - hit.at < 2000) return hit.p;
    const p = fetchProfileNow(userId, attempt);
    if (attempt === 1) profileInflight.current = { userId, at: Date.now(), p };
    return p;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const fetchProfileNow = async (userId: string, attempt = 1): Promise<void> => {
    try {
      // Named columns, never "*": owner-only fields (email, date of birth,
      // coordinates, read-receipt preference) aren't readable from the app
      // for anyone (migration 185). The user's OWN email/date of birth come
      // from p2p_my_private_profile() and coordinates from
      // p2p_my_coordinates(); if coordinates fail the profile still loads
      // (features fall back to the country).
      const [{ data, error }, coords, priv] = await Promise.all([
        supabase.from("p2p_profiles").select(PROFILE_COLUMNS).eq("id", userId).single(),
        supabase.rpc("p2p_my_coordinates").then((r) => r, () => ({ data: null })),
        loadOwnPrivateFields(userId),
      ]);
      if (data) {
        const own = Array.isArray(coords?.data) ? (coords.data[0] as { latitude?: number | null; longitude?: number | null } | undefined) : undefined;
        // If the private-fields call failed transiently (e.g. offline during a
        // session restore), keep this SAME user's previously loaded values
        // rather than blanking them; never carry values across users.
        setProfile((prev) => {
          const keep = !priv && prev?.id === userId ? prev : null;
          return mapProfileRow({
            ...(data as unknown as Record<string, unknown>),
            email: priv ? priv.email : keep?.email ?? null,
            date_of_birth: priv ? priv.date_of_birth : keep?.dateOfBirth ?? null,
            latitude: own?.latitude ?? null,
            longitude: own?.longitude ?? null,
          });
        });
        return;
      }
      if (error?.code === "PGRST116" && attempt < 5) {
        await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
        return fetchProfileNow(userId, attempt + 1);
      }
      // Anything else (e.g. a bad column list, permissions) leaves the user
      // signed in with no profile — never let that pass silently.
      if (error) console.error("fetchProfile failed", error.code, error.message);
    } catch (e) {
      console.error("fetchProfile failed", e);
    }
  };

  const [accountStatus, setAccountStatus] = useState<AccountStatusInfo | null>(null);
  const statusInflight = useRef<{ userId: string; at: number } | null>(null);
  const fetchAccountStatus = useCallback(async (userId: string) => {
    const hit = statusInflight.current;
    if (hit && hit.userId === userId && Date.now() - hit.at < 2000) return; // same restore, already asked
    statusInflight.current = { userId, at: Date.now() };
    setAccountStatus(await loadAccountStatus(userId));
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session: s } }) => {
      setSession(s);
      setOfflineUser(s?.user?.id ?? null); if (s?.user?.id) { void loadVoicePrefs(); void loadVoiceDefaults(); }
      if (s?.user) {
        void fetchAccountStatus(s.user.id);
        fetchProfile(s.user.id).finally(() => setIsLoading(false));
      } else setIsLoading(false);
    }).catch(() => {
      setIsLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, s) => {
      // Forgot Password — PASSWORD_RECOVERY is a real, distinct event this
      // SDK emits only when a session was established via the recovery
      // code-exchange flow (see reset-password.tsx), never for an ordinary
      // sign-in. SIGNED_OUT clears it — reset-password.tsx signs out once
      // the new password is saved, which is the normal way this ends.
      if (event === "PASSWORD_RECOVERY") setIsPasswordRecovery(true);
      else if (event === "SIGNED_OUT") setIsPasswordRecovery(false);
      setSession(s);
      setOfflineUser(s?.user?.id ?? null); if (s?.user?.id) { void loadVoicePrefs(); void loadVoiceDefaults(); }
      if (s?.user) {
        void fetchAccountStatus(s.user.id);
        fetchProfile(s.user.id);
      } else {
        setProfile(null);
        setAccountStatus(null);
      }
    });

    return () => subscription.unsubscribe();
  }, [fetchProfile, fetchAccountStatus]);

  const signIn = useCallback(async (email: string, password: string): Promise<string | null> => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (!error && data.user) {
      // Pastoral care (Elijah Protocol / Dormant Seed) reads last_active_at
      // to detect inactivity — best-effort, never blocks the real sign-in.
      void supabase.from("p2p_profiles").update({ last_active_at: new Date().toISOString() }).eq("id", data.user.id);
    }
    return error ? error.message : null;
  }, []);

  // Resolves username -> email entirely server-side (POST /profiles/login-with-username)
  // and gets back real Supabase session tokens, never the email itself — see
  // that endpoint's comment in profiles.ts for why a client-side
  // email-lookup call was rejected as a design (a "secret" baked into a
  // public mobile build isn't actually secret).
  const signInWithUsername = useCallback(async (username: string, password: string): Promise<string | null> => {
    try {
      const res = await fetch(`${getApiUrl()}/profiles/login-with-username`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.replace(/^@/, ""), password }),
      });
      const body = await res.json();
      if (!res.ok) return body?.error ?? "Invalid username or password";

      const { error } = await supabase.auth.setSession({
        access_token: body.access_token, refresh_token: body.refresh_token,
      });
      if (error) return error.message;
      if (body.user?.id) {
        void supabase.from("p2p_profiles").update({ last_active_at: new Date().toISOString() }).eq("id", body.user.id);
      }
      return null;
    } catch {
      return "Couldn't sign in. Please check your connection and try again.";
    }
  }, []);

  const signUp = useCallback(async (
    email: string,
    password: string,
    name: string,
    dateOfBirth: string,
    username: string,
    location?: SignUpLocation
  ): Promise<SignUpResult> => {
    if (!dateOfBirth) return { error: "Date of birth is required.", locationSaved: null };
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { display_name: name } },
    });
    if (error) return { error: error.message, locationSaved: null };

    if (data.user) {
      // the language chosen before sign-up — or, if none was chosen, the device's own language (not English by default)
      const onboardingLanguage = (await AsyncStorage.getItem("@p2p/appLanguage")) || deviceLanguage();
      const profileRow: Record<string, unknown> = {
        id: data.user.id,
        email,
        full_name: name,
        date_of_birth: dateOfBirth,
        username: username.trim().toLowerCase(),
        username_changed_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
      };
      if (onboardingLanguage) profileRow.app_language = onboardingLanguage;
      // The profile is created with a plain INSERT, WITHOUT the location. An
      // upsert (INSERT … ON CONFLICT DO UPDATE) makes Postgres require SELECT
      // on every payload column it reads from EXCLUDED, and signed-in users
      // cannot select email/date_of_birth/coordinates (migration 185), so an
      // upsert carrying them fails with 42501. Nothing else creates this row,
      // so a duplicate is either a retried sign-up whose earlier insert already
      // landed (this user's row exists — success) or a genuine clash such as
      // a username someone else just took (handled below).
      const { error: insertErr } = await supabase.from("p2p_profiles").insert(profileRow);
      let alreadyCreated = false;
      if (insertErr?.code === "23505") {
        const { data: own } = await supabase.from("p2p_profiles").select("id").eq("id", data.user.id).maybeSingle();
        alreadyCreated = !!own;
      }
      const profileErr = alreadyCreated ? null : insertErr;
      if (profileErr) {
        // Someone else claimed this exact username between the real-time
        // check on the registration screen and this insert — surface a
        // clear, actionable message instead of the raw constraint error.
        if (profileErr.message.toLowerCase().includes("duplicate") || profileErr.message.toLowerCase().includes("unique")) {
          return { error: "That username was just taken. Please go back and choose another.", locationSaved: null };
        }
        return { error: profileErr.message, locationSaved: null };
      }

      // Then the verified location, all fields in ONE plain UPDATE (the same
      // path updateProfile uses): either the whole location is saved and
      // marked verified, or none of it is. A failure here never fails the
      // registration — the account and profile already exist, and the user
      // can verify their location later in Settings → Account.
      let locationFields: Record<string, unknown> = {};
      let locationSaved: boolean | null = null;
      if (location) {
        const fields = {
          city: location.city || null,
          country: location.country,
          country_code: location.countryCode || null,
          latitude: location.latitude,
          longitude: location.longitude,
          location_verified: true,
          location_verified_at: new Date().toISOString(),
        };
        try {
          const { error: locationErr } = await supabase.from("p2p_profiles").update(fields).eq("id", data.user.id);
          locationSaved = !locationErr;
          if (locationErr) console.error("signUp location save failed", locationErr.code, locationErr.message);
          else locationFields = fields;
        } catch (e) {
          locationSaved = false;
          console.error("signUp location save failed", e);
        }
      }

      // Set the profile immediately so the UI shows the real name before
      // onAuthStateChange triggers fetchProfile (which may race with the upsert).
      setProfile(mapProfileRow({ ...profileRow, ...locationFields, role: "student", growth_level: 0, gifts: [], skills: [] }));
      return { error: null, locationSaved };
    }
    return { error: null, locationSaved: null };
  }, []);

  const checkUsernameAvailable = useCallback(async (username: string): Promise<{ available: boolean; reason?: string }> => {
    try {
      const res = await fetch(`${getApiUrl()}/profiles/check-username`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username }),
      });
      return await res.json();
    } catch (e) {
      // A network/fetch failure is NOT the same thing as a bad username —
      // conflating the two (this used to return reason: "invalid_format"
      // here) makes an unreachable API server look like a validation bug in
      // whatever the user typed, for every single username, no matter what.
      console.error("checkUsernameAvailable network error", e);
      return { available: false, reason: "network_error" };
    }
  }, []);

  const updateUsername = useCallback(async (username: string): Promise<string | null> => {
    if (!session?.user) return "Not authenticated";
    try {
      const res = await fetch(`${getApiUrl()}/profiles/username`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: session.user.id, username }),
      });
      const body = await res.json();
      if (!res.ok) {
        if (res.status === 429 && body.next_change_allowed_at) {
          return `You can change your username again on ${new Date(body.next_change_allowed_at).toLocaleDateString()}.`;
        }
        return body?.error ?? "Couldn't update username";
      }
      await fetchProfile(session.user.id);
      return null;
    } catch {
      return "Couldn't update username. Please try again.";
    }
  }, [session, fetchProfile]);

  const signOut = useCallback(async () => {
    // Unregister the device's push token BEFORE the session is torn down —
    // the call needs a valid JWT to authorize it, and it must run every
    // time regardless of success/failure so a shared/reused device never
    // keeps receiving the outgoing user's pushes after signOut() resolves.
    await unregisterCurrentPushToken().catch(() => {});
    await supabase.auth.signOut();
    setProfile(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (session?.user) await fetchProfile(session.user.id);
  }, [session, fetchProfile]);

  const refreshAccountStatus = useCallback(async () => {
    if (session?.user) await fetchAccountStatus(session.user.id);
  }, [session, fetchAccountStatus]);

  const updateProfile = useCallback(async (
    updates: Partial<UserProfile>
  ): Promise<string | null> => {
    if (!session?.user) return "Not authenticated";
    const dbUpdates: Record<string, unknown> = {};
    if (updates.displayName !== undefined) dbUpdates.full_name = updates.displayName;
    if (updates.country !== undefined) dbUpdates.country = updates.country;
    if (updates.gifts !== undefined) dbUpdates.gifts = updates.gifts;
    if (updates.skills !== undefined) dbUpdates.skills = updates.skills;
    if (updates.role !== undefined) dbUpdates.role = updates.role;
    // growth_level is never written from the app: only P2P's own growth calculation sets it (migration 232).
    if (updates.isPraying !== undefined) dbUpdates.is_praying = updates.isPraying;
    if (updates.avatarUrl !== undefined) dbUpdates.photo_url = updates.avatarUrl;
    if (updates.city !== undefined) dbUpdates.city = updates.city;
    if (updates.countryCode !== undefined) dbUpdates.country_code = updates.countryCode;
    if (updates.latitude !== undefined) dbUpdates.latitude = updates.latitude;
    if (updates.longitude !== undefined) dbUpdates.longitude = updates.longitude;
    if (updates.locationVerified !== undefined) dbUpdates.location_verified = updates.locationVerified;
    if (updates.locationVerifiedAt !== undefined) dbUpdates.location_verified_at = updates.locationVerifiedAt;
    if (updates.bio !== undefined) dbUpdates.bio = updates.bio;
    if (updates.notificationsEnabled !== undefined) dbUpdates.notifications_enabled = updates.notificationsEnabled;
    if (updates.notifyPrayer !== undefined) dbUpdates.notify_prayer = updates.notifyPrayer;
    if (updates.notifyMessages !== undefined) dbUpdates.notify_messages = updates.notifyMessages;
    if (updates.notifyGroups !== undefined) dbUpdates.notify_groups = updates.notifyGroups;
    if (updates.profileVisibility !== undefined) dbUpdates.profile_visibility = updates.profileVisibility;
    if (updates.showRealNamePublicly !== undefined) dbUpdates.show_real_name_publicly = updates.showRealNamePublicly;
    if (updates.showProgressPublicly !== undefined) dbUpdates.show_progress_publicly = updates.showProgressPublicly;
    if (updates.appLanguage !== undefined) dbUpdates.app_language = updates.appLanguage;
    if (updates.contentLanguage !== undefined) dbUpdates.content_language = updates.contentLanguage;
    if (updates.dateOfBirth !== undefined) dbUpdates.date_of_birth = updates.dateOfBirth;
    if (updates.mission !== undefined) dbUpdates.mission = updates.mission;
    if (updates.calling !== undefined) dbUpdates.calling = updates.calling;
    if (updates.occupation !== undefined) dbUpdates.occupation = updates.occupation;
    if (updates.onboardingJourneyCompletedAt !== undefined) dbUpdates.onboarding_journey_completed_at = updates.onboardingJourneyCompletedAt;
    if (updates.curriculumCompletedAt !== undefined) dbUpdates.curriculum_completed_at = updates.curriculumCompletedAt;
    if (updates.isPeerGuideEligible !== undefined) dbUpdates.is_peer_guide_eligible = updates.isPeerGuideEligible;
    if (updates.notifySessionReminders !== undefined) dbUpdates.notify_session_reminders = updates.notifySessionReminders;
    if (updates.notifyPeerGuideAlerts !== undefined) dbUpdates.notify_peer_guide_alerts = updates.notifyPeerGuideAlerts;
    if (updates.notifyFruitAwards !== undefined) dbUpdates.notify_fruit_awards = updates.notifyFruitAwards;
    if (updates.notifyWeeklyEncouragement !== undefined) dbUpdates.notify_weekly_encouragement = updates.notifyWeeklyEncouragement;
    if (updates.notifyElijahCheckins !== undefined) dbUpdates.notify_elijah_checkins = updates.notifyElijahCheckins;
    if (updates.notifyBreakRooms !== undefined) dbUpdates.notify_break_rooms = updates.notifyBreakRooms;
    if (updates.visibleToChurchLeadership !== undefined) dbUpdates.visible_to_church_leadership = updates.visibleToChurchLeadership;
    if (updates.showCountryOnProfile !== undefined) dbUpdates.show_country_on_profile = updates.showCountryOnProfile;
    if (updates.analyticsOptOut !== undefined) dbUpdates.analytics_opt_out = updates.analyticsOptOut;
    if (updates.dateFormat !== undefined) dbUpdates.date_format = updates.dateFormat;
    if (updates.preferredSessionLength !== undefined) dbUpdates.preferred_session_length = updates.preferredSessionLength;
    if (updates.reminderDay !== undefined) dbUpdates.reminder_day = updates.reminderDay;
    if (updates.morningConfessionEnabled !== undefined) dbUpdates.morning_confession_enabled = updates.morningConfessionEnabled;
    if (updates.morningConfessionTime !== undefined) dbUpdates.morning_confession_time = updates.morningConfessionTime;
    if (updates.prayerJournalReminderEnabled !== undefined) dbUpdates.prayer_journal_reminder_enabled = updates.prayerJournalReminderEnabled;
    if (updates.ministryRole !== undefined) dbUpdates.ministry_role = updates.ministryRole;
    if (updates.ministryRoleUpdatedAt !== undefined) dbUpdates.ministry_role_updated_at = updates.ministryRoleUpdatedAt;

    const { error } = await supabase
      .from("p2p_profiles")
      .update(dbUpdates)
      .eq("id", session.user.id);
    if (!error) {
      setProfile((prev) => {
        if (!prev) return prev;
        const next = { ...prev, ...updates };
        // isMinistryLeader is derived from ministryRole at fetch time, not
        // itself a stored column — recompute it locally so the optimistic
        // merge doesn't leave it stale until the next refetch.
        if (updates.ministryRole !== undefined) next.isMinistryLeader = MINISTRY_LEADER_ROLES.includes(updates.ministryRole);
        return next;
      });
    }
    return error ? error.message : null;
  }, [session]);

  return (
    <AuthContext.Provider
      value={{
        supabase,
        session,
        user: session?.user ?? null,
        profile,
        isLoading,
        isAuthenticated: !!session,
        isPasswordRecovery,
        signIn,
        signInWithUsername,
        signUp,
        signOut,
        refreshProfile,
        accountStatus,
        refreshAccountStatus,
        updateProfile,
        username: profile?.username ?? null,
        usernameRequired: !!profile && !profile.username,
        updateUsername,
        checkUsernameAvailable,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
