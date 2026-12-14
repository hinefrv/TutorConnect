// Starts the speech service with the Python from apps/stt/.venv.
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

const python = path.join(__dirname, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
if (!fs.existsSync(python)) {
  console.error("Missing apps/stt/.venv. See apps/stt/README.md to install the speech service.");
  process.exit(1);
}
const args = process.argv[2] === "download"
  ? ["download_model.py"]
  : ["-m", "uvicorn", "app:app", "--host", "127.0.0.1", "--port", process.env.STT_PORT || "8001"];
spawn(python, args, { cwd: __dirname, stdio: "inherit" }).on("exit", (code) => process.exit(code ?? 1));
