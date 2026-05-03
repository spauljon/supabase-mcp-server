import { createServer } from "node:http";
import { createClient, SupabaseClient } from "@supabase/supabase-js";

// ─── Configuration ────────────────────────────────────────────────────────────

const PORT = Number(process.env.MCP_PORT ?? "3000");
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;

if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
  console.error(
    "Error: SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY environment variables are required."
  );
  process.exit(1);
}

// ─── Types ────────────────────────────────────────────────────────────────────

interface JSONRPCRequest {
  jsonrpc: "2.0";
  method: string;
  params?: Record<string, unknown>;
  id: string | number;
}

interface JSONRPCResponse {
  jsonrpc: "2.0";
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
  id: string | number;
}

interface ResearchResult {
  id: number;
  query: string;
  sources: unknown;
  analysis: unknown;
  report: string | null;
  created_at: string;
}

// ─── Supabase Client ──────────────────────────────────────────────────────────

let supabase: SupabaseClient;

async function initSupabase(): Promise<void> {
  supabase = createClient(SUPABASE_URL as string, SUPABASE_PUBLISHABLE_KEY as string);

  // Test the connection
  const { error } = await supabase.from("research_results").select("id").limit(1);
  if (error) {
    throw new Error(
      `Failed to connect to Supabase: ${error.message}. ` +
      `Make sure the 'research_results' table exists and your credentials are correct.`
    );
  }

  console.log("[supabase-mcp] Connected to Supabase");
}

// ─── Tool Handlers ────────────────────────────────────────────────────────────

async function findResearchResult(params: unknown): Promise<ResearchResult | null> {
  const query = (params as Record<string, unknown>).query as string;
  if (!query) throw new Error("Missing required parameter: query");

  const { data, error } = await supabase
    .from("research_results")
    .select()
    .eq("query", query)
    .maybeSingle();

  if (error) throw new Error(`Failed to find research result: ${error.message}`);
  return data as ResearchResult | null;
}

async function insertResearchResult(params: unknown): Promise<ResearchResult> {
  const p = params as Record<string, unknown>;
  const query = p.query as string;
  const sources = p.sources;
  const analysis = p.analysis;
  const report = p.report as string;

  if (!query || !sources || !analysis || !report) {
    throw new Error("Missing required parameters: query, sources, analysis, report");
  }

  const { data, error } = await supabase
    .from("research_results")
    .upsert({ query, sources, analysis, report }, { onConflict: "query" })
    .select();

  if (error) {
    throw new Error(`Failed to insert research result: ${error.message}`);
  }

  if (!data || data.length === 0) {
    throw new Error("Upsert succeeded but no row was returned");
  }

  return data[0] as ResearchResult;
}

/**
 * Query research results from the database.
 * Optionally filter by query substring and limit results.
 */
async function queryResearchResults(params: unknown): Promise<ResearchResult[]> {
  const p = params as Record<string, unknown>;
  const limit = (p.limit as number) ?? 10;
  const queryFilter = p.queryFilter as string | undefined;
  const orderBy = (p.orderBy as "recent" | "oldest") ?? "recent";

  let query = supabase.from("research_results").select();

  if (queryFilter) {
    query = query.ilike("query", `%${queryFilter}%`);
  }

  if (orderBy === "recent") {
    query = query.order("created_at", { ascending: false });
  } else {
    query = query.order("created_at", { ascending: true });
  }

  const { data, error } = await query.limit(limit);

  if (error) {
    throw new Error(`Failed to query research results: ${error.message}`);
  }

  return (data ?? []) as ResearchResult[];
}

// ─── JSONRPC Dispatcher ────────────────────────────────────────────────────────

async function handleRequest(req: JSONRPCRequest): Promise<JSONRPCResponse> {
  try {
    switch (req.method) {
      case "find_research_result":
        return {
          jsonrpc: "2.0",
          result: await findResearchResult(req.params ?? {}),
          id: req.id,
        };

      case "insert_research_result":
        return {
          jsonrpc: "2.0",
          result: await insertResearchResult(req.params ?? {}),
          id: req.id,
        };

      case "query_research_results":
        return {
          jsonrpc: "2.0",
          result: await queryResearchResults(req.params ?? {}),
          id: req.id,
        };

      default:
        return {
          jsonrpc: "2.0",
          error: {
            code: -32601,
            message: `Method not found: ${req.method}`,
          },
          id: req.id,
        };
    }
  } catch (err) {
    return {
      jsonrpc: "2.0",
      error: {
        code: -32603,
        message: err instanceof Error ? err.message : String(err),
      },
      id: req.id,
    };
  }
}

// ─── HTTP Server ──────────────────────────────────────────────────────────────

const server = createServer(async (req, res) => {
  // CORS headers for broad compatibility
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.writeHead(200);
    res.end();
    return;
  }

  if (req.method !== "POST") {
    res.writeHead(405, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Method not allowed" }));
    return;
  }

  let body = "";
  req.on("data", (chunk) => {
    body += chunk.toString();
  });

  req.on("end", async () => {
    try {
      const jsonRpcReq = JSON.parse(body) as JSONRPCRequest;
      const response = await handleRequest(jsonRpcReq);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(response));
    } catch (err) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          error: "Invalid JSON or request format",
          detail: err instanceof Error ? err.message : String(err),
        })
      );
    }
  });
});

// ─── Startup ───────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  try {
    await initSupabase();

    server.listen(PORT, () => {
      console.log(`[supabase-mcp] Server listening on http://localhost:${PORT}`);
      console.log(
        `[supabase-mcp] Available methods: insert_research_result, query_research_results`
      );
    });

    // Graceful shutdown
    process.on("SIGTERM", () => {
      console.log("[supabase-mcp] Received SIGTERM, shutting down gracefully");
      server.close(() => {
        console.log("[supabase-mcp] Server closed");
        process.exit(0);
      });
    });
  } catch (err) {
    console.error("[supabase-mcp] Startup error:", err);
    process.exit(1);
  }
}

await main();
