function formatLogLine(log) {
    const ts = log.timestamp.replace("T", " ").replace("Z", "");
    const tid = log.traceId ? ` [${log.traceId}]` : "";
    const sid = log.spanId ? ` (span:${log.spanId})` : "";
    return `${ts} [${log.serviceName}] ${log.level}${tid}${sid} ${log.message}`;
}

function formatLogLines(logs) {
    if (logs.length === 0)
        return "(no log lines)";
    return logs.map((l, i) => `${String(i + 1).padStart(4, " ")}. ${formatLogLine(l)}`).join("\n");
}


function formatContainerList(containers) {
    if (containers.length === 0)
        return "No running containers found.";
    const rows = containers.map((c) => {
        const project = c.project ? ` (project: ${c.project})` : "";
        return `- **${c.serviceName}** | id: \`${c.id.slice(0, 12)}\` | image: ${c.image} | status: ${c.status}${project}`;
    });
    return `Found ${containers.length} container(s):\n\n${rows.join("\n")}`;
}


function formatStats(stats) {
    if (stats.length === 0)
        return "No container stats available.";
    return stats
        .map((s) => {
            const tracesSample = s.traceIds.slice(0, 5).join(", ");
            const moreTraces = s.traceIds.length > 5 ? ` … and ${s.traceIds.length - 5} more` : "";
            return [
                `**${s.serviceName}** (\`${s.containerId.slice(0, 12)}\`)`,
                `  Lines buffered: ${s.totalLines} | Errors: ${s.errorCount} | Warnings: ${s.warnCount}`,
                `  Oldest: ${s.oldestTimestamp ?? "n/a"} | Newest: ${s.newestTimestamp ?? "n/a"}`,
                s.traceIds.length > 0 ? `  Trace IDs: ${tracesSample}${moreTraces}` : "  No trace IDs detected",
            ].join("\n");
        })
        .join("\n\n");
}

module.exports = { formatLogLine, formatLogLines, formatContainerList, formatStats };