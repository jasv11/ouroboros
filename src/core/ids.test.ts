import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isChatName,
  isMonitorName,
  monitorName,
  monitorOfChat,
  readOnlyTokenUrl
} from "./ids.ts";

test("monitor names are stable, secret-dependent and well-formed", async () => {
  const a = await monitorName("s1", "acc");
  assert.equal(a, await monitorName("s1", "acc"));
  assert.notEqual(a, await monitorName("s2", "acc"));
  assert.ok(isMonitorName(a));
});

test("rejects names that aren't ours", () => {
  assert.ok(isMonitorName("default"));
  assert.ok(!isMonitorName("../default"));
  assert.ok(!isMonitorName("ABC"));
  assert.ok(isChatName(`default--${"a".repeat(32)}`));
  assert.ok(!isChatName("default--x"));
  assert.equal(monitorOfChat(`default--${"a".repeat(32)}`), "default");
});

test("token link asks only for read permissions", () => {
  const url = new URL(readOnlyTokenUrl());
  const perms = JSON.parse(url.searchParams.get("permissionGroupKeys")!);
  assert.equal(url.searchParams.get("to"), "/:account/api-tokens");
  assert.ok(perms.every((p: { type: string }) => p.type === "read"));
});
