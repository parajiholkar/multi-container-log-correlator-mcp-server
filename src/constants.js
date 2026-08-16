const RING_BUFFER_SIZE = 10_000;

const MAX_RESPONSE_LINES = 500;

function resolveDockerConnection() {
    if (process.env.DOCKER_HOST) {
        // e.g. tcp://localhost:2375
        const url = new URL(process.env.DOCKER_HOST.replace(/^tcp:/, "http:"));
        return { host: url.hostname, port: parseInt(url.port || "2375", 10) };
    }
    if (process.platform === "win32") {
        return { socketPath: "//./pipe/docker_engine" };
    }
    return { socketPath: process.env.DOCKER_SOCKET_PATH ?? "/var/run/docker.sock" };
}
const DOCKER_CONNECTION = resolveDockerConnection();

const CONTAINER_POLL_INTERVAL_MS = 5_000;

const TRACE_PATTERNS = [
    // JSON field: "trace_id":"abc123"
    /"trace_id"\s*:\s*"([^"]+)"/,
    // JSON field: "traceId":"abc123"
    /"traceId"\s*:\s*"([^"]+)"/,
    // W3C traceparent header value embedded in logs
    /traceparent[=:\s]+00-([a-f0-9]{32})-/i,
    // X-Request-ID, X-Trace-ID, req- style IDs
    /(?:x-request-id|x-trace-id|requestid|request_id)[=:\s"]+([a-zA-Z0-9_\-]+)/i,
    // Bare "req-XXXXX" pattern
    /\b(req-[a-zA-Z0-9_\-]+)\b/,
    // OpenTelemetry span context
    /trace_id=([a-f0-9]{32})/i,
];
const SPAN_PATTERNS = [
    /"span_id"\s*:\s*"([^"]+)"/,
    /"spanId"\s*:\s*"([^"]+)"/,
    /span_id=([a-f0-9]{16})/i,
];

const LOG_LEVEL_PATTERNS = [
    [/\b(FATAL|CRITICAL)\b/i, "FATAL"],
    [/\bERROR\b/i, "ERROR"],
    [/\bWARN(ING)?\b/i, "WARN"],
    [/\bINFO\b/i, "INFO"],
    [/\bDEBUG\b/i, "DEBUG"],
    [/\bTRACE\b/i, "TRACE"],
];

module.exports = { RING_BUFFER_SIZE, MAX_RESPONSE_LINES, DOCKER_CONNECTION, CONTAINER_POLL_INTERVAL_MS, TRACE_PATTERNS, SPAN_PATTERNS, LOG_LEVEL_PATTERNS };
