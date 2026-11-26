import { getAgentByName, routeAgentRequest } from "agents";

export { Monitor } from "./monitor.ts";
export { Chat } from "./chat.ts";
export { ScanWorkflow, IncidentWorkflow } from "./workflows.ts";

export default {
  async fetch(request: Request, env: Env) {
    return (
      (await routeAgentRequest(request, env)) ||
      new Response("Not found", { status: 404 })
    );
  },

  // Every 5 minutes. The agents set no alarms of their own, so Ouroboros
  // can't turn into the kind of loop it looks for.
  async scheduled(_controller: ScheduledController, env: Env) {
    const monitor = await getAgentByName(env.Monitor, "default");
    await monitor.scan();
  }
} satisfies ExportedHandler<Env>;
