/** The provider file in the agent directory, which survives restarts. */

import { randomUUID } from "node:crypto";
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { AGENT_DIR_VARIABLE, CONFIG_FILE, type ProviderEntry } from "./provider-config.ts";

export class ProviderStore {
	private readonly path: string;

	constructor(agentDir: string) {
		this.path = join(agentDir, CONFIG_FILE);
	}

	static agentDir(): string {
		return process.env[AGENT_DIR_VARIABLE] ?? join(homedir(), ".pi", "agent");
	}

	all(): Record<string, ProviderEntry> {
		let text: string;
		try {
			text = readFileSync(this.path, "utf8");
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") {
				return {};
			}
			throw error;
		}
		let parsed: unknown;
		try {
			parsed = JSON.parse(text);
		} catch {
			throw new Error(`malformed ${this.path}: not JSON`);
		}
		// Never hand an empty store to a later write: that would erase a file
		// the owner can still repair by hand.
		if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
			throw new Error(`malformed ${this.path}: no providers object`);
		}
		const providers = (parsed as { providers?: unknown }).providers;
		if (providers === undefined) return {};
		if (typeof providers !== "object" || providers === null || Array.isArray(providers)) {
			throw new Error(`malformed ${this.path}: providers is not an object`);
		}
		return providers as Record<string, ProviderEntry>;
	}

	add(id: string, entry: ProviderEntry): void {
		this.save({ ...this.all(), [id]: entry });
	}

	remove(id: string): void {
		const providers = this.all();
		delete providers[id];
		this.save(providers);
	}

	/** Replace the file whole: a sibling temporary is written, flushed and
	 *  renamed over it, so an interrupted write cannot truncate the store. */
	private save(providers: Record<string, ProviderEntry>): void {
		const directory = dirname(this.path);
		mkdirSync(directory, { recursive: true });
		const temporary = join(directory, `.${CONFIG_FILE}.${randomUUID()}.tmp`);
		const bytes = `${JSON.stringify({ providers }, null, "\t")}\n`;
		const descriptor = openSync(temporary, "w", 0o600);
		try {
			writeSync(descriptor, bytes);
			fsyncSync(descriptor);
		} finally {
			closeSync(descriptor);
		}
		try {
			renameSync(temporary, this.path);
		} finally {
			try {
				unlinkSync(temporary);
			} catch {
				/* renamed already */
			}
		}
	}
}
