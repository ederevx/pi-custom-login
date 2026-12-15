import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CustomLoginSettings } from "../src/custom-login-settings.ts";
import { SettingsStore } from "../lib/settings-kit/store.ts";
import { assertEq, test } from "./harness.ts";

/** One isolated agent directory, so the store reads only this test's file. */
function withAgentDir(fn: (dir: string) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "custom-login-settings-"));
	const previous = process.env.PI_CODING_AGENT_DIR;
	process.env.PI_CODING_AGENT_DIR = dir;
	try {
		fn(dir);
	} finally {
		if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
		else process.env.PI_CODING_AGENT_DIR = previous;
		rmSync(dir, { recursive: true, force: true });
	}
}

test("the declared default limits are the rows, with their units", () => {
	withAgentDir(() => {
		const settings = new CustomLoginSettings();
		const rows = settings.presenter.rows();
		assertEq(rows.length, 3, "two settings and the restore row");
		assertEq(rows[0].id, "defaultContextWindow");
		assertEq(rows[0].label.includes("(tokens)"), true, rows[0].label);
		assertEq(rows[0].value, "131072");
		assertEq(rows[1].id, "defaultMaxTokens");
		assertEq(rows[1].value, "131072");
	});
});

test("a stored override wins over the default and is what limits() reads", () => {
	withAgentDir((dir) => {
		writeFileSync(join(dir, "settings.json"), JSON.stringify({
			piCustomLogin: { defaultContextWindow: 262144, defaultMaxTokens: 8192 },
		}));
		const settings = new CustomLoginSettings();
		const limits = settings.limits();
		assertEq(limits.contextWindow, 262144, "context window");
		assertEq(limits.maxTokens, 8192, "max tokens");
		assertEq(settings.presenter.rows()[0].value, "262144");
	});
});

test("an accepted edit persists only the piCustomLogin section", () => {
	withAgentDir((dir) => {
		writeFileSync(join(dir, "settings.json"), JSON.stringify({
			other: { keep: true }, piCustomLogin: { defaultMaxTokens: 8192 },
		}));
		const store = new SettingsStore("piCustomLogin");
		const settings = new CustomLoginSettings(store);
		const applied = settings.presenter.apply("defaultMaxTokens", "4096");
		assertEq("error" in applied, false, JSON.stringify(applied));
		const written = JSON.parse(readFileSync(
			join(dir, "settings.json"), "utf8").toString());
		assertEq(written.other.keep, true, "the other namespace survives");
		assertEq(written.piCustomLogin.defaultMaxTokens, 4096, "the edit");
		assertEq(settings.limits().maxTokens, 4096, "limits read the edit");
	});
});

test("an environment variable pins its row and wins over the stored value", () => {
	withAgentDir((dir) => {
		writeFileSync(join(dir, "settings.json"), JSON.stringify({
			piCustomLogin: { defaultMaxTokens: 4096 },
		}));
		const previous = process.env.PI_CUSTOM_LOGIN_DEFAULT_MAX_TOKENS;
		process.env.PI_CUSTOM_LOGIN_DEFAULT_MAX_TOKENS = "2048";
		try {
			const settings = new CustomLoginSettings();
			assertEq(settings.limits().maxTokens, 2048, "env wins");
			assertEq(settings.presenter.rows()[1].value, "2048");
		} finally {
			if (previous === undefined) delete process.env.PI_CUSTOM_LOGIN_DEFAULT_MAX_TOKENS;
			else process.env.PI_CUSTOM_LOGIN_DEFAULT_MAX_TOKENS = previous;
		}
	});
});
