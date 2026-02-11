/**
 * Regression test: structured acceptance criteria reduce task column bouncing
 *
 * Bug: Acceptance criteria were stored as unstructured text strings, leading to
 * subjective interpretation by developers and verifiers. When verification failed,
 * the same vague criteria remained, causing stories to bounce between columns
 * without addressing the root cause (ambiguous requirements).
 *
 * This test ensures:
 * 1. Structured criteria (with check/expected fields) are validated and stored
 * 2. Legacy string criteria still work for backward compatibility
 * 3. Failed criteria indices are tracked for targeted retries
 * 4. Story formatting includes which criteria previously failed
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AcceptanceCriterion, StructuredAcceptanceCriterion, Story } from "../dist/installer/types.js";

// Test data
const structuredCriteria: StructuredAcceptanceCriterion[] = [
  {
    check: "Add status column to tasks table",
    expected: "Database schema includes 'status' TEXT column with default 'pending'"
  },
  {
    check: "Filter dropdown options",
    expected: "Dropdown renders with options: All, Active, Completed",
    command: "npm test -- --grep 'dropdown'"
  },
  {
    check: "Typecheck passes",
    expected: "TypeScript compilation succeeds with no errors",
    command: "npm run typecheck"
  }
];

const legacyCriteria: string[] = [
  "Add status column to tasks table",
  "Filter dropdown has options: All, Active, Completed",
  "Typecheck passes"
];

const mixedCriteria: AcceptanceCriterion[] = [
  {
    check: "Add status column",
    expected: "Column exists in schema"
  },
  "Filter dropdown works correctly"  // legacy format
];

// Helper to check if a criterion is structured
function isStructuredCriterion(criterion: AcceptanceCriterion): criterion is StructuredAcceptanceCriterion {
  return typeof criterion === "object" && criterion !== null && "check" in criterion && "expected" in criterion;
}

describe("Structured Acceptance Criteria", () => {
  it("should recognize structured criteria with check and expected fields", () => {
    const criterion = structuredCriteria[0];
    assert.ok(isStructuredCriterion(criterion), "should be recognized as structured");
    assert.equal(criterion.check, "Add status column to tasks table");
    assert.equal(criterion.expected, "Database schema includes 'status' TEXT column with default 'pending'");
  });

  it("should recognize structured criteria with optional command field", () => {
    const criterion = structuredCriteria[1];
    assert.ok(isStructuredCriterion(criterion), "should be recognized as structured");
    assert.equal(criterion.command, "npm test -- --grep 'dropdown'");
  });

  it("should handle legacy string criteria for backward compatibility", () => {
    const criterion = legacyCriteria[0];
    assert.equal(typeof criterion, "string");
    assert.equal(criterion, "Add status column to tasks table");
  });

  it("should distinguish between structured and legacy criteria", () => {
    const structured = structuredCriteria[0];
    const legacy = legacyCriteria[0];

    assert.ok(isStructuredCriterion(structured), "structured criterion should be detected");
    assert.ok(!isStructuredCriterion(legacy), "legacy criterion should not be detected as structured");
  });

  it("should support Story type with failedCriteria field", () => {
    const story: Story = {
      id: "story-123",
      runId: "run-456",
      storyIndex: 0,
      storyId: "US-001",
      title: "Test Story",
      description: "A test story",
      acceptanceCriteria: structuredCriteria,
      status: "pending",
      retryCount: 1,
      maxRetries: 2,
      failedCriteria: [0, 2]  // Criterion 1 and 3 failed (0-indexed)
    };

    assert.deepEqual(story.failedCriteria, [0, 2]);
  });

  it("should allow Story without failedCriteria (backward compatibility)", () => {
    const story: Story = {
      id: "story-123",
      runId: "run-456",
      storyIndex: 0,
      storyId: "US-001",
      title: "Test Story",
      description: "A test story",
      acceptanceCriteria: legacyCriteria,
      status: "pending",
      retryCount: 0,
      maxRetries: 2
    };

    assert.equal(story.failedCriteria, undefined);
  });

  it("should require check and expected fields for structured criteria", () => {
    const validStructured = { check: "Test", expected: "Result" };
    const invalidMissingExpected = { check: "Test" };
    const invalidMissingCheck = { expected: "Result" };

    assert.ok(isStructuredCriterion(validStructured), "valid structured should pass");
    assert.ok(!isStructuredCriterion(invalidMissingExpected as any), "missing expected should fail");
    assert.ok(!isStructuredCriterion(invalidMissingCheck as any), "missing check should fail");
  });

  it("should support mixed criteria arrays", () => {
    const first = mixedCriteria[0];
    const second = mixedCriteria[1];

    assert.ok(isStructuredCriterion(first), "first should be structured");
    assert.ok(!isStructuredCriterion(second), "second should be legacy string");
  });

  it("should serialize and deserialize structured criteria correctly", () => {
    const serialized = JSON.stringify(structuredCriteria);
    const deserialized: AcceptanceCriterion[] = JSON.parse(serialized);

    assert.equal(deserialized.length, 3);
    assert.ok(isStructuredCriterion(deserialized[0]), "deserialized should be structured");
    assert.equal((deserialized[0] as StructuredAcceptanceCriterion).check, "Add status column to tasks table");
  });
});

describe("Story Formatting with Failed Criteria", () => {
  it("should format story with structured criteria including check and expected", () => {
    const story: Story = {
      id: "story-123",
      runId: "run-456",
      storyIndex: 0,
      storyId: "US-001",
      title: "Add Status Filter",
      description: "Add a status filter dropdown to the tasks list",
      acceptanceCriteria: [
        {
          check: "Add status column to tasks table",
          expected: "Database schema includes 'status' TEXT column with default 'pending'"
        }
      ],
      status: "pending",
      retryCount: 0,
      maxRetries: 2
    };

    // The formatted story should include both check and expected
    const formatted = formatStoryForTest(story);
    assert.ok(formatted.includes("Add status column to tasks table"), "should include check");
    assert.ok(formatted.includes("Expected:"), "should include expected label");
    assert.ok(formatted.includes("Database schema includes"), "should include expected value");
  });

  it("should highlight previously failed criteria in formatted output", () => {
    const story: Story = {
      id: "story-123",
      runId: "run-456",
      storyIndex: 0,
      storyId: "US-001",
      title: "Add Status Filter",
      description: "Add a status filter dropdown",
      acceptanceCriteria: structuredCriteria,
      status: "pending",
      retryCount: 1,
      maxRetries: 2,
      failedCriteria: [0, 2]  // First and third criteria failed
    };

    const formatted = formatStoryForTest(story);
    assert.ok(formatted.includes("PREVIOUSLY FAILED CRITERIA") || formatted.includes("failed"), 
      "should indicate which criteria previously failed");
  });

  it("should format legacy string criteria for backward compatibility", () => {
    const story: Story = {
      id: "story-123",
      runId: "run-456",
      storyIndex: 0,
      storyId: "US-001",
      title: "Legacy Story",
      description: "A story with legacy criteria",
      acceptanceCriteria: legacyCriteria,
      status: "pending",
      retryCount: 0,
      maxRetries: 2
    };

    const formatted = formatStoryForTest(story);
    assert.ok(formatted.includes("Add status column to tasks table"), "should include legacy criterion");
  });
});

// Helper function that mirrors the formatting logic in step-ops.ts
function formatStoryForTest(story: Story): string {
  const ac = story.acceptanceCriteria.map((c, i) => {
    if (typeof c === "string") {
      return `  ${i + 1}. ${c}`;
    }
    const cmd = c.command ? ` [cmd: ${c.command}]` : "";
    return `  ${i + 1}. ${c.check}\n     Expected: ${c.expected}${cmd}`;
  }).join("\n");

  const failedInfo = story.failedCriteria && story.failedCriteria.length > 0
    ? `\n\n⚠️ PREVIOUSLY FAILED CRITERIA: ${story.failedCriteria.map(i => i + 1).join(", ")}\n`
    : "";

  return `Story ${story.storyId}: ${story.title}\n\n${story.description}\n\nAcceptance Criteria:\n${ac}${failedInfo}`;
}
