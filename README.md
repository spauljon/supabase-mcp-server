# Supabase MCP Server

An HTTP-based MCP (Model Context Protocol) server that exposes Supabase database operations.

## What this is

A simple Node.js HTTP server that speaks JSONRPC 2.0 and provides two operations:

- `insert_research_result` — store a research result (query, sources, analysis, report)
- `query_research_results` — retrieve stored results (with optional filtering and ordering)

The server is designed to be called by a research agent (or any other client) that wants to persist data to Supabase without needing to know about the database directly.

## Setup

```bash
npm install
export SUPABASE_URL=https://your-project.supabase.co
export SUPABASE_ANON_KEY=your-anon-key
npm start
```

The server will listen on `http://localhost:3000` (configurable via `MCP_PORT`).

## Usage

### insert_research_result

```bash
curl -X POST http://localhost:3000 \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc": "2.0",
    "method": "insert_research_result",
    "params": {
      "query": "the current state of AI agent frameworks",
      "sources": [{"url": "...", "title": "..."}],
      "analysis": {"themes": [...], "gaps": [...]},
      "report": "# Research Report\n..."
    },
    "id": 1
  }'
```

Returns:

```json
{
  "jsonrpc": "2.0",
  "result": {
    "id": 42,
    "query": "the current state of AI agent frameworks",
    "sources": [...],
    "analysis": {...},
    "report": "# Research Report\n...",
    "created_at": "2026-05-01T17:45:00Z"
  },
  "id": 1
}
```

### query_research_results

```bash
curl -X POST http://localhost:3000 \
  -H "Content-Type: application/json" \
  -d '{
    "jsonrpc": "2.0",
    "method": "query_research_results",
    "params": {
      "limit": 5,
      "queryFilter": "agent frameworks",
      "orderBy": "recent"
    },
    "id": 2
  }'
```

Returns:

```json
{
  "jsonrpc": "2.0",
  "result": [
    {
      "id": 42,
      "query": "the current state of AI agent frameworks",
      "sources": [...],
      "analysis": {...},
      "report": "...",
      "created_at": "2026-05-01T17:45:00Z"
    }
  ],
  "id": 2
}
```

## Design notes

- **JSONRPC 2.0 over HTTP.** Simple, stateless, testable via curl.
- **Supabase client is pooled.** Created once at startup, reused across requests.
- **Errors return to the caller as JSONRPC error responses.** No crashes, no silent failures.
- **CORS is enabled.** The server accepts requests from any origin (safe for localhost development).

## Integration with research-agent

The research agent will spawn this server as a subprocess and make HTTP POST requests to invoke the two operations. See `research-agent/README.md` for details.
