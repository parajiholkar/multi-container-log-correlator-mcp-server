const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const { StdioServerTransport } = require("@modelcontextprotocol/sdk/server/stdio.js");
const { TraceIndexedRingBuffer } = require("./src//services/ringBuffer");
const { DockerLogWatcher } = require("./src//services/dockerClient");
const { registerAllTools } = require("./src/tools/containerTools");

async function main() {
    const buffer = new TraceIndexedRingBuffer();
    const watcher = new DockerLogWatcher(buffer);

    // MCP Server
    const server = new McpServer({
        name: "multi-container-log-correlator-mcp-server",
        version: "1.0.0",
    });

    registerAllTools(server, watcher, buffer);
    // Docker watcher 
    try {
        await watcher.start();
    }
    catch (err) {
        const hint = process.platform === "win32"
            ? "Windows: ensure Docker Desktop is running (uses //./pipe/docker_engine). " +
            "Or set DOCKER_HOST=tcp://localhost:2375 if you have TCP enabled."
            : "Ensure Docker is running. Override socket with DOCKER_SOCKET_PATH env var.";
        console.error("Could not connect to Docker daemon. " + hint, err);
        process.exit(1);
    }

    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error("[MCP] docker-log-correlator server ready ( Using stdio transport)");

    const shutdown = () => {
        console.error("[MCP] shutting down…");
        watcher.stop();
        process.exit(0);
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
}

main()