const assert = require("node:assert/strict");

const { normalizeBaseUrl, pathForOperation, requestHeaders } = require("../electron/openai-compatible.cjs");

assert.equal(normalizeBaseUrl("https://api.openai.com"), "https://api.openai.com/v1");
assert.equal(normalizeBaseUrl("https://relay.example/v1/"), "https://relay.example/v1");
assert.equal(pathForOperation("models.list"), "/models");
assert.equal(pathForOperation("image.generate"), "/images/generations");
assert.equal(pathForOperation("image.edit"), "/images/edits");
assert.equal(pathForOperation("responses.image"), "/responses");
assert.deepEqual(requestHeaders({
    "x-openai-actor-authorization": " local-image-extension ",
    Authorization: "must-not-forward",
}), { "x-openai-actor-authorization": "local-image-extension" });
assert.throws(() => normalizeBaseUrl("file:///tmp/relay"), /http 或 https/);
assert.throws(() => pathForOperation("arbitrary.proxy"), /不支持/);
console.log("openai-compatible contract: passed");
