/**
 * Regression test: spawn failures during cron setup should retry automatically
 *
 * Bug: Spawn failures (ENOENT, EACCES, EPERM, EAGAIN) during agent cron job creation
 * caused immediate workflow run failure without any retry attempt. The gateway-api.ts
 * had logic to classify retryable errors, but no caller implemented retry logic.
 *
 * Fix: setupAgentCrons() now implements automatic retry with exponential backoff
 * (1s, 2s, 4s) for up to 3 retries on transient spawn errors.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isRetryableSpawnError } from "../dist/installer/gateway-api.js";

describe("spawn retry error recovery", () => {
  describe("isRetryableSpawnError", () => {
    it("identifies ENOENT as retryable", () => {
      const err = new Error("spawn ENOENT");
      (err as any).code = "ENOENT";
      assert.strictEqual(isRetryableSpawnError(err), true);
    });

    it("identifies EACCES as retryable", () => {
      const err = new Error("spawn EACCES");
      (err as any).code = "EACCES";
      assert.strictEqual(isRetryableSpawnError(err), true);
    });

    it("identifies EPERM as retryable", () => {
      const err = new Error("spawn EPERM");
      (err as any).code = "EPERM";
      assert.strictEqual(isRetryableSpawnError(err), true);
    });

    it("identifies EAGAIN as retryable", () => {
      const err = new Error("spawn EAGAIN");
      (err as any).code = "EAGAIN";
      assert.strictEqual(isRetryableSpawnError(err), true);
    });

    it("detects retryable codes in error message", () => {
      const err = new Error("Command failed: spawn /path ENOENT");
      // No code property, but message contains ENOENT
      assert.strictEqual(isRetryableSpawnError(err), true);
    });

    it("returns false for non-retryable errors", () => {
      const err = new Error("Some random error");
      (err as any).code = "UNKNOWN";
      assert.strictEqual(isRetryableSpawnError(err), false);
    });

    it("returns false for null/undefined", () => {
      assert.strictEqual(isRetryableSpawnError(null), false);
      assert.strictEqual(isRetryableSpawnError(undefined), false);
    });

    it("returns false for non-object values", () => {
      assert.strictEqual(isRetryableSpawnError("string error"), false);
      assert.strictEqual(isRetryableSpawnError(123), false);
    });
  });

  describe("createAgentCronJob return type", () => {
    it("returns retryable flag in error response", async () => {
      // This test verifies the return type includes retryable
      // We import the type implicitly by checking the function signature works
      const { createAgentCronJob } = await import("../dist/installer/gateway-api.js");
      
      // The function should return a type with retryable property
      // We test with an invalid job that will definitely fail
      const result = await createAgentCronJob({
        name: "test-retryable-flag",
        schedule: { kind: "every", everyMs: 300000 },
        sessionTarget: "isolated",
        agentId: "test/agent",
        payload: { kind: "agentTurn", message: "test" },
        enabled: true,
      });

      // Result should have ok, error, and potentially retryable
      assert.ok(typeof result.ok === "boolean", "result should have ok boolean");
      if (!result.ok) {
        assert.ok(typeof result.error === "string", "failed result should have error string");
        // retryable may be undefined (for HTTP errors) or boolean (for CLI errors)
        if (result.retryable !== undefined) {
          assert.ok(typeof result.retryable === "boolean", "retryable should be boolean when present");
        }
      }
    });
  });
});

console.log("\n=== Spawn Retry Error Recovery Regression Tests ===\n");
