/**
 * The makers' own servers: for a product name, the registry entries that its maker publishes.
 *
 * Why a list by hand: a list by GitHub stars hides them. A hosted server often names no repository, so it has no
 * count: on 2026-12-16 com.notion/mcp and app.linear/linear were not on the pages for Notion and Linear, and a
 * search for "linear" by stars gave servers for linear algebra. The registry checks who owns a namespace (a domain
 * or a GitHub account), but not that the owner makes the product that the entry names: com.discordservers is not
 * Discord. So each entry here was read by a person: its namespace is the domain or the GitHub organization of the
 * maker. "Official" says who publishes the server. It does not say that the server is better.
 */
export interface Official {
  /** The product, as its maker writes it. */
  brand: string;
  /** Words of a search that name the product, in lower case. */
  words: string[];
  /** Registry names, the main server first. */
  names: string[];
}

export const OFFICIAL: Official[] = [
  { brand: 'Airtable', words: ['airtable'], names: ['com.airtable/mcp'] },
  { brand: 'Alpha Vantage', words: ['alpha vantage', 'alphavantage'], names: ['io.github.alphavantage/alpha_vantage_mcp'] },
  { brand: 'Apify', words: ['apify'], names: ['com.apify/apify-mcp-server'] },
  { brand: 'Atlassian', words: ['atlassian', 'jira', 'confluence'], names: ['com.atlassian/atlassian-mcp-server'] },
  { brand: 'AWS', words: ['aws', 'amazon web services'], names: ['io.github.aws/aws-mcp'] },
  { brand: 'Brave Search', words: ['brave', 'brave search'], names: ['io.github.brave/brave-search-mcp-server'] },
  { brand: 'Browserbase', words: ['browserbase'], names: ['io.github.browserbase/mcp-server-browserbase'] },
  { brand: 'Canva', words: ['canva'], names: ['com.canva.mcp/mcp'] },
  { brand: 'ClickHouse', words: ['clickhouse'], names: ['io.github.ClickHouse/mcp-clickhouse'] },
  { brand: 'Cloudflare', words: ['cloudflare'], names: ['com.cloudflare.mcp/mcp'] },
  { brand: 'Context7', words: ['context7'], names: ['io.github.upstash/context7'] },
  { brand: 'Exa', words: ['exa'], names: ['ai.exa/exa'] },
  { brand: 'Figma', words: ['figma'], names: ['com.figma.mcp/mcp'] },
  { brand: 'Firecrawl', words: ['firecrawl'], names: ['io.github.firecrawl/firecrawl-mcp-server'] },
  { brand: 'GitHub', words: ['github'], names: ['io.github.github/github-mcp-server'] },
  { brand: 'GitLab', words: ['gitlab'], names: ['com.gitlab/mcp'] },
  { brand: 'Google Maps', words: ['google maps'], names: ['com.googleapis.mapstools/mcp'] },
  { brand: 'Grafana', words: ['grafana'], names: ['io.github.grafana/mcp-grafana'] },
  { brand: 'Hugging Face', words: ['hugging face', 'huggingface'], names: ['co.huggingface/hf-mcp-server'] },
  { brand: 'Linear', words: ['linear'], names: ['app.linear/linear'] },
  { brand: 'Mapbox', words: ['mapbox'], names: ['io.github.mapbox/mcp-server'] },
  { brand: 'Microsoft Learn', words: ['microsoft learn'], names: ['com.microsoft/microsoft-learn-mcp'] },
  { brand: 'monday.com', words: ['monday.com', 'monday'], names: ['com.monday/monday.com'] },
  { brand: 'MongoDB', words: ['mongodb', 'mongo'], names: ['io.github.mongodb-js/mongodb-mcp-server'] },
  { brand: 'Neon', words: ['neon'], names: ['com.neon/mcp'] },
  { brand: 'Notion', words: ['notion'], names: ['com.notion/mcp'] },
  { brand: 'PayPal', words: ['paypal'], names: ['com.paypal.mcp/mcp'] },
  { brand: 'Perplexity', words: ['perplexity'], names: ['ai.perplexity/mcp-server'] },
  { brand: 'Playwright', words: ['playwright'], names: ['io.github.microsoft/playwright-mcp'] },
  { brand: 'PostHog', words: ['posthog'], names: ['com.posthog/mcp'] },
  { brand: 'Prisma', words: ['prisma'], names: ['io.prisma/mcp'] },
  { brand: 'Redis', words: ['redis'], names: ['io.github.redis/mcp-redis'] },
  { brand: 'Resend', words: ['resend'], names: ['com.resend/mcp'] },
  { brand: 'Sentry', words: ['sentry'], names: ['io.github.getsentry/sentry-mcp'] },
  { brand: 'Stripe', words: ['stripe'], names: ['com.stripe/mcp'] },
  { brand: 'Supabase', words: ['supabase'], names: ['com.supabase/mcp'] },
  { brand: 'Tavily', words: ['tavily'], names: ['io.github.tavily-ai/tavily-mcp'] },
  { brand: 'Terraform', words: ['terraform', 'hashicorp'], names: ['io.github.hashicorp/terraform-mcp-server'] },
  { brand: 'Vercel', words: ['vercel'], names: ['com.vercel/vercel-mcp'] },
  { brand: 'Webflow', words: ['webflow'], names: ['com.webflow/mcp'] },
  { brand: 'Wix', words: ['wix'], names: ['com.wix/mcp'] },
  { brand: 'Zapier', words: ['zapier'], names: ['com.zapier/mcp'] }
];

const byName = new Map(OFFICIAL.flatMap((o) => o.names.map((n) => [n, o.brand] as const)));
/** The product whose maker publishes this entry, or undefined. */
export const officialBrand = (name: string): string | undefined => byName.get(name);

/** The makers that a search names, at most three: "linear issues" names Linear, "nonlinear" does not. */
export function officialFor(query: string | undefined | null): Official[] {
  const q = ` ${(query ?? '').toLowerCase().split(/[^\p{L}\p{N}.]+/u).filter(Boolean).join(' ')} `;
  return OFFICIAL.filter((o) => o.words.some((w) => q.includes(` ${w} `))).slice(0, 3);
}
