/* Small things both pages need: interviews that play in place, and footnotes that stay on screen. */

// an interview's picture becomes a YouTube player when it is pressed
for (const link of document.querySelectorAll('.player[data-yt]')) {
  link.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    const video = document.createElement('iframe');
    video.src = `https://www.youtube-nocookie.com/embed/${link.dataset.yt}?autoplay=1&rel=0`;
    video.title = link.getAttribute('aria-label');
    video.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    video.referrerPolicy = 'strict-origin-when-cross-origin';
    const box = document.createElement('div');
    box.className = 'player playing';
    box.append(video);
    link.replaceWith(box);
    video.focus();
  });
}

// footnotes open with CSS; this moves one sideways if it would stick out of the window
for (const note of document.querySelectorAll('.fn')) {
  const tip = note.querySelector('.tip');
  const fit = () => {
    const edge = 12;
    tip.style.setProperty('--shift', '0px');
    tip.style.display = 'block';
    const { left, right } = tip.getBoundingClientRect();
    const spare = document.documentElement.clientWidth - edge - right;
    tip.style.setProperty('--shift', `${Math.max(edge - left, Math.min(0, spare))}px`);
    tip.style.display = '';
  };
  note.addEventListener('pointerenter', fit);
  note.addEventListener('focusin', fit);
}
