// Optional secrets that `wrangler types` can't see because they are not in
// .dev.vars by default. Both Env interfaces are extended because the
// generated global Env doesn't extend Cloudflare.Env.
interface OptionalSecrets {
  // Write-scoped token for fixes. Without it every approved fix is a dry run.
  FIX_API_TOKEN?: string;
}
declare namespace Cloudflare {
  interface Env extends OptionalSecrets {}
}
interface Env extends OptionalSecrets {}
