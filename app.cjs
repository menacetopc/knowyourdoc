// CommonJS entry point for hosting panels that load the start file with require()
// (Plesk "Node.js", cPanel "Setup Node.js App", Phusion Passenger). Set this file as "Application startup file".
// It simply loads the real ES module entry point.
import("./server.js").catch((err) => {
  console.error(err);
  process.exit(1);
});
