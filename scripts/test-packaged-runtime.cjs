const path = require("node:path");
const Module = require("node:module");

const resourcesDirectory = path.resolve(process.argv[2] || "release/win-unpacked/resources");
const packages = ["@alicloud/imageseg20191230", "@alicloud/imageenhan20190930", "@alicloud/openapi-client"];
const packagedNodeModules = path.join(resourcesDirectory, "node_modules");
const originalResolveFilename = Module._resolveFilename;

// A plain require can climb back into the checkout's node_modules. Reject that
// fallback so CI verifies every transitive dependency inside the package.
Module._resolveFilename = function resolvePackagedDependency(request, parent, isMain, options) {
    const resolved = originalResolveFilename.call(this, request, parent, isMain, options);
    if (path.isAbsolute(resolved) && !resolved.startsWith(packagedNodeModules + path.sep)) {
        throw new Error(`Packaged dependency resolved outside resources: ${request} -> ${resolved}`);
    }
    return resolved;
};

for (const packageName of packages) {
    const packagePath = path.join(resourcesDirectory, "node_modules", packageName);
    try {
        if (!require("node:fs").existsSync(path.join(packagePath, "package.json"))) throw new Error(`Missing ${packageName} in ${packagedNodeModules}`);
        require(packagePath);
        console.log(`packaged runtime: loaded ${packageName}`);
    } catch (error) {
        console.error(`packaged runtime: failed to load ${packageName}`);
        console.error(error instanceof Error ? error.stack || error.message : error);
        process.exitCode = 1;
    }
}
