export interface BrainLogEvent {
	phase: "start" | "end" | "error" | "retry" | "warn";
	functionName: string;
	durationMs?: number;
	inputSize?: number;
	tokenUsage?: {
		input: number;
		output: number;
		cacheCreation?: number;
		cacheRead?: number;
	};
	cacheHit?: boolean;
	model?: string;
	attempt?: number;
	error?: { name: string; message: string };
	[key: string]: unknown;
}

function emit(event: BrainLogEvent): void {
	if (process.env.ROAM_LOG_SILENT === "1") return;
	const payload = { source: "roam-agent.brain", at: new Date().toISOString(), ...event };
	console.log(JSON.stringify(payload));
}

export interface TimerHandle {
	end(extra?: Partial<BrainLogEvent>): void;
	error(err: unknown, extra?: Partial<BrainLogEvent>): void;
}

export function startTimer(
	functionName: string,
	fields: Partial<BrainLogEvent> = {},
): TimerHandle {
	const startedAt = Date.now();
	emit({ phase: "start", functionName, cacheHit: false, ...fields });
	return {
		end(extra = {}) {
			emit({
				phase: "end",
				functionName,
				durationMs: Date.now() - startedAt,
				cacheHit: false,
				...fields,
				...extra,
			});
		},
		error(err, extra = {}) {
			const e = err instanceof Error ? err : new Error(String(err));
			emit({
				phase: "error",
				functionName,
				durationMs: Date.now() - startedAt,
				error: { name: e.name, message: e.message },
				...fields,
				...extra,
			});
		},
	};
}

export function logWarn(
	functionName: string,
	message: string,
	fields: Partial<BrainLogEvent> = {},
): void {
	emit({ phase: "warn", functionName, message, ...fields });
}

export function logRetry(
	functionName: string,
	attempt: number,
	reason: string,
): void {
	emit({ phase: "retry", functionName, attempt, reason });
}
