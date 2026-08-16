const Docker = require("dockerode");
const { parseLogLine } = require("./logParser");
const { DOCKER_CONNECTION, CONTAINER_POLL_INTERVAL_MS } = require("../constants");


class DockerLogWatcher {
    docker;
    buffer;
    
    containerMap = new Map();
    streams = new Map();
    pollTimer = null;
    running = false;
    constructor(buffer) {
        this.docker = new Docker(DOCKER_CONNECTION);
        this.buffer = buffer;
    }
    
    
    async start() {
        this.running = true;
        await this.reconcileContainers();
        this.pollTimer = setInterval(() => this.reconcileContainers(), CONTAINER_POLL_INTERVAL_MS);
        console.error("[DockerLogWatcher] started");
    }
    stop() {
        this.running = false;
        if (this.pollTimer)
            clearInterval(this.pollTimer);
        for (const stream of this.streams.values())
            stream.destroy();
        this.streams.clear();
        console.error("[DockerLogWatcher] stopped");
    }
    
    getContainers() {
        return [...this.containerMap.values()];
    }
    getContainer(nameOrId) {
        // Try exact id match first
        if (this.containerMap.has(nameOrId))
            return this.containerMap.get(nameOrId);
        // Then name / service name match
        for (const c of this.containerMap.values()) {
            if (c.name === nameOrId ||
                c.serviceName === nameOrId ||
                c.id.startsWith(nameOrId)) {
                return c;
            }
        }
        return undefined;
    }
    // reconciliation
    async reconcileContainers() {
        if (!this.running)
            return;
        let running;
        try {
            running = await this.docker.listContainers();
        }
        catch (err) {
            console.error("[DockerLogWatcher] listContainers failed:", err);
            return;
        }
        const liveIds = new Set(running.map((c) => c.Id));
        // Attach to new containers
        for (const raw of running) {
            if (!this.containerMap.has(raw.Id)) {
                const info = toContainerInfo(raw);
                this.containerMap.set(raw.Id, info);
                this.attachStream(info);
            }
        }
        // Evict containers that have stopped
        for (const id of this.containerMap.keys()) {
            if (!liveIds.has(id)) {
                this.streams.get(id)?.destroy();
                this.streams.delete(id);
                this.buffer.evict(id);
                this.containerMap.delete(id);
            }
        }
    }
    attachStream(info) {
        const container = this.docker.getContainer(info.id);
        container
            .logs({
                stdout: true,
                stderr: true,
                follow: true,
                timestamps: true,
                tail: 1000,
            })
            .then((stream) => {
                const readable = stream;
                this.streams.set(info.id, readable);
                
                let partial = "";
                readable.on("data", (chunk) => {
                    // Docker multiplex header is 8 bytes; strip it if present
                    const text = demuxDockerChunk(chunk);
                    const lines = (partial + text).split("\n");
                    partial = lines.pop() ?? "";
                    for (const line of lines) {
                        if (!line.trim())
                            continue;
                        const parsed = parseLogLine(line, info.id, info.name, info.serviceName);
                        this.buffer.push(info.id, parsed);
                    }
                });
                readable.on("error", (err) => {
                    console.error(`[DockerLogWatcher] stream error for ${info.name}:`, err.message);
                });
                readable.on("end", () => {
                    this.streams.delete(info.id);
                });
            })
            .catch((err) => {
                console.error(`[DockerLogWatcher] attach failed for ${info.name}:`, err);
            });
    }
}


function toContainerInfo(raw) {
    const name = (raw.Names?.[0] ?? `unknown-${raw.Id.slice(0, 8)}`).replace(/^\//, "");
    const labels = raw.Labels ?? {};
    const serviceName = labels["com.docker.compose.service"] ??
        labels["io.kubernetes.container.name"] ??
        name;
    const project = labels["com.docker.compose.project"] ??
        labels["io.kubernetes.pod.namespace"];
    return {
        id: raw.Id,
        name,
        serviceName,
        image: raw.Image,
        status: raw.Status,
        project,
        labels,
        createdAt: new Date(raw.Created * 1000).toISOString(),
    };
}


function demuxDockerChunk(chunk) {
    const parts = [];
    let offset = 0;
    while (offset < chunk.length) {
        // Must have at least 8 bytes for a header
        if (offset + 8 > chunk.length) {
            parts.push(chunk.slice(offset).toString("utf8"));
            break;
        }
        const streamType = chunk[offset];
        // stream types: 0=stdin, 1=stdout, 2=stderr
        if (streamType > 2) {
            // Not a valid header — treat the rest as raw text
            parts.push(chunk.slice(offset).toString("utf8"));
            break;
        }
        const payloadSize = chunk.readUInt32BE(offset + 4);
        const payloadStart = offset + 8;
        const payloadEnd = payloadStart + payloadSize;
        if (payloadEnd > chunk.length) {
            parts.push(chunk.slice(payloadStart).toString("utf8"));
            break;
        }
        parts.push(chunk.slice(payloadStart, payloadEnd).toString("utf8"));
        offset = payloadEnd;
    }
    return parts.join("");
}

module.exports = { DockerLogWatcher };