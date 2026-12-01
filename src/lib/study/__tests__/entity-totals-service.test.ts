import { describe, expect, it } from 'vitest';
import {
  buildEntityStudyTotals,
  resolveTaskStudyBindings,
} from '../entity-totals-service';

describe('entity-totals-service helpers', () => {
  describe('buildEntityStudyTotals', () => {
    it('returns empty maps for empty sessions', () => {
      expect(buildEntityStudyTotals([])).toEqual({
        by_task: {},
        by_project: {},
        by_goal: {},
      });
    });

    it('aggregates completed positive-duration sessions and skips active or zero-duration rows', () => {
      const result = buildEntityStudyTotals([
        // active session (skipped)
        {
          task_id: 'task-1',
          project_id: 'proj-1',
          goal_id: 'goal-1',
          ended_at: null,
          duration_sec: null,
        },
        // zero-duration completed (skipped)
        {
          task_id: 'task-1',
          project_id: 'proj-1',
          goal_id: 'goal-1',
          ended_at: '2026-12-01T01:00:00Z',
          duration_sec: 0,
        },
        // valid task+project+goal session
        {
          task_id: 'task-1',
          project_id: 'proj-1',
          goal_id: 'goal-1',
          ended_at: '2026-12-01T02:00:00Z',
          duration_sec: 1800,
        },
        // another session under same project & goal, different task
        {
          task_id: 'task-2',
          project_id: 'proj-1',
          goal_id: 'goal-1',
          ended_at: '2026-12-01T03:00:00Z',
          duration_sec: 1200,
        },
        // project-level session without task_id
        {
          task_id: null,
          project_id: 'proj-1',
          goal_id: 'goal-1',
          ended_at: '2026-12-01T04:00:00Z',
          duration_sec: 600,
        },
      ]);

      expect(result.by_task).toEqual({
        'task-1': { total_sec: 1800, session_count: 1 },
        'task-2': { total_sec: 1200, session_count: 1 },
      });
      expect(result.by_project).toEqual({
        'proj-1': { total_sec: 3600, session_count: 3 },
      });
      expect(result.by_goal).toEqual({
        'goal-1': { total_sec: 3600, session_count: 3 },
      });
    });

    it('inherits goal_id from projectGoalMap when session goal_id is null without double-counting', () => {
      const projectGoalMap = new Map<string, string | null>([
        ['proj-1', 'goal-1'],
        ['proj-no-goal', null],
      ]);

      const result = buildEntityStudyTotals(
        [
          {
            task_id: null,
            project_id: 'proj-1',
            goal_id: null,
            ended_at: '2026-12-01T02:00:00Z',
            duration_sec: 1500,
          },
          {
            task_id: null,
            project_id: 'proj-1',
            goal_id: 'goal-1',
            ended_at: '2026-12-01T03:00:00Z',
            duration_sec: 900,
          },
          {
            task_id: null,
            project_id: 'proj-no-goal',
            goal_id: null,
            ended_at: '2026-12-01T04:00:00Z',
            duration_sec: 600,
          },
        ],
        projectGoalMap
      );

      expect(result.by_project).toEqual({
        'proj-1': { total_sec: 2400, session_count: 2 },
        'proj-no-goal': { total_sec: 600, session_count: 1 },
      });
      expect(result.by_goal).toEqual({
        'goal-1': { total_sec: 2400, session_count: 2 },
      });
    });
  });

  describe('resolveTaskStudyBindings', () => {
    const projects = [
      { id: 'proj-with-goal', goalId: 'goal-from-proj' },
      { id: 'proj-without-goal' },
    ];

    it('uses task direct goalId when present', () => {
      expect(
        resolveTaskStudyBindings(
          { id: 'task-1', projectId: 'proj-with-goal', goalId: 'goal-direct' },
          projects
        )
      ).toEqual({
        taskId: 'task-1',
        projectId: 'proj-with-goal',
        goalId: 'goal-direct',
      });
    });

    it('inherits goalId from parent project when task goalId is omitted', () => {
      expect(
        resolveTaskStudyBindings({ id: 'task-2', projectId: 'proj-with-goal' }, projects)
      ).toEqual({
        taskId: 'task-2',
        projectId: 'proj-with-goal',
        goalId: 'goal-from-proj',
      });
    });

    it('returns null bindings when neither project nor goal is linked', () => {
      expect(resolveTaskStudyBindings({ id: 'task-3' }, projects)).toEqual({
        taskId: 'task-3',
        projectId: null,
        goalId: null,
      });
      expect(
        resolveTaskStudyBindings({ id: 'task-4', projectId: 'proj-without-goal' }, projects)
      ).toEqual({
        taskId: 'task-4',
        projectId: 'proj-without-goal',
        goalId: null,
      });
    });
  });
});
