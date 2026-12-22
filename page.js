// An interview's picture becomes a YouTube player when it is pressed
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
