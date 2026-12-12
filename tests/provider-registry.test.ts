import { ProviderRegistry } from "../src/provider-registry.ts";
import { ProviderStore } from "../src/provider-store.ts";
import { FakePi, assertEq, scratchDir, test } from "./harness.ts";

test("the registered provider carries the API and leaves streaming to pi", () => {
	const pi = new FakePi();
	const store = new ProviderStore(`${scratchDir()}/registry`);
	store.add("verboo", { baseUrl: "https://code.verboo.ai/router/v1" });
	new ProviderRegistry(pi.extension()).registerAll(store.all());
	const config = pi.providers.get("verboo");
	assertEq(config?.api, "openai-completions");
	assertEq(config?.authHeader, true);
	assertEq(config?.streamSimple, undefined, "no stream hook wraps pi's own request");
	assertEq(typeof config?.refreshModels, "function");
});

test("replace drops the old registration before registering again", () => {
	const pi = new FakePi();
	const registry = new ProviderRegistry(pi.extension());
	registry.register("verboo", { baseUrl: "https://a.test/v1" });
	registry.replace("verboo", { baseUrl: "https://b.test/v1" });
	assertEq(pi.unregistered.at(-1), "verboo");
	assertEq(pi.providers.get("verboo")?.baseUrl, "https://b.test/v1");
});
