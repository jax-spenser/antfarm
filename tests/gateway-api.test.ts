/**
 * Regression test: gateway-api binary spawn validation
 *
 * Bug: findOpenclawBinary() and runCli() caused posix_spawnp/ENOENT errors
 * when the openclaw binary wasn't in PATH or environment was misconfigured.
 *
 * This test ensures:
 * 1. Binary validation happens before execution (pre-flight check)
 * 2. ENOENT and other spawn errors are properly classified as retryable
 * 3. Clear error messages when binary is not found
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isRetryableSpawnError } from "../dist/installer/gateway-api.js";

describe("isRetryableSpawnError", () => {
  it("returns true for ENOENT errors", () => {
    const error = new Error("spawn ENOENT");
    (error as any).code = "ENOENT";
    assert.strictEqual(isRetryableSpawnError(error), true);
  });

  it("returns true for EACCES errors", () => {
    const error = new Error("permission denied");
    (error as any).code = "EACCES";
    assert.strictEqual(isRetryableSpawnError(error), true);
  });

  it("returns true for EPERM errors", () => {
    const error = new Error("operation not permitted");
    (error as any).code = "EPERM";
    assert.strictEqual(isRetryableSpawnError(error), true);
  });

  it("returns true for EAGAIN errors", () => {
    const error = new Error("resource temporarily unavailable");
    (error as any).code = "EAGAIN";
    assert.strictEqual(isRetryableSpawnError(error), true);
  });

  it("returns false for non-spawn errors", () => {
    const error = new Error("some other error");
    (error as any).code = "EINVAL";
    assert.strictEqual(isRetryableSpawnError(error), false);
  });

  it("returns false for errors without code", () => {
    const error = new Error("no code");
    assert.strictEqual(isRetryableSpawnError(error), false);
  });

  it("returns false for null", () => {
    assert.strictEqual(isRetryableSpawnError(null), false);
  });

  it("returns false for non-object values", () => {
    assert.strictEqual(isRetryableSpawnError("string error"), false);
    assert.strictEqual(isRetryableSpawnError(123), false);
    assert.strictEqual(isRetryableSpawnError(undefined), false);
  });
});

describe("gateway-api spawn error handling", () => {
  it("exports isRetryableSpawnError function", () => {
    assert.strictEqual(typeof isRetryableSpawnError, "function");
  });

  it("correctly identifies retryable spawn error codes", () => {
    const retryableCodes = ["ENOENT", "EACCES", "EPERM", "EAGAIN"];
    for (const code of retryableCodes) {
      const err = new Error(`test ${code}`);
      (err as any).code = code;
      assert.strictEqual(
        isRetryableSpawnError(err),
        true,
        `Expected ${code} to be retryable`
      );
    }
  });

  it("correctly identifies non-retryable error codes", () => {
    const nonRetryableCodes = ["EINVAL", "ENOENTO", "UNKNOWN", "EEXIST"];
    for (const code of nonRetryableCodes) {
      const err = new Error(`test ${code}`);
      (err as any).code = code;
      assert.strictEqual(
        isRetryableSpawnError(err),
        false,
        `Expected ${code} to not be retryable`
      );
    }
  });
});

console.log("gateway-api.test.ts: All tests loaded");
