import { apiRequest } from "@/lib/apiClient";

// Unified group Learning for Family Circles and Churches
// (api-server routes/groupLearning.ts, migration 199). Identity always comes
// from the signed-in session on the server; the scope/group id here only says
// WHICH group, and the server checks membership and role for it.

export type GroupScope = "family" | "church";

export class LearningApiError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

const authedFetch = <T,>(path: string, init?: RequestInit) => apiRequest<T>(path, init, { makeError: (message, status) => new LearningApiError(message, status) });

export interface LibraryItem { id: string; title: string; subtitle: string | null; type: "core" | "plan"; coverImage: string | null; lessonCount: number }
export interface Library { core: LibraryItem[]; categories: { id: string; title: string; plans: LibraryItem[] }[] }
export interface OutlineModule { id: string; title: string; lessons: { id: string; title: string }[] }
export interface CurriculumOutline { curriculum: { id: string; title: string; subtitle: string | null; type: string; coverImage: string | null }; modules: OutlineModule[] }

export interface JourneySummary {
  id: string; status: "active" | "paused" | "completed"; startedAt: string; pausedAt: string | null; completedAt: string | null;
  curriculum: CurriculumOutline["curriculum"];
  currentLesson: { id: string; title: string; moduleTitle: string } | null;
  /** Lessons covered TOGETHER (marked covered, or studied in a Gathering / church call). */
  group: { covered: number; total: number; coveredLessonIds: string[] };
  /** The signed-in person's OWN lesson progress in this series (never the group's). */
  personal: { completed: number; submitted: number; total: number };
  modules: OutlineModule[];
}
export interface JourneyHistoryItem {
  id: string; status: "paused" | "completed"; pausedAt: string | null; completedAt: string | null;
  curriculum: CurriculumOutline["curriculum"]; group: { covered: number; total: number };
}
export interface CustomLessonSummary { id: string; title: string; description: string | null; status: "draft" | "published"; lessonCount: number }
export interface WorkItem { assignmentId: string; title: string; lessonId: string; lessonTitle: string | null }
/** Assignments awaiting action: the viewer's own to-do; leaders also get review counts. */
export interface WorkStatus {
  toDo: (WorkItem & { dueAt: string | null; state: "not_started" | "returned" })[];
  toReview: (WorkItem & { waiting: number })[];
}
/** Church leadership only: each visible member's OWN completion of the active series (counts only). */
export interface MemberProgress { total: number; hiddenCount: number; members: { userId: string; name: string; completed: number; submitted: number }[] }
export interface LearningHome {
  scope: GroupScope; groupId: string; canManage: boolean;
  /** May choose / change what the group studies: its leaders, or someone given "Assign Learning Plans" with a
   *  leadership title (brief 2026-12-09). Controls only — members' progress and work stay with canManage. */
  canChooseLearning?: boolean;
  /** Who evaluates participants' work here (brief 2026-12-08 §2): "leader" (leader-led) or "peer". */
  evaluationMode?: "leader" | "peer";
  activeJourney: JourneySummary | null; history: JourneyHistoryItem[]; customLessons: CustomLessonSummary[];
  work?: WorkStatus;
  memberProgress?: MemberProgress | null;
}
/** Shared by both Gathering summaries (Family + Church). */
export interface GatheringFollowUp {
  sharedNotes?: { authorName: string; content: string; at: string }[];
  assignmentsCreated?: (WorkItem & { dueAt: string | null })[];
  nextTime?: { curriculum: { id: string; title: string }; lesson: { id: string; title: string; moduleTitle: string } | null; covered: number; total: number } | null;
}

export const getLibrary = () => authedFetch<Library>("/learning/library");
export const getCurriculumOutline = (curriculumId: string) => authedFetch<CurriculumOutline>(`/learning/curricula/${curriculumId}`);
export const getLearningHome = (scope: GroupScope, groupId: string) => authedFetch<LearningHome>(`/learning/${scope}/${groupId}`);
/** Leaders only: choose who evaluates participants (applies to new evaluations). */
export const setEvaluationMode = (scope: GroupScope, groupId: string, mode: "leader" | "peer") =>
  authedFetch<{ evaluationMode: "leader" | "peer" }>(`/learning/${scope}/${groupId}/evaluation-mode`, { method: "PUT", body: JSON.stringify({ mode }) });
export const startJourney = (scope: GroupScope, groupId: string, curriculumId: string) =>
  authedFetch<{ journeyId: string; resumed: boolean }>(`/learning/${scope}/${groupId}/journeys`, { method: "POST", body: JSON.stringify({ curriculumId }) });
export const pauseJourney = (scope: GroupScope, groupId: string, journeyId: string) =>
  authedFetch<{ status: string }>(`/learning/${scope}/${groupId}/journeys/${journeyId}/pause`, { method: "POST" });
export const setCurrentLesson = (scope: GroupScope, groupId: string, journeyId: string, lessonId: string) =>
  authedFetch<{ currentLessonId: string }>(`/learning/${scope}/${groupId}/journeys/${journeyId}/current-lesson`, { method: "PUT", body: JSON.stringify({ lessonId }) });
export const markCovered = (scope: GroupScope, groupId: string, journeyId: string, lessonId: string, advance: boolean) =>
  authedFetch<{ covered: boolean; nextLessonId: string | null; completed: boolean }>(`/learning/${scope}/${groupId}/journeys/${journeyId}/covered`, { method: "POST", body: JSON.stringify({ lessonId, advance }) });
export const unmarkCovered = (scope: GroupScope, groupId: string, journeyId: string, lessonId: string) =>
  authedFetch<{ covered: boolean }>(`/learning/${scope}/${groupId}/journeys/${journeyId}/covered/${lessonId}`, { method: "DELETE" });

/** Where a group's own (custom) study opens — existing screens per scope. */
export function customStudyPath(scope: GroupScope, groupId: string, studyId: string) {
  return scope === "family"
    ? { pathname: "/family/studies/[studyId]", params: { studyId, familyId: groupId } }
    : { pathname: "/church/studies/[studyId]", params: { studyId } };
}
/** The existing screen for managing a group's custom studies and study plans. */
export function manageCustomPath(scope: GroupScope, groupId: string) {
  return scope === "family" ? { pathname: "/family/studies", params: { familyId: groupId } } : { pathname: "/church/studies", params: {} };
}
