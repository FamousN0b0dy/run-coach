// Copies the shared plan engine (../plan.js, also used by the web app and the audit/fuzz tools) into the app.
// The copy is committed too, so builds that only see this folder still work.
const fs = require('fs'), path = require('path');
const src = path.join(__dirname, '..', '..', 'plan.js'), dst = path.join(__dirname, '..', 'src', 'engine', 'plan.js');
if (!fs.existsSync(src)) { console.log('Shared plan.js not found; using the committed copy.'); process.exit(0); }
fs.copyFileSync(src, dst);
console.log('Synced plan engine →', path.relative(process.cwd(), dst));
