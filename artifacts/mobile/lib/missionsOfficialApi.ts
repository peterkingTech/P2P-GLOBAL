import { apiRequest } from "@/lib/apiClient";
import type { MissionAccount } from "@/lib/missionsNetApi";

// The official P2P Global Missions Team, run from the Admin Centre (server: api-server routes/missionsOfficial.ts).
export interface OfficialTeamStatus { ready: boolean; profile: MissionAccount | null; posts: number; team: { id: string; name: string; roles: string[] }[]; roles?: string[] }
export const getOfficialTeam = () => apiRequest<OfficialTeamStatus>("/missions/official/admin");
export const createOfficialTeam = (b: { name?: string; description?: string }) => apiRequest<{ id: string }>("/missions/official/admin", { method: "POST", body: JSON.stringify(b) });
/** Where the official team's profile is (null when there is none yet). */
export const getOfficialTeamId = () => apiRequest<{ id: string | null }>("/missions/official");
