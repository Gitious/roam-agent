import Ajv from "ajv";

const ajv = new Ajv({
	allErrors: true,
	strict: false,
});

function formatPath(path: string): string {
	return path || "<root>";
}

export function validateJsonSchema<T>(
	label: string,
	schema: Record<string, unknown>,
	value: unknown,
): T {
	const validate = ajv.compile(schema);
	if (validate(value)) return value as T;
	const message = (validate.errors ?? [])
		.slice(0, 6)
		.map((e) => `${formatPath(e.instancePath)} ${e.message ?? "is invalid"}`)
		.join("; ");
	throw new Error(`${label} did not match schema: ${message}`);
}
