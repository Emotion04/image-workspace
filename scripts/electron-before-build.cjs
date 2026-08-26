// Denim Studio's renderer is a Vite bundle and the Electron main process only
// uses Node/Electron built-ins. There are no runtime node_modules to copy into
// the app; returning false tells electron-builder that dependency handling is
// intentionally performed by the web build.
module.exports = async function beforeBuild() {
    return false;
};
