const { spawn } = require("node:child_process");
const proc = spawn("explorer.exe", ["http://127.0.0.1:3000"], { detached: true, stdio: "ignore" });
proc.unref();
// Keep the supervised group alive until Ctrl+C or a service exit.
setInterval(() => {}, 60000);
