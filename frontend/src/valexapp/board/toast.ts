// The small bottom toast, ported from the preview's say() in index.html. #say is
// mounted once at the app root; this just drives it, exactly like the preview does.
let hideTimer: ReturnType<typeof setTimeout> | undefined;

export function say(text: string) {
  const el = document.getElementById('say');
  if (!el) return;
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => el.classList.remove('on'), 2600);
}
