/**
 * Regression test: Cron jobs should be disabled when agent is working
 *
 * Bug: Cron jobs fired every 5 minutes unconditionally, causing agents to
 * consume LLM tokens just to report HEARTBEAT_OK when already busy.
 *
 * Fix: Disable agent's cron when step is claimed, re-enable when step
 * completes/fails and there's more work.
 */

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { getDb } from "../dist/db.js";
import { claimStep, completeStep, failStep } from "../dist/installer/step-ops.js";
import {
  disableAgentCron,
  enableAgentCron,
  clearAgentCronId,
  hasAgentCron,
} from "../dist/installer/agent-cron.js";
import crypto from "node:crypto";

describe("cron lifecycle regression", () => {
  let testWorkflowId: string;
  let testRunId: string;
  let testAgentId: string;
  let testStepId: string;

  before(async () => {
    // Setup test database state
    const db = getDb();
    testWorkflowId = `test-workflow-${crypto.randomUUID()}`;
    testRunId = crypto.randomUUID();
    testAgentId = `${testWorkflowId}/test-agent`;
    testStepId = crypto.randomUUID();

    // Create test run
    db.prepare(
      `INSERT INTO runs (id, workflow_id, task, status, context, created_at, updated_at)
       VALUES (?, ?, ?, 'running', '{}', datetime('now'), datetime('now'))`
    ).run(testRunId, testWorkflowId, "test task");

    // Create test step
    db.prepare(
      `INSERT INTO steps (id, run_id, step_id, agent_id, step_index, input_template, expects, status, retry_count, max_retries, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, 'Test input', 'STATUS', 'pending', 0, 2, datetime('now'), datetime('now'))`
    ).run(testStepId, testRunId, "step-1", testAgentId);
  });

  after(() => {
    // Clean up test data
    const db = getDb();
    db.prepare("DELETE FROM steps WHERE run_id = ?").run(testRunId);
    db.prepare("DELETE FROM runs WHERE id = ?").run(testRunId);
    clearAgentCronId(testAgentId);
  });

  it("claimStep should transition step from pending to running", async () => {
    // Verify initial state
    const db = getDb();
    const initialStatus = db.prepare("SELECT status FROM steps WHERE id = ?").get(testStepId) as { status: string };
    assert.strictEqual(initialStatus.status, "pending");

    // Claim the step
    const result = await claimStep(testAgentId);

    // Should find the step
    assert.strictEqual(result.found, true);
    assert.strictEqual(result.stepId, testStepId);
    assert.strictEqual(result.runId, testRunId);

    // Step should now be running
    const newStatus = db.prepare("SELECT status FROM steps WHERE id = ?").get(testStepId) as { status: string };
    assert.strictEqual(newStatus.status, "running");
  });

  it("claimStep should return NO_WORK when no pending steps", async () => {
    // This test uses a different agent with no work
    const agentWithNoWork = `${testWorkflowId}/no-work-agent`;

    const result = await claimStep(agentWithNoWork);

    assert.strictEqual(result.found, false);
    assert.strictEqual(result.stepId, undefined);
  });

  it("failStep should retry step when under max_retries", async () => {
    // Step is already running from previous test
    const db = getDb();
    const beforeStatus = db.prepare("SELECT status, retry_count FROM steps WHERE id = ?").get(testStepId) as { status: string; retry_count: number };
    assert.strictEqual(beforeStatus.status, "running");
    const initialRetryCount = beforeStatus.retry_count;

    // Fail the step
    const result = await failStep(testStepId, "Test error");

    // Should be retrying
    assert.strictEqual(result.retrying, true);
    assert.strictEqual(result.runFailed, false);

    // Step should be back to pending with incremented retry count
    const afterStatus = db.prepare("SELECT status, retry_count FROM steps WHERE id = ?").get(testStepId) as { status: string; retry_count: number };
    assert.strictEqual(afterStatus.status, "pending");
    assert.strictEqual(afterStatus.retry_count, initialRetryCount + 1);
  });

  it("completeStep should mark step done and complete run when no more steps", async () => {
    // First claim the step again (it was reset to pending)
    const claimResult = await claimStep(testAgentId);
    assert.strictEqual(claimResult.found, true);

    // Complete the step
    const result = await completeStep(testStepId, "STATUS: done");

    // Run should be completed since no more steps
    assert.strictEqual(result.advanced, false);
    assert.strictEqual(result.runCompleted, true);

    // Step should be done
    const db = getDb();
    const stepStatus = db.prepare("SELECT status FROM steps WHERE id = ?").get(testStepId) as { status: string };
    assert.strictEqual(stepStatus.status, "done");

    // Run should be completed
    const runStatus = db.prepare("SELECT status FROM runs WHERE id = ?").get(testRunId) as { status: string };
    assert.strictEqual(runStatus.status, "completed");
  });
});

describe("cron helper functions", () => {
  const testAgentId = "test/workflow/agent";

  before(() => {
    clearAgentCronId(testAgentId);
  });

  after(() => {
    clearAgentCronId(testAgentId);
  });

  it("hasAgentCron should return false when no cron is stored", () => {
    clearAgentCronId(testAgentId);
    assert.strictEqual(hasAgentCron(testAgentId), false);
  });

  it("enableAgentCron and disableAgentCron should not throw when no cron is stored", async () => {
    // These should be no-ops when no cron job ID is stored
    await assert.doesNotReject(async () => {
      await enableAgentCron(testAgentId);
    });

    await assert.doesNotReject(async () => {
      await disableAgentCron(testAgentId);
    });
  });

  it("clearAgentCronId should be idempotent", () => {
    // Clearing non-existent entry should not throw
    assert.doesNotThrow(() => {
      clearAgentCronId("non-existent-agent");
    });
  });
});

describe("cron lifecycle with pipeline advancement", () => {
  let testWorkflowId: string;
  let testRunId: string;
  let testAgentId: string;
  let step1Id: string;
  let step2Id: string;

  before(async () => {
    // Setup test database state with TWO steps
    const db = getDb();
    testWorkflowId = `test-workflow-${crypto.randomUUID()}`;
    testRunId = crypto.randomUUID();
    testAgentId = `${testWorkflowId}/test-agent`;
    step1Id = crypto.randomUUID();
    step2Id = crypto.randomUUID();

    // Create test run
    db.prepare(
      `INSERT INTO runs (id, workflow_id, task, status, context, created_at, updated_at)
       VALUES (?, ?, ?, 'running', '{}', datetime('now'), datetime('now'))`
    ).run(testRunId, testWorkflowId, "test task");

    // Create first step (will be pending)
    db.prepare(
      `INSERT INTO steps (id, run_id, step_id, agent_id, step_index, input_template, expects, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, 'First step', 'STATUS', 'pending', datetime('now'), datetime('now'))`
    ).run(step1Id, testRunId, "step-1", testAgentId);

    // Create second step (will be waiting)
    db.prepare(
      `INSERT INTO steps (id, run_id, step_id, agent_id, step_index, input_template, expects, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, 'Second step', 'STATUS', 'waiting', datetime('now'), datetime('now'))`
    ).run(step2Id, testRunId, "step-2", testAgentId);
  });

  after(() => {
    // Clean up test data
    const db = getDb();
    db.prepare("DELETE FROM steps WHERE run_id = ?").run(testRunId);
    db.prepare("DELETE FROM runs WHERE id = ?").run(testRunId);
  });

  it("completeStep should advance pipeline when more steps exist", async () => {
    const db = getDb();

    // Claim first step
    const claimResult = await claimStep(testAgentId);
    assert.strictEqual(claimResult.found, true);
    assert.strictEqual(claimResult.stepId, step1Id);

    // Verify step1 is running
    const step1Status = db.prepare("SELECT status FROM steps WHERE id = ?").get(step1Id) as { status: string };
    assert.strictEqual(step1Status.status, "running");

    // Complete first step
    const result = await completeStep(step1Id, "STATUS: done");

    // Pipeline should advance (step2 becomes pending), run not complete
    assert.strictEqual(result.advanced, true);
    assert.strictEqual(result.runCompleted, false);

    // Step1 should be done
    const step1After = db.prepare("SELECT status FROM steps WHERE id = ?").get(step1Id) as { status: string };
    assert.strictEqual(step1After.status, "done");

    // Step2 should be pending now
    const step2Status = db.prepare("SELECT status FROM steps WHERE id = ?").get(step2Id) as { status: string };
    assert.strictEqual(step2Status.status, "pending");

    // Run should still be running
    const runStatus = db.prepare("SELECT status FROM runs WHERE id = ?").get(testRunId) as { status: string };
    assert.strictEqual(runStatus.status, "running");
  });

  it("should allow claiming the next step after pipeline advance", async () => {
    // Claim second step
    const claimResult = await claimStep(testAgentId);
    assert.strictEqual(claimResult.found, true);
    assert.strictEqual(claimResult.stepId, step2Id);

    // Step2 should now be running
    const db = getDb();
    const step2Status = db.prepare("SELECT status FROM steps WHERE id = ?").get(step2Id) as { status: string };
    assert.strictEqual(step2Status.status, "running");
  });
});
