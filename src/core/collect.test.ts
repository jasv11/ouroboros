import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeQueues, summarizeWorkers, type Names } from "./collect.ts";

const names: Names = {
  dos: new Map(),
  d1: new Map(),
  queues: new Map([
    ["q1", { name: "jobs", consumer: "worker-a", producers: ["worker-a"] }]
  ]),
  hosts: new Map([["worker-a", ["worker-a.acme.workers.dev"]]])
};

test("counts queue writes apart from other operations", () => {
  const [q] = summarizeQueues(
    {
      qOps: [
        {
          dimensions: { queueId: "q1", actionType: "WriteMessage" },
          sum: { billableOperations: 10 }
        },
        {
          dimensions: { queueId: "q1", actionType: "ReadMessage" },
          sum: { billableOperations: 10 }
        }
      ],
      qBacklog: [{ dimensions: { queueId: "q1" }, avg: { messages: 3 } }]
    },
    names
  );
  assert.deepEqual(q, {
    queueId: "q1",
    queueName: "jobs",
    writes: 10,
    operations: 20,
    backlog: 3,
    consumer: "worker-a",
    producers: ["worker-a"]
  });
});

test("keeps only subrequests a Worker sends to its own hostname", () => {
  const ws = summarizeWorkers(
    {
      sub: [
        {
          dimensions: {
            scriptName: "worker-a",
            hostname: "Worker-A.acme.workers.dev"
          },
          sum: { subrequests: 40 }
        },
        {
          dimensions: {
            scriptName: "worker-a",
            hostname: "api.cloudflare.com"
          },
          sum: { subrequests: 99 }
        },
        {
          // another Worker calling worker-a is a normal service call
          dimensions: {
            scriptName: "worker-b",
            hostname: "worker-a.acme.workers.dev"
          },
          sum: { subrequests: 7 }
        }
      ],
      inv: [
        {
          dimensions: { scriptName: "worker-a" },
          sum: { requests: 41, cpuTimeUs: 500 }
        }
      ]
    },
    names
  );
  assert.deepEqual(ws, [
    {
      script: "worker-a",
      requests: 41,
      cpuTimeUs: 500,
      selfSubrequests: 40,
      selfHosts: ["worker-a.acme.workers.dev"]
    }
  ]);
});
