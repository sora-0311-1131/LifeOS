import type { SupabaseClient } from '@supabase/supabase-js';
import type { StudySessionRow } from '@/types/study';
import { getStudySettings } from './study-service';
import { getLogicalDateJst } from './time';

const PAGE_SIZE = 500;

export interface PlanPeriodInput {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
}

export interface PlanGoalInput {
  id: string;
  period_id: string;
  title: string;
  status: string;
}

export interface PlanProjectInput {
  id: string;
  period_id: string;
  goal_id: string | null;
  title: string;
  status: string;
}

export type PlanSessionInput = Pick<
  StudySessionRow,
  'started_at' | 'ended_at' | 'duration_sec' | 'goal_id' | 'project_id'
>;

export interface PeriodStudySummaryItem {
  period_id: string;
  name: string;
  start_date: string;
  end_date: string;
  total_sec: number;
  session_count: number;
  active_days: number;
}

export interface GoalStudySummaryItem {
  goal_id: string;
  period_id: string;
  title: string;
  status: string;
  total_sec: number;
  session_count: number;
}

export interface ProjectStudySummaryItem {
  project_id: string;
  period_id: string;
  goal_id: string | null;
  title: string;
  status: string;
  total_sec: number;
  session_count: number;
}

export interface StudyPlanAnalyticsResponse {
  day_boundary_hour: number;
  periods: PeriodStudySummaryItem[];
  goals: GoalStudySummaryItem[];
  projects: ProjectStudySummaryItem[];
}

/**
 * Dynamically aggregates completed study sessions across Periods (matching each session's
 * JST logical date against `start_date..end_date`), Goals, and Projects.
 */
export function buildPlanAnalyticsSummary(params: {
  periods: PlanPeriodInput[];
  goals: PlanGoalInput[];
  projects: PlanProjectInput[];
  sessions: PlanSessionInput[];
  dayBoundaryHour: number;
}): StudyPlanAnalyticsResponse {
  const { periods, goals, projects, sessions, dayBoundaryHour } = params;

  const periodAgg = new Map<
    string,
    { total_sec: number; session_count: number; dates: Set<string> }
  >();
  for (const p of periods) {
    periodAgg.set(p.id, { total_sec: 0, session_count: 0, dates: new Set() });
  }

  const projectGoalMap = new Map<string, string | null>();
  const projectAgg = new Map<string, { total_sec: number; session_count: number }>();
  for (const proj of projects) {
    projectGoalMap.set(proj.id, proj.goal_id ?? null);
    projectAgg.set(proj.id, { total_sec: 0, session_count: 0 });
  }

  const goalAgg = new Map<string, { total_sec: number; session_count: number }>();
  for (const g of goals) {
    goalAgg.set(g.id, { total_sec: 0, session_count: 0 });
  }

  for (const session of sessions) {
    if (session.ended_at === null || session.duration_sec === null || session.duration_sec <= 0) {
      continue;
    }

    const startedAt = new Date(session.started_at);
    if (Number.isNaN(startedAt.getTime())) {
      continue;
    }

    const logicalDate = getLogicalDateJst(startedAt, dayBoundaryHour);

    for (const p of periods) {
      if (logicalDate >= p.start_date && logicalDate <= p.end_date) {
        const bucket = periodAgg.get(p.id)!;
        bucket.total_sec += session.duration_sec;
        bucket.session_count += 1;
        bucket.dates.add(logicalDate);
      }
    }

    if (session.project_id) {
      const pBucket = projectAgg.get(session.project_id);
      if (pBucket) {
        pBucket.total_sec += session.duration_sec;
        pBucket.session_count += 1;
      }
    }

    const effectiveGoalId =
      session.goal_id ??
      (session.project_id ? projectGoalMap.get(session.project_id) ?? null : null);
    if (effectiveGoalId) {
      const gBucket = goalAgg.get(effectiveGoalId);
      if (gBucket) {
        gBucket.total_sec += session.duration_sec;
        gBucket.session_count += 1;
      }
    }
  }

  const periodSummaries: PeriodStudySummaryItem[] = periods
    .map((p) => {
      const agg = periodAgg.get(p.id)!;
      return {
        period_id: p.id,
        name: p.name,
        start_date: p.start_date,
        end_date: p.end_date,
        total_sec: agg.total_sec,
        session_count: agg.session_count,
        active_days: agg.dates.size,
      };
    })
    .sort((a, b) => {
      if (a.start_date !== b.start_date) {
        return b.start_date.localeCompare(a.start_date);
      }
      return a.name.localeCompare(b.name);
    });

  const goalSummaries: GoalStudySummaryItem[] = goals
    .map((g) => {
      const agg = goalAgg.get(g.id)!;
      return {
        goal_id: g.id,
        period_id: g.period_id,
        title: g.title,
        status: g.status,
        total_sec: agg.total_sec,
        session_count: agg.session_count,
      };
    })
    .sort((a, b) => {
      if (b.total_sec !== a.total_sec) return b.total_sec - a.total_sec;
      return a.title.localeCompare(b.title);
    });

  const projectSummaries: ProjectStudySummaryItem[] = projects
    .map((proj) => {
      const agg = projectAgg.get(proj.id)!;
      return {
        project_id: proj.id,
        period_id: proj.period_id,
        goal_id: proj.goal_id ?? null,
        title: proj.title,
        status: proj.status,
        total_sec: agg.total_sec,
        session_count: agg.session_count,
      };
    })
    .sort((a, b) => {
      if (b.total_sec !== a.total_sec) return b.total_sec - a.total_sec;
      return a.title.localeCompare(b.title);
    });

  return {
    day_boundary_hour: dayBoundaryHour,
    periods: periodSummaries,
    goals: goalSummaries,
    projects: projectSummaries,
  };
}

export async function getStudyPlanAnalytics(
  supabase: SupabaseClient,
  userId: string
): Promise<StudyPlanAnalyticsResponse> {
  const [settings, periodsRes, goalsRes, projectsRes] = await Promise.all([
    getStudySettings(supabase, userId),
    supabase.from('periods').select('id, name, start_date, end_date').eq('user_id', userId),
    supabase.from('goals').select('id, period_id, title, status').eq('user_id', userId),
    supabase
      .from('projects')
      .select('id, period_id, goal_id, title, status')
      .eq('user_id', userId),
  ]);

  if (periodsRes.error || goalsRes.error || projectsRes.error) {
    throw new Error('Failed to load planning entities for study analytics.');
  }

  const sessions: PlanSessionInput[] = [];
  let lastId: string | null = null;

  while (true) {
    let query = supabase
      .from('study_sessions')
      .select('id, started_at, ended_at, duration_sec, goal_id, project_id')
      .eq('user_id', userId)
      .not('ended_at', 'is', null)
      .gt('duration_sec', 0)
      .order('id', { ascending: true })
      .limit(PAGE_SIZE);

    if (lastId !== null) {
      query = query.gt('id', lastId);
    }

    const { data, error } = await query;
    if (error) {
      throw new Error('Failed to load study sessions for plan analytics.');
    }

    const batch = (data ?? []) as Array<PlanSessionInput & { id: string }>;
    if (batch.length === 0) {
      break;
    }

    sessions.push(...batch);
    lastId = batch[batch.length - 1].id;
    if (batch.length < PAGE_SIZE) {
      break;
    }
  }

  return buildPlanAnalyticsSummary({
    periods: (periodsRes.data ?? []) as PlanPeriodInput[],
    goals: (goalsRes.data ?? []) as PlanGoalInput[],
    projects: (projectsRes.data ?? []) as PlanProjectInput[],
    sessions,
    dayBoundaryHour: settings.day_boundary_hour,
  });
}
