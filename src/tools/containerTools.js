const { MAX_RESPONSE_LINES } = require("../constants");
const { formatLogLines, formatContainerList, formatStats } = require("../services/formatter");
const { ListActiveContainersSchema, SearchByTraceIdSchema, TailServiceErrorsSchema, TailServiceLogsSchema, SearchLogsSchema, GetContainerStatsSchema, ListTraceIdsSchema, } = require("../schemas/toolSchemas");

function registerAllTools(server, watcher, buffer) {
    registerListActiveContainers(server, watcher);
    registerSearchByTraceId(server, buffer);
    registerTailServiceErrors(server, watcher, buffer);
    registerTailServiceLogs(server, watcher, buffer);
    registerSearchLogs(server, watcher, buffer);
    registerGetContainerStats(server, watcher, buffer);
    registerListTraceIds(server, watcher, buffer);
}

// list_active_containers
function registerListActiveContainers(server, watcher) {
    server.registerTool("list_active_containers", {
        title: "List Active Containers",
        description: `List all currently running Docker containers being monitored.

Returns the container name, short ID, Docker image, status, and the Compose project it belongs to (if any).

Args: - project_name (string, optional): Filter by Docker Compose project name. Omit to list all.

Returns: A formatted list of containers with: serviceName, containerId (12-char), image, status, project.

Use this first to understand the service topology before issuing other queries.`,
        inputSchema: ListActiveContainersSchema,
        annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
    }, async ({ project_name }) => {
        let containers = watcher.getContainers();
        if (project_name) {
            containers = containers.filter((c) => c.project === project_name);
        }
        const text = formatContainerList(containers);
        return {
            content: [{ type: "text", text }],
            structuredContent: { containers },
        };
    });
}
// search_by_trace_id
function registerSearchByTraceId(server, buffer) {
    server.registerTool("search_by_trace_id", {
        title: "Search by Trace ID",
        description: `Return a chronologically merged timeline of all log events across every container that share a specific trace / request ID.

This is the primary debugging tool. It correlates distributed transactions in O(1) time using the in-memory trace index.

Args:
  - trace_id (string): The correlation ID to search for (e.g. "req-998877", a W3C traceparent trace hex).
  - limit (number, 1-500): Maximum events to return. Default 200.

Returns: A chronological list of log lines across all services tagged with this trace_id, showing the full distributed call path — ideal for pinpointing cascading failures.

Example: search_by_trace_id({ trace_id: "req-998877" })`,
        inputSchema: SearchByTraceIdSchema,
        annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
    }, async ({ trace_id, limit }) => {
        const logs = buffer.getByTraceId(trace_id);
        if (logs.length === 0) {
            return {
                content: [
                    {
                        type: "text",
                        text: `No log events found for trace_id="${trace_id}". The trace may have expired = require(the buffer or the ID may not match any buffered log.`,
                    },
                ],
                structuredContent: { traceId: trace_id, totalEvents: 0, events: [] },
            };
        }
        const capped = logs.slice(0, limit);
        const containers = [...new Set(capped.map((l) => l.serviceName))];
        const truncated = logs.length > limit;
        const header = [
            `Trace ID: ${trace_id}`,
            `Events matched: ${logs.length}${truncated ? ` (showing first ${limit})` : ""}`,
            `Services involved: ${containers.join(", ")}`,
            "",
        ].join("\n");
        return {
            content: [{ type: "text", text: header + formatLogLines(capped) }],
            structuredContent: {
                traceId: trace_id,
                totalEvents: logs.length,
                containers,
                truncated,
                events: capped,
            },
        };
    });
}
// tail_service_errors
function registerTailServiceErrors(server, watcher, buffer) {
    server.registerTool("tail_service_errors", {
        title: "Tail Service Errors",
        description: `Retrieve the most recent ERROR and FATAL log lines = require(a specific container — the fastest way to find the initial failure point before diving into a full trace.

Args:
  - service_name (string): Docker container name or Compose service name (e.g. "checkout-worker").
  - limit (number, 1–500): How many error lines to return. Default 50.
  - include_warnings (boolean): Also include WARN-level lines. Default false.

Returns: The N most-recent ERROR/FATAL (and optionally WARN) log lines = require(the named service, in chronological order.

Error Handling:
  - Returns an error message if the service_name does not match any running container.`,
        inputSchema: TailServiceErrorsSchema,
        annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
    }, async ({ service_name, limit, include_warnings }) => {
        const container = watcher.getContainer(service_name);
        if (!container) {
            return notFound(service_name, watcher);
        }
        const levels = include_warnings
            ? ["ERROR", "FATAL", "WARN"]
            : ["ERROR", "FATAL"];
        const logs = buffer.getTail(container.id, limit, [...levels]);
        if (logs.length === 0) {
            return {
                content: [
                    {
                        type: "text",
                        text: `No ${include_warnings ? "ERROR/WARN" : "ERROR"} log lines found for "${service_name}". The service may be healthy or logs may not yet be in the buffer.`,
                    },
                ],
                structuredContent: { serviceName: service_name, totalErrors: 0, errors: [] },
            };
        }
        const header = `Recent errors in "${service_name}" (${logs.length} lines):\n\n`;
        return {
            content: [{ type: "text", text: header + formatLogLines(logs) }],
            structuredContent: {
                serviceName: service_name,
                containerId: container.id,
                totalErrors: logs.length,
                errors: logs,
            },
        };
    });
}
// tail_service_logs 
function registerTailServiceLogs(server, watcher, buffer) {
    server.registerTool("tail_service_logs", {
        title: "Tail Service Logs",
        description: `Retrieve the N most-recent log lines = require(a specific container, with optional level filtering.

Args:
  - service_name (string): Container name or Compose service name.
  - limit (number, 1-500): Lines to return. Default 100.
  - level_filter (string[], optional): One or more of TRACE, DEBUG, INFO, WARN, ERROR, FATAL, UNKNOWN. return for all levels.

Returns: The most-recent matching log lines in chronological order. Use this to get general context around a service before narrowing to a trace ID.`,
        inputSchema: TailServiceLogsSchema,
        annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
    }, async ({ service_name, limit, level_filter }) => {
        const container = watcher.getContainer(service_name);
        if (!container)
            return notFound(service_name, watcher);
        const logs = buffer.getTail(container.id, limit, level_filter);
        if (logs.length === 0) {
            return {
                content: [{ type: "text", text: `No log lines found for "${service_name}".` }],
                structuredContent: { serviceName: service_name, logs: [] },
            };
        }
        const header = `Logs for "${service_name}" (${logs.length} lines):\n\n`;
        return {
            content: [{ type: "text", text: header + formatLogLines(logs) }],
            structuredContent: { serviceName: service_name, logs },
        };
    });
}
// search_logs
function registerSearchLogs(server, watcher, buffer) {
    server.registerTool("search_logs", {
        title: "Search Logs",
        description: `Full-text search across all (or a specific) container's buffered log lines.

Useful for finding specific error messages, stack trace snippets, SQL queries, or any freeform string that doesn't have a structured trace ID.

Args:
  - query (string): Case-insensitive substring to search for in log messages.
  - service_name (string, optional): Restrict search to this container. Omit to search all.
  - limit (number, 1-500): Max matching lines to return. Default 100.
  - level_filter (string[], optional): Restrict to specific log levels.

Returns: Matching log lines in chronological order with their service name, timestamp, and level.`,
        inputSchema: SearchLogsSchema,
        annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
    }, async ({ query, service_name, limit, level_filter }) => {
        const queryLower = query.toLowerCase();
        let candidates = [];
        if (service_name) {
            const container = watcher.getContainer(service_name);
            if (!container)
                return notFound(service_name, watcher);
            candidates = buffer.getAll(container.id);
        }
        else {
            for (const c of watcher.getContainers()) {
                candidates.push(...buffer.getAll(c.id));
            }

            candidates.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
        }
        let results = candidates.filter((l) => l.message.toLowerCase().includes(queryLower));
        if (level_filter?.length) {
            results = results.filter((l) => level_filter.includes(l.level));
        }
        const totalMatches = results.length;
        const capped = results.slice(-Math.min(limit, MAX_RESPONSE_LINES));
        const truncated = totalMatches > capped.length;
        if (capped.length === 0) {
            return {
                content: [{ type: "text", text: `No log lines match query="${query}".` }],
                structuredContent: { query, totalMatches: 0, results: [], truncated: false },
            };
        }
        const header = [
            `Search: "${query}"`,
            `Matches: ${totalMatches}${truncated ? ` (showing last ${capped.length})` : ""}`,
            "",
        ].join("\n");
        return {
            content: [{ type: "text", text: header + formatLogLines(capped) }],
            structuredContent: { query, totalMatches, results: capped, truncated },
        };
    });
}
// get_container_stats
function registerGetContainerStats(server, watcher, buffer) {
    server.registerTool("get_container_stats", {
        title: "Get Container Stats",
        description: `Return buffer statistics for one or all containers: total lines buffered, error/warn counts, known trace IDs, and oldest/newest timestamps.

Args:
  - service_name (string, optional): A specific service to inspect. Omit for all.

Returns: Per-container stats including line counts by level and a sample of known trace IDs. Useful for a quick health overview before deeper investigation.`,
        inputSchema: GetContainerStatsSchema,
        annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
    }, async ({ service_name }) => {
        const containers = service_name
            ? (() => {
                const c = watcher.getContainer(service_name);
                return c ? [c] : [];
            })()
            : watcher.getContainers();
        if (containers.length === 0) {
            return {
                content: [{ type: "text", text: service_name ? `Container "${service_name}" not found.` : "No containers running." }],
                structuredContent: { stats: [] },
            };
        }
        const stats = containers.map((c) => {
            const all = buffer.getAll(c.id);
            const traceIds = [...new Set(all.flatMap((l) => (l.traceId ? [l.traceId] : [])))];
            return {
                containerId: c.id,
                containerName: c.name,
                serviceName: c.serviceName,
                totalLines: all.length,
                errorCount: all.filter((l) => l.level === "ERROR" || l.level === "FATAL").length,
                warnCount: all.filter((l) => l.level === "WARN").length,
                traceIds,
                oldestTimestamp: all[0]?.timestamp ?? null,
                newestTimestamp: all[all.length - 1]?.timestamp ?? null,
            };
        });
        return {
            content: [{ type: "text", text: formatStats(stats) }],
            structuredContent: { stats },
        };
    });
}
// list_trace_ids
function registerListTraceIds(server, watcher, buffer) {
    server.registerTool("list_trace_ids", {
        title: "List Known Trace IDs",
        description: `List all trace/request IDs currently in the in-memory buffer.

Useful when you don't already know a trace ID — browse available ones and pick the suspicious one to investigate with search_by_trace_id.

Args:
  - service_name (string, optional): Only list trace IDs seen in this service's logs.
  - limit (number, 1-1000): Max IDs to return. Default 50.

Returns: A list of trace ID strings, most-recently seen first.`,
        inputSchema: ListTraceIdsSchema,
        annotations: {
            readOnlyHint: true,
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
        },
    }, async ({ service_name, limit }) => {
        let traceIds;
        if (service_name) {
            const container = watcher.getContainer(service_name);
            if (!container)
                return notFound(service_name, watcher);
            const all = buffer.getAll(container.id);
            traceIds = [...new Set(all.flatMap((l) => (l.traceId ? [l.traceId] : [])))];
        }
        else {
            traceIds = buffer.allTraceIds();
        }
        const capped = traceIds.slice(0, limit);
        const text = capped.length === 0
            ? "No trace IDs found in the buffer yet."
            : `Known trace IDs (${capped.length} of ${traceIds.length}):\n\n` +
            capped.map((id, i) => `${i + 1}. ${id}`).join("\n");
        return {
            content: [{ type: "text", text }],
            structuredContent: { traceIds: capped, total: traceIds.length },
        };
    });
}

function notFound(serviceName, watcher) {
    const available = watcher
        .getContainers()
        .map((c) => c.serviceName)
        .join(", ");
    return {
        content: [
            {
                type: "text",
                text: `Container "${serviceName}" not found. Available services: ${available || "(none running)"}. Use list_active_containers to see current state.`,
            },
        ],
    };
}


module.exports = { registerAllTools };