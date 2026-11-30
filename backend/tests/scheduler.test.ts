import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb, DbClient } from '../src/db/database';
import { seedDatabase } from '../src/db/seed';
import { calculatePriorityScore, classifyPriority } from '../src/scheduler/priority';
import { SchedulerEngine } from '../src/scheduler/engine';
import { recordIncomingRequest } from '../src/services/monitoringService';

describe('Module 3 Priority Scheduling & Atomic Quota Allocation', () => {
  let db: DbClient;
  let scheduler: SchedulerEngine;

  beforeEach(() => {
    db = createTestDb();
    seedDatabase(db, true);
    // Clear seeded requests so each test controls exact queue state
    db.exec('DELETE FROM scheduling_history; DELETE FROM quota_usage_events; DELETE FROM api_requests;');
    db.prepare('UPDATE quota_configurations SET max_quota = 100, consumed_quota = 0 WHERE id = 1').run();
    scheduler = new SchedulerEngine(db);
    scheduler.pause(); // Manual control for deterministic testing
  });

  it('8. computes Priority Score = 0.6*Urgency + 0.4*Importance and classifies tiers', () => {
    const score = calculatePriorityScore(80, 90, 0.6, 0.4); // 48 + 36 = 84
    expect(score).toBeCloseTo(84, 5);
    expect(classifyPriority(score)).toBe('High');
    expect(classifyPriority(55)).toBe('Medium');
    expect(classifyPriority(25)).toBe('Low');
  });

  it('9. breaks equal priority score ties using FIFO (earliest queued_at first)', () => {
    // Same agent, same urgency => identical priority score
    const first = recordIncomingRequest(db, {
      agentId: 'agent-support',
      requestType: 'first.req',
      urgencyScore: 60,
      quotaCost: 10,
      timestamp: 1000,
    });
    const second = recordIncomingRequest(db, {
      agentId: 'agent-support',
      requestType: 'second.req',
      urgencyScore: 60,
      quotaCost: 10,
      timestamp: 2000,
    });

    const res1 = scheduler.processNextRequest();
    expect(res1.processed).toBe(true);
    expect(res1.requestId).toBe(first.id);

    const res2 = scheduler.processNextRequest();
    expect(res2.processed).toBe(true);
    expect(res2.requestId).toBe(second.id);
  });

  it('10. defers requests when remaining quota is insufficient and preserves them', () => {
    db.prepare('UPDATE quota_configurations SET max_quota = 10, consumed_quota = 5 WHERE id = 1').run();
    const bigReq = recordIncomingRequest(db, {
      agentId: 'agent-triage',
      requestType: 'heavy.infer',
      urgencyScore: 95,
      quotaCost: 20,
      timestamp: 1000,
    });

    const res = scheduler.processNextRequest();
    expect(res.action).toBe('Deferred');
    expect(res.remainingQuota).toBe(5);

    const stored = db.prepare('SELECT * FROM api_requests WHERE id = ?').get(bigReq.id);
    expect(stored).toBeDefined();
    expect(stored.processing_status).toBe('Deferred');

    // Increasing max_quota and resuming re-queues the deferred request
    db.prepare('UPDATE quota_configurations SET max_quota = 50 WHERE id = 1').run();
    const resumed = scheduler.resumeDeferredIfQuotaAvailable();
    expect(resumed).toBe(1);
    const requeued = db.prepare('SELECT * FROM api_requests WHERE id = ?').get(bigReq.id);
    expect(requeued.processing_status).toBe('Queued');
  });

  it('11. prevents duplicate quota deduction for the same request ID', () => {
    const req = recordIncomingRequest(db, {
      agentId: 'agent-triage',
      requestType: 'once.only',
      urgencyScore: 90,
      quotaCost: 15,
      timestamp: 1000,
    });

    const firstPass = scheduler.processNextRequest(req.id);
    expect(firstPass.action).toBe('Completed');
    expect(firstPass.remainingQuota).toBe(85);

    // Force status back to Queued to simulate a duplicate dispatch attempt
    db.prepare(`UPDATE api_requests SET processing_status = 'Queued' WHERE id = ?`).run(req.id);
    const secondPass = scheduler.processNextRequest(req.id);
    expect(secondPass.action).toBe('NoOp');
    expect(secondPass.remainingQuota).toBe(85); // Quota NOT deducted twice

    const quotaRow = db.prepare('SELECT consumed_quota FROM quota_configurations WHERE id = 1').get();
    expect(quotaRow.consumed_quota).toBe(15);
  });

  it('12. handles simultaneous competing requests atomically without negative quota', () => {
    // Remaining quota = 25; three competing requests each cost 10
    db.prepare('UPDATE quota_configurations SET max_quota = 25, consumed_quota = 0 WHERE id = 1').run();

    const low = recordIncomingRequest(db, {
      agentId: 'agent-archiver', // importance 25
      requestType: 'low.task',
      urgencyScore: 20,
      quotaCost: 10,
      timestamp: 1000,
    });
    const high1 = recordIncomingRequest(db, {
      agentId: 'agent-triage', // importance 95
      requestType: 'high.task.1',
      urgencyScore: 90,
      quotaCost: 10,
      timestamp: 1001,
    });
    const high2 = recordIncomingRequest(db, {
      agentId: 'agent-fraud', // importance 85
      requestType: 'high.task.2',
      urgencyScore: 85,
      quotaCost: 10,
      timestamp: 1002,
    });

    const r1 = scheduler.processNextRequest();
    const r2 = scheduler.processNextRequest();
    const r3 = scheduler.processNextRequest();

    expect(r1.requestId).toBe(high1.id);
    expect(r1.action).toBe('Completed');
    expect(r2.requestId).toBe(high2.id);
    expect(r2.action).toBe('Completed');
    expect(r3.requestId).toBe(low.id);
    expect(r3.action).toBe('Deferred');

    const quotaRow = db.prepare('SELECT max_quota, consumed_quota FROM quota_configurations WHERE id = 1').get();
    expect(quotaRow.consumed_quota).toBe(20);
    expect(quotaRow.max_quota - quotaRow.consumed_quota).toBeGreaterThanOrEqual(0);
  });
});
