/** Where downloads live. The Rune app used the same place, so its files are still found. */
export async function folder(): Promise<FileSystemDirectoryHandle> {
	const root = await navigator.storage.getDirectory();
	const library = await root.getDirectoryHandle('spilled-library', { create: true });
	return library.getDirectoryHandle('vault', { create: true });
}
