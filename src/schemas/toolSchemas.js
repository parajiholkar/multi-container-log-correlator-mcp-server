const { z } = require("zod");

const ListActiveContainersSchema = z.object({
    project_name: z
        .string()
        .optional()
        .describe("Docker Compose project name to filter by. return to list all containers."),
});

const SearchByTraceIdSchema = z.object({
    trace_id: z
        .string()
        .min(1, "trace_id must not be empty")
        .describe("The trace/request/correlation identifier to search for (e.g. 'req-998877', a W3C traceparent hex ID)."),
    limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .default(200)
        .describe("Maximum number of log events to return (default 200)."),
});

const TailServiceErrorsSchema = z.object({
    service_name: z
        .string()
        .min(1)
        .describe("Docker container name or Compose service name to inspect."),
    limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .default(50)
        .describe("Number of most-recent ERROR/FATAL log lines to return (default 50)."),
    include_warnings: z
        .boolean()
        .default(false)
        .describe("If true, also include WARN-level log lines alongside errors."),
});

const TailServiceLogsSchema = z.object({
    service_name: z
        .string()
        .min(1)
        .describe("Container name or Compose service name."),
    limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .default(100)
        .describe("Number of most-recent log lines to return (default 100)."),
    level_filter: z
        .array(z.enum(["TRACE", "DEBUG", "INFO", "WARN", "ERROR", "FATAL", "UNKNOWN"]))
        .optional()
        .describe("Optional list of log levels to include. Omit to return all levels."),
});

const SearchLogsSchema = z.object({
    query: z
        .string()
        .min(1)
        .describe("Case-insensitive substring or simple pattern to search in log messages."),
    service_name: z
        .string()
        .optional()
        .describe("Restrict search to this container/service. Omit to search all containers."),
    limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .default(100)
        .describe("Maximum number of matching lines to return (default 100)."),
    level_filter: z
        .array(z.enum(["TRACE", "DEBUG", "INFO", "WARN", "ERROR", "FATAL", "UNKNOWN"]))
        .optional()
        .describe("Restrict results to these log levels."),
});

const GetContainerStatsSchema = z.object({
    service_name: z
        .string()
        .optional()
        .describe("Container name or Compose service name. Omit to get stats for all containers."),
});

const ListTraceIdsSchema = z.object({
    service_name: z
        .string()
        .optional()
        .describe("Filter trace IDs seen in a specific service. Omit for all services."),
    limit: z
        .number()
        .int()
        .min(1)
        .max(1000)
        .default(50)
        .describe("Maximum number of trace IDs to return (default 50)."),
});


module.exports = { ListActiveContainersSchema, SearchByTraceIdSchema, TailServiceErrorsSchema, TailServiceLogsSchema, SearchLogsSchema, GetContainerStatsSchema, ListTraceIdsSchema };