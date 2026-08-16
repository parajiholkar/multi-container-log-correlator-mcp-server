const { RING_BUFFER_SIZE } = require("../constants");



class TraceIndexedRingBuffer {

    buffers = new Map();
    pointers = new Map();
    totalsLines = new Map();
    traceIndex = new Map();
    seq = 0;


    push(containerId, log) {
        if (!this.buffers.has(containerId)) {
            this.buffers.set(containerId, new Array(RING_BUFFER_SIZE));
            this.pointers.set(containerId, 0);
            this.totalsLines.set(containerId, 0);
        }
        const buf = this.buffers.get(containerId);
        const ptr = this.pointers.get(containerId);
        const entry = { log, seq: this.seq++ };
        // Evict old trace index entry for the slot being overwritten
        const evicted = buf[ptr];
        if (evicted?.log.traceId) {
            this.removeFromTraceIndex(evicted.log.traceId, containerId, ptr);
        }
        buf[ptr] = entry;
        this.pointers.set(containerId, (ptr + 1) % RING_BUFFER_SIZE);
        this.totalsLines.set(containerId, (this.totalsLines.get(containerId) ?? 0) + 1);
        // Update trace index
        if (log.traceId) {
            const key = `${containerId}:${ptr}`;
            if (!this.traceIndex.has(log.traceId)) {
                this.traceIndex.set(log.traceId, new Set());
            }
            this.traceIndex.get(log.traceId).add(key);
        }
    }



    getByTraceId(traceId) {
        const keys = this.traceIndex.get(traceId);
        if (!keys || keys.size === 0)
            return [];
        const entries = [];
        for (const key of keys) {
            const [containerId, idxStr] = key.split(":");
            const idx = parseInt(idxStr, 10);
            const buf = this.buffers.get(containerId);
            const entry = buf?.[idx];
            if (entry && entry.log.traceId === traceId) {
                entries.push(entry);
            }
        }
        return entries.sort((a, b) => a.seq - b.seq).map((e) => e.log);
    }



    getAll(containerId) {
        const buf = this.buffers.get(containerId);
        if (!buf)
            return [];
        const total = this.totalsLines.get(containerId) ?? 0;
        const ptr = this.pointers.get(containerId) ?? 0;
        const size = Math.min(total, RING_BUFFER_SIZE);
        const result = [];
        if (total < RING_BUFFER_SIZE) {
            // Buffer not yet full, read from 0 to ptr
            for (let i = 0; i < ptr; i++) {
                if (buf[i])
                    result.push(buf[i]);
            }
        }
        else {
            // Buffer full, oldest entry is at ptr, wrap around
            for (let i = 0; i < size; i++) {
                const idx = (ptr + i) % RING_BUFFER_SIZE;
                if (buf[idx])
                    result.push(buf[idx]);
            }
        }
        return result.sort((a, b) => a.seq - b.seq).map((e) => e.log);
    }



    getTail(containerId, limit, levelFilter) {
        const all = this.getAll(containerId);
        const filtered = levelFilter?.length
            ? all.filter((l) => levelFilter.includes(l.level))
            : all;
        return filtered.slice(-limit);
    }



    stats(containerId) {
        const buf = this.buffers.get(containerId);
        const total = this.totalsLines.get(containerId) ?? 0;
        return { buffered: Math.min(total, RING_BUFFER_SIZE), total };
    }



    allTraceIds() {
        return [...this.traceIndex.keys()];
    }


    evict(containerId) {
        const buf = this.buffers.get(containerId);
        if (buf) {
            for (const entry of buf) {
                if (entry?.log.traceId) {
                    for (const key of this.traceIndex.get(entry.log.traceId) ?? []) {
                        if (key.startsWith(containerId + ":")) {
                            this.traceIndex.get(entry.log.traceId)?.delete(key);
                        }
                    }
                }
            }
        }
        this.buffers.delete(containerId);
        this.pointers.delete(containerId);
        this.totalsLines.delete(containerId);
    }


    removeFromTraceIndex(traceId, containerId, slotIdx) {
        const key = `${containerId}:${slotIdx}`;
        this.traceIndex.get(traceId)?.delete(key);
        if (this.traceIndex.get(traceId)?.size === 0) {
            this.traceIndex.delete(traceId);
        }
    }
}

module.exports = { TraceIndexedRingBuffer };