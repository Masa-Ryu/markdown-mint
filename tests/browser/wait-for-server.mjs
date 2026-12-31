/**
 * Wait for the browser harness to answer. The first run on a clean machine
 * downloads VS Code for its Markdown stylesheet before the server can bind.
 */
export async function waitForServer(url, server, timeoutMs = 180_000) {
  let output = "";
  const append = (chunk) => {
    output += chunk.toString();
  };
  // Keep reading after startup so a full pipe cannot block the server.
  server.stdout?.on("data", append);
  server.stderr?.on("data", append);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // The server is still starting.
    }
    if (server.exitCode !== null || server.signalCode !== null)
      throw new Error(`Browser harness exited before responding: ${output}`);
    if (Date.now() >= deadline)
      throw new Error(
        `Browser harness did not start within ${timeoutMs / 1000} seconds: ${output}`,
      );
    await new Promise((done) => setTimeout(done, 50));
  }
}
