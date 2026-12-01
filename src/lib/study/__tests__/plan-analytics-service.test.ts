import { describe, expect, it } from 'vitest';
import {
  buildPlanAnalyticsSummary,
  type PlanGoalInput,
  type PlanPeriodInput,
  type PlanProjectInput,
  type PlanSessionInput,
} from '../plan-analytics-service';

describe('buildPlanAnalyticsSummary', () => {
  const periods: PlanPeriodInput[] = [
    { id: 'period-1', name: '2026 Autumn', start_date: '2026-10-01', end_date: '2026-11-30' },
    { id: 'period-2', name: '2026 Winter', start_date: '2026-11-25', end_date: '2026-12-31' },
  ];

  const goals: PlanGoalInput[] = [
    { id: 'goal-1', period_id: 'period-1', title: 'アルゴリズム強化', status: 'in-progress' },
    { id: 'goal-2', period_id: 'period-2', title: '英語学習', status: 'todo' },
  ];

  const projects: PlanProjectInput[] = [
    {
      id: 'proj-1',
      period_id: 'period-1',
      goal_id: 'goal-1',
      title: 'AtCoder 精進',
      status: 'in-progress',
    },
    {
      id: 'proj-2',
      period_id: 'period-2',
      goal_id: null,
      title: 'TOEIC 模試',
      status: 'todo',
    },
  ];

  it('assigns late-night JST sessions before day_boundary_hour to the previous logical date', () => {
    // 2026-12-01 02:30 JST = 2026-11-30 17:30 UTC -> logical date 2026-11-30 (boundary = 4)
    // Falls into BOTH Autumn (ends 2026-11-30) and Winter (starts 2026-11-25)
    const sessions: PlanSessionInput[] = [
      {
        started_at: '2026-11-30T17:30:00Z',
        ended_at: '2026-11-30T18:30:00Z',
        duration_sec: 3600,
        goal_id: null,
        project_id: 'proj-1',
      },
      // Active session (must be excluded)
      {
        started_at: '2026-12-01T00:00:00Z',
        ended_at: null,
        duration_sec: null,
        goal_id: 'goal-2',
        project_id: 'proj-2',
      },
      // Zero-duration completed session (must be excluded)
      {
        started_at: '2026-12-01T01:00:00Z',
        ended_at: '2026-12-01T01:00:00Z',
        duration_sec: 0,
        goal_id: 'goal-2',
        project_id: null,
      },
    ];

    const summary = buildPlanAnalyticsSummary({
      periods,
      goals,
      projects,
      sessions,
      dayBoundaryHour: 4,
    });

    expect(summary.periods).toEqual([
      {
        period_id: 'period-2',
        name: '2026 Winter',
        start_date: '2026-11-25',
        end_date: '2026-12-31',
        total_sec: 3600,
        session_count: 1,
        active_days: 1,
      },
      {
        period_id: 'period-1',
        name: '2026 Autumn',
        start_date: '2026-10-01',
        end_date: '2026-11-30',
        total_sec: 3600,
        session_count: 1,
        active_days: 1,
      },
    ]);

    // Project 1 session inherits goal-1 without double-counting when goal_id is omitted
    expect(summary.projects[0]).toMatchObject({
      project_id: 'proj-1',
      total_sec: 3600,
      session_count: 1,
    });
    expect(summary.goals[0]).toMatchObject({
      goal_id: 'goal-1',
      total_sec: 3600,
      session_count: 1,
    });
  });

  it('recomputes period totals dynamically when period boundaries change', () => {
    const sessions: PlanSessionInput[] = [
      // 2026-11-20 10:00 JST
      {
        started_at: '2026-11-20T01:00:00Z',
        ended_at: '2026-11-20T02:00:00Z',
        duration_sec: 3600,
        goal_id: 'goal-1',
        project_id: 'proj-1',
      },
      // 2026-12-01 10:00 JST
      {
        started_at: '2026-12-01T01:00:00Z',
        ended_at: '2026-12-01T01:30:00Z',
        duration_sec: 1800,
        goal_id: 'goal-2',
        project_id: null,
      },
    ];

    const updatedPeriods: PlanPeriodInput[] = [
      { id: 'period-2', name: '2026 Winter', start_date: '2026-11-15', end_date: '2026-12-31' },
    ];

    const summary = buildPlanAnalyticsSummary({
      periods: updatedPeriods,
      goals,
      projects,
      sessions,
      dayBoundaryHour: 4,
    });

    expect(summary.periods[0]).toMatchObject({
      period_id: 'period-2',
      total_sec: 5400,
      session_count: 2,
      active_days: 2,
    });
  });
});
