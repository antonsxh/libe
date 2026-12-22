/**
 * Open long-lived connections (timer SSE) per device, so revoking a device can close its
 * streams immediately. In-process only (single server); the SSE heartbeat re-checks the
 * database as a fallback. A server that stops closes them all ({@link closeAllDeviceStreams}).
 */
type Close = () => void;

const streams = new Map<string, Set<Close>>();
let stopping = false;

export function registerDeviceStream(deviceId: string, close: Close): () => void {
	let set = streams.get(deviceId);
	if (!set) streams.set(deviceId, (set = new Set()));
	set.add(close);
	// Opened by a request that was still in progress when the server began to stop.
	if (stopping) queueMicrotask(close);
	return () => {
		set.delete(close);
		if (set.size === 0) streams.delete(deviceId);
	};
}

export function closeDeviceStreams(deviceId: string): void {
	const set = streams.get(deviceId);
	if (!set) return;
	streams.delete(deviceId);
	for (const close of set) {
		try {
			close();
		} catch {
			// already closed
		}
	}
}

/** The server stops: close every stream, also those opened from now on. */
export function closeAllDeviceStreams(): void {
	stopping = true;
	for (const deviceId of [...streams.keys()]) closeDeviceStreams(deviceId);
}
