// Runtime Alibaba SDK packages are copied by the explicit allowlist in
// electron-builder's files list. Skipping dependency auto-collection avoids
// traversing the complete development tree during every desktop build.
module.exports = async function beforeBuild() {
    return false;
};
