/** Loaded into the app's process by the speed check, to ask how much memory it holds. */
process.on('message', (message) => {
	if (message === 'memory') process.send?.(process.memoryUsage().rss);
});
// Listening must not keep the process alive.
process.channel?.unref();
