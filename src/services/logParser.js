const { TRACE_PATTERNS, SPAN_PATTERNS, LOG_LEVEL_PATTERNS } = require("../constants");


function parseLogLine(raw, containerId, containerName, serviceName) {
    const timestamp = extractTimestamp(raw) ?? new Date().toISOString();
    const level = extractLogLevel(raw);
    const traceId = extractFirst(raw, TRACE_PATTERNS);
    const spanId = extractFirst(raw, SPAN_PATTERNS);
    return {
        timestamp,
        containerId,
        containerName,
        serviceName,
        level,
        message: sanitizeMessage(raw),
        traceId,
        spanId,
        raw,
    };
}


function extractTimestamp(raw) {
    // Docker-prefixed: "2024-05-01T12:34:56.789Z ..."
    const m = raw.match(/(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)/);
    if (m)
        return m[1];
    // Unix epoch in JSON: "time":1714567890 or "ts":1714567890
    const epoch = raw.match(/"(?:time|ts)"\s*:\s*(\d{10,13})/);
    if (epoch) {
        const n = parseInt(epoch[1], 10);
        const ms = n < 1e12 ? n * 1000 : n;
        return new Date(ms).toISOString();
    }
    return undefined;
}


function extractLogLevel(raw) {
    for (const [pattern, level] of LOG_LEVEL_PATTERNS) {
        if (pattern.test(raw))
            return level;
    }
    return "UNKNOWN";
}


function extractFirst(raw, patterns) {
    for (const pat of patterns) {
        const m = raw.match(pat);
        if (m?.[1])
            return m[1];
    }
    return undefined;
}


function sanitizeMessage(raw) {
    return raw
        .replace(/\x1b\[[0-9;]*m/g, "")
        .trim();
}

module.exports = { parseLogLine };