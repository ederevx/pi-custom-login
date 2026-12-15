/** Reads a model's reasoning support and the thinking levels its catalog publishes. */

import type { ModelOverride } from "./provider-config.ts";

type Fields = Record<string, unknown>;
type LevelMap = NonNullable<ModelOverride["thinkingLevelMap"]>;

export type Reasoning = {
	reasoning: boolean;
	thinkingLevelMap?: LevelMap;
};

type Declaration = {
	supported?: boolean;
	efforts?: string[];
};

export class CatalogReasoning {
	private readonly fields: Fields;
	private readonly label: string;

	constructor(fields: Fields, label: string) {
		this.fields = fields;
		this.label = label;
	}

	/** A declaration settles support, and a published level list settles which levels pi offers. */
	read(metadata?: Fields): Reasoning {
		const declared = this.declaration();
		if (declared.supported === false) {
			return { reasoning: false };
		}
		const efforts = declared.efforts ?? this.efforts(metadata?.supported_reasoning_levels, true);
		if (efforts === undefined) {
			return { reasoning: declared.supported === true };
		}
		return this.mapped(efforts);
	}

	/** `reasoning` wins over `capabilities.reasoning`, which is read only when it is reached. */
	private declaration(): Declaration {
		if (this.fields.reasoning !== undefined) {
			return this.declared(this.fields.reasoning, "reasoning");
		}
		const nested = this.capabilities()?.reasoning;
		return nested === undefined ? { supported: this.features() } : this.declared(nested, "capabilities.reasoning");
	}

	private capabilities(): Fields | undefined {
		const value = this.fields.capabilities;
		if (value === undefined) {
			return undefined;
		}
		if (typeof value !== "object" || value === null || Array.isArray(value)) {
			throw this.failure("has an invalid capabilities");
		}
		return value as Fields;
	}

	/** A declared reasoning shape - a flag, or an object whose levels may be spelled
	 *  `effort_levels` or `effort` - settles support, and an explicit `supported` flag wins. */
	private declared(value: unknown, label: string): Declaration {
		if (value === null || typeof value === "boolean") {
			return { supported: value === true };
		}
		if (typeof value !== "object" || Array.isArray(value)) {
			throw this.failure(`has an invalid ${label}`);
		}
		const shape = value as Fields;
		const supported = shape.supported;
		if (supported !== undefined && typeof supported !== "boolean") {
			throw this.failure("has a non-boolean supported");
		}
		const efforts = this.efforts(shape.effort_levels ?? shape.effort, false);
		return { supported: supported ?? (efforts === undefined ? false : undefined), efforts };
	}

	/** Some catalogs list capabilities as feature names instead of objects. */
	private features(): boolean | undefined {
		const features = this.fields.supported_features;
		if (features === undefined) {
			return undefined;
		}
		if (!Array.isArray(features) || !features.every((feature) => typeof feature === "string")) {
			throw this.failure("has an invalid supported_features");
		}
		return features.includes("reasoning");
	}

	/** An entry lists effort names; metadata carries them as names, as objects with an
	 *  `effort`, or as a mixture of both. */
	private efforts(value: unknown, metadata: boolean): string[] | undefined {
		const problem = metadata ? "has an invalid supported_reasoning_levels" : "has an invalid reasoning effort list";
		if (value === undefined) {
			return undefined;
		}
		if (!Array.isArray(value)) {
			throw this.failure(problem);
		}
		return value.map((level) => {
			const carried = metadata && typeof level === "object" && level !== null && !Array.isArray(level) ? (level as Fields).effort : level;
			if (typeof carried !== "string" || carried.trim() === "") {
				throw this.failure(metadata ? "has an invalid supported_reasoning_levels entry" : problem);
			}
			return carried.trim();
		});
	}

	/** Only the levels the list names are offered, in the list's own spelling, so a level
	 *  the endpoint does not publish is never sent and never offered. */
	private mapped(efforts: string[]): Reasoning {
		const map: Required<LevelMap> = { off: null, minimal: null, low: null, medium: null, high: null, xhigh: null, max: null };
		const names = new Map<string, string>();
		for (const effort of efforts) {
			const name = effort.toLowerCase();
			if (!names.has(name)) {
				names.set(name, effort);
			}
		}
		for (const level of Object.keys(map) as Array<keyof LevelMap>) {
			map[level] = names.get(level) ?? null;
		}
		map.off ??= names.get("none") ?? null;
		map.max ??= names.get("ultra") ?? null;
		const enabled = Object.entries(map).some(([level, value]) => level !== "off" && value !== null);
		return enabled ? { reasoning: true, thinkingLevelMap: map } : { reasoning: false };
	}

	private failure(problem: string): Error {
		return new Error(`${this.label}: model catalog ${problem}`);
	}
}
