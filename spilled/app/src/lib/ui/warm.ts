/**
 * The first star, button and dropdown each make the browser look for a font, which takes a
 * phone some 15 ms apiece. Home has none of them and a title has all three, so they are laid
 * out once, out of sight, while nothing else is going on.
 */
export function warmFonts(): () => void {
	const warm = () => {
		const box = document.createElement('div');
		box.inert = true;
		box.style.cssText = 'position:absolute;visibility:hidden;contain:strict';
		box.innerHTML = '★<button type="button">a</button><select><option>1</option></select>';
		document.body.append(box);
		// Asking for a size makes the browser do it now.
		void box.offsetHeight;
		box.remove();
	};
	// Safari has no idle callback.
	if (typeof requestIdleCallback !== 'function') {
		const timer = setTimeout(warm, 1000);
		return () => clearTimeout(timer);
	}
	const idle = requestIdleCallback(warm);
	return () => cancelIdleCallback(idle);
}
